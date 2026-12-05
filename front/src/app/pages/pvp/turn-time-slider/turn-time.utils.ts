/** Mirror of the duel-server clamp on `turnTimeSecs` (server.ts) and of the
 *  back DTO bounds (`@Min(30) @Max(3600)`). */
export const TURN_TIME_MIN_SECS = 30;
export const TURN_TIME_MAX_SECS = 3600;
export const TURN_TIME_STEP_SECS = 30;
/** Duel-server default when a duel is created without a turn time. */
export const TURN_TIME_DEFAULT_SECS = 300;
/** Preset shortcuts (in seconds). Order matches the visual ticks under the slider. */
export const TURN_TIME_PRESETS_SECS: readonly number[] = [60, 180, 300, 600, 1200, 1800, 3600];

export interface TurnTimeLabel {
  readonly num: string;
  readonly unit: 'sec' | 'min' | 'h';
}

export interface TurnTimePreset {
  readonly secs: number;
  readonly label: string;
}

// Mirror of mockup formatTurnTime — keep snapshot-stable across both sides.
export function formatTurnTime(seconds: number): TurnTimeLabel {
  if (seconds < 60) return { num: String(seconds), unit: 'sec' };
  if (seconds < 3600) {
    const m = seconds / 60;
    return { num: Number.isInteger(m) ? String(m) : m.toFixed(1), unit: 'min' };
  }
  if (seconds === 3600) return { num: '1', unit: 'h' };
  return { num: (seconds / 3600).toFixed(1), unit: 'h' };
}

export const TURN_TIME_PRESETS: readonly TurnTimePreset[] = TURN_TIME_PRESETS_SECS.map(secs => {
  const fmt = formatTurnTime(secs);
  // Compact tick label: "1m", "1h" (no space, lowercase unit initial).
  const unitChar = fmt.unit === 'sec' ? 's' : fmt.unit[0];
  return { secs, label: `${fmt.num}${unitChar}` };
});

export function clampTurnTime(seconds: number): number {
  return Math.min(TURN_TIME_MAX_SECS, Math.max(TURN_TIME_MIN_SECS, seconds));
}
