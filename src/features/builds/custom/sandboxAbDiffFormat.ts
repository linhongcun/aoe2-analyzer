/**
 * 沙盘 A/B 输入差分格式化与相等比较纯辅助函数（从 sandboxAbDiff.ts 拆分以保单文件 < 500 行，issue 1955）。
 * 零 React 依赖。
 */
import { civByEn } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { formatMapEnvLabel } from '../../../domain/buildMapEnv';
import type { CustomBuildOverrides, CustomMarketGoal, CustomPhase, FeudalTransitionGoal } from '../../../domain/customBuildPlanner';
import type { CustomBuildDraft, MilestoneGoalRow, ProductionGoalRow } from './customBuildCodec';
import type { CustomPlannerDataContext } from './customBuildCatalog';
import { supportsMapHerdChoice } from './customBuildHerdCodec';

export const LOOM_ZH: Record<CustomBuildDraft['loom'], string> = { none: '不开', dark: '黑暗末期', feudal: '封建' };
export const HERD_ZH = { sheep: '8 羊', cow: '7 牛' } as const;

const OVERRIDE_SCALAR_LABELS: readonly (readonly [keyof Omit<CustomBuildOverrides, 'phaseSplits'>, string, string])[] = [
  ['feudalClickVils', '点封建村民数', '民'],
  ['feudalAddedVils', '封建补民数', '民'],
  ['castleAddedVils', '城堡补民数', '民'],
  ['stoneStartVil', '采石起始民', '民'],
  ['goldStartVil', '采金起始民', '民'],
  ['heavyBuilders', '重型建筑施工人数', '人'],
];
const PHASES: readonly CustomPhase[] = ['dark', 'feudal', 'castle', 'imperial'];
const PHASE_ZH: Record<CustomPhase, string> = { dark: '黑暗', feudal: '封建', castle: '城堡', imperial: '帝王' };

export const civZh = (en: string) => (en === 'Generic' ? '通用文明' : (civByEn(en)?.zh ?? en));
export const boZh = (id: string) => buildOrders.find((b) => b.id === id)?.name.zh ?? id;
export const buildingZh = (ctx: CustomPlannerDataContext, id: number) => ctx.core.buildingById[id]?.zh ?? `建筑 ${id}`;
export const unitZh = (ctx: CustomPlannerDataContext, id: number) => ctx.core.unitById[id]?.zh ?? `单位 ${id}`;
export const techZh = (ctx: CustomPlannerDataContext, id: number) => ctx.core.techById[id]?.zh ?? `科技 ${id}`;

export function fmtMapEnv(mapId: string | null, tier: CustomBuildDraft['tier'], herd?: CustomBuildDraft['herd']): string {
  const base = formatMapEnvLabel(mapId, tier);
  if (mapId && herd && supportsMapHerdChoice(mapId) && herd === 'cow') {
    return `${base} · ${HERD_ZH[herd]}`;
  }
  return base;
}

export function fmtEcoTechs(ctx: CustomPlannerDataContext, ids: readonly number[]): string {
  if (!ids.length) return '无';
  return [...ids]
    .sort((a, b) => a - b)
    .map((id) => techZh(ctx, id))
    .join('、');
}

export function fmtBuildings(ctx: CustomPlannerDataContext, rows: readonly MilestoneGoalRow[]): string {
  if (!rows.length) return '无';
  return [...rows]
    .sort((a, b) => a.buildingId - b.buildingId)
    .map((r) => `${r.count} ${buildingZh(ctx, r.buildingId)}`)
    .join('、');
}

export function fmtMilitary(ctx: CustomPlannerDataContext, rows: readonly ProductionGoalRow[]): string {
  if (!rows.length) return '无';
  return rows.map((r) => `${r.count} ${buildingZh(ctx, r.buildingId)} ${unitZh(ctx, r.unitId)}`).join('、');
}

export function fmtFeudalTransition(ctx: CustomPlannerDataContext, ft: FeudalTransitionGoal | null): string {
  if (!ft) return '无';
  return `${ft.buildingCount} ${buildingZh(ctx, ft.buildingId)} ${ft.count} ${unitZh(ctx, ft.unitId)}`;
}

