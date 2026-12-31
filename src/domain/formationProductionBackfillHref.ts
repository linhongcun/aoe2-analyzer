/**
 * 持续生产 → 阵容推荐回填链接与回执构造（issue 2636，自 formationProductionBackfill.ts 拆出）。
 */
import { buildFormationsSearch } from './formationRoute';
import type { FormationBackfillReceipt } from './formationProductionOrigin';
import { buildFormationProductionReturnOriginalHref } from './formationProductionOrigin';
import {
  diffFormationSupplySnapshots,
  snapshotFromCarriedSupply,
  STEADY_MODE_LABEL,
} from './formationProductionSupplyDiff';
import { formatFrontlineParam, hasDetinetsEligibleRow } from './frontlineRoute';
import { freeProductionTechs, type ProductionContext } from './productionCatalog';
import { isCivSupplyTech } from './productionCivSupply';
import { resolveDefaultImperialProductionTechs } from './formationProductionTechs';
import { shouldEmitExplicitZeroFeitoria } from './formationSplitBounds';
import { appendCivSupplyParams } from './productionCivSupplyCodec';
import type { ProductionSupplyConfig } from './productionSupplyTypes';
import type {
  ProductionBackfillAppliedResult,
  ProductionBackfillSupplyOptions,
  VerifiedFormationProductionOrigin,
} from './formationProductionBackfill';

export function summarizeCarriedFormationSupply(supply: ProductionSupplyConfig | undefined): string[] {
  if (!supply?.enabled) return [];
  const labels: string[] = [];
  if (supply.relics !== '0') labels.push(`圣物（${supply.relics} 件）`);
  if (supply.atheism) labels.push('无神论');
  const cs = supply.civSpecific;
  if (cs?.feitoria && cs.feitoria !== '0') labels.push(`大商站（${cs.feitoria} 座）`);
  if (cs?.churchAura?.length) labels.push('强化教堂光环');
  if ((cs?.millSheep && cs.millSheep !== '0') || (cs?.millCows && cs.millCows !== '0')) labels.push('磨坊驻扎牲畜');
  if (cs?.tuntian) {
    labels.push(cs.tuntianSoldiers && cs.tuntianSoldiers !== '0' ? `屯田（${cs.tuntianSoldiers} 名陆军）` : '屯田');
  }
  if (cs?.vineyards) labels.push('勃艮第葡萄园');
  if (cs?.paperMoney) labels.push('纸币');
  return labels;
}

export function appendCarriedFormationSupplyParams(
  query: URLSearchParams,
  supply: ProductionSupplyConfig | undefined,
): void {
  if (!supply?.enabled) return;
  if (supply.relics !== '0') query.set('relics', supply.relics);
  if (supply.atheism) query.set('ath', '1');
  const cs = supply.civSpecific;
  appendCivSupplyParams(query, cs);
  if (cs?.vineyards === true) query.set('vin', '1');
  if (cs?.paperMoney === true) query.set('pm', '1');
  if (cs?.tuntian === true) query.set('tuntian', '1');
}

const uniqueSorted = (ids: readonly number[]) => [...new Set(ids)].sort((a, b) => a - b);

function sameIdSet(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && uniqueSorted(a).every((id, index) => id === uniqueSorted(b)[index]);
}

function sameFrontlineRows(
  a: readonly { readonly buildingId: number; readonly periodMin: number }[] | undefined,
  b: readonly { readonly buildingId: number; readonly periodMin: number }[] | undefined,
): boolean {
  const aa = a ?? [];
  const bb = b ?? [];
  return aa.length === bb.length && aa.every((r, i) => r.buildingId === bb[i]!.buildingId && r.periodMin === bb[i]!.periodMin);
}

