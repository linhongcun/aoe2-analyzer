/**
 * 沙盘导出至单位 PK 的单侧快照编队规划与单方案 B 侧对手规划（issue 1959）。
 * 纯函数，零 React、零 features/、零静态 CORE 依赖。
 */
import { civByEn } from '../data';
import { FIGHT_CAP } from './contactValidate';
import { costSum } from './duel';
import { applicableTrainingTechs, quoteTraining } from './duelTrainingCost';
import { resolveStartingScoutUnitId } from './mapModel';
import { computeStandardOpponentTechIds, defaultFrontlineRowOrder } from './sandboxDuelBenchmarks';
import { evaluateUnitCombatEligibility, filterExplicitMilitaryTechs, formatSandboxClock, scaleRowsToCap } from './sandboxDuelCore';
import type {
  ExportCombatRow,
  ExportEligibleCandidate,
  InTrainingDisclosure,
  OmittedUnitDisclosure,
  SandboxDuelAge,
  SandboxDuelBlocker,
  SandboxDuelExportInput,
  SandboxDuelOpponentConfig,
  SandboxDuelSideOptions,
  SandboxDuelSidePlan,
  StartingScoutStatus,
} from './sandboxDuelTypes';
import type { SandboxTimeSnapshot } from './sandboxSnapshot';
import type { SimContext } from './simulator';
import { perUnitCost, unitTrainCount } from './trainBatch';
import type { Unit } from './types';
import { unitAvailable } from './unitAvailability';

const POSITIVE_INT_RE = /^[1-9]\d*$/;
const MAX_MIXED_ROWS = 3;

function parseQtyInput(raw: number | string | undefined): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly error: string } {
  const str = typeof raw === 'number' ? (Number.isInteger(raw) ? String(raw) : '') : String(raw ?? '').trim();
  if (!POSITIVE_INT_RE.test(str)) {
    return { ok: false, error: '请输入 1–200 的正整数' };
  }
  const n = Number(str);
  if (!Number.isSafeInteger(n) || n < 1 || n > FIGHT_CAP) {
    return { ok: false, error: '数量须在 1–200 之间' };
  }
  return { ok: true, value: n };
}

function unitEffectiveCostOf(simCtx: SimContext, unit: Unit, civ: string | undefined, age: SandboxDuelAge, completedTechSet: ReadonlySet<number>): number {
  const tc = unitTrainCount(unit);
  if (!civ) return costSum(perUnitCost(unit.cost, tc));
  const costs = applicableTrainingTechs(simCtx, unit, civ, age);
  const quote = quoteTraining(unit, civ, age, completedTechSet, costs);
  return costSum(perUnitCost(quote.price.cost, tc));
}

function resolveStartingScout(params: {
  readonly isGeneric: boolean;
  readonly effectiveCiv: string;
  readonly age: SandboxDuelAge;
  readonly includeStartingScout: boolean;
  readonly snapshot: SandboxTimeSnapshot;
  readonly core: SandboxDuelExportInput['core'];
  readonly trees: SandboxDuelExportInput['trees'];
}): StartingScoutStatus {
  const { isGeneric, effectiveCiv, age, includeStartingScout, snapshot, core, trees } = params;
  const count = Math.max(0, Math.floor(snapshot.startingScoutCount));
  if (count <= 0) {
    return {
      unitId: null,
      unitZh: null,
      count: 0,
      available: false,
      included: false,
      mergedIntoExisting: false,
      unavailableKind: 'zero_starting_scout',
      disabledReasonZh: '本次开局没有初始侦察单位。',
    };
  }
  if (isGeneric) {
    return {
      unitId: null,
      unitZh: null,
      count,
      available: false,
      included: false,
      mergedIntoExisting: false,
      unavailableKind: 'generic_civ',
      disabledReasonZh: '请先指定具体对战文明，再按该文明初始侦察单位计入。',
    };
  }
  const scoutId = resolveStartingScoutUnitId(effectiveCiv, core);
  const scoutUnit = scoutId !== null ? core.unitById[scoutId] : undefined;
  if (!scoutUnit) {
    return {
      unitId: null,
      unitZh: null,
      count,
      available: false,
      included: false,
      mergedIntoExisting: false,
      disabledReasonZh: '当前文明的侦察单位尚未确认，暂不计入。',
    };
  }
  if (!unitAvailable({ core, trees }, effectiveCiv, scoutUnit.id, age)) {
    return {
      unitId: scoutUnit.id,
      unitZh: scoutUnit.zh,
      count,
      available: false,
      included: false,
      mergedIntoExisting: false,
      unavailableKind: 'dark_age_locked',
      disabledReasonZh: `黑暗时代初始斥候（${scoutUnit.zh}）在单位 PK 目录中自封建时代解锁，黑暗快照暂不纳入。`,
    };
  }
  const hadExisting = snapshot.army.some((row) => row.unitId === scoutUnit.id && row.count > 0);
  return {
    unitId: scoutUnit.id,
    unitZh: scoutUnit.zh,
    count,
    available: true,
    included: includeStartingScout,
    mergedIntoExisting: includeStartingScout && hadExisting,
  };
}

