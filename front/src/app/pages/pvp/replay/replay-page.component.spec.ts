/* eslint-disable skytrix-pipeline/pipeline-signal-tagged --
   why: signals declared in this file are TestBed stubs (mocks of the
   real pipeline shape). They are not pipeline signals at runtime;
   the §3.2 tagging convention (transport / environment / projection)
   targets the real classes only. (α.7b.1, 2026-05-25) */

/**
 * Spec for ReplayPageComponent — root coordinator of the replay viewer.
 *
 * Strategy: like duel-page (C1) and deck-builder (C10), the component
 * instantiates ~25 component-scoped services with effects + WS lifecycle.
 * We:
 *
 *  1. Stub `ReplayConnectionService`, `ReplayTransportService`,
 *     `ReplayDuelAdapter`, `ReplayForkService`, `PhaseAnnouncementService`
 *     with signal-driven surfaces.
 *  2. Replace every other collaborator via `overrideComponent` with a
 *     no-op stub.
 *  3. Override the template to `''`.
 *  4. Stub `localStorage` per test (perspective + animations + promptMode
 *     prefs are persisted there).
 *
 * The pinned surface is the component's own logic — turn segmentation,
 * perspective swaps, keyboard dispatch, toggle persistence, zone-browser
 * concurrency guard. Things a future refactor would silently break.
 */

import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';

import { ReplayPageComponent } from './replay-page.component';
import { ReplayConnectionService } from './replay-connection.service';
import { ReplayForkService } from './replay-fork.service';
import { MockDuelConnection } from './mock-duel-connection';
import { ReplayTransportService } from './replay-transport.service';
import { CardDataCacheService } from '../duel-page/card-data-cache.service';
import { CardInspectionService } from '../duel-page/card-inspection.service';
import { CardTravelEngine } from '../duel-page/card-travel-engine.service';
import { BoardEffectsService } from '../duel-page/board-effects.service';
import { FloatRegistryService } from '../duel-page/float-registry.service';
import { DuelCardArtService } from '../duel-page/duel-card-art.service';
import { DebugLogService } from '../duel-page/debug-log.service';
import { DuelDebugService } from '../duel-page/duel-debug.service';
import { DuelGameLogService } from '../duel-page/duel-game-log.service';
import { ScopeResetDispatcher } from '../projections';
import { DuelWebSocketService } from '../duel-page/duel-web-socket.service';
import { AnimationOrchestratorService } from '../duel-page/animation-orchestrator.service';
import { PvpZoneBrowserOverlayComponent } from '../duel-page/pvp-zone-browser-overlay/pvp-zone-browser-overlay.component';
import { PhaseAnnouncementService } from '../duel-page/phase-announcement.service';
import { DuelToastService } from '../duel-page/duel-toast.service';
import { DuelContext } from '../duel-page/duel-context';
import { DuelLogger } from '../duel-page/duel-logger';
import { LpAnimationTracker } from '../duel-page/lp-animation-tracker';
import { BattleAnimationTracker } from '../duel-page/battle-animation-tracker';
import { ChainResolutionManager } from '../duel-page/chain-resolution-manager';
import { DrawSequenceManager } from '../duel-page/draw-sequence-manager';
import { MoveAnimationRouter } from '../duel-page/move-animation-router';
import { TargetIndicatorManager } from '../duel-page/target-indicator-manager';
import { BufferReplayBuilder } from '../duel-page/buffer-replay-builder';
import { ANIMATION_DATA_SOURCE } from '../duel-page/animation-data-source';
import { AuthService } from '../../../services/auth.service';
import { ReducedMotionService } from '../../../services/reduced-motion.service';
import { NotificationService } from '../../../core/services/notification.service';

import { EMPTY_DUEL_STATE } from '../types';
import type { DuelState } from '../types';
import type { BoardStatePayload, PlayerBoardState, BoardZone, CardOnField, ZoneId } from '../duel-ws.types';
import type { ReplayStreamNavEntry } from '../duel-ws-replay.types';

// =============================================================================
// Stubs
// =============================================================================

class StubReplayConnection {
  readonly connectionStatus = signal<'connecting' | 'connected' | 'disconnected'>('disconnected');
  readonly metadata = signal<unknown>(null);
  readonly totalResponses = signal(0);
  readonly error = signal<string | null>(null);
  readonly lastReceivedTurn = signal<number>(-1);
  readonly forkStatus = signal<'idle' | 'forking' | 'ready' | 'warning' | 'error'>('idle');
  readonly forkTokens = signal<unknown>(null);
  readonly forkWarning = signal<string | null>(null);
  readonly protocolMismatch = signal(false);
  connect = jasmine.createSpy('connect');
  disconnect = jasmine.createSpy('disconnect');
}

class StubReplayTransport {
  readonly currentIndex = signal<number>(0);
  readonly isPlaying = signal(false);
  readonly pausedAtBoundary = signal(false);
  configure = jasmine.createSpy('configure');
  destroy = jasmine.createSpy('destroy');
  seek = jasmine.createSpy('seek');
  scrub = jasmine.createSpy('scrub');
  stepForward = jasmine.createSpy('stepForward');
  stepBack = jasmine.createSpy('stepBack');
  togglePlay = jasmine.createSpy('togglePlay');
  skipStart = jasmine.createSpy('skipStart');
  skipEnd = jasmine.createSpy('skipEnd');
  seekToTurn = jasmine.createSpy('seekToTurn');
  haltPlaybackTimer = jasmine.createSpy('haltPlaybackTimer');
  restart = jasmine.createSpy('restart');
  maybeAdvance = jasmine.createSpy('maybeAdvance');
  resumeIfBoundaryWaiting = jasmine.createSpy('resumeIfBoundaryWaiting');
}

/** v4 Phase 5 (2026-06-05) — unified stub for `MockDuelConnection` which
 *  now owns BOTH the animation data source contract (perspective swap,
 *  processor surfaces) AND the legacy UI-facing surfaces formerly on
 *  `ReplayDuelAdapter` (busy, pendingPrompt, activeHint, etc). The
 *  `ANIMATION_DATA_SOURCE` token is bound to this in the test providers.
 *  Stream-pipeline callbacks (`appendChunk`, `loadStreamInit`) stay no-op
 *  spies since these specs don't exercise the stream path. */
class StubMockDuelConnection {
  // Stream pipeline (Phase 3)
  appendChunk = jasmine.createSpy('appendChunk');
  loadStreamInit = jasmine.createSpy('loadStreamInit');
  loadStream = jasmine.createSpy('loadStream');
  dispatchNext = jasmine.createSpy('dispatchNext').and.returnValue(false);
  simulatePlayerResponse = jasmine.createSpy('simulatePlayerResponse');
  getAutoResponseAt = jasmine.createSpy('getAutoResponseAt').and.returnValue(null);
  seekToOffset = jasmine.createSpy('seekToOffset');
  readonly messageCursor = signal(0);
  readonly navIndex = signal<ReadonlyArray<ReplayStreamNavEntry>>([]);
  cleanup = jasmine.createSpy('cleanup');

