/** 混编本方失效科技与条件错误的去重分类。定向移除只处理不再适用于任何对象的已知科技。 */
import { militaryTechAge } from '../../../domain/availabilityAge';
import type { MixedSideInput } from '../../../domain/mixedDuelParams';
import { prereqChain } from '../../../domain/prereq';
import { AGE_ZH } from '../../../domain/ratings';
import type { Core } from '../../../data';
import type { MixedFieldError, MixedSideView } from './mixedDuel';

export type MixedTechIssueKind = 'inapplicable' | 'missing-prereq' | 'over-age' | 'duplicate' | 'unknown';

export interface MixedTechIssue {
  readonly kind: MixedTechIssueKind;
  readonly raw: string;
  readonly id: number | null;
  readonly zh: string;
  readonly message: string;
  readonly occurrenceIndex: number;
  readonly missingPrereqZh?: string;
  readonly dependentZh?: readonly string[];
}

export interface MixedTechIssueAnalysis {
  readonly hasObjects: boolean;
  readonly inapplicable: readonly MixedTechIssue[];
  readonly conditional: readonly MixedTechIssue[];
  readonly selectedUniqueCount: number;
}

const positiveId = (raw: string): number | null => (/^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null);

/** 完全空侧暂缓科技纠错；有任何行或建筑槽即按此刻对象重查。 */
export function analyzeMixedTechIssues(core: Core, input: MixedSideInput, view: MixedSideView): MixedTechIssueAnalysis {
  const hasObjects = input.rows.length > 0 || Boolean(input.buildings?.length);
  const selectedUniqueCount = new Set(input.techs.filter(Boolean)).size;
  if (!hasObjects) return { hasObjects, inapplicable: [], conditional: [], selectedUniqueCount };
  const candidates = new Set(view.techs.map((option) => option.t.id));
  const selectedNums = new Set(input.techs.map(positiveId).filter((id): id is number => id !== null));
  const seen = new Set<number>();
  const inapplicable: MixedTechIssue[] = [];
  const conditional: MixedTechIssue[] = [];
  const age = /^[1-4]$/.test(input.age) ? Number(input.age) : 4;
  input.techs.forEach((raw, occurrenceIndex) => {
    const id = positiveId(raw);
    if (id === null || !core.techById[id]) {
      if (!conditional.some((item) => item.raw === raw && item.kind === 'unknown')) {
        conditional.push({
          kind: 'unknown',
          raw,
          id,
          zh: '未知科技',
          message: id === null && raw === '' ? '未知科技（空值）' : `未知科技（编号 ${raw || '空值'}）`,
          occurrenceIndex,
        });
      }
      return;
    }
    const tech = core.techById[id]!;
    if (seen.has(id)) {
      if (!conditional.some((item) => item.id === id && item.kind === 'duplicate')) {
        conditional.push({ kind: 'duplicate', raw, id, zh: tech.zh, message: `${tech.zh}重复选择`, occurrenceIndex });
      }
      return;
    }
    seen.add(id);
    if (!candidates.has(id)) {
      inapplicable.push({ kind: 'inapplicable', raw, id, zh: tech.zh, message: `${tech.zh}不再适用于本方当前对象`, occurrenceIndex });
      return;
    }
    const requiredAge = militaryTechAge(input.civ, id, tech.age);
    if (requiredAge > age) {
      conditional.push({ kind: 'over-age', raw, id, zh: tech.zh, message: `${tech.zh}需要${AGE_ZH[requiredAge] ?? `${requiredAge} 时代`}`, occurrenceIndex });
      return;
    }
    const missing = prereqChain(tech, core.techById).find((pre) => !selectedNums.has(pre.id));
    if (missing) {
      conditional.push({ kind: 'missing-prereq', raw, id, zh: tech.zh, message: `${tech.zh}缺少${missing.zh}`, occurrenceIndex, missingPrereqZh: missing.zh });
    }
  });
  const selectedIds = [...new Set(input.techs.map(positiveId).filter((id): id is number => id !== null && Boolean(core.techById[id])))];
  const dependentZh = (id: number | null) => {
    if (id === null) return [];
    return selectedIds
      .filter((other) => other !== id)
      .filter((other) => prereqChain(core.techById[other]!, core.techById).some((pre) => pre.id === id))
      .map((other) => core.techById[other]!.zh);
  };
  const enrich = (item: MixedTechIssue): MixedTechIssue => ({ ...item, dependentZh: dependentZh(item.id) });
  return { hasObjects, inapplicable: inapplicable.map(enrich), conditional: conditional.map(enrich), selectedUniqueCount };
}

