/**
 * issue 2616：混编单侧科技计数单源视图（零 React / 零 DOM）。
 * 严格满足：去重后 totalSelected = invalidCount + effectiveCount + unmodeledCount + noteOnlyCount；
 * 供 DuelComparison、MixedSideEditor、MixedRowCard 共同消费，杜绝读数打架。
 */
import type { Core } from '../../../data';
import { BALLISTICS_TECH_ID, ballisticsScope } from '../../../domain/ballistics';
import { detectUnitUnmodeled } from '../../../domain/duelUnmodeled';
import type { MixedSideInput } from '../../../domain/mixedDuelParams';
import { matchesScriptedTechUnit, scriptedTechMechanism } from '../../../domain/scriptedUnmodeled';
import type { Unit } from '../../../domain/types';
import { selectedTechsOf, type Resolved } from './duelSide';
import type { MixedSideView, MixedTechOption } from './mixedDuel';
import type { MixedTechIssueAnalysis } from './mixedInvalidTechs';

export type MixedTechEffectiveCategory = 'numeric' | 'special' | 'ballistics' | 'trample' | 'splash' | 'pass-through' | 'building' | 'cost';
export type MixedTechBucket = 'invalid' | 'effective' | 'unmodeled' | 'note-only';

export interface MixedTechCountEntry {
  readonly raw: string;
  readonly id: number | null;
  readonly zh: string;
  readonly bucket: MixedTechBucket;
  readonly category?: MixedTechEffectiveCategory;
  readonly rows: readonly number[];
  readonly hasGarrisonOrBuilding: boolean;
}

export interface MixedSideTechCountView {
  readonly totalSelected: number;
  readonly invalidCount: number;
  readonly effectiveCount: number;
  readonly unmodeledCount: number;
  readonly noteOnlyCount: number;
  readonly duplicateCount: number;
  readonly issueCount: number;
  readonly numericCount: number;
  readonly specialCount: number;
  readonly ballisticsCount: number;
  readonly trampleCount: number;
  readonly splashCount: number;
  readonly passThroughCount: number;
  readonly buildingCount: number;
  readonly costCount: number;
  readonly specialNames: readonly string[];
  readonly entries: readonly MixedTechCountEntry[];
  readonly summaryText: string;
  readonly editorSummaryText: string;
  readonly editorBreakdownText: string | null;
  readonly hasInvalid: boolean;
}

export interface MixedRowTechCountView {
  readonly sideTotalSelected: number;
  readonly sideSummaryText: string;
  readonly rowNumericCount: number;
  readonly rowSpecialNames: readonly string[];
  readonly rowBallisticsCount: number;
  readonly rowAoeCount: number;
  readonly rowCostCount: number;
  readonly rowBreakdownText: string;
}

const posInt = (raw: string): number | null => (/^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null);

function detectTech2dSpecialAndUnmodeled(
  input: MixedSideInput,
  sideView: MixedSideView,
  opt: MixedTechOption,
  opponents?: readonly Unit[],
  opponentHasBuildings?: boolean,
): { has2dSpecial: boolean; hasUnmodeledOnly: boolean } {
  let has2dSpecial = false;
  let hasUnmodeledOnly = false;
  const effAge = /^[1-4]$/.test(input.age) ? Number(input.age) : 4;
  const scanUnit = (unit: Unit, resolved: Resolved | undefined, excludeRowIndex?: number) => {
    const baseSel = resolved ? selectedTechsOf(resolved) : [];
    const querySel = baseSel.some((x) => x.id === opt.t.id) ? baseSel : [...baseSel, opt.t];
    const allies = sideView.rows
      .filter((other, idx) => idx !== excludeRowIndex && other.unit && other.unit.id !== unit.id)
      .map((other) => other.unit!);
    const mechs = detectUnitUnmodeled({
      unit,
      civ: input.civ,
      age: resolved?.age ?? effAge,
      selectedTechs: querySel,
      allies,
      opponents,
      opponentHasBuildings,
      omitModeledMeleeTrample: true,
      omitModeledRangedSplash: true,
      omitModeledPassThrough: true,
    }).filter((m) => m.techId === opt.t.id);
    for (const m of mechs) {
      if (m.sim2dMechId) has2dSpecial = true;
      else hasUnmodeledOnly = true;
    }
  };
  for (const rowIndex of opt.rows) {
    const rv = sideView.rows[rowIndex];
    if (rv?.unit) scanUnit(rv.unit, rv.resolved, rowIndex);
  }
  const scriptedEntry = scriptedTechMechanism(opt.t.en);
  if (scriptedEntry?.targets?.length) {
    for (const rowIndex of opt.ramGarrisonRows ?? []) {
      const rg = sideView.rows[rowIndex]?.ramGarrison;
      if (rg?.unit && matchesScriptedTechUnit(scriptedEntry, rg.unit.id, rg.unit.cls)) {
        scanUnit(rg.unit, rg.resolved);
      }
    }
    for (const bIdx of opt.garrisonBuildingIndices ?? []) {
      for (const gRow of sideView.buildings?.[bIdx]?.garrisonRows ?? []) {
        if (!gRow.isRelic && gRow.unit && matchesScriptedTechUnit(scriptedEntry, gRow.unit.id, gRow.unit.cls)) {
          scanUnit(gRow.unit, gRow.resolved);
        }
      }
    }
  }
  return { has2dSpecial, hasUnmodeledOnly };
}

