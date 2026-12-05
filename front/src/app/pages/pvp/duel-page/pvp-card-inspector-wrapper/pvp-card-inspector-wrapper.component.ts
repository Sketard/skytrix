import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { SharedCardInspectorData } from '../../../../core/model/shared-card-data';
import { CardInspectorComponent } from '../../../../components/card-inspector/card-inspector.component';

@Component({
  selector: 'app-pvp-card-inspector-wrapper',
  templateUrl: './pvp-card-inspector-wrapper.component.html',
  styleUrl: './pvp-card-inspector-wrapper.component.scss',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CardInspectorComponent],
  host: {
    // Left click now inspects cards picked inside a prompt — the inspector
    // must sit above the prompt dialog while one is open.
    '[class.above-prompt]': 'promptActive()',
  },
})
export class PvpCardInspectorWrapperComponent {
  private readonly destroyRef = inject(DestroyRef);

  readonly card = input<SharedCardInspectorData | null>(null);
  readonly promptActive = input(false);
  readonly initialForceExpanded = input(false);

  readonly dismissed = output<void>();

  readonly isCompact = signal(false);
  // Separate signal for user-initiated re-expand while prompt is active.
  readonly forceExpanded = signal(false);
  private mql: MediaQueryList | null = null;

  constructor() {
    this.mql = window.matchMedia('(min-width: 768px)');
    this.isCompact.set(!this.mql.matches);

    const handler = (e: MediaQueryListEvent) => this.isCompact.set(!e.matches);
    this.mql.addEventListener('change', handler);
    this.destroyRef.onDestroy(() => this.mql?.removeEventListener('change', handler));

    // Reset forceExpanded when a new prompt arrives → back to compact
    effect(() => {
      this.promptActive();
      untracked(() => this.forceExpanded.set(false));
    });

    // H3 fix: Propagate initialForceExpanded from parent (long-press inspect opens full)
    effect(() => {
      const force = this.initialForceExpanded();
      if (force) {
        untracked(() => this.forceExpanded.set(true));
      }
    });
  }

  // Direction B (Master Duel-style, 2026-06-05) — the inspector now only
  // opens via explicit gestures (right-click / long-press / SELECT_CHAIN
  // double-tap), always full-screen. Compact mode kept in the template
  // and the supporting signals (isCompact, forceExpanded, mql listener)
  // are retained for a potential future "persistent inspector pane"
  // (Direction A) — cheap to keep, no runtime cost while this computed
  // is locked to false.
  readonly shouldShowCompact = computed(() => false);

  onCompactTap(): void {
    if (this.shouldShowCompact()) {
      this.forceExpanded.set(true);
    }
  }

  onDismissed(): void {
    this.dismissed.emit();
  }
}
