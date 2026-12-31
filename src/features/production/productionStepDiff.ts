import { quoteFrontlineSpend } from '../../domain/frontlineBuildings';
import {
  calculateProduction,
  PRODUCTION_RES,
  type ProductionConfig,
  type ProductionContext,
  type ProductionLine,
  type ProductionResult,
} from '../../domain/production';
import { formatProductionNumber as num } from '../../domain/formatTime';
import type { GatherRes } from '../../domain/realCost';
import { RES_ZH } from '../../domain/ratings';
import type { RelicIncomeData } from '../../domain/relicIncome';

export type ProductionControlKind = 'unit' | 'building' | 'count-dec' | 'count-input' | 'count-inc' | 'add';
export type ProductionStepKind = 'add' | 'delete' | 'unit' | 'building' | 'count';

export interface ProductionFocusTarget { rowKey: string | null; rowIndex: number; control: ProductionControlKind; }

export interface ProductionStepRecord {
  kind: ProductionStepKind;
  rowIndex: number;
  rowKey: string | null;
  prevSearch: string;
  prevConfig: ProductionConfig;
  prevRowKeys: string[];
  afterSearch: string;
  afterConfig: ProductionConfig;
  focusAfterUndo: ProductionFocusTarget;
  labelPrefix?: '需求' | '第';
}

export interface ProductionStepResourceDelta {
  key: GatherRes;
  label: string;
  beforeSpend: number;
  afterSpend: number;
  spendDelta: number;
  beforeVillagers: number;
  afterVillagers: number;
  villagersDelta: number;
  hasNetGap: boolean;
  beforeNetGap: number;
  afterNetGap: number;
  netGapDelta: number;
}

export interface ProductionStepDiffView {
  kind: ProductionStepKind;
  crossesEmpty: boolean;
  rowLabel: string;
  headline: string;
  headlineSr: string;
  actionParts: { prefix?: string; before: string; after?: string; suffix?: string };
  outputParts: { before: string; after?: string; suffix?: string } | null;
  beforeTotal: number;
  afterTotal: number;
  totalDelta: number;
  resources: ProductionStepResourceDelta[];
  unchangedCount: number;
  announcement: string;
}

const EPS = 1e-9;

export function cloneProductionConfig(config: ProductionConfig): ProductionConfig {
  const cs = config.supply?.civSpecific;
  return {
    ...config,
    techs: [...config.techs],
    rows: config.rows.map((row) => ({ ...row })),
    ...(config.frontline ? { frontline: config.frontline.map((row) => ({ ...row })) } : {}),
    ...(config.supply
      ? {
          supply: {
            ...config.supply,
            fishTechs: [...config.supply.fishTechs],
            ...(cs ? { civSpecific: { ...cs, ...(cs.churchAura ? { churchAura: [...cs.churchAura] } : {}) } } : {}),
          },
        }
      : {}),
  };
}

export const formatSignedDelta = (value: number): string =>
  Math.abs(value) <= EPS ? '0' : value > 0 ? `+${num(value)}` : `−${num(Math.abs(value))}`;

export function describeSignedChange(value: number, unit = ''): string {
  if (Math.abs(value) <= EPS) return '不变';
  const suffix = unit ? ` ${unit}` : '';
  return value > 0 ? `增加 ${num(value)}${suffix}` : `减少 ${num(Math.abs(value))}${suffix}`;
}

export function matchProductionLines(
  config: ProductionConfig,
  result: ProductionResult,
  rowStates: readonly { unitInvalid: boolean; buildingInvalid: boolean; countInvalid: boolean }[],
): (ProductionLine | undefined)[] {
  let cursor = 0;
  return config.rows.map((row, index) => {
    const state = rowStates[index];
    if (!state || state.unitInvalid || state.buildingInvalid || state.countInvalid) return undefined;
    const match = (line: ProductionLine | undefined) => line && line.unit.id === row.unit && line.building === row.building && line.count === +row.count;
    const candidate = result.lines[cursor];
    if (match(candidate)) { cursor += 1; return candidate; }
    return result.lines.find(match);
  });
}

const unitName = (ctx: ProductionContext, unitId: number) => ctx.core.unitById[unitId]?.zh ?? `单位 ${unitId}`;
const buildingName = (ctx: ProductionContext, buildingId: number) => ctx.core.buildingById[buildingId]?.zh ?? `建筑 ${buildingId}`;