function classifyEffectiveOrFallback(
  input: MixedSideInput,
  sideView: MixedSideView,
  opt: MixedTechOption,
  opponents?: readonly Unit[],
  opponentHasBuildings?: boolean,
): { bucket: 'effective' | 'unmodeled' | 'note-only'; category?: MixedTechEffectiveCategory } {
  if (opt.numeric || opt.buildingNumeric) return { bucket: 'effective', category: 'numeric' };
  const { has2dSpecial, hasUnmodeledOnly } = detectTech2dSpecialAndUnmodeled(input, sideView, opt, opponents, opponentHasBuildings);
  if (has2dSpecial) return { bucket: 'effective', category: 'special' };
  if (
    opt.ballistics ||
    opt.buildingBallistics ||
    (opt.t.id === BALLISTICS_TECH_ID && opt.rows.some((ri) => {
      const u = sideView.rows[ri]?.unit;
      return u ? ballisticsScope(u.id) !== null : false;
    }))
  ) {
    return { bucket: 'effective', category: 'ballistics' };
  }
  if (opt.trample) return { bucket: 'effective', category: 'trample' };
  if (opt.rangedSplash) return { bucket: 'effective', category: 'splash' };
  if (opt.passThrough) return { bucket: 'effective', category: 'pass-through' };
  if (opt.buildingGarrison || opt.buildingSpecial) return { bucket: 'effective', category: 'building' };
  if (opt.cost || opt.partial) return { bucket: 'effective', category: 'cost' };
  const isTargetScopedScripted = Boolean(scriptedTechMechanism(opt.t.en)?.targets?.length);
  if (hasUnmodeledOnly || (!isTargetScopedScripted && opt.unmodeled)) return { bucket: 'unmodeled' };
  return { bucket: 'note-only' };
}

function buildBreakdownParts(view: {
  numericCount: number;
  specialCount: number;
  ballisticsCount: number;
  trampleCount: number;
  splashCount: number;
  passThroughCount: number;
  buildingCount: number;
  costCount: number;
  unmodeledCount: number;
  noteOnlyCount: number;
}): string[] {
  const parts: string[] = [];
  if (view.numericCount > 0) parts.push(`数值 ${view.numericCount}`);
  if (view.specialCount > 0) parts.push(`机制 ${view.specialCount}`);
  if (view.ballisticsCount > 0) parts.push(`弹道 ${view.ballisticsCount}`);
  if (view.trampleCount > 0) parts.push(`践踏 ${view.trampleCount}`);
  if (view.splashCount > 0) parts.push(`溅射 ${view.splashCount}`);
  if (view.passThroughCount > 0) parts.push(`穿透 ${view.passThroughCount}`);
  if (view.buildingCount > 0) parts.push(`建筑 ${view.buildingCount}`);
  if (view.costCount > 0) parts.push(`费用 ${view.costCount}`);
  if (view.unmodeledCount > 0) parts.push(`未建模 ${view.unmodeledCount}`);
  if (view.noteOnlyCount > 0) parts.push(`仅说明 ${view.noteOnlyCount}`);
  return parts;
}