  // Animation pipeline surfaces (AnimationDataSource contract)
  readonly busy = signal(false);
  readonly pendingPrompt = signal<unknown>(null);
  readonly activeResponse = signal<unknown>(null);
  readonly activePlayer = signal<0 | 1>(0);
  readonly activeHint = signal<unknown>(null);
  readonly activeConfirmedCards = signal<unknown>(null);
  readonly animationQueue = signal<readonly unknown[]>([]);
  readonly activeChainLinks = signal<readonly unknown[]>([]);
  readonly pendingChainEntry = signal<unknown>(null);
  readonly chainPhase = signal<'idle' | 'building' | 'resolving'>('idle');
  private readonly _rendered = signal<DuelState>(structuredClone(EMPTY_DUEL_STATE));
  setRendered(s: DuelState): void { this._rendered.set(s); }
  readonly boardStateView = {
    renderedState: this._rendered.asReadonly(),
    logicalState: this._rendered.asReadonly(),
    hasLockedZones: false,
  };
  attachOutOfBandSink = jasmine.createSpy('attachOutOfBandSink');
}

class StubReplayFork {
  readonly forkEventIndex = signal<number | null>(null);
  readonly cachedNavIndex = signal<ReadonlyArray<ReplayStreamNavEntry>>([]);
  readonly forking = signal(false);
  fork = jasmine.createSpy('fork');
  cleanup = jasmine.createSpy('cleanup');
}

class StubPhaseAnnouncement {
  readonly announcement = signal<unknown>(null);
  readonly displayedPhase = signal<unknown>(null);
  readonly displayedTurnPlayer = signal<unknown>(null);
  readonly displayedTurnCount = signal<unknown>(null);
  phaseDisplayName = (phase: string): string => `phase:${phase}`;
  show = jasmine.createSpy('show');
  clear = jasmine.createSpy('clear');
}

class StubAnimationOrchestrator {
  // β.3 Lot 3.1 — `isAnimating` is now a projection on the real service.
  readonly isAnimating = { value: signal(false) };
  readonly animatingZone = signal<unknown>(null);
  readonly lpTracker = { animatingLpPlayer: signal<number | null>(null) };
  readonly eventStream = signal<readonly unknown[]>([]);
  destroy = jasmine.createSpy('destroy');
  resetForReplaySeek = jasmine.createSpy('resetForReplaySeek');
  startProcessingIfIdle = jasmine.createSpy('startProcessingIfIdle');
  onStateSync = jasmine.createSpy('onStateSync');
  pushToStream = jasmine.createSpy('pushToStream').and.returnValue(0);
}

class StubChainResolutionManager {
  readonly chainEntryAnimating = signal(false);
  readonly chainPromptGateActive = signal(false);
  readonly chainSolvedCount = signal(0);
  readonly isResolving = signal(false);
}

class StubCardInspection {
  readonly inspectedCard = signal<unknown>(null);
  readonly inspectorForceExpanded = signal(false);
  init = jasmine.createSpy('init');
  inspectByCode = jasmine.createSpy('inspectByCode').and.resolveTo();
  showUnknownCard = jasmine.createSpy('showUnknownCard');
  close = jasmine.createSpy('close');
}

class StubCardTravelEngine {
  registerContainer = jasmine.createSpy('registerContainer');
  registerZoneResolver = jasmine.createSpy('registerZoneResolver');
}

class StubAuthService {
  user = signal<{ id: string; pseudo?: string } | null>({ id: 'user-1', pseudo: 'AxelTest' });
}

class StubNotification {
  error = jasmine.createSpy('error');
  success = jasmine.createSpy('success');
}

class StubRouter {
  navigate = jasmine.createSpy('navigate').and.returnValue(Promise.resolve(true));
}

class StubDuelContext {
  configure = jasmine.createSpy('configure');
  reducedMotion = signal(false);
  ownPlayerIndex = (): number => 0;
  speedMultiplier = (): number => 1;
  isBoardActive = (): boolean => true;
  relativePlayer = (): 0 | 1 => 0;
  scaledDuration = (b: number): number => b;
  safetyTimeout = (b: number): number => b;
  announceEvent = jasmine.createSpy('announceEvent');
  // F1/F6 (2026-06-06) — perspective is now sourced from DuelContext
  // (single source of truth, mirror of SOLO PvP). Replaces the dead-write
  // `mockConn.perspectiveIndex`.
  readonly perspectiveSource = signal<0 | 1>(0);
  perspective(): ReturnType<typeof signal<0 | 1>> { return this.perspectiveSource; }
  setPerspective = jasmine.createSpy('setPerspective').and.callFake((v: 0 | 1) => this.perspectiveSource.set(v));
}

class StubTranslate {
  currentLang = 'en';
  // The component reads `instant` for label composition — return distinct
  // strings for the three keys so positionLabel can be asserted later.
  instant = (key: string, params?: Record<string, unknown>): string => {
    if (params) return `${key}(${JSON.stringify(params)})`;
    return key;
  };
  get = (key: string): { subscribe: (fn: (v: string) => void) => void } => ({ subscribe: fn => fn(key) });
  onLangChange = { subscribe: () => ({ unsubscribe: () => undefined }) };
  onTranslationChange = { subscribe: () => ({ unsubscribe: () => undefined }) };
  onDefaultLangChange = { subscribe: () => ({ unsubscribe: () => undefined }) };
}

// =============================================================================
// Fixtures
// =============================================================================

function makePlayer(lp: number, zones: BoardZone[] = []): PlayerBoardState {
  return { lp, deckCount: 0, extraCount: 0, zones };
}

function makeBoardState(turnCount: number, turnPlayer: 0 | 1 = 0, p0Zones: BoardZone[] = [], p1Zones: BoardZone[] = []): BoardStatePayload {
  return {
    turnPlayer, turnCount, phase: 'DRAW',
    players: [makePlayer(8000, p0Zones), makePlayer(8000, p1Zones)],
  };
}

function makeDuelState(turnCount: number, turnPlayer: 0 | 1 = 0, p0Zones: BoardZone[] = [], p1Zones: BoardZone[] = []): DuelState {
  return {
    turnPlayer, turnCount, phase: 'DRAW',
    players: [makePlayer(8000, p0Zones), makePlayer(8000, p1Zones)],
  };
}

function makePrecomputed(turnCount: number, label = 'evt', overrides: Partial<ReplayStreamNavEntry> = {}): ReplayStreamNavEntry {
  return {
    messageOffset: 0,
    boardStateSnapshot: makeBoardState(turnCount),
    events: [],
    label,
    responseCount: 0,
    turnNumber: turnCount,
    ...overrides,
  };
}

