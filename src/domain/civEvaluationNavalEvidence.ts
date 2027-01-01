/** Naval combat axis evidence assembly, champion-rank formatting, gap detection, and deduplicated unmodeled mechanics completion. */
import { militaryTechAge } from './availabilityAge';
import { pushUnique } from './civEvaluationEcoResilience';
import { collectBranchUniqueTechBonuses } from './civEvaluationMilitaryEvidence';
import { matchesNavalAxisBonus, NAVAL_REGIONAL_UNIT_IDS, NAVAL_UNIQUE_UNIT_IDS, navalUnitDisplayName } from './civEvaluationNavalPool';
import type { ArmyResearchLite, CivEvalContext, EvalAge, NavalCombatAxisKey, NavalEvidenceLine } from './civEvaluationTypes';
import { modeledFullProjectiles, type FighterSecondaryVolley } from './duelFighter';
import { fmtTrim } from './shared/formatNumbers';
import type { Civ, Unit } from './types';
import type { UnitCivRankMissingTech, UnitCivRankResult, UnitCivRankRow } from './unitCivRank';

export interface NavalEvalUnitRow {
  unit: Unit; row: UnitCivRankRow; rankResult: UnitCivRankResult; missingTechs: UnitCivRankMissingTech[];
  effectiveMissingCount: number; unmodeledPills: string[]; power: number; secondaryVolley?: FighterSecondaryVolley;
}
export interface NavalBranchEval { branchId: string; branchZh: string; core: boolean; bestUnit: NavalEvalUnitRow; branchScore: number; upgradeCompleteness: number }

const fmtStat = (v: number): string => (Number.isInteger(v) ? String(v) : fmtTrim(v, 2));

function champTag(values: readonly number[], own: number, dir: 'desc' | 'asc'): string {
  const n = values.length;
  if (n < 3) return '';
  const best = dir === 'desc' ? Math.max(...values) : Math.min(...values);
  if (Math.abs(own - best) > 1e-6) return '';
  return values.filter((v) => Math.abs(v - best) <= 1e-6).length <= Math.max(1, Math.min(3, Math.floor(n / 4))) ? ` 全站 #1/${n}` : '';
}

export function formatNavalUnitLine(axis: NavalCombatAxisKey, ev: NavalEvalUnitRow): NavalEvidenceLine {
  const { unit, row, rankResult, missingTechs } = ev;
  const rows = rankResult.rows;
  const parts: string[] = [`${fmtStat(row.hp)} HP${champTag(rows.map((r) => r.hp), row.hp, 'desc')}`];
  if (axis === 'fire' && row.dps !== null) parts.push(`裸 ${row.dps.toFixed(2)} DPS${champTag(rows.map((r) => r.dps ?? 0), row.dps, 'desc')}`);
  else if (row.atk !== null) {
    parts.push(`${fmtStat(row.atk)} 攻${champTag(rows.map((r) => r.atk ?? 0), row.atk, 'desc')}`);
    const projectiles = modeledFullProjectiles(unit);
    if (projectiles > 1) parts.push(`每轮 ×${projectiles}`);
    else if (ev.secondaryVolley && ev.secondaryVolley.count > 0) parts.push(`主弹 +${ev.secondaryVolley.count} 副弹`);
  }
  if (axis === 'demo' && unit.blast > 0) parts.push(`${fmtStat(unit.blast)} 格溅射`);
  else if ((row.rng ?? 0) > 1) parts.push(`${fmtStat(row.rng!)} 射程${champTag(rows.map((r) => r.rng ?? 0), row.rng!, 'desc')}`);
  parts.push(`${Math.round(row.ma)}/${Math.round(row.pa)} 甲`, `${fmtStat(row.totalCost)} 总价${champTag(rows.map((r) => r.totalCost), row.totalCost, 'asc')}`);
  return {
    id: unit.id, zh: navalUnitDisplayName(unit),
    summary: `${parts.join(' / ')}（${missingTechs.length ? `缺${missingTechs.map((t) => t.zh).join('、')}` : '满科技'}）`,
    ...(NAVAL_UNIQUE_UNIT_IDS.has(unit.id) ? { unique: true } : {}), ...(NAVAL_REGIONAL_UNIT_IDS.has(unit.id) ? { regional: true } : {}),
  };
}

const NAVAL_UNMODELED_SPECS: readonly { axis: NavalCombatAxisKey; techId: number; requireCiv?: boolean; unitId?: number; keyword: string; desc: string }[] = [
  { axis: 'fire', techId: 909, keyword: '虹吸管', desc: '虹吸管（充能强化火焰喷射，未折算入常规 DPS）' },
  { axis: 'fire', techId: 910, keyword: '燃烧弹', desc: '燃烧弹（爆炸与附加火焰效果，未折算入单标量）' },
  { axis: 'demo', techId: 922, requireCiv: true, keyword: '奇里乞亚舰队', desc: '奇里乞亚舰队（爆破船爆炸半径 +20%，未折算入单标量）' },
  { axis: 'demo', techId: 1080, requireCiv: true, keyword: '赤壁战术', desc: '赤壁战术（爆破船对船只和建筑造成火焰伤害，未折算入单标量）' },
  { axis: 'siege_ship', techId: 464, requireCiv: true, unitId: 1795, keyword: '希腊之火', desc: '希腊之火（德罗蒙战舰溅射半径 +0.2，未折算入单标量）' },
];

