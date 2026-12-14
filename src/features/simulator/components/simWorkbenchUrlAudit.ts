import { civByEn, civs } from '../../../data';
import { militaryTechAge } from '../../../domain/availabilityAge';
import { catalogCivByRouteEn } from '../../../domain/civRoute';
import { isDuelExcludedUnit } from '../../../domain/duelBudget';
import { fmtSide } from '../../../domain/duelState';
import { applicableTrainingTechs, selectTrainingIds } from '../../../domain/duelTrainingCost';
import { AGE_ZH } from '../../../domain/ratings';
import { simTechs, type SimContext } from '../../../domain/simulator';
import {
  parseSimWorkbenchQuery,
  type SimCatalogInput,
  type SimReadyState,
  type SimTransitionResult,
  type SimWorkbenchState,
} from '../../../domain/simWorkbench';
import type { Tech } from '../../../domain/types';

export type SimDuelExport = { supported: true; href: string } | { supported: false };

/** Explain one-time URL normalizations/adjustments before canonical replace runs. */
export function explainUrlAdjustments(rawSearch: string, state: SimReadyState, catalog: SimCatalogInput): string | null {
  if (!state.explicitUrl || !rawSearch) return null;
  const parsed = parseSimWorkbenchQuery(rawSearch);
  if (!parsed.hasExplicitParams) return null;

  const params = new URLSearchParams(rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch);
  const parts: string[] = [];
  const civZh = civByEn(state.civ)?.zh ?? state.civ;

  if (parsed.hasCivParam && parsed.rawCiv && !catalogCivByRouteEn(civs, parsed.rawCiv)) {
    parts.push(`无法识别文明，已使用${civZh}`);
  }

  if (params.has('age')) {
    if (parsed.age === null) {
      parts.push(`时代无效，已使用${AGE_ZH[state.age] ?? String(state.age)}`);
    } else if (parsed.age < state.minAge) {
      parts.push(`单位最低为${AGE_ZH[state.minAge] ?? String(state.minAge)}，已调整时代`);
    }
  }

  let hasUnknownTech = false;
  const rawTechParam = params.get('techs') ?? '';
  if (rawTechParam.length > 0) {
    for (const token of rawTechParam.split(',')) {
      if (!/^[1-9]\d*$/.test(token.trim())) {
        hasUnknownTech = true;
      }
    }
  }

  for (const id of parsed.techIds) {
    if (state.sel.has(id)) continue;
    const tech = catalog.techById[id];
    if (!tech) {
      hasUnknownTech = true;
      continue;
    }
    if (!state.selectableAll.has(id)) {
      parts.push(`${tech.zh}不适用于当前方案，未计入`);
    } else if (militaryTechAge(state.civ, id, tech.age) > state.age) {
      parts.push(`${tech.zh}未到可研究时代，已移除`);
    } else {
      parts.push(`${tech.zh}缺少前置，已移除`);
    }
  }
  if (hasUnknownTech) {
    parts.push('已忽略未知科技');
  }

  if (parsed.cmp !== null && parsed.cmp !== '' && !state.cmp) {
    const matchedCmp = catalogCivByRouteEn(civs, parsed.cmp);
    if (!matchedCmp) {
      parts.push('找不到该文明，已清除对照，可重新选择');
    } else if (matchedCmp.en === state.civ) {
      parts.push('与主文明相同，已清除对照，可重新选择');
    } else {
      parts.push(`${matchedCmp.zh}无法训练${state.resolved.owner.zh}，已清除对照，可重新选择`);
    }
  }

  if (parsed.relicsRaw !== null && parsed.relicsRaw !== '') {
    if (!state.relicBonus) {
      parts.push('圣物不适用，已清零');
    } else if (String(state.relics) !== parsed.relicsRaw.trim()) {
      parts.push(`圣物已调整为 ${state.relics} 件`);
    }
  }

  return parts.length > 0 ? `${parts.join('。')}。` : null;
}

