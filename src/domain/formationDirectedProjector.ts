import { CIV_FORMATION_COUNTERS } from '../data/civFormationCounters';
import { DATA_SOURCES } from '../data/sources';
import { militaryTechAge } from './availabilityAge';
import type { FormationCatalog, FormationEntityLink, FormationRouteView } from './civFormations';
import { entityCivLink } from './civRoute';
import { fighterFrom } from './duelFighter';
import {
  buildFormationProductionConfig,
  encodeFormationProduction,
  evaluateFormationReadiness,
} from './formationEconomics';
import {
  isEligibleEnemyLandUnit,
  THREAT_EXAMPLES,
  TREBUCHET_UNIT_ID,
  type EnemyIntel,
} from './formationEnemyCatalog';
import { routeVerifiedCombinations, sameIdList } from './formationCounterDerive';
import {
  matchFormationCounter,
  type CivFormationCountersData,
  type DeclaredTechExceptionSpec,
  type DirectedActionSelection,
  type DirectedDuelResult,
  type DirectedFormationProjection,
  type EffectiveEnemySide,
} from './formationCounters';
import { CUMAN_MERCENARY_KIPCHAK_ID } from './gameIds';
import { encodeMixedDuel, mixedDataVersion } from './mixedDuelParams';
import { MIXED_RULE, mixedFighterError } from './mixedFight';
import { baseStats, makeSimContext, simTechs } from './simulator';
import { techAvailable, unitAvailable } from './unitAvailability';

const ADJUSTMENT_CONFLICT_MSG = '所选调整与当前路线或敌情不符。请还原组合后重新选用。';

export function resolveEffectiveEnemySide(enemy: EnemyIntel, ourAge: 2 | 3 | 4): EffectiveEnemySide | null {
  if (enemy.mode === 'none') return null;
  if (enemy.mode === 'kind') {
    if (enemy.wing !== undefined || !enemy.exampleActive) return null;
    const ex = THREAT_EXAMPLES[enemy.kind][ourAge];
    return {
      civ: ex.civ,
      age: ex.age,
      unitIds: [ex.unitId],
      isExample: true,
      seenOnly: false,
      ...(ex.limited ? { limited: true as const } : {}),
    };
  }
  if (enemy.partnerMode === 'unknown') {
    if (!enemy.testSeenOnly) return null;
    return { civ: enemy.civ, age: enemy.age, unitIds: [enemy.mainUnitId], isExample: false, seenOnly: true };
  }
  if (enemy.partnerMode === 'none') {
    return { civ: enemy.civ, age: enemy.age, unitIds: [enemy.mainUnitId], isExample: false, seenOnly: false };
  }
  if (enemy.partnerUnitId === undefined) return null;
  return {
    civ: enemy.civ,
    age: enemy.age,
    unitIds: [enemy.mainUnitId, enemy.partnerUnitId],
    isExample: false,
    seenOnly: false,
  };
}

/** 校验声明式战斗科技例外（如亚美尼亚 921 费雷特斯）：目标行在列、文明时代可用、且 simTechs 对该行返回 ef !== null。 */
export function isDeclaredTechEffective(
  catalog: FormationCatalog,
  ourCiv: string,
  ourAge: 2 | 3 | 4,
  spec: DeclaredTechExceptionSpec,
  aFieldUnits: readonly number[],
): boolean {
  if (!aFieldUnits.includes(spec.requiredUnitId)) return false;
  const tech = catalog.core.techById[spec.techId];
  const unit = catalog.core.unitById[spec.requiredUnitId];
  if (!tech || !unit) return false;
  if (!techAvailable(catalog, ourCiv, spec.techId, ourAge)) return false;
  if (militaryTechAge(ourCiv, spec.techId, tech.age) > ourAge) return false;
  const simCtx = makeSimContext(catalog.core.techs, catalog.trees);
  const applicable = simTechs(simCtx, unit, ourCiv);
  const found = applicable.find((entry) => entry.t.id === spec.techId);
  return Boolean(found && found.ef !== null);
}

