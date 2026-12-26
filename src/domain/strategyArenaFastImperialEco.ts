/**
 * 竞技场直帝专题纯领域子模块（issue 2659）：
 * 1-TC vs K-TC 分段村民赤字引擎（含孟加拉按已建成 TC 跨时代赠民）、全 56 国矩阵、6 组提纯 2D PK 元数据。
 * 零 react、零 features、零 sim2d 引擎/MixedDuel 组件依赖。
 */
import dataSources from '../../data/sources/data_sources.json';
import { civs, type Core } from '../data';
import { ECO } from '../data/eco';
import { bengaliRewardFamily, bengaliRewardsForReachedAge } from './bengaliEconomy';
import { constructionTownCenterBuildTime } from './buildTimeFacts';
import { MIXED_RULE } from './mixedFight';
import { gatherModel } from './realCost';
import {
  computeAgeUpLedger,
  computeChemAndGoldLedger,
  computePrereqWoodLedger,
  getFastImperialAccess,
  type FastImperialDtcs,
} from './strategyArenaFastImperial';
import { buildStrategyDuelLink } from './strategyDeepLinks';
import { techUsableInAge, unitUsableInAge } from './strategyMatrixHelpers';
import { buildStrategyMixedDuelHref } from './strategyMixLink';
import type { Trees } from './types';

const FLOOR_EPS = 1e-9;

export interface FastImperialTcSchedule {
  readonly civ: string;
  readonly startVillagers: number;
  readonly tcCount: number;
  readonly tcBuildSec: number;
  readonly feudalSec: number;
  readonly castleSec: number;
  readonly impSec: number;
  readonly researchWindows: readonly (readonly [number, number])[];
  readonly tcOnlineSecs: readonly number[];
  readonly vilCycleByAge: readonly [number, number, number, number];
  readonly bengaliBonusAtImp: number;
  readonly bengaliBonusAtEval: number;
}

export interface FastImperialVillagerDeficitLedger {
  readonly evalSec: number;
  readonly tcBuildSingleSec: number;
  readonly tcBuildFourBuildersSec: number;
  readonly woodRatePerSec: number;
  readonly woodRatePerMin: number;
  readonly atk: FastImperialTcSchedule;
  readonly def: FastImperialTcSchedule;
  readonly atkAtImp: number;
  readonly defAtImp: number;
  readonly diffAtImp: number;
  readonly woodPerMinAtImp: number;
  readonly atkAtEval: number;
  readonly defAtEval: number;
  readonly diffAtEval: number;
  readonly woodPerMinAtEval: number;
  readonly hasWeiNote: boolean;
}

export interface FastImperialDuelScenario {
  readonly id: 1 | 2 | 3 | 4 | 5 | 6;
  readonly title: string;
  readonly sideLabelA: string;
  readonly sideLabelB: string;
  readonly techSummary: string;
  readonly singleSeedResult: string;
  readonly batch10Result: string;
  readonly costNote: string;
  readonly matchCivs: readonly string[];
  readonly buildHrefA: (core: Core, trees: Trees) => string | null;
  readonly altLabel?: string;
  readonly altSingleSeedResult?: string;
  readonly altBatch10Result?: string;
  readonly altBuildHref?: () => string | null;
}

export interface FastImperialMatrix56Row {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly hasHc: boolean;
  readonly hasBbc: boolean;
  readonly hasSe: boolean;
  readonly hasRedemption: boolean;
  readonly hasBlockPrinting: boolean;
}

function getStartVillagers(civ: string): number {
  const rows = (ECO.civEco[civ] ?? []).filter((r) => r.source !== 'team');
  if (rows.some((r) => r.tech === 302)) return 6;
  if (rows.some((r) => r.tech === 554)) return 4;
  return 3;
}

