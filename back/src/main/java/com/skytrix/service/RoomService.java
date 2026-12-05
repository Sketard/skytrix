package com.skytrix.service;

import java.security.SecureRandom;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Collectors;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import com.skytrix.mapper.RoomMapper;
import com.skytrix.model.dto.room.CreateRoomDTO;
import com.skytrix.model.dto.room.DuelCreationResponse;
import com.skytrix.model.dto.room.DuelDeckDTO;
import com.skytrix.model.dto.room.JoinRoomDTO;
import com.skytrix.model.dto.room.QuickDuelDTO;
import com.skytrix.model.dto.room.QuickDuelResponseDTO;
import com.skytrix.model.dto.room.RoomDTO;
import com.skytrix.model.entity.Card;
import com.skytrix.model.entity.CardDeckIndex;
import com.skytrix.model.entity.Room;
import com.skytrix.model.enums.DeckKeyword;
import com.skytrix.model.enums.RoomMode;
import com.skytrix.model.enums.RoomStatus;
import com.skytrix.repository.CardDeckIndexRepository;
import com.skytrix.repository.CardRepository;
import com.skytrix.repository.DeckRepository;
import com.skytrix.repository.RoomRepository;
import com.skytrix.security.AuthService;
import com.skytrix.utils.BanlistValidator;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Service
@RequiredArgsConstructor
@Slf4j
public class RoomService {

    private static final String CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final int CODE_LENGTH = 6;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final RoomRepository roomRepository;
    private final DeckRepository deckRepository;
    private final CardDeckIndexRepository cardDeckIndexRepository;
    private final CardRepository cardRepository;
    private final AuthService authService;
    private final DuelServerClient duelServerClient;
    private final RoomMapper roomMapper;
    private final RoomEventService roomEventService;
    private final RoomLobbyEventService roomLobbyEventService;
    private final BoosterService boosterService;

    // Self-injection — lets startDuel() call its own @Transactional phase
    // methods THROUGH the Spring proxy (a plain `this.prepareDuelStart()` would
    // bypass the proxy via self-invocation, making @Transactional a no-op).
    // Injected by field, NOT constructor: @Lazy on a Lombok-generated
    // constructor param is not honoured, so it would form an unbreakable
    // self-cycle at boot. Field injection + @Lazy breaks the cycle cleanly.
    // See startDuel / perf-audit finding B-M3.
    @org.springframework.beans.factory.annotation.Autowired
    @org.springframework.context.annotation.Lazy
    private RoomService self;

