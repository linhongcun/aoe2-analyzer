/**
 * 沙盘 -> #/production 持续生产最小精准交接校验纯函数（issue 2620）。
 * 复用完整 sandboxExportBlocked 语义与生产页真源 decodeProductionWithDiagnostics / productionBuildings。
 */
import { civByEn, type Core } from '../../../data';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import {
  BUILDING_LIMIT,
  decodeProductionWithDiagnostics,
  PRODUCTION_LIMIT,
  productionBuildings,
  productionTechs,
} from '../../../domain/production';
import type { Trees } from '../../../domain/types';
import type { CustomBuildDraft } from './customBuildCodec';

export type SandboxProductionHandoffState =
  | { readonly kind: 'ready'; readonly href: string; readonly usedFallbackTc: boolean }
  | {
      readonly kind: 'disabled';
      readonly reason: 'solving' | 'dirty' | 'invalid_input' | 'infeasible' | 'generic_civ' | 'invalid_queue';
      readonly messageZh: string;
    };

export function resolveSandboxProductionHandoff(input: {
  readonly ctx: { readonly core: Core; readonly trees: Trees };
  readonly draft: CustomBuildDraft;
  readonly blocked: boolean;
  readonly isDirty: boolean;
  readonly isSolving: boolean;
  readonly isMapSwitching: boolean;
  readonly previewInvalid: boolean;
  readonly solverError: boolean;
  readonly resultStatus: CustomBuildPlanResult['status'];
}): SandboxProductionHandoffState {
  const { ctx, draft, blocked, isDirty, isSolving, isMapSwitching, previewInvalid, solverError, resultStatus } = input;

  if (isSolving || isMapSwitching) {
    return { kind: 'disabled', reason: 'solving', messageZh: '正在生成方案，请稍候。' };
  }
  if (isDirty) {
    return { kind: 'disabled', reason: 'dirty', messageZh: '请重新生成有效方案后再送入持续生产。' };
  }
  if (previewInvalid || solverError) {
    return { kind: 'disabled', reason: 'invalid_input', messageZh: '请重新生成有效方案后再送入持续生产。' };
  }
  if (resultStatus !== 'feasible') {
    return { kind: 'disabled', reason: 'infeasible', messageZh: '本方案不可行，请修改配置后重新生成。' };
  }
  if (blocked) {
    return { kind: 'disabled', reason: 'dirty', messageZh: '请重新生成有效方案后再送入持续生产。' };
  }
  if (draft.civ === 'Generic' || !civByEn(draft.civ)) {
    return {
      kind: 'disabled',
      reason: 'generic_civ',
      messageZh: '通用文明暂不可送入持续生产，请在「修改配置」中选定具体文明。',
    };
  }

  const rawRows: { unit: number; building: number; count: number }[] = [];
  if (draft.tcVillagers > 0) {
    rawRows.push({ unit: 83, building: 109, count: draft.tcVillagers });
  }
  for (const r of draft.militaryProduction) {
    rawRows.push({ unit: r.unitId, building: r.buildingId, count: r.count });
  }
  const usedFallbackTc = rawRows.length === 0;
  const rows = usedFallbackTc ? [{ unit: 83, building: 109, count: 1 }] : rawRows;

  if (rows.length > PRODUCTION_LIMIT) {
    return { kind: 'disabled', reason: 'invalid_queue', messageZh: '当前队列无法完整带入，请修改配置。' };
  }
  for (const row of rows) {
    if (!Number.isInteger(row.count) || row.count < 1 || row.count > BUILDING_LIMIT) {
      return { kind: 'disabled', reason: 'invalid_queue', messageZh: '当前队列无法完整带入，请修改配置。' };
    }
  }

  const allowedTechSet = new Set(productionTechs(ctx, { civ: draft.civ, age: draft.targetAge }).map((t) => t.id));
  const techs = [...new Set(draft.ecoTechs.filter((id) => allowedTechSet.has(id)))].sort((a, b) => a - b);

  const sp = new URLSearchParams();
  sp.set('civ', draft.civ);
  sp.set('age', String(draft.targetAge));
  sp.set('rows', rows.map((r) => `${r.unit}:${r.building}:${r.count}`).join(','));
  if (techs.length > 0) sp.set('techs', techs.join(','));
  const search = sp.toString();

  const decoded = decodeProductionWithDiagnostics(search);
  if (decoded.errors.length > 0 || decoded.config.civ !== draft.civ || decoded.config.rows.length !== rows.length) {
    return { kind: 'disabled', reason: 'invalid_queue', messageZh: '当前队列无法完整带入，请修改配置。' };
  }
  for (const row of rows) {
    const unit = ctx.core.unitById[row.unit];
    if (!unit) {
      return { kind: 'disabled', reason: 'invalid_queue', messageZh: '当前队列无法完整带入，请修改配置。' };
    }
    const validBuildings = productionBuildings(ctx, decoded.config, unit);
    if (!validBuildings.includes(row.building)) {
      return { kind: 'disabled', reason: 'invalid_queue', messageZh: '当前队列无法完整带入，请修改配置。' };
    }
  }

  return { kind: 'ready', href: `/production?${search}`, usedFallbackTc };
}
