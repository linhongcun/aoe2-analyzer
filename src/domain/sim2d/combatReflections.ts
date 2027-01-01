/**
 * issue 2045：Phase 4 独立 Jacobi 近战反伤子 pass（严禁二次触发 onHit/onDamaged 杜绝无限递归，严格守恒 damageDealt === enemyHpLost）。
 */
import { compareMirrorTie } from './steering';
import type { RowCombatStats } from './summary';
import { SIM2D_EFFECT_KIND, type Sim2dEffectEmit, type Sim2dReflectionDamageRequest, type Sim2dRuntimeUnit, type Sim2dSide } from './types';

const EPS = 1e-9;

export interface ReflectionKillerEntry {
  attacker: Sim2dRuntimeUnit | null;
  attackerSide: Sim2dSide;
  attackerRowIndex: number;
}

export function commitPendingReflections(params: {
  reflections: Sim2dReflectionDamageRequest[];
  rowStatsOf: (attackerId: number, side: Sim2dSide, rowIndex: number) => RowCombatStats | undefined;
  killerByVictim: Map<number, ReflectionKillerEntry>;
  onDamageOccurred: () => void;
  emitEffect: (e: Sim2dEffectEmit) => void;
}): void {
  const { reflections, rowStatsOf, killerByVictim, onDamageOccurred, emitEffect } = params;
  if (!reflections.length) return;
  if (reflections.length > 1) {
    reflections.sort((a, b) => compareMirrorTie(a.target, b.target) || compareMirrorTie(a.source, b.source));
  }
  for (let i = 0; i < reflections.length; i++) {
    const r = reflections[i]!;
    const target = r.target;
    const source = r.source;
    if (!target.alive || target.hp <= EPS || !(r.damage > 0)) continue;
    const appliedRef = Math.max(0, Math.min(Math.max(0, target.hp), r.damage));
    target.hp -= r.damage;
    onDamageOccurred();
    const rs = rowStatsOf(source.id, source.side, source.rowIndex);
    if (rs && target.side !== source.side) {
      rs.damageDealt += appliedRef;
      rs.combatBreakdown.otherEnemyDamage += appliedRef;
    }
    r.onApplied?.(appliedRef);
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    emitEffect({
      kind: SIM2D_EFFECT_KIND.MeleeReflect,
      x: source.x,
      y: source.y,
      radius: Math.max(0.35, Math.min(1.6, Math.hypot(dx, dy))),
      angle: Math.atan2(dy, dx),
      duration: 0.22,
    });
    if (target.hp <= EPS && !killerByVictim.has(target.id)) {
      killerByVictim.set(target.id, {
        attacker: source,
        attackerSide: source.side,
        attackerRowIndex: source.rowIndex,
      });
    }
  }
  reflections.length = 0;
}
