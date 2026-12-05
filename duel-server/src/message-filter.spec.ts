import { describe, it, expect } from 'vitest';
import { filterMessage } from './message-filter.js';
import { LOCATION, POSITION } from './ws-protocol.js';
import type { ServerMessage, Player, BoardStatePayload, PlayerBoardState, BoardZone, CardOnField, Position } from './ws-protocol.js';

// ── Helpers ──────────────────────────────────────────────────────────

function card(code: number, pos: Position = POSITION.FACEUP_ATTACK): CardOnField {
  return {
    cardCode: code, name: `Card ${code}`, position: pos,
    overlayMaterials: [], counters: {},
    currentAtk: 2500, currentDef: 2000, baseAtk: 2500, baseDef: 2000,
    currentLevel: 7, baseLevel: 7,
  };
}

function zone(zoneId: string, cards: CardOnField[] = []): BoardZone {
  return { zoneId: zoneId as any, cards };
}

function boardState(): BoardStatePayload {
  return {
    turnPlayer: 0, turnCount: 1, phase: 'MAIN1',
    players: [
      {
        lp: 8000, deckCount: 40, extraCount: 15,
        zones: [
          zone('HAND', [card(100), card(200)]),
          zone('DECK', [card(300)]),
          zone('EXTRA', [card(400)]),
          zone('M1', [card(500)]),
          zone('S1', [card(600, POSITION.FACEDOWN_DEFENSE)]),
          zone('GY', [card(700)]),
          zone('BANISHED', [card(800)]),
        ],
      },
      {
        lp: 7000, deckCount: 35, extraCount: 12,
        zones: [
          zone('HAND', [card(900), card(1000)]),
          zone('DECK', [card(1100)]),
          // EXTRA: a face-down Extra Deck card + a face-up Pendulum monster.
          zone('EXTRA', [card(1200, POSITION.FACEDOWN_ATTACK), card(1250, POSITION.FACEUP_ATTACK)]),
          zone('M2', [card(1300)]),
          zone('S2', [card(1400, POSITION.FACEDOWN_DEFENSE)]),
          zone('GY', [card(1500)]),
          zone('BANISHED', [card(1600)]),
        ],
      },
    ],
  };
}

// ── Tests ──────────────────────────────────────────────────────────