    @Transactional
    public RoomDTO createRoom(CreateRoomDTO dto) {
        var user = authService.getConnectedUser();

        var room = new Room();
        if (dto.getMode() == RoomMode.BOOSTER) {
            applyBoosterSettings(room, dto);
        } else {
            if (dto.getDecklistId() == null) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "A deck is required");
            }
            validateDeck(dto.getDecklistId(), user.getId());
            room.setPlayer1DecklistId(dto.getDecklistId());
        }
        room.setTurnTimeSecs(dto.getTurnTimeSecs());
        room.setRoomCode(generateUniqueRoomCode());
        room.setPlayer1(user);
        room.setStatus(RoomStatus.WAITING);

        roomRepository.save(room);
        log.info("Room created: {} by user {}", room.getRoomCode(), user.getPseudo());

        // Lobby live update — emit AFTER the tx commits. If we emitted now,
        // a subscriber that immediately fetched `/api/rooms` could miss the
        // row (read uncommitted). The DTO is built per-subscriber not here
        // (we send the canonical viewer=null variant; the lobby client only
        // reads pseudo + roomCode + status).
        var dtoForBroadcast = roomMapper.toRoomDTO(room, null);
        afterCommit(() -> roomLobbyEventService.broadcastRoomCreated(dtoForBroadcast));

        return roomMapper.toRoomDTO(room, user.getId());
    }

    /**
     * Booster room settings: the set must hold playable cards, and the
     * boosters must be able to fill the minimum Main Deck.
     */
    private void applyBoosterSettings(Room room, CreateRoomDTO dto) {
        var setName = dto.getBoosterSetName();
        if (setName == null || setName.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "A booster set is required");
        }
        if (dto.getBoosterCount() == null || dto.getMinMainDeckSize() == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Booster count and minimum Main Deck size are required");
        }
        if (dto.getMinMainDeckSize() > dto.getBoosterCount() * BoosterService.CARDS_PER_BOOSTER) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    dto.getBoosterCount() + " boosters cannot fill a Main Deck of " + dto.getMinMainDeckSize() + " cards");
        }
        if (boosterService.playablePool(setName).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "No card of the set " + setName + " is playable");
        }
        room.setMode(RoomMode.BOOSTER);
        room.setBoosterSetName(setName);
        room.setBoosterCount(dto.getBoosterCount());
        room.setMinMainDeckSize(dto.getMinMainDeckSize());
    }

    /**
     * Run {@code action} once the surrounding {@code @Transactional} commits.
     * Centralises the {@link TransactionSynchronizationManager} ceremony so
     * callers express intent ("emit after commit") instead of plumbing.
     */
    private static void afterCommit(Runnable action) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                action.run();
            }
        });
    }

    /**
     * Joiner picks a deck and lands in the shared waiting room. No
     * duel-server resources are allocated yet — the room moves WAITING →
     * READY, and the creator decides next ({@link #startDuel} to bridge
     * to OCGCore, or {@link #kickPlayer} to reset to WAITING).
     */
    @Transactional
    public RoomDTO joinRoom(String roomCode, JoinRoomDTO dto) {
        var user = authService.getConnectedUser();
        var room = roomRepository.findByRoomCodeForUpdate(roomCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Room not found"));

        if (room.getStatus() != RoomStatus.WAITING) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Room is full");
        }
        if (room.getPlayer1().getId().equals(user.getId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Cannot join your own room");
        }

        // A booster room has no deck up front: the joiner builds one from
        // the boosters they open in the room.
        if (!room.isBooster()) {
            if (dto.getDecklistId() == null) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "A deck is required");
            }
            validateDeck(dto.getDecklistId(), user.getId());
            room.setPlayer2DecklistId(dto.getDecklistId());
        }

        room.setPlayer2(user);
        room.setStatus(RoomStatus.READY);
        roomRepository.save(room);

        var creatorDto = roomMapper.toRoomDTO(room, room.getPlayer1().getId());
        var roomCodeForBroadcast = room.getRoomCode();
        afterCommit(() -> {
            // Notify the creator that someone joined and the room is now
            // READY. The creator's UI flips to the "start / kick" panel.
            roomEventService.sendRoomJoinedReady(roomCodeForBroadcast, creatorDto);
            // Room left WAITING → drop it from every lobby listing.
            roomLobbyEventService.broadcastRoomRemoved(roomCodeForBroadcast);
        });

        log.info("Room {} joined by user {} — awaiting creator start", room.getRoomCode(), user.getPseudo());
        return roomMapper.toRoomDTO(room, user.getId());
    }

    /**
     * Creator-only: bridge a READY room to ACTIVE by spinning up an OCGCore
     * duel on the duel-server. This is the "Lancer la partie" button.
     * Failures roll the room back to WAITING (joiner is dropped) so the
     * creator can wait for someone else.
     */
    /**
     * Data carried from the claim phase to the activate phase — the room is
     * fetched fresh in each transaction, so only plain values cross the gap.
     */
    private record DuelStartContext(Long player1Id, String player1Pseudo, String deck1Name, DuelDeckDTO deck1,
                                    Long player2Id, String player2Pseudo, String deck2Name, DuelDeckDTO deck2,
                                    Integer turnTimeSecs) {}

    /**
     * Creator-only: bridge a READY room to ACTIVE by spinning up an OCGCore
     * duel on the duel-server. This is the "Lancer la partie" button.
     *
     * B-M3 (perf-audit chantier): split into three steps so the pessimistic
     * row lock + DB connection are NOT held across the duel-server HTTP call
     * (OCGCore creation takes seconds):
     *   1. prepareDuelStart — short tx: lock, validate, claim status
     *      CREATING_DUEL, commit (lock released here).
     *   2. duelServerClient.createDuel — external HTTP, NO transaction.
     *   3. finalizeDuelStart / rollbackDuelStart — short tx: apply ACTIVE +
     *      tokens, or roll back to WAITING.
     * The CREATING_DUEL status is the guard between steps — another request
     * sees the room is mid-creation. Called through `self` so each phase
     * crosses the Spring proxy and gets its own transaction.
     */
    public RoomDTO startDuel(String roomCode) {
        var ctx = self.prepareDuelStart(roomCode);
        DuelCreationResponse response;
        try {
            // soloMode=false: duel-server handles RPS at app layer before starting OCGCore.
            response = duelServerClient.createDuel(
                    ctx.player1Id().toString(), ctx.player1Pseudo(), ctx.deck1Name(), ctx.deck1(),
                    ctx.player2Id().toString(), ctx.player2Pseudo(), ctx.deck2Name(), ctx.deck2(),
                    false, false, ctx.turnTimeSecs());
            validateDuelResponse(response);
        } catch (RestClientException | ResponseStatusException e) {
            self.rollbackDuelStart(roomCode);
            if (e instanceof ResponseStatusException rse) throw rse;
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Duel server unavailable", e);
        }
        return self.finalizeDuelStart(roomCode, response);
    }

    /**
     * Step 1 — claim the room (short tx). Locks the row, checks the creator
     * and READY state, validates both decks, flips status to CREATING_DUEL,
     * commits. The lock + connection are released when this returns.
     */
    @Transactional
    public DuelStartContext prepareDuelStart(String roomCode) {
        var user = authService.getConnectedUser();
        var room = roomRepository.findByRoomCodeForUpdate(roomCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Room not found"));

        if (!user.getId().equals(room.getPlayer1().getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the room creator can start the duel");
        }
        if (room.getStatus() != RoomStatus.READY || room.getPlayer2() == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Room is not ready to start");
        }

        DuelDeckDTO deck1;
        DuelDeckDTO deck2;
        String deck1Name;
        String deck2Name;
        if (room.isBooster()) {
            // No ban-list in booster mode: the decks are what each player
            // built from their pulls, checked when they marked ready.
            if (!room.isPlayer1Ready() || !room.isPlayer2Ready()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Both players must be ready");
            }
            var built1 = boosterService.buildDeck(room.getId(), room.getPlayer1().getId());
            var built2 = boosterService.buildDeck(room.getId(), room.getPlayer2().getId());
            deck1 = built1.deck();
            deck2 = built2.deck();
            validatePasscodesOrThrow(deck1, built1.cards(), deck2, built2.cards());
            deck1Name = "Booster · " + room.getBoosterSetName();
            deck2Name = deck1Name;
        } else {
            var deck1Cards = cardDeckIndexRepository.findByDeckId(room.getPlayer1DecklistId());
            var deck2Cards = cardDeckIndexRepository.findByDeckId(room.getPlayer2DecklistId());
            deck1 = extractDeck(deck1Cards);
            deck2 = extractDeck(deck2Cards);
            validatePasscodesOrThrow(deck1, cardsOf(deck1Cards), deck2, cardsOf(deck2Cards));

            // Noms propagés au duel-server pour alimenter la metadata du replay
            // persisté (sinon : fallbacks "1"/"Deck" → noms inutiles dans le hub).
            deck1Name = deckRepository.findById(room.getPlayer1DecklistId())
                    .map(d -> d.getName()).orElse(null);
            deck2Name = deckRepository.findById(room.getPlayer2DecklistId())
                    .map(d -> d.getName()).orElse(null);
        }

        room.setStatus(RoomStatus.CREATING_DUEL);
        roomRepository.save(room);

        return new DuelStartContext(
                room.getPlayer1().getId(), room.getPlayer1().getPseudo(), deck1Name, deck1,
                room.getPlayer2().getId(), room.getPlayer2().getPseudo(), deck2Name, deck2,
                room.getTurnTimeSecs());
    }

    /**
     * Step 3a — apply the duel-server result to the room (short tx). Moves
     * the room CREATING_DUEL → ACTIVE and stores the WS tokens.
     */
    @Transactional
    public RoomDTO finalizeDuelStart(String roomCode, DuelCreationResponse response) {
        var room = roomRepository.findByRoomCodeForUpdate(roomCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Room not found"));

        room.setDuelServerId(response.getDuelId());
        room.setWsToken1(response.getWsTokens()[0]);
        room.setWsToken2(response.getWsTokens()[1]);
        room.setStatus(RoomStatus.ACTIVE);
        roomRepository.save(room);

        var creatorDto = roomMapper.toRoomDTO(room, room.getPlayer1().getId());
        var joinerDto = roomMapper.toRoomDTO(room, room.getPlayer2().getId());
        var roomCodeForBroadcast = room.getRoomCode();
        // Capture the player IDs into locals — afterCommit runs once the
        // persistence context is closed, so dereferencing the LAZY
        // room.getPlayerN() proxies inside the lambda would risk a
        // LazyInitializationException.
        var player1Id = room.getPlayer1().getId();
        var player2Id = room.getPlayer2().getId();
        afterCommit(() -> roomEventService.sendRoomReady(roomCodeForBroadcast,
                player1Id, creatorDto,
                player2Id, joinerDto));

        log.info("Room {} started — duel {}", room.getRoomCode(), room.getDuelServerId());
        return creatorDto;
    }

    /**
     * Step 3b — duel-server failed: roll the room back to WAITING and drop
     * the joiner (short tx), so the creator can wait for someone else rather
     * than be stranded in CREATING_DUEL. A booster room goes back to READY
     * instead: both players keep their pulls and decks and can retry.
     */
    @Transactional
    public void rollbackDuelStart(String roomCode) {
        var room = roomRepository.findByRoomCodeForUpdate(roomCode).orElse(null);
        if (room == null) return;
        if (room.isBooster()) {
            room.setStatus(RoomStatus.READY);
            roomRepository.save(room);
            return;
        }
        room.setStatus(RoomStatus.WAITING);
        room.setPlayer2(null);
        room.setPlayer2DecklistId(null);
        roomRepository.save(room);
    }

    /**
     * Creator-only: bounce the joiner back to the lobby. The room returns
     * to WAITING and resurfaces in the lobby listing. No ban — the joiner
     * can re-enter immediately if they want to.
     */
    @Transactional
    public void kickPlayer(String roomCode) {
        var user = authService.getConnectedUser();
        var room = roomRepository.findByRoomCodeForUpdate(roomCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Room not found"));

        if (!user.getId().equals(room.getPlayer1().getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the room creator can kick");
        }
        if (room.getStatus() != RoomStatus.READY || room.getPlayer2() == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Room has no joiner to kick");
        }

        var kickedUserId = room.getPlayer2().getId();
        if (room.isBooster()) {
            boosterService.discardPulls(room.getId(), kickedUserId);
            room.setPlayer2Ready(false);
        }
        room.setPlayer2(null);
        room.setPlayer2DecklistId(null);
        room.setStatus(RoomStatus.WAITING);
        roomRepository.save(room);

        var dtoForBroadcast = roomMapper.toRoomDTO(room, null);
        var roomCodeForBroadcast = room.getRoomCode();
        afterCommit(() -> {
            // Joiner gets the boot — their SSE receives a `kicked` event,
            // their UI redirects to /pvp with an error toast.
            roomEventService.sendKicked(roomCodeForBroadcast, kickedUserId);
            // Room is back in the lobby — re-broadcast so listings refresh.
            roomLobbyEventService.broadcastRoomCreated(dtoForBroadcast);
        });

        log.info("Room {} — user {} kicked by creator {}", room.getRoomCode(), kickedUserId, user.getPseudo());
    }

    @Transactional
    public QuickDuelResponseDTO quickDuel(QuickDuelDTO dto) {
        var user = authService.getConnectedUser();
        var deckCards1 = validateDeck(dto.getDecklistId1(), user.getId());
        var deckCards2 = validateDeck(dto.getDecklistId2(), user.getId());
        var p2First = Integer.valueOf(2).equals(dto.getFirstPlayer());

        var room = new Room();
        room.setRoomCode(generateUniqueRoomCode());
        room.setPlayer1(user);
        room.setPlayer1DecklistId(dto.getDecklistId1());
        room.setPlayer2(user);
        room.setPlayer2DecklistId(dto.getDecklistId2());
        room.setStatus(RoomStatus.CREATING_DUEL);
        roomRepository.save(room);

        try {
            // Solo mode: OCGCore player 0 always goes first.
            // Swap deck order so the chosen player's deck becomes player 0.
            var firstDeck = extractDeck(p2First ? deckCards2 : deckCards1);
            var secondDeck = extractDeck(p2First ? deckCards1 : deckCards2);
            validatePasscodesOrThrow(firstDeck, cardsOf(p2First ? deckCards2 : deckCards1),
                    secondDeck, cardsOf(p2First ? deckCards1 : deckCards2));

            // Noms propagés au duel-server (cf. startDuel) — en solo, même
            // pseudo des deux côtés mais 2 deckNames distincts.
            var deck1Name = deckRepository.findById(dto.getDecklistId1())
                    .map(d -> d.getName()).orElse(null);
            var deck2Name = deckRepository.findById(dto.getDecklistId2())
                    .map(d -> d.getName()).orElse(null);
            var firstDeckName = p2First ? deck2Name : deck1Name;
            var secondDeckName = p2First ? deck1Name : deck2Name;
            var pseudo = user.getPseudo();

            var response = duelServerClient.createDuel(
                    user.getId().toString(),
                    pseudo,
                    firstDeckName,
                    firstDeck,
                    user.getId().toString(),
                    pseudo,
                    secondDeckName,
                    secondDeck,
                    true,
                    dto.isSkipShuffle(),
                    dto.getTurnTimeSecs()
            );

            // γ Option C A6 — SOLO multiplex returns a single wsToken; PvP
            // normal still returns 2. The p2First swap is a no-op when there
            // is no token2 to swap.
            validateDuelResponse(response, 1);
            var wsTokens = response.getWsTokens();
            var soloMultiplex = wsTokens.length == 1;

            var token1 = !soloMultiplex && p2First ? wsTokens[1] : wsTokens[0];
            var token2 = soloMultiplex ? null : (p2First ? wsTokens[0] : wsTokens[1]);

            room.setDuelServerId(response.getDuelId());
            room.setWsToken1(token1);
            room.setWsToken2(token2);
            room.setStatus(RoomStatus.ACTIVE);
            roomRepository.save(room);

            log.info("Quick duel room {} created — duel {}", room.getRoomCode(), room.getDuelServerId());
            var result = new QuickDuelResponseDTO();
            result.setRoomCode(room.getRoomCode());
            result.setWsToken1(token1);
            result.setWsToken2(token2);
            return result;
        } catch (RestClientException e) {
            room.setStatus(RoomStatus.ENDED);
            roomRepository.save(room);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Duel server unavailable", e);
        }
    }

    @Transactional(readOnly = true)
    public RoomDTO getRoom(String roomCode, Long requestingUserId) {
        var room = roomRepository.findByRoomCode(roomCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Room not found"));
        return roomMapper.toRoomDTO(room, requestingUserId);
    }

    /**
     * Non-participant signals they're picking a deck for this room (deck-picker
     * dialog just opened). Forwards an `opponent-browsing` SSE event to the
     * room creator so the waiting screen can show the slot filled by their
     * incoming opponent (pseudo only). Idempotent + side-effect-free: no DB
     * write, no state change — purely a presence ping.
     *
     * 403 if the caller is the room creator (irrelevant — they don't browse
     * their own room), 404 if the room doesn't exist, 409 if it's no longer
     * in a joinable state.
     */
    @Transactional(readOnly = true)
    public void announceBrowsing(String roomCode) {
        var user = authService.getConnectedUser();
        var room = roomRepository.findByRoomCode(roomCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Room not found"));
        if (user.getId().equals(room.getPlayer1().getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Cannot browse your own room");
        }
        if (room.getStatus() != RoomStatus.WAITING) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Room is not in waiting state");
        }
        // Send a minimal payload — pseudo is all the creator needs to render.
        // Pass a plain HashMap (not Map.of) to avoid the ImmutableCollections
        // converter mismatch the SSE encoder choked on previously.
        var payload = new java.util.HashMap<String, Object>();
        payload.put("id", user.getId());
        payload.put("pseudo", user.getPseudo());
        roomEventService.sendOpponentBrowsing(roomCode, payload);
    }

    /**
     * Non-participant cancels their deck pick (dialog closed without joining)
     * or navigates away. Forwards an `opponent-left-browsing` SSE event so
     * the creator's UI falls back to the "waiting for an opponent" state.
     * Idempotent: a duplicate call after a real join (status changed) is
     * silently swallowed since the SSE emitter is already evicted.
     */
    @Transactional(readOnly = true)
    public void announceLeftBrowsing(String roomCode) {
        var user = authService.getConnectedUser();
        var room = roomRepository.findByRoomCode(roomCode).orElse(null);
        if (room == null) return;
        if (user.getId().equals(room.getPlayer1().getId())) return;
        roomEventService.sendOpponentLeftBrowsing(roomCode);
    }

    @Transactional(readOnly = true)
    public List<RoomDTO> listOpenRooms() {
        var userId = authService.getConnectedUserId();
        return roomRepository.findTop10ByStatusWithPlayers(RoomStatus.WAITING, PageRequest.of(0, 10)).stream()
                .map(room -> roomMapper.toRoomDTO(room, userId))
                .toList();
    }

    @Transactional
    public void endRoom(String roomCode) {
        var userId = authService.getConnectedUserId();
        var room = roomRepository.findByRoomCode(roomCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Room not found"));
        if (!userId.equals(room.getPlayer1().getId())
                && (room.getPlayer2() == null || !userId.equals(room.getPlayer2().getId()))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Not a participant of this room");
        }
        closeRoomInternal(room, "ended by user " + userId);
    }

    /**
     * Admin-only force-close. Skips the participant check so an admin can shut
     * down any room (typically a stale or abusive WAITING room sitting in the
     * lobby). Caller MUST be ROLE_ADMIN — enforced upstream via
     * {@code @Secured("ROLE_ADMIN")} on the controller.
     */
    @Transactional
    public void forceCloseRoom(String roomCode) {
        var adminId = authService.getConnectedUserId();
        var room = roomRepository.findByRoomCode(roomCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Room not found"));
        closeRoomInternal(room, "force-closed by admin " + adminId);
    }

    /**
     * Shared close path for {@link #endRoom} and {@link #forceCloseRoom}.
     * Authorization is enforced by the caller — by the time we land here the
     * caller is allowed to close this room. Idempotent on already-ENDED /
     * CLOSED rooms.
     */
    private void closeRoomInternal(Room room, String actorLog) {
        if (room.getStatus() == RoomStatus.ENDED || room.getStatus() == RoomStatus.CLOSED) {
            return;
        }
        var wasListedInLobby = room.getStatus() == RoomStatus.WAITING;
        if (room.getDuelServerId() != null) {
            duelServerClient.terminateDuel(room.getDuelServerId());
        }
        room.setStatus(RoomStatus.ENDED);
        roomRepository.save(room);
        var roomCode = room.getRoomCode();
        roomEventService.evict(roomCode);
        log.info("Room {} {}", roomCode, actorLog);

        if (wasListedInLobby) {
            afterCommit(() -> roomLobbyEventService.broadcastRoomRemoved(roomCode));
        }
    }

    private void validateDuelResponse(DuelCreationResponse response) {
        validateDuelResponse(response, 2);
    }

    /**
     * γ Option C A6 — SOLO multiplex returns a single wsToken (socket 0 plays
     * both perspectives); PvP normal still expects 2. Callers pass the minimum
     * arity they require; the default overload above keeps PvP at 2.
     */
    private void validateDuelResponse(DuelCreationResponse response, int minTokens) {
        if (response == null || response.getWsTokens() == null || response.getWsTokens().length < minTokens) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Invalid duel server response");
        }
        if (response.getDuelId() == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Duel server returned no duel ID");
        }
    }

    /**
     * Validates that the deck exists, belongs to the user, and meets size constraints.
     * Returns the list of CardDeckIndex for reuse (avoids double DB query).
     */
    private List<CardDeckIndex> validateDeck(Long decklistId, Long userId) {
        var deck = deckRepository.findById(decklistId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Deck not found"));
        if (!deck.getUser().getId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Deck does not belong to user");
        }

        var deckCards = cardDeckIndexRepository.findByDeckId(decklistId);
        long mainCount = deckCards.stream().filter(c -> c.getType() == DeckKeyword.MAIN).count();
        long extraCount = deckCards.stream().filter(c -> c.getType() == DeckKeyword.EXTRA).count();
        long sideCount = deckCards.stream().filter(c -> c.getType() == DeckKeyword.SIDE).count();

        if (mainCount < DeckKeyword.MAIN.getMinSize() || mainCount > DeckKeyword.MAIN.getMaxSize()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Main Deck must have " + DeckKeyword.MAIN.getMinSize() + "-" + DeckKeyword.MAIN.getMaxSize()
                            + " cards (has " + mainCount + ")");
        }
        if (extraCount > DeckKeyword.EXTRA.getMaxSize()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Extra Deck must have " + DeckKeyword.EXTRA.getMinSize() + "-" + DeckKeyword.EXTRA.getMaxSize()
                            + " cards (has " + extraCount + ")");
        }
        if (sideCount > DeckKeyword.SIDE.getMaxSize()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Side Deck must have " + DeckKeyword.SIDE.getMinSize() + "-" + DeckKeyword.SIDE.getMaxSize()
                            + " cards (has " + sideCount + ")");
        }

        // Ban-list: copy limits counted globally across main + extra + side.
        BanlistValidator.firstViolation(deckCards).ifPresent(card -> {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Deck violates the ban-list: too many copies of " + card.getName());
        });

        return deckCards;
    }

    private DuelDeckDTO extractDeck(List<CardDeckIndex> cards) {
        // Yu-Gi-Oh passcodes fit in int range (max ~100M), so intValue() is safe.
        // findByDeckId returns rows in PK order (insertion order), NOT decklist
        // order — sort by `index` so the emitted passcode array matches the
        // order the user arranged in the Deck Builder. This makes the "no
        // shuffle" duel option deterministic: the first 5 decklist lines
        // become the opening hand (see duel-server loadDeckToOcg).
        var main = extractByType(cards, DeckKeyword.MAIN);
        var extra = extractByType(cards, DeckKeyword.EXTRA);
        return new DuelDeckDTO(main, extra);
    }

    private int[] extractByType(List<CardDeckIndex> cards, DeckKeyword type) {
        var typed = cards.stream()
                .filter(c -> c.getType() == type)
                .toList();
        // All-or-nothing index guard: a partially-migrated deck (some rows
        // indexed, some null) must NOT be reordered — comparingInt with a
        // MAX_VALUE null-fallback would shove every null-index card to the
        // tail regardless of its decklist position, silently corrupting the
        // deterministic "no shuffle" opening hand. Sort only when the whole
        // deck is indexed; otherwise keep PK (insertion) order untouched.
        boolean fullyIndexed = typed.stream().allMatch(c -> c.getIndex() != null);
        var ordered = fullyIndexed
                ? typed.stream().sorted(Comparator.comparingInt(CardDeckIndex::getIndex)).toList()
                : typed;
        return ordered.stream()
                .mapToInt(c -> c.getCard().getPasscode().intValue())
                .toArray();
    }

    /**
     * Validates that all passcodes in both decks exist in the duel server's cards.cdb.
     * Throws a 422 with card names if any are missing.
     */
    private static List<Card> cardsOf(List<CardDeckIndex> deckCards) {
        return deckCards.stream().map(CardDeckIndex::getCard).toList();
    }

    private void validatePasscodesOrThrow(DuelDeckDTO deck1, List<Card> deck1Cards,
                                          DuelDeckDTO deck2, List<Card> deck2Cards) {
        var allPasscodes = new java.util.ArrayList<Integer>();
        for (int code : deck1.getMain()) allPasscodes.add(code);
        for (int code : deck1.getExtra()) allPasscodes.add(code);
        for (int code : deck2.getMain()) allPasscodes.add(code);
        for (int code : deck2.getExtra()) allPasscodes.add(code);

        var uniquePasscodes = allPasscodes.stream().distinct().toList();

        // Check Spring DB first — cards should always be in our DB
        var uniquePasscodesLong = uniquePasscodes.stream().map(Integer::longValue).toList();
        var savedCards = cardRepository.findAllByPasscodeIn(uniquePasscodesLong);
        var savedPasscodes = savedCards.stream().map(c -> c.getPasscode().intValue()).collect(Collectors.toSet());
        var missingInDb = uniquePasscodes.stream().filter(code -> !savedPasscodes.contains(code)).toList();
        if (!missingInDb.isEmpty()) {
            log.error("Cards in deck but missing from database: {}", missingInDb);
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Card data inconsistency — " + missingInDb.size() + " card(s) not found in database. Try re-syncing cards from the Parameters page.");
        }

        // Check duel server — cards.cdb might be outdated
        var missingPasscodes = duelServerClient.findMissingPasscodes(uniquePasscodes);

        if (missingPasscodes.isEmpty()) return;

        // Build passcode → card name map for a user-friendly error message
        var allCards = new java.util.ArrayList<>(deck1Cards);
        allCards.addAll(deck2Cards);
        var passcodeToName = allCards.stream()
                .collect(Collectors.toMap(
                        c -> c.getPasscode().intValue(),
                        c -> c.getName(),
                        (a, b) -> a
                ));

        var unknownCards = missingPasscodes.stream()
                .map(code -> passcodeToName.getOrDefault(code, "passcode=" + code))
                .distinct()
                .toList();

        log.warn("Deck contains cards unknown to duel engine: {}", unknownCards);
        throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                "Cards not recognized by duel engine (passcode mismatch): " + String.join(", ", unknownCards)
                        + ". Try updating duel server data from the Parameters page.");
    }

    private String generateUniqueRoomCode() {
        for (int attempt = 0; attempt < 3; attempt++) {
            var code = generateRoomCode();
            try {
                if (roomRepository.findByRoomCode(code).isEmpty()) {
                    return code;
                }
            } catch (DataIntegrityViolationException e) {
                // Room code collision on concurrent insert, retry
            }
        }
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Could not generate unique room code");
    }

    private String generateRoomCode() {
        var sb = new StringBuilder(CODE_LENGTH);
        for (int i = 0; i < CODE_LENGTH; i++) {
            sb.append(CHARS.charAt(RANDOM.nextInt(CHARS.length())));
        }
        return sb.toString();
    }
}
