import {
  ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, Injector, isDevMode, OnDestroy, OnInit, signal, untracked, viewChild,
} from '@angular/core';
import { zoneBrowserRequestOutcome, zoneBrowserSourceKey } from '../duel-page/zone-browser-source';
import { ActivatedRoute, Router } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import { AvatarComponent } from '../../../shared/avatar/avatar.component';

import { ReplayConnectionService } from './replay-connection.service';
import { ReplayForkService } from './replay-fork.service';
import { ReplayTransportService } from './replay-transport.service';
import { TimelineBarComponent, HIDDEN_SUB_EVENT_LABELS, type ZoomLevel } from './timeline-bar/timeline-bar.component';
import { TransportBarComponent } from './transport-bar/transport-bar.component';
import { TimelineStepperComponent } from './timeline-stepper/timeline-stepper.component';
import { TurnPickerSheetComponent } from './turn-picker-sheet/turn-picker-sheet.component';
import { ReplayTopbarComponent } from './topbar/replay-topbar.component';
import { ReplayLoadingSkeletonComponent } from './loading-skeleton/replay-loading-skeleton.component';
import { ReplayEndOverlayComponent } from './end-overlay/replay-end-overlay.component';
import { ReplayCheatSheetComponent } from './cheat-sheet/replay-cheat-sheet.component';
import { ReplayBottomSheetComponent } from './bottom-sheet/replay-bottom-sheet.component';
import { SubEventPickerSheetComponent } from './sub-event-picker-sheet/sub-event-picker-sheet.component';
import { BoardSwipeNavigatorDirective } from './board-swipe-navigator.directive';
import { deriveOutcome, type ReplayOutcome } from './replay-outcome.util';
import type { ReplayMetadataMsg } from '../duel-ws-replay.types';
import { AuthService } from '../../../services/auth.service';
import { LoaderService } from '../../../services/loader.service';
import { NotificationService } from '../../../core/services/notification.service';
import { OrientationLockComponent } from '../../../shared/orientation-lock/orientation-lock.component';
import { BackFabComponent } from '../../../components/back-fab/back-fab.component';
import { NavbarCollapseService } from '../../../services/navbar-collapse.service';
import { ReducedMotionService } from '../../../services/reduced-motion.service';
import { CURRENT_USER_KEY } from '../../../core/utilities/auth.constants';
import { EMPTY_ZONE_SET, EMPTY_STRING_SET, EMPTY_ARRAY } from '../types';
import type { DuelState } from '../types';
import type { ReplayStreamNavEntry, TurnMeta } from '../replay-ws.types';
import type { CardOnField, SelectPlaceMsg, SelectDisfieldMsg, PlaceOption, ZoneId } from '../duel-ws.types';
import { buildFaceDownZoneKeys, preloadCardImages } from '../pvp-card.utils';
import { buildHandChainBadges, buildHandRevealedCards, buildOpponentHandChainData } from '../duel-page/chain-badge.utils';
import type { Player } from '../duel-ws.types';
import { locationToZoneId, getZonePillCards, overlayMaterialsToCards } from '../pvp-zone.utils';
import { PvpBoardContainerComponent } from '../duel-page/pvp-board-container/pvp-board-container.component';
import { PvpHandRowComponent } from '../duel-page/pvp-hand-row/pvp-hand-row.component';
import { PvpCardInspectorWrapperComponent } from '../duel-page/pvp-card-inspector-wrapper/pvp-card-inspector-wrapper.component';
import { PvpZoneBrowserOverlayComponent } from '../duel-page/pvp-zone-browser-overlay/pvp-zone-browser-overlay.component';
import { CardDataCacheService } from '../duel-page/card-data-cache.service';
import { CardInspectionService } from '../duel-page/card-inspection.service';
import { CardTravelEngine } from '../duel-page/card-travel-engine.service';
import { BoardEffectsService } from '../duel-page/board-effects.service';
import { FloatRegistryService } from '../duel-page/float-registry.service';
import { DuelCardArtService } from '../duel-page/duel-card-art.service';
import { DebugLogService } from '../duel-page/debug-log.service';
import { DuelDebugService } from '../duel-page/duel-debug.service';
import { DuelGameLogService } from '../duel-page/duel-game-log.service';
import { DuelWebSocketService } from '../duel-page/duel-web-socket.service';
import { AnimationOrchestratorService } from '../duel-page/animation-orchestrator.service';
import { PhaseAnnouncementService } from '../duel-page/phase-announcement.service';
import { DuelToastService } from '../duel-page/duel-toast.service';
import { ANIMATION_DATA_SOURCE } from '../duel-page/animation-data-source';
import { DuelContext, devAnimSpeedMultiplier } from '../duel-page/duel-context';
import { DuelLogger } from '../duel-page/duel-logger';
import { BattleAnimationTracker } from '../duel-page/battle-animation-tracker';
import { LpAnimationTracker } from '../duel-page/lp-animation-tracker';
import { ChainResolutionManager } from '../duel-page/chain-resolution-manager';
import { DrawSequenceManager } from '../duel-page/draw-sequence-manager';
import { MoveAnimationRouter } from '../duel-page/move-animation-router';
import { TargetIndicatorManager } from '../duel-page/target-indicator-manager';
import { BufferReplayBuilder } from '../duel-page/buffer-replay-builder';
import { ScopeResetDispatcher } from '../projections';
import { PvpChainOverlayComponent } from '../duel-page/pvp-chain-overlay/pvp-chain-overlay.component';
import { EffectBubbleComponent } from '../duel-page/effect-bubble/effect-bubble.component';
import { GameLogPanelComponent } from '../duel-page/game-log-panel/game-log-panel.component';
import { PvpDuelOverlaysComponent } from '../duel-page/pvp-duel-overlays/pvp-duel-overlays.component';
import { PvpPromptDialogComponent } from '../duel-page/prompts/pvp-prompt-dialog/pvp-prompt-dialog.component';
import { MockDuelConnection } from './mock-duel-connection';

