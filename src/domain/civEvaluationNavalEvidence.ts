/**
 * Issue 1565: Naval combat axis evidence assembly, champion-rank formatting,
 * gap detection, and explicit deduplicated unmodeled mechanics completion
 * (covers 909/910/1080/922/464/Spanish bon[4] with 0 duplicates).
 */
import { militaryTechAge } from './availabilityAge';
import { NAVAL_AXIS_BONUS_RE, NAVAL_REGIONAL_UNIT_IDS, NAVAL_UNIQUE_UNIT_IDS, navalUnitDisplayName } from './civEvaluationNavalPool';
import type { ArmyResearchLite, CivEvalContext, EvalAge, NavalCombatAxisKey, NavalEvidenceLine } from './civEvaluationTypes';
import { modeledFullProjectiles } from './duelFighter';
import type { Civ, Unit } from './types';
import type { UnitCivRankMissingTech, UnitCivRankResult, UnitCivRankRow } from './unitCivRank';

export interface NavalEvalUnitRow {
  unit: Unit;
  row: UnitCivRankRow;
  rankResult: UnitCivRankResult;
  missingTechs: UnitCivRankMissingTech[];
  effectiveMissingCount: number;
  unmodeledPills: string[];
  power: number;
}

export interface NavalBranchEval {
  branchId: string;
  branchZh: string;
  core: boolean;
  bestUnit: NavalEvalUnitRow;
  branchScore: number;
  upgradeCompleteness: number;
}

const fmtStat = (v: number): string => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));

function isChampionRank(values: readonly number[], own: number, dir: 'desc' | 'asc'): boolean {
  const n = values.length;
  if (n < 3) return false;
  const best = dir === 'desc' ? Math.max(...values) : Math.min(...values);
  if (Math.abs(own - best) > 1e-6) return false;
  const tiedCount = values.filter((v) => Math.abs(v - best) <= 1e-6).length;
  return tiedCount <= Math.max(1, Math.min(3, Math.floor(n / 4)));
}

export function formatNavalUnitLine(axis: NavalCombatAxisKey, ev: NavalEvalUnitRow): NavalEvidenceLine {
  const { unit, row, rankResult, missingTechs } = ev;
  const total = rankResult.rows.length;
  const parts: string[] = [];

  const hpVals = rankResult.rows.map((r) => r.hp);
  const hpTag = isChampionRank(hpVals, row.hp, 'desc') ? ` 全站 #1/${total}` : '';
  parts.push(`${fmtStat(row.hp)} HP${hpTag}`);

  if (axis === 'fire' && row.dps !== null) {
    const dpsVals = rankResult.rows.map((r) => r.dps ?? 0);
    const dpsTag = isChampionRank(dpsVals, row.dps, 'desc') ? ` 全站 #1/${total}` : '';
    parts.push(`裸 ${row.dps.toFixed(2)} DPS${dpsTag}`);
  } else if (row.atk !== null) {
    const atkVals = rankResult.rows.map((r) => r.atk ?? 0);
    const atkTag = isChampionRank(atkVals, row.atk, 'desc') ? ` 全站 #1/${total}` : '';
    parts.push(`${fmtStat(row.atk)} 攻${atkTag}`);
    const projectiles = modeledFullProjectiles(unit);
    if (projectiles > 1) parts.push(`每轮 ×${projectiles}`);
  }

  if (axis === 'demo' && unit.blast > 0) {
    parts.push(`${fmtStat(unit.blast)} 格溅射`);
  } else if ((row.rng ?? 0) > 1) {
    const rng = row.rng ?? 0;
    const rngVals = rankResult.rows.map((r) => r.rng ?? 0);
    const rngTag = isChampionRank(rngVals, rng, 'desc') ? ` 全站 #1/${total}` : '';
    parts.push(`${fmtStat(rng)} 射程${rngTag}`);
  }

  parts.push(`${Math.round(row.ma)}/${Math.round(row.pa)} 甲`);

  const costVals = rankResult.rows.map((r) => r.totalCost);
  const costTag = isChampionRank(costVals, row.totalCost, 'asc') ? ` 全站 #1/${total}` : '';
  parts.push(`${fmtStat(row.totalCost)} 总价${costTag}`);

  const tail = missingTechs.length ? `缺${missingTechs.map((t) => t.zh).join('、')}` : '满科技';
  const line: NavalEvidenceLine = {
    id: unit.id,
    zh: navalUnitDisplayName(unit),
    summary: `${parts.join(' / ')}（${tail}）`,
  };
  if (NAVAL_UNIQUE_UNIT_IDS.has(unit.id)) line.unique = true;
  if (NAVAL_REGIONAL_UNIT_IDS.has(unit.id)) line.regional = true;
  return line;
}