function getTcWorkRates(civ: string): readonly [number, number, number, number] {
  const rates: [number, number, number, number] = [1, 1, 1, 1];
  const ids = [109, 71, 141, 142] as const;
  for (const r of ECO.civEco[civ] ?? []) {
    if (r.source === 'team') continue;
    for (const e of r.effects) {
      if (e.kind === 'attr' && e.attr === 'workRate' && e.op === 'mul' && typeof e.v === 'number') {
        const idx = ids.findIndex((id) => e.target === `unit:${id}`);
        if (idx >= 0) rates[idx] = rates[idx]! * e.v;
      }
    }
  }
  return rates;
}

function ageAtTime(t: number, feudalSec: number, castleSec: number, impSec: number): 0 | 1 | 2 | 3 {
  if (t >= impSec - FLOOR_EPS) return 3;
  if (t >= castleSec - FLOOR_EPS) return 2;
  if (t >= feudalSec - FLOOR_EPS) return 1;
  return 0;
}

function isInsideResearchWindow(mid: number, windows: readonly (readonly [number, number])[]): boolean {
  return windows.some(([s, e]) => mid > s + FLOOR_EPS && mid < e - FLOOR_EPS);
}

function integrateTcVillagers(
  tcOnlineSec: number,
  evalSec: number,
  isPrimaryTc: boolean,
  schedule: { feudalSec: number; castleSec: number; impSec: number; researchWindows: readonly (readonly [number, number])[]; vilCycleByAge: readonly [number, number, number, number] },
): number {
  if (evalSec <= tcOnlineSec + FLOOR_EPS) return 0;
  const cuts = new Set<number>([tcOnlineSec, evalSec, schedule.feudalSec, schedule.castleSec, schedule.impSec]);
  if (isPrimaryTc) {
    for (const [s, e] of schedule.researchWindows) {
      cuts.add(s);
      cuts.add(e);
    }
  }
  const sorted = [...cuts].filter((t) => t >= tcOnlineSec - FLOOR_EPS && t <= evalSec + FLOOR_EPS).sort((a, b) => a - b);
  let progress = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const s = sorted[i]!;
    const e = sorted[i + 1]!;
    if (e - s <= FLOOR_EPS) continue;
    const mid = (s + e) / 2;
    if (isPrimaryTc && isInsideResearchWindow(mid, schedule.researchWindows)) continue;
    const ageIdx = ageAtTime(mid, schedule.feudalSec, schedule.castleSec, schedule.impSec);
    progress += (e - s) / schedule.vilCycleByAge[ageIdx]!;
  }
  return Math.floor(progress + FLOOR_EPS);
}

function countBengaliBonus(civ: string, evalSec: number, feudalSec: number, castleSec: number, impSec: number, tcOnlineSecs: readonly number[]): number {
  if (civ !== 'Bengalis') return 0;
  const family = bengaliRewardFamily((ECO.civEco.Bengalis ?? []) as Parameters<typeof bengaliRewardFamily>[0]);
  if (!family) return 0;
  const rewarded = new Set<number>();
  let total = 0;
  const ageMarks: readonly [2 | 3 | 4, number][] = [[2, feudalSec], [3, castleSec], [4, impSec]];
  for (const [ageNum, markSec] of ageMarks) {
    if (evalSec < markSec - FLOOR_EPS) continue;
    const completedTCs = tcOnlineSecs.filter((online) => online <= markSec + FLOOR_EPS).length;
    const rewards = bengaliRewardsForReachedAge(family, ageNum, completedTCs, rewarded);
    for (const rw of rewards) {
      total += rw.count;
      rewarded.add(rw.tech);
    }
  }
  return total;
}

function evaluateScheduleVillagers(sch: FastImperialTcSchedule, atSec: number): number {
  let trained = 0;
  for (let i = 0; i < sch.tcOnlineSecs.length; i++) {
    trained += integrateTcVillagers(sch.tcOnlineSecs[i]!, atSec, i === 0, sch);
  }
  const bonus = countBengaliBonus(sch.civ, atSec, sch.feudalSec, sch.castleSec, sch.impSec, sch.tcOnlineSecs);
  return sch.startVillagers + trained + bonus;
}

