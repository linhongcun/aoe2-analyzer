/**
 * 沙盘稳态生产告警精确过滤器（Issue 2388）：
 * - 零改动 production.ts / realCost.ts / gatherRate.ts / RealCost.tsx；
 * - 精确复算 calculateProduction 内 mergeProductionEcoWarnings 产生的 realCost 采集未计入告警集合，
 *   按集合精确相等阻断 realCost 采集侧假误报，完整保留训练费用、周期、解锁与团队经济等真实告警；
 * - 沙盘自身确有未建模经济边界（波兰大庄园 10% 瞬收）按 buildSim 真实覆盖口径补充单源提示。
 */
import { civByEn } from '../../data/index';
import { litTreeIds } from '../availabilityAge';
import type { EcoData } from '../buildSim';
import { DAT } from '../datEffects';
import { POLISH_OPENING_NOTE, polishContext } from '../polishEconomy';
import {
  effectiveProductionTechs,
  mergeProductionEcoWarnings,
  type ProductionConfig,
  type ProductionContext,
} from '../production';
import { gatherModel, gatherUnsupportedSources } from '../realCost';

const PROD_FARM_CAPACITY_WARNING =
  '磨坊科技的农田食物容量收益未计入；本模型不计农田补种，重犁携带量效果仍按数据计入。';

export function filterSandboxProductionWarnings(
  ctx: ProductionContext,
  config: ProductionConfig,
  rawWarnings: readonly string[],
  eco: EcoData,
): string[] {
  const sel = effectiveProductionTechs(ctx, config);
  const gatherOpts = { techIds: sel, availableTechIds: litTreeIds(ctx.trees, config.civ, 't') };
  const gather = gatherModel(config.age, config.civ, {
    ...gatherOpts,
    walkTiles: config.walk,
    farmTiles: config.farm,
    includeCivEcoTechs: true,
  });
  const civ = civByEn(config.civ);
  const appliedSources = new Set(gather.applied.map((x) => x.source));
  const unsupportedGather = gatherUnsupportedSources(config.age, config.civ, gatherOpts);
  const realCostGatherWarnings = new Set(
    mergeProductionEcoWarnings(unsupportedGather, civ?.bon ?? [], appliedSources, DAT.civs[config.civ]?.bonus ?? []),
  );

  const out: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rawWarnings.length; i++) {
    const w = rawWarnings[i]!;
    if (w === PROD_FARM_CAPACITY_WARNING || realCostGatherWarnings.has(w) || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  if (config.civ === 'Poles' && polishContext(eco).complete && !seen.has(POLISH_OPENING_NOTE)) {
    out.push(POLISH_OPENING_NOTE);
  }
  return out;
}