/** Enrich active transition notice with specific cleared-compare cause and kept tech list while preserving core copy. */
export function formatActiveTransitionNotice(prev: SimWorkbenchState, res: SimTransitionResult, techById: Record<number, Tech>): string | null {
  if (!res.notice || res.next.mode !== 'ready') return res.notice;
  const { adjustments, next } = res;
  const parts: string[] = [];

  if (adjustments.switchedCiv) {
    const fromZh = civByEn(adjustments.switchedCiv.fromEn)?.zh ?? adjustments.switchedCiv.fromEn;
    const toZh = civByEn(adjustments.switchedCiv.toEn)?.zh ?? adjustments.switchedCiv.toEn;
    parts.push(`${fromZh}无法训练${adjustments.switchedCiv.unitZh}，已自动切换为${toZh}`);
  }
  if (adjustments.switchedUnit) {
    const civZh = civByEn(adjustments.switchedUnit.civEn)?.zh ?? adjustments.switchedUnit.civEn;
    const action = adjustments.switchedUnit.exitedSubform ? '已退出子形态并自动切换为' : '已自动切换为';
    parts.push(`${civZh}无法训练${adjustments.switchedUnit.fromUnitZh}，${action}${adjustments.switchedUnit.toUnitZh}（可在单位选择器改选其他兵种）`);
  }
  if (adjustments.removedTechIds.length > 0) {
    const names = adjustments.removedTechIds.map((id) => techById[id]?.zh ?? String(id));
    const listText = names.length > 3 ? `${names.slice(0, 3).join('、')} 等` : names.join('、');
    parts.push(`已取消 ${names.length} 项不适用的科技：${listText}`);
  }
  if (adjustments.adjustedAge !== undefined) {
    parts.push(`时代已调整为${AGE_ZH[adjustments.adjustedAge] ?? String(adjustments.adjustedAge)}`);
  }
  if (adjustments.clearedCmp) {
    const prevCmp = prev.mode === 'ready' ? prev.cmp : '';
    const prevCmpZh = prevCmp ? (civByEn(prevCmp)?.zh ?? prevCmp) : '';
    if (prevCmp && prevCmp === next.civ) {
      parts.push('与主文明相同，对照文明已恢复为“不对比”');
    } else if (prevCmp && !next.resolved.owner.civs.includes(prevCmp)) {
      parts.push(`${prevCmpZh}无法训练${next.resolved.owner.zh}，对照文明已恢复为“不对比”`);
    } else {
      parts.push('对照文明已恢复为“不对比”');
    }
  }
  if (adjustments.clearedRelics) {
    parts.push('圣物数已清零');
  }

  let base = parts.length ? `${parts.join('；')}。` : res.notice;
  if (adjustments.removedTechIds.length > 0 && next.sel.size > 0) {
    const keptNames = [...next.sel].sort((a, b) => a - b).map((id) => techById[id]?.zh ?? String(id));
    base += ` 保留${keptNames.join('、')}。`;
  }
  return base;
}

/** Verify Duel can receive the exact unit form, civ, age, techs, and relics losslessly before emitting a link. */
export function buildSimulatorDuelHref(state: SimReadyState, ctx: SimContext): SimDuelExport {
  const unit = state.resolved.unit;
  const owner = state.resolved.owner;
  if (isDuelExcludedUnit(unit.id) || isDuelExcludedUnit(owner.id)) return { supported: false };
  if (!owner.civs.includes(state.civ)) return { supported: false };

  const sortedTechs = [...state.sel].sort((a, b) => a - b);
  const duelAvail = simTechs(ctx, unit, state.civ);
  const duelCosts = unit.formOrigin ? [] : applicableTrainingTechs(ctx, unit, state.civ, state.age);
  const resolvedIds = selectTrainingIds(
    sortedTechs,
    duelAvail,
    state.age,
    duelCosts,
    state.civ,
    unit.id,
    unit.chargeType ?? 0,
    unit.combatAbility ?? 0,
    unit.cls,
  );
  for (const id of sortedTechs) {
    if (!resolvedIds.has(id)) return { supported: false };
  }

  const side = fmtSide({
    uid: unit.id,
    civ: state.civ,
    age: state.age,
    ageSet: true,
    techs: sortedTechs,
  });
  const params = new URLSearchParams();
  params.set('a', side);
  params.set('m', '1');
  if (state.relicBonus && state.relics > 0) {
    params.set('ra', String(state.relics));
  }
  return { supported: true, href: `/duel?${params.toString()}` };
}