function buildAttackerSchedule(civ: string, aimpSec: number, core: Core, tcBuildSingleSec: number, tcBuildFourSec: number): FastImperialTcSchedule {
  const ageUp = computeAgeUpLedger(civ);
  const startVillagers = getStartVillagers(civ);
  const rates = getTcWorkRates(civ);
  const vilBase = core.unitById[83]?.tt ?? 25;
  const vilCycleByAge: readonly [number, number, number, number] = [vilBase / rates[0], vilBase / rates[1], vilBase / rates[2], vilBase / rates[3]];
  const r2 = ageUp.feudal.researchSec;
  const r3 = ageUp.castle.researchSec;
  const r4 = ageUp.imperial.researchSec;
  const castleSec = Math.max(r2 + r3, aimpSec - r4 - 2 * vilCycleByAge[2]);
  const feudalSec = Math.max(r2, castleSec - r3 - 2 * vilCycleByAge[1]);
  const researchWindows: readonly (readonly [number, number])[] = [
    [feudalSec - r2, feudalSec],
    [castleSec - r3, castleSec],
    [aimpSec - r4, aimpSec],
  ];
  const tcOnlineSecs = [0];
  return {
    civ, startVillagers, tcCount: 1, tcBuildSec: tcBuildSingleSec ? tcBuildFourSec : 75,
    feudalSec, castleSec, impSec: aimpSec, researchWindows, tcOnlineSecs, vilCycleByAge,
    bengaliBonusAtImp: countBengaliBonus(civ, aimpSec, feudalSec, castleSec, aimpSec, tcOnlineSecs),
    bengaliBonusAtEval: 0,
  };
}

function buildDefenderSchedule(civ: string, dimpSec: number, dtcs: FastImperialDtcs, core: Core, tcBuildFourSec: number): FastImperialTcSchedule {
  const ageUp = computeAgeUpLedger(civ);
  const startVillagers = getStartVillagers(civ);
  const rates = getTcWorkRates(civ);
  const vilBase = core.unitById[83]?.tt ?? 25;
  const vilCycleByAge: readonly [number, number, number, number] = [vilBase / rates[0], vilBase / rates[1], vilBase / rates[2], vilBase / rates[3]];
  const r2 = ageUp.feudal.researchSec;
  const r3 = ageUp.castle.researchSec;
  const r4 = ageUp.imperial.researchSec;
  const feudalSec = Math.max(0, 26 - startVillagers) * vilCycleByAge[0] + r2;
  const castleSec = Math.min(feudalSec + 2 * vilCycleByAge[1] + r3, Math.max(r2 + r3, dimpSec - r4));
  const researchWindows: readonly (readonly [number, number])[] = [
    [feudalSec - r2, feudalSec],
    [castleSec - r3, castleSec],
    [dimpSec - r4, dimpSec],
  ];
  const tcOnlineSecs: number[] = [0];
  if (dtcs >= 2) tcOnlineSecs.push(castleSec + tcBuildFourSec);
  if (dtcs >= 3) tcOnlineSecs.push(castleSec + tcBuildFourSec + vilCycleByAge[2]);
  if (dtcs >= 4) tcOnlineSecs.push(castleSec + 2 * tcBuildFourSec + vilCycleByAge[2]);
  return {
    civ, startVillagers, tcCount: dtcs, tcBuildSec: tcBuildFourSec,
    feudalSec, castleSec, impSec: dimpSec, researchWindows, tcOnlineSecs, vilCycleByAge,
    bengaliBonusAtImp: 0, bengaliBonusAtEval: 0,
  };
}

