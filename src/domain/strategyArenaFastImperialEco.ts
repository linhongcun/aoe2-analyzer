/**
 * 竞技场直帝专题纯单方经济与矩阵子模块（issue 2661）：
 * 墙内安全金与次金界线账、自身单城镇中心村民参考、全 56 国纯自身三栏矩阵与 2 组自身 2D 自检预设。
 * 彻底移除守方时间表、村民差、反制清单及对抗战局。
 */
import dataSources from '../../data/sources/data_sources.json';
import { civs, type Core } from '../data';
import { ECO } from '../data/eco';
import { bengaliRewardFamily, bengaliRewardsForReachedAge } from './bengaliEconomy';
import { MIXED_RULE } from './mixedFight';
import {
  computeAgeUpLedger,
  computeChemAndGoldLedger,
  computePrereqWoodLedger,
  getFastImperialAccess,
  goldDepositBonusPct,
  type FastImperialAccess,
  type FastImperialAgeUpLedger,
  type FastImperialChemGoldLedger,
  type FastImperialGoldSources,
  type FastImperialGoldThresholdState,
  type FastImperialState,
  type FastImperialTimelineLedger,
} from './strategyArenaFastImperial';
import { techUsableInAge, unitUsableInAge } from './strategyMatrixHelpers';
import { buildStrategyMixedDuelHref } from './strategyMixLink';
import type { Trees } from './types';
import { unitCost } from './unitCost';

const FLOOR_EPS = 1e-9;

export interface FastImperialTcSchedule {
  readonly civ: string;
  readonly startVillagers: number;
  readonly feudalSec: number;
  readonly castleSec: number;
  readonly impSec: number;
  readonly researchWindows: readonly (readonly [number, number])[];
  readonly tcOnlineSecs: readonly number[];
  readonly vilCycleByAge: readonly [number, number, number, number];
}

export interface FastImperialSelfVillagerRef {
  readonly evalSec: number;
  readonly schedule: FastImperialTcSchedule;
  readonly atkAtImp: number;
  readonly atkAtEval: number;
  readonly bengaliBonusAtImp: number;
  readonly bengaliBonusAtEval: number;
  readonly hasWeiNote: boolean;
}

export interface FastImperialWallGoldLedger {
  readonly ageUpGold: number;
  readonly chemGold: number;
  readonly armyGold: number | null;
  readonly totalUsedGold: number | null;
  readonly insideGold: number | null;
  readonly secondaryGold: number | null;
  readonly mainGold: number | null;
  readonly usedPct: number | null;
  readonly barPct: number;
  readonly secondaryMarkPct: number | null;
  readonly remainingGold: number | null;
  readonly deficitGold: number;
  readonly fullLoadGoldPerMin: number | null;
  readonly sustainMin: number | null;
  readonly thresholdState: FastImperialGoldThresholdState | null;
  readonly depositBonusPct: number;
  readonly effectiveDepositGold: number | null;
}

export interface FastImperialSelfCheckScenario {
  readonly key: 'screen' | 'tech';
  readonly title: string;
  readonly primaryLabel: string;
  readonly primaryDetail: string;
  readonly primarySingleSeed: string;
  readonly primaryBatch10: string;
  readonly primaryHref: () => string | null;
  readonly altLabel: string;
  readonly altDetail: string;
  readonly altSingleSeed: string;
  readonly altBatch10: string;
  readonly altHref: () => string | null;
  readonly techSummary: string;
  readonly costNote: string;
}

