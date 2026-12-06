/**
 * 沙盘导出至单位 PK 的 C4 同龄标杆对手、对手可战单位目录、Generic 文明兼容校验与 frontline-v2 默认行序（issue 1959）。
 * 纯函数，零 React、零 features/、零静态 CORE / eco.ts 依赖。
 */
import { civByEn, type Core } from '../data';
import { militaryTechAge } from './availabilityAge';
import { contactFighterError } from './contactValidate';
import { isDuelExcludedUnit } from './duelBudget';
import { fighterFrom } from './duelFighter';
import { applicableTrainingTechs } from './duelTrainingCost';
import { keepsScopedUnmodeledTech } from './duelUnmodeledEco';
import { prereqChain } from './prereq';
import type { BenchmarkOpponentPreset, CivSnapshotSupportResult, FrontlineRowSortable, SandboxDuelAge } from './sandboxDuelTypes';
import { NON_COMBAT_ECO_UNIT_IDS, VILLAGER_FORM_UNIT_IDS } from './sandboxSnapshot';
import { baseStats, civStatus, makeSimContext, simTechs, type SimContext } from './simulator';
import type { Trees, Unit } from './types';
import { unitAvailable } from './unitAvailability';

interface RawBenchmarkSpec {
  readonly id: string;
  readonly age: SandboxDuelAge;
  readonly civ: string;
  readonly unitId: number;
  readonly qty: number;
}

const BENCHMARK_SPECS: Readonly<Record<SandboxDuelAge, readonly RawBenchmarkSpec[]>> = {
  1: [
    { id: 'dark-militia-3', age: 1, civ: 'Franks', unitId: 74, qty: 3 },
    { id: 'dark-militia-5', age: 1, civ: 'Aztecs', unitId: 74, qty: 5 },
    { id: 'dark-militia-4', age: 1, civ: 'Japanese', unitId: 74, qty: 4 },
  ],
  2: [
    { id: 'feudal-scouts-4', age: 2, civ: 'Magyars', unitId: 448, qty: 4 },
    { id: 'feudal-archers-6', age: 2, civ: 'Britons', unitId: 4, qty: 6 },
    { id: 'feudal-spears-4', age: 2, civ: 'Japanese', unitId: 93, qty: 4 },
  ],
  3: [
    { id: 'castle-knights-6', age: 3, civ: 'Franks', unitId: 38, qty: 6 },
    { id: 'castle-xbows-10', age: 3, civ: 'Britons', unitId: 24, qty: 10 },
    { id: 'castle-pikes-8', age: 3, civ: 'Japanese', unitId: 358, qty: 8 },
  ],
  4: [
    { id: 'imp-paladins-15', age: 4, civ: 'Franks', unitId: 569, qty: 15 },
    { id: 'imp-arbs-25', age: 4, civ: 'Britons', unitId: 492, qty: 25 },
    { id: 'imp-halbs-20', age: 4, civ: 'Japanese', unitId: 359, qty: 20 },
  ],
};

/**
 * 计算指定文明、时代、单位下「常规攻防」显式军事科技 ID（数值生效 + 非独特科技 + 前置齐全 + 时代 <= age，升序去重，绝不返回 'c'/'f'）。
 */
export function computeStandardOpponentTechIds(
  simCtx: SimContext,
  core: Pick<Core, 'unitById' | 'techById'>,
  trees: Trees,
  civ: string,
  age: SandboxDuelAge,
  unitId: number,
): number[] {
  const unit = core.unitById[unitId];
  if (!unit || !civByEn(civ) || !trees.t[civ]) return [];
  if (!unitAvailable({ core, trees }, civ, unit.id, age)) return [];

  const status = civStatus(trees, civ);
  const avail = simTechs(simCtx, unit, civ);
  const costs = applicableTrainingTechs(simCtx, unit, civ, age);

  // 同步收集接收端 mixedDuel.ts 同源候选集，供前置闭环校验保证 0 报错
  const allCandidateIds = new Set<number>();
  const kept = new Set<number>();

  for (const item of avail) {
    if (status['t' + item.t.id] !== 1) continue;
    const isScopedOk = item.ef !== null || keepsScopedUnmodeledTech(item.t, civ, unit.id, unit.chargeType ?? 0, unit.cls);
    if (!isScopedOk) continue;
    allCandidateIds.add(item.t.id);
    if (item.ef !== null && item.t.type !== 'UniqueTech' && militaryTechAge(civ, item.t.id, item.t.age) <= age) {
      kept.add(item.t.id);
    }
  }
  for (const item of costs) {
    if (status['t' + item.tech.id] === 1) {
      allCandidateIds.add(item.tech.id);
    }
  }

  // 不动点前置闭合裁剪，确保不含缺少前置的科技（与 resolveMixedSide 100% 同源）
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of [...kept]) {
      const tech = core.techById[id];
      if (!tech) {
        kept.delete(id);
        changed = true;
        continue;
      }
      const missingPre = prereqChain(tech, core.techById).some((pre) => allCandidateIds.has(pre.id) && !kept.has(pre.id));
      if (missingPre) {
        kept.delete(id);
        changed = true;
      }
    }
  }

  return [...kept].sort((a, b) => a - b);
}

