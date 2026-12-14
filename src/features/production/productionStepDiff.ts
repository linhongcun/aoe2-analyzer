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

export interface ProductionFocusTarget {
  rowKey: string | null;
  rowIndex: number;
  control: ProductionControlKind;
}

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
  return {
    ...config,
    techs: [...config.techs],
    rows: config.rows.map((row) => ({ ...row })),
    ...(config.supply
      ? {
          supply: {
            ...config.supply,
            fishTechs: [...config.supply.fishTechs],
            ...(config.supply.civSpecific
              ? {
                  civSpecific: {
                    ...config.supply.civSpecific,
                    ...(config.supply.civSpecific.churchAura ? { churchAura: [...config.supply.civSpecific.churchAura] } : {}),
                  },
                }
              : {}),
          },
        }
      : {}),
  };
}

export function formatSignedDelta(value: number): string {
  if (Math.abs(value) <= EPS) return '0';
  return value > 0 ? `+${num(value)}` : `−${num(Math.abs(value))}`;
}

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
    const candidate = result.lines[cursor];
    if (candidate && candidate.unit.id === row.unit && candidate.building === row.building && candidate.count === +row.count) {
      cursor += 1;
      return candidate;
    }
    return result.lines.find((line) => line.unit.id === row.unit && line.building === row.building && line.count === +row.count);
  });
}

function unitName(ctx: ProductionContext, unitId: number): string {
  return ctx.core.unitById[unitId]?.zh ?? `单位 ${unitId}`;
}

function buildingName(ctx: ProductionContext, buildingId: number): string {
  return ctx.core.buildingById[buildingId]?.zh ?? `建筑 ${buildingId}`;
}

function rowLabelFor(record: ProductionStepRecord): string {
  return record.labelPrefix === '第' ? `第 ${record.rowIndex + 1} 行` : `需求 ${record.rowIndex + 1}`;
}

function findLineAt(result: ProductionResult, index: number): ProductionLine | undefined {
  return result.lines[index];
}

function netGapFor(result: ProductionResult, key: GatherRes): number | null {
  const row = result.supply?.resources.find((item) => item.key === key);
  return row ? row.netGap : null;
}