export interface FastImperialMatrix56Row {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly hasHc: boolean;
  readonly hasBbc: boolean;
  readonly hasSe: boolean;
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
  schedule: FastImperialTcSchedule,
): number {
  if (evalSec <= tcOnlineSec + FLOOR_EPS) return 0;
  const cuts = new Set<number>([tcOnlineSec, evalSec, schedule.feudalSec, schedule.castleSec, schedule.impSec]);
  for (const [s, e] of schedule.researchWindows) {
    cuts.add(s);
    cuts.add(e);
  }
  const sorted = [...cuts].filter((t) => t >= tcOnlineSec - FLOOR_EPS && t <= evalSec + FLOOR_EPS).sort((a, b) => a - b);
  let progress = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const s = sorted[i]!;
    const e = sorted[i + 1]!;
    if (e - s <= FLOOR_EPS) continue;
    const mid = (s + e) / 2;
    if (isInsideResearchWindow(mid, schedule.researchWindows)) continue;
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

function buildAttackerSchedule(civ: string, aimpSec: number, core: Core): FastImperialTcSchedule {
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
  return { civ, startVillagers, feudalSec, castleSec, impSec: aimpSec, researchWindows, tcOnlineSecs: [0], vilCycleByAge };
}

function evaluateScheduleVillagers(sch: FastImperialTcSchedule, atSec: number): number {
  const trained = integrateTcVillagers(0, atSec, sch);
  const bonus = countBengaliBonus(sch.civ, atSec, sch.feudalSec, sch.castleSec, sch.impSec, sch.tcOnlineSecs);
  return sch.startVillagers + trained + bonus;
}

/** 轻量纯自身 1-TC 农民参考（保留马来/孟加拉/中国/玛雅/波斯确定性修正，不估魏经科赠民）。 */
export function computeSelfVillagerRef(civ: string, aimpMin: number, postMin: number, core: Core): FastImperialSelfVillagerRef {
  const aimpSec = aimpMin * 60;
  const evalSec = aimpSec + postMin * 60;
  const schedule = buildAttackerSchedule(civ, aimpSec, core);
  return {
    evalSec,
    schedule,
    atkAtImp: evaluateScheduleVillagers(schedule, aimpSec),
    atkAtEval: evaluateScheduleVillagers(schedule, evalSec),
    bengaliBonusAtImp: countBengaliBonus(civ, aimpSec, schedule.feudalSec, schedule.castleSec, schedule.impSec, schedule.tcOnlineSecs),
    bengaliBonusAtEval: countBengaliBonus(civ, evalSec, schedule.feudalSec, schedule.castleSec, schedule.impSec, schedule.tcOnlineSecs),
    hasWeiNote: civ === 'Wei',
  };
}

/** 墙内安全金消耗、次金红线（严格 > 次金才预警）与满载续产账本。 */
export function computeWallGoldLedger(
  civ: string,
  core: Core,
  state: FastImperialState,
  ageUp: FastImperialAgeUpLedger,
  chem: FastImperialChemGoldLedger,
  timeline: FastImperialTimelineLedger,
  access: FastImperialAccess,
  goldSources: FastImperialGoldSources,
  opts: { readonly armyValid: boolean; readonly arValid: boolean; readonly swValid: boolean },
): FastImperialWallGoldLedger {
  const hasAnyGp = access.hasHc || access.hasBbc;
  const ageUpGold = ageUp.totalGold;
  const chemGold = hasAnyGp && !chem.isFree ? (chem.cost?.Gold ?? 0) : 0;
  const armyGold = !hasAnyGp ? 0 : opts.armyValid ? (timeline.armyCost.Gold ?? 0) : null;
  const totalUsedGold = armyGold !== null ? ageUpGold + chemGold + armyGold : null;

  let hcRatePerMin = 0;
  let bbcRatePerMin = 0;
  if (access.hasHc && timeline.hcCycleSec && timeline.hcCycleSec > 0 && opts.arValid) {
    const hcGold = unitCost(core.unitById[5]!, civ, 4, []).cost.Gold ?? 0;
    hcRatePerMin = (state.ar * hcGold * 60) / timeline.hcCycleSec;
  }
  if (access.hasBbc && timeline.bbcCycleSec && timeline.bbcCycleSec > 0 && opts.swValid) {
    bbcRatePerMin = (state.sw * chem.firstBbcGold * 60) / timeline.bbcCycleSec;
  }
  const rateSum = hcRatePerMin + bbcRatePerMin;
  // 任一有效火药生产队列参数无效时严禁把局部残余速率标作「满载」（issue 2681 R2 P1-3）。
  const fullLoadValid = (!access.hasHc || opts.arValid) && (!access.hasBbc || opts.swValid);
  const fullLoadGoldPerMin = hasAnyGp && fullLoadValid && rateSum > 0 ? rateSum : null;

  const { insideGold, secondaryGold, mainGold } = goldSources;
  const depositPct = goldDepositBonusPct(civ);
  const effectiveDepositGold = insideGold !== null && depositPct > 0 ? Math.round(insideGold * (1 + depositPct / 100)) : null;

  if (insideGold === null || secondaryGold === null || totalUsedGold === null) {
    return {
      ageUpGold, chemGold, armyGold, totalUsedGold,
      insideGold, secondaryGold, mainGold,
      usedPct: null, barPct: 0, secondaryMarkPct: insideGold && secondaryGold ? (secondaryGold / insideGold) * 100 : null,
      remainingGold: null, deficitGold: 0, fullLoadGoldPerMin, sustainMin: null, thresholdState: null,
      depositBonusPct: depositPct, effectiveDepositGold,
    };
  }

  const usedPct = (totalUsedGold / insideGold) * 100;
  const barPct = Math.min(100, Math.max(0, usedPct));
  const secondaryMarkPct = (secondaryGold / insideGold) * 100;
  const remainingGold = Math.max(0, insideGold - totalUsedGold);
  const deficitGold = totalUsedGold > insideGold ? totalUsedGold - insideGold : 0;
  const sustainMin = deficitGold === 0 && fullLoadGoldPerMin && fullLoadGoldPerMin > 0 ? remainingGold / fullLoadGoldPerMin : null;
  const thresholdState: FastImperialGoldThresholdState =
    totalUsedGold > insideGold ? 'deficit' : totalUsedGold > secondaryGold ? 'over' : totalUsedGold === secondaryGold ? 'exact' : 'under';

  return {
    ageUpGold, chemGold, armyGold, totalUsedGold,
    insideGold, secondaryGold, mainGold,
    usedPct, barPct, secondaryMarkPct,
    remainingGold, deficitGold, fullLoadGoldPerMin, sustainMin, thresholdState,
    depositBonusPct: depositPct, effectiveDepositGold,
  };
}

function safeMixHref(input: Parameters<typeof buildStrategyMixedDuelHref>[0]): string | null {
  try {
    return buildStrategyMixedDuelHref(input, dataSources);
  } catch {
    return null;
  }
}

/** 2 组纯自身 2D 自检固定样本（护炮前排对照 + 前排科技对照，严守无前排仅含科技 [211,212]）。 */
export const FAST_IMPERIAL_SELF_CHECK_SCENARIOS: readonly FastImperialSelfCheckScenario[] = [
  {
    key: 'screen',
    title: '配兵自检 · 护炮前排',
    primaryLabel: '护炮 · 8 翼骑 + 10 火枪 + 2 炮',
    primaryDetail: '土耳其帝王 vs 西班牙城堡 · 16 轻骑 + 4 轻投',
    primarySingleSeed: 'A 胜 · 37.35 秒（残 2/20 对 0/20）',
    primaryBatch10: '6A–4B（均存 1.2 对 0.8）',
    primaryHref: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Turks', age: '4', techs: ['67', '68', '81', '82', '211', '212', '435', '39'], rows: [{ uid: '441', qty: '8' }, { uid: '5', qty: '10' }, { uid: '36', qty: '2' }] },
      b: { civ: 'Spanish', age: '3', techs: ['67', '68', '81', '82', '435', '39'], rows: [{ uid: '546', qty: '16' }, { uid: '280', qty: '4' }] },
    }),
    altLabel: '无前排 · 17 火枪 + 2 炮',
    altDetail: '仅保留火枪弓甲（不含骑兵科）',
    altSingleSeed: 'A 胜 · 30.50 秒（残 2/19 对 0/20）',
    altBatch10: '2A–8B（均存 0.4 对 1.5）',
    // 无前排严禁携带骑兵科技，仅保留 [211, 212]
    altHref: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Turks', age: '4', techs: ['211', '212'], rows: [{ uid: '5', qty: '17' }, { uid: '36', qty: '2' }] },
      b: { civ: 'Spanish', age: '3', techs: ['67', '68', '81', '82', '435', '39'], rows: [{ uid: '546', qty: '16' }, { uid: '280', qty: '4' }] },
    }),
    techSummary: '无前排仅带弓甲 · 护炮另带骑兵攻防与血统',
    costNote: '近似造价（无前排 2,515 / 护炮 2,490 对 2,460）',
  },
  {
    key: 'tech',
    title: '科技自检 · 前排科技',
    primaryLabel: '满科技 · 10 翼骑 + 10 火枪',
    primaryDetail: '土耳其帝王 vs 西班牙城堡 · 11 骑士',
    primarySingleSeed: 'A 胜 · 43.90 秒（残 8/20 对 0/11）',
    primaryBatch10: '10A–0B（均存 7.9 对 0.0）',
    primaryHref: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Turks', age: '4', techs: ['67', '68', '81', '82', '211', '212', '435', '39'], rows: [{ uid: '441', qty: '10' }, { uid: '5', qty: '10' }] },
      b: { civ: 'Spanish', age: '3', techs: ['67', '68', '81', '82', '435', '39'], rows: [{ uid: '38', qty: '11' }] },
    }),
    altLabel: '裸直帝缺科技 · 10 翼骑 + 10 火枪',
    altDetail: '仅骑甲与火枪一级防（缺血统与攻击）',
    altSingleSeed: 'B 胜 · 45.95 秒（残 0/20 对 3/11）',
    altBatch10: '0A–10B（均存 0.0 对 3.5）',
    altHref: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Turks', age: '4', techs: ['81', '82', '211'], rows: [{ uid: '441', qty: '10' }, { uid: '5', qty: '10' }] },
      b: { civ: 'Spanish', age: '3', techs: ['67', '68', '81', '82', '435', '39'], rows: [{ uid: '38', qty: '11' }] },
    }),
    techSummary: '单变量对照 · 乙为满城堡骑科',
    costNote: '1,750 对 1,485',
  },
];

