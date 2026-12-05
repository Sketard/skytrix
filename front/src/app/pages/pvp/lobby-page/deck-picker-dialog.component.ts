import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatIconButton } from '@angular/material/button';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatIcon } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { DeckBuildService } from '../../../services/deck-build.service';
import { ShortDeck } from '../../../core/model/short-deck';
import { DeckCardSkeletonComponent } from '../../../shared/skel';
import { BottomSheetHandleComponent } from '../../../shared/bottom-sheet-handle';
import { DECK_FETCH_ERROR_TIMEOUT_MS } from '../pvp-timings';
import { TurnTimeSliderComponent } from '../turn-time-slider/turn-time-slider.component';
import { TURN_TIME_MAX_SECS, clampTurnTime } from '../turn-time-slider/turn-time.utils';

export type DeckPickerContext = 'create' | 'join' | 'quickDuel';

interface DeckPickerDialogData {
  context: DeckPickerContext;
}

/** Shared dialog config for the deck picker — used by every caller (lobby
 *  CTAs + direct-URL join via the room state machine). Sizing + position
 *  are intentionally NOT set here: the `holo-modal-panel` SCSS utility
 *  drives both via media queries, so the modal reacts live to viewport
 *  changes (devtools responsive toggle, device rotation) instead of being
 *  frozen to whatever the breakpoint was at `dialog.open()` time. */
// Fixed id linking the dialog container's accessible name to the visible
// <h2> title (axe `aria-dialog-name`). A single deck-picker is open at a
// time, so a constant id cannot collide.
const DECK_PICKER_TITLE_ID = 'deck-picker-title';

export function deckPickerDialogConfig() {
  return {
    panelClass: 'holo-modal-panel',
    backdropClass: 'holo-modal-backdrop',
    maxWidth: '100vw',
    ariaLabelledBy: DECK_PICKER_TITLE_ID,
  };
}

const TITLES: Record<DeckPickerContext, string> = {
  create: 'deckPicker.title.create',
  join: 'deckPicker.title.join',
  quickDuel: 'deckPicker.title.quickDuel',
};

const SUBTITLES: Record<DeckPickerContext, string> = {
  create: 'deckPicker.subtitle.create',
  join: 'deckPicker.subtitle.join',
  quickDuel: 'deckPicker.subtitle.quickDuel',
};

const TITLE_ICONS: Record<DeckPickerContext, string> = {
  create: 'style',
  join: 'style',
  quickDuel: 'bolt',
};

/** Initial turn time per context; `null` = the context has no turn-time option. */
const DEFAULT_TURN_TIME_SECS: Record<DeckPickerContext, number | null> = {
  create: TURN_TIME_MAX_SECS,
  join: null,
  quickDuel: 1200,
};

const CONFIRM_LABELS: Record<DeckPickerContext, string> = {
  create: 'deckPicker.confirm.create',
  join: 'deckPicker.confirm.join',
  quickDuel: 'deckPicker.confirm.quickDuel',
};

// Mirror of back/src/main/java/com/skytrix/model/enums/DeckKeyword.java —
// MAIN ∈ [40, 60], EXTRA ≤ 15, SIDE ≤ 15. Backend is the source of truth
// (deck.valid is the authoritative gate), front-only constants are kept here
// solely to format a human-readable "why invalid" tooltip without a round-trip.
const MAIN_DECK_MIN_SIZE = 40;
const MAIN_DECK_MAX_SIZE = 60;

const CARD_BACK_FALLBACK = 'assets/images/card_back.jpg';