@Component({
  selector: 'app-replay-page',
  templateUrl: './replay-page.component.html',
  styleUrl: './replay-page.component.scss',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    // ScopeResetDispatcher — required by the orchestrator + every
    // `ResetTarget` manager (Chain, Lp, Battle, GameLog, TargetIndicator).
    // Without it, `resetForReplaySeek` would not fan out the
    // PERSPECTIVE_LIFETIME reset, leaving projections like
    // `OverlayShowReadyProjection` with stale chainId entries across a
    // seek (bug 2026-06-03: post-seek replays the chain with overlay
    // firing instantly because `_ready.has(chainIndex)` returned true
    // from the residual set).
    ScopeResetDispatcher,
    ReplayConnectionService, ReplayForkService, ReplayTransportService,
    CardDataCacheService, CardInspectionService, CardTravelEngine, BoardEffectsService, FloatRegistryService, DuelCardArtService,
    DuelLogger, LpAnimationTracker, BattleAnimationTracker, DuelContext,
    ChainResolutionManager, DrawSequenceManager, MoveAnimationRouter, BufferReplayBuilder, TargetIndicatorManager,
    AnimationOrchestratorService, PhaseAnnouncementService, DuelToastService,
    DebugLogService, DuelDebugService, DuelGameLogService,
    DuelWebSocketService, // Required by PvpPromptDialogComponent
    // v4 Phase 5 (2026-06-05) — `MockDuelConnection` is the SOLE data
    // source for the animation pipeline ; `ReplayDuelAdapter` retired.
    // The mock takes the `ANIMATION_DATA_SOURCE` token + exposes the
    // UI-facing surfaces (`busy`, `pendingPrompt`, `activeHint`,
    // `activeConfirmedCards`, `activePlayer`, `activeResponse`,
    // `perspectiveIndex`) that the template + computed locals consume.
    // Strict "Replay = PvP readonly" doctrine — same DuelEventProcessor
    // semantics as a live PvP connection, no replay-specific step queue.
    //
    // Factory: instantiates the mock with the page-level `DuelContext`
    // for perspective swap (so a viewer-perspective flip reaches the
    // mock's `_maybeSwapBoardState` path, mirroring PvP SOLO multiplex).
    {
      provide: MockDuelConnection,
      useFactory: (logger: DuelLogger, ctx: DuelContext) =>
        new MockDuelConnection({ logger, duelCtx: { perspective: () => ctx.perspective() } }),
      deps: [DuelLogger, DuelContext],
    },
    { provide: ANIMATION_DATA_SOURCE, useExisting: MockDuelConnection },
  ],
  imports: [
    PvpBoardContainerComponent, PvpHandRowComponent, PvpCardInspectorWrapperComponent,
    PvpZoneBrowserOverlayComponent,
    TimelineBarComponent, TransportBarComponent,
    PvpPromptDialogComponent, PvpChainOverlayComponent, EffectBubbleComponent, GameLogPanelComponent, PvpDuelOverlaysComponent,
    OrientationLockComponent,
    BackFabComponent,
    ReplayTopbarComponent, ReplayLoadingSkeletonComponent,
    ReplayEndOverlayComponent, ReplayCheatSheetComponent, ReplayBottomSheetComponent,
    TimelineStepperComponent, TurnPickerSheetComponent, SubEventPickerSheetComponent,
    BoardSwipeNavigatorDirective,
    NgTemplateOutlet,
    MatIconModule,
    AvatarComponent,
    TranslateModule,
  ],
  host: {
    '[class.is-narrow]': 'isNarrow()',
    // `theme-dark` re-déclare les tokens DS sombres (`_tokens-dark-scope.scss`)
    // pour que le replay viewer reste dark même quand `html.theme-light` est actif.
    'class': 'theme-dark',
  },
})
export class ReplayPageComponent implements OnInit, OnDestroy {
  readonly replayConnection = inject(ReplayConnectionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  private readonly authService = inject(AuthService);
  private readonly loaderService = inject(LoaderService);
  private readonly navbarCollapse = inject(NavbarCollapseService);
  private readonly reducedMotion = inject(ReducedMotionService);
  private readonly translate = inject(TranslateService);
  private readonly cardDataCache = inject(CardDataCacheService);
  private readonly cardInspection = inject(CardInspectionService);
  private readonly cardTravel = inject(CardTravelEngine);
  private readonly injector = inject(Injector);
  private readonly elementRef = inject(ElementRef);
  private readonly duelCtx = inject(DuelContext);
  private readonly duelLogger = inject(DuelLogger);
  private readonly debugService = inject(DuelDebugService);
  // Provided + injected at page level (R10) so the Game Log accumulates from
  // the replay's very first event — a component-level service is instantiated
  // on its first injection. Mirrors `DuelDebugService`.
  readonly gameLog = inject(DuelGameLogService);
  /** Anim-pipeline v4 — the sole data source for the animation pipeline
   *  (bound to the `ANIMATION_DATA_SOURCE` token). Replaces the legacy
   *  `ReplayDuelAdapter` (retired Phase 5). Strict "Replay = PvP readonly"
   *  doctrine — runs the same processor / orchestrator / managers as a
   *  live PvP `DuelConnection`. */
  readonly mockConn = inject(MockDuelConnection);
  readonly orchestrator = inject(AnimationOrchestratorService);
  readonly chainManager = inject(ChainResolutionManager);
  readonly drawManager = inject(DrawSequenceManager);
  readonly lpTracker = inject(LpAnimationTracker);
  readonly phaseService = inject(PhaseAnnouncementService);
  readonly toastService = inject(DuelToastService);
  readonly fork = inject(ReplayForkService);
  readonly transport = inject(ReplayTransportService);

  /**
   * `viewChild` signal for the chain overlay template ref (`#chainOverlay`).
   * Used to derive `chainOverlayActive` for the transport service —
   * `viewChild()` is null until the first render, the computed below
   * returns `false` defensively. Cf. chat 2026-06-03 F1.
   */
  private readonly chainOverlayRef = viewChild(PvpChainOverlayComponent);
  readonly chainOverlayActive = computed<boolean>(
    () => this.chainOverlayRef()?.overlayActive() ?? false,
  );

  /**
   * Prompt-open gate for the replay scheduler + dialog (2026-06-16).
   * `chainOverlayActive` (F1) only covers the chain overlay's own
   * bounded animations ; `isAnimating` covers the rest of the queue
   * (activation flashes, MSG_MOVE travels, draws…). The auto-play loop
   * dispatches the whole [...events, SELECT_*] batch synchronously and
   * sets `pendingPrompt` while those preceding animations are still in
   * flight — so without the `isAnimating` term the dialog opens (and the
   * auto-dismiss timer arms) on top of the still-playing animation. Both
   * terms are bounded by construction (overlay timers + runner always
   * stops when the queue drains), so the gate can't wedge the scheduler.
   *
   * PvP wires the dialog's `overlayActive` input to `chainOverlayActive`
   * only — there the human is the rate limiter and the prompt arrives
   * from the server post-animation, so no `isAnimating` term is needed.
   */
  readonly promptGateActive = computed<boolean>(
    () => this.chainOverlayActive() || this.orchestrator.isAnimating.value(),
  );

  // Transport state — owned by ReplayTransportService, re-exposed for the template (audit M10).
  readonly currentIndex = this.transport.currentIndex;
  readonly isPlaying = this.transport.isPlaying;
  readonly pausedAtBoundary = this.transport.pausedAtBoundary;

  /** 'decision' = pause on prompts, 'result' = skip prompts */
  readonly promptMode = signal<'result' | 'decision'>(
    localStorage.getItem(ReplayPageComponent.PREF_PROMPT_MODE) === 'result' ? 'result' : 'decision',
  );
  /** Perspective: 0 = player 1, 1 = player 2 */
  readonly perspectiveIndex = signal<Player>(
    localStorage.getItem(ReplayPageComponent.PREF_PERSPECTIVE) === '1' ? 1 : 0,
  );

  private static readonly PREF_PROMPT_MODE = 'replay.promptMode';
  private static readonly PREF_PERSPECTIVE = 'replay.perspectiveIndex';
  private static readonly PREF_ZOOM_LEVEL  = 'replay.zoomLevel';
  private static readonly NARROW_BREAKPOINT_PX = 760; // D1
  /**
   * Replay animation toggle. Seeded from the centralised `ReducedMotionService`
   * on every page entry (Preferences is the default), then overridable for the
   * current viewing session via `onToggleAnimations`. NOT persisted — leaving
   * the page resets it to the Preferences value, so the two toggles can never
   * silently drift apart.
   */
  readonly animationsEnabled = signal(!this.reducedMotion.enabled());

  // F4 overlay + bottom-sheet open state (uniquely managed at the page level
  // so the keyboard handler + swipe directive can stay in sync).
  readonly cheatSheetOpen = signal(false);
  readonly pickerOpen     = signal(false);
  readonly optionsOpen    = signal(false);
  readonly detailsOpen    = signal(false);
  /** Sub-event picker (level-2 drill-down from the turn picker). Null when
   *  closed; the turn index when open. Opening it closes the turn picker;
   *  closing it via X/backdrop/Esc re-opens the turn picker so the user can
   *  pick another turn. */
  readonly subPickerTurnIndex = signal<number | null>(null);
  readonly copyJustSucceeded = signal(false);
  /** Swipe feedback (D6 mockup — board-area swipe-flash gold edge + hint banner).
   *  `swipeFlash` carries the active direction for ~250ms, `swipeHintVisible`
   *  is true at mount on narrow viewports then fades after 3s or first swipe. */
  readonly swipeFlash = signal<'left' | 'right' | null>(null);
  readonly swipeHintVisible = signal(false);
  private swipeFlashTimer: ReturnType<typeof setTimeout> | null = null;
  private swipeHintTimer: ReturnType<typeof setTimeout> | null = null;
  /** Zoom state lifted from `TimelineBarComponent` (D21). Persisted via localStorage. */
  readonly zoomLevel = signal<ZoomLevel>(this.restoreZoomLevel());
  /** True when the viewport is `<= NARROW_BREAKPOINT_PX` — toggled by a
   *  `matchMedia('(max-width: 759px)')` listener (mobile-first inversion of D1). */
  readonly isNarrow = signal(window.matchMedia(`(max-width: ${ReplayPageComponent.NARROW_BREAKPOINT_PX - 1}px)`).matches);
  private narrowMql: MediaQueryList | null = null;
  private narrowMqlHandler: ((e: MediaQueryListEvent) => void) | null = null;

  /** Phase 6 (2026-06-06) — `navIndex` is the 1:1 successor of the retired
   *  `boardStates: PreComputedState[]`. Sourced from `mockConn.navIndex()`
   *  during normal playback ; falls back to the fork's cached navIndex
   *  during a fork-warning interstitial (so the timeline stays rendered
   *  while the user decides). */
  readonly navIndex = computed<ReadonlyArray<ReplayStreamNavEntry>>(() => {
    const live = this.mockConn.navIndex();
    return live.length > 0 ? live : this.fork.cachedNavIndex();
  });
  readonly computedUpTo = computed(() => this.navIndex().length - 1);

  readonly turns = computed<TurnMeta[]>(() => {
    const entries = this.navIndex();
    if (entries.length === 0) return [];
    const result: TurnMeta[] = [];
    let currentTurn = entries[0].boardStateSnapshot.turnCount;
    let startIdx = 0;
    const pushTurn = (endIdx: number) => {
      const first = entries[startIdx].boardStateSnapshot;
      result.push({
        turnNumber: currentTurn,
        startIndex: startIdx,
        endIndex: endIdx,
        p1LP: first.players[0]?.lp ?? 8000,
        p2LP: first.players[1]?.lp ?? 8000,
        eventCount: endIdx - startIdx + 1,
      });
    };
    for (let i = 1; i < entries.length; i++) {
      if (entries[i].boardStateSnapshot.turnCount !== currentTurn) {
        pushTurn(i - 1);
        currentTurn = entries[i].boardStateSnapshot.turnCount;
        startIdx = i;
      }
    }
    pushTurn(entries.length - 1);
    return result;
  });

  readonly totalEvents = computed(() => this.navIndex().length);
  readonly atEnd = computed(() => {
    const upTo = this.computedUpTo();
    return upTo > 0 && this.currentIndex() >= upTo;
  });
  readonly currentState = computed<ReplayStreamNavEntry | null>(() => this.navIndex()[this.currentIndex()] ?? null);

  /** Duel state for display — the mock's RBS is already perspective-relative
   *  (swapBoardState applied on every updateLogical), so no swap needed here. */
  readonly activeDuelState = computed<DuelState>(() =>
    this.mockConn.boardStateView.renderedState(),
  );

  /** Eligible zones for the active SELECT_PLACE/SELECT_DISFIELD decision (zone keys with player suffix). */
  readonly replayHighlightedZones = computed<ReadonlySet<string>>(() => {
    const prompt = this.mockConn.pendingPrompt();
    if (prompt?.type !== 'SELECT_PLACE' && prompt?.type !== 'SELECT_DISFIELD') return EMPTY_ZONE_SET;
    const places = (prompt as SelectPlaceMsg | SelectDisfieldMsg).places;
    // F6 (2026-05-31) — pl.player is absolute. Replay configures
    // duelCtx.ownPlayerIndex = perspectiveIndex (cf. configure() in ngOnInit)
    // so duelCtx.relativePlayer is the canonical conversion. See docs/duel/perspective.md
    // → "Perspective Convention".
    const keys = places
      .map((pl: PlaceOption) => {
        const zoneId = locationToZoneId(pl.location, pl.sequence);
        const relPlayer = this.duelCtx.relativePlayer(pl.player);
        return zoneId ? `${zoneId}-${relPlayer}` : null;
      })
      .filter((k): k is string => k !== null);
    return new Set(keys);
  });

  /** The zone key that was actually chosen in the active decision. */
  readonly replayChosenZone = computed<string | null>(() => {
    const prompt = this.mockConn.pendingPrompt();
    if (prompt?.type !== 'SELECT_PLACE' && prompt?.type !== 'SELECT_DISFIELD') return null;
    const resp = this.mockConn.activeResponse() as { places?: PlaceOption[] } | null;
    const place = resp?.places?.[0];
    if (!place) return null;
    const zoneId = locationToZoneId(place.location, place.sequence);
    // F6 (2026-05-31) — place.player is absolute. Use duelCtx.relativePlayer
    // (replay configures it to read perspectiveIndex). See docs/duel/perspective.md →
    // "Perspective Convention".
    const relPlayer = this.duelCtx.relativePlayer(place.player);
    return zoneId ? `${zoneId}-${relPlayer}` : null;
  });

  /** Perspective-adjusted turnPlayer for displayedTurnPlayer (0=me, 1=opponent). */
  readonly replayDisplayedTurnPlayer = computed<Player | null>(() => {
    const tp = this.currentState()?.boardStateSnapshot?.turnPlayer;
    if (tp == null) return null;
    if (this.perspectiveIndex() === 0) return tp as Player;
    return (tp === 0 ? 1 : 0) as Player;
  });

  /** Replay actor — read-only, derived from perspective-adjusted turnPlayer. */
  readonly actor = computed<'me' | 'opp'>(() =>
    this.replayDisplayedTurnPlayer() === 0 ? 'me' : 'opp'
  );

  /**
   * The skeleton stays visible while:
   *  - no precomputed states are available yet, OR
   *  - the first state has arrived BUT the adapter hasn't jumped to it yet
   *    (rendered hand still empty by structural check, audit L16 pattern).
   *
   * Without the second clause the skeleton flips off as soon as the first
   * REPLAY_BOARD_STATES chunk lands, exposing a half-rendered board (cards
   * stacked in the bottom-left corner because the hand-row hasn't received
   * its data yet). Gating on the adapter's rendered state ensures the
   * board is paint-ready before we swap the skeleton for the duel UI.
   *
   * Hidden when an error is shown — the error toast/banner replaces both.
   */
  readonly loading = computed(() => {
    if (this.replayConnection.error()) return false;
    if (this.navIndex().length === 0) return true;
    return this.mockConn.boardStateView.renderedState().players[0].zones.length === 0;
  });

  /** Index of the current turn inside `turns()` — used by stepper + picker. */
  readonly currentTurnIndex = computed<number>(() => {
    const idx = this.currentIndex();
    const turns = this.turns();
    const found = turns.findIndex(t => idx >= t.startIndex && idx <= t.endIndex);
    return found === -1 ? 0 : found;
  });

  /** Local auth user side (0 = player 1, 1 = player 2) inside this replay.
   *  Used by `<app-replay-topbar>` to derive the outcome from the (perspective-
   *  independent) metadata.result. */
  readonly mySide = computed<0 | 1>(() => {
    const meta = this.replayConnection.metadata() as ReplayMetadataMsg | null;
    if (!meta) return 0;
    const userPseudo = this.authService.user()?.pseudo;
    if (!userPseudo) return 0;
    return meta.playerUsernames[1] === userPseudo ? 1 : 0;
  });

  /** Composed pieces of the transport-bar context zone (D9). Split into four
   *  pieces so each can be hidden independently (D13 cascade). */
  readonly turnLabelText = computed<string>(() => {
    const state = this.currentState();
    if (!state) return '';
    const bs = state.boardStateSnapshot;
    if (bs.turnCount === 0) return this.translate.instant('replay.timeline.setup');
    const total = this.turns().length;
    return this.translate.instant('replay.timeline.turn', { n: bs.turnCount }) + (total > 0 ? ` / ${total}` : '');
  });

  readonly phaseLabel = computed<string | null>(() => {
    const phase = this.currentState()?.boardStateSnapshot?.phase;
    if (!phase) return null;
    return this.phaseService.phaseDisplayName(phase);
  });

  readonly eventLabel = computed<string | null>(() => {
    // Skip the server-side chain-separator sentinel ('MSG_CHAIN_END') — it is a
    // raw marker, not an i18n key. Same filter the timeline/stepper apply.
    const label = this.currentState()?.label ?? null;
    return label && HIDDEN_SUB_EVENT_LABELS.has(label) ? null : label;
  });

  /** Drives the gold dot indicator on the mobile `⋯ More` button — true when
   *  any visionnage option is set to a non-default value. The animation
   *  default is the centralised Preferences value (inverse of reduced-motion). */
  readonly hasNonDefaultOption = computed<boolean>(() =>
    this.animationsEnabled() !== !this.reducedMotion.enabled()
    || this.promptMode() !== 'decision'
    || this.perspectiveIndex() !== 0,
  );

  /** Self pseudo (perspective-aware) — used by the options sheet "perspective"
   *  row meta and the details sheet self chip. */
  readonly selfPseudo = computed<string>(() =>
    this.replayConnection.metadata()?.playerUsernames[this.mySide()] ?? '',
  );
  readonly oppPseudo = computed<string>(() =>
    this.replayConnection.metadata()?.playerUsernames[this.mySide() === 0 ? 1 : 0] ?? '',
  );
  readonly selfDeckName = computed<string>(() =>
    this.replayConnection.metadata()?.deckNames[this.mySide()] ?? '',
  );
  readonly oppDeckName = computed<string>(() =>
    this.replayConnection.metadata()?.deckNames[this.mySide() === 0 ? 1 : 0] ?? '',
  );

  /** Full-length duration label for the details sheet — `12 min 32 sec` form
   *  vs. the topbar's compact `m:ss`. Returns null if no `durationSec` was
   *  shipped (legacy replays). */
  readonly durationFullLabel = computed<string | null>(() => {
    const sec = this.replayConnection.metadata()?.durationSec;
    if (!sec || sec <= 0) return null;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return m > 0 ? `${m} min ${s} sec` : `${s} sec`;
  });

  /** Current turn number (1-based, for human display) and event index — used by
   *  the options sheet "copy link" row meta. */
  readonly currentTurnNumber = computed<number>(() => {
    const ts = this.turns();
    const ti = this.currentTurnIndex();
    return ts[ti]?.turnNumber ?? 0;
  });

  /** Outcome (victory/defeat/draw) — duplicated from end-overlay so the details
   *  sheet can show a state pill on each player chip regardless of `atEnd()`. */
  readonly currentOutcome = computed<ReplayOutcome>(() =>
    deriveOutcome(this.replayConnection.metadata()?.result ?? null, this.mySide()),
  );

  /** Player usernames in absolute order (P1=0, P2=1) — passed to the turn picker
   *  so each card chip can derive its initial without coupling to metadata. */
  readonly pickerPlayerUsernames = computed<readonly [string, string]>(() => {
    const names = this.replayConnection.metadata()?.playerUsernames;
    return names ? [names[0] ?? '', names[1] ?? ''] : ['', ''];
  });

  /** End-overlay view model — null while the replay isn't over OR metadata is
   *  missing. Mapping done via D19 `deriveOutcome`. */
  readonly endOverlayState = computed<{
    outcome: ReplayOutcome; selfLp: number; oppLp: number; selfName: string; oppName: string;
    turnCount: number; durationSec: number | null;
  } | null>(() => {
    if (!this.atEnd()) return null;
    // Hold the end overlay until the LAST nav entry's animations have fully
    // drained. `atEnd` flips as soon as `currentIndex` reaches the final entry,
    // but that entry's events (sub-bullet moves, XYZ summons, LP ticks…) are
    // still animating in the queue. Showing the victory popup over them cuts
    // the final animation short (reported 2026-06-16). `busy` folds
    // queue-length + pendingPrompt; `isAnimating` covers the runner's
    // in-flight step. Once both clear, the overlay appears. (PvP shows its end
    // screen on a server signal after animations, so this is replay-only.)
    if (this.mockConn.busy() || this.orchestrator.isAnimating.value()) return null;
    const meta = this.replayConnection.metadata() as ReplayMetadataMsg | null;
    if (!meta) return null;
    const lastState = this.navIndex()[this.computedUpTo()];
    if (!lastState) return null;
    const side = this.mySide();
    const outcome = deriveOutcome(meta.result, side);
    return {
      outcome,
      selfLp: lastState.boardStateSnapshot.players[side]?.lp ?? 0,
      oppLp:  lastState.boardStateSnapshot.players[side === 0 ? 1 : 0]?.lp ?? 0,
      selfName: meta.playerUsernames[side] ?? '',
      oppName:  meta.playerUsernames[side === 0 ? 1 : 0] ?? '',
      turnCount: meta.turnCount,
      durationSec: meta.durationSec ?? null,
    };
  });

  /** Whether the `BoardSwipeNavigator` should be muted (a sheet/overlay is
   *  consuming touches). */
  readonly swipeDisabled = computed<boolean>(() =>
    this.pickerOpen() || this.optionsOpen() || this.detailsOpen()
    || this.cheatSheetOpen() || this.subPickerTurnIndex() != null
    || this.endOverlayState() != null,
  );

  readonly playerHand = computed<CardOnField[]>(() =>
    this.getHandCards(this.activeDuelState(), 0)
  );
  readonly opponentHand = computed<CardOnField[]>(() =>
    this.getHandCards(this.activeDuelState(), 1)
  );

  /**
   * Active chain links + the not-yet-committed pending entry — see the PvP
   * twin in `duel-page.component.ts`. Keeps a just-activated hand card
   * registered (z-index + badge) before the deferred commit lands.
   */
  private readonly chainLinksWithPending = computed(() => {
    const links = this.mockConn.activeChainLinks();
    const pending = this.mockConn.pendingChainEntry();
    return pending ? [...links, pending] : links;
  });

  readonly playerHandChainBadges = computed(() =>
    buildHandChainBadges(this.chainLinksWithPending(), this.perspectiveIndex(), this.mockConn.chainPhase(), this.playerHand()),
  );

  /**
   * Player's own hand cards in a chain link (no ≥2-link threshold) — raises
   * their z-index above fan neighbours while activated. See the PvP twin in
   * `duel-page.component.ts`.
   */
  readonly playerHandRevealedCards = computed(() =>
    buildHandRevealedCards(this.chainLinksWithPending(), this.perspectiveIndex(), this.playerHand()),
  );
  private readonly opponentHandChainData = computed(() =>
    buildOpponentHandChainData(this.chainLinksWithPending(), this.perspectiveIndex(), this.mockConn.chainPhase(), this.opponentHand()),
  );
  readonly opponentHandChainBadges = computed(() => this.opponentHandChainData().badges);

  // Revealed zone keys — face-down cards on the board (memoized to avoid unnecessary CD)
  private prevRevealedKeys: ReadonlySet<string> = EMPTY_STRING_SET;
  readonly revealedZoneKeys = computed<ReadonlySet<string>>(() => {
    const keys = buildFaceDownZoneKeys(this.activeDuelState().players, [0, 1]);
    return this.prevRevealedKeys = this.memoizeSet(this.prevRevealedKeys, keys);
  });

  // Opponent hand revealed card codes (memoized to avoid unnecessary CD)
  private prevRevealedCodes = new Map<number, number>();
  readonly opponentHandRevealedCodes = computed<Map<number, number>>(() => {
    const state = this.activeDuelState();
    const player = state.players[1];
    if (!player) return this.prevRevealedCodes = this.memoizeMap(this.prevRevealedCodes, new Map());
    const handZone = player.zones.find(z => z.zoneId === 'HAND');
    if (!handZone) return this.prevRevealedCodes = this.memoizeMap(this.prevRevealedCodes, new Map());
    const map = new Map<number, number>();
    handZone.cards.forEach((card, i) => {
      if (card?.cardCode) {
        map.set(i, card.cardCode);
      }
    });
    return this.prevRevealedCodes = this.memoizeMap(this.prevRevealedCodes, map);
  });

  // Zone browser state (read-only in replay)
  private zoneBrowserOpenId = 0;
  readonly zoneBrowserState = signal<{
    zoneId: ZoneId;
    cards: CardOnField[];
    playerIndex: number;
    openId: number;
    sourceKey: string;
  } | null>(null);
  private readonly zoneBrowserOverlay = viewChild(PvpZoneBrowserOverlayComponent);

  readonly inspectedCard = this.cardInspection.inspectedCard;
  readonly inspectorForceExpanded = this.cardInspection.inspectorForceExpanded;

  readonly emptySet = EMPTY_ZONE_SET;
  readonly emptyStringSet = EMPTY_STRING_SET;
  readonly emptyArray = EMPTY_ARRAY;

  private hasConnected = false;

  /** Bumped by `abortAndClean()` to trigger the game-log seek-rebuild effect
   *  (Bug 1 — the journal must stay a full history across a seek). */
  private readonly gameLogRebuildTick = signal(0);

  // Phase announcement tracking
  private lastAnnouncedPhase: string | null = null;

  // F4 — clear copyJustSucceeded after 1.5s so .btn--success-flash flips off.
  private copyFlashTimer: ReturnType<typeof setTimeout> | null = null;

  private restoreZoomLevel(): ZoomLevel {
    const raw = localStorage.getItem(ReplayPageComponent.PREF_ZOOM_LEVEL);
    const parsed = raw ? Number.parseInt(raw, 10) : 1;
    return (parsed === 2 || parsed === 3) ? (parsed as ZoomLevel) : 1;
  }

  constructor() {
    this.cardInspection.init(this.cardDataCache);
    this.cardTravel.registerContainer(this.elementRef.nativeElement);

    // --- Game Log wiring (Lot 2d / R10 — Palier 0 EventStream) ---
    // Wired in the constructor — before `connect()` (ngOnInit) feeds any
    // event to the orchestrator. `perspectiveIndex()` is the absolute
    // viewer index in replay; the adapter's `logicalState()` is the
    // viewer-relative board the builder consumes. The adapter routes
    // `MSG_CHAIN_NEGATED` to the orchestrator's out-of-band sink so the
    // "Nié" badge appears during step-by-step play (replay seek uses the
    // separate `rebuildUpTo` path below).
    this.gameLog.setPerspective(this.perspectiveIndex());
    this.gameLog.attachBoardSource(() => this.mockConn.boardStateView.logicalState());
    this.gameLog.attachEventStream(this.orchestrator.eventStream);
    this.mockConn.attachOutOfBandSink(ev => { this.orchestrator.pushToStream(ev); });
    // The user can flip perspective mid-session (`onTogglePerspective`).
    // Re-feeding `setPerspective` rebuilds the journal from the retained raw
    // events for the new viewer (R7 — handled inside the service).
    effect(() => this.gameLog.setPerspective(this.perspectiveIndex()));
    // Mutual exclusion with the zone-browser pills — both share the right
    // sidebar flex column; opening the game-log closes any open zone-browser.
    // The predicate gates on `state === 'open'` (panelOpen && !panelClosing),
    // NOT `panelOpen` alone — `panelOpen()` stays true during the 150ms
    // slide-out window, and an `onZonePillRequest` that fires during that
    // window would otherwise tear the just-opened browser back down.
    effect(() => {
      const open = this.gameLog.panelOpen() && !this.gameLog.panelClosing();
      if (open && this.zoneBrowserState()) {
        untracked(() => this.closeZoneBrowser());
      }
    });

    // Seek-rebuild — keep the journal a full HISTORY across a seek.
    // A replay seek runs `abortAndClean → reset()` (journal emptied) then
    // `jumpToState()` which renders step N's board directly — the events
    // BEFORE N never re-cross the `notifyGameLog` tap, so the journal would
    // restart empty at N. This effect re-feeds the builder with every event
    // of states `[0..currentIndex]` after a seek.
    //
    // Driven by `gameLogRebuildTick`, bumped by `abortAndClean()`. EVERY
    // interruption that empties the journal — seek, scrub, step-back,
    // skip, perspective flip, animation toggle — goes through
    // `abortAndClean`; a forward step does NOT, so it leaves the tick
    // untouched and the journal keeps building event-by-event through
    // `notifyGameLog` (re-feeding then would double-log the new events).
    // Reading `currentIndex` untracked picks up the index the seek has
    // already committed synchronously before the effect flushes.
    //
    // The effect runs AFTER the `setPerspective` effect above, so when a
    // perspective flip fires both, `this.perspective` inside the service is
    // already current when `rebuildUpTo` reads it.
    effect(() => {
      this.gameLogRebuildTick();
      untracked(() => {
        const idx = this.currentIndex();
        this.gameLog.rebuildUpTo(this.navIndex().slice(0, idx + 1));
      });
    });

    this.transport.configure({
      mockConn: this.mockConn,
      phaseService: this.phaseService,
      computedUpTo: this.computedUpTo,
      animationsEnabled: this.animationsEnabled,
      overlayActive: this.chainOverlayActive,
      isAnimating: this.orchestrator.isAnimating.value,
    });

    // v4 Phase 3 (2026-06-05) — pipe the stream chunks straight into the
    // mock. Callback pattern (not signal) so multiple chunks arriving in
    // the same tick are all processed, not coalesced. See
    // ReplayConnectionService.onStreamChunk docblock for rationale.
    this.replayConnection.onStreamChunk = (chunk) => this.mockConn.appendChunk(chunk);
    this.replayConnection.onStreamInit = (init) => this.mockConn.loadStreamInit(init);

    // Hide the global full-screen spinner while our own skeleton owns the
    // loading state — universal-hydration-strategy memory note (Axel 2026-05-16):
    // skeleton-driven pages must not stack with the legacy app-loader overlay.
    // We track BOTH signals so any HTTP that flips `isLoading=true` during the
    // skeleton window (e.g. token refresh, deck cache warmup) gets stomped back
    // to false. Once `loading()` flips to false (board paint-ready), the global
    // loader can fire again naturally for any late HTTP request.
    effect(() => {
      const skeletonOn = this.loading();
      const loaderOn = this.loaderService.isLoading();
      if (skeletonOn && loaderOn) {
        // `untracked` keeps the .set call from re-firing this effect itself.
        untracked(() => this.loaderService.isLoading.set(false));
      }
    });

    effect(() => {
      const meta = this.replayConnection.metadata();
      if (meta?.divergenceWarning) {
        this.notify.error('replay.viewer.divergenceWarning');
      }
    });

    effect(() => {
      const err = this.replayConnection.error();
      if (err) {
        this.notify.error(err);
        this.router.navigate(['/pvp/history']);
      }
    });

    effect(() => {
      const status = this.replayConnection.connectionStatus();
      if (status === 'connected') {
        this.hasConnected = true;
      }
      if (status === 'disconnected' && this.hasConnected && this.replayConnection.forkStatus() === 'idle') {
        this.notify.error('replay.viewer.connectionLost');
      }
    });

    // Auto-resume when computedUpTo increases after boundary pause
    effect(() => {
      // Subscribe to both signals so the effect re-fires on either change.
      this.computedUpTo();
      this.pausedAtBoundary();
      untracked(() => this.transport.resumeIfBoundaryWaiting());
    });


    // Prefetch all card images upfront from decklist codes sent with metadata.
    // Fires once on REPLAY_METADATA (before any board state arrives).
    // Tokens/non-deck cards are not covered — they load on demand during
    // travel animations which provide a natural loading window.
    let imagesPrefetched = false;
    effect(() => {
      const meta = this.replayConnection.metadata();
      const codes = meta?.cardCodes;
      if (codes?.length && !imagesPrefetched) {
        imagesPrefetched = true;
        untracked(() => preloadCardImages(codes));
      }
    });

    // Queue watcher — mirrors duel-page.component.ts: triggers orchestrator when events arrive
    effect(() => {
      const queue = this.mockConn.animationQueue();
      untracked(() => {
        if (queue.length > 0) {
          this.orchestrator.startProcessingIfIdle();
        }
      });
    });

    // Playback continuation — reactively drives auto-play when mockConn.busy()
    // changes, a decision prompt appears, or a phase announcement finishes.
    // F1 (2026-06-03) — also subscribed to `chainOverlayActive` so a flip
    // from true → false re-fires `maybeAdvance` and lets the scheduler
    // schedule the prompt dismiss against a now-visible prompt.
    effect(() => {
      // Subscribe to all signals so the effect re-fires when any of them flips.
      this.mockConn.busy();
      this.mockConn.pendingPrompt();
      this.phaseService.announcement();
      this.chainOverlayActive();
      // 2026-06-16 — re-fire when the animation pipeline stops so a prompt
      // gated behind an in-flight activation/move animation gets scheduled
      // for dismiss the moment the runner drains (see `maybeAdvance` +
      // `promptGateActive`). `busy` folds `pendingPrompt` in, so it stays
      // true across the whole prompt window and can't be the release edge.
      this.orchestrator.isAnimating.value();
      untracked(() => this.transport.maybeAdvance());
    });

    // Pause notifier — a resolving chain can legitimately idle (empty queue)
    // while paused: the next link / MSG_CHAIN_END live in a transition that
    // `maybeAdvance` won't schedule until resume. Tell the orchestrator so
    // its POLL-DROP watchdog doesn't false-fire on the paused chain.
    effect(() => {
      const playing = this.transport.isPlaying();
      untracked(() => this.orchestrator.setPlaybackPaused(!playing));
    });

    // Phase announcement detection
    effect(() => {
      const state = this.activeDuelState();
      untracked(() => {
        // Skip while uninitialised — EMPTY_DUEL_STATE has players[0].zones === []
        // by construction (audit L16: don't rely on referential equality with
        // EMPTY_DUEL_STATE because a future patch could clone the sentinel).
        if (state.players[0].zones.length === 0) return;
        const key = `${state.turnCount}-${state.phase}`;
        if (key === this.lastAnnouncedPhase) return;
        this.lastAnnouncedPhase = key;
        const isOpponent = state.turnPlayer !== 0;
        const label = this.phaseService.phaseDisplayName(state.phase);
        this.phaseService.show(label, isOpponent, state.phase, state.turnPlayer, state.turnCount);
      });
    });

    // Initialize first board state when data arrives
    effect(() => {
      const entries = this.navIndex();
      untracked(() => {
        // Same uninitialised guard as above (L16) — structural check rather
        // than referential equality with EMPTY_DUEL_STATE.
        const rendered = this.mockConn.boardStateView.renderedState();
        if (entries.length > 0 && rendered.players[0].zones.length === 0) {
          this.mockConn.seekToOffset(0);
        }
      });
    });
  }

  ngOnInit(): void {
    // Reclaim the full viewport for the viewer (same pattern as duel-page).
    // Mobile landscape was scrolling because the global skytrix navbar (~48px)
    // stacked on top of the viewer's 100dvh container, pushing the transport-
    // bar past the bottom edge. `setFullscreenViewer(true)` additionally
    // disables the global `mobile-mode` class on `<app-root>`, which was
    // adding `padding-top: 48px` to `.dark-theme-content` for the legacy
    // mobile-header — the viewer owns the entire dvh so it must not be
    // offset. Hidden for the duration of the viewer; the topbar back-button
    // + browser back gesture remain reachable.
    this.navbarCollapse.setNavbarHidden(true);
    this.navbarCollapse.setFullscreenViewer(true);

    // Expose the debug snapshot surface on window.__skytrixDebug. No-op in
    // production (the service guards on isDevMode internally). Wire the
    // pre-activation buffer accessor so the snapshot includes events
    // parked during the dice→board transition (mirrors duel-page).
    this.debugService.preActivationBufferAccessor =
      () => this.orchestrator.preActivationBufferSnapshot();
    // v4 Phase 0 — eventStream accessor for PvP↔Replay parity test.
    this.debugService.eventStreamAccessor =
      () => this.orchestrator.eventStream();
    this.debugService.bindToWindow();
    // Replay-specific debug surface — extends `window.__skytrixDebug` with
    // `replay.*` actions so the Playwright debug harness (see
    // `front/e2e/debug-replay-harness.ts`) can drive the viewer without
    // simulating clicks on UI elements that may shift between mockups
    // (DS rework, mobile layouts, etc.). All actions call the SAME
    // component-level handlers (`onSeek`, `onTogglePerspective`, …) the
    // transport-bar invokes, so any side-effect a real click triggers
    // (notably `abortAndClean` + `gameLogRebuildTick++`) fires identically.
    // No-op in production: only the wrapping guard short-circuits, the
    // closures are still allocated — acceptable trade-off given the
    // harness is dev-only by design.
    if (isDevMode()) {
      const w = window as unknown as { __skytrixDebug?: Record<string, unknown> };
      if (w.__skytrixDebug) {
        w.__skytrixDebug['replay'] = {
          // Navigation — each call mirrors the corresponding transport-bar
          // button click, including `abortAndClean()` side-effects for the
          // seek-family methods.
          seek: (idx: number) => this.onSeek(idx),
          stepForward: () => this.onStepForward(),
          stepBack: () => this.onStepBack(),
          skipStart: () => this.onSkipStart(),
          skipEnd: () => this.onSkipEnd(),
          playPause: () => this.onPlayPause(),
          // Toggles — also identical to the transport-bar buttons.
          togglePerspective: () => this.onTogglePerspective(),
          toggleAnimations: () => this.onToggleAnimations(),
          togglePromptMode: () => this.onTogglePromptMode(),
          // F10-bis (2026-06-12) — harness speed-up : override the fixed
          // 1.2s prompt auto-dismiss delay so dense replays (273 prompts
          // on the D/D/D fixture) play in minutes, not tens of minutes.
          // Dev-only by construction (this whole surface is isDevMode-gated).
          setPromptDelay: (ms: number | null) => this.transport.setPromptDelayOverride(ms),
          // Read-only helpers for the harness to assert state.
          currentIndex: () => this.currentIndex(),
          computedUpTo: () => this.navIndex().length - 1,
          totalBoardStates: () => this.navIndex().length,
          isPlaying: () => this.isPlaying(),
          perspectiveIndex: () => this.perspectiveIndex(),
          animationsEnabled: () => this.animationsEnabled(),
          promptMode: () => this.promptMode(),
          // Chain state surface — answers "is the overlay supposed to be
          // showing N links right now?" without scraping the DOM. Reads
          // the same signal the chain overlay component subscribes to.
          chainState: () => ({
            phase: this.mockConn.chainPhase(),
            activeChainLinks: this.mockConn.activeChainLinks().map(l => ({
              chainIndex: l.chainIndex,
              cardCode: l.cardCode,
              cardName: l.cardName,
              player: l.player,
              location: l.location,
              sequence: l.sequence,
              resolving: l.resolving,
              negated: l.negated,
              handCopiesAtChaining: l.handCopiesAtChaining,
            })),
          }),
          // chainSnapshot present on the state currently rendered (or null
          // if the snapshot field is absent, e.g. legacy replay). Used by
          // the F9-bis verification spec to compare the rendered state vs
          // the embedded snapshot.
          currentStateChainSnapshot: () => {
            const state = this.navIndex()[this.currentIndex()];
            return state?.chainSnapshot ?? null;
          },
          // Full event types in the current nav entry — handy for diagnosing
          // precompute timing issues (e.g. a nav entry that flushed multiple
          // `MSG_CHAINING` together).
          currentStateEventTypes: () => {
            const state = this.navIndex()[this.currentIndex()];
            return state?.events.map(e => e.type) ?? [];
          },
        };
      }
    }

    const replayId = this.route.snapshot.paramMap.get('replayId');
    if (replayId) {
      this.duelLogger.setTraceId(replayId);
      this.replayConnection.connect(replayId, this.buildReplayToken());
    } else {
      this.router.navigate(['/pvp/history']);
      return;
    }

    // seekTo support: query param only (fork return)
    const seekToParam = this.route.snapshot.queryParamMap.get('seekTo');
    const seekTo = seekToParam ? parseInt(seekToParam, 10) : NaN;
    if (!isNaN(seekTo) && seekTo > 0) {
      this.setupSeekTo(seekTo);
    }

    this.duelCtx.configure({
      ownPlayerIndex: () => this.perspectiveIndex(),
      // Étape 2 (2026-06-12) — dev-only localStorage override (1 in prod).
      speedMultiplier: () => devAnimSpeedMultiplier(),
      isBoardActive: () => true,
    });
    // F1/F6 (2026-06-06) — single source of truth for perspective. The mock
    // reads `_duelCtx.perspective()()` for its board-state swap path, so the
    // duelCtx signal MUST be primed with the localStorage-restored value
    // BEFORE the first board state lands (otherwise `_currentPerspective`
    // returns the default 0 and the swap never fires). Replaces the legacy
    // `this.mockConn.perspectiveIndex.set(...)` dead-write — that signal
    // was retired alongside this change.
    this.duelCtx.setPerspective(this.perspectiveIndex());

    // F4 — width-driven `.is-narrow` host class (D1). matchMedia change events
    // fire only on the breakpoint crossing, so the initial value is read at
    // signal construction time above.
    this.narrowMql = window.matchMedia(`(max-width: ${ReplayPageComponent.NARROW_BREAKPOINT_PX - 1}px)`);
    this.narrowMqlHandler = (e: MediaQueryListEvent) => this.isNarrow.set(e.matches);
    this.narrowMql.addEventListener('change', this.narrowMqlHandler);

    // D6 swipe-hint — show the "Glisse pour changer de tour" banner on narrow
    // viewports for 3s at mount. The flash gold edge + auto-hide on first
    // swipe live in `triggerSwipeFlash()`.
    if (this.isNarrow()) {
      this.swipeHintVisible.set(true);
      this.swipeHintTimer = setTimeout(() => this.hideSwipeHint(), 3000);
    }
  }

  ngOnDestroy(): void {
    // Restore the global skytrix navbar + mobile-mode chrome — pairs with the
    // `setNavbarHidden(true)` + `setFullscreenViewer(true)` calls in ngOnInit.
    this.navbarCollapse.setNavbarHidden(false);
    this.navbarCollapse.setFullscreenViewer(false);

    this.debugService.unbindFromWindow();

    if (this.narrowMql && this.narrowMqlHandler) {
      this.narrowMql.removeEventListener('change', this.narrowMqlHandler);
    }
    if (this.copyFlashTimer !== null) clearTimeout(this.copyFlashTimer);
    if (this.swipeFlashTimer !== null) clearTimeout(this.swipeFlashTimer);
    if (this.swipeHintTimer !== null) clearTimeout(this.swipeHintTimer);
    this.transport.destroy();
    this.abortAndClean();
    this.orchestrator.destroy();
    this.fork.cleanup();
    this.replayConnection.disconnect();
    // F12 (2026-06-06) — explicit mock cleanup. Pre-fix the mock leaked
    // its buffer + signals to GC instead of being released eagerly. The
    // `RenderedBoardStateService.destroy` it cascades to is null-safe ;
    // the signals are reset to initial values (idempotent on a
    // component-scoped instance).
    this.mockConn.cleanup();
  }

  // --- DRY cleanup helper (used by all interruption points) ---

  private abortAndClean(): void {
    // `resetForReplaySeek` dispatches `{PERSPECTIVE_LIFETIME}` — clears
    // the volatile slice without touching `trackedLp` (a DUEL widening
    // here desynchronised the LP counter at the next post-seek MSG_DAMAGE,
    // since `requestStop` aborts before `onFinalize` would re-prime the
    // tracker via `syncFromBoardState`). The journal is wiped explicitly
    // below — the rebuild tick re-feeds [0..currentIndex] right after.
    //
    // v4 Phase 5 (2026-06-05) — `adapter.abort()` retired. The mock's
    // own state reset happens inside `mockConn.seekToOffset()` which is
    // called right after by `transport.seek/scrub/...` ; no separate
    // mock-side abort needed here.
    this.orchestrator.resetForReplaySeek();
    this.phaseService.clear();
    this.gameLog.reset();
    // Bump the rebuild tick so the seek-rebuild effect re-feeds the journal
    // with the history [0..currentIndex] once the seek has committed its
    // index (Bug 1). A forward step does NOT call `abortAndClean`, so it
    // never triggers this — its events log naturally through `notifyGameLog`.
    this.gameLogRebuildTick.update(t => t + 1);
  }

  // --- Playback controls (transport delegates with abortAndClean side-effect) ---

  onSeek(index: number): void { this.abortAndClean(); this.transport.seek(index); }
  onScrub(index: number): void { this.abortAndClean(); this.transport.scrub(index); }
  onStepForward(): void { this.transport.stepForward(); }
  onStepBack(): void { this.abortAndClean(); this.transport.stepBack(); }
  onPlayPause(): void { this.transport.togglePlay(); }
  onSkipStart(): void { this.abortAndClean(); this.transport.skipStart(); }
  onSkipEnd(): void { this.abortAndClean(); this.transport.skipEnd(); }

  onToggleAnimations(): void {
    this.abortAndClean();
    // Session-only override of the Preferences default — not persisted.
    this.animationsEnabled.set(!this.animationsEnabled());
    // v4 Phase 5 — re-seat the mock at the current index so the rendered
    // board reflects the just-toggled state. Replaces `adapter.jumpToState(state)`.
    this.mockConn.seekToOffset(this.currentIndex());
    if (this.isPlaying()) this.transport.restart();
  }

  onTogglePromptMode(): void {
    const next = this.promptMode() === 'decision' ? 'result' : 'decision';
    this.promptMode.set(next);
    localStorage.setItem(ReplayPageComponent.PREF_PROMPT_MODE, next);
    // v4 Phase 5 — `collapseRemainingSteps` retired. In the v4 model
    // there is no step-queue to collapse ; `promptMode` only drives which
    // UI the prompt renders with (decision modal vs result toast) — the
    // transport arms the auto-respond timer in BOTH modes (audit
    // 2026-06-11 doc fix ; the transport never reads promptMode).
  }

  onTogglePerspective(): void {
    this.transport.haltPlaybackTimer();
    this.abortAndClean();
    this.perspectiveIndex.update(i => i === 0 ? 1 : 0);
    // F1/F6 (2026-06-06) — propagate the flip to the duelCtx so the mock's
    // `_currentPerspective()` reads the new value on the next board-state
    // swap. Without this, the mock board never rotates — the bug F1
    // catalogued in `anim-pipeline-v4-adversarial-findings-2026-06-06.md`.
    this.duelCtx.setPerspective(this.perspectiveIndex());
    localStorage.setItem(ReplayPageComponent.PREF_PERSPECTIVE, String(this.perspectiveIndex()));
    // v4 Phase 5 — re-seat the mock at the current index so the rendered
    // board is swapped to the new perspective. Replaces `adapter.jumpToState(state)`.
    this.mockConn.seekToOffset(this.currentIndex());
  }

  onFork(): void {
    this.abortAndClean();
    const replayId = this.route.snapshot.paramMap.get('replayId');
    if (replayId) {
      this.fork.fork(this.currentIndex(), this.navIndex(), replayId);
    }
  }

  // --- F4 — overlays, sheets, end-overlay, copy-link, zoom ---

  onOpenCheatSheet(): void   { this.cheatSheetOpen.set(true); }
  onCloseCheatSheet(): void  { this.cheatSheetOpen.set(false); }
  onOpenOptions(): void      { this.optionsOpen.set(true); }
  onCloseOptions(): void     { this.optionsOpen.set(false); }
  onOpenDetails(): void      { this.detailsOpen.set(true); }
  onCloseDetails(): void     { this.detailsOpen.set(false); }
  onOpenPicker(): void       { this.pickerOpen.set(true); }
  onClosePicker(): void      { this.pickerOpen.set(false); }

  /** User tapped a turn card in the picker — drill down into level 2 (the
   *  sub-event picker for that turn) instead of seeking directly. The turn
   *  picker closes; the sub-event picker opens. Closing the sub-event picker
   *  via X/backdrop re-opens the turn picker so the user can pick another. */
  onPickerCardTap(turnIndex: number): void {
    this.subPickerTurnIndex.set(turnIndex);
    this.pickerOpen.set(false);
  }

  /** User tapped a sub-event card in the level-2 picker — this is the actual
   *  seek. Close both sheets in one shot. */
  onSubPickerCardTap(eventIndex: number): void {
    this.subPickerTurnIndex.set(null);
    this.pickerOpen.set(false);
    this.onSeek(eventIndex);
  }

  /** Sub-event picker X / backdrop / Esc — close level 2 only and re-open the
   *  turn picker so the user can pick a different turn. */
  onCloseSubPicker(): void {
    this.subPickerTurnIndex.set(null);
    this.pickerOpen.set(true);
  }

  /** View-model for the level-2 sub-event picker — null when closed. */
  readonly subPickerVm = computed<{ turn: TurnMeta; turnNumber: number } | null>(() => {
    const idx = this.subPickerTurnIndex();
    if (idx == null) return null;
    const turn = this.turns()[idx];
    if (!turn) return null;
    return { turn, turnNumber: turn.turnNumber };
  });

  onBackToHub(): void        { this.router.navigate(['/pvp/history']); }
  onEndOverlayReplay(): void { this.onSkipStart(); }
  /** Soft-dismiss the end overlay (Esc/← from inside the component). We pause
   *  the timer and step back one event so the overlay disappears and the user
   *  can scrub freely. */
  onEndOverlayDismissed(): void { this.onStepBack(); }

  onZoomLevelChange(level: ZoomLevel): void {
    this.zoomLevel.set(level);
    localStorage.setItem(ReplayPageComponent.PREF_ZOOM_LEVEL, String(level));
  }

  onSeekToTurn(turnIndex: number): void {
    // Bound-check BEFORE abortAndClean — out-of-range indices (swipe at first/
    // last turn, picker click on a not-computed turn) must not tear down
    // in-flight animations for a seek that will silently no-op.
    const turns = this.turns();
    const turn = turns[turnIndex];
    if (!turn) return;
    if (turn.startIndex > this.computedUpTo()) return;
    this.abortAndClean();
    this.transport.seekToTurn(turnIndex, turns);
  }

  onSwipeLeft(): void {
    this.triggerSwipeFlash('left');
    this.onSeekToTurn(this.currentTurnIndex() + 1);
  }
  onSwipeRight(): void {
    this.triggerSwipeFlash('right');
    this.onSeekToTurn(this.currentTurnIndex() - 1);
  }

  /** 250ms gold edge flash + hides the swipe-hint banner if still visible
   *  (the user has clearly understood the gesture). */
  private triggerSwipeFlash(dir: 'left' | 'right'): void {
    this.swipeFlash.set(dir);
    if (this.swipeFlashTimer) clearTimeout(this.swipeFlashTimer);
    this.swipeFlashTimer = setTimeout(() => this.swipeFlash.set(null), 250);
    if (this.swipeHintVisible()) this.hideSwipeHint();
  }

  private hideSwipeHint(): void {
    this.swipeHintVisible.set(false);
    if (this.swipeHintTimer) {
      clearTimeout(this.swipeHintTimer);
      this.swipeHintTimer = null;
    }
  }

  /** D20 — copy a shareable seekTo URL for the current event index. Falls
   *  back to `execCommand('copy')` when the Clipboard API is unavailable
   *  (HTTP localhost, older browsers). */
  async onCopyLink(): Promise<void> {
    const replayId = this.route.snapshot.paramMap.get('replayId');
    if (!replayId) return;
    const url = `${window.location.origin}/pvp/replay/${replayId}?seekTo=${this.currentIndex()}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const input = document.createElement('input');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      try { document.execCommand('copy'); } finally { document.body.removeChild(input); }
    }
    this.copyJustSucceeded.set(true);
    if (this.copyFlashTimer !== null) clearTimeout(this.copyFlashTimer);
    this.copyFlashTimer = setTimeout(() => {
      this.copyFlashTimer = null;
      this.copyJustSucceeded.set(false);
    }, 1500);
    this.notify.success('replay.viewer.copyLinkToast');
  }

  // --- Keyboard handler ---

  onKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;

    // Esc closes any open overlay/sheet first — drops the duel keyboard map
    // when the user is interacting with a modal. Nested-pop order: sub-event
    // picker (level 2) > turn picker (level 1). Closing level 2 re-opens
    // level 1 (via onCloseSubPicker), so a second Esc closes the turn picker.
    if (event.key === 'Escape') {
      if (this.cheatSheetOpen())            { this.onCloseCheatSheet(); return; }
      if (this.subPickerTurnIndex() != null) { this.onCloseSubPicker(); return; }
      if (this.pickerOpen())                { this.onClosePicker(); return; }
      if (this.optionsOpen())               { this.onCloseOptions(); return; }
      if (this.detailsOpen())               { this.onCloseDetails(); return; }
    }

    switch (event.key) {
      case 'ArrowRight': this.onStepForward(); break;
      // ArrowLeft inside the end-overlay dismisses it (and steps back via the
      // dismiss handler) — without this gate the page handler AND the overlay's
      // own listener would both fire stepBack, jumping two events.
      case 'ArrowLeft':
        if (this.endOverlayState() != null) this.onEndOverlayDismissed();
        else this.onStepBack();
        break;
      case ' ': event.preventDefault(); this.onPlayPause(); break;
      case 'Home': this.onSkipStart(); break;
      case 'End': this.onSkipEnd(); break;
      case 'f': case 'F': this.onFork(); break;
      case 'a': case 'A': this.onToggleAnimations(); break;
      case 'm': case 'M': this.onTogglePromptMode(); break;
      case 'v': case 'V': this.onTogglePerspective(); break;
      // `l` — toggle the game-log panel. Replay has no on-screen trigger
      // (PvP uses the mini-toolbar button); the keyboard is the only opener.
      case 'l': case 'L': this.gameLog.togglePanel(); break;
      // `?` — Shift+/ on QWERTY US AND Shift+, on AZERTY FR both emit
      // the literal character U+003F regardless of physical key, so testing
      // `event.key === '?'` covers both layouts without `event.code` magic.
      case '?': this.onOpenCheatSheet(); break;
    }
  }

  async onCardInspectRequest(event: { cardCode: number; liveCard?: CardOnField; forceExpanded?: boolean }): Promise<void> {
    if (!event.cardCode) return;
    // Direction B (Master Duel-style, 2026-06-05) — replay is fully
    // read-only by construction, so B2 always falls through to inspect.
    // `forceExpanded` is honored when set (long-press / right-click /
    // SELECT_CHAIN dblclick) and stays off for B2 soft taps.
    await this.cardInspection.inspectByCode(event.cardCode, event.forceExpanded ?? false, event.liveCard);
  }

  onZonePillRequest(event: { zoneId: ZoneId; playerIndex: number }): void {
    const player = this.activeDuelState().players[event.playerIndex];
    if (!player) return;
    const sourceKey = zoneBrowserSourceKey(event.zoneId, event.playerIndex);
    if (zoneBrowserRequestOutcome(this.zoneBrowserState(), sourceKey) === 'close') {
      this.zoneBrowserOverlay()?.close();
      return;
    }
    // Mutual exclusion with the game-log panel — both share the right-sidebar
    // flex column; opening one closes the other so they never stack.
    if (this.gameLog.panelOpen()) this.gameLog.beginPanelClose();
    this.zoneBrowserState.set({
      zoneId: event.zoneId,
      cards: getZonePillCards(player.zones, event.zoneId),
      playerIndex: event.playerIndex,
      openId: ++this.zoneBrowserOpenId,
      sourceKey,
    });
  }

  // Opens an XYZ monster's overlay materials in the zone-browser as a
  // browsable pile (pseudo-zone 'XYZ'). Reuses the zone-browser plumbing.
  onXyzOverlayRequest(event: { materials: number[]; playerIndex: number; anchorZoneId: ZoneId; sourceEvent: MouseEvent }): void {
    if (event.materials.length === 0) return;
    const sourceKey = zoneBrowserSourceKey('XYZ', event.playerIndex, event.anchorZoneId);
    if (zoneBrowserRequestOutcome(this.zoneBrowserState(), sourceKey) === 'close') {
      this.zoneBrowserOverlay()?.close();
      return;
    }
    if (this.gameLog.panelOpen()) this.gameLog.beginPanelClose();
    this.zoneBrowserState.set({
      zoneId: 'XYZ',
      cards: overlayMaterialsToCards(event.materials),
      playerIndex: event.playerIndex,
      openId: ++this.zoneBrowserOpenId,
      sourceKey,
    });
  }

  closeZoneBrowser(openId?: number): void {
    if (openId != null && this.zoneBrowserState()?.openId !== openId) return;
    this.zoneBrowserState.set(null);
  }

  closeInspector(): void {
    this.cardInspection.close();
  }

  // --- Private: seekTo ---

  private setupSeekTo(seekTo: number): void {
    let done = false;
    effect(() => {
      const entries = this.navIndex();
      untracked(() => {
        if (done || entries.length <= seekTo) return;
        done = true;
        this.onSeek(seekTo);
      });
    }, { injector: this.injector });
  }

  // --- Private: playback engine extracted to ReplayTransportService (audit M10) ---

  private getHandCards(state: DuelState, playerIndex: number): CardOnField[] {
    const player = state.players[playerIndex];
    if (!player) return [];
    const handZone = player.zones.find(z => z.zoneId === 'HAND');
    return handZone?.cards ?? [];
  }

  private buildReplayToken(): string {
    try {
      const userId = this.authService.user()?.id
        ?? JSON.parse(localStorage.getItem(CURRENT_USER_KEY) ?? 'null')?.id;
      const header = btoa(JSON.stringify({ alg: 'none' }));
      const payload = btoa(JSON.stringify({ sub: String(userId ?? 0) }));
      return `${header}.${payload}.`;
    } catch (e) {
      console.warn('[ReplayPage] Failed to build replay token, using anonymous fallback:', e);
      return 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIwIn0.';
    }
  }

  private memoizeSet<T>(prev: ReadonlySet<T>, current: Set<T>): ReadonlySet<T> {
    if (current.size === prev.size && [...current].every(item => prev.has(item))) return prev;
    return current;
  }

  private memoizeMap<K, V>(prev: Map<K, V>, current: Map<K, V>): Map<K, V> {
    if (current.size === prev.size && [...current].every(([k, v]) => prev.get(k) === v)) return prev;
    return current;
  }
}