function selfGunpowderPowerNote(civEn: string, access: FastImperialAccess, core: Core, trees: Trees): string {
  if (!access.hasHc && !access.hasBbc) return '无火药队列';
  const notes: string[] = [];
  if (civEn === 'Turks') notes.push('火药训速+血量', '火炮术 +2 格', '采金提速');
  if (civEn === 'Bohemians') notes.push('可升榴弹炮', '双采矿免费');
  if (civEn === 'Malians') notes.push('采金交存 +10%');
  if (civEn === 'Portuguese') notes.push('全单位省金', '火绳枪炮弹道');
  if (civEn === 'Italians') notes.push('火药造价降低', '烟火之术（火枪）');
  if (civEn === 'Burgundians') notes.push('火药攻击提高');
  if (civEn === 'Spanish') notes.push('火药攻速 +18%（无炮弹道）');
  if (civEn === 'Hindustanis') notes.push('火药护甲', '印度火铳（火枪 +2 格）');
  if (civEn === 'Dravidians') notes.push('升代赠木', '攻城省木');
  if (civEn === 'Koreans') notes.push('免费步弓护甲');
  if (civEn === 'Gurjaras') notes.push('刹帝利省食');
  if (civEn === 'Jurchens') notes.push('城堡可研攻城技师');
  if (civEn === 'Ethiopians') notes.push('升代赠食金');
  if (civEn === 'Persians') notes.push('中心提速');
  if (access.hasBbc && techUsableInAge(core, trees, civEn, 377, 4) && civEn !== 'Jurchens') notes.push('有攻城技师');
  if (notes.length === 0) return unitUsableInAge(core, trees, civEn, 5, 4) || unitUsableInAge(core, trees, civEn, 36, 4) ? '标准火药面板' : '无火药队列';
  return notes.join(' · ');
}

