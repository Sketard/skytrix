import { ZoneId } from '../duel-ws.types';

/**
 * Marks a board element that opens the zone browser (GY / Banished / Extra
 * Deck piles, XYZ material badge). Clicks on a trigger belong to the page's
 * open / switch / toggle logic, never to the browser's click-outside close.
 */
export const ZONE_BROWSER_TRIGGER_ATTR = 'data-zone-browser-trigger';

export function isZoneBrowserTrigger(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${ZONE_BROWSER_TRIGGER_ATTR}]`) !== null;
}

/**
 * Identity of what a zone browser shows: a pile (`GY-1`) or, for XYZ
 * materials, the monster zone holding them (`XYZ-0-M3`).
 */
export function zoneBrowserSourceKey(zoneId: ZoneId, playerIndex: number, anchorZoneId?: ZoneId): string {
  return anchorZoneId ? `${zoneId}-${playerIndex}-${anchorZoneId}` : `${zoneId}-${playerIndex}`;
}

/** Clicking the source already shown closes the browser; any other source opens (or switches to) it. */
export function zoneBrowserRequestOutcome(
  open: { sourceKey: string } | null,
  requestedSourceKey: string,
): 'open' | 'close' {
  return open?.sourceKey === requestedSourceKey ? 'close' : 'open';
}
