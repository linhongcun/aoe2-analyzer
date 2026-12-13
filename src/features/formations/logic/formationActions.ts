import type { FormationCatalog, FormationRouteView } from '../../../domain/civFormations';
import { unitAvailable } from '../../../domain/unitAvailability';

export type DuelActionMode = 'mix' | 'single';

export interface FormationActionsDescription {
  readonly duelHref?: string;
  readonly duelMode: DuelActionMode | null;
  readonly duelUnitIds: readonly number[];
  readonly productionHref?: string;
  readonly productionUnitIds: readonly number[];
  readonly trebuchetNote: string | null;
  readonly partialNotes: readonly string[];
}

const TREBUCHET_UNIT_ID = 331;
const POSITIVE_INT_RE = /^[1-9]\d*$/;

function parsePositiveInt(raw: unknown): number | null {
  if (typeof raw !== 'string' || !POSITIVE_INT_RE.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parseDuelAction(href: string | undefined): { valid: boolean; mode: DuelActionMode | null; unitIds: number[] } {
  if (!href || !href.startsWith('/duel?')) return { valid: false, mode: null, unitIds: [] };
  const params = new URLSearchParams(href.slice('/duel?'.length));
  const mode = params.get('m');
  if (mode === 'mix') {
    const rawMa = params.get('ma');
    if (!rawMa) return { valid: false, mode: null, unitIds: [] };
    try {
      const parsed = JSON.parse(rawMa) as { rows?: unknown };
      if (!Array.isArray(parsed?.rows) || parsed.rows.length === 0) return { valid: false, mode: null, unitIds: [] };
      const unitIds: number[] = [];
      for (const row of parsed.rows) {
        const uid = parsePositiveInt((row as { uid?: unknown } | null)?.uid);
        if (uid === null) return { valid: false, mode: null, unitIds: [] };
        unitIds.push(uid);
      }
      return { valid: true, mode: 'mix', unitIds };
    } catch {
      return { valid: false, mode: null, unitIds: [] };
    }
  }
  if (mode === 'r') {
    const a = params.get('a');
    const b = params.get('b');
    if (!a || !b) return { valid: false, mode: null, unitIds: [] };
    const uid = parsePositiveInt(a.split('.')[0]);
    if (uid === null) return { valid: false, mode: null, unitIds: [] };
    return { valid: true, mode: 'single', unitIds: [uid] };
  }
  // 拒绝裸 /duel 与单兵不可测算分支 m=1
  return { valid: false, mode: null, unitIds: [] };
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

/**
 * 零静态重依赖地解析测算按钮有效性、巨投 331 例外与部分支持原因。
 * 对 civFormations.ts 仅做 import type，守住单动态分包不变量。
 */
export function describeFormationActions(civ: string, view: FormationRouteView, catalog: FormationCatalog): FormationActionsDescription {
  const defaultUnits = [...new Set([...view.route.units.core, ...(view.route.units.choices?.[0] ?? [])])];
  const duel = parseDuelAction(view.duelHref);
  const production = parseProductionAction(view.productionHref);
  const nameOf = (id: number) => catalog.core.unitById[id]?.zh ?? String(id);
  const isAvailable = (id: number) => Boolean(catalog.core.unitById[id] && unitAvailable(catalog, civ, id, view.route.age));

  const hasTrebuchetExclusion =
    defaultUnits.includes(TREBUCHET_UNIT_ID) && !duel.unitIds.includes(TREBUCHET_UNIT_ID) && production.unitIds.includes(TREBUCHET_UNIT_ID);
  const trebuchetNote = hasTrebuchetExclusion ? '巨型投石机只带入生产，不参与本次 PK。' : null;

  const partialNotes: string[] = [];

  const missingForDuel = defaultUnits.filter((id) => !duel.unitIds.includes(id) && !(hasTrebuchetExclusion && id === TREBUCHET_UNIT_ID));
  if (!duel.valid || missingForDuel.length > 0) {
    const excluded = (duel.valid ? missingForDuel : defaultUnits).map((id) => {
      const reason = !isAvailable(id) ? '非可用时代' : '战斗模型不支持';
      return `${nameOf(id)}（${reason}）`;
    });
    if (!duel.valid) {
      partialNotes.push(`单位 PK 暂不可测算：${excluded.join('、')}。`);
    } else if (excluded.length > 0) {
      const included = duel.unitIds.map(nameOf).join('、');
      partialNotes.push(`单位 PK 仅带入${included}；未带入${excluded.join('、')}。`);
    }
  }

  const missingForProduction = defaultUnits.filter((id) => !production.unitIds.includes(id));
  if (!production.valid || missingForProduction.length > 0) {
    const excluded = (production.valid ? missingForProduction : defaultUnits).map((id) => {
      const reason = !isAvailable(id) ? '非可用时代' : '无对应训练建筑';
      return `${nameOf(id)}（${reason}）`;
    });
    if (!production.valid) {
      partialNotes.push(`持续生产暂不可测算：${excluded.join('、')}。`);
    } else if (excluded.length > 0) {
      const included = production.unitIds.map(nameOf).join('、');
      partialNotes.push(`持续生产仅带入${included}；未带入${excluded.join('、')}。`);
    }
  }

  return {
    duelHref: duel.valid ? view.duelHref : undefined,
    duelMode: duel.valid ? duel.mode : null,
    duelUnitIds: duel.unitIds,
    productionHref: production.valid ? view.productionHref : undefined,
    productionUnitIds: production.unitIds,
    trebuchetNote,
    partialNotes,
  };
}