export function computeProductionStepDiff(
  ctx: ProductionContext,
  record: ProductionStepRecord | null,
  currentConfig: ProductionConfig,
  relicData: RelicIncomeData | null,
  relicBlocked: boolean,
): ProductionStepDiffView | null {
  if (!record || relicBlocked) return null;
  if (JSON.stringify(record.afterConfig) !== JSON.stringify(currentConfig)) return null;

  const beforeResult = calculateProduction(ctx, record.prevConfig, { relicData });
  const afterResult = calculateProduction(ctx, record.afterConfig, { relicData });
  if (beforeResult.errors.length > 0 || afterResult.errors.length > 0) return null;

  const rowLabel = rowLabelFor(record);
  const prevRow = record.prevConfig.rows[record.rowIndex];
  const afterRow = record.afterConfig.rows[record.rowIndex];
  const crossesEmpty = record.prevConfig.rows.length === 0 || record.afterConfig.rows.length === 0;

  if (crossesEmpty) {
    const added = record.kind === 'add' && afterRow;
    const actionTarget = added ? `新增 ${unitName(ctx, afterRow.unit)}` : prevRow ? `删除 ${unitName(ctx, prevRow.unit)}` : '调整需求';
    const actionText = added
      ? `新增 ${unitName(ctx, afterRow.unit)} · ${buildingName(ctx, afterRow.building)} ${afterRow.count} 座`
      : prevRow
        ? `删除 ${unitName(ctx, prevRow.unit)} · ${buildingName(ctx, prevRow.building)} ${prevRow.count} 座`
        : actionTarget;
    return {
      kind: record.kind,
      crossesEmpty: true,
      rowLabel,
      headline: `上一步 · ${actionTarget}`,
      headlineSr: `上一步，${actionTarget}`,
      actionParts: { before: actionText },
      outputParts: null,
      beforeTotal: beforeResult.total,
      afterTotal: afterResult.total,
      totalDelta: afterResult.total - beforeResult.total,
      resources: [],
      unchangedCount: PRODUCTION_RES.length,
      announcement: `${rowLabel}已调整，当前${record.afterConfig.rows.length ? `配置 ${num(afterResult.total)} 人` : '暂无生产需求'}。`,
    };
  }

  const beforeLine = findLineAt(beforeResult, record.rowIndex);
  const afterLine = findLineAt(afterResult, record.rowIndex);
  let actionParts: ProductionStepDiffView['actionParts'] = { before: '' };
  let outputParts: ProductionStepDiffView['outputParts'] = null;

  if (record.kind === 'add' && afterRow) {
    actionParts = { before: `新增 ${unitName(ctx, afterRow.unit)} · ${buildingName(ctx, afterRow.building)} ${afterRow.count} 座` };
    if (afterLine) outputParts = { before: `+${num(afterLine.perMinute)} 名/分` };
  } else if (record.kind === 'delete' && prevRow) {
    actionParts = { before: `删除 ${unitName(ctx, prevRow.unit)} · ${buildingName(ctx, prevRow.building)} ${prevRow.count} 座` };
    if (beforeLine) outputParts = { before: `−${num(beforeLine.perMinute)} 名/分` };
  } else if (record.kind === 'unit' && prevRow && afterRow) {
    const prevUnit = unitName(ctx, prevRow.unit);
    const nextUnit = unitName(ctx, afterRow.unit);
    const bChanged = prevRow.building !== afterRow.building;
    actionParts = {
      before: prevUnit,
      after: nextUnit,
      ...(bChanged ? { suffix: `（改用${buildingName(ctx, afterRow.building)}）` } : {}),
    };
    if (beforeLine && afterLine) {
      outputParts = { before: `${prevUnit} −${num(beforeLine.perMinute)} 名/分，${nextUnit} +${num(afterLine.perMinute)} 名/分` };
    }
  } else if (record.kind === 'building' && prevRow && afterRow) {
    actionParts = {
      prefix: `${unitName(ctx, afterRow.unit)} · `,
      before: buildingName(ctx, prevRow.building),
      after: buildingName(ctx, afterRow.building),
    };
    if (beforeLine && afterLine) {
      const delta = afterLine.perMinute - beforeLine.perMinute;
      outputParts = { before: num(beforeLine.perMinute), after: `${num(afterLine.perMinute)} 名/分`, suffix: `（${formatSignedDelta(delta)}）` };
    }
  } else if (prevRow && afterRow) {
    actionParts = {
      prefix: `${unitName(ctx, afterRow.unit)} · ${buildingName(ctx, afterRow.building)} `,
      before: prevRow.count,
      after: `${afterRow.count} 座`,
    };
    if (beforeLine && afterLine) {
      const delta = afterLine.perMinute - beforeLine.perMinute;
      outputParts = { before: num(beforeLine.perMinute), after: `${num(afterLine.perMinute)} 名/分`, suffix: `（${formatSignedDelta(delta)}）` };
    }
  }

  const resources: ProductionStepResourceDelta[] = [];
  for (const key of PRODUCTION_RES) {
    const beforeRes = beforeResult.resources.find((r) => r.key === key)!;
    const afterRes = afterResult.resources.find((r) => r.key === key)!;
    const spendDelta = afterRes.spend - beforeRes.spend;
    const villagersDelta = afterRes.rounded - beforeRes.rounded;
    const beforeNet = netGapFor(beforeResult, key);
    const afterNet = netGapFor(afterResult, key);
    const hasSupplyDeduction =
      beforeNet !== null &&
      afterNet !== null &&
      (Math.abs(beforeNet - beforeRes.spend) > EPS || Math.abs(afterNet - afterRes.spend) > EPS);
    const netGapDelta = beforeNet !== null && afterNet !== null ? afterNet - beforeNet : 0;
    const changed = Math.abs(spendDelta) > EPS || villagersDelta !== 0 || (hasSupplyDeduction && Math.abs(netGapDelta) > EPS);
    if (!changed) continue;
    resources.push({
      key,
      label: RES_ZH[key] ?? key,
      beforeSpend: beforeRes.spend,
      afterSpend: afterRes.spend,
      spendDelta,
      beforeVillagers: beforeRes.rounded,
      afterVillagers: afterRes.rounded,
      villagersDelta,
      hasNetGap: hasSupplyDeduction,
      beforeNetGap: beforeNet ?? beforeRes.spend,
      afterNetGap: afterNet ?? afterRes.spend,
      netGapDelta,
    });
  }

  const totalDelta = afterResult.total - beforeResult.total;
  const deltaText = formatSignedDelta(totalDelta);
  const headline = `上一步 · ${num(beforeResult.total)} 到 ${num(afterResult.total)} 人（${deltaText}）`;
  const headlineSr = `上一步，原配置 ${num(beforeResult.total)} 人，现配置 ${num(afterResult.total)} 人，${describeSignedChange(totalDelta, '人')}`;
  const announcement = `${rowLabel}已调整，配置 ${num(afterResult.total)} 人，变化 ${deltaText} 人。`;

  return {
    kind: record.kind,
    crossesEmpty: false,
    rowLabel,
    headline,
    headlineSr,
    actionParts,
    outputParts,
    beforeTotal: beforeResult.total,
    afterTotal: afterResult.total,
    totalDelta,
    resources,
    unchangedCount: PRODUCTION_RES.length - resources.length,
    announcement,
  };
}