describe('filterMessage', () => {

  // === Passthrough messages ===

  describe('passthrough messages', () => {
    const passthroughTypes = [
      'MSG_DAMAGE', 'MSG_RECOVER', 'MSG_PAY_LPCOST', 'MSG_CHAINING',
      'MSG_CHAIN_SOLVING', 'MSG_CHAIN_SOLVED', 'MSG_CHAIN_END', 'MSG_CHAIN_NEGATED',
      'MSG_FLIP_SUMMONING', 'MSG_CHANGE_POS', 'MSG_SET', 'MSG_SWAP', 'MSG_BECOME_TARGET',
      'MSG_ATTACK', 'MSG_BATTLE', 'MSG_TOSS_COIN', 'MSG_TOSS_DICE',
      'MSG_EQUIP', 'MSG_ADD_COUNTER', 'MSG_REMOVE_COUNTER',
      'MSG_SHUFFLE_SET_CARD', 'MSG_SWAP_GRAVE_DECK', 'MSG_WIN', 'DUEL_END',
      'TIMER_STATE', 'WORKER_ERROR', 'SESSION_TOKEN', 'OPPONENT_DISCONNECTED',
      'OPPONENT_RECONNECTED', 'WAITING_RESPONSE', 'FIRST_PLAYER_RESULT', 'DUEL_STARTING',
      'CHAIN_STATE', 'REMATCH_INVITATION', 'REMATCH_STARTING', 'REMATCH_CANCELLED',
    ];

    for (const type of passthroughTypes) {
      it(`should pass ${type} to both players`, () => {
        const msg = { type } as ServerMessage;
        expect(filterMessage(msg, 0)).toBe(msg);
        expect(filterMessage(msg, 1)).toBe(msg);
      });
    }
  });

  // === Default DROP ===

  describe('default DROP policy', () => {
    it('should drop unknown message types', () => {
      const msg = { type: 'UNKNOWN_GARBAGE' } as any;
      expect(filterMessage(msg, 0)).toBeNull();
      expect(filterMessage(msg, 1)).toBeNull();
    });

    it('should drop unknown types even in omniscient mode', () => {
      const msg = { type: 'UNKNOWN_GARBAGE' } as any;
      expect(filterMessage(msg, 0, true)).toBeNull();
    });
  });

  // === MSG_DRAW / MSG_SHUFFLE_HAND ===

  describe('MSG_DRAW', () => {
    const msg: ServerMessage = { type: 'MSG_DRAW', player: 0, cards: [100, 200] } as any;

    it('should reveal cards to the drawing player', () => {
      const result = filterMessage(msg, 0) as any;
      expect(result.cards).toEqual([100, 200]);
    });

    it('should hide cards from the opponent', () => {
      const result = filterMessage(msg, 1) as any;
      expect(result.cards).toEqual([null, null]);
    });

    it('should reveal cards in omniscient mode', () => {
      const result = filterMessage(msg, 1, true) as any;
      expect(result.cards).toEqual([100, 200]);
    });
  });

  describe('MSG_SHUFFLE_HAND', () => {
    const msg: ServerMessage = { type: 'MSG_SHUFFLE_HAND', player: 1, cards: [300, 400, 500] } as any;

    it('should reveal cards to the shuffling player', () => {
      expect((filterMessage(msg, 1) as any).cards).toEqual([300, 400, 500]);
    });

    it('should hide cards from the opponent', () => {
      expect((filterMessage(msg, 0) as any).cards).toEqual([null, null, null]);
    });
  });

  // === MSG_SHUFFLE_DECK ===

  describe('MSG_SHUFFLE_DECK', () => {
    it('should pass through to both players', () => {
      const msg = { type: 'MSG_SHUFFLE_DECK', player: 0 } as ServerMessage;
      expect(filterMessage(msg, 0)).toBe(msg);
      expect(filterMessage(msg, 1)).toBe(msg);
    });
  });

  // === MSG_MOVE ===

  describe('MSG_MOVE', () => {
    it('should reveal card moving between public zones', () => {
      const msg = {
        type: 'MSG_MOVE', player: 0, cardCode: 100, cardName: 'Monster',
        fromLocation: LOCATION.MZONE, toLocation: LOCATION.GRAVE,
      } as any;
      const result = filterMessage(msg, 1) as any;
      expect(result.cardCode).toBe(100);
      expect(result.cardName).toBe('Monster');
    });

    it('should hide card moving FROM private zone (DECK) to opponent', () => {
      const msg = {
        type: 'MSG_MOVE', player: 0, cardCode: 100, cardName: 'Monster',
        fromLocation: LOCATION.DECK, toLocation: LOCATION.HAND,
      } as any;
      const result = filterMessage(msg, 1) as any;
      expect(result.cardCode).toBe(0);
      expect(result.cardName).toBe('');
    });

    it('should reveal a card placed FACE-UP on a field zone from the DECK (public info)', () => {
      // e.g. an effect that Special Summons a monster directly from the deck.
      const msg = {
        type: 'MSG_MOVE', player: 0, cardCode: 100, cardName: 'Monster',
        fromLocation: LOCATION.DECK, toLocation: LOCATION.MZONE,
        toPosition: POSITION.FACEUP_ATTACK,
      } as any;
      const result = filterMessage(msg, 1) as any;
      expect(result.cardCode).toBe(100);
      expect(result.cardName).toBe('Monster');
    });

    it('should still HIDE a card SET face-down on a field zone from the DECK', () => {
      const msg = {
        type: 'MSG_MOVE', player: 0, cardCode: 100, cardName: 'Monster',
        fromLocation: LOCATION.DECK, toLocation: LOCATION.SZONE,
        toPosition: POSITION.FACEDOWN_DEFENSE,
      } as any;
      const result = filterMessage(msg, 1) as any;
      expect(result.cardCode).toBe(0);
    });

    it('should hide card moving TO private zone (HAND) from opponent', () => {
      const msg = {
        type: 'MSG_MOVE', player: 0, cardCode: 100, cardName: 'Monster',
        fromLocation: LOCATION.GRAVE, toLocation: LOCATION.HAND,
      } as any;
      const result = filterMessage(msg, 1) as any;
      expect(result.cardCode).toBe(0);
    });

    it('should reveal card to the owning player regardless of zone', () => {
      const msg = {
        type: 'MSG_MOVE', player: 0, cardCode: 100, cardName: 'Monster',
        fromLocation: LOCATION.DECK, toLocation: LOCATION.HAND,
      } as any;
      const result = filterMessage(msg, 0) as any;
      expect(result.cardCode).toBe(100);
    });

    it('should reveal in omniscient mode', () => {
      const msg = {
        type: 'MSG_MOVE', player: 0, cardCode: 100, cardName: 'Monster',
        fromLocation: LOCATION.DECK, toLocation: LOCATION.HAND,
      } as any;
      const result = filterMessage(msg, 1, true) as any;
      expect(result.cardCode).toBe(100);
    });

    it('should treat EXTRA as private when the destination is not a face-up field zone', () => {
      // EXTRA → HAND (e.g. a card returned to the Extra Deck then drawn-like
      // effect) keeps the card hidden — destination is private.
      const msg = {
        type: 'MSG_MOVE', player: 0, cardCode: 100, cardName: 'Monster',
        fromLocation: LOCATION.EXTRA, toLocation: LOCATION.HAND,
      } as any;
      expect((filterMessage(msg, 1) as any).cardCode).toBe(0);
    });

    it('should reveal an Extra Deck monster Summoned FACE-UP to a field zone', () => {
      // A Synchro/Xyz/Fusion/Link Summon is public — the opponent sees it.
      const msg = {
        type: 'MSG_MOVE', player: 0, cardCode: 100, cardName: 'Monster',
        fromLocation: LOCATION.EXTRA, toLocation: LOCATION.MZONE,
        toPosition: POSITION.FACEUP_ATTACK,
      } as any;
      expect((filterMessage(msg, 1) as any).cardCode).toBe(100);
    });

    it('should reveal a FACE-UP Pendulum monster moved INTO the Extra Deck', () => {
      // A face-up Pendulum monster going to the Extra Deck (destroyed from the
      // field) is public under MR5 — BOARD_STATE shows it face-up, so the
      // MSG_MOVE must carry the real cardCode for the opponent too.
      const msg = {
        type: 'MSG_MOVE', player: 0, cardCode: 100, cardName: 'Pendulum',
        fromLocation: LOCATION.MZONE, toLocation: LOCATION.EXTRA,
        toPosition: POSITION.FACEUP_ATTACK,
      } as any;
      expect((filterMessage(msg, 1) as any).cardCode).toBe(100);
    });

    it('should still HIDE a face-down card moved into the Extra Deck', () => {
      const msg = {
        type: 'MSG_MOVE', player: 0, cardCode: 100, cardName: 'Monster',
        fromLocation: LOCATION.MZONE, toLocation: LOCATION.EXTRA,
        toPosition: POSITION.FACEDOWN_ATTACK,
      } as any;
      expect((filterMessage(msg, 1) as any).cardCode).toBe(0);
    });
  });

  // === SELECT_* and routed messages ===

  describe('SELECT_* routing', () => {
    const selectTypes = [
      'SELECT_IDLECMD', 'SELECT_BATTLECMD', 'SELECT_CARD', 'SELECT_CHAIN',
      'SELECT_EFFECTYN', 'SELECT_YESNO', 'SELECT_PLACE', 'SELECT_DISFIELD',
      'SELECT_POSITION', 'SELECT_OPTION', 'SELECT_TRIBUTE', 'SELECT_SUM',
      'SELECT_UNSELECT_CARD', 'SELECT_COUNTER', 'SORT_CARD', 'SORT_CHAIN',
      'ANNOUNCE_RACE', 'ANNOUNCE_ATTRIB', 'ANNOUNCE_CARD', 'ANNOUNCE_NUMBER',
      'DICE_ROLL', 'SELECT_FIRST_PLAYER',
    ];

    for (const type of selectTypes) {
      it(`should route ${type} to deciding player only`, () => {
        const msg = { type, player: 0 } as ServerMessage;
        expect(filterMessage(msg, 0)).toBe(msg);
        expect(filterMessage(msg, 1)).toBeNull();
      });

      it(`should not drop ${type} in omniscient mode`, () => {
        const msg = { type, player: 0 } as ServerMessage;
        expect(filterMessage(msg, 1, true)).toBe(msg);
      });
    }
  });

  // === MSG_HINT ===

  describe('MSG_HINT', () => {
    // Card-code-carrying hintTypes — must route to deciding player only.
    // 5=HINT_EFFECT, 8=HINT_CODE, 10=HINT_EFFECT_alt, 13=HINT_CARD, 15=HINT_CARD.
    for (const hintType of [5, 8, 10, 13, 15]) {
      it(`should drop hintType ${hintType} (card-code-carrying) from opponent`, () => {
        const msg = { type: 'MSG_HINT', hintType, player: 0, value: 1, cardName: 'X' } as any;
        expect(filterMessage(msg, 0)).toBe(msg);
        expect(filterMessage(msg, 1)).toBeNull();
      });
    }

    // Mixed-payload hintTypes (sysStr OR card code in fallback path) — drop
    // adverse by default (M6 whitelist policy: filter cannot distinguish at
    // runtime, fail-safe to routing).
    for (const hintType of [3, 4]) {
      it(`should drop hintType ${hintType} (sysStr-or-cardCode) from opponent (M6)`, () => {
        const msg = { type: 'MSG_HINT', hintType, player: 0, value: 1, cardName: 'X' } as any;
        expect(filterMessage(msg, 0)).toBe(msg);
        expect(filterMessage(msg, 1)).toBeNull();
      });
    }

    // Public hintTypes — broadcast safe (no card code in payload).
    for (const hintType of [1, 2, 6, 7, 9]) {
      it(`should pass hintType ${hintType} (public) to both players`, () => {
        const msg = { type: 'MSG_HINT', hintType, player: 0, value: 1, cardName: '' } as any;
        expect(filterMessage(msg, 0)).toBe(msg);
        expect(filterMessage(msg, 1)).toBe(msg);
      });
    }

    it('should drop unknown hintType from opponent (default-DROP fail-safe)', () => {
      const msg = { type: 'MSG_HINT', hintType: 99, player: 0, value: 1, cardName: '' } as any;
      expect(filterMessage(msg, 0)).toBe(msg);
      expect(filterMessage(msg, 1)).toBeNull();
    });

    it('should never drop in omniscient mode regardless of hintType', () => {
      for (const hintType of [3, 4, 5, 8, 10, 13, 15, 99]) {
        const msg = { type: 'MSG_HINT', hintType, player: 0, value: 1, cardName: 'X' } as any;
        expect(filterMessage(msg, 1, true)).toBe(msg);
      }
    });
  });

  // === DICE_RESULT (pre-duel coordinator) ===

  describe('DICE_RESULT', () => {
    const msg = {
      type: 'DICE_RESULT', dice0: [6, 5], dice1: [3, 2], sum0: 11, sum1: 5, winner: 0,
    } as any;

    it('should not swap for player 0', () => {
      const result = filterMessage(msg, 0) as any;
      expect(result.dice0).toEqual([6, 5]);
      expect(result.dice1).toEqual([3, 2]);
      expect(result.sum0).toBe(11);
      expect(result.sum1).toBe(5);
      expect(result.winner).toBe(0);
    });

    it('should swap dice + sums and flip winner for player 1', () => {
      const result = filterMessage(msg, 1) as any;
      expect(result.dice0).toEqual([3, 2]);
      expect(result.dice1).toEqual([6, 5]);
      expect(result.sum0).toBe(5);
      expect(result.sum1).toBe(11);
      expect(result.winner).toBe(1);
    });

    it('should preserve null winner (tie)', () => {
      const tieMsg = { ...msg, winner: null } as any;
      const result = filterMessage(tieMsg, 1) as any;
      expect(result.winner).toBeNull();
    });
  });

  // === BOARD_STATE / STATE_SYNC ===

  describe('BOARD_STATE sanitization', () => {
    it('should remap players so [0]=self, [1]=opponent for player 0', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      const result = filterMessage(msg, 0) as any;
      expect(result.data.players[0].lp).toBe(8000); // self
      expect(result.data.players[1].lp).toBe(7000); // opponent
    });

    it('should remap players so [0]=self, [1]=opponent for player 1', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      const result = filterMessage(msg, 1) as any;
      expect(result.data.players[0].lp).toBe(7000); // self (was P1)
      expect(result.data.players[1].lp).toBe(8000); // opponent (was P0)
    });

    it('should remap turnPlayer to relative', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      expect((filterMessage(msg, 0) as any).data.turnPlayer).toBe(0); // self
      expect((filterMessage(msg, 1) as any).data.turnPlayer).toBe(1); // opponent
    });

    it('should hide opponent HAND card codes', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      const result = filterMessage(msg, 0) as any;
      const oppHand = result.data.players[1].zones.find((z: any) => z.zoneId === 'HAND');
      expect(oppHand.cards.length).toBe(2); // count preserved
      expect(oppHand.cards[0].cardCode).toBeNull();
      expect(oppHand.cards[0].name).toBeNull();
    });

    it('should reveal own HAND card codes', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      const result = filterMessage(msg, 0) as any;
      const ownHand = result.data.players[0].zones.find((z: any) => z.zoneId === 'HAND');
      expect(ownHand.cards[0].cardCode).toBe(100);
    });

    it('should empty the opponent DECK zone', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      const result = filterMessage(msg, 0) as any;
      const oppDeck = result.data.players[1].zones.find((z: any) => z.zoneId === 'DECK');
      expect(oppDeck.cards).toEqual([]);
    });

    it('should keep the opponent EXTRA zone count but mask face-down card identities', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      const result = filterMessage(msg, 0) as any;
      const oppExtra = result.data.players[1].zones.find((z: any) => z.zoneId === 'EXTRA');
      // Count preserved — the opponent sees the Extra Deck as a face-down pile.
      expect(oppExtra.cards.length).toBe(2);
      // Face-down Extra Deck card → identity masked.
      const faceDown = oppExtra.cards[0];
      expect(faceDown.position).toBe(POSITION.FACEDOWN_ATTACK);
      expect(faceDown.cardCode).toBeNull();
      expect(faceDown.name).toBeNull();
    });

    it('should reveal opponent FACE-UP Pendulum monsters in the EXTRA zone (public info)', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      const result = filterMessage(msg, 0) as any;
      const oppExtra = result.data.players[1].zones.find((z: any) => z.zoneId === 'EXTRA');
      const faceUp = oppExtra.cards[1];
      expect(faceUp.position).toBe(POSITION.FACEUP_ATTACK);
      expect(faceUp.cardCode).toBe(1250);
      expect(faceUp.name).toBe('Card 1250');
    });

    it('should sanitize opponent face-down field cards', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      const result = filterMessage(msg, 0) as any;
      const oppS2 = result.data.players[1].zones.find((z: any) => z.zoneId === 'S2');
      expect(oppS2.cards[0].cardCode).toBeNull();
      expect(oppS2.cards[0].name).toBeNull();
      expect(oppS2.cards[0].currentAtk).toBeUndefined();
      expect(oppS2.cards[0].currentDef).toBeUndefined();
      expect(oppS2.cards[0].position).toBe(POSITION.FACEDOWN_DEFENSE); // position preserved
    });

    it('should sanitize opponent Set Spell/Trap reported with combined POS_FACEDOWN (0x0A)', () => {
      const state = boardState();
      const POS_FACEDOWN = (POSITION.FACEDOWN_ATTACK | POSITION.FACEDOWN_DEFENSE) as Position;
      state.players[1].zones.push(zone('S3', [card(1450, POS_FACEDOWN)]));
      const result = filterMessage({ type: 'BOARD_STATE', data: state } as any, 0) as any;
      const oppS3 = result.data.players[1].zones.find((z: any) => z.zoneId === 'S3');
      expect(oppS3.cards[0].cardCode).toBeNull();
      expect(oppS3.cards[0].name).toBeNull();
      expect(oppS3.cards[0].position).toBe(POS_FACEDOWN);
    });

    it('should NOT sanitize a face-up Spell/Trap reported with combined POS_FACEUP (0x05)', () => {
      const state = boardState();
      const POS_FACEUP = (POSITION.FACEUP_ATTACK | POSITION.FACEUP_DEFENSE) as Position;
      state.players[1].zones.push(zone('S4', [card(1460, POS_FACEUP)]));
      const result = filterMessage({ type: 'BOARD_STATE', data: state } as any, 0) as any;
      const oppS4 = result.data.players[1].zones.find((z: any) => z.zoneId === 'S4');
      expect(oppS4.cards[0].cardCode).toBe(1460);
    });

    it('should NOT sanitize opponent face-up field cards', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      const result = filterMessage(msg, 0) as any;
      const oppM2 = result.data.players[1].zones.find((z: any) => z.zoneId === 'M2');
      expect(oppM2.cards[0].cardCode).toBe(1300);
      expect(oppM2.cards[0].currentAtk).toBe(2500);
    });

    it('should pass opponent GY and face-up BANISHED through', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      const result = filterMessage(msg, 0) as any;
      const oppGY = result.data.players[1].zones.find((z: any) => z.zoneId === 'GY');
      const oppBan = result.data.players[1].zones.find((z: any) => z.zoneId === 'BANISHED');
      expect(oppGY.cards[0].cardCode).toBe(1500);
      expect(oppBan.cards[0].cardCode).toBe(1600); // face-up banished — visible
    });

    it('should HIDE an opponent card banished FACE-DOWN', () => {
      const data = boardState();
      // Banish a face-down card in the opponent's (player 1) BANISHED zone.
      data.players[1].zones.push(
        zone('BANISHED', [card(1610, POSITION.FACEDOWN_ATTACK)]),
      );
      const msg = { type: 'BOARD_STATE', data } as any;
      const result = filterMessage(msg, 0) as any;
      const oppBan = result.data.players[1].zones
        .filter((z: any) => z.zoneId === 'BANISHED')
        .flatMap((z: any) => z.cards);
      const hidden = oppBan.find((c: any) => c.position === POSITION.FACEDOWN_ATTACK);
      expect(hidden).toBeDefined();
      expect(hidden.cardCode).toBeNull(); // identity masked
      expect(hidden.name).toBeNull();
    });

    it('should still SHOW the owner their OWN face-down banished card', () => {
      const data = boardState();
      // Player 0 (the recipient) banishes one of their own cards face-down.
      data.players[0].zones.push(
        zone('BANISHED', [card(820, POSITION.FACEDOWN_ATTACK)]),
      );
      const msg = { type: 'BOARD_STATE', data } as any;
      const result = filterMessage(msg, 0) as any;
      const ownBan = result.data.players[0].zones
        .filter((z: any) => z.zoneId === 'BANISHED')
        .flatMap((z: any) => z.cards);
      const own = ownBan.find((c: any) => c.cardCode === 820);
      expect(own).toBeDefined(); // owner sees their own banished card identity
    });

    it('should skip sanitization in omniscient mode', () => {
      const msg = { type: 'BOARD_STATE', data: boardState() } as any;
      const result = filterMessage(msg, 0, true) as any;
      const oppHand = result.data.players[1].zones.find((z: any) => z.zoneId === 'HAND');
      expect(oppHand.cards[0].cardCode).toBe(900); // not hidden
      const oppDeck = result.data.players[1].zones.find((z: any) => z.zoneId === 'DECK');
      expect(oppDeck.cards.length).toBe(1); // not emptied
    });

    it('should handle player with empty zones array', () => {
      const data: BoardStatePayload = {
        turnPlayer: 0, turnCount: 1, phase: 'MAIN1',
        players: [
          { lp: 8000, deckCount: 40, extraCount: 15, zones: [] },
          { lp: 8000, deckCount: 40, extraCount: 15, zones: [] },
        ],
      };
      const msg = { type: 'BOARD_STATE', data } as any;
      const result = filterMessage(msg, 0) as any;
      expect(result).toBeTruthy();
      expect(result.data.players[0].zones).toEqual([]);
      expect(result.data.players[1].zones).toEqual([]);
    });
  });

  describe('STATE_SYNC', () => {
    it('should sanitize identically to BOARD_STATE', () => {
      const data = boardState();
      const bs = filterMessage({ type: 'BOARD_STATE', data } as any, 0) as any;
      const ss = filterMessage({ type: 'STATE_SYNC', data } as any, 0) as any;
      expect(ss.data).toEqual(bs.data);
    });
  });

  // === MSG_CONFIRM_CARDS ===

  describe('MSG_CONFIRM_CARDS', () => {
    it('public reveal: passes through to both players', () => {
      const msg = { type: 'MSG_CONFIRM_CARDS', player: 0, cards: [] } as any;
      expect(filterMessage(msg, 0)).toBe(msg);
      expect(filterMessage(msg, 1)).toBe(msg);
    });

    // Pinning test for the C1 → CONFIRM_DECKTOP unmask follow-up.
    // OcgMessageType.CONFIRM_DECKTOP is mapped to MSG_CONFIRM_CARDS *without*
    // the `private` flag (excavate is public in YGO). This spec asserts that
    // a CONFIRM_DECKTOP-shaped DTO (cardCodes set, location DECK, no private
    // flag) is passed through to the opponent unchanged — they MUST see the
    // cardCodes so the REVEALED CARDS panel works for cards like
    // GMX Applied Experiment where the panel is the only on-screen record.
    it('excavate scenario: cardCodes visible to opponent (no private flag)', () => {
      const msg = {
        type: 'MSG_CONFIRM_CARDS',
        player: 0,
        cards: [
          { cardCode: 18795635, name: 'GMX Applied Experiment #55', player: 0, location: LOCATION.DECK, sequence: 0 },
          { cardCode: 11111111, name: 'Some Dinosaur', player: 0, location: LOCATION.DECK, sequence: 1 },
        ],
      } as any;
      // Owner sees the reveal
      const own = filterMessage(msg, 0) as any;
      expect(own.cards[0].cardCode).toBe(18795635);
      // Opponent ALSO sees the reveal (excavate is public)
      const opp = filterMessage(msg, 1) as any;
      expect(opp.cards[0].cardCode).toBe(18795635);
      expect(opp.cards[0].name).toBe('GMX Applied Experiment #55');
      expect(opp.cards[1].cardCode).toBe(11111111);
    });

    it('private reveal: owner sees cardCodes, opponent sees masked cards', () => {
      const msg = {
        type: 'MSG_CONFIRM_CARDS',
        player: 0,
        private: true,
        cards: [
          { cardCode: 12345, name: 'Foo', player: 0, location: LOCATION.DECK, sequence: 0 },
          { cardCode: 67890, name: 'Bar', player: 0, location: LOCATION.DECK, sequence: 1 },
        ],
      } as any;
      // Owner: passthrough (same reference)
      expect(filterMessage(msg, 0)).toBe(msg);
      // Opponent: cards masked (cardCode=0, name='')
      const opp = filterMessage(msg, 1) as any;
      expect(opp).not.toBe(msg);
      expect(opp.cards[0].cardCode).toBe(0);
      expect(opp.cards[0].name).toBe('');
      expect(opp.cards[1].cardCode).toBe(0);
      expect(opp.cards[1].name).toBe('');
      // Other fields preserved
      expect(opp.player).toBe(0);
      expect(opp.private).toBe(true);
      expect(opp.cards[0].sequence).toBe(0);
    });

    it('private reveal in omniscient mode: passes through unchanged', () => {
      const msg = {
        type: 'MSG_CONFIRM_CARDS',
        player: 0,
        private: true,
        cards: [{ cardCode: 12345, name: 'Foo', player: 0, location: LOCATION.DECK, sequence: 0 }],
      } as any;
      expect(filterMessage(msg, 1, true)).toBe(msg);
    });
  });
});