const countValues = (values: readonly string[]) => {
  const counts = new Map<string, number>();
  values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));
  return counts;
};

/** 记录最近一次足以解释科技失效的野战行/建筑/驻军对象变更；无法确定时返回 null。 */
export function mixedObjectChangeHint(core: Core, prev: MixedSideInput, next: MixedSideInput): string | null {
  const prevRows = countValues(prev.rows.map((row) => row.uid));
  const nextRows = countValues(next.rows.map((row) => row.uid));
  for (let index = 0; index < prev.rows.length; index++) {
    const uid = prev.rows[index]?.uid ?? '';
    if (!uid || (nextRows.get(uid) ?? 0) >= (prevRows.get(uid) ?? 0)) continue;
    const zh = core.unitById[Number(uid)]?.zh ?? '原单位';
    return `原第 ${index + 1} 行「${zh}」${next.rows.length < prev.rows.length ? '已移除' : '已更换'}。`;
  }
  const prevBuildings = countValues((prev.buildings ?? []).map((building) => building.bid));
  const nextBuildings = countValues((next.buildings ?? []).map((building) => building.bid));
  for (const [bid, count] of prevBuildings) {
    if ((nextBuildings.get(bid) ?? 0) < count) {
      const zh = core.buildingById[Number(bid)]?.zh ?? '原防御建筑';
      return `原防御建筑「${zh}」已移除。`;
    }
  }
  const garrisons = (input: MixedSideInput) => (input.buildings ?? []).flatMap((building) => (building.garrison ?? []).map((group) => group.uid));
  const prevGarrison = countValues(garrisons(prev));
  const nextGarrison = countValues(garrisons(next));
  for (const [uid, count] of prevGarrison) {
    if ((nextGarrison.get(uid) ?? 0) < count) {
      const zh = core.unitById[Number(uid)]?.zh ?? '原驻军单位';
      return `原驻军「${zh}」已移除或减少。`;
    }
  }
  return null;
}

/** 只移除指定失效科技本身；同一种科技的重复占位一并去掉，但不级联后继。 */
export function removeMixedTechOccurrence(techs: readonly string[], item: MixedTechIssue): string[] {
  if (item.kind === 'duplicate' || item.kind === 'unknown') return techs.filter((_, index) => index !== item.occurrenceIndex);
  if (item.id === null) return [...techs];
  return techs.filter((raw) => positiveId(raw) !== item.id);
}

export function removeMixedInapplicableTechs(techs: readonly string[], items: readonly MixedTechIssue[]): string[] {
  const ids = new Set(items.map((item) => item.id).filter((id): id is number => id !== null));
  return techs.filter((raw) => {
    const id = positiveId(raw);
    return id === null || !ids.has(id);
  });
}

/** 汇总层把逐条 techs 字段错误换成每方一条可定位修正入口；其他字段错误原样保留。 */
export function aggregateMixedTechFieldErrors(side: 'a' | 'b', errors: readonly MixedFieldError[], analysis: MixedTechIssueAnalysis): MixedFieldError[] {
  const prefix = `mix-${side}-techs`;
  const out = errors.filter((error) => error.field !== prefix);
  const label = side.toUpperCase();
  if (analysis.inapplicable.length) {
    out.push({ field: `mix-${side}-invalid-tech-summary`, message: `${label} 方有 ${analysis.inapplicable.length} 项科技不再适用，查看并修正` });
  }
  if (analysis.conditional.length) {
    out.push({ field: `mix-${side}-tech-conditions-summary`, message: `${label} 方有 ${analysis.conditional.length} 项科技条件待核对，查看并修正` });
  }
  return out;
}
