import { civByEn } from '../../data';
import type { ArmyCostConfig } from '../../domain/armyCostConfig';
import { decodeProduction, encodeProduction, type ProductionConfig, type ProductionContext } from '../../domain/production';
import { applyProductionDraft, applyTrainTotalDraft, draftKeyFor } from '../../domain/productionDraft';
import { productionMode, TRAIN_COMPARE_ENTRY } from '../../domain/productionMode';
import { isDefaultProduction, productionToTrainTotal, trainTotalToProduction, type ProductionTransferNotice } from '../../domain/productionTransfer';
import { evaluateTrainTotal, emptyTrainTotal, encodeTrainTotal, type TrainTotalConfig } from '../../domain/trainTotal';
import { summarizeTrainTotalHeroState } from './productionHeroPolicy';
import { productionTransferState } from '../../shared/utils/productionTransferState';
import { armyContextQuery, decodeArmyCost } from './armyCostCodec';
import { productionContextChangeFor, type ProductionDrafts } from './productionDrafts';
import type { ProductionModeKey, ProductionModeTransfer } from './ProductionModeNav';
import { availableTrainingCivs } from './trainCompareModel';
import { decodeTrainCompare } from './trainCompareCodec';
import { decodeTrainTotal } from './trainTotalCodec';

function transferSubtitle(
  restored: number,
  pending: number,
  skipped: number,
  pendingVerb: '待填' | '新建',
  fallback: string,
): string {
  if (restored > 0 && pending > 0 && skipped > 0) {
    return `恢复${restored} · ${pendingVerb}${pending} · 跳过${skipped}`;
  }
  const parts: string[] = [];
  if (restored > 0) parts.push(`恢复 ${restored} 行`);
  if (pending > 0) parts.push(pendingVerb === '待填' ? `${pending} 行待填` : `${pending} 行各 1 座`);
  if (skipped > 0) parts.push(`跳过 ${skipped} 行`);
  return parts.length ? parts.join(' · ') : fallback;
}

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
  const link = (query: string, notice: ProductionTransferNotice | null = null, subtitle?: string): ProductionModeTransfer => ({
    to: '/production?' + query,
    state: productionTransferState(notice),
    subtitle,
  });
  const isolated = current === 'compare' || productionMode(search).kind === 'error';
  const shared = isolated ? '' : armyContextQuery(search);
  const unitName = (unit: number) => ctx?.core.unitById[unit]?.zh ?? `单位 ${unit}`;
  const techNames = (ids: number[]) => ids.map((id) => ctx?.core.techById[id]?.zh ?? `科技 ${id}`);
  const army = drafts.armyCost && decodeArmyCost(drafts.armyCost.search).config;
  if (current !== 'army') {
    if (army && drafts.armyCost) {
      out.army = link(
        drafts.armyCost.search,
        {
          source: 'army-cost',
          civ: army.civ,
          age: +army.age,
          rowCount: army.rows.length,
          doneCount: army.done.length,
          targetCount: army.targets.length,
        },
        '恢复账本',
      );
    } else if (isolated) {
      out.army = drafts.armyContext
        ? link(
            new URLSearchParams({ mode: 'army-cost', civ: drafts.armyContext.civ, age: drafts.armyContext.age }).toString(),
            null,
            '同文明时代新账',
          )
        : link('mode=army-cost', null, '新开空账');
    } else {
      out.army = link('mode=army-cost' + (shared ? '&' + shared : ''), null, shared ? '同文明时代新账' : '新开空账');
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
      isFixed ? '10 骑士起算' : '恢复对照',
    );
  }
  const lastProduction = drafts.lastProductionKey ? drafts.production[drafts.lastProductionKey] : undefined;
  if (isolated || (current === 'army' && !armyConfig)) {
    if (current !== 'legacy') {
      out.legacy = lastProduction
        ? link(lastProduction.search, null, '恢复生产')
        : { to: '/production', state: null, subtitle: '默认生产' };
    }
    if (current !== 'total') {
      out.total = drafts.lastTrainTotal
        ? link(drafts.lastTrainTotal.search, null, '恢复训练')
        : link('mode=train-total', null, '新开空表');
    }
  }
  if (armyConfig) {
    const key = draftKeyFor(armyConfig.civ, +armyConfig.age);
    out.legacy =
      key && drafts.production[key]
        ? link(drafts.production[key].search, null, '恢复生产')
        : shared
          ? link(shared, null, '仅文明和时代')
          : { to: '/production', state: null, subtitle: '默认生产' };
    out.total =
      key && drafts.trainTotal[key]
        ? link(drafts.trainTotal[key].search, null, '恢复训练')
        : link('mode=train-total' + (shared ? '&' + shared : ''), null, shared ? '仅文明和时代' : '新开空表');
  }
  if (!ctx) return out;
  if (productionConfig) {
    const base = productionToTrainTotal(ctx, productionConfig);
    const key = draftKeyFor(productionConfig.civ, productionConfig.age);
    const stored = key && drafts.trainTotal[key];
    const draft = stored ? decodeTrainTotal(stored.search).config : null;
    const defaults = isDefaultProduction(productionConfig);
    if (defaults && !draft) out.total = link(encodeTrainTotal(emptyTrainTotal()), null, '新开空表');
    else {
      const target = draft ? (defaults ? { ...draft, techs: base.config.techs } : applyTrainTotalDraft(base.config, draft).config) : base.config;
      const restoredLines = target.rows.filter((r) => r.qty).map((r) => ({ unitId: r.unit, name: unitName(r.unit), qty: r.qty }));
      const pendingLines = target.rows.filter((r) => !r.qty).map((r) => ({ unitId: r.unit, name: unitName(r.unit), kind: 'qty' as const }));
      const skipped = base.notice?.source === 'production' ? base.notice.skipped : [];
      const subtitle =
        defaults && draft
          ? '恢复训练'
          : transferSubtitle(restoredLines.length, pendingLines.length, skipped.length, '待填', draft ? '恢复训练' : '新开空表');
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
              skipped,
            },
        subtitle,
      );
    }
  }
  if (trainTotalConfig) {
    const heroState = summarizeTrainTotalHeroState(evaluateTrainTotal(ctx, trainTotalConfig).lines);
    if (heroState.hasHeroError) {
      out.legacy = { to: '', state: null, subtitle: '先修正数量', disabled: true };
    } else {
      const base = trainTotalToProduction(ctx, trainTotalConfig);
      const skipped = base.notice?.source === 'total' ? base.notice.skipped : [];
      const count = base.notice?.source === 'total' ? base.notice.count : 0;
      const heroSkipped = skipped.some((s) => s.reason === 'hero');
      const allHero = heroSkipped && count === 0 && skipped.every((s) => s.reason === 'hero' || s.reason === 'pending');
      if (allHero) {
        out.legacy = { to: '', state: null, subtitle: '英雄不持续生产', disabled: true };
      } else {
        const key = draftKeyFor(trainTotalConfig.civ, trainTotalConfig.age);
        const stored = key && drafts.production[key];
        const applied = stored ? applyProductionDraft(ctx, base.config, decodeProduction(stored.search).config) : null;
        const target = applied ? { ...applied.config, rows: count ? applied.config.rows : base.config.rows } : base.config;
        const lines = count ? (applied?.facts.lines ?? []) : [];
        const restoredLines = lines.filter((r) => !r.pending);
        const pendingLines = target.rows
          .slice(0, count)
          .filter((r) => !restoredLines.some((l) => l.unitId === r.unit))
          .map((r) => ({ unitId: r.unit, name: unitName(r.unit), buildingName: ctx.core.buildingById[r.building]?.zh, kind: 'default-building' as const }));
        const subtitle = heroSkipped && count > 0
          ? `仅带 ${count} 行常规兵`
          : transferSubtitle(restoredLines.length, pendingLines.length, skipped.length, '新建', applied ? '恢复生产' : '默认生产');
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
                skipped,
                walk: applied?.config.walk,
                farm: applied?.config.farm,
              },
          subtitle,
        );
      }
    }
  }
  return out;
}