/** 1-TC 直帝 vs K-TC 爆经济分段解析村民赤字账（含孟加拉按已建成 TC 跨时代赠民与显式采木科技 gatherModel）。 */
export function computeVillagerDeficitLedger(
  atkCiv: string,
  defCiv: string,
  aimpMin: number,
  dimpMin: number,
  dtcs: FastImperialDtcs,
  postMin: number,
  core: Core,
): FastImperialVillagerDeficitLedger {
  const aimpSec = aimpMin * 60;
  const dimpSec = dimpMin * 60;
  const evalSec = aimpSec + postMin * 60;
  const tcBuildSingleSec = constructionTownCenterBuildTime() ?? 150;
  const tcBuildFourSec = (3 * tcBuildSingleSec) / (4 + 2);
  const gmWood = gatherModel(3, '', { walkTiles: 3, farmTiles: 1, techIds: new Set([202, 55, 213]) });
  const woodRatePerSec = gmWood.rate.wood;
  const woodRatePerMin = woodRatePerSec * 60;

  const atkRaw = buildAttackerSchedule(atkCiv, aimpSec, core, tcBuildSingleSec, tcBuildFourSec);
  const defRaw = buildDefenderSchedule(defCiv, dimpSec, dtcs, core, tcBuildFourSec);
  const atk: FastImperialTcSchedule = {
    ...atkRaw,
    bengaliBonusAtImp: countBengaliBonus(atkCiv, aimpSec, atkRaw.feudalSec, atkRaw.castleSec, atkRaw.impSec, atkRaw.tcOnlineSecs),
    bengaliBonusAtEval: countBengaliBonus(atkCiv, evalSec, atkRaw.feudalSec, atkRaw.castleSec, atkRaw.impSec, atkRaw.tcOnlineSecs),
  };
  const def: FastImperialTcSchedule = {
    ...defRaw,
    bengaliBonusAtImp: countBengaliBonus(defCiv, aimpSec, defRaw.feudalSec, defRaw.castleSec, defRaw.impSec, defRaw.tcOnlineSecs),
    bengaliBonusAtEval: countBengaliBonus(defCiv, evalSec, defRaw.feudalSec, defRaw.castleSec, defRaw.impSec, defRaw.tcOnlineSecs),
  };

  const atkAtImp = evaluateScheduleVillagers(atk, aimpSec);
  const defAtImp = evaluateScheduleVillagers(def, aimpSec);
  const atkAtEval = evaluateScheduleVillagers(atk, evalSec);
  const defAtEval = evaluateScheduleVillagers(def, evalSec);
  const diffAtImp = atkAtImp - defAtImp;
  const diffAtEval = atkAtEval - defAtEval;

  return {
    evalSec, tcBuildSingleSec, tcBuildFourBuildersSec: tcBuildFourSec,
    woodRatePerSec, woodRatePerMin, atk, def,
    atkAtImp, defAtImp, diffAtImp, woodPerMinAtImp: diffAtImp * woodRatePerMin,
    atkAtEval, defAtEval, diffAtEval, woodPerMinAtEval: diffAtEval * woodRatePerMin,
    hasWeiNote: atkCiv === 'Wei' || defCiv === 'Wei',
  };
}

function safeMixHref(input: Parameters<typeof buildStrategyMixedDuelHref>[0]): string | null {
  try {
    return buildStrategyMixedDuelHref(input, dataSources);
  } catch {
    return null;
  }
}