function makeRouteStub(replayId: string | null = 'replay-42'): ActivatedRoute {
  const paramMap = convertToParamMap(replayId ? { replayId } : {});
  const queryParamMap = convertToParamMap({});
  return {
    snapshot: { paramMap, queryParamMap },
    paramMap: of(paramMap),
  } as unknown as ActivatedRoute;
}

function setupTestBed(): void {
  TestBed.configureTestingModule({
    imports: [ReplayPageComponent],
    providers: [
      { provide: ActivatedRoute, useValue: makeRouteStub() },
      { provide: Router, useClass: StubRouter },
      { provide: TranslateService, useClass: StubTranslate },
      { provide: AuthService, useClass: StubAuthService },
      { provide: NotificationService, useClass: StubNotification },
    ],
  });

  TestBed.overrideComponent(ReplayPageComponent, {
    set: {
      template: '',
      providers: [
        { provide: ReplayConnectionService, useClass: StubReplayConnection },
        { provide: ReplayForkService, useClass: StubReplayFork },
        { provide: ReplayTransportService, useClass: StubReplayTransport },
        { provide: MockDuelConnection, useClass: StubMockDuelConnection },
        { provide: CardDataCacheService, useValue: { clearCache: () => undefined } },
        { provide: CardInspectionService, useClass: StubCardInspection },
        { provide: CardTravelEngine, useClass: StubCardTravelEngine },
        { provide: BoardEffectsService, useValue: {} },
        { provide: FloatRegistryService, useValue: {} },
        { provide: DuelCardArtService, useValue: { resolveUrl: () => '', setArtMap: () => undefined, prefetchCard: () => undefined } },
        { provide: DuelLogger, useValue: { log: () => undefined, warn: () => undefined, setTraceId: () => undefined } },
        { provide: LpAnimationTracker, useValue: { animatingLpPlayer: signal<number | null>(null) } },
        { provide: BattleAnimationTracker, useValue: {} },
        { provide: DuelContext, useClass: StubDuelContext },
        { provide: ChainResolutionManager, useClass: StubChainResolutionManager },
        { provide: DrawSequenceManager, useValue: {} },
        { provide: MoveAnimationRouter, useValue: {} },
        { provide: BufferReplayBuilder, useValue: {} },
        { provide: TargetIndicatorManager, useValue: {} },
        { provide: AnimationOrchestratorService, useClass: StubAnimationOrchestrator },
        { provide: PhaseAnnouncementService, useClass: StubPhaseAnnouncement },
        { provide: DuelToastService, useValue: {} },
        { provide: DebugLogService, useValue: { logServerMessage: () => undefined, logPlayerResponse: () => undefined } },
        {
          provide: DuelDebugService,
          useValue: {
            bindToWindow: () => undefined,
            unbindFromWindow: () => undefined,
            preActivationBufferAccessor: null as unknown,
          },
        },
        { provide: DuelWebSocketService, useValue: {} },
        // Real service — pure (signals + GameLogBuilder), no DI deps, inert
        // until the orchestrator taps it. The page wires it in its constructor.
        DuelGameLogService,
        ScopeResetDispatcher,
        { provide: ANIMATION_DATA_SOURCE, useExisting: MockDuelConnection },
      ],
    },
  });
}

function connOf(fixture: ComponentFixture<ReplayPageComponent>): StubReplayConnection {
  return fixture.componentRef.injector.get(ReplayConnectionService) as unknown as StubReplayConnection;
}
function adapterOf(fixture: ComponentFixture<ReplayPageComponent>): StubMockDuelConnection {
  return fixture.componentRef.injector.get(MockDuelConnection) as unknown as StubMockDuelConnection;
}
function transportOf(fixture: ComponentFixture<ReplayPageComponent>): StubReplayTransport {
  return fixture.componentRef.injector.get(ReplayTransportService) as unknown as StubReplayTransport;
}
function forkOf(fixture: ComponentFixture<ReplayPageComponent>): StubReplayFork {
  return fixture.componentRef.injector.get(ReplayForkService) as unknown as StubReplayFork;
}
function orchestratorOf(fixture: ComponentFixture<ReplayPageComponent>): StubAnimationOrchestrator {
  return fixture.componentRef.injector.get(AnimationOrchestratorService) as unknown as StubAnimationOrchestrator;
}

// localStorage shim — Karma runs in a real browser, so localStorage exists.
// We clear it per-test to keep each spec independent and predictable.
// `pref-reduced-motion` is the centralised animation toggle — the replay
// `animationsEnabled` default is derived from it, so it must be reset too.
function clearReplayPrefs(): void {
  localStorage.removeItem('pref-reduced-motion');
  localStorage.removeItem('replay.promptMode');
  localStorage.removeItem('replay.perspectiveIndex');
}

// =============================================================================
// turns + atEnd + boardStates fallback
// =============================================================================

describe('ReplayPageComponent — turns + navIndex fallback', () => {
  let fixture: ComponentFixture<ReplayPageComponent>;
  let component: ReplayPageComponent;
  let conn: StubReplayConnection;
  let fork: StubReplayFork;
  let mockConn: StubMockDuelConnection;

  beforeEach(() => {
    clearReplayPrefs();
    setupTestBed();
    fixture = TestBed.createComponent(ReplayPageComponent);
    component = fixture.componentInstance;
    conn = connOf(fixture);
    fork = forkOf(fixture);
    mockConn = adapterOf(fixture);
  });

  it('navIndex() falls back to fork.cachedNavIndex when live is empty', () => {
    // Live empty, fork cached has 2 entries — the component must read
    // through the cached pool so the post-fork viewer keeps rendering.
    fork.cachedNavIndex.set([makePrecomputed(1), makePrecomputed(2)]);
    expect(component.navIndex().length).toBe(2);

    // Then live arrives — it takes priority. The mock's navIndex signal
    // is the live source.
    (mockConn.navIndex as unknown as { set(v: ReadonlyArray<ReplayStreamNavEntry>): void }).set([makePrecomputed(1)]);
    expect(component.navIndex().length).toBe(1);
  });

  it('turns() returns [] for empty navIndex', () => {
    expect(component.turns()).toEqual([]);
  });

  it('turns() segments by turnCount and emits one TurnMeta per turn', () => {
    // 5 events: 2 in turn 1, 3 in turn 2 — expect 2 TurnMeta entries with
    // correct startIndex/endIndex/eventCount.
    mockConn.navIndex.set([
      makePrecomputed(1, 'a'), makePrecomputed(1, 'b'),
      makePrecomputed(2, 'c'), makePrecomputed(2, 'd'), makePrecomputed(2, 'e'),
    ]);
    const turns = component.turns();
    expect(turns.length).toBe(2);
    expect(turns[0]).toEqual(jasmine.objectContaining({ turnNumber: 1, startIndex: 0, endIndex: 1, eventCount: 2 }));
    expect(turns[1]).toEqual(jasmine.objectContaining({ turnNumber: 2, startIndex: 2, endIndex: 4, eventCount: 3 }));
  });

  it('turns() reads p1LP / p2LP from the FIRST state of each turn', () => {
    // The "Setup" turn (turnCount 0) shows starting LP. Then turn 1 starts
    // after one player paid — first state of turn 1 carries the new LP.
    const setup = makePrecomputed(0);
    setup.boardStateSnapshot.players = [makePlayer(8000), makePlayer(8000)];
    const turn1Start = makePrecomputed(1);
    turn1Start.boardStateSnapshot.players = [makePlayer(7000), makePlayer(8000)];
    const turn1End = makePrecomputed(1);
    turn1End.boardStateSnapshot.players = [makePlayer(6000), makePlayer(8000)];
    mockConn.navIndex.set([setup, turn1Start, turn1End]);
    const turns = component.turns();
    expect(turns[0]).toEqual(jasmine.objectContaining({ turnNumber: 0, p1LP: 8000, p2LP: 8000 }));
    // p1LP must be 7000 (first state of turn 1), NOT 6000 (last) — a
    // refactor that read endIndex would silently flip this.
    expect(turns[1]).toEqual(jasmine.objectContaining({ turnNumber: 1, p1LP: 7000, p2LP: 8000 }));
  });

  it('atEnd() is false until computedUpTo > 0 even when currentIndex >= upTo', () => {
    // Pre-data state: upTo=-1, currentIndex=0. The guard `upTo > 0`
    // prevents flagging "end of replay" before any state arrives.
    expect(component.atEnd()).toBe(false);

    // Phase 6 : feed 6 nav entries → navIndex.length = 6 → computedUpTo = 5.
    mockConn.navIndex.set(Array.from({ length: 6 }, (_, i) => makePrecomputed(1, `s${i}`)));

    transportOf(fixture).currentIndex.set(5);
    expect(component.atEnd()).toBe(true);

    transportOf(fixture).currentIndex.set(4);
    expect(component.atEnd()).toBe(false);
  });

  it('totalEvents() returns boardStates length', () => {
    expect(component.totalEvents()).toBe(0);
    mockConn.navIndex.set([makePrecomputed(1), makePrecomputed(1)]);
    expect(component.totalEvents()).toBe(2);
  });
});