export function buildNavalCombatBonusesAndUnmodeled(
  ctx: CivEvalContext,
  axis: NavalCombatAxisKey,
  civ: Civ,
  age: EvalAge,
  st: Readonly<Record<string, number>>,
  topBranches: readonly NavalBranchEval[],
  techCostMultiplierFn: (armyResearch: ArmyResearchLite, civEn: string, techId: number) => number,
): { bonuses: string[]; unmodeled: string[] } {
  const bonuses: string[] = [];
  const addB = (s: string) => {
    if (s && !bonuses.includes(s)) bonuses.push(s);
  };
  for (const line of civ.bon) {
    if (NAVAL_AXIS_BONUS_RE[axis].test(line) && bonuses.length < 3) addB(line);
  }
  const seenUt = new Set<number>();
  for (const b of topBranches) {
    for (const tid of [...b.bestUnit.row.selTechIds, ...b.bestUnit.row.activeUnmodeledTechIds]) {
      const t = ctx.core.techById[tid];
      if (t && t.type === 'UniqueTech' && t.civs.includes(civ.en) && !seenUt.has(t.id)) {
        seenUt.add(t.id);
        addB(`独特科技「${t.zh}」`);
      }
    }
  }
  if (axis === 'siege_ship') {
    const mult376 = techCostMultiplierFn(ctx.armyResearch, civ.en, 376);
    if (mult376 < 0.99 && topBranches.some((b) => b.bestUnit.unit.id === 691)) {
      addB(`精锐炮舰升级费用 -${Math.round((1 - mult376) * 100)}%`);
    }
    const t377 = ctx.core.techById[377];
    if (st['t377'] === 1 && t377 && militaryTechAge(civ.en, 377, t377.age) <= age) {
      addB('已拥有攻城技师（射程 +1 / 对建筑伤害 +20%）');
    }
  }

  const unmodeled: string[] = [];
  const addUnm = (s: string) => {
    if (s && !unmodeled.includes(s)) unmodeled.push(s);
  };
  const hasKeyword = (kw: string) => unmodeled.some((u) => u.includes(kw));

  for (const b of topBranches) {
    const ev = b.bestUnit;
    const name = navalUnitDisplayName(ev.unit);
    const pills = axis === 'demo' ? ev.unmodeledPills.filter((p) => p !== '固有溅射伤害') : ev.unmodeledPills;
    if (pills.length > 0) addUnm(`${name}：${pills.join('、')}`);

    if (axis === 'fire') {
      const t909 = ctx.core.techById[909];
      if (st['t909'] === 1 && t909 && militaryTechAge(civ.en, 909, t909.age) <= age && !hasKeyword('虹吸管')) {
        addUnm(`${name}：虹吸管（充能强化火焰喷射，未折算入常规 DPS）`);
      }
      const t910 = ctx.core.techById[910];
      if (st['t910'] === 1 && t910 && militaryTechAge(civ.en, 910, t910.age) <= age && !hasKeyword('燃烧弹')) {
        addUnm(`${name}：燃烧弹（爆炸与附加火焰效果，未折算入单标量）`);
      }
    }
    if (axis === 'demo') {
      const t922 = ctx.core.techById[922];
      if (st['t922'] === 1 && t922 && t922.civs.includes(civ.en) && militaryTechAge(civ.en, 922, t922.age) <= age && !hasKeyword('奇里乞亚舰队')) {
        addUnm(`${name}：奇里乞亚舰队（爆破船爆炸半径 +20%，未折算入单标量）`);
      }
      const t1080 = ctx.core.techById[1080];
      if (st['t1080'] === 1 && t1080 && t1080.civs.includes(civ.en) && militaryTechAge(civ.en, 1080, t1080.age) <= age && !hasKeyword('赤壁战术')) {
        addUnm(`${name}：赤壁战术（爆破船对船只和建筑造成火焰伤害，未折算入单标量）`);
      }
    }
    if (axis === 'siege_ship') {
      const t464 = ctx.core.techById[464];
      if (
        ev.unit.id === 1795 &&
        st['t464'] === 1 &&
        t464 &&
        t464.civs.includes(civ.en) &&
        militaryTechAge(civ.en, 464, t464.age) <= age &&
        !hasKeyword('希腊之火')
      ) {
        addUnm(`${name}：希腊之火（德罗蒙战舰溅射半径 +0.2，未折算入单标量）`);
      }
      const bonAcc = civ.bon.find((line) => /炮舰.*准确度/.test(line));
      if ((ev.unit.id === 420 || ev.unit.id === 691) && bonAcc && !hasKeyword('准确度')) {
        addUnm(`${name}：${bonAcc}（未折算入单标量）`);
      }
    }
  }
  return { bonuses: bonuses.slice(0, 5), unmodeled: unmodeled.slice(0, 4) };
}

export function buildNavalCombatGaps(
  axis: NavalCombatAxisKey,
  age: EvalAge,
  umap: ReadonlyMap<number, NavalEvalUnitRow>,
  st: Readonly<Record<string, number>>,
  topBranches: readonly NavalBranchEval[],
): string[] {
  const gaps: string[] = [];
  const add = (s: string) => {
    if (s && !gaps.includes(s)) gaps.push(s);
  };
  if (age === 4) {
    if (axis === 'galley' && !umap.has(442)) add('缺大型战舰');
    if (axis === 'fire' && !umap.has(532) && !umap.has(1302)) add('缺快速喷火船');
    if (axis === 'hulk' && !umap.has(2628)) add('缺大帆船');
    if (axis === 'demo' && !umap.has(528)) add('缺重型爆破船');
    if (axis === 'siege_ship' && umap.has(420) && !umap.has(691)) add('缺精锐炮舰');
  }
  for (const b of topBranches.slice(0, 2)) {
    for (const mt of b.bestUnit.missingTechs) {
      if (gaps.length < 5) add(`缺${mt.zh}`);
    }
  }
  if (age >= 3 && (axis === 'galley' || axis === 'fire' || axis === 'hulk') && st['t908'] !== 1) add('缺鱼鳞式建造法');
  if (age === 4 && (axis === 'galley' || axis === 'fire' || axis === 'hulk') && st['t907'] !== 1) add('缺外板平接船体');
  return gaps.slice(0, 5);
}