/** 6 组经方法学提纯的典型战局 2D PK 预设元数据（严守 6a 仅含科技 [211,212]）。 */
export const FAST_IMPERIAL_DUEL_SCENARIOS: readonly FastImperialDuelScenario[] = [
  {
    id: 1,
    title: '满科技翼骑火枪 vs 满城骑士',
    sideLabelA: '土耳其帝王 · 10 翼骑 + 10 火枪',
    sideLabelB: '西班牙城堡 · 13 骑士',
    techSummary: '甲：血统、铁匠攻防与骑甲 · 乙：满城堡骑科',
    singleSeedResult: 'A 胜 · 57.35 秒（残 5/20 对 0/13）',
    batch10Result: '9A–1B（均存 4.9 对 0.2）',
    costNote: '1,750 对 1,755',
    matchCivs: ['Turks', 'Spanish'],
    buildHrefA: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Turks', age: '4', techs: ['67', '68', '81', '82', '211', '212', '435', '39'], rows: [{ uid: '441', qty: '10' }, { uid: '5', qty: '10' }] },
      b: { civ: 'Spanish', age: '3', techs: ['67', '68', '81', '82', '435', '39'], rows: [{ uid: '38', qty: '13' }] },
    }),
  },
  {
    id: 2,
    title: '裸直帝缺科技翼骑火枪 vs 同款满城骑士',
    sideLabelA: '土耳其帝王 · 10 翼骑 + 10 火枪',
    sideLabelB: '西班牙城堡 · 13 骑士',
    techSummary: '甲：仅骑甲与火枪一级防（缺血统与攻击） · 乙：同第 1 组',
    singleSeedResult: 'B 胜 · 44.85 秒（残 0/20 对 5/13）',
    batch10Result: '0A–10B（均存 0.0 对 6.3）',
    costNote: '单变量对照 · 1,750 对 1,755',
    matchCivs: ['Turks', 'Spanish'],
    buildHrefA: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Turks', age: '4', techs: ['81', '82', '211'], rows: [{ uid: '441', qty: '10' }, { uid: '5', qty: '10' }] },
      b: { civ: 'Spanish', age: '3', techs: ['67', '68', '81', '82', '435', '39'], rows: [{ uid: '38', qty: '13' }] },
    }),
  },
  {
    id: 3,
    title: '意大利零科佣兵 vs 土耳其零科火枪',
    sideLabelA: '意大利帝王 · 16 意大利佣兵',
    sideLabelB: '土耳其帝王 · 14 火枪手',
    techSummary: '双方零额外科技',
    singleSeedResult: 'A 胜 · 17.15 秒（残 10/16 对 0/14）',
    batch10Result: '10A–0B（均存 9.8 对 0.0）',
    costNote: '1,360 对 1,330',
    matchCivs: ['Italians', 'Turks'],
    buildHrefA: (core, trees) =>
      buildStrategyDuelLink(core, trees, {
        a: { uid: 882, civ: 'Italians', age: 4, techs: [] },
        b: { uid: 5, civ: 'Turks', age: 4, techs: [] },
        na: 16,
        nb: 14,
      }).href,
  },
  {
    id: 4,
    title: '拜占庭折扣精锐掷矛 vs 土耳其帝王火枪',
    sideLabelA: '拜占庭城堡 · 29 精锐掷矛手',
    sideLabelB: '土耳其帝王 · 14 火枪手',
    techSummary: '甲：箭羽、锥子箭、射手甲与弹道学 · 乙：射手甲',
    singleSeedResult: 'A 胜 · 20.45 秒（残 22/29 对 0/14）',
    batch10Result: '10A–0B（均存 21.3 对 0.0）',
    costNote: '1,305 无金 对 1,330',
    matchCivs: ['Byzantines', 'Turks'],
    buildHrefA: (core, trees) =>
      buildStrategyDuelLink(core, trees, {
        a: { uid: 6, civ: 'Byzantines', age: 3, techs: [199, 200, 211, 212, 93] },
        b: { uid: 5, civ: 'Turks', age: 4, techs: [211, 212] },
        na: 29,
        nb: 14,
      }).href,
  },
  {
    id: 5,
    title: '波希米亚长枪火枪 vs 勃艮第城堡重装骑士',
    sideLabelA: '波希米亚城堡 · 12 长枪 + 12 火枪',
    sideLabelB: '勃艮第城堡 · 14 重装骑士',
    techSummary: '甲：步兵攻防、射手甲与鳞甲 · 乙：血统与铁匠骑科',
    singleSeedResult: 'A 胜 · 26.05 秒（残 12/24 对 0/14）',
    batch10Result: '10A–0B（均存 11.8 对 0.0）',
    costNote: '1,860 对 1,890',
    matchCivs: ['Bohemians', 'Burgundians'],
    buildHrefA: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Bohemians', age: '3', techs: ['74', '76', '211', '212', '215'], rows: [{ uid: '358', qty: '12' }, { uid: '5', qty: '12' }] },
      b: { civ: 'Burgundians', age: '3', techs: ['67', '68', '81', '82', '39'], rows: [{ uid: '283', qty: '14' }] },
    }),
  },
  {
    id: 6,
    title: '护炮对照：无前排 vs 翼骑前排',
    sideLabelA: '护炮 · 8 翼骑 + 10 火枪 + 2 炮',
    sideLabelB: '西班牙城堡 · 16 轻骑 + 4 轻投',
    techSummary: '无前排仅带弓甲（不含骑兵科） · 护炮另带骑兵攻防与血统',
    singleSeedResult: '平局双方全灭 · 37.30 秒',
    batch10Result: '8A–2B（均存 2.0 对 0.4）',
    costNote: '近似造价（无前排 2,515 / 护炮 2,490 对 2,460）',
    matchCivs: ['Turks', 'Spanish'],
    altLabel: '无前排 · 17 火枪 + 2 炮',
    altSingleSeedResult: 'B 胜 · 34.95 秒（残 0/19 对 5/20）',
    altBatch10Result: '0A–10B（均存 0.0 对 2.9）',
    buildHrefA: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Turks', age: '4', techs: ['67', '68', '81', '82', '211', '212', '435', '39'], rows: [{ uid: '441', qty: '8' }, { uid: '5', qty: '10' }, { uid: '36', qty: '2' }] },
      b: { civ: 'Spanish', age: '3', techs: ['67', '68', '81', '82', '435', '39'], rows: [{ uid: '546', qty: '16' }, { uid: '280', qty: '4' }] },
    }),
    // 6a 无前排严禁携带骑兵科技，仅保留 [211, 212]
    altBuildHref: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Turks', age: '4', techs: ['211', '212'], rows: [{ uid: '5', qty: '17' }, { uid: '36', qty: '2' }] },
      b: { civ: 'Spanish', age: '3', techs: ['67', '68', '81', '82', '435', '39'], rows: [{ uid: '546', qty: '16' }, { uid: '280', qty: '4' }] },
    }),
  },
];