// =============================================================================
// perspective swaps
// =============================================================================

describe('ReplayPageComponent — perspective swaps', () => {
  let fixture: ComponentFixture<ReplayPageComponent>;
  let component: ReplayPageComponent;
  let conn: StubReplayConnection;
  let mockConn: StubMockDuelConnection;
  let transport: StubReplayTransport;

  beforeEach(() => {
    clearReplayPrefs();
    setupTestBed();
    fixture = TestBed.createComponent(ReplayPageComponent);
    component = fixture.componentInstance;
    conn = connOf(fixture);
    mockConn = adapterOf(fixture);
    transport = transportOf(fixture);
  });

  it('replayDisplayedTurnPlayer swaps when perspective=1', () => {
    // currentState's turnPlayer=0 means "the actual ocgcore player 0 is
    // taking their turn". From perspective=1's viewpoint (we're player 1),
    // that translates to "opponent's turn" → 1.
    mockConn.navIndex.set([makePrecomputed(1, 'evt', { boardStateSnapshot: makeBoardState(1, /*turnPlayer*/ 0) })]);
    transport.currentIndex.set(0);

    component.perspectiveIndex.set(0);
    expect(component.replayDisplayedTurnPlayer()).toBe(0);

    component.perspectiveIndex.set(1);
    expect(component.replayDisplayedTurnPlayer()).toBe(1);
  });

  it('replayDisplayedTurnPlayer is null when no current state', () => {
    expect(component.replayDisplayedTurnPlayer()).toBeNull();
  });
});

// =============================================================================
// keyboard handler
// =============================================================================

describe('ReplayPageComponent — onKeydown dispatch', () => {
  let fixture: ComponentFixture<ReplayPageComponent>;
  let component: ReplayPageComponent;
  let transport: StubReplayTransport;

  beforeEach(() => {
    clearReplayPrefs();
    setupTestBed();
    fixture = TestBed.createComponent(ReplayPageComponent);
    component = fixture.componentInstance;
    transport = transportOf(fixture);
  });

  function press(key: string, target?: EventTarget): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, cancelable: true });
    if (target) Object.defineProperty(event, 'target', { value: target });
    component.onKeydown(event);
    return event;
  }

  it('ArrowRight → stepForward (delegated to transport)', () => {
    press('ArrowRight', document.body);
    expect(transport.stepForward).toHaveBeenCalled();
  });

  it('ArrowLeft → stepBack (with abortAndClean)', () => {
    press('ArrowLeft', document.body);
    expect(transport.stepBack).toHaveBeenCalled();
  });

  it('Space → togglePlay AND preventDefault (avoid page scroll)', () => {
    const event = press(' ', document.body);
    expect(transport.togglePlay).toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it('Home → skipStart, End → skipEnd', () => {
    press('Home', document.body);
    expect(transport.skipStart).toHaveBeenCalled();

    press('End', document.body);
    expect(transport.skipEnd).toHaveBeenCalled();
  });

  it('typing in INPUT does NOT dispatch — guard on TARGET tag', () => {
    const input = document.createElement('input');
    press('ArrowRight', input);
    expect(transport.stepForward).not.toHaveBeenCalled();
  });

  it('typing in TEXTAREA does NOT dispatch', () => {
    const textarea = document.createElement('textarea');
    press(' ', textarea);
    expect(transport.togglePlay).not.toHaveBeenCalled();
  });

  it('contentEditable target does NOT dispatch', () => {
    const div = document.createElement('div');
    div.contentEditable = 'true';
    press('ArrowRight', div);
    expect(transport.stepForward).not.toHaveBeenCalled();
  });

  it('L toggles the game-log panel', () => {
    // DuelGameLogService is provided at the component level, not the module —
    // pull it from the component injector, not TestBed's root injector.
    const gameLog = fixture.debugElement.injector.get(DuelGameLogService);
    expect(gameLog.panelOpen()).toBe(false);
    press('l', document.body);
    expect(gameLog.panelOpen()).toBe(true);
    // Second press begins the close — `panelOpen` stays true until the panel
    // component finishes the exit transition; `panelClosing` is the live flag.
    press('L', document.body);
    expect(gameLog.panelClosing()).toBe(true);
  });

  it('unmapped key is a no-op', () => {
    press('q', document.body);
    expect(transport.stepForward).not.toHaveBeenCalled();
    expect(transport.togglePlay).not.toHaveBeenCalled();
  });
});

// =============================================================================
// toggle handlers (perspective / promptMode / animations)
// =============================================================================

