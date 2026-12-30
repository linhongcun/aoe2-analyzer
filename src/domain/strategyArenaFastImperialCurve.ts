/**
 * 竞技场直帝专题墙内安全金 step-after 阶梯曲线子模块（issue 2681 自 Eco 拆出以守 600 行红线）。
 * 化学金费独立于 pre 仅扣一次；常规文明叠加 chem.waitAfterImpSec；末点严守有符号原值 insideGold - totalUsedGold。
 */
import type { Core } from '../data';
import type {
  FastImperialAccess,
  FastImperialAgeUpLedger,
  FastImperialChemGoldLedger,
  FastImperialState,
  FastImperialTimelineLedger,
} from './strategyArenaFastImperial';
import type { FastImperialWallGoldLedger } from './strategyArenaFastImperialEco';
import { unitCost } from './unitCost';

const FLOOR_EPS = 1e-9;

export interface FastImperialGoldCurvePoint {
  readonly id: string;
  readonly x: number;
  readonly yBefore: number;
  readonly y: number;
  readonly kind: 'origin' | 'event' | 'selected' | 'threshold';
  readonly xLabel: string;
  readonly eventLabel: string;
  readonly yBeforeLabel: string;
  readonly yLabel: string;
  readonly ariaValueText: string;
  readonly selectable: boolean;
}

export interface FastImperialGoldCurve {
  readonly points: readonly FastImperialGoldCurvePoint[];
  readonly secondaryRemainThreshold: number | null;
  readonly signedFinalBalance: number | null;
  readonly crossedSecondaryAtSec: number | null;
}