export function resolveDefenderCounters(opp: string, core: Core, trees: Trees): readonly { readonly label: string; readonly detail: string; readonly highlightScenarioId: number | null }[] {
  const out: { label: string; detail: string; highlightScenarioId: number | null }[] = [];
  if (unitUsableInAge(core, trees, opp, 882, 4)) {
    const hasPyro = techUsableInAge(core, trees, opp, 902, 4);
    out.push({
      label: '意大利佣兵',
      detail: hasPyro ? '帝王兵营零升级直出，另可研究烟火之术强化己方火枪。' : '帝王兵营零升级直出，自带雇佣兵甲与对火药伤害。',
      highlightScenarioId: 3,
    });
  }
  const hasRed = techUsableInAge(core, trees, opp, 316, 3);
  const hasBp = techUsableInAge(core, trees, opp, 230, 4);
  if (hasRed) {
    const isSax = opp === 'Saxons';
    out.push({
      label: hasBp ? '救赎 + 雕版印刷术' : '救赎僧侣',
      detail: hasBp
        ? `帝王上限 ${12 + (isSax ? 1 : 0)} 格远程招降手推炮（按可研究上限提示）。`
        : `城堡与帝王上限 ${9 + (isSax ? 1 : 0)} 格招降手推炮，无雕版不加三格。`,
      highlightScenarioId: null,
    });
  }
  if (opp === 'Byzantines') {
    out.push({ label: '折扣精锐掷矛与高血建筑', detail: '垃圾兵成本更低且建筑生命值随时代提升，拉长敌炮拆城时间。', highlightScenarioId: 4 });
  }
  if (opp === 'Burgundians') {
    out.push({ label: '城堡重装骑士', detail: '城堡时代即可升级重装骑士，面对裸直帝火枪突脸威胁极高。', highlightScenarioId: 5 });
  }
  if (out.length === 0) {
    out.push({ label: '轻骑与投石车反制', detail: '无救赎或专属佣兵时，常见反制为机动骑兵切炮或投石车压制无前排火枪。', highlightScenarioId: 6 });
  }
  return out;
}