describe('ReplayPageComponent — toggle handlers', () => {
  let fixture: ComponentFixture<ReplayPageComponent>;
  let component: ReplayPageComponent;
  let conn: StubReplayConnection;
  let adapter: StubMockDuelConnection;
  let mockConn: StubMockDuelConnection;
  let transport: StubReplayTransport;

  beforeEach(() => {
    clearReplayPrefs();
    setupTestBed();
    fixture = TestBed.createComponent(ReplayPageComponent);
    component = fixture.componentInstance;
    conn = connOf(fixture);
    adapter = adapterOf(fixture);
    mockConn = adapter;
    transport = transportOf(fixture);
  });

  it('onTogglePerspective flips the index, persists to localStorage, and jumps to current state', () => {
    const state = makePrecomputed(1);
    mockConn.navIndex.set([state]);
    transport.currentIndex.set(0);

    expect(component.perspectiveIndex()).toBe(0);
    component.onTogglePerspective();
    expect(component.perspectiveIndex()).toBe(1);
    expect(localStorage.getItem('replay.perspectiveIndex')).toBe('1');
    // F1/F6 (2026-06-06) — single source of truth = DuelContext. The
    // toggle now writes through `duelCtx.setPerspective(...)` ; the
    // mock reads it via `_duelCtx.perspective()()` for board-state swap.
    // The legacy `adapter.perspectiveIndex` signal was retired. DuelContext
    // is provided at the component level (TestBed.overrideComponent), so
    // we resolve the stub via the fixture's debugElement injector.
    const duelCtxStub = fixture.debugElement.injector.get(DuelContext) as unknown as StubDuelContext;
    expect(duelCtxStub.setPerspective).toHaveBeenCalledWith(1);
    // v4 Phase 5 — onTogglePerspective re-seats the mock at the current
    // index via seekToOffset (replaces adapter.jumpToState(state)).
    expect(adapter.seekToOffset).toHaveBeenCalledWith(0);
    expect(transport.haltPlaybackTimer).toHaveBeenCalled();
  });

  it('onTogglePromptMode flips and persists', () => {
    expect(component.promptMode()).toBe('decision');
    // v4 Phase 5 — `collapseRemainingSteps` retired. The mock has no
    // step queue to collapse ; switching to 'result' just flips the
    // signal + persists. The next `maybeAdvance` tick proceeds through
    // prompts via the fixed-delay auto-respond.
    adapter.pendingPrompt.set({ type: 'SELECT_PLACE' });

    component.onTogglePromptMode();
    expect(component.promptMode()).toBe('result');
    expect(localStorage.getItem('replay.promptMode')).toBe('result');

    component.onTogglePromptMode();
    expect(component.promptMode()).toBe('decision');
  });

  it('onTogglePromptMode flips to result with no active prompt', () => {
    adapter.pendingPrompt.set(null);
    component.onTogglePromptMode();
    expect(component.promptMode()).toBe('result');
  });

  it('onToggleAnimations flips (session-only), jumpToState, and restarts only when isPlaying', () => {
    const state = makePrecomputed(1);
    mockConn.navIndex.set([state]);
    transport.currentIndex.set(0);

    // Default is the inverse of the centralised reduced-motion state — capture
    // it rather than assuming, so the test is independent of the CI OS MQ.
    const initial = component.animationsEnabled();

    // Not playing: no restart.
    component.onToggleAnimations();
    expect(component.animationsEnabled()).toBe(!initial);
    // Not persisted — the replay toggle is a session-only override.
    expect(localStorage.getItem('replay.animationsEnabled')).toBeNull();
    // v4 Phase 5 — onToggleAnimations re-seats the mock at current index
    // via seekToOffset (replaces adapter.jumpToState(state)).
    expect(adapter.seekToOffset).toHaveBeenCalledWith(0);
    expect(transport.restart).not.toHaveBeenCalled();

    // Playing: restart fires.
    transport.isPlaying.set(true);
    adapter.seekToOffset.calls.reset();
    component.onToggleAnimations();
    expect(component.animationsEnabled()).toBe(initial);
    expect(transport.restart).toHaveBeenCalled();
  });

  it('animationsEnabled defaults from ReducedMotionService (Preferences value)', () => {
    const motion = TestBed.inject(ReducedMotionService);
    // Inverse relationship: reduced-motion ON => animations OFF.
    expect(component.animationsEnabled()).toBe(!motion.enabled());
  });
});

// =============================================================================
// zone browser concurrency guard
// =============================================================================

describe('ReplayPageComponent — zone browser', () => {
  let fixture: ComponentFixture<ReplayPageComponent>;
  let component: ReplayPageComponent;
  let adapter: StubMockDuelConnection;

  beforeEach(() => {
    clearReplayPrefs();
    setupTestBed();
    fixture = TestBed.createComponent(ReplayPageComponent);
    component = fixture.componentInstance;
    adapter = adapterOf(fixture);
  });

  function makeZoneCard(cardCode: number): CardOnField {
    return { cardCode, name: 'C', position: 0, overlayMaterials: [], counters: {} } as unknown as CardOnField;
  }

  it('onZonePillRequest opens the browser with the requested zoneId + cards', () => {
    adapter.setRendered(makeDuelState(1, 0, [{ zoneId: 'GY', cards: [makeZoneCard(1), makeZoneCard(2)] } as BoardZone]));
    component.onZonePillRequest({ zoneId: 'GY' as ZoneId, playerIndex: 0 });
    const state = component.zoneBrowserState();
    expect(state).toBeTruthy();
    expect(state?.zoneId).toBe('GY');
    expect(state?.playerIndex).toBe(0);
    expect(state?.cards.length).toBe(2);
  });

  it('onZonePillRequest assigns a monotonic openId per call', () => {
    adapter.setRendered(makeDuelState(1, 0, [{ zoneId: 'GY', cards: [] } as BoardZone]));
    component.onZonePillRequest({ zoneId: 'GY' as ZoneId, playerIndex: 0 });
    const id1 = component.zoneBrowserState()?.openId;
    component.onZonePillRequest({ zoneId: 'BANISHED' as ZoneId, playerIndex: 0 });
    const id2 = component.zoneBrowserState()?.openId;
    expect(id2).toBeGreaterThan(id1!);
  });

  it('clicking another pile switches the open browser to that pile', () => {
    adapter.setRendered(makeDuelState(1, 0, [
      { zoneId: 'BANISHED', cards: [makeZoneCard(1)] } as BoardZone,
      { zoneId: 'GY', cards: [makeZoneCard(2), makeZoneCard(3)] } as BoardZone,
    ]));
    component.onZonePillRequest({ zoneId: 'BANISHED' as ZoneId, playerIndex: 0 });
    component.onZonePillRequest({ zoneId: 'GY' as ZoneId, playerIndex: 0 });
    expect(component.zoneBrowserState()?.zoneId).toBe('GY');
    expect(component.zoneBrowserState()?.cards.length).toBe(2);
  });

  it('clicking the open pile again asks the browser to close (animated), without reopening it', () => {
    adapter.setRendered(makeDuelState(1, 0, [{ zoneId: 'BANISHED', cards: [makeZoneCard(1)] } as BoardZone]));
    const overlay = jasmine.createSpyObj<PvpZoneBrowserOverlayComponent>('PvpZoneBrowserOverlayComponent', ['close']);
    (component as unknown as { zoneBrowserOverlay: () => PvpZoneBrowserOverlayComponent }).zoneBrowserOverlay = () => overlay;
    component.onZonePillRequest({ zoneId: 'BANISHED' as ZoneId, playerIndex: 0 });
    const openId = component.zoneBrowserState()!.openId;
    component.onZonePillRequest({ zoneId: 'BANISHED' as ZoneId, playerIndex: 0 });
    expect(overlay.close).toHaveBeenCalledTimes(1);
    expect(component.zoneBrowserState()?.openId).toBe(openId);
  });

  it('closeZoneBrowser with stale openId is ignored — concurrency guard', () => {
    // Open #1, then open #2. A late close arriving for #1 must NOT close
    // the now-active #2.
    adapter.setRendered(makeDuelState(1, 0, [{ zoneId: 'GY', cards: [] } as BoardZone]));
    component.onZonePillRequest({ zoneId: 'GY' as ZoneId, playerIndex: 0 });
    const staleId = component.zoneBrowserState()!.openId;
    component.onZonePillRequest({ zoneId: 'BANISHED' as ZoneId, playerIndex: 0 });
    component.closeZoneBrowser(staleId);
    expect(component.zoneBrowserState()).not.toBeNull();
  });

  it('closeZoneBrowser with current openId closes the browser', () => {
    adapter.setRendered(makeDuelState(1, 0, [{ zoneId: 'GY', cards: [] } as BoardZone]));
    component.onZonePillRequest({ zoneId: 'GY' as ZoneId, playerIndex: 0 });
    const currentId = component.zoneBrowserState()!.openId;
    component.closeZoneBrowser(currentId);
    expect(component.zoneBrowserState()).toBeNull();
  });

  it('closeZoneBrowser without openId argument always closes (legacy behavior)', () => {
    adapter.setRendered(makeDuelState(1, 0, [{ zoneId: 'GY', cards: [] } as BoardZone]));
    component.onZonePillRequest({ zoneId: 'GY' as ZoneId, playerIndex: 0 });
    component.closeZoneBrowser();
    expect(component.zoneBrowserState()).toBeNull();
  });

  it('onZonePillRequest is a no-op when the player slot is missing', () => {
    // Edge: state.players[5] is undefined — must NOT throw, must NOT open.
    adapter.setRendered(makeDuelState(1));
    component.onZonePillRequest({ zoneId: 'GY' as ZoneId, playerIndex: 5 });
    expect(component.zoneBrowserState()).toBeNull();
  });
});

