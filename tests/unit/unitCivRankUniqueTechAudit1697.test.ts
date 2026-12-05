/** issue 1697：单位对照独特科技披露全量重算审计与数据指纹。 */
import { describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { finiteOr } from '../../src/domain/civRankShared';
import { costSum } from '../../src/domain/duel';
import { applicableTrainingTechs, quoteTraining, selectTrainingIds } from '../../src/domain/duelTrainingCost';
import { makeSimContext, simTechs, simulate } from '../../src/domain/simulator';
import { buildUnitCivRank, quantizeRankMetric, RANK_METRIC_COLS, type RankMetricCol } from '../../src/domain/unitCivRank';

const trees = await loadTrees();
const ctx = makeSimContext(CORE.techs, trees);
const DIRECT_COLS = RANK_METRIC_COLS.map((m) => m.col).filter((col) => col !== 'dps');

describe('#1697 独特科技披露全量重算审计', () => {
  it('89 单位 × 172 个有效时代 × 5,504 行：490 候选、300 命中、295 命中行、52 科技、11 列指纹精确', () => {
    const multi = CORE.units.filter((u) => u.civs.length >= 2);
    let pairCount = 0;
    let rowCount = 0;
    let candidateCount = 0;
    let hitCount = 0;
    let hitRows = 0;
    let doubleHitRows = 0;
    let twoSelectedRows = 0;
    const hitTechs = new Set<number>();
    const hitCols = new Set<RankMetricCol>();

    for (const u of multi) {
      const imp = buildUnitCivRank(ctx, u, 4);
      for (const age of imp.availableAges) {
        pairCount++;
        const res = buildUnitCivRank(ctx, u, age);
        for (const row of res.rows) {
          rowCount++;
          const uniqueInSel = row.selTechIds.filter((id) => ctx.techs.find((t) => t.id === id)?.type === 'UniqueTech');
          candidateCount += uniqueInSel.length;
          if (uniqueInSel.length === 2) twoSelectedRows++;
          const groups = row.uniqueTechs ?? [];
          hitCount += groups.length;
          if (groups.length) hitRows++;
          if (groups.length === 2) doubleHitRows++;
          expect(groups.map((t) => [t.researchAge, t.techId])).toEqual(
            [...groups.map((t) => [t.researchAge, t.techId])].sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!),
          );

          // 不经被测函数，按行同源输入独立重算每个命中组的 before/after。
          const avail = groups.length ? simTechs(ctx, u, row.civ) : [];
          const costs = groups.length ? applicableTrainingTechs(ctx, u, row.civ, age) : [];
          const sel = selectTrainingIds('f', avail, age, costs, row.civ, u.id, u.chargeType ?? 0, u.combatAbility ?? 0, u.cls);
          const ok = new Set(avail.map((x) => x.t.id));
          const techById = new Map<number, (typeof avail)[number]['t']>();
          for (const item of avail) techById.set(item.t.id, item.t);
          for (const item of costs) techById.set(item.tech.id, item.tech);

          for (const tech of groups) {
            hitTechs.add(tech.techId);
            expect(tech.metrics.length).toBeGreaterThan(0);
            expect(new Set(tech.metrics.map((m) => m.col)).size).toBe(tech.metrics.length);
            expect(tech.metrics.at(-1)?.col === 'dps' || !tech.metrics.some((m) => m.col === 'dps')).toBe(true);
            const selWithout = new Set(sel);
            selWithout.delete(tech.techId);
            const s0 = simulate(ctx, u, row.civ, age, selWithout, new Set(), undefined, 0);
            const isCostTech = costs.some((c) => c.tech.id === tech.techId);
            const q0 = isCostTech ? quoteTraining(u, row.civ, age, selWithout, costs, ok) : null;
            const before: Record<RankMetricCol, number | null> = {
              hp: finiteOr(s0.hp),
              atk: res.combatKind === 'non-attacking' ? null : finiteOr(s0.atk),
              rof: res.combatKind === 'normal' && Number.isFinite(s0.rof) && s0.rof > 0 ? s0.rof : null,
              dps: null,
              ma: finiteOr(s0.ma),
              pa: finiteOr(s0.pa),
              rng: res.applicableCols.includes('rng') ? finiteOr(s0.rng) : null,
              spd: finiteOr(s0.spd),
              totalCost: q0 ? finiteOr(costSum(q0.price.cost)) : row.totalCost,
              gold: q0 ? finiteOr(q0.price.cost.Gold ?? 0) : row.gold,
              bt: finiteOr(s0.bt),
            };
            before.dps = res.combatKind === 'normal' && before.atk !== null && before.rof !== null ? before.atk / before.rof : null;
            for (const metric of tech.metrics) {
              hitCols.add(metric.col);
              const expectedBefore = before[metric.col];
              expect(expectedBefore).not.toBeNull();
              expect(quantizeRankMetric(metric.col, metric.before), `${u.id}@${age}:${row.civ}:${tech.techId}:${metric.col} before`).toBe(
                quantizeRankMetric(metric.col, expectedBefore!),
              );
              expect(quantizeRankMetric(metric.col, metric.after), `${u.id}@${age}:${row.civ}:${tech.techId}:${metric.col} after`).toBe(
                quantizeRankMetric(metric.col, row[metric.col]!),
              );
              expect(quantizeRankMetric(metric.col, metric.before)).not.toBe(quantizeRankMetric(metric.col, metric.after));
            }
            // 直接属性顺序继承表列，dps 恒末位。
            const cols = tech.metrics.map((m) => m.col).filter((c) => c !== 'dps');
            expect(cols).toEqual([...cols].sort((a, b) => DIRECT_COLS.indexOf(a) - DIRECT_COLS.indexOf(b)));
            if (tech.mechDetails.length) expect(row.modeledMechs?.some((m) => m.techId === tech.techId) ?? false).toBe(false);
          }
        }
      }
    }

    expect(multi.length).toBe(89);
    expect(pairCount).toBe(172);
    expect(rowCount).toBe(5504);
    expect(candidateCount).toBe(490);
    expect(hitCount).toBe(300);
    expect(hitRows).toBe(295);
    expect(doubleHitRows).toBe(5);
    expect(twoSelectedRows).toBe(12);
    expect(hitTechs.size).toBe(52);
    expect(hitCols.size).toBe(11);
  }, 20000);
});