/** 构造「应用调整」目标。非默认 stech 保留；与目标默认一致时省略；显式全清空保留 stech=none（R4 P2-2）。 */
export function buildApplyBackfillHref(
  ctx: ProductionContext,
  verified: VerifiedFormationProductionOrigin,
  applied: ProductionBackfillAppliedResult,
  options?: ProductionBackfillSupplyOptions,
): string {
  const origin = verified.origin;
  const keepNonBldgMode = options?.carryExtendedSupply === true && !applied.queueChanged && origin.prevMode !== 'bldg';
  const base = buildFormationsSearch({
    civ: origin.civ,
    age: 4,
    route: origin.route,
    ...(origin.pick ? { pick: origin.pick } : {}),
    ...(options?.carryExtendedSupply === true && origin.prevManualN !== undefined ? { n: origin.prevManualN } : {}),
    ...(applied.nextUnlocks.length ? { unlock: applied.nextUnlocks.join('.') } : {}),
    ...(applied.nextCtechs.length ? { ctech: applied.nextCtechs.join('.') } : {}),
    ...(origin.civ === 'Saxons' && applied.saxonTcCastles ? { stc: applied.saxonTcCastles } : {}),
    ...(keepNonBldgMode ? {} : { queue: applied.queue.map((row) => `${row.unit}:${row.building}:${row.count}`).join(',') }),
  });
  const query = new URLSearchParams(base.replace(/^\?/, ''));
  if (keepNonBldgMode) {
    if (origin.prevMode === 'split') { query.set('sm', 'split'); query.set('sv', String(origin.prevSplit)); }
    else if (origin.prevPace && origin.prevPace !== '3') query.set('pace', origin.prevPace);
    if (origin.prevSites?.length) query.set('sites', origin.prevSites.map((row) => `${row.unit}:${row.building}`).join(','));
  } else query.set('sm', 'bldg');
  if (applied.walk !== 3) query.set('sw', String(applied.walk));
  if (applied.farm !== 1) query.set('sf', String(applied.farm));
  if (applied.frontline?.length) {
    query.set('fb', formatFrontlineParam(applied.frontline));
    if (origin.civ === 'Slavs' && applied.frontlineDetinets && hasDetinetsEligibleRow(applied.frontline)) {
      query.set('fb455', '1');
    }
  }

  const defaults = resolveDefaultImperialProductionTechs({
    ctx,
    civ: origin.civ,
    refillUnitIds: origin.unitIds,
    rowBuildings: applied.queue.map((row) => row.building),
    activePaidUnlockIds: applied.nextUnlocks,
    activeCostTechIds: applied.nextCtechs,
  }).defaultStechIds;
  if (applied.nextStech === 'none') query.set('stech', 'none');
  else if (!sameIdSet(applied.nextStech, defaults)) query.set('stech', applied.nextStech.join('.'));
  if (origin.civ === 'Bengalis' && applied.mahayana === false) query.set('maha', '0');
  if (options?.carryExtendedSupply === true) {
    if (origin.prevReseed === true) query.set('reseed', '1');
    if (applied.carriedSupply) appendCarriedFormationSupplyParams(query, applied.carriedSupply);
    if (keepNonBldgMode && origin.prevMode === 'split') {
      const finalFeitoria =
        applied.carriedSupply?.enabled && applied.carriedSupply.civSpecific?.feitoria
          ? Number(applied.carriedSupply.civSpecific.feitoria)
          : 0;
      if (
        shouldEmitExplicitZeroFeitoria({
          civ: origin.civ,
          mode: 'split',
          splitVillagerPop: origin.prevSplit,
          feitoria: finalFeitoria,
        })
      ) {
        query.set('feit', '0');
      }
    }
  }
  return `/formations?${query.toString()}`;
}

export function buildReturnOriginalHref(verified: VerifiedFormationProductionOrigin): string {
  return buildFormationProductionReturnOriginalHref(verified.origin);
}