export function buildNavalCombatBonusesAndUnmodeled(
  ctx: CivEvalContext, axis: NavalCombatAxisKey, civ: Civ, age: EvalAge, st: Readonly<Record<string, number>>,
  topBranches: readonly NavalBranchEval[], techCostMultiplierFn: (armyResearch: ArmyResearchLite, civEn: string, techId: number, age?: EvalAge) => number,
): { bonuses: string[]; unmodeled: string[] } {
  const bonuses: string[] = [], unmodeled: string[] = [];
  const presentUnitIds = new Set(topBranches.map((b) => b.bestUnit.unit.id));
  for (const line of civ.bon) {
    if (matchesNavalAxisBonus(axis, line, { age, presentUnitIds }) && bonuses.length < 3) pushUnique(bonuses, line);
  }
  collectBranchUniqueTechBonuses(ctx, civ.en, topBranches, (s) => pushUnique(bonuses, s));
  if (axis === 'siege_ship') {
    const mult376 = techCostMultiplierFn(ctx.armyResearch, civ.en, 376, age);
    if (mult376 < 0.99 && topBranches.some((b) => b.bestUnit.unit.id === 691)) pushUnique(bonuses, `精锐炮舰升级费用 -${Math.round((1 - mult376) * 100)}%`);
    const t377 = ctx.core.techById[377];
    if (st['t377'] === 1 && t377 && militaryTechAge(civ.en, 377, t377.age) <= age) pushUnique(bonuses, '已拥有攻城技师（射程 +1 / 对建筑伤害 +20%）');
  }
  const disabled = Object.hasOwn(ctx.armyResearch.civs, civ.en) ? ctx.armyResearch.civs[civ.en]?.disabled : undefined;
  const hasKw = (kw: string) => unmodeled.some((u) => u.includes(kw));
  for (const { bestUnit: ev } of topBranches) {
    const name = navalUnitDisplayName(ev.unit);
    const pills = axis === 'demo' ? ev.unmodeledPills.filter((p) => p !== '固有溅射伤害') : ev.unmodeledPills;
    if (pills.length) pushUnique(unmodeled, `${name}：${pills.join('、')}`);
    for (const s of NAVAL_UNMODELED_SPECS) {
      if (s.axis !== axis || (s.unitId !== undefined && ev.unit.id !== s.unitId) || st['t' + s.techId] !== 1 || disabled?.includes(s.techId) || hasKw(s.keyword)) continue;
      const t = ctx.core.techById[s.techId];
      if (t && (!s.requireCiv || t.civs.includes(civ.en)) && militaryTechAge(civ.en, s.techId, t.age) <= age) pushUnique(unmodeled, `${name}：${s.desc}`);
    }
    if (axis === 'siege_ship' && (ev.unit.id === 420 || ev.unit.id === 691) && !hasKw('准确度') && !hasKw('弹丸追踪')) {
      const bonAcc = civ.bon.find((line) => /炮舰.*准确度/.test(line));
      if (bonAcc) pushUnique(unmodeled, `${name}：${bonAcc}（未折算入单标量）`);
    }
  }
  return { bonuses: bonuses.slice(0, 5), unmodeled: unmodeled.slice(0, 4) };
}

export function buildNavalCombatGaps(
  axis: NavalCombatAxisKey, age: EvalAge, umap: ReadonlyMap<number, NavalEvalUnitRow>, st: Readonly<Record<string, number>>, topBranches: readonly NavalBranchEval[],
): string[] {
  const gaps: string[] = [];
  const add = (s: string) => pushUnique(gaps, s);
  if (age === 4) {
    if (axis === 'galley' && !umap.has(442)) add('缺大型战舰');
    if (axis === 'fire' && !umap.has(532) && !umap.has(1302)) add('缺快速喷火船');
    if (axis === 'hulk' && !umap.has(2628)) add('缺大帆船');
    if (axis === 'demo' && !umap.has(528)) add('缺重型爆破船');
    if (axis === 'siege_ship' && umap.has(420) && !umap.has(691)) add('缺精锐炮舰');
  }
  for (const b of topBranches.slice(0, 2)) for (const mt of b.bestUnit.missingTechs) if (gaps.length < 5) add(`缺${mt.zh}`);
  if (axis === 'galley' || axis === 'fire' || axis === 'hulk') {
    if (age >= 3 && st['t908'] !== 1) add('缺鱼鳞式建造法');
    if (age === 4 && st['t907'] !== 1) add('缺外板平接船体');
  }
  return gaps.slice(0, 5);
}
