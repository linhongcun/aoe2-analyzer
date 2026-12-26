/**
 * issue 2017 / issue 2628：机制 ⑥ 独立副弹丸与散射（诸葛弩/钦察/胡斯派战车/楼船/玛雅胡尔切/亚美尼亚箭船 + 高棉双箭弩穿透 + 蜀弩箭匣独立精度 + 风琴炮 2D 全伤散射）。
 * 全部随机抽样仅消费发射者独立 rngState 且对 X 偏移乘 sideSign，保证确定性与 A/B 严格镜像对称。
 */
import { nextRand } from '../rng';
import { SIM2D_PHYSICS, SIM2D_PROJ_KIND, type Sim2dHook, type Sim2dInput, type Sim2dSpecialTelemetry } from '../types';
import { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

export function createSecondaryProjectileHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  return {
    id: 'secondary-projectile',
    onProjectileSpawn(ctx, attacker, primary) {
      if (primary.isSecondary) return;
      const cfg = unitSpecialConfig(lookup, attacker)?.secondaryProjectile;
      if (!cfg || cfg.count <= 0) return;

      const primaryTarget = primary.primaryTargetId >= 0 && primary.primaryTargetId < ctx.units.length ? ctx.units[primary.primaryTargetId] : undefined;
      const baseX = primary.isAccurate ? primary.landX : primaryTarget?.alive ? primaryTarget.x : primary.landX;
      const baseY = primary.isAccurate ? primary.landY : primaryTarget?.alive ? primaryTarget.y : primary.landY;
      const distAim = Math.hypot(baseX - attacker.x, baseY - attacker.y);

      if (cfg.mode === 'scatter-self') {
        const disp = cfg.dispersion ?? attacker.accuracyDispersion ?? 0.6;
        const scatterR = Math.max(0.25, disp * Math.min(distAim, attacker.fighter.rng) * 0.16);
        for (let k = 1; k <= cfg.count; k++) {
          const [s1, u1] = nextRand(attacker.rngState);
          const [s2, u2] = nextRand(s1);
          attacker.rngState = s2;
          ctx.recordStochasticRoll?.();
          const r = scatterR * Math.sqrt(u1);
          const theta = u2 * Math.PI * 2;
          ctx.spawnProjectile({
            attackerId: attacker.id,
            startX: attacker.x - primary.dirX * 0.12 * k,
            startY: attacker.y - primary.dirY * 0.12 * k,
            targetX: baseX + r * Math.cos(theta) * attacker.sideSign,
            targetY: baseY + r * Math.sin(theta),
            primaryTargetId: primary.primaryTargetId,
            speed: attacker.projectileSpeed,
            fullStrayDamage: true,
            isAccurate: false,
            kind: SIM2D_PROJ_KIND.Secondary,
          });
        }
        return;
      }

      // 独立副弹丸实体模式（7 固有 + 玛雅 485 + 亚美尼亚箭船系 + 高棉 623 + 蜀弓手 1069）
      const speed = cfg.speed ?? attacker.projectileSpeed;
      const isPassThrough = cfg.passThrough === true;
      const hasCustomAcc = cfg.accuracy !== undefined;
      const effAcc = hasCustomAcc ? cfg.accuracy! : attacker.fighter.acc;
      const effDisp = cfg.dispersion ?? attacker.accuracyDispersion;
      const aRow = attacker.rowIndex >= 0 ? telemetry[attacker.side].rows[attacker.rowIndex] : undefined;

      for (let k = 1; k <= cfg.count; k++) {
        const [s0, roll] = nextRand(attacker.rngState);
        attacker.rngState = s0;
        const assumeHit = !hasCustomAcc && attacker.fighter.accuracyMode === 'assume-hit';
        if (!assumeHit && effAcc < 1) ctx.recordStochasticRoll?.();
        const isAccurate = assumeHit || roll < effAcc;
        let targetX = baseX;
        let targetY = baseY;
        if (!isAccurate) {
          const [s1, u1] = nextRand(attacker.rngState);
          const [s2, u2] = nextRand(s1);
          attacker.rngState = s2;
          const minRDisp = (primaryTarget?.outlineRadius ?? 0) + 0.35;
          const rDisp =
            effDisp > 0
              ? Math.max(minRDisp, effDisp * distAim * 0.5)
              : Math.max(minRDisp, (0.45 * distAim) / Math.max(1, attacker.fighter.rng));
          const r = rDisp * Math.sqrt(u1);
          const theta = u2 * Math.PI * 2;
          targetX = baseX + r * Math.cos(theta) * attacker.sideSign;
          targetY = baseY + r * Math.sin(theta);
        }
        const sx = attacker.x - primary.dirX * 0.18 * k;
        const sy = attacker.y - primary.dirY * 0.18 * k;
        const flightDist = Math.max(1e-6, Math.hypot(targetX - sx, targetY - sy));
        const maxTravelDist = isPassThrough
          ? Math.min(attacker.fighter.rng + SIM2D_PHYSICS.PASS_THROUGH_EXTRA_DIST, flightDist + SIM2D_PHYSICS.PASS_THROUGH_EXTRA_DIST)
          : flightDist;
        telemetry[attacker.side].secondaryFired += 1;
        if (aRow) aRow.secondaryFired += 1;
        ctx.spawnProjectile({
          attackerId: attacker.id,
          startX: sx,
          startY: sy,
          targetX,
          targetY,
          primaryTargetId: primary.primaryTargetId,
          speed,
          ...(isPassThrough ? { tier: 'pass-through' as const, passThroughRatioOverride: cfg.passThroughRatio ?? 0.5, maxTravelDist } : {}),
          ...(cfg.attacks ? { attackOverride: cfg.attacks } : {}),
          fullStrayDamage: false,
          isAccurate,
          exemptFromElevation: true,
          kind: SIM2D_PROJ_KIND.Secondary,
        });
      }
    },
    onHit(_ctx, attacker, target, hit) {
      if (hit.isSecondary && !hit.rangedChargeRole && Boolean(unitSpecialConfig(lookup, attacker)?.secondaryProjectile)) {
        const aRow = attacker.rowIndex >= 0 ? telemetry[attacker.side].rows[attacker.rowIndex] : undefined;
        if (hit.isPassThrough) {
          telemetry[attacker.side].secondaryPassThroughHits += 1;
          if (aRow) aRow.secondaryPassThroughHits += 1;
          if (target.side !== attacker.side) {
            telemetry[attacker.side].secondaryPassThroughDamage += hit.appliedDamage;
            if (aRow) aRow.secondaryPassThroughDamage += hit.appliedDamage;
          }
        } else {
          telemetry[attacker.side].secondaryHits += 1;
          if (aRow) aRow.secondaryHits += 1;
          if (target.side !== attacker.side) {
            telemetry[attacker.side].secondaryDamage += hit.appliedDamage;
            if (aRow) aRow.secondaryDamage += hit.appliedDamage;
          }
        }
      }
    },
  };
}
