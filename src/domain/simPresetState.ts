/** Pure preset state derivation shared by the standalone simulator and shared SimPanel. */
import { AGE_ZH } from './ratings';
import { allNumeric, presetUpTo, type SimTech } from './simulator';

export type SimPresetScope = 2 | 3 | 4;
export type SimPresetConfigKind = 'preset' | 'custom' | 'empty' | 'no-techs' | 'untrainable';

export const SIM_PRESET_SCOPES = [2, 3, 4] as const satisfies readonly SimPresetScope[];

export interface ResolveActiveSimPresetInput {
  age: number;
  minAge: number;
  sel: ReadonlySet<number>;
  selectablePool: ReadonlySet<number>;
  targets: Partial<Record<SimPresetScope, ReadonlySet<number>>>;
  isUntrainable?: boolean;
}

export interface SimPresetState {
  activePreset: SimPresetScope | null;
  kind: SimPresetConfigKind;
  selectedCount: number;
  poolCount: number;
  label: string;
  compactLabel: string;
}

export function simPresetButtonLabel(scope: SimPresetScope): string {
  return scope === 4 ? '帝王满科技' : `${AGE_ZH[scope]!.slice(0, 2)}预设`;
}

export function buildSimPresetTargets(
  avail: readonly SimTech[],
  civ: string,
  minAge: number,
  extraForScope?: (scope: 'all' | number) => Iterable<number>,
): Partial<Record<SimPresetScope, Set<number>>> {
  const targets: Partial<Record<SimPresetScope, Set<number>>> = {};
  for (const scope of SIM_PRESET_SCOPES) {
    if (scope < minAge) continue;
    const ids = scope === 4 ? allNumeric(avail) : presetUpTo(avail, scope, civ);
    const extra = extraForScope?.(scope === 4 ? 'all' : scope);
    if (extra) {
      for (const id of extra) ids.add(id);
    }
    targets[scope] = ids;
  }
  return targets;
}

function sameIdSet(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  if (a.size !== b.size) return false;
  for (const id of b) {
    if (!a.has(id)) return false;
  }
  return true;
}

/**
 * Derive active preset highlight and status copy strictly from age, projected selection, and target sets.
 * Projects sel onto selectablePool so out-of-pool IDs (such as building unlock techs) never skew matching.
 */
export function resolveActiveSimPreset(input: ResolveActiveSimPresetInput): SimPresetState {
  if (input.isUntrainable) {
    return {
      activePreset: null,
      kind: 'untrainable',
      selectedCount: 0,
      poolCount: 0,
      label: '该文明无法训练',
      compactLabel: '该文明无法训练',
    };
  }

  const projected = new Set<number>();
  for (const id of input.sel) {
    if (input.selectablePool.has(id)) projected.add(id);
  }
  const poolCount = input.selectablePool.size;
  const selectedCount = projected.size;

  if (poolCount === 0) {
    return {
      activePreset: null,
      kind: 'no-techs',
      selectedCount: 0,
      poolCount: 0,
      label: '无可选科技',
      compactLabel: '无可选科技',
    };
  }

  if (selectedCount === 0) {
    return {
      activePreset: null,
      kind: 'empty',
      selectedCount: 0,
      poolCount,
      label: '未选科技',
      compactLabel: '未选科技',
    };
  }

  let activePreset: SimPresetScope | null = null;
  for (const scope of SIM_PRESET_SCOPES) {
    if (scope < input.minAge || input.age !== scope) continue;
    const target = input.targets[scope];
    if (target && target.size > 0 && sameIdSet(projected, target)) {
      activePreset = scope;
      break;
    }
  }

  if (activePreset !== null) {
    const label = simPresetButtonLabel(activePreset);
    return {
      activePreset,
      kind: 'preset',
      selectedCount,
      poolCount,
      label,
      compactLabel: label,
    };
  }

  return {
    activePreset: null,
    kind: 'custom',
    selectedCount,
    poolCount,
    label: `自选 ${selectedCount} 项`,
    compactLabel: '自选科技',
  };
}
