import { civByEn } from '../../data';
import type { ArmyCostConfig } from '../../domain/armyCostConfig';
import { decodeProduction, encodeProduction, type ProductionConfig, type ProductionContext } from '../../domain/production';
import { applyProductionDraft, applyTrainTotalDraft, draftKeyFor } from '../../domain/productionDraft';
import { productionMode, TRAIN_COMPARE_ENTRY } from '../../domain/productionMode';
import { isDefaultProduction, productionToTrainTotal, trainTotalToProduction, type ProductionTransferNotice } from '../../domain/productionTransfer';
import { emptyTrainTotal, encodeTrainTotal, type TrainTotalConfig } from '../../domain/trainTotal';
import { productionTransferState } from '../../shared/utils/productionTransferState';
import { armyContextQuery, decodeArmyCost } from './armyCostCodec';
import { productionContextChangeFor, type ProductionDrafts } from './productionDrafts';
import type { ProductionModeKey, ProductionModeTransfer } from './ProductionModeNav';
import { availableTrainingCivs } from './trainCompareModel';
import { decodeTrainCompare } from './trainCompareCodec';
import { decodeTrainTotal } from './trainTotalCodec';

export function buildProductionTargets({
  ctx,
  current,
  search,
  productionConfig,
  trainTotalConfig,
  armyConfig,
  drafts,
}: {
  ctx: ProductionContext | null;
  current: ProductionModeKey;
  search: string;
  productionConfig?: ProductionConfig;
  trainTotalConfig?: TrainTotalConfig;
  armyConfig?: ArmyCostConfig;
  drafts: ProductionDrafts;
}): Partial<Record<ProductionModeKey, ProductionModeTransfer>> {
  const out: Partial<Record<ProductionModeKey, ProductionModeTransfer>> = {};
  const link = (query: string, notice: ProductionTransferNotice | null = null) => ({ to: '/production?' + query, state: productionTransferState(notice) });
  const isolated = current === 'compare' || productionMode(search).kind === 'error';
  const shared = isolated ? '' : armyContextQuery(search);
  const unitName = (unit: number) => ctx?.core.unitById[unit]?.zh ?? `单位 ${unit}`;
  const techNames = (ids: number[]) => ids.map((id) => ctx?.core.techById[id]?.zh ?? `科技 ${id}`);
  const army = drafts.armyCost && decodeArmyCost(drafts.armyCost.search).config;
  if (current !== 'army') {
    if (army && drafts.armyCost) {
      out.army = link(drafts.armyCost.search, {
        source: 'army-cost',
        civ: army.civ,
        age: +army.age,
        rowCount: army.rows.length,
        doneCount: army.done.length,
        targetCount: army.targets.length,
      });
    } else if (isolated) {
      out.army = drafts.armyContext
        ? link(new URLSearchParams({ mode: 'army-cost', civ: drafts.armyContext.civ, age: drafts.armyContext.age }).toString())
        : link('mode=army-cost');
    } else {
      out.army = link('mode=army-cost' + (shared ? '&' + shared : ''));
    }
  }
  const compare = drafts.trainCompare && decodeTrainCompare(drafts.trainCompare.search).config;
  if (compare && drafts.trainCompare && current !== 'compare' && ctx) {
    const isFixed = link(drafts.trainCompare.search).to === TRAIN_COMPARE_ENTRY;
    out.compare = link(
      drafts.trainCompare.search,
      isFixed
        ? null
        : {
            source: 'train-compare',
            unitName: unitName(compare.unit),
            n: compare.n,
            civNames: (compare.civs ?? availableTrainingCivs(ctx, compare.unit)).map((civ) => civByEn(civ)?.zh ?? civ),
          },
    );
  }
  const lastProduction = drafts.lastProductionKey ? drafts.production[drafts.lastProductionKey] : undefined;
  if (isolated || (current === 'army' && !armyConfig)) {
    if (current !== 'legacy') out.legacy = lastProduction ? link(lastProduction.search) : { to: '/production', state: null };
    if (current !== 'total') out.total = drafts.lastTrainTotal ? link(drafts.lastTrainTotal.search) : link('mode=train-total');
  }
  if (armyConfig) {
    const key = draftKeyFor(armyConfig.civ, +armyConfig.age);
    out.legacy = key && drafts.production[key] ? link(drafts.production[key].search) : shared ? link(shared) : { to: '/production', state: null };
    out.total = key && drafts.trainTotal[key] ? link(drafts.trainTotal[key].search) : link('mode=train-total' + (shared ? '&' + shared : ''));
  }
  if (!ctx) return out;
  if (productionConfig) {
    const base = productionToTrainTotal(ctx, productionConfig);
    const key = draftKeyFor(productionConfig.civ, productionConfig.age);
    const stored = key && drafts.trainTotal[key];
    const draft = stored ? decodeTrainTotal(stored.search).config : null;
    const defaults = isDefaultProduction(productionConfig);
    if (defaults && !draft) out.total = link(encodeTrainTotal(emptyTrainTotal()));
    else {
      const target = draft ? (defaults ? { ...draft, techs: base.config.techs } : applyTrainTotalDraft(base.config, draft).config) : base.config;
      const restoredLines = target.rows.filter((r) => r.qty).map((r) => ({ unitId: r.unit, name: unitName(r.unit), qty: r.qty }));
      const pendingLines = target.rows.filter((r) => !r.qty).map((r) => ({ unitId: r.unit, name: unitName(r.unit), kind: 'qty' as const }));
      out.total = link(
        encodeTrainTotal(target),
        !draft && !base.notice
          ? null
          : {
              source: 'production',
              count: target.rows.length,
              civ: target.civ,
              age: target.age!,
              techNames: techNames(target.techs),
              transferKind: draft && (defaults || restoredLines.length) ? (pendingLines.length && !defaults ? 'mixed' : 'restored') : 'initial',
              contextChange: draft ? undefined : productionContextChangeFor(drafts.lastContextChange, 'production', target.civ, target.age),
              restoredLines,
              pendingLines,
              skipped: base.notice?.source === 'production' ? base.notice.skipped : [],
            },
      );
    }
  }
  if (trainTotalConfig) {
    const base = trainTotalToProduction(ctx, trainTotalConfig);
    const key = draftKeyFor(trainTotalConfig.civ, trainTotalConfig.age);
    const stored = key && drafts.production[key];
    const applied = stored ? applyProductionDraft(ctx, base.config, decodeProduction(stored.search).config) : null;
    const count = base.notice?.source === 'total' ? base.notice.count : 0;
    // The fallback villager is not a transferred unit. Only the distances can be restored when nothing carried.
    const target = applied ? { ...applied.config, rows: count ? applied.config.rows : base.config.rows } : base.config;
    const lines = count ? (applied?.facts.lines ?? []) : [];
    const restoredLines = lines.filter((r) => !r.pending);
    const pendingLines = target.rows
      .slice(0, count)
      .filter((r) => !restoredLines.some((l) => l.unitId === r.unit))
      .map((r) => ({ unitId: r.unit, name: unitName(r.unit), buildingName: ctx.core.buildingById[r.building]?.zh, kind: 'default-building' as const }));
    out.legacy = link(
      encodeProduction(target),
      !applied && !base.notice
        ? null
        : {
            source: 'total',
            count,
            civ: target.civ,
            age: target.age,
            techNames: techNames(target.techs),
            transferKind: restoredLines.length ? (pendingLines.length ? 'mixed' : 'restored') : 'initial',
            contextChange: applied ? undefined : productionContextChangeFor(drafts.lastContextChange, 'train-total', target.civ, target.age),
            restoredLines,
            pendingLines,
            skipped: base.notice?.source === 'total' ? base.notice.skipped : [],
            walk: applied?.config.walk,
            farm: applied?.config.farm,
          },
    );
  }
  return out;
}
