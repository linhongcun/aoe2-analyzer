/** 竞技场圣物专题统一出发时间线、分批累计、回本求逆与图表采样纯函数（issue 2681）。 */
import type { StrategyTimelinePoint } from './strategyComparisonTypes';

export type RelicPaybackStatus = 'no-relics' | 'no-distance' | 'zero-gold-cost' | 'reached' | 'pending';

export interface RelicPaybackResult {
  readonly status: RelicPaybackStatus;
  readonly paybackSec: number | null;
  readonly paybackMin: number | null;
  readonly recoveredAtObs: number | null;
  readonly investGold: number;
  readonly gapGold: number | null;
  readonly netGoldAtObs: number | null;
}

export interface RelicCarrierTripRow {
  readonly id: string;
  readonly carrierIndex: 1 | 2 | 0;
  readonly tripIndex: number;
  readonly relicOrder: number;
  readonly departSec: number;
  readonly pickupSec: number;
  readonly depositSec: number;
  readonly isGift: boolean;
}

/** 先按总秒四舍五入十分秒再进位分秒（例：129.4545 -> 2:09.5，94.1818 -> 1:34.2）。 */
export function formatRelicDurationMmSs(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  const tenthsTotal = Math.round(sec * 10);
  const mins = Math.floor(tenthsTotal / 600);
  const remTenths = tenthsTotal % 600;
  const wholeSec = Math.floor(remTenths / 10);
  const frac = remTenths % 10;
  return `${mins}:${String(wholeSec).padStart(2, '0')}.${frac}`;
}

/** 分批交存通用资源精确分段累计 A(t; r)（黄金与勃艮第食物共用同一出发轴）。 */
export function batchAccumulatedResource(
  obsSeconds: number,
  wallRelics: number,
  giftRelics: number,
  carriers: 1 | 2,
  roundTripSec: number,
  perRelicRatePerMin: number,
): number {
  const ratePerSec = perRelicRatePerMin / 60;
  let total = giftRelics * Math.max(0, obsSeconds) * ratePerSec;
  if (wallRelics > 0 && Number.isFinite(roundTripSec) && roundTripSec > 0) {
    for (let j = 1; j <= wallRelics; j += 1) {
      const depositSec = Math.ceil(j / carriers) * roundTripSec;
      if (obsSeconds > depositSec) {
        total += (obsSeconds - depositSec) * ratePerSec;
      }
    }
  }
  return total;
}

/** 精确分段求逆：返回累计资源达到 targetGold 的首次秒数。 */
export function exactRelicPaybackSeconds(
  targetGold: number,
  wallRelics: number,
  giftRelics: number,
  carriers: 1 | 2,
  roundTripSec: number | null,
  perRelicGoldPerMin: number,
): number | null {
  if (wallRelics + giftRelics <= 0) return null;
  if (targetGold <= 0) return 0;
  if (perRelicGoldPerMin <= 0) return null;
  if (wallRelics === 0 && giftRelics > 0) {
    return (targetGold / (giftRelics * perRelicGoldPerMin)) * 60;
  }
  if (roundTripSec === null || !Number.isFinite(roundTripSec) || roundTripSec <= 0) return null;
  const ratePerSec = perRelicGoldPerMin / 60;
  const maxBatch = Math.ceil(wallRelics / carriers);
  let active = giftRelics;
  let prevTime = 0;
  let accum = 0;
  for (let b = 1; b <= maxBatch; b += 1) {
    const nextTime = b * roundTripSec;
    const gain = active * ratePerSec * (nextTime - prevTime);
    if (active > 0 && accum + gain >= targetGold) {
      return prevTime + (targetGold - accum) / (active * ratePerSec);
    }
    accum += gain;
    prevTime = nextTime;
    active += Math.min(carriers, wallRelics - (b - 1) * carriers);
  }
  return prevTime + (targetGold - accum) / (active * ratePerSec);
}

