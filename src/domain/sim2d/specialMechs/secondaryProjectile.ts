/**
 * issue 2017 / issue 2628：机制 ⑥ 独立副弹丸与散射（诸葛弩/钦察/胡斯派战车/楼船/玛雅胡尔切/亚美尼亚箭船 + 高棉双箭弩穿透 + 蜀弩箭匣独立精度 + 风琴炮 2D 全伤散射）。
 * 全部随机抽样仅消费发射者独立 rngState 且对 X 偏移乘 sideSign，保证确定性与 A/B 严格镜像对称。
 */
import { spawnSingleSecondaryEntityProjectile, startSecondaryBurst, type Sim2dSecondaryProjectileHost } from '../combatBurst';
import { nextRand } from '../rng';
import { SIM2D_PROJ_KIND, type Sim2dHook, type Sim2dInput, type Sim2dSpecialTelemetry } from '../types';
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
        const aRow = attacker.rowIndex >= 0 ? telemetry[attacker.side].rows[attacker.rowIndex] : undefined;
        for (let k = 1; k <= cfg.count; k++) {
          const [s1, u1] = nextRand(attacker.rngState);
          const [s2, u2] = nextRand(s1);
          attacker.rngState = s2;
          ctx.recordStochasticRoll?.();
          const r = scatterR * Math.sqrt(u1);
          const theta = u2 * Math.PI * 2;
          telemetry[attacker.side].secondaryFired += 1;
          if (aRow) aRow.secondaryFired += 1;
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
      if (cfg.burstStepSeconds && cfg.burstStepSeconds > 0) {
        startSecondaryBurst(attacker, primary, cfg);
        return;
      }
      const spawnHost: Sim2dSecondaryProjectileHost = {
        spawnProjectile: (req) => ctx.spawnProjectile(req),
        ...(ctx.recordStochasticRoll ? { recordStochasticRoll: ctx.recordStochasticRoll } : {}),
        telemetry,
      };
      for (let k = 1; k <= cfg.count; k++) {
        spawnSingleSecondaryEntityProjectile(spawnHost, attacker, primaryTarget, baseX, baseY, primary.dirX, primary.dirY, k, cfg);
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
