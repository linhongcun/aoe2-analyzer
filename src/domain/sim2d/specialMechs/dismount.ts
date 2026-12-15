/**
 * issue 2017：机制 ② 阵亡下马二阶段（保加利亚骑兵 1225/1227/1254/1255 → 下马步兵 1252/1253）。
 * 显式传 slotInRow = 1000 + victim.slotInRow 与 spawnKind = 'dismount'，保持 A/B 严格镜像对称与战损不双算。
 */
import { SIM2D_EFFECT_KIND, type Sim2dHook, type Sim2dInput, type Sim2dRowSpecialConfig, type Sim2dRuntimeUnit, type Sim2dSpecialTelemetry } from '../types';

function rowSpecial(input: Sim2dInput, u: Sim2dRuntimeUnit): Sim2dRowSpecialConfig | undefined {
  const rows = u.side === 'a' ? input.a : input.b;
  return rows[u.rowIndex]?.special;
}

export function createDismountHook(input: Sim2dInput, telemetry: Sim2dSpecialTelemetry): Sim2dHook {
  const firstDismount = { a: false, b: false };
  return {
    id: 'dismount',
    onDeath(ctx, victim) {
      if (victim.isDynamicSpawn) return;
      const cfg = rowSpecial(input, victim)?.dismount;
      if (!cfg) return;
      ctx.spawnUnit({
        side: victim.side,
        rowIndex: victim.rowIndex,
        formationRowIndex: victim.formationRowIndex,
        slotInRow: 1000 + victim.slotInRow,
        spawnKind: 'dismount',
        uid: cfg.uid,
        fighter: cfg.fighter,
        x: victim.x,
        y: victim.y,
        facing: victim.facing,
        pic: cfg.pic ?? victim.pic,
        ...(cfg.datClass !== undefined ? { datClass: cfg.datClass } : {}),
        collisionRadius: cfg.collisionRadius ?? 0.2,
        outlineRadius: cfg.outlineRadius ?? 0.2,
        nextAttackDelay: 0.1,
      });
      ctx.emitEffect({
        kind: SIM2D_EFFECT_KIND.Dismount,
        x: victim.x,
        y: victim.y,
        radius: victim.outlineRadius + 0.35,
        duration: 0.4,
      });
      telemetry[victim.side].dismountCount += 1;
      const vRow = telemetry[victim.side].rows[victim.rowIndex];
      if (vRow) vRow.dismountCount += 1;
      if (!firstDismount[victim.side]) {
        firstDismount[victim.side] = true;
        ctx.recordEvent?.({
          kind: 'first_dismount',
          t: ctx.time,
          side: victim.side,
          rowIndex: victim.rowIndex,
          uid: cfg.uid,
          x: victim.x,
          y: victim.y,
        });
      }
    },
    onHit(_ctx, attacker, target, hit) {
      if (attacker.spawnKind === 'dismount' && target.side !== attacker.side) {
        telemetry[attacker.side].dismountDamage += hit.appliedDamage;
        const aRow = telemetry[attacker.side].rows[attacker.rowIndex];
        if (aRow) aRow.dismountDamage += hit.appliedDamage;
      }
    },
  };
}