/** 构造生产页确认回填后交给阵容页展示的变更摘要与忽略项回执。 */
export function buildFormationBackfillReceipt(
  ctx: ProductionContext,
  verified: VerifiedFormationProductionOrigin,
  applied: ProductionBackfillAppliedResult,
  options?: ProductionBackfillSupplyOptions,
): FormationBackfillReceipt {
  const origin = verified.origin;
  const unitName = (id: number) => ctx.core.unitById[id]?.zh ?? `单位 ${id}`;
  const bldName = (id: number) => ctx.core.buildingById[id]?.zh ?? `建筑 ${id}`;
  const techName = (id: number) => ctx.core.techById[id]?.zh ?? `科技 ${id}`;
  const changes: string[] = [];

  for (const nextRow of applied.queue) {
    const prevRow = origin.sentRows.find((r) => r.unit === nextRow.unit);
    if (!prevRow) continue;
    if (prevRow.building !== nextRow.building || prevRow.count !== nextRow.count) {
      if (prevRow.building !== nextRow.building) {
        changes.push(`${unitName(nextRow.unit)}：${bldName(prevRow.building)} ${prevRow.count} 座 → ${bldName(nextRow.building)} ${nextRow.count} 座`);
      } else {
        changes.push(`${bldName(nextRow.building)}：${prevRow.count} → ${nextRow.count} 座`);
      }
    }
  }
  if (origin.sentWalk !== applied.walk) changes.push(`木金石距离：${origin.sentWalk} → ${applied.walk} 格`);
  if (origin.sentFarm !== applied.farm) changes.push(`农田距离：${origin.sentFarm} → ${applied.farm} 格`);
  if (origin.civ === 'Bengalis' && origin.sentMaha !== Boolean(applied.mahayana)) {
    changes.push(`大乘佛教：${origin.sentMaha ? '开' : '关'} → ${applied.mahayana ? '开' : '关'}`);
  }
  if (origin.civ === 'Saxons') {
    const prevStc = origin.sentStc ?? 0;
    const nextStc = applied.saxonTcCastles ?? 0;
    if (prevStc !== nextStc) changes.push(`已控城镇中心与城堡：${prevStc} → ${nextStc} 座`);
  }
  if (!sameFrontlineRows(origin.sentFb, applied.frontline)) {
    const prevTxt = origin.sentFb?.length ? origin.sentFb.map((r) => `${bldName(r.buildingId)}/${r.periodMin}分`).join('、') : '未启用';
    const nextTxt = applied.frontline?.length ? applied.frontline.map((r) => `${bldName(r.buildingId)}/${r.periodMin}分`).join('、') : '未启用';
    changes.push(`前线拍建筑：${prevTxt} → ${nextTxt}`);
  }
  if (origin.civ === 'Slavs' && Boolean(origin.sentFb455) !== Boolean(applied.frontlineDetinets)) {
    changes.push(`罗斯堡垒：${origin.sentFb455 ? '开' : '关'} → ${applied.frontlineDetinets ? '开' : '关'}`);
  }

  const freeSet = freeProductionTechs(ctx, { civ: origin.civ, age: 4 });
  const prevTechSet = new Set(origin.sentTechs.filter((id) => !freeSet.has(id) && !isCivSupplyTech(id, origin.civ)));
  const nextStechIds = applied.nextStech === 'none' ? [] : applied.nextStech;
  const nextTechSet = new Set([...applied.nextUnlocks, ...applied.nextCtechs.filter((id) => !verified.eligiblePopTechIds.includes(id)), ...nextStechIds]);
  if (origin.civ === 'Hindustanis' && origin.sentTechs.includes(506)) prevTechSet.add(506);
  const removedTechs = [...prevTechSet].filter((id) => !nextTechSet.has(id)).sort((a, b) => a - b);
  const addedTechs = [...nextTechSet].filter((id) => !prevTechSet.has(id)).sort((a, b) => a - b);
  if (removedTechs.length > 0) changes.push(`已关闭：${removedTechs.map(techName).join('、')}`);
  if (addedTechs.length > 0) changes.push(`已开启：${addedTechs.map(techName).join('、')}`);

  const carriedSupplies =
    options?.carryExtendedSupply === true ? summarizeCarriedFormationSupply(applied.carriedSupply) : undefined;
  let hasSupplyChanges = false;
  if (options?.carryExtendedSupply === true) {
    const hasPrevSnapshot = origin.prevReseed !== undefined || origin.sentSupply !== undefined;
    if (hasPrevSnapshot) {
      const supplyDiff = diffFormationSupplySnapshots(origin.sentSupply, snapshotFromCarriedSupply(applied.carriedSupply));
      hasSupplyChanges = supplyDiff.length > 0;
      changes.push(...supplyDiff);
    } else if (carriedSupplies && carriedSupplies.length > 0) {
      hasSupplyChanges = true;
      changes.push(`当前外部供给：${carriedSupplies.join('、')}`);
    }
    if (applied.targetMode !== origin.prevMode) {
      changes.push(`计算模式从 ${STEADY_MODE_LABEL[origin.prevMode]} 调到 ${STEADY_MODE_LABEL[applied.targetMode]}`);
    }
  }

  return {
    v: 1, civ: origin.civ, route: origin.route, ...(origin.pick ? { pick: origin.pick } : {}),
    changes, ignoredExternalSupplies: applied.ignoredExternalSupplies,
    extraUnits: applied.extraUnits.map(unitName), removedUnits: applied.removedUnits.map(unitName),
    missingPaidUnlocks: applied.missingPaidUnlocks.map(techName),
    ...(carriedSupplies !== undefined ? { carriedSupplies, hasSupplyChanges } : {}),
  };
}