/** 全 56 国纯自身直帝机制核对表（19 双火药 + 4 仅火枪 + 6 仅手推炮 + 27 双无 = 56）。 */
export function buildFastImperialMatrix56(core: Core, trees: Trees): readonly FastImperialMatrix56Row[] {
  return civs.map((c) => {
    const access = getFastImperialAccess(core, trees, c.en);
    const ageUp = computeAgeUpLedger(c.en);
    const prereq = computePrereqWoodLedger(c.en, core, trees);
    const chem = computeChemAndGoldLedger(c.en, core, trees, ageUp);

    const gunPart = access.hasHc && access.hasBbc
      ? '双火药完备'
      : access.hasHc ? '仅火枪' : access.hasBbc ? '仅手推炮' : '非火药直帝变体';
    const chemPart = chem.isFree ? ' · 免化学 0 秒' : chem.unlockAge <= 3 ? ' · 城堡先研 0 秒' : ` · 等化学 ${chem.waitAfterImpSec.toFixed(1)} 秒`;
    const colA = `${gunPart}${access.hasHc || access.hasBbc ? chemPart : ''}`;

    const econNotes: string[] = [];
    if (ageUp.savedFood > 0 || ageUp.savedGold > 0) econNotes.push(`升代省 ${ageUp.savedFood} 食 ${ageUp.savedGold} 金`);
    if (ageUp.savedResearchSec > 0.5) econNotes.push(`升代快 ${ageUp.savedResearchSec.toFixed(1)} 秒`);
    if (prereq.savedWood > 0) econNotes.push(`前置省 ${prereq.savedWood} 木`);
    const colB = econNotes.length > 0 ? econNotes.join(' · ') : '标准门槛（零专项折扣）';

    const colC = selfGunpowderPowerNote(c.en, access, core, trees);
    return { civEn: c.en, civZh: c.zh, cols: [colA, colB, colC], hasHc: access.hasHc, hasBbc: access.hasBbc, hasSe: access.hasSe };
  });
}