/** 严格按序判定回本状态：先判 no-relics，再判 no-distance，再判 zero-gold-cost，最后求逆。 */
export function buildRelicPaybackResult(opts: {
  readonly obsSec: number;
  readonly wallRelics: number;
  readonly giftRelics: number;
  readonly carriers: 1 | 2;
  readonly roundTripSec: number | null;
  readonly perRelicGoldPerMin: number | null;
  readonly investGold: number;
}): RelicPaybackResult {
  const { obsSec, wallRelics, giftRelics, carriers, roundTripSec, perRelicGoldPerMin, investGold } = opts;
  const totalRelics = wallRelics + giftRelics;
  if (totalRelics <= 0) {
    return {
      status: 'no-relics',
      paybackSec: null,
      paybackMin: null,
      recoveredAtObs: 0,
      investGold,
      gapGold: investGold > 0 ? investGold : null,
      netGoldAtObs: -investGold,
    };
  }
  if (wallRelics > 0 && (roundTripSec === null || !Number.isFinite(roundTripSec) || roundTripSec <= 0)) {
    return {
      status: 'no-distance',
      paybackSec: null,
      paybackMin: null,
      recoveredAtObs: null,
      investGold,
      gapGold: null,
      netGoldAtObs: null,
    };
  }
  if (perRelicGoldPerMin === null || perRelicGoldPerMin <= 0) {
    return {
      status: 'no-relics',
      paybackSec: null,
      paybackMin: null,
      recoveredAtObs: null,
      investGold,
      gapGold: null,
      netGoldAtObs: null,
    };
  }
  const recoveredAtObs = batchAccumulatedResource(obsSec, wallRelics, giftRelics, carriers, roundTripSec ?? 0, perRelicGoldPerMin);
  const netGoldAtObs = recoveredAtObs - investGold;
  if (investGold <= 0) {
    return {
      status: 'zero-gold-cost',
      paybackSec: null,
      paybackMin: null,
      recoveredAtObs,
      investGold: 0,
      gapGold: 0,
      netGoldAtObs: recoveredAtObs,
    };
  }
  const paybackSec = exactRelicPaybackSeconds(investGold, wallRelics, giftRelics, carriers, roundTripSec, perRelicGoldPerMin);
  if (paybackSec === null) {
    return {
      status: 'no-distance',
      paybackSec: null,
      paybackMin: null,
      recoveredAtObs,
      investGold,
      gapGold: Math.max(0, investGold - recoveredAtObs),
      netGoldAtObs,
    };
  }
  const eps = Number.EPSILON * Math.max(1, paybackSec, obsSec);
  const reached = obsSec + eps >= paybackSec;
  return {
    status: reached ? 'reached' : 'pending',
    paybackSec,
    paybackMin: paybackSec / 60,
    recoveredAtObs,
    investGold,
    gapGold: reached ? 0 : Math.max(0, investGold - recoveredAtObs),
    netGoldAtObs,
  };
}

/** 构造逐趟出发/拾取/交存明细（奇数末趟空位不生成事件，赠件标 t=0）。 */
export function buildRelicCarrierTrips(
  wallRelics: number,
  giftRelics: number,
  carriers: 1 | 2,
  outboundSec: number | null,
  returnSec: number | null,
): readonly RelicCarrierTripRow[] {
  const rows: RelicCarrierTripRow[] = [];
  for (let g = 1; g <= giftRelics; g += 1) {
    rows.push({
      id: `gift-${g}`,
      carrierIndex: 0,
      tripIndex: 0,
      relicOrder: g,
      departSec: 0,
      pickupSec: 0,
      depositSec: 0,
      isGift: true,
    });
  }
  if (wallRelics <= 0 || outboundSec === null || returnSec === null) return rows;
  const rt = outboundSec + returnSec;
  for (let j = 1; j <= wallRelics; j += 1) {
    const carrierIndex = (((j - 1) % carriers) + 1) as 1 | 2;
    const tripIndex = Math.ceil(j / carriers);
    const departSec = (tripIndex - 1) * rt;
    rows.push({
      id: `trip-${j}-c${carrierIndex}-b${tripIndex}`,
      carrierIndex,
      tripIndex,
      relicOrder: j,
      departSec,
      pickupSec: departSec + outboundSec,
      depositSec: tripIndex * rt,
      isGift: false,
    });
  }
  return rows;
}

export function depositedCountAtTime(
  obsSec: number,
  wallRelics: number,
  giftRelics: number,
  carriers: 1 | 2,
  roundTripSec: number | null,
): number {
  let count = giftRelics;
  if (wallRelics > 0 && roundTripSec !== null && Number.isFinite(roundTripSec) && roundTripSec > 0) {
    const eps = 1e-9;
    for (let j = 1; j <= wallRelics; j += 1) {
      if (Math.ceil(j / carriers) * roundTripSec <= obsSec + eps) {
        count += 1;
      }
    }
  }
  return count;
}

