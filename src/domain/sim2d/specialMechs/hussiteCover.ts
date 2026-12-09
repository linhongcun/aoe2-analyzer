/**
 * issue 2017：机制 ⑦B 波希米亚胡斯派战车后排 50% 远程减伤光环（1704 / 1706）。
 * 仅在混编存在其他友军且敌方含远程时激活；敌方弹道线段 P0→P1 穿过存活战车圆心投影 (0<t<1 且 d_perp <= outlineRadius) 时折减 50%（多车不叠加）。
 */
import {
  SIM2D_EFFECT_KIND,
  type Sim2dHook,
  type Sim2dInput,
  type Sim2dRowInput,
  type Sim2dRowSpecialConfig,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dSpecialTelemetry,
} from '../types';

const EPS = 1e-9;
const HUSSITE_UIDS = new Set([1704, 1706]);

function rowSpecial(input: Sim2dInput, u: Sim2dRuntimeUnit): Sim2dRowSpecialConfig | undefined {
  const rows = u.side === 'a' ? input.a : input.b;
  return rows[u.rowIndex]?.special;
}

function isSideEligible(ownRows: readonly Sim2dRowInput[], enemyRows: readonly Sim2dRowInput[]): boolean {
  const hasWagon = ownRows.some((r) => Boolean(r.special?.hussiteCover) && r.count > 0);
  const hasOtherAlly = ownRows.some((r) => !HUSSITE_UIDS.has(r.uid) && r.count > 0);
  const enemyHasRanged = enemyRows.some((r) => r.fighter.ranged && r.count > 0);
  return hasWagon && hasOtherAlly && enemyHasRanged;
}

export function createHussiteCoverHook(input: Sim2dInput, telemetry: Sim2dSpecialTelemetry): Sim2dHook {
  const activeSide: Record<Sim2dSide, boolean> = {
    a: isSideEligible(input.a, input.b),
    b: isSideEligible(input.b, input.a),
  };

  return {
    id: 'hussite-cover',
    onSpawn(_ctx, unit) {
      if (unit.isDynamicSpawn || !activeSide[unit.side]) return;
      if (rowSpecial(input, unit)?.hussiteCover) {
        if (!unit.special.custom) unit.special.custom = {};
        unit.special.custom.hussiteActive = true;
      }
    },
    onTick(ctx, unit) {
      if (!unit.alive || unit.isDynamicSpawn) return;
      if (!rowSpecial(input, unit)?.hussiteCover) return;
      if (!unit.special.custom) unit.special.custom = {};
      if (!activeSide[unit.side]) {
        unit.special.custom.hussiteActive = false;
        return;
      }
      unit.special.custom.hussiteActive = ctx.units.some((x) => x.alive && x.side === unit.side && !HUSSITE_UIDS.has(x.uid));
    },
    onProjectileIntercept(ctx, proj, target) {
      if (proj.attackerSide === target.side || HUSSITE_UIDS.has(target.uid)) return;
      if (!activeSide[target.side]) return;
      const dx = target.x - proj.startX;
      const dy = target.y - proj.startY;
      const len2 = dx * dx + dy * dy;
      if (len2 <= EPS) return;

      for (let i = 0; i < ctx.units.length; i++) {
        const w = ctx.units[i]!;
        if (!w.alive || w.side !== target.side || w.isDynamicSpawn || !HUSSITE_UIDS.has(w.uid)) continue;
        if (!rowSpecial(input, w)?.hussiteCover) continue;
        const tProj = ((w.x - proj.startX) * dx + (w.y - proj.startY) * dy) / len2;
        if (tProj <= 0 || tProj >= 1) continue;
        const cx = proj.startX + dx * tProj;
        const cy = proj.startY + dy * tProj;
        const dist2 = (w.x - cx) * (w.x - cx) + (w.y - cy) * (w.y - cy);
        if (dist2 <= w.outlineRadius * w.outlineRadius) {
          ctx.emitEffect({
            kind: SIM2D_EFFECT_KIND.HussiteMitigate,
            x: target.x,
            y: target.y,
            radius: target.outlineRadius + 0.25,
            angle: Math.atan2(-proj.dirY, -proj.dirX),
            duration: 0.25,
          });
          return { action: 'mitigate', multiplier: 0.5 };
        }
      }
      return undefined;
    },
    onHit(_ctx, _attacker, target, hit) {
      if (hit.mitigatedDamage && hit.mitigatedDamage > 0) {
        telemetry[target.side].hussiteMitigated += hit.mitigatedDamage;
      }
    },
  };
}
