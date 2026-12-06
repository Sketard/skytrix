import {
  ZONE_BROWSER_TRIGGER_ATTR,
  isZoneBrowserTrigger,
  zoneBrowserRequestOutcome,
  zoneBrowserSourceKey,
} from './zone-browser-source';

describe('zone-browser-source', () => {
  describe('zoneBrowserRequestOutcome', () => {
    it('opens when no browser is open', () => {
      expect(zoneBrowserRequestOutcome(null, zoneBrowserSourceKey('BANISHED', 0))).toBe('open');
    });

    it('closes when the same pile is clicked again', () => {
      const open = { sourceKey: zoneBrowserSourceKey('BANISHED', 0) };
      expect(zoneBrowserRequestOutcome(open, zoneBrowserSourceKey('BANISHED', 0))).toBe('close');
    });

    it('switches when another pile is clicked', () => {
      const open = { sourceKey: zoneBrowserSourceKey('BANISHED', 0) };
      expect(zoneBrowserRequestOutcome(open, zoneBrowserSourceKey('GY', 0))).toBe('open');
    });

    it("treats the opponent's pile as another source", () => {
      const open = { sourceKey: zoneBrowserSourceKey('GY', 0) };
      expect(zoneBrowserRequestOutcome(open, zoneBrowserSourceKey('GY', 1))).toBe('open');
    });

    it('distinguishes the XYZ materials of two monsters', () => {
      const open = { sourceKey: zoneBrowserSourceKey('XYZ', 0, 'M1') };
      expect(zoneBrowserRequestOutcome(open, zoneBrowserSourceKey('XYZ', 0, 'M1'))).toBe('close');
      expect(zoneBrowserRequestOutcome(open, zoneBrowserSourceKey('XYZ', 0, 'M2'))).toBe('open');
    });
  });

  describe('isZoneBrowserTrigger', () => {
    it('matches a trigger and its descendants only', () => {
      const trigger = document.createElement('div');
      trigger.setAttribute(ZONE_BROWSER_TRIGGER_ATTR, '');
      const child = document.createElement('img');
      trigger.appendChild(child);
      expect(isZoneBrowserTrigger(trigger)).toBeTrue();
      expect(isZoneBrowserTrigger(child)).toBeTrue();
      expect(isZoneBrowserTrigger(document.createElement('div'))).toBeFalse();
      expect(isZoneBrowserTrigger(null)).toBeFalse();
    });
  });
});
