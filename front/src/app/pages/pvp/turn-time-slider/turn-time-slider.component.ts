import { ChangeDetectionStrategy, Component, computed, model } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
  TURN_TIME_DEFAULT_SECS, TURN_TIME_MAX_SECS, TURN_TIME_MIN_SECS, TURN_TIME_PRESETS, TURN_TIME_STEP_SECS,
  TurnTimeLabel, formatTurnTime,
} from './turn-time.utils';

/**
 * Turn-time picker (30 s – 1 h): range slider with the current value and
 * preset ticks. Used by the quick duel (deck picker) and the booster room
 * dialog. `value` is two-way bound, in seconds.
 */
@Component({
  selector: 'app-turn-time-slider',
  templateUrl: './turn-time-slider.component.html',
  styleUrl: './turn-time-slider.component.scss',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
})
export class TurnTimeSliderComponent {
  readonly value = model(TURN_TIME_DEFAULT_SECS);

  readonly min = TURN_TIME_MIN_SECS;
  readonly max = TURN_TIME_MAX_SECS;
  readonly step = TURN_TIME_STEP_SECS;
  readonly presets = TURN_TIME_PRESETS;

  // `--slider-percent` drives the CSS gradient fill; the label is split
  // num/unit so the unit pill can style them independently.
  readonly percent = computed(() => ((this.value() - this.min) / (this.max - this.min)) * 100);
  readonly label = computed<TurnTimeLabel>(() => formatTurnTime(this.value()));

  onInput(event: Event): void {
    this.value.set(+(event.target as HTMLInputElement).value);
  }

  setPreset(secs: number): void {
    this.value.set(secs);
  }
}