// =============================================================================
// hand getters (playerHand / opponentHand)
// =============================================================================

describe('ReplayPageComponent — hand getters', () => {
  let fixture: ComponentFixture<ReplayPageComponent>;
  let component: ReplayPageComponent;
  let adapter: StubMockDuelConnection;

  beforeEach(() => {
    clearReplayPrefs();
    setupTestBed();
    fixture = TestBed.createComponent(ReplayPageComponent);
    component = fixture.componentInstance;
    adapter = adapterOf(fixture);
  });

  function makeHandCard(code: number): CardOnField {
    return { cardCode: code, name: 'H', position: 0, overlayMaterials: [], counters: {} } as unknown as CardOnField;
  }

  it('playerHand reads HAND zone from players[0]', () => {
    adapter.setRendered(makeDuelState(1, 0, [{ zoneId: 'HAND', cards: [makeHandCard(1), makeHandCard(2)] } as BoardZone]));
    expect(component.playerHand().length).toBe(2);
  });

  it('opponentHand reads HAND zone from players[1]', () => {
    adapter.setRendered(makeDuelState(1, 0, [], [{ zoneId: 'HAND', cards: [makeHandCard(3)] } as BoardZone]));
    expect(component.opponentHand().length).toBe(1);
    expect(component.opponentHand()[0].cardCode).toBe(3);
  });

  it('playerHand returns [] when HAND zone is absent', () => {
    adapter.setRendered(makeDuelState(1));
    expect(component.playerHand()).toEqual([]);
  });

  it('playerHand returns [] when player slot is missing', () => {
    // Defensive: a future malformed state with players: [] must not crash.
    const state = makeDuelState(1);
    state.players = [] as unknown as DuelState['players'];
    adapter.setRendered(state);
    expect(component.playerHand()).toEqual([]);
    expect(component.opponentHand()).toEqual([]);
  });
});

// =============================================================================
// F4 — keyboard, sheet open/close, end-overlay, copy-link, zoom, seekToTurn
// =============================================================================

