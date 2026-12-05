import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, HostListener, inject, input, output, signal } from '@angular/core';
import { CardOnField } from '../../duel-ws.types';
import { DuelCardArtService } from '../duel-card-art.service';
import { LongPressDirective } from '../long-press.directive';

@Component({
  selector: 'app-pvp-hand-row',
  templateUrl: './pvp-hand-row.component.html',
  styleUrl: './pvp-hand-row.component.scss',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LongPressDirective],
})
export class PvpHandRowComponent {
  /**
   * Sentinel object identifying invisible expansion slots (draw-animation
   * landing targets). Compared by reference in {@link isExpansionMarker} —
   * works because the marker is only ever pushed into `allItems` via
   * `Array.from(...)` which preserves the reference. Audit L17: if a future
   * change ever clones this list (e.g. via `structuredClone` or a deep-copy
   * input pipeline), the identity check breaks silently. The cards array
   * arrives as an Angular input and is not mutated locally, so the risk is
   * latent rather than active.
   */
  private static readonly EXPANSION_MARKER = {} as CardOnField;
  private readonly el = inject(ElementRef<HTMLElement>);
  private readonly destroyRef = inject(DestroyRef);
  private readonly artService = inject(DuelCardArtService);
  readonly hoveredIndex = signal<number | null>(null);
  readonly selectedIndex = signal<number | null>(null);
  private readonly isSmallViewport = signal(false);

  readonly side = input.required<'player' | 'opponent'>();
  readonly cards = input<CardOnField[]>([]);
  readonly actionableCardIndices = input<Set<number>>(new Set());
  readonly activateCardIndices = input<Set<number>>(new Set());
  /** Chain link badges: hand card index → chain link number. */
  readonly chainBadges = input<Map<number, number>>(new Map());
  /** Revealed card codes for opponent hand cards activated in chain: sequence → cardCode. */
  readonly revealedCardCodes = input<Map<number, number>>(new Map());
  /** Whether this hand is in replay mode (shows full card art for opponent hand cards). */
  readonly replayMode = input(false);
  /** Number of invisible expansion slot placeholders for draw animation targets. */
  readonly expansionSlots = input(0);

  readonly handCardAction = output<{ index: number; element: HTMLElement }>();
  readonly cardInspectRequest = output<{ cardCode: number; forceExpanded?: boolean; companion?: boolean }>();

  constructor() {
    const mql = window.matchMedia('(max-height: 500px)');
    this.isSmallViewport.set(mql.matches);
    const handler = (e: MediaQueryListEvent) => this.isSmallViewport.set(e.matches);
    mql.addEventListener('change', handler);
    this.destroyRef.onDestroy(() => mql.removeEventListener('change', handler));

    effect(() => {
      if (this.actionableCardIndices().size === 0) this.selectedIndex.set(null);
    });
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.selectedIndex() === null && this.hoveredIndex() === null) return;
    if (!this.el.nativeElement.contains(event.target as Node)) {
      this.selectedIndex.set(null);
      this.hoveredIndex.set(null);
    }
  }

  readonly allItems = computed(() => {
    const real = this.cards();
    const slots = this.expansionSlots();
    if (slots <= 0) return real;
    return [...real, ...Array.from({ length: slots }, () => PvpHandRowComponent.EXPANSION_MARKER)];
  });

  isExpansionMarker(item: CardOnField): boolean {
    return item === PvpHandRowComponent.EXPANSION_MARKER;
  }

  readonly needsOverlap = computed(() => this.allItems().length >= 2);

  readonly overlapMargin = computed(() => {
    const count = this.allItems().length;
    if (count < 2) return null;
    let ratio: number;
    if (this.isSmallViewport()) {
      // Mobile: minimal overlap for easy tap targets
      if (count <= 6) ratio = -0.05;
      else ratio = -0.05 - (count - 6) * 0.02;
    } else {
      // Desktop: tighter overlap
      if (count <= 4) ratio = -0.33;
      else if (count <= 7) ratio = -0.41;
      else ratio = -0.41 - (count - 7) * 0.04;
    }
    return `calc(var(--pvp-hand-card-height) * ${ratio})`;
  });

  private readonly FAN_MAX_ANGLE = 4;
  private readonly FAN_MAX_Y = 8;

  fanTransform(index: number): string {
    const count = this.allItems().length;
    if (count <= 1) return '';
    const t = (index - (count - 1) / 2) / ((count - 1) / 2);
    const angle = t * this.FAN_MAX_ANGLE;
    const yOffset = Math.abs(t) * this.FAN_MAX_Y;
    const isPlayer = this.side() === 'player';
    const y = isPlayer ? yOffset : -yOffset;
    return `rotate(${angle}deg) translateY(${y}px)`;
  }

  readonly getCardImageUrlByCode = (code: number | null) => this.artService.resolveUrl(code);

  isPlayerSide(): boolean {
    return this.side() === 'player';
  }

  onContainerMouseMove(event: MouseEvent): void {
    if (this.side() !== 'player') return;
    const cardEls = (this.el.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.hand-card:not(.hand-card--expansion)');
    let best = -1, minDist = Infinity, cardWidth = 0;
    cardEls.forEach((el, i) => {
      const { left, width } = el.getBoundingClientRect();
      const dist = Math.abs(event.clientX - (left + width / 2));
      if (dist < minDist) { minDist = dist; best = i; cardWidth = width; }
    });
    this.hoveredIndex.set(best !== -1 && minDist <= cardWidth / 2 ? best : null);
  }

  onContainerMouseLeave(): void {
    this.hoveredIndex.set(null);
  }

  /** Code the viewer may inspect: own hand / replay → real code ; opponent → only when revealed. */
  private visibleCode(index: number): number {
    if (this.isPlayerSide() || this.replayMode()) return this.cards()[index]?.cardCode ?? 0;
    return this.revealedCardCodes().get(index) ?? 0;
  }

  onCardTap(index: number, event: MouseEvent): void {
    this.selectedIndex.set(index);
    const cardCode = this.visibleCode(index);
    const isActionable = this.side() === 'player' && this.actionableCardIndices().has(index);
    if (isActionable) {
      this.handCardAction.emit({ index, element: event.currentTarget as HTMLElement });
    }
    // Left click always shows the card detail ; when the card is actionable
    // it opens alongside the action menu (`companion`). The opponent side
    // emits 0 for an unrevealed card → the parent shows the "unknown" back.
    if (cardCode || this.side() === 'opponent') {
      this.cardInspectRequest.emit({ cardCode, companion: isActionable });
    }
  }

  // Right-click no longer inspects (moved to left click) — it only suppresses
  // the browser menu and keeps bubbling to the cancel / pass handlers.
  onCardContextMenu(event: MouseEvent): void {
    event.preventDefault();
  }

  onCardLongPress(index: number): void {
    const cardCode = this.visibleCode(index);
    if (cardCode || this.side() === 'opponent') this.cardInspectRequest.emit({ cardCode, forceExpanded: true });
  }
}
