/**
 * issue 2045：编队光环增益（格鲁吉亚莫纳斯帕 15 格加攻、蜀盘蛇阵 15 格动态生命、撒克逊盾墙 7 格双防）。
 * 均严格排除自身个体、支持跨行同源计数、盘蛇阵上限回落保底 >= 1 HP 且保留 0.5% 浮点精度。
 */
import type { Sim2dHook, Sim2dInput, Sim2dRowFormationAuraConfig, Sim2dRuntimeUnit, Sim2dSpecialTelemetry } from '../types';
import { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

const RANGE_EPS = 1e-6;

function matchesFormationSource(cfg: Sim2dRowFormationAuraConfig, ally: Sim2dRuntimeUnit): boolean {
  if (ally.entityKind === 'building') return false;
  if (cfg.kind === 'shield-wall') {
    return ally.datClass !== undefined && cfg.sourceClasses.includes(ally.datClass);
  }
  return cfg.sourceUnits.includes(ally.uid);
}

export function createFormationAuraHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  return {
    id: 'formation-aura',
    onBeforeTick(ctx) {
      for (let i = 0; i < ctx.units.length; i++) {
        const u = ctx.units[i]!;
        if (!u.alive) continue;
        u.special.formationAttackBonus = 0;
        u.special.formationArmorBonus = 0;
        u.special.formationHpPct = 0;
        if (u.special.custom?.formationBuffActive) u.special.custom.formationBuffActive = false;
      }

      for (let i = 0; i < ctx.units.length; i++) {
        const u = ctx.units[i]!;
        if (!u.alive) continue;
        const cfg = unitSpecialConfig(lookup, u)?.formationAura;
        if (!cfg) continue;

        const rMax = cfg.range + RANGE_EPS;
        const r2 = rMax * rMax;
        let otherCount = 0;
        for (let j = 0; j < ctx.units.length; j++) {
          const ally = ctx.units[j]!;
          if (!ally.alive || ally.side !== u.side || ally.id === u.id) continue;
          if (!matchesFormationSource(cfg, ally)) continue;
          const dx = ally.x - u.x;
          const dy = ally.y - u.y;
          if (dx * dx + dy * dy <= r2) otherCount++;
        }

        const sideTel = telemetry[u.side];
        const rowTel = u.rowIndex >= 0 ? sideTel.rows[u.rowIndex] : undefined;
        if (otherCount > sideTel.formationPeakAllies) sideTel.formationPeakAllies = otherCount;
        if (rowTel && otherCount > rowTel.formationPeakAllies) rowTel.formationPeakAllies = otherCount;

        if (cfg.kind === 'monaspa') {
          const bonus = Math.floor((Math.min(otherCount, cfg.capCount) * cfg.maxBonus) / cfg.capCount);
          u.special.formationAttackBonus = bonus;
          if (bonus > 0) {
            if (!u.special.custom) u.special.custom = {};
            u.special.custom.formationBuffActive = true;
          }
          if (bonus > sideTel.formationPeakValue) sideTel.formationPeakValue = bonus;
          if (rowTel && bonus > rowTel.formationPeakValue) rowTel.formationPeakValue = bonus;
        } else if (cfg.kind === 'coiled-serpent') {
          const pctFrac = (Math.min(otherCount, cfg.capCount) / cfg.capCount) * cfg.maxPct;
          const pctDisplay = Number((pctFrac * 100).toFixed(4));
          const newBonusHp = Math.round(u.fighter.hp * pctFrac);
          const oldMaxHp = u.maxHp;
          const newMaxHp = u.fighter.hp + u.special.bonusMaxHp + newBonusHp;
          u.special.formationHpBonus = newBonusHp;
          u.special.formationHpPct = pctDisplay;
          if (newMaxHp !== oldMaxHp) {
            u.maxHp = newMaxHp;
            if (newMaxHp > oldMaxHp) {
              u.hp = Math.min(newMaxHp, u.hp + (newMaxHp - oldMaxHp));
            } else {
              u.hp = Math.max(1, Math.min(newMaxHp, u.hp - (oldMaxHp - newMaxHp)));
            }
          }
          if (newBonusHp > 0) {
            if (!u.special.custom) u.special.custom = {};
            u.special.custom.formationBuffActive = true;
          }
          if (pctDisplay > sideTel.formationPeakValue) sideTel.formationPeakValue = pctDisplay;
          if (rowTel && pctDisplay > rowTel.formationPeakValue) rowTel.formationPeakValue = pctDisplay;
          if (newBonusHp > sideTel.formationPeakHpBonus) sideTel.formationPeakHpBonus = newBonusHp;
          if (rowTel && newBonusHp > rowTel.formationPeakHpBonus) rowTel.formationPeakHpBonus = newBonusHp;
        } else {
          const armor = Math.floor((Math.min(otherCount, cfg.capCount) * cfg.maxArmor) / cfg.capCount);
          u.special.formationArmorBonus = armor;
          if (armor > 0) {
            if (!u.special.custom) u.special.custom = {};
            u.special.custom.formationBuffActive = true;
          }
          if (armor > sideTel.formationPeakValue) sideTel.formationPeakValue = armor;
          if (rowTel && armor > rowTel.formationPeakValue) rowTel.formationPeakValue = armor;
        }
      }
    },
  };
}