export function computeProductionStepDiff(
  ctx: ProductionContext,
  record: ProductionStepRecord | null,
  currentConfig: ProductionConfig,
  relicData: RelicIncomeData | null,
  relicBlocked: boolean,
): ProductionStepDiffView | null {
  if (!record || relicBlocked || JSON.stringify(record.afterConfig) !== JSON.stringify(currentConfig)) return null;
  const beforeFrontline = quoteFrontlineSpend(ctx, record.prevConfig);
  const afterFrontline = quoteFrontlineSpend(ctx, record.afterConfig);
  const beforeResult = calculateProduction(ctx, record.prevConfig, { relicData, ...(beforeFrontline ? { frontline: beforeFrontline } : {}) });
  const afterResult = calculateProduction(ctx, record.afterConfig, { relicData, ...(afterFrontline ? { frontline: afterFrontline } : {}) });
  if (beforeResult.errors.length > 0 || afterResult.errors.length > 0) return null;

  const rowLabel = record.labelPrefix === '第' ? `第 ${record.rowIndex + 1} 行` : `需求 ${record.rowIndex + 1}`;
  const prevRow = record.prevConfig.rows[record.rowIndex];
  const afterRow = record.afterConfig.rows[record.rowIndex];
  const rowDesc = (verb: string, r: NonNullable<typeof prevRow>) => `${verb} ${unitName(ctx, r.unit)} · ${buildingName(ctx, r.building)} ${r.count} 座`;

  if (record.prevConfig.rows.length === 0 || record.afterConfig.rows.length === 0) {
    const added = record.kind === 'add' && afterRow;
    const actionTarget = added ? `新增 ${unitName(ctx, afterRow.unit)}` : prevRow ? `删除 ${unitName(ctx, prevRow.unit)}` : '调整需求';
    const actionText = added ? rowDesc('新增', afterRow) : prevRow ? rowDesc('删除', prevRow) : actionTarget;
    return {
      kind: record.kind, crossesEmpty: true, rowLabel,
      headline: `上一步 · ${actionTarget}`, headlineSr: `上一步，${actionTarget}`,
      actionParts: { before: actionText }, outputParts: null,
      beforeTotal: beforeResult.total, afterTotal: afterResult.total, totalDelta: afterResult.total - beforeResult.total,
      resources: [], unchangedCount: PRODUCTION_RES.length,
      announcement: `${rowLabel}已调整，当前${record.afterConfig.rows.length ? `配置 ${num(afterResult.total)} 人` : '暂无生产需求'}。`,
    };
  }

  const beforeLine = beforeResult.lines[record.rowIndex];
  const afterLine = afterResult.lines[record.rowIndex];
  let actionParts: ProductionStepDiffView['actionParts'] = { before: '' };
  let outputParts: ProductionStepDiffView['outputParts'] = null;
  const rateChange = () =>
    beforeLine && afterLine
      ? { before: num(beforeLine.perMinute), after: `${num(afterLine.perMinute)} 名/分`, suffix: `（${formatSignedDelta(afterLine.perMinute - beforeLine.perMinute)}）` }
      : null;

  if (record.kind === 'add' && afterRow) {
    actionParts = { before: rowDesc('新增', afterRow) };
    if (afterLine) outputParts = { before: `+${num(afterLine.perMinute)} 名/分` };
  } else if (record.kind === 'delete' && prevRow) {
    actionParts = { before: rowDesc('删除', prevRow) };
    if (beforeLine) outputParts = { before: `−${num(beforeLine.perMinute)} 名/分` };
  } else if (record.kind === 'unit' && prevRow && afterRow) {
    const prevUnit = unitName(ctx, prevRow.unit), nextUnit = unitName(ctx, afterRow.unit);
    actionParts = { before: prevUnit, after: nextUnit, ...(prevRow.building !== afterRow.building ? { suffix: `（改用${buildingName(ctx, afterRow.building)}）` } : {}) };
    if (beforeLine && afterLine) outputParts = { before: `${prevUnit} −${num(beforeLine.perMinute)} 名/分，${nextUnit} +${num(afterLine.perMinute)} 名/分` };
  } else if (record.kind === 'building' && prevRow && afterRow) {
    actionParts = { prefix: `${unitName(ctx, afterRow.unit)} · `, before: buildingName(ctx, prevRow.building), after: buildingName(ctx, afterRow.building) };
    outputParts = rateChange();
  } else if (prevRow && afterRow) {
    actionParts = { prefix: `${unitName(ctx, afterRow.unit)} · ${buildingName(ctx, afterRow.building)} `, before: prevRow.count, after: `${afterRow.count} 座` };
    outputParts = rateChange();
  }

  const resources: ProductionStepResourceDelta[] = [];
  for (const key of PRODUCTION_RES) {
    const beforeRes = beforeResult.resources.find((r) => r.key === key)!;
    const afterRes = afterResult.resources.find((r) => r.key === key)!;
    const spendDelta = afterRes.spend - beforeRes.spend;
    const villagersDelta = afterRes.rounded - beforeRes.rounded;
    const beforeNet = beforeResult.supply?.resources.find((i) => i.key === key)?.netGap ?? beforeRes.netGap ?? null;
    const afterNet = afterResult.supply?.resources.find((i) => i.key === key)?.netGap ?? afterRes.netGap ?? null;
    const hasNetGap = beforeNet !== null && afterNet !== null && (Math.abs(beforeNet - beforeRes.spend) > EPS || Math.abs(afterNet - afterRes.spend) > EPS);
    const netGapDelta = beforeNet !== null && afterNet !== null ? afterNet - beforeNet : 0;
    if (Math.abs(spendDelta) <= EPS && villagersDelta === 0 && (!hasNetGap || Math.abs(netGapDelta) <= EPS)) continue;
    resources.push({
      key, label: RES_ZH[key] ?? key,
      beforeSpend: beforeRes.spend, afterSpend: afterRes.spend, spendDelta,
      beforeVillagers: beforeRes.rounded, afterVillagers: afterRes.rounded, villagersDelta,
      hasNetGap, beforeNetGap: beforeNet ?? beforeRes.spend, afterNetGap: afterNet ?? afterRes.spend, netGapDelta,
    });
  }

  const totalDelta = afterResult.total - beforeResult.total;
  const deltaText = formatSignedDelta(totalDelta);
  return {
    kind: record.kind, crossesEmpty: false, rowLabel,
    headline: `上一步 · ${num(beforeResult.total)} 到 ${num(afterResult.total)} 人（${deltaText}）`,
    headlineSr: `上一步，原配置 ${num(beforeResult.total)} 人，现配置 ${num(afterResult.total)} 人，${describeSignedChange(totalDelta, '人')}`,
    actionParts, outputParts,
    beforeTotal: beforeResult.total, afterTotal: afterResult.total, totalDelta,
    resources, unchangedCount: PRODUCTION_RES.length - resources.length,
    announcement: `${rowLabel}已调整，配置 ${num(afterResult.total)} 人，变化 ${deltaText} 人。`,
  };
}
