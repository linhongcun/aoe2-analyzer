/**
 * issue 2154：把 Duel 页单侧状态组装为 2D 上限边界档输入，并复用既有 URL / 模式记忆协议执行一键降档。
 */
import {
  fitDuelCapGear,
  type DuelCapFitInput,
  type DuelCapGear,
  type DuelCapGearValid,
  type DuelCapMode,
  type DuelCapPatch,
  type DuelCapSideInput,
} from '../../../domain/duelCapCompare';
import { DEFAULT_MIN, DEFAULT_VILS, realCostOf } from '../../../domain/realCost';
import { unitTrainCount } from '../../../domain/trainBatch';
import type { DuelNumericKey } from '../../../domain/duelParams';
import type { Mode } from '../../../domain/duelState';
import type { DuelNumericDrafts } from './duelNumericDraft';
import { recordDuelNumericEdit, type DuelModeMemory } from './duelModeMemory';
import { isUnavail, type SideState } from './duelSide';

export function buildDuelCapSideInput(side: SideState | null, count: number | null, mode: DuelCapMode): DuelCapSideInput | null {
  if (!side || isUnavail(side) || count === null) return null;
  const unitSec =
    mode === 't' ? realCostOf({ ...side.disc, cost: side.training.price.cost, exact: side.training.price.exact }, side.age, side.civ).rc.total : 0;
  return {
    fighter: side.F,
    cost: side.training.price.cost,
    unitSec,
    trainCount: unitTrainCount(side.owner),
    count,
  };
}

export function fitDuelCapFromSides({
  mode,
  A,
  B,
  cntA,
  cntB,
  bud,
  vils,
  mins,
  formation,
  terrain,
}: {
  readonly mode: Mode;
  readonly A: SideState | null;
  readonly B: SideState | null;
  readonly cntA: number | null;
  readonly cntB: number | null;
  readonly bud: number;
  readonly vils: number;
  readonly mins: number;
  readonly formation?: DuelCapFitInput['formation'];
  readonly terrain?: DuelCapFitInput['terrain'];
}): DuelCapGear | null {
  if (mode !== 'n' && mode !== 'r' && mode !== 'w' && mode !== 't') return null;
  const a = buildDuelCapSideInput(A, cntA, mode);
  const b = buildDuelCapSideInput(B, cntB, mode);
  if (!a || !b) return null;
  return fitDuelCapGear({ mode, a, b, bud, vils, mins, ...(formation ? { formation } : {}), ...(terrain ? { terrain } : {}) });
}

export function duelCapActionLabel(gear: DuelCapGearValid): string {
  if (gear.mode === 'n') return `切至 ${gear.refA} vs ${gear.refB} 查看 2D`;
  if (gear.mode === 'r' || gear.mode === 'w') return `一键降至 2D 上限（${gear.fitBud}）`;
  if (gear.patch.min !== undefined) return `一键降至 2D 上限（1 村民 × ${gear.fitMins} 分钟）`;
  return `一键降至 2D 上限（${gear.fitVils} 村民）`;
}

export function buildDuelCapPatchSearch(sp: URLSearchParams, patch: DuelCapPatch): URLSearchParams {
  const next = new URLSearchParams(sp);
  if (patch.na !== undefined) next.set('na', String(patch.na));
  if (patch.nb !== undefined) next.set('nb', String(patch.nb));
  if (patch.bud !== undefined) next.set('bud', String(patch.bud));
  if (patch.vil !== undefined) {
    if (patch.vil === DEFAULT_VILS) next.delete('vil');
    else next.set('vil', String(patch.vil));
  }
  if (patch.min !== undefined) {
    if (patch.min === DEFAULT_MIN) next.delete('min');
    else next.set('min', String(patch.min));
  }
  return next;
}

export function applyDuelCapPatch({
  sp,
  patch,
  modeMemory,
  applySearch,
}: {
  readonly sp: URLSearchParams;
  readonly patch: DuelCapPatch;
  readonly modeMemory: DuelModeMemory;
  readonly applySearch: (next: URLSearchParams, drafts: DuelNumericDrafts | null) => void;
}): void {
  for (const [key, value] of Object.entries(patch) as [DuelNumericKey, number][]) {
    if (Number.isInteger(value) && value >= 1) recordDuelNumericEdit(modeMemory, key, value);
  }
  applySearch(buildDuelCapPatchSearch(sp, patch), null);
}

export function createDuelCapPatchApplier(
  sp: URLSearchParams,
  applySearch: (next: URLSearchParams, drafts: DuelNumericDrafts | null) => void,
  modeMemory: DuelModeMemory,
): (patch: DuelCapPatch) => void {
  return (patch) => applyDuelCapPatch({ sp, patch, modeMemory, applySearch });
}