export function fmtMarket(m: CustomMarketGoal): string {
  if (m.strategy === 'none') return '不使用市场';
  if (m.strategy === 'buy-stone-castle') return `用金买石拍堡 ${m.buyStoneLots ?? 2} 手`;
  if (m.strategy === 'sell-stone-fast-castle') {
    const s = m.sellStoneLots ?? 2;
    const f = m.buyFoodLots ?? 0;
    return f > 0 ? `卖初始石 ${s} 手 + 买食 ${f} 手` : `卖初始石抢升城 ${s} 手`;
  }
  return `自定义 ${m.orders?.length ?? 0} 项`;
}

export const sameNumArr = (a: readonly number[], b: readonly number[]) => {
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  return sa.length === sb.length && sa.every((v, i) => v === sb[i]);
};

export const sameBuildings = (a: readonly MilestoneGoalRow[], b: readonly MilestoneGoalRow[]) => {
  const sa = [...a].sort((x, y) => x.buildingId - y.buildingId);
  const sb = [...b].sort((x, y) => x.buildingId - y.buildingId);
  return sa.length === sb.length && sa.every((v, i) => v.buildingId === sb[i]!.buildingId && v.count === sb[i]!.count);
};

export const sameMilitary = (a: readonly ProductionGoalRow[], b: readonly ProductionGoalRow[]) =>
  a.length === b.length && a.every((v, i) => v.unitId === b[i]!.unitId && v.buildingId === b[i]!.buildingId && v.count === b[i]!.count);

export const sameFt = (a: FeudalTransitionGoal | null, b: FeudalTransitionGoal | null) => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.unitId === b.unitId && a.buildingId === b.buildingId && a.buildingCount === b.buildingCount && a.count === b.count;
};

export const sameMarket = (a: CustomMarketGoal, b: CustomMarketGoal) => JSON.stringify(a) === JSON.stringify(b);

function fmtPhaseSplit(split: { food?: number; wood?: number; gold?: number; stone?: number } | undefined): string {
  if (!split) return '自动';
  return `${split.food ?? 0}/${split.wood ?? 0}/${split.gold ?? 0}/${split.stone ?? 0}`;
}

export function diffOverrides(a: CustomBuildOverrides, b: CustomBuildOverrides): { labelZh: string; valueA: string; valueB: string } | null {
  const changed: { label: string; va: string; vb: string }[] = [];
  for (const [key, label, unit] of OVERRIDE_SCALAR_LABELS) {
    if (a[key] !== b[key]) {
      changed.push({
        label,
        va: a[key] === undefined ? '引擎推荐' : `${a[key]} ${unit}`,
        vb: b[key] === undefined ? '引擎推荐' : `${b[key]} ${unit}`,
      });
    }
  }
  const splitChangedPhases: CustomPhase[] = [];
  for (const phase of PHASES) {
    const sa = a.phaseSplits?.[phase];
    const sb = b.phaseSplits?.[phase];
    if (JSON.stringify(sa ?? null) !== JSON.stringify(sb ?? null)) {
      splitChangedPhases.push(phase);
    }
  }
  if (splitChangedPhases.length > 0) {
    changed.push({
      label: '阶段分民微调',
      va: splitChangedPhases.map((p) => `${PHASE_ZH[p]} ${fmtPhaseSplit(a.phaseSplits?.[p])}`).join('；'),
      vb: splitChangedPhases.map((p) => `${PHASE_ZH[p]} ${fmtPhaseSplit(b.phaseSplits?.[p])}`).join('；'),
    });
  }
  if (changed.length === 0) return null;
  if (changed.length === 1) {
    return { labelZh: changed[0]!.label, valueA: changed[0]!.va, valueB: changed[0]!.vb };
  }
  return {
    labelZh: `手动微调（${changed.length} 项）`,
    valueA: changed.map((c) => `${c.label} ${c.va}`).join('；'),
    valueB: changed.map((c) => `${c.label} ${c.vb}`).join('；'),
  };
}