describe('ReplayPageComponent — F4 wiring', () => {
  let fixture: ComponentFixture<ReplayPageComponent>;
  let component: ReplayPageComponent;
  let conn: StubReplayConnection;
  let mockConn: StubMockDuelConnection;
  let transport: StubReplayTransport;
  let orchestrator: StubAnimationOrchestrator;

  beforeEach(() => {
    clearReplayPrefs();
    localStorage.removeItem('replay.zoomLevel');
    setupTestBed();
    fixture = TestBed.createComponent(ReplayPageComponent);
    component = fixture.componentInstance;
    conn = connOf(fixture);
    mockConn = adapterOf(fixture);
    transport = transportOf(fixture);
    orchestrator = orchestratorOf(fixture);
  });

  function press(key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, cancelable: true });
    Object.defineProperty(event, 'target', { value: document.body });
    component.onKeydown(event);
    return event;
  }

  // ── ? opens cheat sheet on QWERTY + AZERTY ────────────────────────────────
  it('"?" key opens the cheat sheet (QWERTY US + AZERTY FR both emit U+003F)', () => {
    expect(component.cheatSheetOpen()).toBe(false);
    press('?');
    expect(component.cheatSheetOpen()).toBe(true);
  });

  // ── Escape closes overlays in priority order ──────────────────────────────
  it('Escape closes the cheat sheet first when open', () => {
    component.cheatSheetOpen.set(true);
    press('Escape');
    expect(component.cheatSheetOpen()).toBe(false);
  });

  it('Escape closes the picker before falling through to other overlays', () => {
    component.pickerOpen.set(true);
    component.optionsOpen.set(true);
    press('Escape');
    expect(component.pickerOpen()).toBe(false);
    // optionsOpen unchanged — picker had priority and consumed the Esc.
    expect(component.optionsOpen()).toBe(true);
  });

  // ── Sheet open/close handlers ─────────────────────────────────────────────
  it('onOpen* / onClose* flip their respective signals', () => {
    component.onOpenCheatSheet();   expect(component.cheatSheetOpen()).toBe(true);
    component.onCloseCheatSheet();  expect(component.cheatSheetOpen()).toBe(false);
    component.onOpenPicker();       expect(component.pickerOpen()).toBe(true);
    component.onClosePicker();      expect(component.pickerOpen()).toBe(false);
    component.onOpenOptions();      expect(component.optionsOpen()).toBe(true);
    component.onCloseOptions();     expect(component.optionsOpen()).toBe(false);
    component.onOpenDetails();      expect(component.detailsOpen()).toBe(true);
    component.onCloseDetails();     expect(component.detailsOpen()).toBe(false);
  });

  // ── Zoom level persistence ────────────────────────────────────────────────
  it('onZoomLevelChange updates the signal AND persists to localStorage', () => {
    expect(component.zoomLevel()).toBe(1);
    component.onZoomLevelChange(3);
    expect(component.zoomLevel()).toBe(3);
    expect(localStorage.getItem('replay.zoomLevel')).toBe('3');
  });

  it('restores zoomLevel from localStorage on construction', () => {
    // Tear down the previous fixture + module, then build a fresh one with
    // a pre-seeded pref so the new instance reads it at field initialiser time.
    fixture.destroy();
    TestBed.resetTestingModule();
    localStorage.setItem('replay.zoomLevel', '2');
    setupTestBed();
    const fx2 = TestBed.createComponent(ReplayPageComponent);
    expect(fx2.componentInstance.zoomLevel()).toBe(2);
    fx2.destroy();
  });

  // ── onSeekToTurn delegates to transport with abortAndClean ────────────────
  it('onSeekToTurn calls transport.seekToTurn with the current turns()', () => {
    mockConn.navIndex.set([
      makePrecomputed(0, 'setup'), makePrecomputed(1, 'a'), makePrecomputed(1, 'b'),
    ]);
    // Phase 6 : computedUpTo derived from navIndex length — no-op (length=2+1 set above)

    component.onSeekToTurn(1);
    expect(transport.seekToTurn).toHaveBeenCalledWith(1, jasmine.any(Array));
  });

  it('onSeekToTurn no-ops when target turn is not yet computed', () => {
    // Phase 6 — computedUpTo = navIndex.length - 1. Setup-only state means
    // navIndex has 1 entry (turn 0), so computedUpTo=0. Turn 1's startIndex=1
    // > computedUpTo=0 → seekToTurn must no-op.
    mockConn.navIndex.set([makePrecomputed(0, 'setup')]);
    component.onSeekToTurn(1);
    expect(transport.seekToTurn).not.toHaveBeenCalled();
  });

  it('onSeekToTurn no-ops on out-of-range index', () => {
    mockConn.navIndex.set([makePrecomputed(0, 'setup'), makePrecomputed(1, 'a')]);
    // Phase 6 : computedUpTo derived from navIndex length — no-op (length=1+1 set above)

    component.onSeekToTurn(42);
    expect(transport.seekToTurn).not.toHaveBeenCalled();
  });

  it('onSwipeLeft delegates to onSeekToTurn(currentTurnIndex + 1)', () => {
    mockConn.navIndex.set([
      makePrecomputed(0, 'setup'), makePrecomputed(1, 'a'),
    ]);
    // Phase 6 : computedUpTo derived from navIndex length — no-op (length=1+1 set above)

    transport.currentIndex.set(0);
    component.onSwipeLeft();
    expect(transport.seekToTurn).toHaveBeenCalledWith(1, jasmine.any(Array));
  });

  it('onSwipeLeft at last turn does NOT call transport.seekToTurn (bounds guard)', () => {
    mockConn.navIndex.set([makePrecomputed(0, 'setup'), makePrecomputed(1, 'a')]);
    // Phase 6 : computedUpTo derived from navIndex length — no-op (length=1+1 set above)

    transport.currentIndex.set(1); // already on the last computed turn
    component.onSwipeLeft();
    expect(transport.seekToTurn).not.toHaveBeenCalled();
  });

  // ── endOverlayState ───────────────────────────────────────────────────────
  it('endOverlayState is null until atEnd() is true', () => {
    mockConn.navIndex.set([makePrecomputed(1)]);
    // Phase 6 : computedUpTo derived from navIndex length — no-op (length=0+1 set above)

    transport.currentIndex.set(0);
    conn.metadata.set({ playerUsernames: ['AxelTest', 'Opp'], result: 'victory' });
    // Not at end yet (atEnd needs upTo > 0 + currentIndex >= upTo, but upTo=0 → atEnd=false)
    expect(component.endOverlayState()).toBeNull();
  });

  it('endOverlayState maps result via deriveOutcome from local perspective', () => {
    mockConn.navIndex.set([makePrecomputed(1), makePrecomputed(2)]);
    // Phase 6 : computedUpTo derived from navIndex length — no-op (length=1+1 set above)

    transport.currentIndex.set(1);
    conn.metadata.set({
      playerUsernames: ['AxelTest', 'OppName'],
      deckNames: ['MyDeck', 'OppDeck'],
      result: 'victory',
      turnCount: 2,
    } as unknown);
    const eo = component.endOverlayState();
    expect(eo).not.toBeNull();
    expect(eo?.outcome).toBe('victory');
    expect(eo?.selfName).toBe('AxelTest');
    expect(eo?.oppName).toBe('OppName');
  });

  it('endOverlayState returns null when metadata is missing even at end', () => {
    mockConn.navIndex.set([makePrecomputed(1), makePrecomputed(2)]);
    // Phase 6 : computedUpTo derived from navIndex length — no-op (length=1+1 set above)

    transport.currentIndex.set(1);
    conn.metadata.set(null);
    expect(component.endOverlayState()).toBeNull();
  });

  // The victory popup must wait for the LAST nav entry's animations to drain —
  // showing it over an in-flight final animation (XYZ summon, LP tick…) cut the
  // animation short (reported 2026-06-16).
  it('endOverlayState stays null while the queue is busy at end, appears once it drains', () => {
    mockConn.navIndex.set([makePrecomputed(1), makePrecomputed(2)]);
    transport.currentIndex.set(1);
    conn.metadata.set({ playerUsernames: ['AxelTest', 'Opp'], result: 'victory', turnCount: 2 } as unknown);

    // At end but the animation queue still has events → hold the overlay.
    mockConn.busy.set(true);
    expect(component.endOverlayState()).toBeNull();

    // Queue drained → overlay appears.
    mockConn.busy.set(false);
    expect(component.endOverlayState()).not.toBeNull();
  });

  it('endOverlayState stays null while the runner is animating at end', () => {
    mockConn.navIndex.set([makePrecomputed(1), makePrecomputed(2)]);
    transport.currentIndex.set(1);
    conn.metadata.set({ playerUsernames: ['AxelTest', 'Opp'], result: 'victory', turnCount: 2 } as unknown);

    orchestrator.isAnimating.value.set(true);
    expect(component.endOverlayState()).toBeNull();

    orchestrator.isAnimating.value.set(false);
    expect(component.endOverlayState()).not.toBeNull();
  });

  // ── onCopyLink ────────────────────────────────────────────────────────────
  // window.location is not configurable in Karma, so we use the real origin
  // and only verify the writeText was called with a URL containing the
  // seekTo query param + the replayId. Full URL exactness is verified
  // implicitly by inspecting the call argument shape.
  it('onCopyLink writes the URL with seekTo + flashes the success state', async () => {
    transport.currentIndex.set(7);
    const writeSpy = jasmine.createSpy('writeText').and.resolveTo();
    spyOnProperty(navigator, 'clipboard', 'get').and.returnValue({ writeText: writeSpy } as unknown as Clipboard);

    await component.onCopyLink();

    expect(writeSpy).toHaveBeenCalledTimes(1);
    const url = writeSpy.calls.mostRecent().args[0] as string;
    expect(url).toContain('/pvp/replay/replay-42?seekTo=7');
    expect(component.copyJustSucceeded()).toBe(true);
  });

  it('onCopyLink falls back to execCommand when navigator.clipboard fails', async () => {
    transport.currentIndex.set(3);
    const writeSpy = jasmine.createSpy('writeText').and.rejectWith(new Error('no clipboard'));
    spyOnProperty(navigator, 'clipboard', 'get').and.returnValue({ writeText: writeSpy } as unknown as Clipboard);
    const execSpy = spyOn(document, 'execCommand').and.returnValue(true);

    await component.onCopyLink();

    expect(writeSpy).toHaveBeenCalled();
    expect(execSpy).toHaveBeenCalledWith('copy');
    expect(component.copyJustSucceeded()).toBe(true);
  });

  // ── hasNonDefaultOption ───────────────────────────────────────────────────
  it('hasNonDefaultOption flags any non-default visionnage option', () => {
    // Default state — every option at its centralised default.
    expect(component.hasNonDefaultOption()).toBe(false);
    // Flipping animations away from the Preferences default flags it.
    component.animationsEnabled.set(!component.animationsEnabled());
    expect(component.hasNonDefaultOption()).toBe(true);
    // Back to default, then a non-default prompt mode also flags it.
    component.animationsEnabled.set(!component.animationsEnabled());
    component.promptMode.set('result');
    expect(component.hasNonDefaultOption()).toBe(true);
  });

  // ── isNarrow / matchMedia ─────────────────────────────────────────────────
  it('exposes isNarrow signal driven by matchMedia(< 760px)', () => {
    // The constructor reads window.matchMedia which jsdom-like envs honour
    // (defaults to false unless the test forces it). We only verify the
    // signal exists + is boolean — the listener wiring is in ngOnInit, not
    // tested here because ngOnInit is gated behind connect() in the legacy
    // suite.
    expect(typeof component.isNarrow()).toBe('boolean');
  });

  // ── currentTurnIndex ──────────────────────────────────────────────────────
  it('currentTurnIndex resolves to the turn containing currentIndex', () => {
    mockConn.navIndex.set([
      makePrecomputed(0, 'setup'),
      makePrecomputed(1, 'a'), makePrecomputed(1, 'b'),
      makePrecomputed(2, 'c'),
    ]);
    transport.currentIndex.set(0);  expect(component.currentTurnIndex()).toBe(0); // setup
    transport.currentIndex.set(2);  expect(component.currentTurnIndex()).toBe(1); // turn 1
    transport.currentIndex.set(3);  expect(component.currentTurnIndex()).toBe(2); // turn 2
  });

  // ── mySide ────────────────────────────────────────────────────────────────
  it('mySide returns 1 when auth pseudo matches the second player', () => {
    conn.metadata.set({ playerUsernames: ['Other', 'AxelTest'] } as unknown);
    expect(component.mySide()).toBe(1);
  });

  it('mySide returns 0 when auth pseudo matches the first player (or default)', () => {
    conn.metadata.set({ playerUsernames: ['AxelTest', 'Other'] } as unknown);
    expect(component.mySide()).toBe(0);
  });
});

