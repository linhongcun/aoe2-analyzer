import { contactFight, type ContactResult } from './contactFight';

export { contactFighterError as mixedFighterError } from './contactFight';
export type { ArmyRow as MixedFighter, ArmyResult as MixedArmyResult } from './contactFight';

export const MIXED_RULE = 'frontline-v3';
export const LEGACY_MIXED_RULES = ['frontline-v2', 'queue-v1'] as const;
export type LegacyMixedRule = (typeof LEGACY_MIXED_RULES)[number];
export const MIXED_RULE_LABEL = '开阔平地 2D 逐单位仿真';
export const LEGACY_MIXED_RULE_LABELS: Record<LegacyMixedRule, string> = {
  'frontline-v2': '接触面与接敌先手 v2（旧一维限宽规则）',
  'queue-v1': '旧队列规则 v1',
};
export const isLegacyMixedRule = (rule: string): rule is LegacyMixedRule =>
  (LEGACY_MIXED_RULES as readonly string[]).includes(rule);
export type MixedFightResult = ContactResult;
export const mixedFight = contactFight;
