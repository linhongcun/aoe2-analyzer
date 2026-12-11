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
  const wagonsBySide: Record<Sim2dSide, Sim2dRuntimeUnit[]> = { a: [], b: [] };
  const otherAllyAlive: Record<Sim2dSide, number> = { a: 0, b: 0 };
  const fallbackWagonRow: Record<Sim2dSide, number> = {
    a: input.a.findIndex((r) => Boolean(r.special?.hussiteCover)),
    b: input.b.findIndex((r) => Boolean(r.special?.hussiteCover)),
  };
  const mitigatorRowByTarget = new Map<number, number>();

  return {
    id: 'hussite-cover',
    onSpawn(_ctx, unit) {
      if (unit.entityKind !== 'building' && !HUSSITE_UIDS.has(unit.uid)) otherAllyAlive[unit.side]++;
      if (unit.isDynamicSpawn || !activeSide[unit.side]) return;
      if (rowSpecial(input, unit)?.hussiteCover) {
        if (!unit.special.custom) unit.special.custom = {};
        unit.special.custom.hussiteActive = true;
        if (HUSSITE_UIDS.has(unit.uid)) wagonsBySide[unit.side].push(unit);
      }
    },
    onDeath(_ctx, victim) {
      if (victim.entityKind !== 'building' && !HUSSITE_UIDS.has(victim.uid)) {
        otherAllyAlive[victim.side] = Math.max(0, otherAllyAlive[victim.side] - 1);
      }
    },
    onTick(_ctx, unit) {
      if (!unit.alive || unit.isDynamicSpawn) return;
      if (!rowSpecial(input, unit)?.hussiteCover) return;
      if (!unit.special.custom) unit.special.custom = {};
      if (!activeSide[unit.side]) {
        unit.special.custom.hussiteActive = false;
        return;
      }
      unit.special.custom.hussiteActive = otherAllyAlive[unit.side] > 0;
    },
    onProjectileIntercept(ctx, proj, target) {
      if (proj.attackerSide === target.side || target.entityKind === 'building' || HUSSITE_UIDS.has(target.uid)) return;
      if (!activeSide[target.side]) return;
      const wagons = wagonsBySide[target.side];
      if (!wagons.length) return;
      const dx = target.x - proj.startX;
      const dy = target.y - proj.startY;
      const len2 = dx * dx + dy * dy;
      if (len2 <= EPS) return;

      for (let i = 0; i < wagons.length; i++) {
        const w = wagons[i]!;
        if (!w.alive) continue;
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
          mitigatorRowByTarget.set(target.id, w.rowIndex);
          return { action: 'mitigate', multiplier: 0.5 };
        }
      }
      return undefined;
    },
    onHit(_ctx, _attacker, target, hit) {
      if (hit.mitigatedDamage && hit.mitigatedDamage > 0) {
        telemetry[target.side].hussiteMitigated += hit.mitigatedDamage;
        const wRowIdx = mitigatorRowByTarget.get(target.id) ?? fallbackWagonRow[target.side];
        mitigatorRowByTarget.delete(target.id);
        const wRow = wRowIdx >= 0 ? telemetry[target.side].rows[wRowIdx] : undefined;
        if (wRow) wRow.hussiteMitigated += hit.mitigatedDamage;
      }
    },
  };
}
