/** 单位详情路由状态还原、未知文明兜底、前置闭包清洗与跨形态/升降档迁移纯函数。 */
import { civByEn } from '../data';
import { militaryTechAge } from './availabilityAge';
import { prereqChain } from './prereq';
import { applicableSimCostTechs, mergeSimCostTechs } from './simEffectiveCost';
import { parseUnitPath, simTechs, unitPath, type SimContext } from './simulator';
import type { Tech, Unit } from './types';
import { resolveUnitCoreFullTechIds, unitCoreNaturalAge, type UnitCoreMode } from './unitCorePreview';

export interface ResolvedUnitCoreRoute {
  readonly effectiveCiv: string | null;
  readonly cannotTrain: boolean;
  readonly invalidCivEn: string | null;
  readonly hasUnknownCivInput: boolean;
  readonly mode: UnitCoreMode;
  readonly activeAge: number;
  readonly activeSelIds: readonly number[];
  readonly hasEncodedRoute: boolean;
  readonly needsCanonicalReplace: boolean;
  readonly canonicalTarget: { readonly pathname: string; readonly search: string } | null;
  readonly removedTechNames: readonly string[];
  readonly waitingTrees: boolean;
}

function toParams(search: string): URLSearchParams {
  return new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
}

function formatSearch(params: URLSearchParams): string {
  const q = params.toString();
  return q ? `?${q}` : '';
}