export function buildDirectedDuelLink({
  ourCiv,
  ourAge,
  effectiveOurUnits,
  bSide,
  aTechIds,
  catalog,
}: {
  ourCiv: string;
  ourAge: 2 | 3 | 4;
  effectiveOurUnits: readonly number[];
  bSide: EffectiveEnemySide | null;
  aTechIds: readonly number[];
  catalog: FormationCatalog;
}): DirectedDuelResult {
  const unitName = (uid: number) => catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`;
  const hasTrebuchet = effectiveOurUnits.includes(TREBUCHET_UNIT_ID);
  const aFieldUnits = hasTrebuchet ? effectiveOurUnits.filter((id) => id !== TREBUCHET_UNIT_ID) : [...effectiveOurUnits];
  const trebuchetExcluded = hasTrebuchet && aFieldUnits.length > 0;
  const trebuchetNote = trebuchetExcluded
    ? `巨型投石机只进生产。PK 仅测${aFieldUnits.map(unitName).join('、')}，无法复现整套阵容。`
    : null;

  const ourUnsupportedUnits: string[] = [];
  if (aFieldUnits.length === 0) {
    ourUnsupportedUnits.push(hasTrebuchet ? '巨型投石机（只进生产，无可测野战单位）' : '当前无可用野战单位');
  } else {
    for (const uid of aFieldUnits) {
      const unit = catalog.core.unitById[uid];
      if (!unit || uid === CUMAN_MERCENARY_KIPCHAK_ID || !unitAvailable(catalog, ourCiv, uid, ourAge)) {
        ourUnsupportedUnits.push(`${unitName(uid)}（当前文明或时代不可用）`);
        continue;
      }
      const err = mixedFighterError(fighterFrom(unit, baseStats(unit)));
      if (err !== null) ourUnsupportedUnits.push(`${unitName(uid)}（战斗模型不支持）`);
    }
  }

  const ourTooManyRows = aFieldUnits.length > 3;
  const ourTooManyRowsNote = ourTooManyRows
    ? `当前组合含 ${aFieldUnits.length} 种野战单位，超出单位 PK 每侧 3 行上限；持续生产已完整带入全部 ${aFieldUnits.length} 行。`
    : null;

  const enemyUnsupportedUnits: string[] = [];
  if (bSide) {
    if (bSide.unitIds.length === 0 || bSide.unitIds.length > 3) {
      enemyUnsupportedUnits.push('敌方兵种行数超出单位 PK 限制');
    } else {
      for (const uid of bSide.unitIds) {
        const unit = catalog.core.unitById[uid];
        if (!unit || uid === CUMAN_MERCENARY_KIPCHAK_ID || !unitAvailable(catalog, bSide.civ, uid, bSide.age)) {
          enemyUnsupportedUnits.push(`${unitName(uid)}（敌方文明或时代不可用）`);
          continue;
        }
        // Explicit policy block: Trebuchet 331 has mixedFighterError === null in data, must be blocked explicitly on enemy side.
        if (uid === TREBUCHET_UNIT_ID) {
          enemyUnsupportedUnits.push(`${unitName(uid)}（巨型投石机不参与野战混编 PK，请更正敌方兵种）`);
          continue;
        }
        const err = mixedFighterError(fighterFrom(unit, baseStats(unit)));
        if (err !== null) {
          enemyUnsupportedUnits.push(`${unitName(uid)}（战斗模型不支持，请更正敌方兵种）`);
        }
      }
    }
  }

  if (!bSide || ourUnsupportedUnits.length > 0 || ourTooManyRows || enemyUnsupportedUnits.length > 0) {
    return {
      aFieldUnits,
      aTechIds: [...aTechIds].sort((a, b) => a - b),
      bSide,
      trebuchetExcluded,
      trebuchetNote,
      ourTooManyRows,
      ourTooManyRowsNote,
      ourUnsupportedUnits,
      enemyUnsupportedUnits,
    };
  }

  const sortedTechs = [...aTechIds].sort((a, b) => a - b).map(String);
  const params = encodeMixedDuel({
    rule: MIXED_RULE,
    data: mixedDataVersion(DATA_SOURCES),
    a: {
      civ: ourCiv,
      age: String(ourAge),
      techs: sortedTechs,
      rows: aFieldUnits.map((uid) => ({ uid: String(uid), qty: '10' })),
    },
    b: {
      civ: bSide.civ,
      age: String(bSide.age),
      techs: [],
      rows: bSide.unitIds.map((uid) => ({ uid: String(uid), qty: '10' })),
    },
  });

  return {
    duelHref: `/duel?${params.toString()}`,
    aFieldUnits,
    aTechIds: [...aTechIds].sort((a, b) => a - b),
    bSide,
    trebuchetExcluded,
    trebuchetNote,
    ourTooManyRows: false,
    ourTooManyRowsNote: null,
    ourUnsupportedUnits: [],
    enemyUnsupportedUnits: [],
  };
}

export function buildDirectedProductionLink(
  ourCiv: string,
  ourAge: 2 | 3 | 4,
  effectiveOurUnits: readonly number[],
  catalog: FormationCatalog,
): { readonly productionHref?: string; readonly productionUnitIds: number[] } {
  const config = buildFormationProductionConfig(ourCiv, ourAge, effectiveOurUnits, catalog);
  if (!config.rows.length) return { productionUnitIds: [] };
  return {
    productionHref: encodeFormationProduction(config),
    productionUnitIds: config.rows.map((row) => row.unit),
  };
}

function entityLink(id: number, civ: string, catalog: FormationCatalog): FormationEntityLink {
  const unit = catalog.core.unitById[id];
  return { id, kind: 'unit', zh: unit?.zh ?? String(id), href: entityCivLink('unit', id, civ), unavailable: !unit };
}

/** 统一投影：校验敌情与 13 键调整、运行四级匹配、两阶段派生 effectiveOurUnits、计算成型费用与双工具实算入口。 */
export function projectDirectedFormationActions({
  view,
  ourCiv,
  enemy,
  enemySyntaxError = null,
  actionSyntaxError = null,
  selection = {},
  catalog,
  data = CIV_FORMATION_COUNTERS,
}: {
  view: FormationRouteView;
  ourCiv: string;
  enemy: EnemyIntel;
  enemySyntaxError?: string | null;
  actionSyntaxError?: string | null;
  selection?: DirectedActionSelection;
  catalog: FormationCatalog;
  data?: CivFormationCountersData;
}): DirectedFormationProjection {
  const ourAge = view.route.age;
  const defaultUnits = view.activeUnits.map((u) => u.id);

  let enemyError = enemySyntaxError;
  let validEnemy: EnemyIntel = enemySyntaxError ? { mode: 'none' } : enemy;
  if (!enemyError && enemy.mode === 'specific') {
    const main = catalog.core.unitById[enemy.mainUnitId];
    if (!main || !isEligibleEnemyLandUnit(catalog, enemy.civ, enemy.age, main)) {
      enemyError = `敌方主力单位在${enemy.civ}的该时代下不可用或非陆战单位。`;
      validEnemy = { mode: 'none' };
    } else if (enemy.partnerMode === 'known') {
      const partner = enemy.partnerUnitId !== undefined ? catalog.core.unitById[enemy.partnerUnitId] : undefined;
      if (!partner || enemy.partnerUnitId === enemy.mainUnitId || !isEligibleEnemyLandUnit(catalog, enemy.civ, enemy.age, partner)) {
        enemyError = `敌方搭档单位在${enemy.civ}的该时代下不可用或与主力重复。`;
        validEnemy = { mode: 'none' };
      }
    }
  }

  let adjustmentError = actionSyntaxError;
  let validHold: readonly number[] | undefined;
  if (!adjustmentError && selection.hold) {
    const verified = routeVerifiedCombinations(ourCiv, ourAge, view.route, data, catalog);
    if (!verified.some((combo) => sameIdList(combo, selection.hold!))) adjustmentError = ADJUSTMENT_CONFLICT_MSG;
    else validHold = selection.hold;
  }

  const baseUnits = validHold ?? defaultUnits;
  const match =
    !enemyError && !adjustmentError && validEnemy.mode !== 'none'
      ? matchFormationCounter({ ourCiv, ourAge, route: view.route, baseUnits, enemy: validEnemy, catalog, data })
      : null;

  let tightActive = false;
  let validAct: readonly number[] | undefined;
  let fieldDropActive = false;
  let activeTechIds: number[] = [];

  if (!enemyError && !adjustmentError) {
    if (selection.tight) {
      if (!match?.proposal?.tightFallback) adjustmentError = ADJUSTMENT_CONFLICT_MSG;
      else tightActive = true;
    }
    if (!adjustmentError && selection.act) {
      if (!match?.proposal || match.proposal.unchanged || !sameIdList(selection.act, match.proposal.proposedUnits)) {
        adjustmentError = ADJUSTMENT_CONFLICT_MSG;
      } else {
        validAct = selection.act;
      }
    }
    const preDropCheck = validAct ?? baseUnits;
    const drop = match?.proposal?.optionalFieldDrop;
    if (!adjustmentError && selection.field) {
      const dropAllowed =
        Boolean(drop) && (!drop!.requireAdopted || validAct !== undefined) && preDropCheck.includes(drop!.unitId) && preDropCheck.length > 1;
      if (!dropAllowed) adjustmentError = ADJUSTMENT_CONFLICT_MSG;
      else fieldDropActive = true;
    }
    const afterDropCheck = fieldDropActive && drop ? preDropCheck.filter((id) => id !== drop.unitId) : preDropCheck;
    const aFieldCheck = afterDropCheck.filter((id) => id !== TREBUCHET_UNIT_ID);
    if (!adjustmentError && selection.tech?.length) {
      const declared = match?.proposal?.declaredTechException;
      const allValid =
        Boolean(declared) &&
        selection.tech.length === 1 &&
        selection.tech[0] === declared!.techId &&
        isDeclaredTechEffective(catalog, ourCiv, ourAge, declared!, aFieldCheck);
      if (!allValid) adjustmentError = ADJUSTMENT_CONFLICT_MSG;
      else activeTechIds = [...selection.tech];
    }
  }

  const safeBase = adjustmentError ? defaultUnits : baseUnits;
  const preDropUnits = adjustmentError ? defaultUnits : (validAct ?? safeBase);
  const dropSpec = adjustmentError ? undefined : match?.proposal?.optionalFieldDrop;
  const canApplyFieldDrop =
    !adjustmentError &&
    fieldDropActive &&
    Boolean(dropSpec) &&
    (!dropSpec!.requireAdopted || validAct !== undefined) &&
    preDropUnits.includes(dropSpec!.unitId) &&
    preDropUnits.length > 1;
  const effectiveOurUnits = canApplyFieldDrop ? preDropUnits.filter((id) => id !== dropSpec!.unitId) : preDropUnits;
  const effectiveMatch = adjustmentError ? null : match;

  const canToggleFieldDrop =
    !adjustmentError &&
    Boolean(dropSpec) &&
    (!dropSpec!.requireAdopted || validAct !== undefined) &&
    preDropUnits.includes(dropSpec!.unitId) &&
    preDropUnits.length > 1;

  const aFieldPreview = effectiveOurUnits.filter((id) => id !== TREBUCHET_UNIT_ID);
  const declaredSpec = effectiveMatch?.proposal?.declaredTechException;
  const canToggleDeclaredTech =
    !adjustmentError && Boolean(declaredSpec) && isDeclaredTechEffective(catalog, ourCiv, ourAge, declaredSpec!, aFieldPreview);

  const bSide = !enemyError && !adjustmentError ? resolveEffectiveEnemySide(validEnemy, ourAge) : null;
  const duel = buildDirectedDuelLink({
    ourCiv,
    ourAge,
    effectiveOurUnits,
    bSide,
    aTechIds: adjustmentError ? [] : activeTechIds,
    catalog,
  });

  const prod = buildDirectedProductionLink(ourCiv, ourAge, effectiveOurUnits, catalog);
  const sameAsDefault = sameIdList(effectiveOurUnits, defaultUnits);
  const assumedCompleted = effectiveMatch?.proposal?.assumedCompletedTechs;
  const readiness =
    sameAsDefault && !assumedCompleted?.length
      ? { ...view.readiness, ...(prod.productionHref ? { productionHref: prod.productionHref } : {}) }
      : {
          ...evaluateFormationReadiness({
            civ: ourCiv,
            age: ourAge,
            unitIds: effectiveOurUnits,
            ctx: catalog,
            priorTechIds: view.route.priorTechs,
            completedTechIds: assumedCompleted?.length ? assumedCompleted : undefined,
          }),
          ...(prod.productionHref ? { productionHref: prod.productionHref } : {}),
        };

  let exampleSpec: DirectedFormationProjection['exampleSpec'] = null;
  if (!enemyError && !adjustmentError && validEnemy.mode === 'kind' && validEnemy.wing === undefined) {
    const ex = THREAT_EXAMPLES[validEnemy.kind][ourAge];
    exampleSpec = {
      civ: ex.civ,
      age: ex.age,
      unitId: ex.unitId,
      unitZh: catalog.core.unitById[ex.unitId]?.zh ?? String(ex.unitId),
      ...(ex.limited ? { limited: true as const } : {}),
    };
  }

  return {
    ourCiv,
    ourAge,
    route: view.route,
    defaultUnits,
    baseUnits: safeBase,
    effectiveOurUnits,
    effectiveOurEntities: effectiveOurUnits.map((id) => entityLink(id, ourCiv, catalog)),
    enemy: validEnemy,
    enemyError,
    adjustmentError,
    match: effectiveMatch,
    adopted: Boolean(!adjustmentError && validAct),
    tightActive: !adjustmentError && tightActive,
    fieldDropActive: canApplyFieldDrop,
    holdActive: Boolean(!adjustmentError && validHold && !sameIdList(validHold, defaultUnits)),
    activeTechIds: adjustmentError ? [] : activeTechIds,
    canToggleFieldDrop,
    canToggleDeclaredTech,
    duel,
    productionHref: prod.productionHref,
    productionUnitIds: prod.productionUnitIds,
    readiness,
    exampleSpec,
  };
}
