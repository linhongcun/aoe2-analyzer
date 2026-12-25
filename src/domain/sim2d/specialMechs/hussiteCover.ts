/**
 * issue 2017：机制 ⑦B 波希米亚胡斯派战车后排 50% 远程减伤光环（1704 / 1706）。
 * 仅在混编存在其他友军且敌方含远程时激活；敌方弹道线段 P0→P1 穿过存活战车圆心投影 (0<t<1 且 d_perp <= outlineRadius) 时折减 50%（多车不叠加）。
 */
import {
  SIM2D_EFFECT_KIND,
  type Sim2dHook,
  type Sim2dInput,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dSpecialTelemetry,
} from '../types';
import { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

const EPS = 1e-9;
const HUSSITE_UIDS = new Set([1704, 1706]);

function isSideEligible(input: Sim2dInput, ownSide: Sim2dSide, enemySide: Sim2dSide): boolean {
  const ownRows = input[ownSide];
  const enemyRows = input[enemySide];
  const ownBlds = input.buildings?.[ownSide] ?? [];
  const enemyBlds = input.buildings?.[enemySide] ?? [];

  const hasWagon =
    ownRows.some((r) => Boolean(r.special?.hussiteCover) && r.count > 0) ||
    ownBlds.some((b) => Boolean(b.garrison?.some((g) => Boolean(g.special?.hussiteCover) && g.count > 0)));
  if (!hasWagon) return false;

  const hasOtherAlly =
    ownRows.some((r) => !HUSSITE_UIDS.has(r.uid) && r.count > 0) ||
    ownBlds.some((b) => Boolean(b.garrison?.some((g) => !HUSSITE_UIDS.has(g.uid) && g.count > 0)));
  if (!hasOtherAlly) return false;

  const enemyHasThreat =
    enemyRows.some((r) => r.count > 0 && (r.fighter.ranged || Boolean(r.special?.rangedCharge))) ||
    enemyBlds.some((b) => b.primaryShots + (b.secondary?.count ?? 0) > 0) ||
    enemyBlds.some((b) => Boolean(b.garrison?.some((g) => g.count > 0 && (g.fighter.ranged || Boolean(g.special?.rangedCharge)))));
  return enemyHasThreat;
}

export function createHussiteCoverHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  const activeSide: Record<Sim2dSide, boolean> = {
    a: isSideEligible(input, 'a', 'b'),
    b: isSideEligible(input, 'b', 'a'),
  };
  const wagonsBySide: Record<Sim2dSide, Sim2dRuntimeUnit[]> = { a: [], b: [] };
  const otherAllyAlive: Record<Sim2dSide, number> = { a: 0, b: 0 };
  const fallbackWagonRow: Record<Sim2dSide, number> = {
    a: input.a.findIndex((r) => Boolean(r.special?.hussiteCover)),
    b: input.b.findIndex((r) => Boolean(r.special?.hussiteCover)),
  };
  const mitigatorRowsByTarget = new Map<number, number[]>();

  const syncHussiteActive = (side: Sim2dSide) => {
    const active = activeSide[side] && otherAllyAlive[side] > 0;
    const wagons = wagonsBySide[side];
    for (let i = 0; i < wagons.length; i++) {
      const w = wagons[i]!;
      if (!w.alive) continue;
      if (!w.special.custom) w.special.custom = {};
      w.special.custom.hussiteActive = active;
    }
  };

  return {
    id: 'hussite-cover',
    onSpawn(_ctx, unit) {
      if (unit.entityKind !== 'building' && !HUSSITE_UIDS.has(unit.uid)) {
        otherAllyAlive[unit.side]++;
        syncHussiteActive(unit.side);
      }
      if (!unitSpecialConfig(lookup, unit)?.hussiteCover) return;
      if (!unit.special.custom) unit.special.custom = {};
      if (!activeSide[unit.side]) {
        unit.special.custom.hussiteActive = false;
        return;
      }
      unit.special.custom.hussiteActive = otherAllyAlive[unit.side] > 0;
      if (HUSSITE_UIDS.has(unit.uid)) wagonsBySide[unit.side].push(unit);
    },
    onBeforeTick(_ctx, dt) {
      if (dt === 0) {
        syncHussiteActive('a');
        syncHussiteActive('b');
      }
    },
    onDeath(_ctx, victim) {
      if (victim.entityKind !== 'building' && !HUSSITE_UIDS.has(victim.uid)) {
        otherAllyAlive[victim.side] = Math.max(0, otherAllyAlive[victim.side] - 1);
      }
    },
    onTick(_ctx, unit) {
      if (!unit.alive) return;
      if (!unitSpecialConfig(lookup, unit)?.hussiteCover) return;
      if (!unit.special.custom) unit.special.custom = {};
      unit.special.custom.hussiteActive = activeSide[unit.side] && otherAllyAlive[unit.side] > 0;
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
          let q = mitigatorRowsByTarget.get(target.id);
          if (!q) {
            q = [];
            mitigatorRowsByTarget.set(target.id, q);
          }
          q.push(w.rowIndex);
          return { action: 'mitigate', multiplier: 0.5 };
        }
      }
      return undefined;
    },
    onHit(_ctx, _attacker, target, hit) {
      const hasMitigatedDmg = Boolean(hit.mitigatedDamage && hit.mitigatedDamage > 0);
      if (!hit.wasMitigated && !hasMitigatedDmg) return;
      const q = mitigatorRowsByTarget.get(target.id);
      const poppedRow = q && q.length > 0 ? q.shift() : undefined;
      if (q && q.length === 0) mitigatorRowsByTarget.delete(target.id);
      if (!hasMitigatedDmg) return;
      telemetry[target.side].hussiteMitigated += hit.mitigatedDamage!;
      // issue 2580：驻军战车 (-1) 严禁回落到 fallbackWagonRow
      const wRowIdx = poppedRow !== undefined ? poppedRow : fallbackWagonRow[target.side];
      if (wRowIdx >= 0) {
        const wRow = telemetry[target.side].rows[wRowIdx];
        if (wRow) wRow.hussiteMitigated += hit.mitigatedDamage!;
      }
    },
    onAfterDamageCommit() {
      mitigatorRowsByTarget.clear();
      syncHussiteActive('a');
      syncHussiteActive('b');
    },
  };
}