export function buildMixedSideTechCountView(params: {
  core: Core;
  input: MixedSideInput;
  sideView: MixedSideView;
  techAnalysis?: MixedTechIssueAnalysis | null;
  opponents?: readonly Unit[];
  opponentHasBuildings?: boolean;
}): MixedSideTechCountView {
  const { core, input, sideView, techAnalysis, opponents, opponentHasBuildings } = params;
  const optById = new Map(sideView.techs.map((o) => [o.t.id, o]));
  const invalidIds = new Set<number>();
  const invalidRaws = new Set<string>();
  let duplicateCount = 0;

  if (techAnalysis) {
    for (const item of techAnalysis.inapplicable) {
      if (item.id !== null) invalidIds.add(item.id);
      invalidRaws.add(item.raw);
    }
    for (const item of techAnalysis.conditional) {
      if (item.kind === 'duplicate') {
        duplicateCount++;
        continue;
      }
      if (item.id !== null) invalidIds.add(item.id);
      invalidRaws.add(item.raw);
    }
  }

  const seenRaw = new Set<string>();
  const entries: MixedTechCountEntry[] = [];
  let invalidCount = 0;
  let effectiveCount = 0;
  let unmodeledCount = 0;
  let noteOnlyCount = 0;
  let numericCount = 0;
  let specialCount = 0;
  let ballisticsCount = 0;
  let trampleCount = 0;
  let splashCount = 0;
  let passThroughCount = 0;
  let buildingCount = 0;
  let costCount = 0;
  const specialNames: string[] = [];

  for (const raw of input.techs) {
    if (!raw || seenRaw.has(raw)) continue;
    seenRaw.add(raw);
    const id = posInt(raw);
    const opt = id !== null ? optById.get(id) : undefined;
    const zh = opt?.t.zh ?? (id !== null ? core.techById[id]?.zh : undefined) ?? raw;
    const hasGarrisonOrBuilding = Boolean(opt?.buildingIndices?.length || opt?.garrisonBuildingIndices?.length);
    const isInvalid =
      invalidRaws.has(raw) ||
      (id !== null && invalidIds.has(id)) ||
      (techAnalysis?.hasObjects && !opt);

    if (isInvalid) {
      invalidCount++;
      entries.push({ raw, id, zh, bucket: 'invalid', rows: opt?.rows ?? [], hasGarrisonOrBuilding });
      continue;
    }

    if (!opt) {
      noteOnlyCount++;
      entries.push({ raw, id, zh, bucket: 'note-only', rows: [], hasGarrisonOrBuilding: false });
      continue;
    }

    const res = classifyEffectiveOrFallback(input, sideView, opt, opponents, opponentHasBuildings);
    if (res.bucket === 'effective') {
      effectiveCount++;
      switch (res.category) {
        case 'numeric': numericCount++; break;
        case 'special': specialCount++; specialNames.push(zh); break;
        case 'ballistics': ballisticsCount++; break;
        case 'trample': trampleCount++; break;
        case 'splash': splashCount++; break;
        case 'pass-through': passThroughCount++; break;
        case 'building': buildingCount++; break;
        case 'cost': costCount++; break;
      }
      entries.push({ raw, id, zh, bucket: 'effective', category: res.category, rows: opt.rows, hasGarrisonOrBuilding });
    } else if (res.bucket === 'unmodeled') {
      unmodeledCount++;
      entries.push({ raw, id, zh, bucket: 'unmodeled', rows: opt.rows, hasGarrisonOrBuilding });
    } else {
      noteOnlyCount++;
      entries.push({ raw, id, zh, bucket: 'note-only', rows: opt.rows, hasGarrisonOrBuilding });
    }
  }

  const totalSelected = invalidCount + effectiveCount + unmodeledCount + noteOnlyCount;
  const issueCount = (techAnalysis?.inapplicable.length ?? 0) + (techAnalysis?.conditional.length ?? 0);
  const hasInvalid = invalidCount > 0 || duplicateCount > 0;
  const breakdownParts = buildBreakdownParts({
    numericCount, specialCount, ballisticsCount, trampleCount, splashCount, passThroughCount, buildingCount, costCount, unmodeledCount, noteOnlyCount,
  });
  const hasNonNumericBreakdown = effectiveCount !== numericCount || unmodeledCount > 0 || noteOnlyCount > 0;
  const editorBreakdownText = hasNonNumericBreakdown && breakdownParts.length > 0 ? breakdownParts.join(' · ') : null;

  let summaryText: string;
  let editorSummaryText: string;
  if (totalSelected === 0) {
    summaryText = '已选 0 项（无科技）';
    editorSummaryText = '已选 0 项（无科技）';
  } else if (invalidCount > 0) {
    const dupSuffix = duplicateCount > 0 ? ` · ${duplicateCount} 项重复` : '';
    summaryText = `已选 ${totalSelected} 项（${invalidCount} 项待清理）`;
    editorSummaryText = `已选 ${totalSelected} 项 · ${effectiveCount} 项生效 · ${invalidCount} 项待清理${dupSuffix}`;
  } else {
    const dupSuffix = duplicateCount > 0 ? ` · ${duplicateCount} 项重复` : '';
    summaryText = duplicateCount > 0 ? `已选 ${totalSelected} 项（${duplicateCount} 项重复）` : `已选 ${totalSelected} 项`;
    editorSummaryText = editorBreakdownText ? `已选 ${totalSelected} 项：${editorBreakdownText}${dupSuffix}` : `已选 ${totalSelected} 项${dupSuffix}`;
  }

  return {
    totalSelected,
    invalidCount,
    effectiveCount,
    unmodeledCount,
    noteOnlyCount,
    duplicateCount,
    issueCount,
    numericCount,
    specialCount,
    ballisticsCount,
    trampleCount,
    splashCount,
    passThroughCount,
    buildingCount,
    costCount,
    specialNames,
    entries,
    summaryText,
    editorSummaryText,
    editorBreakdownText,
    hasInvalid,
  };
}

