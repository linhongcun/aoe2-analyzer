import type {
  DirectedFormationProjection,
  FormationBatchProjection,
  FormationCatalog,
  FormationRouteView,
} from '../../../domain/civFormations';
import { unitAvailable } from '../../../domain/unitAvailability';

export type DuelActionMode = 'mix' | 'single';

export interface FormationActionsDescription {
  readonly duelHref?: string;
  readonly duelMode: DuelActionMode | null;
  readonly duelUnitIds: readonly number[];
  readonly duelLabel: string;
  readonly emptyDuelHint: string | null;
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
 * 零静态重依赖地解析定向实算入口：缺敌情/仅大类未选例/双类/未知搭档未开 seen=1 均不生成 PK 链接。
 * 对 civFormations.ts 仅做 import type，守住单动态分包不变量。
 */
export function describeDirectedFormationActions(directed: DirectedFormationProjection): FormationActionsDescription {
  const duelParsed = parseDuelAction(directed.duel.duelHref);
  const prodParsed = parseProductionAction(directed.productionHref);
  const partialNotes: string[] = [];

  if (directed.duel.ourTooManyRowsNote) partialNotes.push(directed.duel.ourTooManyRowsNote);
  if (directed.duel.ourUnsupportedUnits.length > 0) {
    partialNotes.push(`单位 PK 暂不可测算：${directed.duel.ourUnsupportedUnits.join('、')}。`);
  }
  if (directed.duel.enemyUnsupportedUnits.length > 0) {
    partialNotes.push(`敌方组合暂不可测算：${directed.duel.enemyUnsupportedUnits.join('、')}。`);
  }
  if (!prodParsed.valid && directed.effectiveOurUnits.length > 0) {
    partialNotes.push('持续生产暂不可测算：当前组合缺少可训练建筑。');
  }

  let duelLabel = '单位 PK 实算';
  if (directed.duel.trebuchetExcluded) duelLabel = '仅测野战单位';
  else if (directed.duel.bSide?.isExample) duelLabel = '用示例试算 PK';

  let emptyDuelHint: string | null = null;
  if (!duelParsed.valid && !partialNotes.length) {
    if (directed.enemyError || directed.adjustmentError) {
      emptyDuelHint = '请先更正冲突条件后再试算对战。';
    } else if (directed.enemy.mode === 'none') {
      emptyDuelHint = '填写敌情后可试算对战。';
    } else if (directed.enemy.mode === 'kind' && directed.enemy.wing !== undefined) {
      emptyDuelHint = '只报两个大类时不生成默认对手，请改填具体敌方兵种后再试算对战。';
    } else if (directed.enemy.mode === 'kind' && !directed.enemy.exampleActive) {
      emptyDuelHint = '仅知大类时不自动带入对手；如需试算，请点选下方「选用这个示例」或改填具体兵种。';
    } else if (directed.enemy.mode === 'specific' && directed.enemy.partnerMode === 'unknown' && !directed.enemy.testSeenOnly) {
      emptyDuelHint = '搭档尚未确认，默认不生成 PK；可开启「只测所见主力」单独试算已见主力。';
    } else {
      emptyDuelHint = '填写敌情后可试算对战。';
    }
  }

  return {
    duelHref: duelParsed.valid ? directed.duel.duelHref : undefined,
    duelMode: duelParsed.valid ? duelParsed.mode : null,
    duelUnitIds: duelParsed.unitIds,
    duelLabel,
    emptyDuelHint,
    productionHref: prodParsed.valid ? directed.productionHref : undefined,
    productionUnitIds: prodParsed.unitIds,
    trebuchetNote: directed.duel.trebuchetNote,
    partialNotes,
  };
}

/** 兼容旧单测的无敌情基础入口描述器；仍保持零静态重依赖。 */
export function describeFormationActions(civ: string, view: FormationRouteView, catalog: FormationCatalog): FormationActionsDescription {
  const defaultUnits = [...new Set(view.activeUnits.map((unit) => unit.id))];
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
    duelLabel: hasTrebuchetExclusion ? '仅测野战单位' : '单位 PK 实算',
    emptyDuelHint: duel.valid ? null : '填写敌情后可试算对战。',
    productionHref: production.valid ? view.productionHref : undefined,
    productionUnitIds: production.unitIds,
    trebuchetNote,
    partialNotes,
  };
}

export interface BatchFormationActionsDescription {
  readonly trainTotalHref?: string;
  readonly trainTotalBlockedReason: string | null;
  readonly duelHref?: string;
  readonly duelLabel: string;
  readonly duelBlockedReason: string | null;
  readonly enemyGateHint: string | null;
  readonly trebuchetNote: string | null;
  readonly fastFallbackNotice: string | null;
  readonly productionHref?: string;
  readonly canOpenProductionModal: boolean;
  readonly productionBlockedReason: string | null;
  readonly queueError: string | null;
  readonly partialNotes: readonly string[];
}

/** 零静态重依赖解析三工具实算描述（含训练总价、单位 PK 实选人数与持续生产弹层资格）。 */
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
  if (duel.enemyUnsupportedUnits.length > 0) {
    partialNotes.push(duel.enemyUnsupportedUnits.join(' '));
  }

  return {
    trainTotalHref: trainTotal.href,
    trainTotalBlockedReason: trainTotal.blockedReason,
    duelHref: duelParsed.valid ? duel.href : undefined,
    duelLabel: duel.label,
    duelBlockedReason: duel.blockedReason,
    enemyGateHint: duel.enemyGateHint,
    trebuchetNote: duel.trebuchetNote,
    fastFallbackNotice: duel.fastFallbackNotice,
    productionHref: prodParsed.valid ? production.href : undefined,
    canOpenProductionModal: production.canOpenModal,
    productionBlockedReason: production.blockedReason,
    queueError: production.queueError,
    partialNotes,
  };
}
