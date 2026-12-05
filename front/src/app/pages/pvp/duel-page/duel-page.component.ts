import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, HostListener, inject, isDevMode, OnDestroy, OnInit, signal, TemplateRef, untracked, ViewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, filter, map, Observable, of, switchMap, take, timeout } from 'rxjs';
import { MatIcon } from '@angular/material/icon';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatDialog, MatDialogClose } from '@angular/material/dialog';
import { NotificationService } from '../../../core/services/notification.service';
import { OrientationLockComponent } from '../../../shared/orientation-lock/orientation-lock.component';
import { NavbarCollapseService } from '../../../services/navbar-collapse.service';
import { DuelWebSocketService } from './duel-web-socket.service';
import { DuelTabGuardService } from './duel-tab-guard.service';
import { EMPTY_STRING_SET } from '../types';
import { BoardZone, CardInfo, CardOnField, LOCATION, Phase, Player, SelectBattleCmdMsg, SelectCardMsg, SelectDisfieldMsg, SelectIdleCmdMsg, SelectPlaceMsg, ZoneId } from '../duel-ws.types';
import { BATTLE_ACTION, buildActionableCardsFromBattle, buildActionableCardsFromIdle, CardAction, IDLE_ACTION, isActivateAction } from './idle-action-codes';
import { buildFaceDownZoneKeys } from '../pvp-card.utils';
import { DuelCardArtService } from './duel-card-art.service';
import { locationToZoneId, locationToZoneKey, getZonePillCards, overlayMaterialsToCards } from '../pvp-zone.utils';
import { CardDataCacheService } from './card-data-cache.service';
import { DuelSystemStringsService } from '../duel-system-strings.service';
import { PvpBoardContainerComponent } from './pvp-board-container/pvp-board-container.component';
import { PvpHandRowComponent } from './pvp-hand-row/pvp-hand-row.component';
import { PvpPromptDialogComponent } from './prompts/pvp-prompt-dialog/pvp-prompt-dialog.component';
import { PromptZoneHighlightComponent } from './prompts/prompt-zone-highlight/prompt-zone-highlight.component';
import { PvpZoneBrowserOverlayComponent } from './pvp-zone-browser-overlay/pvp-zone-browser-overlay.component';
import { PvpCardInspectorWrapperComponent } from './pvp-card-inspector-wrapper/pvp-card-inspector-wrapper.component';
import { ActivationMode, PvpActivationToggleComponent } from './pvp-activation-toggle/pvp-activation-toggle.component';
import { CardActionMenuService } from './card-action-menu.service';
import { PromptDerivationService } from './prompt-derivation.service';
import { buildHandChainBadges, buildHandRevealedCards, buildOpponentHandChainData } from './chain-badge.utils';
import { PhaseAnnouncementService } from './phase-announcement.service';
import { AnimationOrchestratorService } from './animation-orchestrator.service';
import { ANIMATION_DATA_SOURCE } from './animation-data-source';
import { CardTravelEngine } from './card-travel-engine.service';
import { BoardEffectsService } from './board-effects.service';
import { FloatRegistryService } from './float-registry.service';
import { ScopeResetDispatcher } from '../projections';
import { DuelContext, devAnimSpeedMultiplier } from './duel-context';
import { DuelLogger } from './duel-logger';
import { BattleAnimationTracker } from './battle-animation-tracker';
import { LpAnimationTracker } from './lp-animation-tracker';
import { ChainResolutionManager } from './chain-resolution-manager';
import { DrawSequenceManager } from './draw-sequence-manager';
import { MoveAnimationRouter } from './move-animation-router';
import { TargetIndicatorManager } from './target-indicator-manager';
import { BufferReplayBuilder } from './buffer-replay-builder';
import { RoomStateMachineService } from './room-state-machine.service';
import { CardInspectionService } from './card-inspection.service';
import { isInsideCardInspector } from './click-outside.utils';
import { DuelConnectionEffectsService } from './duel-connection-effects.service';
import { SoloModeEffectsService } from './solo-mode-effects.service';
import { DuelPromptEffectsService } from './duel-prompt-effects.service';
import { DuelA11yEffectsService } from './duel-a11y-effects.service';
import { DuelLoadingEffectsService } from './duel-loading-effects.service';
import { SOLO_SWITCH_PLAYER_MS, ZONE_BROWSER_CLOSE_MS } from './ui-timing-constants';
import { DuelAnimationBridgeService } from './duel-animation-bridge.service';
import { DuelToastService } from './duel-toast.service';
import { DebugLogService } from './debug-log.service';
import { DuelDebugService } from './duel-debug.service';
import { DuelGameLogService } from './duel-game-log.service';
import { SoloDuelOrchestratorService } from './solo-duel-orchestrator.service';
import { DuelDevStateService } from './duel-dev-hub/duel-dev-state.service';
import { PvpChainOverlayComponent } from './pvp-chain-overlay/pvp-chain-overlay.component';
import { EffectBubbleComponent } from './effect-bubble/effect-bubble.component';
import { GameLogPanelComponent } from './game-log-panel/game-log-panel.component';
import { PvpDuelOverlaysComponent } from './pvp-duel-overlays/pvp-duel-overlays.component';
import { PvpDiceArenaComponent } from './pvp-dice-arena/pvp-dice-arena.component';
import { PvpBoardSkeletonComponent } from './pvp-board-skeleton/pvp-board-skeleton.component';
import { SystemOverlayComponent } from '../../../components/system-overlay/system-overlay.component';
import { ButtonComponent } from '../../../components/button/button.component';
import { AvatarComponent } from '../../../shared/avatar';
import { WaitingRoomSkeletonComponent } from '../../../shared/skel';
import { BoosterDraftComponent } from '../booster/booster-draft.component';
import { RoomDTO } from '../room.types';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

