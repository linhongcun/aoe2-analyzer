import { describe, expect, it } from 'vitest';
import {
  civCatalogRevealDelta,
  civCatalogVisibilityState,
  classifyCivCatalogScroll,
} from '../../src/features/civs/components/useCivCatalogReturn';

describe('Civ catalog return resize geometry and scroll classification', () => {
  it('computes only the outward minimum reveal delta and fit limits', () => {
    expect(civCatalogRevealDelta({ top: 120, bottom: 164 }, 100, 800, 4)).toBe(0);
    expect(civCatalogRevealDelta({ top: 96.2, bottom: 140 }, 100, 800, 4)).toBe(-8);
    expect(civCatalogRevealDelta({ top: 700, bottom: 796.2 }, 100, 800, 4)).toBe(1);
    expect(civCatalogRevealDelta({ top: 96, bottom: 140 }, 100, 90, 4)).toBe(0);

    const visible = civCatalogVisibilityState({ left: 702, top: 113.234375, right: 839, bottom: 157.234375 }, 109, 1280, 900, 4);
    expect([visible.delta, visible.geometricallyExposed, visible.horizontalAreaCanFit, visible.verticalAreaCanFit]).toEqual([0, true, true, true]);
    expect(civCatalogVisibilityState({ left: 702, top: 83.234375, right: 839, bottom: 127.234375 }, 109, 1280, 900, 4).delta).toBe(-30);
    expect(civCatalogVisibilityState({ left: -2, top: 130, right: 135, bottom: 174 }, 109, 390, 844, 4).horizontallyExposed).toBe(false);
    expect(civCatalogVisibilityState({ left: 2, top: 130, right: 388, bottom: 174 }, 109, 390, 844, 4).horizontalAreaCanFit).toBe(false);
  });

  it('distinguishes own, history, anchored and independent scrolls without a size threshold', () => {
    const base = {
      own: false,
      historyPending: false,
      sourceY: 347,
      previousY: 347,
      currentY: 351,
      targetTopBefore: 133.828125,
      targetTopAfter: 133.828125,
      viewportChanged: false,
      layoutSyncPending: false,
    };
    expect(classifyCivCatalogScroll({ ...base, own: true })).toBe('own');
    expect(classifyCivCatalogScroll({ ...base, historyPending: true, currentY: 347 })).toBe('history');
    expect(classifyCivCatalogScroll(base)).toBe('layout');
    expect(classifyCivCatalogScroll({ ...base, targetTopAfter: 129.828125, viewportChanged: true, layoutSyncPending: true })).toBe('independent');
    expect(classifyCivCatalogScroll({ ...base, targetTopAfter: 131.828125, viewportChanged: true, layoutSyncPending: true })).toBe('layout');
    expect(classifyCivCatalogScroll({ ...base, targetTopAfter: 131.828125, viewportChanged: true, layoutSyncPending: false })).toBe('independent');
    expect(classifyCivCatalogScroll({ ...base, targetTopBefore: null, targetTopAfter: null })).toBe('independent');
    expect(classifyCivCatalogScroll({ ...base, targetTopBefore: null, targetTopAfter: null, viewportChanged: true, layoutSyncPending: true })).toBe('layout');
  });

  it('keeps paired scrollY and targetTop snapshots so same-frame +4px scrolls stay independent', () => {
    const wideFocused = {
      own: false,
      historyPending: false,
      sourceY: 347,
      previousY: 347,
      currentY: 351,
      targetTopBefore: 83.234375,
      targetTopAfter: 79.234375,
      viewportChanged: true,
      layoutSyncPending: true,
    };
    const narrowPending = {
      ...wideFocused,
      targetTopBefore: 137.828125,
      targetTopAfter: 133.828125,
      viewportChanged: false,
    };
    expect(classifyCivCatalogScroll(wideFocused)).toBe('independent');
    expect(classifyCivCatalogScroll(narrowPending)).toBe('independent');
    expect(classifyCivCatalogScroll({ ...wideFocused, targetTopAfter: 83.234375 })).toBe('layout');
    expect(classifyCivCatalogScroll({ ...narrowPending, targetTopAfter: 137.828125 })).toBe('layout');
  });
});