/** 按我方已到达时代动态生成 3 组同龄标杆对手预设（运行时派生显式科技 ID，绝无硬编码）。 */
export function getBenchmarkOpponentsForAge(
  age: SandboxDuelAge,
  ctx: { readonly core: Pick<Core, 'units' | 'unitById' | 'techs' | 'techById'>; readonly trees: Trees; readonly simCtx?: SimContext },
): readonly BenchmarkOpponentPreset[] {
  const simCtx = ctx.simCtx ?? makeSimContext(ctx.core.techs, ctx.trees);
  return BENCHMARK_SPECS[age].map((spec) => {
    const unit = ctx.core.unitById[spec.unitId];
    const unitZh = unit?.zh ?? `单位 ${spec.unitId}`;
    return {
      id: spec.id,
      age: spec.age,
      labelZh: `${spec.qty} ${unitZh}`,
      civ: spec.civ,
      unitId: spec.unitId,
      qty: spec.qty,
      standardTechIds: computeStandardOpponentTechIds(simCtx, ctx.core, ctx.trees, spec.civ, spec.age, spec.unitId),
    };
  });
}

/** 返回某时代默认单方案对手配置（取同龄第 1 组预设，默认 withStandardTechs = true；供 Modal useState 惰性初始化防首帧红框）。 */
export function defaultOpponentForAge(
  age: SandboxDuelAge,
  ctx: { readonly core: Pick<Core, 'units' | 'unitById' | 'techs' | 'techById'>; readonly trees: Trees; readonly simCtx?: SimContext },
): {
  readonly presetId: string;
  readonly civ: string;
  readonly age: SandboxDuelAge;
  readonly unitId: number;
  readonly qty: number;
  readonly withStandardTechs: boolean;
} {
  const first = getBenchmarkOpponentsForAge(age, ctx)[0]!;
  return {
    presetId: first.id,
    civ: first.civ,
    age: first.age,
    unitId: first.unitId,
    qty: first.qty,
    withStandardTechs: true,
  };
}

/** 列出指定文明与时代下所有可在单位 PK 中正常参战的目录军事单位（排除村民/经济/1260/无普攻/自爆，满足 unitAvailable）。 */
export function listOpponentCombatUnits(core: Pick<Core, 'units' | 'unitById'>, trees: Trees, civ: string, age: SandboxDuelAge): Unit[] {
  if (!civByEn(civ) || !trees.t[civ]) return [];
  const out: Unit[] = [];
  for (let i = 0; i < core.units.length; i++) {
    const u = core.units[i]!;
    if (VILLAGER_FORM_UNIT_IDS.has(u.id) || NON_COMBAT_ECO_UNIT_IDS.has(u.id) || isDuelExcludedUnit(u.id)) continue;
    if (!unitAvailable({ core, trees }, civ, u.id, age)) continue;
    if (contactFighterError(fighterFrom(u, baseStats(u))) !== null) continue;
    out.push(u);
  }
  return out;
}

/** 判断候选具体文明在指定时代是否支持快照中的全部可战兵种（供 Generic CivPicker.isEnabled 与 disabledNoteFor 使用）。 */
export function civSupportsSnapshotUnits(
  core: Pick<Core, 'unitById'>,
  trees: Trees,
  civ: string,
  unitIds: readonly number[],
  age: SandboxDuelAge,
): CivSnapshotSupportResult {
  if (!civByEn(civ) || !trees.t[civ]) {
    return { supported: false, missingUnitIds: [...unitIds], missingUnitNames: [], reasonZh: '文明无效' };
  }
  const missingUnitIds: number[] = [];
  const missingUnitNames: string[] = [];
  const seen = new Set<number>();
  for (const uid of unitIds) {
    if (seen.has(uid)) continue;
    seen.add(uid);
    if (!unitAvailable({ core, trees }, civ, uid, age)) {
      missingUnitIds.push(uid);
      missingUnitNames.push(core.unitById[uid]?.zh ?? `单位 ${uid}`);
    }
  }
  if (!missingUnitIds.length) {
    return { supported: true, missingUnitIds: [], missingUnitNames: [] };
  }
  return {
    supported: false,
    missingUnitIds,
    missingUnitNames,
    reasonZh: `缺少：${missingUnitNames.join('、')}`,
  };
}

/**
 * 按 frontline-v2 受击序确定性排布默认行序：
 * 近战（rng <= 1）在前、远程（rng > 1）在后，同类按射程升序、血量降序、行总有效造价降序、unitId 升序。
 */
export function defaultFrontlineRowOrder<T extends FrontlineRowSortable>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    const rangedA = a.unit.rng > 1 ? 1 : 0;
    const rangedB = b.unit.rng > 1 ? 1 : 0;
    if (rangedA !== rangedB) return rangedA - rangedB;
    if (a.unit.rng !== b.unit.rng) return a.unit.rng - b.unit.rng;
    if (a.unit.hp !== b.unit.hp) return b.unit.hp - a.unit.hp;
    if (a.totalEffectiveCost !== b.totalEffectiveCost) return b.totalEffectiveCost - a.totalEffectiveCost;
    return a.unit.id - b.unit.id;
  });
}
