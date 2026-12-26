/**
 * issue 2046：Phase 4c 独立 DoT（流血/箭毒）伤害提交 pass。
 * 严格无视护甲、伤害夹紧防过杀、可致死、标 isDot=true 严禁触发 onHit/onDamaged/反伤/剥甲/叠攻速递归。
 */
import type { RowCombatStats } from './summary';
import type { Sim2dDotDamageRequest, Sim2dRuntimeUnit, Sim2dSide, Sim2dSpecialTelemetry } from './types';

const EPS = 1e-9;

export interface CommitDotsParams {
  readonly dots: Sim2dDotDamageRequest[];
  readonly units: readonly Sim2dRuntimeUnit[];
  readonly rowStatsOf: (attackerId: number, side: Sim2dSide, rowIndex: number) => RowCombatStats | undefined;
  readonly telemetry?: Sim2dSpecialTelemetry;
  readonly killerByVictim: Map<number, { attacker: Sim2dRuntimeUnit | null; attackerSide: Sim2dSide; attackerRowIndex: number }>;
  readonly onDamageOccurred: () => void;
}

export function commitPendingDots(params: CommitDotsParams): void {
  const { dots, units, rowStatsOf, telemetry, killerByVictim, onDamageOccurred } = params;
  if (!dots.length) return;

  for (let i = 0; i < dots.length; i++) {
    const dot = dots[i]!;
    if (dot.victimId < 0 || dot.victimId >= units.length) continue;
    const victim = units[dot.victimId]!;
    if (!victim.alive || victim.hp <= EPS || !(dot.damage > 0)) continue;
    const applied = Math.max(0, Math.min(Math.max(0, victim.hp), dot.damage));
    if (applied <= 0) continue;

    victim.hp = Math.max(0, victim.hp - applied);
    onDamageOccurred();

    const rs = rowStatsOf(dot.attackerId, dot.attackerSide, dot.attackerRowIndex);
    if (rs) {
      if (victim.side !== dot.attackerSide) {
        rs.damageDealt += applied;
        rs.combatBreakdown.otherEnemyDamage += applied;
      } else {
        rs.friendlyFireDamage += applied;
      }
    }

    if (telemetry && victim.side !== dot.attackerSide) {
      const sideTel = telemetry[dot.attackerSide];
      const rowTel = dot.attackerRowIndex >= 0 ? sideTel.rows[dot.attackerRowIndex] : undefined;
      if (dot.kind === 'bleed') {
        sideTel.bleedDamage += applied;
        if (rowTel) rowTel.bleedDamage += applied;
      } else {
        sideTel.poisonDamage += applied;
        if (rowTel) rowTel.poisonDamage += applied;
      }
    }

    if (victim.hp <= EPS && !killerByVictim.has(victim.id)) {
      const attacker = dot.attackerId >= 0 && dot.attackerId < units.length ? units[dot.attackerId]! : null;
      killerByVictim.set(victim.id, {
        attacker,
        attackerSide: dot.attackerSide,
        attackerRowIndex: dot.attackerRowIndex,
      });
    }
  }
  dots.length = 0;
}
