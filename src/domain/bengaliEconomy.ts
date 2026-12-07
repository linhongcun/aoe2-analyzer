/** Issue197: only the reviewed Bengali age family, never a general Type7 interpreter. */
import { AGE_TECH_IDS } from './gameIds';
import { validateSpawnRewardFamily, type SpawnRewardRow, type WeiReward, type WeiSpawnContext } from './weiEconomy';

export type BengaliSpawnContext = WeiSpawnContext;
export type BengaliReward = WeiReward;
const IDS = [847, 848, 849, 873];
const TRIGGERS = [...AGE_TECH_IDS, 298];
const AGES = [2, 3, 4, 1];
export const BENGALI_CONTEXT_REASON = '孟加拉时代赠村民缺少完整已核前置和生成命令，未计入';
export const BENGALI_SPAWN_NOTE =
  '到达新时代时，每座已完成城镇中心赠送2个村民，直接加入开局任务分配；满住房仍计入赠送，普通训练继续受住房限制。住房政策未经当前版本客户端实测；具体出生位置、集结与驻扎未模拟。';
export const BENGALI_SPAWN_ASSUMPTION = `${BENGALI_SPAWN_NOTE}奖励按本站0.1秒步长计入；当前方案不包含特殊起始时代。`;
export const BENGALI_SHARE_TEXT = '到达新时代时，每座完成城镇中心赠送2个村民\n满住房仍计入赠送；该住房政策未经当前版本客户端实测\n出生位置、集结与驻扎未模拟';
export const BENGALI_KNIGHT_TEMPLATE_NOTE = '孟加拉没有骑士；骑士方案仅供通用模板经济估算';

export const isBengaliRewardRow = (row: SpawnRewardRow) => row.ageSpawn !== undefined || (row.tech !== undefined && IDS.includes(row.tech));

export const bengaliRewardFamily = (rows: readonly SpawnRewardRow[] | undefined): BengaliReward[] | null =>
  validateSpawnRewardFamily(rows, {
    ids: IDS,
    triggers: TRIGGERS,
    ages: AGES,
    field: 'ageSpawn',
    isRow: isBengaliRewardRow,
    effectId: 866,
    capD: 0,
    validCount: (c) => c === 2,
  });

export function bengaliRewardsForReachedAge(
  family: readonly BengaliReward[] | null,
  age: number,
  completedTCs: number,
  rewarded: ReadonlySet<number>,
): BengaliReward[] {
  if (!family || ![2, 3, 4].includes(age) || !Number.isSafeInteger(completedTCs) || completedTCs < 1) return [];
  const rule = family.find((candidate) => candidate.age === age && candidate.trigger === 99 + age && !rewarded.has(candidate.tech));
  if (!rule || !Number.isSafeInteger(rule.count * completedTCs)) return [];
  return [{ ...rule, count: rule.count * completedTCs }];
}
