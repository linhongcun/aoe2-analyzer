import type { FormationBatchProjection } from '../../../domain/civFormations';

const POSITIVE_INT_RE = /^[1-9]\d*$/;

function parsePositiveInt(raw: unknown): number | null {
  if (typeof raw !== 'string' || !POSITIVE_INT_RE.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parseDuelAction(href: string | undefined): { valid: boolean; unitIds: number[] } {
  if (!href || !href.startsWith('/duel?')) return { valid: false, unitIds: [] };
  const params = new URLSearchParams(href.slice('/duel?'.length));
  if (params.get('m') !== 'mix') return { valid: false, unitIds: [] };
  const rawMa = params.get('ma');
  if (!rawMa) return { valid: false, unitIds: [] };
  try {
    const parsed = JSON.parse(rawMa) as { rows?: unknown };
    if (!Array.isArray(parsed?.rows) || parsed.rows.length === 0) return { valid: false, unitIds: [] };
    const unitIds: number[] = [];
    for (const row of parsed.rows) {
      const uid = parsePositiveInt((row as { uid?: unknown } | null)?.uid);
      if (uid === null) return { valid: false, unitIds: [] };
      unitIds.push(uid);
    }
    return { valid: true, unitIds };
  } catch {
    return { valid: false, unitIds: [] };
  }
}

function parseProductionAction(href: string | undefined): { valid: boolean; unitIds: number[] } {
  if (!href || !href.startsWith('/production?')) return { valid: false, unitIds: [] };
  const params = new URLSearchParams(href.slice('/production?'.length));
  const rowsRaw = params.get('rows')?.trim() ?? '';
  if (!rowsRaw) return { valid: false, unitIds: [] };
  const unitIds: number[] = [];
  for (const item of rowsRaw.split(',')) {
    const parts = item.split(':');
    if (parts.length < 3) return { valid: false, unitIds: [] };
    const uid = parsePositiveInt(parts[0]);
    if (uid === null) return { valid: false, unitIds: [] };
    unitIds.push(uid);
  }
  return unitIds.length > 0 ? { valid: true, unitIds } : { valid: false, unitIds: [] };
}

export interface BatchFormationActionsDescription {
  readonly trainTotalHref?: string;
  readonly trainTotalBlockedReason: string | null;
  readonly duelHref?: string;
  readonly duelLabel: string;
  readonly duelBlockedReason: string | null;
  readonly trebuchetNote: string | null;
  readonly fastFallbackNotice: string | null;
  readonly duelOverCapNotice: string | null;
  readonly productionHref?: string;
  readonly canOpenProductionModal: boolean;
  readonly productionBlockedReason: string | null;
  readonly queueError: string | null;
  readonly partialNotes: readonly string[];
}

/** 零静态重依赖解析三工具实算描述（对 civFormations.ts 仅做 import type，守住单动态分包不变量）。 */
export function describeBatchFormationActions(batch: FormationBatchProjection): BatchFormationActionsDescription {
  const { duel, trainTotal, production } = batch;
  const duelParsed = parseDuelAction(duel.href);
  const prodParsed = parseProductionAction(production.href);
  const partialNotes: string[] = [];

  if (duel.ourTooManyRows) partialNotes.push('野战单位超过 3 行，请先调整组合。');
  if (duel.ourUnsupportedUnits.length > 0 && !duel.ourTooManyRows) {
    partialNotes.push(
      duel.aFieldRows.length === 0
        ? duel.ourUnsupportedUnits[0]!
        : `单位 PK 暂不可测算：${duel.ourUnsupportedUnits.join('、')}。`,
    );
  }

  return {
    trainTotalHref: trainTotal.href,
    trainTotalBlockedReason: trainTotal.blockedReason,
    duelHref: duelParsed.valid ? duel.href : undefined,
    duelLabel: duel.label,
    duelBlockedReason: duel.blockedReason,
    trebuchetNote: duel.trebuchetNote,
    fastFallbackNotice: duel.fastFallbackNotice,
    duelOverCapNotice: duel.duelOverCapNotice,
    productionHref: prodParsed.valid ? production.href : undefined,
    canOpenProductionModal: production.canOpenModal,
    productionBlockedReason: production.blockedReason,
    queueError: production.queueError,
    partialNotes,
  };
}
