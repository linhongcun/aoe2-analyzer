/**
 * issue 2017：机制 ⑤ 击杀属性成长（阿兹特克豹勇士 725/726 +1 攻上限 4 层；魏虎豹骑 1949/1951 +1 攻 +10 HP 上限 4 层）。
 * 严格使用独立字段 killer.special.killStacks，绝不与 combat.ts 无条件递增的原始 kills 混用。
 */
import type { Sim2dHook, Sim2dInput, Sim2dRowSpecialConfig, Sim2dRuntimeUnit, Sim2dSpecialTelemetry } from '../types';

/** 固定 DE 188329 核实之非军事单位排除集：13 渔船、17 贸易船、83 村民、128 贸易车、545 运输船。 */
export const NON_MILITARY_UIDS: ReadonlySet<number> = new Set([13, 17, 83, 128, 545]);

function rowSpecial(input: Sim2dInput, u: Sim2dRuntimeUnit): Sim2dRowSpecialConfig | undefined {
  const rows = u.side === 'a' ? input.a : input.b;
  return rows[u.rowIndex]?.special;
}

export function createKillScalingHook(input: Sim2dInput, telemetry: Sim2dSpecialTelemetry): Sim2dHook {
  return {
    id: 'kill-scaling',
    onDeath(_ctx, victim, killer) {
      if (!killer || !killer.alive || killer.side === victim.side || killer.isDynamicSpawn || victim.entityKind === 'building') return;
      const cfg = rowSpecial(input, killer)?.killScaling;
      if (!cfg) return;
      if (NON_MILITARY_UIDS.has(victim.uid)) return;
      // 骑乘保加利亚骑兵阵亡转为下马步兵时不计击杀成长，仅在下马步兵彻底阵亡时提供 1 次
      const victimRowHasDismount = !victim.isDynamicSpawn && Boolean(rowSpecial(input, victim)?.dismount);
      if (victimRowHasDismount) return;
      if (killer.special.killStacks >= cfg.maxStacks) return;

      killer.special.killStacks += 1;
      killer.special.bonusAttack += cfg.attackPerKill;
      if (cfg.hpPerKill > 0) {
        killer.special.bonusMaxHp += cfg.hpPerKill;
        killer.maxHp += cfg.hpPerKill;
        killer.hp = Math.min(killer.maxHp, killer.hp + cfg.hpPerKill);
      }
      telemetry[killer.side].totalKillStacksGained += 1;
      if (killer.special.killStacks > telemetry[killer.side].maxKillStacks) {
        telemetry[killer.side].maxKillStacks = killer.special.killStacks;
      }
      const kRow = telemetry[killer.side].rows[killer.rowIndex];
      if (kRow) {
        kRow.totalKillStacksGained += 1;
        if (killer.special.killStacks > kRow.maxKillStacks) kRow.maxKillStacks = killer.special.killStacks;
      }
    },
  };
}