const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 构造统一出发轴 SVG 曲线点集（含 0 件扩域平线、交存/回本仅查读、selected 携带无损 durationText）。 */
export function buildRelicTimelinePoints(opts: {
  readonly obsMin: number;
  readonly durationText: string;
  readonly wallRelics: number;
  readonly giftRelics: number;
  readonly carriers: 1 | 2;
  readonly roundTripSec: number | null;
  readonly perRelicGoldPerMin: number | null;
  readonly payback: RelicPaybackResult;
  readonly trips: readonly RelicCarrierTripRow[];
}): readonly StrategyTimelinePoint[] {
  const { obsMin, durationText, wallRelics, giftRelics, carriers, roundTripSec, perRelicGoldPerMin, payback, trips } = opts;
  const obsSec = obsMin * 60;
  const totalRelics = wallRelics + giftRelics;
  if (wallRelics > 0 && (roundTripSec === null || perRelicGoldPerMin === null)) {
    return [];
  }
  const rt = roundTripSec ?? 0;
  const rate = perRelicGoldPerMin ?? 0;
  const yAt = (sec: number) =>
    totalRelics <= 0 ? 0 : batchAccumulatedResource(sec, wallRelics, giftRelics, carriers, rt, rate);

  const pts: StrategyTimelinePoint[] = [];
  const xLabelMin = (sec: number) => {
    const m = sec / 60;
    if (Number.isInteger(m)) return `${m} 分`;
    return formatRelicDurationMmSs(sec);
  };

  pts.push({
    id: 'origin',
    x: 0,
    y: 0,
    kind: 'origin',
    xLabel: '0 分',
    eventLabel: giftRelics > 0 ? `出发（赠 ${giftRelics} 件即刻计产）` : '己门出发',
    yLabel: '0.00 金',
    ariaValueText: '己门出发 0 分钟，累计产金 0.00 金',
    selectable: true,
    commitValue: 0,
    commitText: '0',
  });

  // 常规刻度 10/20/30/40 分
  for (const m of [10, 20, 30, 40]) {
    const s = m * 60;
    const y = yAt(s);
    pts.push({
      id: `reg-${m}`,
      x: s,
      y,
      kind: 'regular',
      xLabel: `${m} 分`,
      eventLabel: `常规时点（${m} 分）`,
      yLabel: `${fmt2(y)} 金`,
      ariaValueText: `己门出发后 ${m} 分钟，累计产金 ${fmt2(y)} 金`,
      selectable: true,
      commitValue: m,
      commitText: String(m),
    });
  }

  // 各件交存时刻（仅查读，不写脏小数 URL）
  if (wallRelics > 0 && rt > 0) {
    for (const tr of trips) {
      if (tr.isGift) continue;
      const y = yAt(tr.depositSec);
      const tLbl = formatRelicDurationMmSs(tr.depositSec);
      pts.push({
        id: `dep-${tr.relicOrder}`,
        x: tr.depositSec,
        y,
        kind: 'event',
        xLabel: tLbl,
        eventLabel: `载体 ${tr.carrierIndex} 交存第 ${tr.relicOrder} 件`,
        yLabel: `${fmt2(y)} 金`,
        ariaValueText: `己门出发后 ${tLbl}，载体 ${tr.carrierIndex} 交存第 ${tr.relicOrder} 件，累计产金 ${fmt2(y)} 金`,
        selectable: false,
        badgeIndex: tr.relicOrder,
      });
    }
  }

  // 精确回本时刻（仅查读）
  if (payback.paybackSec !== null && (payback.status === 'reached' || payback.status === 'pending')) {
    const ps = payback.paybackSec;
    const py = yAt(ps);
    const pLbl = formatRelicDurationMmSs(ps);
    pts.push({
      id: 'payback',
      x: ps,
      y: py,
      kind: 'payback',
      xLabel: pLbl,
      eventLabel: `黄金回本（${fmt2(payback.investGold)} 金）`,
      yLabel: `${fmt2(py)} 金`,
      ariaValueText: `己门出发后 ${pLbl}，收回黄金投入 ${fmt2(payback.investGold)} 金`,
      selectable: false,
    });
  }

  // 当前所选时刻（精确无损 durationText，确保图上重选同值零浮点漂移）
  const ySel = yAt(obsSec);
  pts.push({
    id: 'selected',
    x: obsSec,
    y: ySel,
    kind: 'selected',
    xLabel: `${durationText} 分`,
    eventLabel: `当前所选时刻（${durationText} 分）`,
    yLabel: `${fmt2(ySel)} 金`,
    ariaValueText: `己门出发后 ${durationText} 分钟，累计产金 ${fmt2(ySel)} 金`,
    selectable: true,
    commitValue: obsMin,
    commitText: durationText,
  });

  // 稳定排序：同 x 时 origin → event → payback → regular → selected
  const orderWeight: Readonly<Record<StrategyTimelinePoint['kind'], number>> = {
    origin: 0,
    event: 1,
    payback: 2,
    threshold: 3,
    regular: 4,
    custom: 5,
    selected: 6,
  };
  pts.sort((a, b) => {
    if (a.x !== b.x) return a.x - b.x;
    return orderWeight[a.kind] - orderWeight[b.kind];
  });

  // 避免常规刻度与 0 分/自定义同 x 时无意义丢信息：保留全部条目并确保 xLabel 规范。
  return pts.map((p) => (p.xLabel ? p : { ...p, xLabel: xLabelMin(p.x) }));
}
