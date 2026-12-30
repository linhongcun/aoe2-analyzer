/** 竞技场圣物统一出发时间线、回本求逆优先级、分趟与采样单测（issue 2681）。 */
import { describe, expect, it } from 'vitest';
import {
  batchAccumulatedResource,
  buildRelicCarrierTrips,
  buildRelicPaybackResult,
  buildRelicTimelinePoints,
  exactRelicPaybackSeconds,
  formatRelicDurationMmSs,
} from '../../src/domain/strategyArenaRelicsTimeline';

describe('strategyArenaRelicsTimeline (issue 2681)', () => {
  it('formats mm:ss.t rounding tenths before carry-over', () => {
    expect(formatRelicDurationMmSs(129.4545)).toBe('2:09.5');
    expect(formatRelicDurationMmSs(94.1818)).toBe('1:34.2');
    expect(formatRelicDurationMmSs(59.96)).toBe('1:00.0');
    expect(formatRelicDurationMmSs(0)).toBe('0:00.0');
    expect(formatRelicDurationMmSs(-1)).toBe('—');
  });

  it('prioritizes no-relics over zero-gold-cost and no-distance', () => {
    const nr0 = buildRelicPaybackResult({
      obsSec: 1800, wallRelics: 0, giftRelics: 0, carriers: 1, roundTripSec: 30, perRelicGoldPerMin: 30, investGold: 0,
    });
    expect(nr0.status).toBe('no-relics');
    expect(nr0.paybackSec).toBeNull();
    expect(nr0.netGoldAtObs).toBeCloseTo(0, 6);

    const nrPaid = buildRelicPaybackResult({
      obsSec: 1800, wallRelics: 0, giftRelics: 0, carriers: 1, roundTripSec: null, perRelicGoldPerMin: 30, investGold: 100,
    });
    expect(nrPaid.status).toBe('no-relics');
    expect(nrPaid.netGoldAtObs).toBe(-100);

    const nd = buildRelicPaybackResult({
      obsSec: 1800, wallRelics: 3, giftRelics: 0, carriers: 1, roundTripSec: null, perRelicGoldPerMin: 30, investGold: 0,
    });
    expect(nd.status).toBe('no-distance');
    expect(nd.paybackSec).toBeNull();

    const zg = buildRelicPaybackResult({
      obsSec: 1800, wallRelics: 0, giftRelics: 1, carriers: 1, roundTripSec: null, perRelicGoldPerMin: 30, investGold: 0,
    });
    expect(zg.status).toBe('zero-gold-cost');
    expect(zg.paybackSec).toBeNull();
    expect(zg.netGoldAtObs).toBeCloseTo(900, 6);

    // Pending at 1 min vs reached at 30 min (Spanish default RT 31.39394s)
    const rt = 15.54 / 1.1 + 15.54 / 0.9;
    const pb1 = buildRelicPaybackResult({
      obsSec: 60, wallRelics: 3, giftRelics: 0, carriers: 1, roundTripSec: rt, perRelicGoldPerMin: 30, investGold: 100,
    });
    expect(pb1.status).toBe('pending');
    expect(pb1.paybackSec!).toBeCloseTo(129.45, 1);
    expect(pb1.recoveredAtObs!).toBeCloseTo(14.3, 1);
    expect(pb1.gapGold!).toBeCloseTo(85.7, 1);
    expect(exactRelicPaybackSeconds(50, 0, 1, 1, null, 30)).toBeCloseTo(100, 5);
  });

  it('builds carrier trips without ghost slot on odd wall relics and supports zero-relic dur=25/60 curves', () => {
    const trips = buildRelicCarrierTrips(3, 0, 2, 14, 17);
    expect(trips).toHaveLength(3);
    expect(trips.map((t) => [t.carrierIndex, t.tripIndex, t.depositSec])).toEqual([
      [1, 1, 31],
      [2, 1, 31],
      [1, 2, 62],
    ]);

    const giftTrips = buildRelicCarrierTrips(0, 1, 1, null, null);
    expect(giftTrips).toHaveLength(1);
    expect(giftTrips[0]!.isGift).toBe(true);
    expect(giftTrips[0]!.depositSec).toBe(0);

    // own=0 & dur=25 inserts 1500s on true zero flat line
    const pb0 = buildRelicPaybackResult({ obsSec: 1500, wallRelics: 0, giftRelics: 0, carriers: 1, roundTripSec: 30, perRelicGoldPerMin: 30, investGold: 100 });
    const pts25 = buildRelicTimelinePoints({ obsMin: 25, durationText: '25', wallRelics: 0, giftRelics: 0, carriers: 1, roundTripSec: 30, perRelicGoldPerMin: 30, payback: pb0, trips: [] });
    expect(pts25.some((p) => p.x === 1500 && p.id === 'selected' && p.commitText === '25' && p.selectable)).toBe(true);
    expect(pts25.every((p) => p.y === 0)).toBe(true);

    // own=0 & dur=60 extends domain to 3600s
    const pts60 = buildRelicTimelinePoints({ obsMin: 60, durationText: '60', wallRelics: 0, giftRelics: 0, carriers: 1, roundTripSec: 30, perRelicGoldPerMin: 30, payback: pb0, trips: [] });
    expect(pts60[pts60.length - 1]!.x).toBe(3600);
    expect(pts60.every((p) => p.y === 0)).toBe(true);

    // Deposit and payback points must have selectable: false; selected point carries lossless durationText
    const rt = 31.39393939;
    const tr3 = buildRelicCarrierTrips(3, 0, 1, 14.127, 17.267);
    const pb = buildRelicPaybackResult({ obsSec: 1800, wallRelics: 3, giftRelics: 0, carriers: 1, roundTripSec: rt, perRelicGoldPerMin: 30, investGold: 100 });
    const pts = buildRelicTimelinePoints({ obsMin: 30, durationText: '30', wallRelics: 3, giftRelics: 0, carriers: 1, roundTripSec: rt, perRelicGoldPerMin: 30, payback: pb, trips: tr3 });
    expect(pts.filter((p) => p.kind === 'event' || p.kind === 'payback').every((p) => p.selectable === false)).toBe(true);
    expect(pts.find((p) => p.id === 'selected')?.commitText).toBe('30');
    expect(batchAccumulatedResource(1800, 3, 0, 1, rt, 30)).toBeCloseTo(2605.82, 1);
  });
});