export function planSnapshotSide(params: {
  readonly side: 'a' | 'b';
  readonly snapshot: SandboxTimeSnapshot;
  readonly options?: SandboxDuelSideOptions;
  readonly core: SandboxDuelExportInput['core'];
  readonly trees: SandboxDuelExportInput['trees'];
  readonly simCtx: SimContext;
}): SandboxDuelSidePlan {
  const { side, snapshot, options, core, trees, simCtx } = params;
  const rawCiv = options?.originalCiv?.trim() || snapshot.civ;
  const overrideCiv = options?.civOverride?.trim();
  const effectiveCiv = overrideCiv || snapshot.civ;
  const isValidCiv = effectiveCiv !== 'Generic' && Boolean(civByEn(effectiveCiv)) && Boolean(trees.t[effectiveCiv]);
  const isGeneric = !isValidCiv;
  const resolvedFromGeneric = rawCiv === 'Generic' && isValidCiv;
  const civZh = isValidCiv ? (civByEn(effectiveCiv)?.zh ?? effectiveCiv) : '通用文明';
  const age: SandboxDuelAge = snapshot.reachedAge;

  const startingScout = resolveStartingScout({
    isGeneric,
    effectiveCiv,
    age,
    includeStartingScout: Boolean(options?.includeStartingScout),
    snapshot,
    core,
    trees,
  });

  const workingArmy: { unitId: number; count: number }[] = snapshot.army.filter((r) => r.count > 0).map((r) => ({ unitId: r.unitId, count: r.count }));
  const appendedScoutUnitId = startingScout.included && !startingScout.mergedIntoExisting && startingScout.unitId !== null ? startingScout.unitId : null;
  if (startingScout.included && startingScout.unitId !== null && startingScout.count > 0) {
    const scoutQty = startingScout.count;
    const existing = workingArmy.find((r) => r.unitId === startingScout.unitId);
    if (existing) existing.count += scoutQty;
    else workingArmy.push({ unitId: startingScout.unitId, count: scoutQty });
  }

  const omittedUnits: OmittedUnitDisclosure[] = [];
  const omittedUnitObjs: { unit: Unit; zh: string }[] = [];
  const eligibleRaw: { unit: Unit; rawCount: number }[] = [];

  for (const row of workingArmy) {
    const u = core.unitById[row.unitId];
    const elig = evaluateUnitCombatEligibility(u, { core, trees, civ: isValidCiv ? effectiveCiv : undefined, reachedAge: age });
    if (!elig.eligible) {
      const zh = u?.zh ?? `单位 ${row.unitId}`;
      omittedUnits.push({ unitId: row.unitId, unitZh: zh, count: row.count, code: elig.code, reasonZh: elig.reasonZh });
      if (u) omittedUnitObjs.push({ unit: u, zh });
    } else if (u) {
      eligibleRaw.push({ unit: u, rawCount: row.count });
    }
  }

  // 仅以沙盘真实产线可战兵种校验文明兼容，排除由侦察开关动态附加的非产线初始斥候
  const requiredUnitIdsForCivCheck = eligibleRaw.map((x) => x.unit.id).filter((id) => id !== appendedScoutUnitId);
  const inTraining: InTrainingDisclosure[] = snapshot.inTrainingArmy
    .filter((r) => r.count > 0)
    .map((r) => ({ unitId: r.unitId, unitZh: core.unitById[r.unitId]?.zh ?? `单位 ${r.unitId}`, count: r.count }));

  const completedTechSet = new Set<number>(snapshot.completedTechIds);
  const scored = eligibleRaw
    .map((item) => {
      const unitEffectiveCost = unitEffectiveCostOf(simCtx, item.unit, isValidCiv ? effectiveCiv : undefined, age, completedTechSet);
      return {
        unitId: item.unit.id,
        unit: item.unit,
        rawCount: item.rawCount,
        unitEffectiveCost,
        totalEffectiveCost: unitEffectiveCost * item.rawCount,
      };
    })
    .sort((a, b) => b.totalEffectiveCost - a.totalEffectiveCost || b.rawCount - a.rawCount || a.unitId - b.unitId);

  const scoredById = new Map(scored.map((s) => [s.unitId, s]));
  const blockers: SandboxDuelBlocker[] = [];
  const firstCombatUnitAt = options?.firstCombatUnitAt !== undefined ? options.firstCombatUnitAt : snapshot.firstCombatUnitAt;

  if (scored.length === 0) {
    blockers.push({ code: 'empty_army', side, firstCombatUnitAt, messageZh: `${formatSandboxClock(snapshot.atSec)} 尚无已成军可战部队` });
  }
  if (isGeneric) {
    blockers.push({ code: 'needs_civ', side, messageZh: '请先为通用文明指定具体对战文明' });
  }

  let selectedIds: number[];
  if (options?.selectedUnitIds !== undefined && scored.length > 0) {
    const deduped = [...new Set(options.selectedUnitIds)];
    const valid = deduped.filter((id) => scoredById.has(id));
    if (valid.length !== deduped.length || deduped.length < 1 || deduped.length > MAX_MIXED_ROWS) {
      blockers.push({
        code: 'invalid_selection',
        side,
        messageZh:
          deduped.length < 1 ? '请至少勾选 1 种主力兵种' : deduped.length > MAX_MIXED_ROWS ? '混编最多支持选择 3 种主力兵种' : '所选兵种不在当前时刻可战清单内',
      });
    }
    selectedIds = valid.slice(0, MAX_MIXED_ROWS);
  } else {
    selectedIds = scored.slice(0, MAX_MIXED_ROWS).map((s) => s.unitId);
  }

  const selectedSet = new Set(selectedIds);
  const eligibleCandidates: ExportEligibleCandidate[] = scored.map((s) => ({ ...s, selected: selectedSet.has(s.unitId) }));

  for (const s of scored) {
    if (!selectedSet.has(s.unitId)) {
      omittedUnits.push({
        unitId: s.unitId,
        unitZh: s.unit.zh,
        count: s.rawCount,
        code: 'over_row_limit',
        reasonZh: '未入选前 3 行主力（混编最多支持 3 行）',
      });
      omittedUnitObjs.push({ unit: s.unit, zh: s.unit.zh });
    }
  }

  const defaultOrdered = defaultFrontlineRowOrder(scored.filter((s) => selectedSet.has(s.unitId)));
  const ordered =
    options?.rowOrder && options.rowOrder.length > 0
      ? (() => {
          const rank = new Map(options.rowOrder.map((uid, idx) => [uid, idx]));
          return [...defaultOrdered].sort((a, b) => (rank.get(a.unitId) ?? 99) - (rank.get(b.unitId) ?? 99));
        })()
      : defaultOrdered;

  const rawSelectedTotal = ordered.reduce((sum, r) => sum + r.rawCount, 0);
  const overCap = rawSelectedTotal > FIGHT_CAP;
  const capMode: 'scale' | 'manual' = overCap && options?.capMode === 'manual' ? 'manual' : 'scale';
  const qtyErrors: Record<number, string> = {};
  let totalQtyError: string | null = null;
  let scaled = false;
  let finalRows: ExportCombatRow[];

  if (capMode === 'manual') {
    let allValid = true;
    let manualSum = 0;
    finalRows = ordered.map((r) => {
      const rawDraft = options?.manualQtyByUnitId && Object.hasOwn(options.manualQtyByUnitId, r.unitId) ? options.manualQtyByUnitId[r.unitId] : r.rawCount;
      const parsed = parseQtyInput(rawDraft);
      if (!parsed.ok) {
        allValid = false;
        qtyErrors[r.unitId] = parsed.error;
        return { ...r, qty: 0, ranged: r.unit.rng > 1 };
      }
      manualSum += parsed.value;
      return { ...r, qty: parsed.value, ranged: r.unit.rng > 1 };
    });
    if (allValid && manualSum > FIGHT_CAP) {
      totalQtyError = `已选各行合计 ${manualSum} 人，超过单侧 ${FIGHT_CAP} 人上限`;
    }
    if (!allValid || totalQtyError) {
      blockers.push({ code: 'invalid_qty', side, messageZh: totalQtyError ?? '请修正手动微调的兵力数量（每行 1–200，合计不超过 200）' });
    }
  } else {
    const scaleRes = scaleRowsToCap(
      ordered.map((r) => ({ unitId: r.unitId, qty: r.rawCount })),
      FIGHT_CAP,
    );
    scaled = scaleRes.scaled;
    const qtyMap = new Map(scaleRes.rows.map((r) => [r.unitId, r.qty]));
    finalRows = ordered.map((r) => ({ ...r, qty: qtyMap.get(r.unitId) ?? r.rawCount, ranged: r.unit.rng > 1 }));
  }

  const finalTotal = finalRows.reduce((sum, r) => sum + r.qty, 0);
  const techFiltered =
    isValidCiv && finalRows.length > 0
      ? filterExplicitMilitaryTechs({
          simCtx,
          core,
          trees,
          civ: effectiveCiv,
          age,
          keptUnits: finalRows.map((r) => r.unit),
          omittedUnits: omittedUnitObjs,
          completedTechIds: snapshot.completedTechIds,
        })
      : { techIds: [], techs: [], omittedTechs: [] };

  return {
    side,
    source: 'snapshot',
    rawCiv,
    civ: effectiveCiv,
    civZh,
    isGeneric,
    resolvedFromGeneric,
    age,
    atSec: snapshot.atSec,
    eligibleCandidates,
    rows: finalRows,
    rawSelectedTotal,
    finalTotal,
    overCap,
    capMode,
    scaled,
    qtyErrors,
    totalQtyError,
    techIds: techFiltered.techIds,
    techs: techFiltered.techs,
    omittedUnits,
    omittedTechs: techFiltered.omittedTechs,
    inTraining,
    startingScout,
    firstCombatUnitAt,
    requiredUnitIdsForCivCheck,
    blockers,
  };
}

