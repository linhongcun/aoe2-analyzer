/** 科技资格单一真源：读取 effects.json 稀疏对称真源 treeDisabled / treeEnabled 与固定科技树点亮状态。 */
import { litTreeIds } from './availabilityAge';
import { DAT, type DatFile } from './datEffects';
import type { Trees } from './types';

type TreeEligibilityDat = Pick<DatFile, 'treeDisabled' | 'treeEnabled'>;

const treeDisabledTechIds = (civ: string, dat: TreeEligibilityDat = DAT): readonly number[] | undefined =>
  dat.treeDisabled && Object.hasOwn(dat.treeDisabled, civ) ? dat.treeDisabled[civ] : undefined;

const treeEnabledTechIds = (civ: string, dat: TreeEligibilityDat = DAT): readonly number[] | undefined =>
  dat.treeEnabled && Object.hasOwn(dat.treeEnabled, civ) ? dat.treeEnabled[civ] : undefined;

/** 正向冲突：固定科技树点亮但 .dat 文明科技树或团队加成命令禁用。 */
export const isTechTreeDisabled = (civ: string, techId: number, dat: TreeEligibilityDat = DAT): boolean =>
  treeDisabledTechIds(civ, dat)?.includes(techId) ?? false;

/** 反向冲突：固定科技树未点亮但 .dat 未禁用（仅作诊断对照，不放开下游默认资格）。 */
export const isTechDatOnlyEnabled = (civ: string, techId: number, dat: TreeEligibilityDat = DAT): boolean =>
  treeEnabledTechIds(civ, dat)?.includes(techId) ?? false;

/** 给定固定科技树，判定科技对该文明是否点亮且未命中正向禁用表（反向 dat-only 严格 fail-closed）。 */
export const isTechEnabledForCiv = (civ: string, techId: number, trees: Trees, dat: TreeEligibilityDat = DAT): boolean =>
  litTreeIds(trees, civ, 't').has(techId) && !isTechTreeDisabled(civ, techId, dat);

/** 给定 civStatus 映射，判定科技是否点亮且未命中正向禁用表（反向 dat-only 严格 fail-closed）。 */
export const isTechEnabledInStatus = (civ: string, techId: number, status: Readonly<Record<string, number>>, dat: TreeEligibilityDat = DAT): boolean => {
  const key = 't' + techId;
  return Object.hasOwn(status, key) && status[key] === 1 && !isTechTreeDisabled(civ, techId, dat);
};