export function buildRowTechCountView(
  sideViewCount: MixedSideTechCountView,
  rowIndex: number,
): MixedRowTechCountView {
  let rowNumericCount = 0;
  const rowSpecialNames: string[] = [];
  let rowBallisticsCount = 0;
  let rowAoeCount = 0;
  let rowCostCount = 0;
  let rowUnmodeledCount = 0;
  let rowNoteOnlyCount = 0;

  for (const entry of sideViewCount.entries) {
    if (!entry.rows.includes(rowIndex)) continue;
    if (entry.bucket === 'invalid') continue;
    if (entry.bucket === 'unmodeled') { rowUnmodeledCount++; continue; }
    if (entry.bucket === 'note-only') { rowNoteOnlyCount++; continue; }
    switch (entry.category) {
      case 'numeric': rowNumericCount++; break;
      case 'special': rowSpecialNames.push(entry.zh); break;
      case 'ballistics': rowBallisticsCount++; break;
      case 'trample':
      case 'splash':
      case 'pass-through': rowAoeCount++; break;
      case 'cost': rowCostCount++; break;
      default: break;
    }
  }

  const parts: string[] = [];
  if (rowNumericCount > 0) parts.push(`数值 ${rowNumericCount}`);
  if (rowSpecialNames.length > 0) parts.push(`机制 ${rowSpecialNames.length}（${rowSpecialNames.join('、')}）`);
  if (rowBallisticsCount > 0) parts.push(`弹道 ${rowBallisticsCount}`);
  if (rowAoeCount > 0) parts.push(`范围 ${rowAoeCount}`);
  if (rowCostCount > 0) parts.push(`费用 ${rowCostCount}`);
  if (rowUnmodeledCount > 0) parts.push(`未建模 ${rowUnmodeledCount}`);
  if (rowNoteOnlyCount > 0) parts.push(`仅说明 ${rowNoteOnlyCount}`);

  return {
    sideTotalSelected: sideViewCount.totalSelected,
    sideSummaryText: sideViewCount.totalSelected === 0 ? '本方已选 0 项（无科技）' : `本方已选 ${sideViewCount.totalSelected} 项`,
    rowNumericCount,
    rowSpecialNames,
    rowBallisticsCount,
    rowAoeCount,
    rowCostCount,
    rowBreakdownText: parts.length > 0 ? `本行${parts.join('、')}` : '本行无生效科技',
  };
}