@Component({
  selector: 'app-deck-picker-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatDialogContent, MatDialogActions, MatDialogClose,
    MatIconButton, MatSlideToggle, MatIcon,
    RouterLink, TranslatePipe,
    DeckCardSkeletonComponent, BottomSheetHandleComponent, TurnTimeSliderComponent,
  ],
  templateUrl: './deck-picker-dialog.component.html',
  styleUrl: './deck-picker-dialog.component.scss',
})
export class DeckPickerDialogComponent implements OnInit {
  readonly dialogRef = inject(MatDialogRef<DeckPickerDialogComponent>);
  private readonly deckBuildService = inject(DeckBuildService);
  private readonly translate = inject(TranslateService);
  private readonly data: DeckPickerDialogData | null = inject(MAT_DIALOG_DATA, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly context = computed<DeckPickerContext>(() => this.data?.context ?? 'create');
  readonly title = TITLES[this.data?.context ?? 'create'];
  readonly subtitle = SUBTITLES[this.data?.context ?? 'create'];
  readonly confirmLabel = CONFIRM_LABELS[this.data?.context ?? 'create'];
  // Stable id for the title element so MatDialog's aria-labelledby can point
  // at it — Material normally injects this via `mat-dialog-title`, but we
  // dropped that directive to keep title/subtitle alignment under our own
  // control (Material's default title padding doesn't apply to the sibling
  // subtitle, so the two text blocks would drift apart).
  readonly titleElementId = DECK_PICKER_TITLE_ID;

  readonly decks = signal<ShortDeck[]>([]);
  readonly loading = signal(true);
  readonly fetchError = signal(false);
  readonly selectedId = signal<number | null>(null);
  readonly selectedId2 = signal<number | null>(null);
  readonly activeSlot = signal<'p1' | 'p2'>('p1');
  readonly firstPlayer = signal<'p1' | 'p2'>('p1');
  readonly randomHand = signal(false);
  readonly turnTimeSecs = signal(DEFAULT_TURN_TIME_SECS[this.data?.context ?? 'create'] ?? TURN_TIME_MAX_SECS);
  readonly searchQuery = signal('');

  // Sandbox-only: P2 starts in "mirror" mode (uses P1's deck). The mirror
  // card collapses when the user explicitly opts into customizing P2, or
  // implicitly when a P2 deck is selected.
  readonly p2Customizing = signal(false);

  readonly isQuickDuel = computed(() => this.context() === 'quickDuel');
  readonly showDuelOptions = computed(() => DEFAULT_TURN_TIME_SECS[this.context()] !== null);
  readonly titleIcon = computed(() => TITLE_ICONS[this.context()]);

  readonly showP2Mirror = computed(() =>
    this.isQuickDuel()
      && this.activeSlot() === 'p2'
      && !this.p2Customizing()
      && this.selectedId2() === null,
  );

  // The deck grid is hidden while the sandbox is showing the mirror card
  // (P2 + no deck chosen yet) — clicking "Customise" reveals it.
  readonly showDeckGrid = computed(() => !this.showP2Mirror());

  // Search bar is always visible (cohérence cross-context, plan Phase 1.4).
  readonly showSearch = computed(() => this.showDeckGrid());

  readonly activeSelectedId = computed(() =>
    this.activeSlot() === 'p1' ? this.selectedId() : this.selectedId2(),
  );

  readonly filteredDecks = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    if (!query) return this.decks();
    return this.decks().filter(d => d.name.toLowerCase().includes(query));
  });

  // P1 deck is mandatory in every context. The confirm-btn is disabled until
  // one is selected — no other validation runs here (count + validity move
  // in Phase 1.9 when the back exposes mainDeckCount + isValid).
  readonly canConfirm = computed(() => this.selectedId() !== null);

  private fetchErrorTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.clearFetchErrorTimeout());
  }

  ngOnInit(): void {
    // Cache-first subscription — BehaviorSubject emits the current value
    // synchronously, then any subsequent refresh.
    this.deckBuildService.decks$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(decks => {
        this.decks.set(decks);
        if (decks.length > 0) {
          this.loading.set(false);
          this.fetchError.set(false);
          this.clearFetchErrorTimeout();
        }
      });

    this.loadDecks();
  }

  loadDecks(): void {
    this.fetchError.set(false);
    this.loading.set(this.decks().length === 0);
    this.deckBuildService.fetchDecks(true);

    this.clearFetchErrorTimeout();
    if (this.decks().length === 0) {
      this.fetchErrorTimeout = setTimeout(() => {
        if (this.decks().length === 0) {
          this.loading.set(false);
          this.fetchError.set(true);
        }
      }, DECK_FETCH_ERROR_TIMEOUT_MS);
    }
  }

  onSlotChange(slot: 'p1' | 'p2'): void {
    this.activeSlot.set(slot);
  }

  /** A deck is duel-ready only when count-valid AND ban-list legal. */
  isDeckPlayable(deck: ShortDeck): boolean {
    return deck.valid && deck.banlistLegal;
  }

  selectDeck(id: number): void {
    // Defense-in-depth: the button is `[disabled]` for non-playable decks so
    // click shouldn't fire, but if a caller bypasses the disabled state
    // (e.g. assistive tech, keyboard `Enter` on a focused-but-disabled
    // button in some browsers) we drop the selection.
    const deck = this.decks().find(d => d.id === id);
    if (!deck || !this.isDeckPlayable(deck)) return;

    if (this.activeSlot() === 'p1') {
      this.selectedId.set(id);
    } else {
      this.selectedId2.set(id);
      this.p2Customizing.set(true);
    }
  }

  // Human-readable reason a deck can't be picked, used as the click-blocked
  // tooltip in the picker grid. Count rules are inferred from mainDeckCount
  // (the back flags valid:boolean without a reason string); a count-valid
  // deck that is still non-playable failed the ban-list. Count problems are
  // reported first — they're the more fundamental blocker.
  invalidReason(deck: ShortDeck): string {
    if (deck.mainDeckCount < MAIN_DECK_MIN_SIZE) {
      return this.translate.instant('deckPicker.invalidReason.mainTooSmall', {
        count: deck.mainDeckCount,
        min: MAIN_DECK_MIN_SIZE,
      });
    }
    if (deck.mainDeckCount > MAIN_DECK_MAX_SIZE) {
      return this.translate.instant('deckPicker.invalidReason.mainTooLarge', {
        count: deck.mainDeckCount,
        max: MAIN_DECK_MAX_SIZE,
      });
    }
    if (!deck.valid) {
      return this.translate.instant('deckPicker.invalidReason.generic');
    }
    if (!deck.banlistLegal) {
      return this.translate.instant('deckPicker.invalidReason.banlist');
    }
    return this.translate.instant('deckPicker.invalidReason.generic');
  }

  customizeP2(): void {
    this.p2Customizing.set(true);
  }

  onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchQuery.set(value);
  }

  clearSearch(): void {
    this.searchQuery.set('');
  }

  onThumbError(event: Event): void {
    (event.target as HTMLImageElement).src = CARD_BACK_FALLBACK;
  }

  confirm(): void {
    const id = this.selectedId();
    if (id === null) return;

    if (this.isQuickDuel()) {
      const turnTime = clampTurnTime(this.turnTimeSecs());
      this.dialogRef.close({
        decklistId1: id,
        decklistId2: this.selectedId2() ?? id,
        firstPlayer: this.firstPlayer() === 'p1' ? 1 : 2,
        skipShuffle: !this.randomHand(),
        turnTimeSecs: turnTime,
      });
      return;
    }

    const name = this.decks().find(d => d.id === id)?.name ?? '';
    if (this.showDuelOptions()) {
      this.dialogRef.close({ id, name, turnTimeSecs: clampTurnTime(this.turnTimeSecs()) });
      return;
    }
    this.dialogRef.close({ id, name });
  }

  private clearFetchErrorTimeout(): void {
    if (this.fetchErrorTimeout !== null) {
      clearTimeout(this.fetchErrorTimeout);
      this.fetchErrorTimeout = null;
    }
  }
}