export interface FastImperialFallbackEvidence {
  readonly id: string;
  readonly subject: string;
  readonly condition: string;
  readonly dataBasis: string;
  readonly version: string;
  readonly sourceLabel: string;
  readonly participates: 'calculated' | 'reference-only';
  readonly uncalculatedReason?: string;
}

/** 为逐国核对表中 37 个非亮点文明生成完整可核查依据（零裸数字 ID，issue 2661 R1 P1-4）。 */
export function buildFastImperialRowEvidence(row: FastImperialMatrix56Row, core: Core, trees: Trees): FastImperialFallbackEvidence {
  const ageUp = computeAgeUpLedger(row.civEn);
  const prereq = computePrereqWoodLedger(row.civEn, core, trees);
  const chem = computeChemAndGoldLedger(row.civEn, core, trees, ageUp);
  const hasAnyGp = row.hasHc || row.hasBbc;
  const ageText = `三时代升代 ${Math.round(ageUp.totalFood)} 食 + ${Math.round(ageUp.totalGold)} 金（${ageUp.totalResearchSec.toFixed(1)} 秒）`;
  const woodText = `前置木税 ${Math.round(prereq.effectiveWood)} 木`;
  if (!hasAnyGp) {
    return {
      id: `fi-56:${row.civEn}`,
      subject: `${row.civZh}直帝升代门槛`,
      condition: '帝王时代科技树无火枪手与手推炮',
      dataBasis: `${ageText}；${woodText}。非火药直帝变体，不推算火药队列与到墙时刻。`,
      version: 'DE Update 188329',
      sourceLabel: '科技树与升代数据',
      participates: 'reference-only',
      uncalculatedReason: '非火药直帝变体，无火枪手和手推炮队列。',
    };
  }
  const chemGold = chem.isFree ? 0 : (chem.cost?.Gold ?? 0);
  const gunText = row.hasHc && row.hasBbc ? '双火药完备' : row.hasHc ? '仅火枪手（无手推炮）' : '仅手推炮（无火枪手）';
  const seText = row.hasBbc ? (row.hasSe ? '，可研攻城技师' : '，无攻城技师') : '';
  const chemText = chem.isFree ? '化学免费' : `化学 ${chemGold} 金 · 等待 ${chem.waitAfterImpSec.toFixed(1)} 秒`;
  return {
    id: `fi-56:${row.civEn}`,
    subject: `${row.civZh}火药准入与推进参数`,
    condition: `帝王时代科技树准入与基础面板（${gunText}${seText}）`,
    dataBasis: `${ageText}；${woodText}；${chemText}；${row.cols[2]}。`,
    version: 'DE Update 188329',
    sourceLabel: '科技树与基础面板',
    participates: 'calculated',
  };
}

export {
  buildFastImperialGoldCurve,
  type FastImperialGoldCurve,
  type FastImperialGoldCurvePoint,
} from './strategyArenaFastImperialCurve';