function sameSortedIds(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function selectableIdSetFor(ctx: SimContext, unit: Unit, civ: string): Set<number> {
  const avail = simTechs(ctx, unit, civ);
  const costTechs = unit.formOrigin ? [] : applicableSimCostTechs(ctx, unit, civ);
  const costIds = new Set(costTechs.map((item) => item.tech.id));
  const merged = mergeSimCostTechs(avail, costTechs);
  return new Set(merged.filter((row) => row.ef !== null || costIds.has(row.t.id)).map((row) => row.t.id));
}

/** 按目标文明科技树、时代上限与前置闭包剪枝校验自选科技列表（不自动补回缺失前置）。 */
export function sanitizeTechSelectionWithPrereqs(
  ctx: SimContext,
  unit: Unit,
  owner: Unit,
  civ: string,
  requestedAge: number,
  selectedIds: readonly number[],
  techById: Readonly<Record<number, Tech>>,
): { nextAge: number; keptIds: number[]; removedTechs: Tech[] } {
  const natAge = unitCoreNaturalAge(civ, owner);
  const nextAge = Math.max(natAge, Math.min(4, Math.floor(requestedAge)));
  const selectable = selectableIdSetFor(ctx, unit, civ);
  const unique = [...new Set(selectedIds)];

  const kept = new Set<number>();
  for (const id of unique) {
    const tech = techById[id];
    if (tech && selectable.has(id) && militaryTechAge(civ, id, tech.age) <= nextAge) {
      kept.add(id);
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const id of [...kept]) {
      const tech = techById[id];
      if (!tech) {
        kept.delete(id);
        changed = true;
        continue;
      }
      const chain = prereqChain(tech, techById as Record<number, Tech>);
      if (chain.some((pre) => selectable.has(pre.id) && !kept.has(pre.id))) {
        kept.delete(id);
        changed = true;
      }
    }
  }

  const keptIds = [...kept].sort((a, b) => a - b);
  const removedTechs = unique
    .filter((id) => !kept.has(id))
    .sort((a, b) => a - b)
    .map((id) => techById[id])
    .filter((tech): tech is Tech => tech !== undefined);

  return { nextAge, keptIds, removedTechs };
}

/** 按固定优先序从当前路由还原实时战力配置状态与单次规范化清洗目标（fail-closed）。 */
export function resolveUnitCoreRouteState(input: {
  pathname: string;
  search: string;
  unit: Unit;
  owner: Unit;
  isSubform: boolean;
  simCtx: SimContext | null;
  treesReady: boolean;
  techById: Readonly<Record<number, Tech>>;
}): ResolvedUnitCoreRoute {
  const { pathname, search, unit, owner, isSubform, simCtx, treesReady, techById } = input;
  const rt = parseUnitPath(pathname);
  const params = toParams(search);
  const isSingleCiv = isSubform || owner.civs.length === 1;
  const canTrainCiv = (en: string) => owner.civs.includes(en);
  const defaultNatAge = Math.max(1, Math.min(4, owner.age));

  const rawPathCiv = rt?.civ?.trim() ?? '';
  const rawQueryCiv = params.get('civ')?.trim() ?? '';
  const pathCiv = rawPathCiv ? civByEn(rawPathCiv) : undefined;
  const queryCiv = rawQueryCiv ? civByEn(rawQueryCiv) : undefined;
  const hasUnknownPathCiv = rawPathCiv !== '' && !pathCiv;
  const hasUnknownQueryCiv = rawQueryCiv !== '' && !queryCiv;
  const hasUnknownCivInput = hasUnknownPathCiv || hasUnknownQueryCiv;

  // 1. 未知路径文明：强制忽略附着时代/科技段，按 queryCiv 合法性 fail-closed 降级
  if (hasUnknownPathCiv) {
    const cleanParams = toParams(search);
    cleanParams.delete('preset');
    cleanParams.delete('relics');

    if (queryCiv && canTrainCiv(queryCiv.en)) {
      if (isSingleCiv) cleanParams.delete('civ');
      else cleanParams.set('civ', queryCiv.en);
      const target = { pathname: `/unit/${unit.id}`, search: formatSearch(cleanParams) };
      return {
        effectiveCiv: queryCiv.en,
        cannotTrain: false,
        invalidCivEn: null,
        hasUnknownCivInput: true,
        mode: 'base',
        activeAge: unitCoreNaturalAge(queryCiv.en, owner),
        activeSelIds: [],
        hasEncodedRoute: false,
        needsCanonicalReplace: target.pathname !== pathname || target.search !== search,
        canonicalTarget: target,
        removedTechNames: [],
        waitingTrees: false,
      };
    }

    if (queryCiv && !canTrainCiv(queryCiv.en)) {
      cleanParams.set('civ', queryCiv.en);
      const target = { pathname: `/unit/${unit.id}`, search: formatSearch(cleanParams) };
      return {
        effectiveCiv: null,
        cannotTrain: true,
        invalidCivEn: queryCiv.en,
        hasUnknownCivInput: true,
        mode: 'base',
        activeAge: defaultNatAge,
        activeSelIds: [],
        hasEncodedRoute: false,
        needsCanonicalReplace: target.pathname !== pathname || target.search !== search,
        canonicalTarget: target,
        removedTechNames: [],
        waitingTrees: false,
      };
    }

    cleanParams.delete('civ');
    const target = { pathname: `/unit/${unit.id}`, search: formatSearch(cleanParams) };
    return {
      effectiveCiv: null,
      cannotTrain: false,
      invalidCivEn: null,
      hasUnknownCivInput: true,
      mode: 'base',
      activeAge: defaultNatAge,
      activeSelIds: [],
      hasEncodedRoute: false,
      needsCanonicalReplace: target.pathname !== pathname || target.search !== search,
      canonicalTarget: target,
      removedTechNames: [],
      waitingTrees: false,
    };
  }

  // 2. 已知路径文明
  let effectiveCiv: string | null;
  let forceReplaceFromFallback = false;

  if (pathCiv) {
    if (canTrainCiv(pathCiv.en)) {
      effectiveCiv = pathCiv.en;
    } else if (!isSingleCiv && queryCiv && canTrainCiv(queryCiv.en)) {
      effectiveCiv = queryCiv.en;
      forceReplaceFromFallback = true;
    } else {
      return {
        effectiveCiv: null,
        cannotTrain: true,
        invalidCivEn: pathCiv.en,
        hasUnknownCivInput,
        mode: 'base',
        activeAge: defaultNatAge,
        activeSelIds: [],
        hasEncodedRoute: false,
        needsCanonicalReplace: false,
        canonicalTarget: null,
        removedTechNames: [],
        waitingTrees: false,
      };
    }
  } else if (queryCiv) {
    if (!canTrainCiv(queryCiv.en)) {
      return {
        effectiveCiv: null,
        cannotTrain: true,
        invalidCivEn: queryCiv.en,
        hasUnknownCivInput: false,
        mode: 'base',
        activeAge: defaultNatAge,
        activeSelIds: [],
        hasEncodedRoute: false,
        needsCanonicalReplace: false,
        canonicalTarget: null,
        removedTechNames: [],
        waitingTrees: false,
      };
    }
    effectiveCiv = queryCiv.en;
  } else {
    effectiveCiv = isSingleCiv ? (owner.civs[0] ?? null) : null;
  }

  const hasEncodedRoute = Boolean(rt && (rt.age !== undefined || rt.ids.length > 0) && effectiveCiv);
  const natAge = effectiveCiv ? unitCoreNaturalAge(effectiveCiv, owner) : defaultNatAge;

  // 3. 未编码基础路径：严格保持 base 口径，仅清理未知 ?civ=、冗余 ?civ= 或非法 ?preset=
  if (!hasEncodedRoute) {
    const cleanParams = toParams(search);
    let dirty = forceReplaceFromFallback;
    if (hasUnknownQueryCiv) {
      cleanParams.delete('civ');
      dirty = true;
    }
    if (cleanParams.has('preset')) {
      cleanParams.delete('preset');
      dirty = true;
    }
    if (pathCiv && rawQueryCiv !== '') {
      cleanParams.delete('civ');
      dirty = true;
    }
    let targetPath = pathname;
    if (forceReplaceFromFallback && effectiveCiv) {
      cleanParams.delete('relics');
      cleanParams.set('civ', effectiveCiv);
      targetPath = `/unit/${unit.id}`;
    } else if (hasUnknownQueryCiv) {
      targetPath = `/unit/${unit.id}`;
    }
    const targetSearch = formatSearch(cleanParams);
    const needsCanonicalReplace = dirty && (targetPath !== pathname || targetSearch !== search);
    return {
      effectiveCiv,
      cannotTrain: false,
      invalidCivEn: null,
      hasUnknownCivInput,
      mode: 'base',
      activeAge: natAge,
      activeSelIds: [],
      hasEncodedRoute: false,
      needsCanonicalReplace,
      canonicalTarget: needsCanonicalReplace ? { pathname: targetPath, search: targetSearch } : null,
      removedTechNames: [],
      waitingTrees: false,
    };
  }

  // 4. 编码路径等待科技树就绪：保留原地址与待恢复意图，绝不改写 URL
  if (!treesReady || !simCtx || !effectiveCiv || !rt) {
    return {
      effectiveCiv,
      cannotTrain: false,
      invalidCivEn: null,
      hasUnknownCivInput,
      mode: 'base',
      activeAge: Math.max(natAge, Math.min(4, Math.floor(rt?.age ?? natAge))),
      activeSelIds: [],
      hasEncodedRoute: true,
      needsCanonicalReplace: false,
      canonicalTarget: null,
      removedTechNames: [],
      waitingTrees: true,
    };
  }

  // 5. 编码路径科技树已就绪：时代钳制、前置闭包剪枝、空满科技 preset=full 区分与规范地址生成
  const { nextAge, keptIds, removedTechs } = sanitizeTechSelectionWithPrereqs(
    simCtx,
    unit,
    owner,
    effectiveCiv,
    rt.age ?? natAge,
    rt.ids,
    techById,
  );
  const fullTechIds = resolveUnitCoreFullTechIds(simCtx, unit, owner, effectiveCiv);
  const isZeroTechFull = keptIds.length === 0 && nextAge === 4 && fullTechIds.length === 0 && params.get('preset') === 'full';
  const mode: UnitCoreMode = isZeroTechFull
    ? 'full-tech'
    : keptIds.length === 0
      ? 'civ-bonus'
      : nextAge === 4 && fullTechIds.length > 0 && sameSortedIds(keptIds, fullTechIds)
        ? 'full-tech'
        : 'custom';

  const cleanParams = toParams(search);
  cleanParams.delete('civ');
  if (isZeroTechFull) cleanParams.set('preset', 'full');
  else cleanParams.delete('preset');

  const canonicalPathname = unitPath(unit.id, effectiveCiv, nextAge, keptIds);
  const canonicalSearch = formatSearch(cleanParams);
  const samePathIgnoringTrailingSlash = canonicalPathname.replace(/\/$/, '') === pathname.replace(/\/$/, '');
  const needsCanonicalReplace = !samePathIgnoringTrailingSlash || canonicalSearch !== search;

  return {
    effectiveCiv,
    cannotTrain: false,
    invalidCivEn: null,
    hasUnknownCivInput,
    mode,
    activeAge: nextAge,
    activeSelIds: keptIds,
    hasEncodedRoute: true,
    needsCanonicalReplace,
    canonicalTarget: needsCanonicalReplace ? { pathname: canonicalPathname, search: canonicalSearch } : null,
    removedTechNames: removedTechs.map((t) => t.zh),
    waitingTrees: false,
  };
}

/** 武器形态切换、普通/精锐切档与升级路线跳转的统一迁移计算（继承合法文明与配置意图）。 */
export function buildUnitTargetTransition(input: {
  loc: { readonly pathname: string; readonly search: string };
  simCtx: SimContext | null;
  currentMode: UnitCoreMode;
  currentCiv: string | null;
  currentAge: number;
  currentSelIds: readonly number[];
  targetUnit: Unit;
  targetOwner: Unit;
  techById: Readonly<Record<number, Tech>>;
}): { pathname: string; search: string; notice: string | null } {
  const { loc, simCtx, currentMode, currentCiv, currentAge, currentSelIds, targetUnit, targetOwner, techById } = input;
  const params = toParams(loc.search);
  params.delete('civ');
  params.delete('preset');
  params.delete('relics');
  const inSim = params.get('tab') === 'sim';
  const targetIsSingleCiv = Boolean(targetUnit.formOrigin) || targetOwner.civs.length === 1;

  if (currentCiv && !targetOwner.civs.includes(currentCiv)) {
    const civZh = civByEn(currentCiv)?.zh ?? currentCiv;
    return {
      pathname: `/unit/${targetUnit.id}`,
      search: formatSearch(params),
      notice: `${civZh}无法训练${targetUnit.zh}，已切至基础属性。`,
    };
  }

  const nextCiv = currentCiv ?? (targetIsSingleCiv ? (targetOwner.civs[0] ?? null) : null);
  if (currentMode === 'base' || !nextCiv) {
    if (nextCiv && !targetIsSingleCiv) params.set('civ', nextCiv);
    return {
      pathname: `/unit/${targetUnit.id}`,
      search: formatSearch(params),
      notice: null,
    };
  }

  if (currentMode === 'full-tech') {
    if (simCtx) {
      const nextFullIds = resolveUnitCoreFullTechIds(simCtx, targetUnit, targetOwner, nextCiv);
      if (nextFullIds.length === 0 && !inSim) params.set('preset', 'full');
      return {
        pathname: unitPath(targetUnit.id, nextCiv, 4, nextFullIds),
        search: formatSearch(params),
        notice: null,
      };
    }
    return {
      pathname: unitPath(targetUnit.id, nextCiv, 4, []),
      search: formatSearch(params),
      notice: null,
    };
  }

  const targetNatAge = unitCoreNaturalAge(nextCiv, targetOwner);
  if (currentMode === 'civ-bonus') {
    const nextAge = Math.max(targetNatAge, Math.min(4, Math.floor(currentAge)));
    return {
      pathname: unitPath(targetUnit.id, nextCiv, nextAge, []),
      search: formatSearch(params),
      notice: null,
    };
  }

  if (simCtx) {
    const { nextAge, keptIds, removedTechs } = sanitizeTechSelectionWithPrereqs(
      simCtx,
      targetUnit,
      targetOwner,
      nextCiv,
      currentAge,
      currentSelIds,
      techById,
    );
    const notice = removedTechs.length ? `已移除不适用的科技：${removedTechs.map((t) => t.zh).join('、')}。` : null;
    return {
      pathname: unitPath(targetUnit.id, nextCiv, nextAge, keptIds),
      search: formatSearch(params),
      notice,
    };
  }

  const nextAge = Math.max(targetNatAge, Math.min(4, Math.floor(currentAge)));
  return {
    pathname: unitPath(targetUnit.id, nextCiv, nextAge, [...new Set(currentSelIds)].sort((a, b) => a - b)),
    search: formatSearch(params),
    notice: null,
  };
}