// =============================================================================
// Couche 3 — Provider doctrine (bug 5 of 2026-06-03 session)
//
// Context: `ScopeResetDispatcher` MUST be provided in the page's providers
// array so that `AnimationOrchestratorService.inject(ScopeResetDispatcher,
// { optional: true })` resolves to a real instance. If forgotten, every
// `resetForReplaySeek` / `resetForPerspectiveSwitch` becomes a silent
// no-op : projections like `OverlayShowReadyProjection` keep their state
// across the seek, causing the post-seek 2nd-play "overlay shows
// instantly without waiting for cost MSG_MOVE" bug (originally root-caused
// 2026-06-03 via Playwright).
//
// LIMITATION : the `setupTestBed()` harness `overrideComponent`'s the
// providers, REPLACING the component's own providers array. So this spec
// CAN'T detect a missing `ScopeResetDispatcher` in the component's
// `@Component({ providers: ... })` directly — the test harness always
// provides it. To make the missing-provider scenario detectable would
// require booting the component WITHOUT the override (full provider
// graph + http/router stubs at the root injector level), which is a
// bigger refactor.
//
// What this spec DOES pin : `ScopeResetDispatcher` is resolved without
// `{ optional: true }` at the component's injector level. The shape of
// the service (dispatch / register methods) is also asserted, so any
// future API change is caught. If the production code drops the
// `optional: true` flag entirely (the cleaner fix discussed for a
// follow-up session — see the "retire optional:true" task), this spec
// remains correct.
// =============================================================================

describe('ReplayPageComponent — provider doctrine (2026-06-03 bug 5 regression filet)', () => {
  beforeEach(() => {
    clearReplayPrefs();
    setupTestBed();
  });

  it('resolves ScopeResetDispatcher non-optional at the component injector', () => {
    const fixture = TestBed.createComponent(ReplayPageComponent);
    // Non-optional inject — throws if missing, which is the contract we
    // want : the dispatcher MUST be reachable from the orchestrator's
    // injection scope.
    const dispatcher = fixture.componentRef.injector.get(ScopeResetDispatcher);
    expect(dispatcher).toBeTruthy();
    expect(typeof dispatcher.dispatch).toBe('function');
    expect(typeof dispatcher.register).toBe('function');
  });

  // F2 (2026-06-04) — `chainOverlayActive` is built on `viewChild()` which
  // returns `undefined` until `ngAfterViewInit`. The computed defends with
  // `?? false`. `transport.configure({overlayActive: this.chainOverlayActive})`
  // is wired in the constructor (BEFORE the view is created), so during the
  // bootstrap window the gate reads `false`. This is acceptable because
  // `adapter.activePrompt()` is null at mount — there's nothing for
  // `maybeAdvance` to dismiss. The defensive guard is what makes the
  // constructor-wired call to `transport.configure` safe.
  it('chainOverlayActive defends false during bootstrap (viewChild undefined)', () => {
    const fixture = TestBed.createComponent(ReplayPageComponent);
    // No detectChanges yet — view is not created, viewChild() returns undefined.
    // The computed must NOT throw — the `?? false` fallback is what makes
    // `transport.configure` safe to call from the constructor.
    const cmp = fixture.componentInstance as unknown as { chainOverlayActive: () => boolean };
    expect(cmp.chainOverlayActive()).toBeFalse();
  });
});