/** 按守方可用反制推导默认匹配情境集合（手动选 ctr 优先）。 */
export function resolveDefenderMatchedScenarioIds(opp: string, core: Core, trees: Trees): readonly number[] {
  const ids = resolveDefenderCounters(opp, core, trees)
    .map((c) => c.highlightScenarioId)
    .filter((id): id is number => id !== null);
  return ids.length > 0 ? [...new Set(ids)] : [6];
}

export function buildFastImperialMatrix56(core: Core, trees: Trees): readonly FastImperialMatrix56Row[] {
  return civs.map((c) => {
    const access = getFastImperialAccess(core, trees, c.en);
    const ageUp = computeAgeUpLedger(c.en);
    const prereq = computePrereqWoodLedger(c.en, core, trees);
    const chem = computeChemAndGoldLedger(c.en, core, trees, ageUp);
    const hasRed = techUsableInAge(core, trees, c.en, 316, 3);
    const hasBp = techUsableInAge(core, trees, c.en, 230, 4);

    const gunPart = access.hasHc && access.hasBbc
      ? '双火药完备'
      : access.hasHc ? '仅火枪' : access.hasBbc ? '仅手推炮' : '无火枪与炮';
    const sePart = access.hasBbc && access.hasSe ? ' · 有攻城技师' : '';
    const chemPart = chem.isFree ? ' · 免化学 0 秒' : chem.unlockAge <= 3 ? ' · 城堡先研 0 秒' : ` · 等化学 ${chem.waitAfterImpSec.toFixed(1)} 秒`;
    const colA = `${gunPart}${sePart}${access.hasHc || access.hasBbc ? chemPart : ''}`;

    const econNotes: string[] = [];
    if (ageUp.savedFood > 0 || ageUp.savedGold > 0) econNotes.push(`升代省 ${ageUp.savedFood} 食 ${ageUp.savedGold} 金`);
    if (ageUp.savedResearchSec > 0.5) econNotes.push(`升代快 ${ageUp.savedResearchSec.toFixed(1)} 秒`);
    if (prereq.savedWood > 0) econNotes.push(`前置省 ${prereq.savedWood} 木`);
    const colB = econNotes.length > 0 ? econNotes.join(' · ') : '标准门槛（零专项折扣）';

    const ctrNotes: string[] = [];
    if (unitUsableInAge(core, trees, c.en, 882, 4)) ctrNotes.push('佣兵');
    if (hasRed && hasBp) ctrNotes.push(`救赎+雕版 ${c.en === 'Saxons' ? 13 : 12} 格`);
    else if (hasRed) ctrNotes.push(`救赎 ${c.en === 'Saxons' ? 10 : 9} 格`);
    else ctrNotes.push('无救赎');
    if (c.en === 'Byzantines') ctrNotes.push('高血建筑');
    if (c.en === 'Burgundians') ctrNotes.push('城堡重骑');
    const colC = ctrNotes.join(' · ');

    return {
      civEn: c.en, civZh: c.zh, cols: [colA, colB, colC],
      hasHc: access.hasHc, hasBbc: access.hasBbc, hasSe: access.hasSe, hasRedemption: hasRed, hasBlockPrinting: hasBp,
    };
  });
}
