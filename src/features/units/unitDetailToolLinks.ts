/**
 * 单位详情页右栏工具区与画像尾共用的「科技模拟器」「单位 PK」链接构造器（issue 2619）。
 * 纯函数，零 React 依赖；严格承接 P1-2 显式自选空集来源标记，不偷补 .f/.c。
 */
import { civByEn } from '../../data';
import { trainingUnitAge } from '../../domain/availabilityAge';
import { unitHasNormalAttack } from '../../domain/duelFighter';
import { fmtSide } from '../../domain/duelState';
import { isDuelExcludedUnit } from '../../domain/gameIds';
import { AGE_SHORT_ZH } from '../../domain/ratings';
import { fallbackCivForUnit } from '../../domain/simWorkbench';
import { encodeSimWorkbenchQuery } from '../../domain/simWorkbenchCodec';
import type { Civ, Unit } from '../../domain/types';
import type { UnitCoreMode } from '../../domain/unitCorePreview';

export interface UnitDetailToolLinksInput {
  readonly u: Unit;
  readonly owner: Unit;
  readonly effectiveCiv: string | null;
  readonly cannotTrain: boolean;
  readonly invalidCombatProjection: boolean;
  readonly effectiveMode: UnitCoreMode;
  readonly activeAge: number;
  readonly natAge: number;
  readonly activeSelIds: readonly number[];
  readonly isExplicitEmptyCustom: boolean;
}

export interface UnitDetailToolLinksResult {
  readonly simHref: string;
  readonly duelHref: string | null;
  readonly duelDisabledReason: string | null;
  readonly duelNote: string | null;
  readonly defaultCiv: Civ | null;
}

const ageShort = (age: number): string => (AGE_SHORT_ZH as Record<number, string>)[age] ?? `${age}时代`;

export function buildUnitDetailToolLinks(input: UnitDetailToolLinksInput): UnitDetailToolLinksResult {
  const {
    u, owner, effectiveCiv, cannotTrain, invalidCombatProjection,
    effectiveMode, activeAge, natAge, activeSelIds, isExplicitEmptyCustom,
  } = input;

  const isExcluded = isDuelExcludedUnit(u.id) || isDuelExcludedUnit(owner.id);
  const canAttack = !invalidCombatProjection && unitHasNormalAttack(u);
  const duelDisabledReason = isExcluded
    ? '免费召唤单位不支持单位 PK'
    : cannotTrain
      ? '当前文明无法训练，无法进入单位 PK'
      : invalidCombatProjection
        ? '战斗数据异常，无法进入单位 PK'
        : !canAttack
          ? '无普通攻击，无法进入单位 PK'
          : null;

  // 1) 当前文明不可训练（仍可去独立模拟器切换可用文明，PK 禁用）
  if (cannotTrain) {
    return {
      simHref: `/simulator?u=${u.id}`,
      duelHref: null,
      duelDisabledReason,
      duelNote: duelDisabledReason,
      defaultCiv: null,
    };
  }

  // 2) 已锁定可训练文明（URL 指定 / 用户选文明 / 独特单位 / 子形态）
  if (effectiveCiv) {
    const civZh = civByEn(effectiveCiv)?.zh ?? effectiveCiv;
    const isExplicitConfig = effectiveMode === 'full-tech' || effectiveMode === 'custom' || isExplicitEmptyCustom;
    if (isExplicitConfig) {
      const simHref = `/simulator${encodeSimWorkbenchQuery({
        unitId: u.id,
        civ: effectiveCiv,
        age: activeAge,
        techIds: activeSelIds,
      })}`;
      const duelHref = duelDisabledReason
        ? null
        : `/duel?a=${fmtSide({
            uid: u.id,
            civ: effectiveCiv,
            age: activeAge,
            ageSet: true,
            techs: [...activeSelIds],
          })}&m=1`;
      return {
        simHref,
        duelHref,
        duelDisabledReason,
        duelNote: duelDisabledReason ?? `${civZh}${ageShort(activeAge)} · ${activeSelIds.length} 项科技。PK 只填 A 方。`,
        defaultCiv: null,
      };
    }
    const simAge = effectiveMode === 'base' ? natAge : activeAge;
    const simHref = `/simulator${encodeSimWorkbenchQuery({
      unitId: u.id,
      civ: effectiveCiv,
      age: simAge,
      techIds: [],
    })}`;
    const pkAge = effectiveMode === 'base' ? natAge : activeAge;
    const duelHref = duelDisabledReason
      ? null
      : `/duel?a=${fmtSide({
          uid: u.id,
          civ: effectiveCiv,
          age: pkAge,
          ageSet: true,
          techs: pkAge === 4 ? 'f' : 'c',
        })}&m=1`;
    return {
      simHref,
      duelHref,
      duelDisabledReason,
      duelNote: duelDisabledReason ?? `${civZh} · 模拟器未选科技。PK 按${ageShort(pkAge)}满科技预填 A 方。`,
      defaultCiv: null,
    };
  }

  // 3) 未锁定文明的多文明单位：与持续生产/模拟器同源 fallbackCivForUnit
  const fallbackCivEn = owner.civs.length > 0 ? fallbackCivForUnit(owner) : null;
  const fallbackCivObj = fallbackCivEn ? (civByEn(fallbackCivEn) ?? null) : null;
  if (!fallbackCivEn) {
    return {
      simHref: `/simulator?u=${u.id}`,
      duelHref: null,
      duelDisabledReason: duelDisabledReason ?? '暂无可训练文明',
      duelNote: duelDisabledReason ?? '暂无可训练文明',
      defaultCiv: null,
    };
  }
  const pkAge = Math.max(owner.age, trainingUnitAge(fallbackCivEn, owner.id, owner.age));
  const duelHref = duelDisabledReason
    ? null
    : `/duel?a=${fmtSide({
        uid: u.id,
        civ: fallbackCivEn,
        age: pkAge,
        ageSet: true,
        techs: pkAge === 4 ? 'f' : 'c',
      })}&m=1`;
  return {
    simHref: `/simulator?u=${u.id}`,
    duelHref,
    duelDisabledReason,
    duelNote: duelDisabledReason ?? `PK 按${fallbackCivObj?.zh ?? fallbackCivEn}${ageShort(pkAge)}满科技预填 A 方。`,
    defaultCiv: fallbackCivObj,
  };
}
