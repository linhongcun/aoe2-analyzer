/**
 * issue 2017：机制 ⑥ 独立副弹丸与散射（诸葛弩/钦察/胡斯派战车/楼船/玛雅胡尔切/亚美尼亚箭船 + 风琴炮 2D 全伤散射）。
 * 全部随机抽样仅消费发射者独立 rngState 且对 X 偏移乘 sideSign，保证确定性与 A/B 严格镜像对称。
 */
import { nextRand } from '../rng';
import { SIM2D_PROJ_KIND, type Sim2dHook, type Sim2dInput, type Sim2dRowSpecialConfig, type Sim2dRuntimeUnit, type Sim2dSpecialTelemetry } from '../types';

function rowSpecial(input: Sim2dInput, u: Sim2dRuntimeUnit): Sim2dRowSpecialConfig | undefined {
  const rows = u.side === 'a' ? input.a : input.b;
  return rows[u.rowIndex]?.special;
}

export function createSecondaryProjectileHook(input: Sim2dInput, telemetry: Sim2dSpecialTelemetry): Sim2dHook {
  return {
    id: 'secondary-projectile',
    onProjectileSpawn(ctx, attacker, primary) {
      if (primary.isSecondary || attacker.isDynamicSpawn) return;
      const cfg = rowSpecial(input, attacker)?.secondaryProjectile;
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

      // 独立副弹丸实体模式（7 固有 + 玛雅 485 + 亚美尼亚箭船系）
      const speed = cfg.speed ?? attacker.projectileSpeed;
      for (let k = 1; k <= cfg.count; k++) {
        const [s0, roll] = nextRand(attacker.rngState);
        attacker.rngState = s0;
        if (attacker.fighter.accuracyMode !== 'assume-hit' && attacker.fighter.acc < 1) ctx.recordStochasticRoll?.();
        const isAccurate = attacker.fighter.accuracyMode === 'assume-hit' || roll < attacker.fighter.acc;
        let targetX = baseX;
        let targetY = baseY;
        if (!isAccurate) {
          const [s1, u1] = nextRand(attacker.rngState);
          const [s2, u2] = nextRand(s1);
          attacker.rngState = s2;
          const minRDisp = (primaryTarget?.outlineRadius ?? 0) + 0.35;
          const rDisp =
            attacker.accuracyDispersion > 0
              ? Math.max(minRDisp, attacker.accuracyDispersion * distAim * 0.5)
              : Math.max(minRDisp, (0.45 * distAim) / Math.max(1, attacker.fighter.rng));
          const r = rDisp * Math.sqrt(u1);
          const theta = u2 * Math.PI * 2;
          targetX = baseX + r * Math.cos(theta) * attacker.sideSign;
          targetY = baseY + r * Math.sin(theta);
        }
        ctx.spawnProjectile({
          attackerId: attacker.id,
          startX: attacker.x - primary.dirX * 0.18 * k,
          startY: attacker.y - primary.dirY * 0.18 * k,
          targetX,
          targetY,
          primaryTargetId: primary.primaryTargetId,
          speed,
          ...(cfg.attacks ? { attackOverride: cfg.attacks } : {}),
          fullStrayDamage: false,
          isAccurate,
          exemptFromElevation: true,
          kind: SIM2D_PROJ_KIND.Secondary,
        });
      }
    },
    onHit(_ctx, attacker, target, hit) {
      if (hit.isSecondary && !hit.rangedChargeRole && Boolean(rowSpecial(input, attacker)?.secondaryProjectile)) {
        telemetry[attacker.side].secondaryHits += 1;
        const aRow = telemetry[attacker.side].rows[attacker.rowIndex];
        if (aRow) aRow.secondaryHits += 1;
        if (target.side !== attacker.side) {
          telemetry[attacker.side].secondaryDamage += hit.appliedDamage;
          if (aRow) aRow.secondaryDamage += hit.appliedDamage;
        }
      }
    },
  };
}