@Component({
  selector: 'app-duel-page',
  templateUrl: './duel-page.component.html',
  styleUrls: ['./duel-page.component.scss', './duel-page-overlays.scss', './duel-page-ui.scss', '../_pvp-overlays.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // `theme-dark` re-déclare les tokens DS sombres (`_tokens-dark-scope.scss`)
  // pour que le duel reste dark même quand `html.theme-light` est actif.
  host: { class: 'theme-dark' },
  providers: [
    ScopeResetDispatcher,
    DuelWebSocketService, CardDataCacheService, DuelTabGuardService,
    DuelLogger, LpAnimationTracker, BattleAnimationTracker, DuelContext,
    ChainResolutionManager, DrawSequenceManager, MoveAnimationRouter, BufferReplayBuilder, TargetIndicatorManager,
    AnimationOrchestratorService, CardTravelEngine, BoardEffectsService, FloatRegistryService, RoomStateMachineService, CardInspectionService,
    DebugLogService, DuelDebugService, DuelGameLogService, SoloDuelOrchestratorService, PhaseAnnouncementService, DuelToastService,
    DuelConnectionEffectsService, SoloModeEffectsService, DuelPromptEffectsService, DuelA11yEffectsService, DuelLoadingEffectsService, DuelAnimationBridgeService,
    DuelCardArtService, CardActionMenuService, PromptDerivationService,
    { provide: ANIMATION_DATA_SOURCE, useExisting: DuelWebSocketService },
  ],
  imports: [
    PvpBoardContainerComponent, PvpHandRowComponent, PvpPromptDialogComponent, PromptZoneHighlightComponent,
    PvpZoneBrowserOverlayComponent, PvpCardInspectorWrapperComponent, PvpActivationToggleComponent,
    MatIcon, MatProgressSpinner,
    MatDialogClose,
    PvpChainOverlayComponent,
    EffectBubbleComponent,
    GameLogPanelComponent,
    PvpDuelOverlaysComponent,
    PvpDiceArenaComponent,
    PvpBoardSkeletonComponent,
    SystemOverlayComponent,
    OrientationLockComponent,
    AvatarComponent, WaitingRoomSkeletonComponent,
    BoosterDraftComponent,
    TranslatePipe,
    ButtonComponent,
  ],
})
export class DuelPageComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  readonly wsService = inject(DuelWebSocketService);
  private readonly notify = inject(NotificationService);
  private readonly translate = inject(TranslateService);
  private readonly navbarCollapse = inject(NavbarCollapseService);
  private readonly dialog = inject(MatDialog);
  private readonly cardDataCache = inject(CardDataCacheService);
  private readonly systemStrings = inject(DuelSystemStringsService);
  readonly tabGuard = inject(DuelTabGuardService);
  private readonly debugService = inject(DuelDebugService);
  // Provided + injected at page level (R10) so the Game Log accumulates from
  // the duel's very first event. A component-level service is instantiated on
  // its FIRST injection — if only the (Lot-4) panel injected it, every event
  // before the panel opens would be lost. Mirrors `DuelDebugService`.
  // `protected` — the mini-toolbar's journal button reads `panelOpen()` /
  // calls `togglePanel()`.
  protected readonly gameLog = inject(DuelGameLogService);
  private readonly elementRef = inject(ElementRef<HTMLElement>);
  readonly orchestrator = inject(SoloDuelOrchestratorService);
  readonly isSoloMode = signal(false);
  forkReplayId: string | null = null;
  forkSeekTo = 0;

  // --- Extracted services ---
  private readonly duelCtx = inject(DuelContext);
  readonly animationService = inject(AnimationOrchestratorService);
  readonly chainManager = inject(ChainResolutionManager);
  readonly drawManager = inject(DrawSequenceManager);
  private readonly cardTravelEngine = inject(CardTravelEngine);
  readonly roomService = inject(RoomStateMachineService);
  readonly cardInspection = inject(CardInspectionService);
  readonly phaseService = inject(PhaseAnnouncementService);
  readonly toastService = inject(DuelToastService);
  private readonly connEffects = inject(DuelConnectionEffectsService);
  private readonly soloEffects = inject(SoloModeEffectsService);
  private readonly promptEffects = inject(DuelPromptEffectsService);
  private readonly a11yEffects = inject(DuelA11yEffectsService);
  private readonly loadingEffects = inject(DuelLoadingEffectsService);
  private readonly animBridge = inject(DuelAnimationBridgeService);

  readonly roomCode = toSignal(this.route.paramMap.pipe(map(params => params.get('roomCode') ?? '')), {
    initialValue: '',
  });

  // Delegate room signals to service
  readonly roomState = this.roomService.roomState;
  readonly room = this.roomService.room;
  readonly browsingOpponent = this.roomService.browsingOpponent;
  readonly countdown = this.roomService.countdown;
  readonly canShare = this.roomService.canShare;
  readonly isCreator = this.roomService.isCreator;
  readonly isJoiner = this.roomService.isJoiner;
  readonly isBooster = this.roomService.isBooster;
  readonly bothBoosterDecksReady = this.roomService.bothBoosterDecksReady;

  // Pseudos resolved for the player HUD — `ownPlayerIndex` is absolute
  // (0 = creator = player1, 1 = joiner = player2), so the mapping is direct.
  readonly playerPseudo = computed(() => {
    const r = this.room();
    if (!r) return '';
    return this.ownPlayerIndex() === 0 ? r.player1.pseudo : (r.player2?.pseudo ?? '');
  });
  readonly opponentPseudo = computed(() => {
    const r = this.room();
    if (!r) return '';
    return this.ownPlayerIndex() === 0 ? (r.player2?.pseudo ?? '') : r.player1.pseudo;
  });

  readonly connectionStatus = this.wsService.connectionStatus;
  readonly isLost = computed(() => this.connectionStatus() === 'lost');
  readonly isReconnecting = computed(() => this.connectionStatus() === 'reconnecting');

  private static readonly MAX_RETRIES = 3;
  private readonly retryCount = signal(0);
  readonly canRetry = computed(() => this.retryCount() < DuelPageComponent.MAX_RETRIES && this.wsService.canRetry());

  // Anti-flicker gate for the resync skeleton — flips to true 200ms after mount
  // unless `sessionPhase` has already resolved (PRE_DUEL on fresh start lands
  // before that, so the timer flip is a no-op). Without the delay, a fresh
  // start would flash the skeleton during the WS handshake RTT before the
  // server sends SESSION_PHASE: PRE_DUEL. Modern pattern (see
  // [[modern-ux-patterns]]: anti-flicker 200ms).
  private static readonly SKELETON_ANTI_FLICKER_MS = 200;
  private readonly _skeletonAllowed = signal(false);

  /** Mount the dice arena when: server explicitly says PRE_DUEL OR we're
   *  in the `creating-duel` room state (no WS yet, fresh start kickoff). */
  readonly showDiceArena = computed(() => {
    const rs = this.roomState();
    if (rs !== 'creating-duel' && rs !== 'connecting' && rs !== 'duel-loading' && rs !== 'active') return false;
    return this.wsService.sessionPhase() === 'PRE_DUEL' || rs === 'creating-duel';
  });

  /** Mount the board skeleton when: server says DUELING (mid-duel resync)
   *  during the connect → duel-loading window, OR sessionPhase is still
   *  unknown after the 200ms anti-flicker window has elapsed (fallback —
   *  catches RTTs that exceed the typical fresh-start handshake). */
  readonly showBoardSkeleton = computed(() => {
    const rs = this.roomState();
    if (rs !== 'connecting' && rs !== 'duel-loading') return false;
    const phase = this.wsService.sessionPhase();
    if (phase === 'DUELING') return true;
    if (phase === null && this._skeletonAllowed()) return true;
    return false;
  });

  // Story 2.3 — Board ready when first BOARD_STATE arrives. EMPTY_DUEL_STATE
  // seeds lp=8000 before the worker has spawned, so gating on lp would flip true
  // immediately and skip the duel-loading screen entirely. Gate on deckCount>0
  // for both players — only a real BOARD_STATE from the worker populates this.
  readonly boardReady = computed(() => {
    const s = this.logicalState();
    return s.players.length === 2 && s.players[0].deckCount > 0 && s.players[1].deckCount > 0;
  });

  // Story 2.4 — Duel loading: thumbnails pre-cached (or all settled with fallback)
  readonly thumbnailsReady = signal(false);
  readonly duelLoadingReady = computed(() => this.boardReady() && this.thumbnailsReady());


  readonly renderedState = computed(() => this.wsService.boardStateView.renderedState());
  readonly logicalState = computed(() => this.wsService.boardStateView.logicalState());
  readonly timerState = this.wsService.timerState;

  // Each player sees only their own timer pool. Reads from
  // timerStatePerPlayer[ownIdx] — the server broadcasts both pools on
  // transitions (turn change, pause, resume), then ticks only the active
  // pool. So the local pool stays frozen on the opponent's turn and ticks
  // down on our own turn — matching the desired UX.
  readonly displayedTimerState = computed(() => {
    if (!this.isSoloMode()) {
      const ownIdx = this.wsService.ocgPlayerIndex();
      if (ownIdx === null) return this.timerState();
      return this.wsService.timerStatePerPlayer()[ownIdx] ?? this.timerState();
    }
    // c6a — SOLO mono-connection. Le pool timer per-player est broadcast
    // omniscient sur la connection unique ; la perspective sélectionne
    // quel pool surface à l'UI.
    const conn = this.orchestrator.connection();
    if (!conn) return this.timerState();
    const activeIdx = this.orchestrator.perspectiveIndex();
    return conn.timerStatePerPlayer()[activeIdx] ?? this.timerState();
  });

  readonly playerHand = computed(() => this.getHandCards(0));
  readonly opponentHand = computed(() => this.getHandCards(1));

  // Delegate animation signals to service
  // β.3 Lot 3.1 / 2.6 — `isAnimating` + `animatingZone` are now projections;
  // expose their read-only `value` signals directly so template bindings
  // and signal-graph consumers (effects, computed) keep the `()` call syntax.
  readonly isAnimating = this.animationService.isAnimating.value;
  readonly animatingZone = this.animationService.animatingZone.value;

  // Notify server when animations complete so it can start the turn timer.
  // Fires on every (pendingPrompt, isAnimating) change: sends immediately if
  // not animating, or defers until the queue drains.
  // F4 (2026-05-31) — pass `prompt.player` explicitly. The prompt's
  // `.player` is by protocol contract identical to the server-side
  // `ctx.pendingPlayer` the gate checks against ; no triangulation needed.
  private readonly _animationsDoneEffect = effect(() => {
    const prompt = this.wsService.pendingPrompt();
    const animating = this.isAnimating();
    if (prompt && !animating) {
      untracked(() => this.wsService.sendAnimationsDone(prompt.player));
    }
  });
  private readonly lpTracker = inject(LpAnimationTracker);
  readonly animatingLpPlayer = this.lpTracker.animatingLpPlayer;

  // Delegate card inspection signals to service
  private readonly artService = inject(DuelCardArtService);

  readonly inspectedCard = this.cardInspection.inspectedCard;
  readonly inspectorForceExpanded = this.cardInspection.inspectorForceExpanded;

  getCardImageUrl(cardCode: number | null): string {
    return this.artService.resolveUrl(cardCode);
  }

  // Prompt-derived state — delegated to component-scoped PromptDerivationService.
  // Re-export the service signals so existing template bindings keep working.
  // The service owns: visiblePrompt, actionablePrompt, hasActivePrompt,
  // isZoneHighlightActive, highlightedZones, zoneInstruction,
  // playerActionableHandIndices, playerActivateHandIndices, tpPassiveMessage.
  // Configured below in the constructor (two-phase init like DuelContext).
  private readonly promptDerivation = inject(PromptDerivationService);
  readonly visiblePrompt = this.promptDerivation.visiblePrompt;
  readonly actionablePrompt = this.promptDerivation.actionablePrompt;
  readonly hasActivePrompt = this.promptDerivation.hasActivePrompt;
  readonly isZoneHighlightActive = this.promptDerivation.isZoneHighlightActive;
  readonly highlightedZones = this.promptDerivation.highlightedZones;
  readonly zoneInstruction = this.promptDerivation.zoneInstruction;
  readonly playerActionableHandIndices = this.promptDerivation.playerActionableHandIndices;
  readonly playerActivateHandIndices = this.promptDerivation.playerActivateHandIndices;
  readonly tpPassiveMessage = this.promptDerivation.tpPassiveMessage;

  // Card Action Menu — delegated to component-scoped CardActionMenuService.
  // Re-export the service signals so the existing template bindings keep
  // working unchanged. The service owns: menuState, effectSubMenu, pilePrompt,
  // menuDisplayActions, plus open/close/onAction/onChildAction/onKeydown
  // /pileResponse logic.
  private readonly cardMenu = inject(CardActionMenuService);
  readonly menuState = this.cardMenu.menuState;
  readonly effectSubMenu = this.cardMenu.effectSubMenu;
  readonly pilePrompt = this.cardMenu.pilePrompt;
  readonly menuDisplayActions = this.cardMenu.menuDisplayActions;

  /** Localized effect-description text for the effect sub-menu child at `index`, or '' when none. */
  effectSubMenuLabel(index: number): string {
    return this.cardMenu.effectSubMenuLabels().get(index) ?? '';
  }

  // Logic merge (pile prompt wins over the visible prompt drained by anim queue).
  private readonly mergedPrompt = computed(() => this.pilePrompt() ?? this.visiblePrompt());

  readonly pileResponseHandler = (data: unknown) =>
    this.cardMenu.pileResponse(data, (pt, payload) => this.wsService.sendResponse(pt, payload));

  // Story 1.7 — Own turn detection
  readonly isOwnTurn = computed(() => this.renderedState().turnPlayer === 0);

  // Wave 3 board enrichment — current actor (who the UI is "addressed to").
  // 'me' = own turn OR active prompt requires my input (responding to opp chain).
  // 'opp' = waiting on opponent (their turn AND no prompt for me).
  // Dev override lives in DuelDevStateService.forcedActor (no-op in prod via _signal()).
  // `protected` because several template bindings read `devState.forced*`
  // overrides. The on-screen dev-hub toggle button was removed (Lot 4f) — the
  // hub stays reachable via Ctrl+Shift+D.
  protected readonly devState = inject(DuelDevStateService);
  protected readonly devMode = isDevMode();
  readonly actor = computed<'me' | 'opp'>(() =>
    this.devState.override(this.devState.forcedActor, () =>
      this.hasActivePrompt() || this.isOwnTurn() ? 'me' : 'opp'
    )
  );

  /** Effective displayed phase — merges the phase-announcement service signal
   *  with the dev hub `forcedPhase` override. Prod-safe via `_signal()` no-op. */
  readonly effectiveDisplayedPhase = computed(() =>
    this.devState.override(this.devState.forcedPhase, () => this.phaseService.displayedPhase())
  );

  /** Effective prompt — merges the real `mergedPrompt` (pile or visible) with
   *  the dev hub `forcedPrompt` override. Prod-safe via `_signal()` no-op. */
  readonly effectivePrompt = computed(() =>
    this.devState.override(this.devState.forcedPrompt, () => this.mergedPrompt())
  );

  // Server-driven: true when opponent has a pending prompt
  readonly waitingForOpponent = this.wsService.waitingForOpponent;

  /** γ Option C PR2 c6f — drives the switch-player button urgent glow.
   *  True when SOLO multiplex AND the OTHER perspective slot (the one the
   *  viewer is NOT looking at) has a pending action — i.e. it's worth
   *  switching to go play it.
   *
   *  ⚠️ Semantics trap (fixed 2026-05-30): `waitingForOpponent[X]` means
   *  "slot X is WAITING for the other player to act" — NOT "slot X has the
   *  action". The server sends `WAITING_RESPONSE{targetPlayer}` to the player
   *  who WAITS (`worker-message-router.ts` / `first-player-coordinator.ts`),
   *  and the front sets `_slots[targetPlayer].waitingForOpponent = true`.
   *  So "the OTHER slot has the action" ⟺ "the CURRENT slot is waiting" ⟺
   *  `waitingForOpponentForSlot(cur)`. Reading `other` (the previous code)
   *  double-inverted and glowed when the CURRENT player had the action.
   *  PvP normal / replay never enter this branch (no other slot). */
  readonly waitingForOpponentOnOtherSlot = computed(() => {
    if (!this.isSoloMode()) return false;
    const cur = this.orchestrator.perspectiveIndex();
    return this.wsService.waitingForOpponentForSlot(cur)();
  });

  /**
   * v3 Phase 5-bis follow-up (2026-06-05, P1) — toolbar P1/P2 button gate.
   *
   * `SoloDuelOrchestratorService.canSwitchPerspective` returns `true`
   * unconditionally post-Phase-5-bis (the prompt + anim + draw gates were
   * mooted by the per-slot routing + the structural locks cleanup in
   * `notifyPerspectiveSwitch`). But the toolbar button still needs ONE
   * upstream gate : the bootstrap window between BOARD_STATE arrival and
   * the dice arena dismissing (`roomState() !== 'active'`). During that
   * window, `_preActivationBuffer` holds MSG_DRAW × 5 parked by the
   * orchestrator ; a `clearTimersAndPolling()` triggered by a switch
   * wipes the buffer (see code review P1, 2026-06-05). Result : the
   * initial draws are lost, the rendered HAND stays empty until the
   * next BOARD_STATE arrives.
   *
   * Gating on `roomState() === 'active'` keeps Phase 5-bis's
   * "always-cliquable mid-anim/mid-prompt" doctrine intact for the
   * duel proper, and prevents the narrow bootstrap repro window.
   *
   * Replay's `togglePerspective` doesn't need this gate — replay has no
   * `roomState` machine and no pre-activation buffer (it goes through
   * `resetForReplaySeek` which clears the buffer regardless).
   */
  readonly canShowSwitchButton = computed(() => {
    if (!this.orchestrator.canSwitchPerspective) return false;
    return this.roomState() === 'active';
  });

  // Story 3.1 — Own player index (0 = player1, 1 = player2)
  // In solo mode, tracks the active connection's player index so the board and badges
  // render from the correct perspective after switching players.
  readonly ownPlayerIndex = computed(() => {
    if (this.isSoloMode()) return this.orchestrator.perspectiveIndex();
    return this.wsService.ocgPlayerIndex() ?? 0;
  });

  /**
   * Active chain links PLUS the not-yet-committed pending entry from the
   * latest MSG_CHAINING. MSG_CHAINING defers committing its link into
   * `activeChainLinks` until the next chain message, so a card the moment it
   * is activated would otherwise be invisible to the hand-reveal builders
   * (z-index drop, missing chain badge between activation and commit).
   * Including the pending entry makes the just-activated card register
   * immediately and stay revealed.
   */
  private readonly chainLinksWithPending = computed(() => {
    const links = this.wsService.activeChainLinks();
    const pending = this.wsService.pendingChainEntry();
    return pending ? [...links, pending] : links;
  });

  /** Chain badges for hand cards: hand index → chain link number (player side). */
  readonly playerHandChainBadges = computed(() =>
    buildHandChainBadges(this.chainLinksWithPending(), this.ownPlayerIndex(), this.wsService.chainPhase(), this.playerHand()),
  );

  /**
   * Player's own hand cards that are part of a chain link (no ≥2-link
   * threshold). Feeds `[revealedCardCodes]` on the player hand row so a card
   * activated from hand — even a lone single-link chain — gets its z-index
   * raised above the fan neighbours instead of staying hidden behind them.
   */
  readonly playerHandRevealedCards = computed(() =>
    buildHandRevealedCards(this.chainLinksWithPending(), this.ownPlayerIndex(), this.playerHand()),
  );

  /** Chain badges + revealed card codes for opponent hand cards in chain. Single pass over links. */
  private readonly opponentHandChainData = computed(() =>
    buildOpponentHandChainData(this.chainLinksWithPending(), this.ownPlayerIndex(), this.wsService.chainPhase(), this.opponentHand()),
  );
  readonly opponentHandChainBadges = computed(() => this.opponentHandChainData().badges);
  readonly opponentHandRevealedCards = computed(() => this.opponentHandChainData().revealed);

  /** X-ray overlay keys for face-down cards owned by the current player (player always at index 0). */
  readonly revealedZoneKeys = computed<ReadonlySet<string>>(() => {
    const keys = buildFaceDownZoneKeys(this.logicalState().players, [0]);
    return keys.size ? keys : EMPTY_STRING_SET;
  });

  // Story 3.4 — Duel result display with reason mapping
  readonly resultOutcome = computed(() => {
    const result = this.wsService.duelResult();
    if (!result) return null;
    const cause = result.reason;
    if (result.winner === null) {
      return { outcome: 'draw' as const, reason: this.mapDuelEndReason(result, false) || 'Draw', cause };
    }
    const isWinner = result.winner === this.ownPlayerIndex();
    const outcome = isWinner ? 'victory' as const : 'defeat' as const;
    const reason = this.mapDuelEndReason(result, isWinner);
    return { outcome, reason, cause };
  });

  // Wave 3 end-flow dev override — `forcedResultOutcome` short-circuits the real
  // computation. Prod-safe via `_signal()` no-op setters; the template reads
  // `effectiveResultOutcome()` so the dev hub can preview all 6 variants live.
  readonly effectiveResultOutcome = computed(() =>
    this.devState.override(this.devState.forcedResultOutcome, () => this.resultOutcome())
  );

  // Story 3.4 — Rematch UI state. `effectiveRematchState` honours the dev hub
  // override (Cat J), prod-safe per `_signal()` factory.
  readonly effectiveRematchState = computed(() =>
    this.devState.override(this.devState.forcedRematchState, () => this.wsService.rematchState())
  );

  readonly rematchButtonLabel = computed(() => {
    if (this.isSoloMode()) {
      return this.wsService.rematchStarting() ? 'Starting...' : 'Rematch';
    }
    switch (this.effectiveRematchState()) {
      case 'idle': return 'Rematch';
      case 'requested': return 'Waiting for opponent...';
      case 'invited': return 'Accept Rematch';
      case 'opponent-left': return 'Opponent left';
      case 'expired': return 'Room expired';
    }
  });

  readonly rematchDisabled = computed(() => {
    if (this.isSoloMode()) return this.wsService.rematchStarting();
    const state = this.effectiveRematchState();
    return state === 'requested' || state === 'opponent-left' || state === 'expired';
  });

  readonly promptSheetExpanded = signal(false);

  readonly preTargetZoneKeys = signal<ReadonlySet<string>>(new Set());

  // Story 1.7 — Activation toggle mode
  readonly activationMode = signal<ActivationMode>('auto');

  // Story 1.7 — Zone browser state
  private zoneBrowserOpenId = 0;
  readonly zoneBrowserState = signal<{
    zoneId: ZoneId;
    cards: CardOnField[];
    playerIndex: number;
    mode: 'browse' | 'action';
    reversed: boolean;
    openId: number;
  } | null>(null);

  // Actionable card codes for the currently open zone browser
  readonly zoneBrowserActionableCodes = computed((): Set<number> => {
    const zb = this.zoneBrowserState();
    const prompt = this.actionablePrompt();
    if (!zb || !prompt || zb.mode !== 'action') return new Set();

    const targetLocation = this.zoneIdToLocation(zb.zoneId);
    if (targetLocation === null) return new Set();

    const allCards: CardInfo[] = [];
    if (prompt.type === 'SELECT_IDLECMD') {
      allCards.push(
        ...prompt.summons, ...prompt.specialSummons, ...prompt.repositions,
        ...prompt.setMonsters, ...prompt.activations, ...prompt.setSpellTraps,
      );
    } else {
      allCards.push(...prompt.attacks, ...prompt.activations);
    }
    return new Set(allCards.filter(c => c.location === targetLocation).map(c => c.cardCode));
  });

  // Story 3.1 — Surrender dialog template ref
  @ViewChild('surrenderDialog') surrenderDialogTpl!: TemplateRef<void>;
  @ViewChild('playerHandRow') private playerHandRow?: PvpHandRowComponent;

  /**
   * The `click` event that opened the zone browser. `onDocumentClick` (which
   * fires later, as the same event bubbles to `document`) skips this exact
   * event so the opening click doesn't immediately close the browser.
   * Reference identity — not a time window — so it survives Zone.js draining
   * microtasks between the pill's listener and the document listener.
   */
  private _zoneBrowserOpeningClick: MouseEvent | null = null;

  // Story 3.1 — duelResult as observable (created in injection context for toObservable)
  private readonly duelResult$ = toObservable(this.wsService.duelResult);



  // Solo player-switch UX gate : applique `.switching` au board-container
  // (opacity 0.3 pendant `--transition-fast` 150ms — cf. duel-page.component.scss)
  // et grise le bouton « Switch player » pour empêcher un double-click pendant
  // la transition. Avant F22 le nom évoquait un « board flip transition »
  // (rotate 180deg sur `.board-host`) qui n'a jamais été implémenté ; le
  // signal sert maintenant uniquement à la transition d'opacité.
  readonly switching = signal(false);
  private switchTimer: ReturnType<typeof setTimeout> | null = null;


  constructor() {
    // Anti-flicker: allow the resync skeleton after 200ms if sessionPhase
    // hasn't resolved yet. Cleared on destroy to avoid a late flip when the
    // user navigates away during the WS handshake.
    const skeletonTimer = setTimeout(
      () => this._skeletonAllowed.set(true),
      DuelPageComponent.SKELETON_ANTI_FLICKER_MS,
    );
    this.destroyRef.onDestroy(() => clearTimeout(skeletonTimer));

    // --- Initialize extracted services ---
    this.roomService.init({ wsService: this.wsService, tabGuard: this.tabGuard });
    this.cardMenu.setOnClose(() => this.playerHandRow?.selectedIndex.set(null));
    this.promptDerivation.configure({
      pendingPrompt: this.wsService.pendingPrompt,
      isAnimating: this.isAnimating,
      queueLength: () => this.wsService.animationQueue().length,
      chainPhase: this.wsService.chainPhase,
      hasPendingChainEntry: () => this.wsService.hasPendingChainEntry(),
      chainEntryAnimating: this.chainManager.chainEntryAnimating,
      chainPromptGateActive: this.chainManager.chainPromptGateActive,
      preActivationBufferActive: () => this.animationService.isPreActivationBufferActive(),
      ownPlayerIndex: this.ownPlayerIndex,
      waitingForOpponent: this.wsService.waitingForOpponent,
      firstPlayerResult: this.wsService.firstPlayerResult,
      diceResult: () => this.wsService.diceResult(),
      diceInProgress: () => this.wsService.diceInProgress(),
      ocgPlayerIndex: () => this.wsService.ocgPlayerIndex(),
    });
    this.duelCtx.configure({
      ownPlayerIndex: () => this.ownPlayerIndex(),
      // Étape 2 (2026-06-12) — composed with the dev-only localStorage
      // override (1 in prod ; see devAnimSpeedMultiplier docblock).
      speedMultiplier: () => (this.activationMode() === 'off' ? 0.5 : 1) * devAnimSpeedMultiplier(),
      isBoardActive: () => this.roomState() === 'active',
    });
    // γ commit 6 — `registerContainer` moved to `PvpBoardContainerComponent.ngAfterViewInit`,
    // which queries `.board-host` (the perspective-flippable subtree).
    // Floats now sit INSIDE the transform so the browser projects them
    // through the board's `rotate(180deg)` in SOLO perspective=1.
    this.cardInspection.init(this.cardDataCache);

    // --- Game Log wiring (Lot 2d / R10 — Palier 0 EventStream) ---
    // Configured here, before the bootstrap below kicks off the WS connection,
    // so the service's perspective + board source + stream subscription are
    // set before the first event reaches the orchestrator's EventStream.
    // `ownPlayerIndex` is absolute (the value the builder relativises event
    // fields against); `logicalState()` is the viewer-relative board the
    // builder consumes.
    this.gameLog.setPerspective(this.ownPlayerIndex());
    this.gameLog.attachBoardSource(() => this.logicalState());
    this.gameLog.attachEventStream(this.animationService.eventStream);
    this.wsService.attachOutOfBandSink(ev => { this.animationService.pushToStream(ev); });
    // `ownPlayerIndex()` is a computed — at construction `ocgPlayerIndex()` is
    // still null (→ 0); it resolves to the real absolute index once the first
    // BOARD_STATE lands. Track it so the journal is rebuilt for the correct
    // viewer (`setPerspective` no-ops when unchanged, rebuilds otherwise).
    effect(() => this.gameLog.setPerspective(this.ownPlayerIndex()));
    // Mutual exclusion with the zone-browser pills — both share the right
    // sidebar flex column; opening the game-log closes any open zone-browser.
    // The predicate gates on `state === 'open'` (panelOpen && !panelClosing),
    // NOT `panelOpen` alone — `panelOpen()` stays true during the 150ms
    // slide-out window, and an `onZonePillRequest` that fires during that
    // window would otherwise tear the just-opened browser back down.
    // The close emulates the click-outside slide-out (add `--closing` class,
    // teardown after `ZONE_BROWSER_CLOSE_MS`) so the exit transition matches
    // the document-click path instead of snapping the overlay away.
    effect(() => {
      const open = this.gameLog.panelOpen() && !this.gameLog.panelClosing();
      if (open && this.zoneBrowserState()) {
        untracked(() => {
          const zoneEl = document.querySelector('app-pvp-zone-browser-overlay');
          zoneEl?.querySelector('.zone-browser')?.classList.add('zone-browser--closing');
          setTimeout(() => this.closeZoneBrowser(), ZONE_BROWSER_CLOSE_MS);
        });
      }
    });
    this.wsService.onStateSync = (msg) => {
      this.animationService.onStateSync();
      // F5/reconnect journal restore — the orchestrator's onStateSync above
      // dispatches DUEL_LIFETIME which clears the local journal via
      // `gameLog.applyReset`. The server attaches a per-perspective snapshot
      // on every STATE_SYNC (see `sendToPlayer` decoration in `ws-write.ts`),
      // so reseed from it AFTER the reset so the clear doesn't clobber what
      // we just restored. Optional for backward-compat with payload sources
      // that don't carry a builder.
      if (msg.gameLogEntries) {
        this.gameLog.restoreFromSnapshot(msg.gameLogEntries);
      }
      // On reconnect (STATE_SYNC), skip the duel-loading phase — thumbnails were
      // already loaded in the previous session; no need to show the loading screen again.
      this.thumbnailsReady.set(true);
      // Silence the phase announcement that would otherwise fire when logicalState is
      // restored by STATE_SYNC. This runs synchronously before Angular effects (microtasks),
      // so lastAnnouncedPhase is already set when the phase effect fires.
      const s = this.wsService.boardStateView.logicalState();
      this.animBridge.silenceCurrentPhase(s.phase, s.turnPlayer);
    };

    // --- Bootstrap room ---
    const code = this.route.snapshot.paramMap.get('roomCode');
    const isFork = this.route.snapshot.queryParamMap.get('fork') === 'true';
    const isSolo = isFork || this.route.snapshot.queryParamMap.get('solo') === 'true';

    if (isFork && code) {
      this.isSoloMode.set(true);
      this.forkReplayId = this.route.snapshot.queryParamMap.get('replayId');
      this.forkSeekTo = parseInt(this.route.snapshot.queryParamMap.get('seekTo') ?? '0', 10);
      // F5-bis (2026-05-31) — fork-solo is now a SOLO multiplex session
      // (collapsed onto the same path as POST /api/duels solo). One token,
      // one socket multiplexed via slot routing. Pre-F5-bis tracked a
      // wsToken2 gate that is gone now (the token never made it to a
      // socket — the front always opened a single connection with
      // wsToken1 only).
      const wsToken1 = history.state?.wsToken1 as string | undefined;
      if (!wsToken1) {
        this.notify.error('error.SOLO_SESSION_EXPIRED');
        this.router.navigate(['/pvp']);
      } else {
        this.orchestrator.init(wsToken1);
        this.roomService.forceState('connecting');
        this.soloEffects.initFork();
      }
    } else if (isSolo && code) {
      this.isSoloMode.set(true);
      const soloTokensKey = `solo-duel-tokens-${code}`;
      const stored = (() => { try { return JSON.parse(sessionStorage.getItem(soloTokensKey) ?? 'null'); } catch { return null; } })();
      const wsToken1 = (history.state?.wsToken1 as string | undefined) ?? stored?.wsToken1;

      // c6a — SOLO QuickDuel debloquée : la garde ne checke plus wsToken2
      // (POST quick-duel server-side passe à 1 token, PR1 A6). Le
      // wsToken2 historique n'est plus persisté en sessionStorage.
      if (!wsToken1) {
        this.notify.error('error.SOLO_SESSION_EXPIRED');
        this.router.navigate(['/pvp']);
      } else {
        const restoredPlayer = (stored?.activePlayer as 0 | 1 | undefined) ?? 0;
        const decklistId = (history.state?.decklistId as number | undefined) ?? (stored?.decklistId as number | undefined) ?? null;
        this.roomService.decklistId = decklistId;
        try { sessionStorage.setItem(soloTokensKey, JSON.stringify({ wsToken1, activePlayer: restoredPlayer, decklistId })); } catch {}
        this.tabGuard.init(code);
        this.tabGuard.broadcast();
        this.orchestrator.init(wsToken1);
        if (restoredPlayer === 1) this.orchestrator.switchPerspective();
        this.roomService.forceState('connecting');
        this.soloEffects.initSolo({ soloTokensKey, wsToken1, roomService: this.roomService, thumbnailsReady: this.thumbnailsReady });
      }
    } else if (code) {
      this.roomService.deckName.set(history.state?.deckName ?? '');
      this.roomService.fetchRoom(code);
    }

    this.navbarCollapse.setNavbarHidden(true);

    this.destroyRef.onDestroy(() => {
      this.navbarCollapse.setNavbarHidden(false);
      this.roomService.destroy();
      this.animationService.destroy();
      if (isSolo && code) {
        try { sessionStorage.removeItem(`solo-duel-tokens-${code}`); } catch {}
      }
      if (this.switchTimer) clearTimeout(this.switchTimer);
      if (this.copyResetTimeout !== null) clearTimeout(this.copyResetTimeout);
      this.phaseService.clear();
      this.cardDataCache.clearCache();
    });

    // Story 5.2 — visibilitychange listener for background tab recovery
    const visibilityHandler = () => {
      if (document.hidden) {
        // No-op on hide — timestamp not needed (grace period is server-side)
      } else {
        // Tab became visible — check connection and request state sync
        if (this.wsService.connectionStatus() === 'connected' && this.roomState() === 'active') {
          this.a11yEffects.markAwaitingStateSync(this.logicalState().turnCount);
          this.wsService.sendRequestStateSync();
        }
      }
    };
    document.addEventListener('visibilitychange', visibilityHandler);
    this.destroyRef.onDestroy(() => document.removeEventListener('visibilitychange', visibilityHandler));

    // A11y effects (extracted to DuelA11yEffectsService)
    this.a11yEffects.initEffects({
      logicalState: this.logicalState,
      resultOutcome: this.resultOutcome,
      displayedTimerState: this.displayedTimerState,
      ownPlayerIndex: this.ownPlayerIndex,
    });

    // Animation bridge effects (extracted to DuelAnimationBridgeService)
    this.animBridge.initEffects({
      logicalState: this.logicalState,
      isAnimating: this.isAnimating,
      roomState: this.roomState,
    });

    // Prompt effects (extracted to DuelPromptEffectsService)
    this.promptEffects.initEffects({ activationMode: this.activationMode, isSoloMode: this.isSoloMode });

    // Loading effects (extracted to DuelLoadingEffectsService)
    this.loadingEffects.initEffects({
      boardReady: this.boardReady,
      duelLoadingReady: this.duelLoadingReady,
      roomState: this.roomState,
      thumbnailsReady: this.thumbnailsReady,
    });

    // Story 3.3 — Connection effects (extracted to DuelConnectionEffectsService)
    this.connEffects.initEffects();

    // Rematch (PvP only) — re-enter the pre-duel dice flow. REMATCH_STARTING
    // pulls the room back to `connecting` so the board+hands hide and the
    // dice arena (mounted across active|connecting) shows the fresh
    // DICE_ROLL prompt, exactly like the first duel. The server re-runs
    // startFirstPlayerPhase. Solo mode has no dice flow — its rematch keeps
    // the same starting player and never shows the arena, so it must NOT be
    // pulled back to `connecting`.
    effect(() => {
      if (this.wsService.rematchStarting() && !this.isSoloMode()) {
        untracked(() => this.roomService.forceState('connecting'));
      }
    });

    // γ Option C PR2 c6g (A32 front) — surface server ERROR payloads as
    // a transient toast. The case 'ERROR' branch in DuelConnection (c4.4)
    // sets `wsService.lastError()` to the message ; this effect renders
    // it via the existing DuelToastService, then clears the signal so
    // the same error never re-fires on subsequent computed re-evals.
    // Only known source today is the prompt-type mismatch from
    // `client-message-router.ts:96` (M28 anti-out-of-sequence gate),
    // but the channel is extensible.
    effect(() => {
      const err = this.wsService.lastError();
      if (err === null) return;
      untracked(() => {
        this.toastService.show({ icon: 'error', lines: [err.message] }, 4000);
        this.wsService.clearLastError();
      });
    });

  }

  ngOnInit(): void {
    // Expose the debug snapshot service on window.__skytrixDebug. No-op in
    // production (the service guards on isDevMode internally). Wire the
    // pre-activation buffer accessor so the snapshot can surface events
    // parked during the dice→board transition.
    this.debugService.preActivationBufferAccessor =
      () => this.animationService.preActivationBufferSnapshot();
    // γ-c c10 — surface the current pendingPrompt discriminator so the
    // snapshot reveals why a `switchPerspective` no-op'd (convention
    // §5.2 POC guard). Critical for diagnosing user-facing "switch
    // button does nothing" reports.
    this.debugService.pendingPromptTypeAccessor = () => {
      const p = this.wsService.pendingPrompt();
      return p ? (p as { type?: string }).type ?? null : null;
    };
    // v4 Phase 0 — eventStream accessor for PvP↔Replay parity test.
    this.debugService.eventStreamAccessor =
      () => this.animationService.eventStream();
    this.debugService.bindToWindow();
  }

  ngOnDestroy(): void {
    this.debugService.unbindFromWindow();
  }

  // --- Template-facing delegations to roomService ---

  deckName(): string {
    return this.roomService.deckName();
  }

  copyRoomLink(): void {
    this.roomService.copyRoomLink();
  }

  // Phase 1.7 — Waiting Room copy feedback: flashes the button as "Copied ✓"
  // for COPY_FEEDBACK_MS, then reverts. setTimeout fires after the duel page
  // is gone? No risk: the signal write on a detached component is a no-op
  // beyond a single Angular tick, and no DOM is updated. Cheap enough not
  // to need explicit DestroyRef teardown.
  copyRoomCode(): void {
    this.copyRoomCodeAction();
  }

  readonly justCopied = signal(false);
  private copyResetTimeout: ReturnType<typeof setTimeout> | null = null;

  private copyRoomCodeAction(): void {
    const code = this.room()?.roomCode;
    if (!code) return;
    try {
      navigator.clipboard?.writeText(code);
    } catch {
      // Older browsers / restrictive permissions — silent: the value is
      // visible on screen for the user to select manually.
      return;
    }
    this.justCopied.set(true);
    if (this.copyResetTimeout !== null) clearTimeout(this.copyResetTimeout);
    this.copyResetTimeout = setTimeout(() => {
      this.justCopied.set(false);
      this.copyResetTimeout = null;
    }, 1800);
  }

  shareRoom(): void {
    this.roomService.shareRoom();
  }

  leaveRoom(): void {
    this.roomService.leaveRoom();
  }

  /** Booster room: the player marked ready / went back to editing. */
  onBoosterRoomUpdated(room: RoomDTO): void {
    this.roomService.applyRoomUpdate(room);
  }

  startDuel(): void {
    this.roomService.startDuel();
  }

  kickPlayer(): void {
    this.roomService.kickPlayer();
  }

  retry(): void {
    this.retryCount.update(c => c + 1);
    this.wsService.retryConnection();
  }

  private endRoomIfNeeded(): void {
    if (this.wsService.duelResult()) return;
    const code = this.roomCode();
    if (code) {
      this.http.post(`/api/rooms/${code}/end`, {}).subscribe();
    }
  }

  backToLobby(): void {
    this.endRoomIfNeeded();
    try { localStorage.removeItem('duel-reconnect-token'); } catch {}
    this.router.navigate(['/pvp']);
  }

  onRematchClick(): void {
    this.wsService.sendRematchRequest();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    // The click that opened the browser is still bubbling to `document` here —
    // skip it. Identified by reference: the very event passed to onZonePillRequest.
    if (event === this._zoneBrowserOpeningClick || !this.zoneBrowserState()) return;
    if (isInsideCardInspector(event.target)) return;
    const zoneEl = document.querySelector('app-pvp-zone-browser-overlay');
    if (!zoneEl || !zoneEl.contains(event.target as Node)) {
      zoneEl?.querySelector('.zone-browser')?.classList.add('zone-browser--closing');
      setTimeout(() => this.closeZoneBrowser(), ZONE_BROWSER_CLOSE_MS);
    }
  }

  @HostListener('document:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    if (event.key === 's' && this.isSoloMode() && !event.ctrlKey && !event.altKey && !event.metaKey) {
      this.switchPlayerWithTransition();
    }

    if (event.key === 'Escape') {
      if (this.menuState()) this.closeCardActionMenu();
      else if (this.zoneBrowserState()) this.closeZoneBrowser();
      else if (this.forkReplayId) this.returnToReplay();
      else this.onSurrenderClick();
      event.preventDefault();
    }
  }

  switchPlayerWithTransition(): void {
    if (this.switching()) return;
    this.switching.set(true);
    this.orchestrator.switchPerspective();
    this.switchTimer = setTimeout(() => this.switching.set(false), SOLO_SWITCH_PLAYER_MS);
  }

  // --- Card Action Menu — thin delegations to CardActionMenuService ---

  openCardActionMenu(element: HTMLElement, actions: CardAction[], promptType: 'SELECT_IDLECMD' | 'SELECT_BATTLECMD'): void {
    this.cardMenu.open(element, actions, promptType);
  }

  closeCardActionMenu(): void {
    this.cardMenu.close();
  }

  onMenuAction(action: CardAction, event?: MouseEvent): void {
    // Preserve the actionablePrompt() guard — leaf actions need an active
    // SELECT_IDLECMD/SELECT_BATTLECMD to send a response. Children branches
    // (pile / sub-menu) are unconditional.
    if (!action.children && !this.actionablePrompt()) return;
    this.cardMenu.onAction(action, (pt, payload) => this.wsService.sendResponse(pt, payload), event);
  }

  onMenuChildAction(action: CardAction): void {
    this.cardMenu.onChildAction(action, (pt, payload) => this.wsService.sendResponse(pt, payload));
  }

  onMenuKeydown(event: KeyboardEvent): void {
    this.cardMenu.onKeydown(event);
  }

  // --- Board container handlers ---

  onBoardActionResponse(event: { action: number; index: number | null }): void {
    const prompt = this.actionablePrompt();
    if (!prompt) return;
    this.wsService.sendResponse(prompt.type, { action: event.action, index: event.index });
  }

  onBoardMenuRequest(event: { zoneId: ZoneId; element: HTMLElement; actions: CardAction[] }): void {
    const prompt = this.actionablePrompt();
    if (!prompt) return;
    this.openCardActionMenu(event.element, event.actions, prompt.type);
  }

  onZonePillRequest(event: { zoneId: ZoneId; playerIndex: number; sourceEvent: MouseEvent }): void {
    const player = this.logicalState().players[event.playerIndex];
    if (!player) return;
    // Mutual exclusion with the game-log panel — both share the right-sidebar
    // flex column; opening one closes the other so they never stack.
    if (this.gameLog.panelOpen()) this.gameLog.beginPanelClose();
    // Tag the originating click so onDocumentClick skips it as it keeps bubbling.
    this._zoneBrowserOpeningClick = event.sourceEvent;
    const isPile = event.zoneId === 'GY' || event.zoneId === 'BANISHED' || event.zoneId === 'EXTRA';
    this.zoneBrowserState.set({
      zoneId: event.zoneId,
      cards: getZonePillCards(player.zones, event.zoneId),
      playerIndex: event.playerIndex,
      mode: 'browse',
      reversed: isPile,
      openId: ++this.zoneBrowserOpenId,
    });
  }

  // Opens an XYZ monster's overlay materials in the zone-browser as a
  // browsable pile (pseudo-zone 'XYZ'). Reuses the zone-browser plumbing.
  onXyzOverlayRequest(event: { materials: number[]; playerIndex: number; sourceEvent: MouseEvent }): void {
    if (event.materials.length === 0) return;
    if (this.gameLog.panelOpen()) this.gameLog.beginPanelClose();
    this._zoneBrowserOpeningClick = event.sourceEvent;
    this.zoneBrowserState.set({
      zoneId: 'XYZ',
      cards: overlayMaterialsToCards(event.materials),
      playerIndex: event.playerIndex,
      mode: 'browse',
      reversed: false,
      openId: ++this.zoneBrowserOpenId,
    });
  }

  // Story 1.7 — Hand card action handler
  onPlayerHandAction(event: { index: number; element: HTMLElement }): void {
    const prompt = this.actionablePrompt();
    if (!prompt) return;
    const actionMap = prompt.type === 'SELECT_IDLECMD'
      ? buildActionableCardsFromIdle(prompt)
      : buildActionableCardsFromBattle(prompt);
    const key = `${LOCATION.HAND}-${event.index}`;
    const actions = actionMap.get(key) ?? [];
    if (actions.length > 0) {
      this.openCardActionMenu(event.element, actions, prompt.type);
    }
  }

  // --- Card inspection delegations ---

  async inspectCardByCode(cardCode: number, forceExpanded = false): Promise<void> {
    await this.cardInspection.inspectByCode(cardCode, forceExpanded);
  }

  async onCardInspectRequest(event: { cardCode: number; liveCard?: CardOnField; forceExpanded?: boolean; companion?: boolean }): Promise<void> {
    // Left click always inspects ; `companion` marks an inspect opened next to
    // an action menu (skipped on narrow viewports — see CardInspectionService).
    // Long-press / SELECT_CHAIN dblclick set `forceExpanded`.
    await this.cardInspection.inspectByCode(event.cardCode, event.forceExpanded ?? false, event.liveCard, event.companion ?? false);
  }

  async onLongPressInspect(event: { cardCode: number; liveCard?: CardOnField; companion?: boolean }): Promise<void> {
    // Kept for F23 binding compatibility — `pvp-prompt-dialog` subscribes
    // to a child output named `longPressInspect` via string lookup. Also
    // carries the prompt grid's left-click inspect (`companion: true`).
    await this.cardInspection.inspectByCode(event.cardCode, true, event.liveCard, event.companion ?? false);
  }

  onPreTargetCards(cards: CardInfo[]): void {
    if (cards.length === 0) {
      this.preTargetZoneKeys.set(new Set());
      return;
    }
    // F6 (2026-05-31) — route absolute→relative via duelCtx.relativePlayer
    // for perspective discipline. See docs/duel/perspective.md → "Perspective Convention".
    const keys = new Set(cards.map(c => {
      const relPlayer = this.duelCtx.relativePlayer(c.player);
      return locationToZoneKey(c.location, c.sequence, relPlayer);
    }));
    this.preTargetZoneKeys.set(keys);
  }

  async onOpponentHandInspect(event: { cardCode: number }): Promise<void> {
    if (!event.cardCode) {
      this.cardInspection.showUnknownCard();
    } else {
      await this.cardInspection.inspectByCode(event.cardCode);
    }
  }

  closeInspector(): void {
    this.cardInspection.close();
  }

  // Story 1.7 — Zone browser methods
  closeZoneBrowser(openId?: number): void {
    // If openId is provided, only close if it still matches the current browser session.
    // This prevents a stale close (from click-outside animation timeout) from killing
    // a newly opened zone browser.
    if (openId != null && this.zoneBrowserState()?.openId !== openId) return;
    this.zoneBrowserState.set(null);
    // Drop the retained opening-click reference — it pins the click's target
    // DOM subtree for the component lifetime otherwise. Safe once the browser
    // is closed: the guard in onDocumentClick early-returns when there is no
    // zoneBrowserState anyway.
    this._zoneBrowserOpeningClick = null;
  }

  // Direction B (Master Duel-style, 2026-06-05) — primary tap from the
  // zone-browser. Routing :
  //   · idle (no prompt, or no live zone-browser state — defensive)
  //     → tap = inspect.
  //   · prompt active + card has at least one action → open the action
  //     menu (close browser first).
  //   · prompt active + card has no action → B2 fallback = inspect.
  // The explicit inspect gesture (long-press / right-click) skips this
  // dispatcher entirely and lands on `inspectCardByCode` via the
  // overlay's `(inspectCard)` output.
  onZoneBrowserAction(event: { cardCode: number; sequence: number; element: HTMLElement }): void {
    const prompt = this.actionablePrompt();
    const zb = this.zoneBrowserState();
    if (!prompt || !zb) {
      void this.inspectCardByCode(event.cardCode);
      return;
    }

    const targetLocation = this.zoneIdToLocation(zb.zoneId);
    if (targetLocation === null) {
      void this.inspectCardByCode(event.cardCode);
      return;
    }

    const actions = this.collectActionsForCardCode(event.cardCode, targetLocation, event.sequence, prompt);

    if (actions.length > 0) {
      this.closeZoneBrowser();
      this.openCardActionMenu(event.element, actions, prompt.type);
      // Detail shown alongside the menu (desktop only — companion inspect).
      void this.cardInspection.inspectByCode(event.cardCode, false, null, true);
    } else {
      void this.inspectCardByCode(event.cardCode);
    }
  }

  // Story 3.1 — Surrender
  private surrenderDialogOpen = false;

  onSurrenderClick(): void {
    if (this.surrenderDialogOpen) return;
    this.confirmSurrender().subscribe();
  }

  returnToReplay(): void {
    if (!this.forkReplayId) return;
    // Audit 2026-06-11 #16 — leaving a LIVE fork is abandoning it. Surrender
    // first so the server ends the duel + reaps worker/session immediately,
    // instead of leaning on the 5-min SOLO orphan deadline.
    if (!this.wsService.duelResult()) this.wsService.sendSurrender();
    this.router.navigate(['/pvp/replay', this.forkReplayId], {
      queryParams: { seekTo: this.forkSeekTo },
    });
  }

  confirmSurrender(): Observable<boolean> {
    if (this.surrenderDialogOpen) return of(false);
    this.surrenderDialogOpen = true;
    const dialogRef = this.dialog.open(this.surrenderDialogTpl, {
      role: 'alertdialog',
      ariaLabel: 'Surrender confirmation',
      width: '320px',
      // `--surrender` (not `--danger`): the template paints its own framed
      // `.surrender-dialog` surface, so the Material container is forced
      // transparent in `_cdk-overrides.scss`. Generic `--danger` dialogs
      // (ConfirmDialogComponent) keep the opaque container background.
      panelClass: ['pvp-dialog-panel', 'pvp-dialog-panel--surrender'],
      // Wave 3: Cancel button autofocus (anti-mistap). The Surrender button
      // is first in DOM (tab order) but Cancel is the visual/anti-action default.
      // The Cancel CTA is an <app-button variant="primary"> — focus its inner
      // interactive element (`.btn__el`), the host itself is not focusable.
      autoFocus: '.btn--primary .btn__el',
      disableClose: false,
    });
    return dialogRef.afterClosed().pipe(
      switchMap(confirmed => {
        this.surrenderDialogOpen = false;
        if (!confirmed) return of(false);
        this.wsService.sendSurrender();
        return this.duelResult$.pipe(
          filter(r => !!r),
          take(1),
          map(() => true),
          timeout(5000),
          catchError(() => of(true)),
        );
      }),
    );
  }

  onZoneSelected(zoneKey: string): void {
    const p = this.wsService.pendingPrompt();
    if (p?.type !== 'SELECT_PLACE' && p?.type !== 'SELECT_DISFIELD') return;
    const prompt = p as SelectPlaceMsg | SelectDisfieldMsg;
    // F6 (2026-05-31) — route absolute→relative via duelCtx.relativePlayer
    // for perspective discipline. See docs/duel/perspective.md → "Perspective Convention".
    const place = prompt.places.find(pl => {
      const id = locationToZoneId(pl.location, pl.sequence);
      const relPlayer = this.duelCtx.relativePlayer(pl.player);
      return id ? `${id}-${relPlayer}` === zoneKey : false;
    });
    if (place) {
      this.wsService.sendResponse(prompt.type, { places: [place] });
    }
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private collectActionsForCardCode(
    cardCode: number, targetLocation: number, targetSequence: number,
    prompt: SelectIdleCmdMsg | SelectBattleCmdMsg,
  ): CardAction[] {
    const result: CardAction[] = [];
    const addMatches = (cards: CardInfo[], label: string, actionCode: number) => {
      cards.forEach((card, idx) => {
        if (card.cardCode === cardCode && card.location === targetLocation && card.sequence === targetSequence) {
          result.push({ label, actionCode, index: idx });
        }
      });
    };
    // Special Summon entries sourced from pendulum scales (SZONE seq 0/4 in
    // MR5) get the 'Pendulum Summon' label; same dedup discipline as
    // buildActionableCardsFromIdle (OCG emits N identical entries when an
    // effect grants extra Pendulum Summons; YGO doesn't distinguish "which
    // use" the player consumes).
    const addSpecialSummonMatches = (cards: CardInfo[]) => {
      const seenPendulum = new Set<string>();
      cards.forEach((card, idx) => {
        if (card.cardCode !== cardCode || card.location !== targetLocation || card.sequence !== targetSequence) return;
        const isPendulum = card.location === LOCATION.SZONE && (card.sequence === 0 || card.sequence === 4);
        if (isPendulum) {
          const dedupKey = `${card.cardCode}-${card.location}-${card.sequence}`;
          if (seenPendulum.has(dedupKey)) return;
          seenPendulum.add(dedupKey);
        }
        result.push({
          label: isPendulum ? 'Pendulum Summon' : 'Special Summon',
          actionCode: IDLE_ACTION.SPECIAL_SUMMON,
          index: idx,
        });
      });
    };
    if (prompt.type === 'SELECT_IDLECMD') {
      addMatches(prompt.summons, 'Normal Summon', IDLE_ACTION.SUMMON);
      addSpecialSummonMatches(prompt.specialSummons);
      addMatches(prompt.repositions, 'Change Position', IDLE_ACTION.REPOSITION);
      addMatches(prompt.setMonsters, 'Set', IDLE_ACTION.SET_MONSTER);
      addMatches(prompt.activations, 'Activate Effect', IDLE_ACTION.ACTIVATE);
      addMatches(prompt.setSpellTraps, 'Set', IDLE_ACTION.SET_SPELLTP);
    } else {
      addMatches(prompt.attacks, 'Attack', BATTLE_ACTION.ATTACK);
      addMatches(prompt.activations, 'Activate Effect', BATTLE_ACTION.ACTIVATE);
    }
    return result;
  }

  private zoneIdToLocation(zoneId: ZoneId): number | null {
    switch (zoneId) {
      case 'GY': return LOCATION.GRAVE;
      case 'BANISHED': return LOCATION.BANISHED;
      case 'EXTRA': return LOCATION.EXTRA;
      default: return null;
    }
  }


  private getHandCards(playerIndex: number): CardOnField[] {
    const player = this.renderedState().players[playerIndex];
    if (!player) return [];
    const handZone = player.zones.find((z: BoardZone) => z.zoneId === 'HAND');
    return handZone?.cards ?? [];
  }

  /**
   * Localizes the duel-end reason. When the engine ended the duel naturally
   * (MSG_WIN), `winReasonCode` carries the raw OCGCore `!victory` code — that
   * resolves to the exact reason (LP=0 / deck-out / Exodia) via the bundled
   * FR/EN tables. Otherwise (or when the code has no table entry) it falls
   * back to the `duel.reason.*` i18n path keyed off the coarse `reason`.
   */
  private mapDuelEndReason(result: { reason: string; winReasonCode?: number }, isWinner: boolean): string {
    if (result.winReasonCode != null) {
      const resolved = this.systemStrings.resolveWinReason(result.winReasonCode);
      if (resolved) return resolved;
    }
    // U24 — SOLO inactivity: the viewer IS both players, so "Opponent was inactive" /
    // "You were inactive" is ambiguous. Surface the actual cause (server anti-leak
    // timeout, not gameplay loss) via a SOLO-only key.
    if (result.reason === 'inactivity' && this.isSoloMode()) {
      return this.translate.instant('duel.reason.inactivity_solo');
    }
    const side = isWinner ? 'winner' : 'loser';
    const key = `duel.reason.${result.reason}.${side}`;
    const translated = this.translate.instant(key);
    return translated !== key ? translated : this.translate.instant('duel.reason.unknown');
  }

}
