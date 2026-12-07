/** Issue197: the reviewed Wei automatic research family only; never a general Type7 interpreter. */
import { isSpawnContextShape, type SpawnContextShape } from './civEcoSourceHelpers';

export type WeiSpawnContext = SpawnContextShape;
export interface SpawnRewardRow {
  source?: string;
  age?: number;
  tech?: number;
  requires?: number[];
  spawn?: WeiSpawnContext;
  ageSpawn?: WeiSpawnContext;
  effects?: { kind: string; res?: number; op?: string; v?: number }[];
}
export interface WeiReward {
  row: SpawnRewardRow;
  tech: number;
  trigger: number;
  age: number;
  count: number;
}

const TRIGGERS = [202, 203, 221, 14, 13, 12, 55, 182, 278, 279, 213, 249, 65, 48, 15, 906];
const AGES = [2, 3, 4, 2, 3, 4, 2, 3, 2, 3, 2, 3, 3, 3, 4, 2];
const IDS = TRIGGERS.map((_, i) => 1039 + i);

export const WEI_CONTEXT_REASON = '魏研究赠村民缺少完整已核前置和生成命令，未计入';
export const WEI_SPAWN_NOTE =
  '经济研究完成时赠送村民，直接加入开局任务分配；满住房仍计入赠送，普通训练继续受住房限制。住房政策未经当前版本客户端实测；具体出生位置、集结与驻扎未模拟。';
export const WEI_SPAWN_ASSUMPTION = `${WEI_SPAWN_NOTE}奖励按本站0.1秒步长计入。`;
export const WEI_SHARE_TEXT = '经济研究完成赠村民，按开局任务分配\n满住房仍计入赠送；该住房政策未经当前版本客户端实测\n出生位置、集结与驻扎未模拟';
export const WEI_KNIGHT_TEMPLATE_NOTE = '魏没有骑士；骑士方案仅供通用模板经济估算';

export const isWeiSpawnContext = isSpawnContextShape;
export const isWeiRewardRow = (row: SpawnRewardRow) => row.spawn !== undefined || (row.tech !== undefined && row.tech >= 1039 && row.tech <= 1054);

/** Shared strict validator for Wei & Bengali Type-7 spawn reward families. */
export function validateSpawnRewardFamily(
  rows: readonly SpawnRewardRow[] | undefined,
  cfg: {
    ids: readonly number[];
    triggers: readonly number[];
    ages: readonly number[];
    field: 'spawn' | 'ageSpawn';
    isRow: (row: SpawnRewardRow) => boolean;
    effectId: number;
    capD: number;
    validCount: (c: number) => boolean;
  },
): WeiReward[] | null {
  const candidates = (rows ?? []).filter((row) => cfg.isRow(row) || row.effects?.some((e) => e.kind === 'res' && e.res === 234));
  if (candidates.length !== cfg.ids.length) return null;
  const rules: WeiReward[] = [];
  for (let i = 0; i < cfg.ids.length; i++) {
    const tech = cfg.ids[i]!,
      trigger = cfg.triggers[i]!,
      age = cfg.ages[i]!;
    const found = candidates.filter((row) => row.tech === tech);
    if (found.length !== 1) return null;
    const row = found[0]!,
      s = row[cfg.field];
    if (
      row.source !== 'bonus' ||
      row.age !== age ||
      row.requires?.length !== 2 ||
      row.requires[0] !== trigger ||
      row.requires[1] !== 639 ||
      !isSpawnContextShape(s) ||
      s.effectId !== cfg.effectId ||
      s.requiredCount !== 2 ||
      s.researchLocation !== -1 ||
      s.researchAt.length ||
      s.researchTime !== 0 ||
      s.cost.length ||
      s.commands.length !== 2
    )
      return null;
    const [cap, spawn] = s.commands;
    if (
      !cap ||
      cap.Type !== 1 ||
      cap.A !== 234 ||
      cap.B !== 0 ||
      cap.C !== -1 ||
      cap.D !== cfg.capD ||
      !spawn ||
      spawn.Type !== 7 ||
      spawn.A !== 83 ||
      spawn.B !== 109 ||
      spawn.D !== 0 ||
      !cfg.validCount(spawn.C)
    )
      return null;
    const effects = row.effects;
    if (effects?.length !== 1 || effects[0]?.kind !== 'res' || effects[0].res !== cap.A || effects[0].op !== 'set' || effects[0].v !== cap.D) return null;
    rules.push({ row, tech, trigger, age, count: spawn.C });
  }
  return rules;
}

export const weiRewardFamily = (rows: readonly SpawnRewardRow[] | undefined): WeiReward[] | null =>
  validateSpawnRewardFamily(rows, {
    ids: IDS,
    triggers: TRIGGERS,
    ages: AGES,
    field: 'spawn',
    isRow: isWeiRewardRow,
    effectId: 1039,
    capD: 1,
    validCount: (c) => Number.isSafeInteger(c) && c >= 1 && c <= 200,
  });

export function weiRewardsForCompletedResearch(
  family: readonly WeiReward[] | null,
  completed: ReadonlySet<number>,
  age: number,
  completedTCs: number,
  rewarded: ReadonlySet<number>,
): WeiReward[] {
  if (!family || !Number.isSafeInteger(completedTCs) || completedTCs < 1) return [];
  return family.filter((rule) => age >= rule.age && completed.has(rule.trigger) && !rewarded.has(rule.tech));
}
