/** 单位 PK 单兵种页默认样例与伤害公式文案。 */
import { replaceDuelUnitId } from '../../../domain/duelBudget';
import { parseSide, type SideSpec } from '../../../domain/duelState';

export const DEF_A: SideSpec = { uid: 569, civ: 'Franks', age: 4, techs: 'f' };
export const DEF_B: SideSpec = { uid: 359, civ: 'Japanese', age: 4, techs: 'f' };
export const SIMPLE_DAMAGE = '伤害 = max(1, Σ max(0, 攻击类别 − 对应护甲类别))';
export const FULL_DAMAGE = '伤害 = max(1, Σ max(min(0, 攻击类别), 攻击类别 − 对应护甲类别))';

export const parseDuelSpec = (raw: string | null, fallback: SideSpec, preserveExcluded: boolean): SideSpec => {
  const spec = parseSide(raw, fallback);
  return preserveExcluded ? spec : { ...spec, uid: replaceDuelUnitId(spec.uid) };
};