const fmtCurveGold = (n: number) => `${Math.round(n).toLocaleString('zh-CN')} 金`;
const fmtCurveMinSec = (sec: number) => {
  const t = Math.round(sec * 10);
  const m = Math.floor(t / 600);
  const s = (t % 600) / 10;
  return Number.isInteger(s) ? `${m}:${String(Math.round(s)).padStart(2, '0')}` : `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

export function buildFastImperialGoldCurve(opts: {
  readonly civ: string;
  readonly core: Core;
  readonly state: FastImperialState;
  readonly ageUp: FastImperialAgeUpLedger;
  readonly chem: FastImperialChemGoldLedger;
  readonly timeline: FastImperialTimelineLedger;
  readonly access: FastImperialAccess;
  readonly wallGold: FastImperialWallGoldLedger;
}): FastImperialGoldCurve {
  const { civ, core, state, ageUp, chem, timeline, access, wallGold } = opts;
  const inside = wallGold.insideGold;
  const secondary = wallGold.secondaryGold;
  if (inside === null || secondary === null || wallGold.totalUsedGold === null) {
    return { points: [], secondaryRemainThreshold: null, signedFinalBalance: null, crossedSecondaryAtSec: null };
  }
  const threshold = inside - secondary;
  const postSec = Math.max(0, state.post * 60);
  const hasAnyGp = access.hasHc || access.hasBbc;
  const chemGold = hasAnyGp && !chem.isFree ? (chem.cost?.Gold ?? 0) : 0;
  const hcGold = access.hasHc ? (unitCost(core.unitById[5]!, civ, 4, []).cost.Gold ?? 0) : 0;
  const bbcGold = access.hasBbc ? chem.firstBbcGold : 0;
  const bohemiaPreActive = civ === 'Bohemians' && state.pre && access.hasHc;

  type SpendEv = { readonly t: number; readonly order: number; readonly spend: number; readonly label: string };
  const events: SpendEv[] = [];
  if (chemGold > 0) {
    events.push({ t: 0, order: 0, spend: chemGold, label: '点研化学' });
  }
  if (bohemiaPreActive && timeline.hcPreBuiltCount > 0 && hcGold > 0) {
    events.push({ t: 0, order: 1, spend: timeline.hcPreBuiltCount * hcGold, label: `升帝预攒 ${timeline.hcPreBuiltCount} 火枪` });
  }
  if (access.hasHc && timeline.hcCycleSec && timeline.hcCycleSec > 0 && hcGold > 0) {
    const cycle = timeline.hcCycleSec;
    if (bohemiaPreActive) {
      const rImp = ageUp.imperial.researchSec;
      const preBatches = Math.floor(rImp / cycle + FLOOR_EPS);
      const totalBatches = Math.floor((rImp + postSec) / cycle + FLOOR_EPS);
      for (let k = preBatches + 1; k <= totalBatches; k += 1) {
        const tk = Math.max(0, k * cycle - rImp);
        if (tk <= postSec + FLOOR_EPS) {
          events.push({ t: tk, order: 2, spend: state.ar * hcGold, label: `${state.ar} 火枪出营` });
        }
      }
    } else {
      const count = Math.floor(Math.max(0, postSec - chem.waitAfterImpSec) / cycle + FLOOR_EPS);
      for (let k = 1; k <= count; k += 1) {
        events.push({ t: chem.waitAfterImpSec + k * cycle, order: 2, spend: state.ar * hcGold, label: `${state.ar} 火枪出营` });
      }
    }
  }
  if (access.hasBbc && timeline.bbcCycleSec && timeline.bbcCycleSec > 0 && bbcGold > 0) {
    const cycle = timeline.bbcCycleSec;
    const count = Math.floor(Math.max(0, postSec - chem.waitAfterImpSec) / cycle + FLOOR_EPS);
    for (let k = 1; k <= count; k += 1) {
      events.push({ t: chem.waitAfterImpSec + k * cycle, order: 3, spend: state.sw * bbcGold, label: `${state.sw} 炮出营` });
    }
  }

  events.sort((a, b) => (a.t !== b.t ? a.t - b.t : a.order - b.order));

  let bal = inside - ageUp.totalGold;
  let crossedAt: number | null = bal < threshold ? 0 : null;
  const points: FastImperialGoldCurvePoint[] = [];

  points.push({
    id: 'origin',
    x: 0,
    yBefore: inside,
    y: bal,
    kind: 'origin',
    xLabel: '0:00',
    eventLabel: `抵帝（扣升代 ${fmtCurveGold(ageUp.totalGold)}）`,
    yBeforeLabel: fmtCurveGold(inside),
    yLabel: fmtCurveGold(bal),
    ariaValueText: `抵帝 0 秒，扣升代后余 ${fmtCurveGold(bal)}`,
    selectable: false,
  });

  events.forEach((ev, idx) => {
    const yBefore = bal;
    bal -= ev.spend;
    const crossedNow = crossedAt === null && bal < threshold;
    if (crossedNow) crossedAt = ev.t;
    const xLbl = fmtCurveMinSec(ev.t);
    points.push({
      id: `ev-${idx}-${ev.order}`,
      x: ev.t,
      yBefore,
      y: bal,
      kind: crossedNow ? 'threshold' : 'event',
      xLabel: xLbl,
      eventLabel: crossedNow ? `${ev.label}（越过次金线）` : ev.label,
      yBeforeLabel: fmtCurveGold(yBefore),
      yLabel: fmtCurveGold(bal),
      ariaValueText: `抵帝后 ${xLbl}，${ev.label}，扣前 ${fmtCurveGold(yBefore)}，扣后 ${fmtCurveGold(bal)}`,
      selectable: false,
    });
  });

  // 末点严格对齐有符号原始余额 insideGold - totalUsedGold（透支为负值）。
  const signedFinal = inside - wallGold.totalUsedGold;
  const endLbl = fmtCurveMinSec(postSec);
  const lastX = points[points.length - 1]?.x ?? 0;
  if (postSec > lastX + FLOOR_EPS || points.length === 1) {
    points.push({
      id: 'end',
      x: postSec,
      yBefore: bal,
      y: signedFinal,
      kind: 'selected',
      xLabel: endLbl,
      eventLabel: `观察期末（抵帝 + ${state.post} 分）`,
      yBeforeLabel: fmtCurveGold(bal),
      yLabel: fmtCurveGold(signedFinal),
      ariaValueText: `抵帝后 ${state.post} 分钟期末，墙内剩余 ${fmtCurveGold(signedFinal)}`,
      selectable: false,
    });
  } else {
    const last = points[points.length - 1]!;
    points[points.length - 1] = {
      ...last,
      y: signedFinal,
      yLabel: fmtCurveGold(signedFinal),
    };
  }

  return {
    points,
    secondaryRemainThreshold: threshold,
    signedFinalBalance: signedFinal,
    crossedSecondaryAtSec: crossedAt,
  };
}