export function planOpponentSide(params: {
  readonly opponent: SandboxDuelOpponentConfig;
  readonly core: SandboxDuelExportInput['core'];
  readonly trees: SandboxDuelExportInput['trees'];
  readonly simCtx: SimContext;
}): SandboxDuelSidePlan {
  const { opponent, core, trees, simCtx } = params;
  const civInfo = civByEn(opponent.civ);
  const validCiv = Boolean(civInfo && trees.t[opponent.civ]);
  const blockers: SandboxDuelBlocker[] = [];
  const qtyErrors: Record<number, string> = {};

  if (!validCiv) blockers.push({ code: 'invalid_opponent', side: 'b', messageZh: '请为 B 方对手选择有效文明' });
  const unit = core.unitById[opponent.unitId];
  const elig = evaluateUnitCombatEligibility(unit, { core, trees, civ: validCiv ? opponent.civ : undefined, reachedAge: opponent.age });
  if (!elig.eligible) blockers.push({ code: 'invalid_opponent', side: 'b', messageZh: `B 方对手兵种不可用：${elig.reasonZh}` });

  const qtyParsed = parseQtyInput(opponent.qty);
  if (!qtyParsed.ok) {
    qtyErrors[opponent.unitId] = qtyParsed.error;
    blockers.push({ code: 'invalid_qty', side: 'b', messageZh: `B 方对手数量无效：${qtyParsed.error}` });
  }
  const qty = qtyParsed.ok ? qtyParsed.value : 0;

  let techIds: number[] = [];
  if (validCiv && elig.eligible && unit) {
    if (opponent.explicitTechIds !== undefined) {
      techIds = [
        ...filterExplicitMilitaryTechs({
          simCtx,
          core,
          trees,
          civ: opponent.civ,
          age: opponent.age,
          keptUnits: [unit],
          completedTechIds: opponent.explicitTechIds,
        }).techIds,
      ];
    } else if (opponent.withStandardTechs) {
      techIds = computeStandardOpponentTechIds(simCtx, core, trees, opponent.civ, opponent.age, unit.id);
    }
  }
  const techs = techIds.map((id) => core.techById[id]).filter((t): t is NonNullable<typeof t> => Boolean(t));
  const unitEffectiveCost = unit ? unitEffectiveCostOf(simCtx, unit, validCiv ? opponent.civ : undefined, opponent.age, new Set(techIds)) : 0;
  const rows: ExportCombatRow[] =
    unit && elig.eligible
      ? [{ unitId: unit.id, unit, rawCount: qty, qty, unitEffectiveCost, totalEffectiveCost: unitEffectiveCost * qty, ranged: unit.rng > 1 }]
      : [];

  return {
    side: 'b',
    source: 'opponent',
    rawCiv: opponent.civ,
    civ: opponent.civ,
    civZh: civInfo?.zh ?? opponent.civ,
    isGeneric: !validCiv,
    resolvedFromGeneric: false,
    age: opponent.age,
    atSec: null,
    eligibleCandidates: rows.map((r) => ({ ...r, selected: true })),
    rows,
    rawSelectedTotal: qty,
    finalTotal: qty,
    overCap: false,
    capMode: 'scale',
    scaled: false,
    qtyErrors,
    totalQtyError: null,
    techIds,
    techs,
    omittedUnits: [],
    omittedTechs: [],
    inTraining: [],
    startingScout: { unitId: null, unitZh: null, count: 0, available: false, included: false, mergedIntoExisting: false },
    firstCombatUnitAt: null,
    requiredUnitIdsForCivCheck: [],
    blockers,
  };
}
