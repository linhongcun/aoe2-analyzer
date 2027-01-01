/**
 * 沙盘可战性预检与首/末战斗单位时刻（纯领域叶模块）。
 * 仅依赖基础目录、游戏 ID、时代文案、快照与 unitAvailability，不引入单位 PK 或科技模拟器。
 */
import { civByEn, type Core } from '../data';
import type { BuildTimeline } from './buildSim';
import { isDuelExcludedUnit } from './gameIds';
import { AGE_SHORT_ZH } from './ratings';
import type { SandboxDuelAge, UnitCombatEligibility } from './sandboxDuelTypes';
import {
  effectiveTimelineEndSec,
  extractSandboxSnapshotAt,
  NON_COMBAT_ECO_UNIT_IDS,
  VILLAGER_FORM_UNIT_IDS,
  type SandboxSnapshotLookup,
} from './sandboxSnapshot';
import type { Trees, Unit } from './types';
import { unitAvailable } from './unitAvailability';

const EPS = 1e-6;
const FIGHTER_EPS = 1e-9;
const r1 = (sec: number): number => Math.round(sec * 10) / 10;

const hasNormalAttack = (u: Pick<Unit, 'atks'>): boolean => u.atks.some(([, n]) => n > 0);
const isNonAttackingCaster = (u: Pick<Unit, 'atks' | 'armc'>): boolean => !hasNormalAttack(u) && u.armc.some(([n]) => n === '僧侣');

function mainAttackType(u: Pick<Unit, 'atks' | 'rng'>): '近战' | '穿刺' {
  const hasNonZero = (name: '近战' | '穿刺') => u.atks.some(([n, v]) => n === name && v !== 0);
  if (hasNonZero('近战')) return '近战';
  if (hasNonZero('穿刺')) return '穿刺';
  const hasAny = (name: '近战' | '穿刺') => u.atks.some(([n]) => n === name);
  if (hasAny('近战')) return '近战';
  if (hasAny('穿刺')) return '穿刺';
  return u.rng > 1 ? '穿刺' : '近战';
}

function hasValidBaseContactFighter(u: Unit): boolean {
  const canAttack = hasNormalAttack(u);
  if (!canAttack || u.rof <= 0) return false;
  const attack: Record<string, number> = {};
  const main = mainAttackType(u);
  attack[main] = u.atk;
  const secondaryName = main === '近战' ? '穿刺' : '近战';
  const secondary = u.atks.find(([n]) => n === secondaryName);
  if (secondary) attack[secondaryName] = secondary[1];
  for (const [name, value] of u.atks) {
    if (name !== '近战' && name !== '穿刺') attack[name] = value;
  }
  if (!Object.values(attack).some((n) => n > 0)) return false;

  const armor: Record<string, number> = { 近战: u.ma, 穿刺: u.pa };
  for (const [name, value] of u.armc) armor[name] = value;

  const radiusX = u.collisionRadiusX;
  const radiusY = u.collisionRadiusY;
  if (radiusX === undefined || radiusY === undefined || !(radiusX > 0 && radiusY > 0) || !Number.isFinite(8 * radiusX) || !Number.isFinite(30 * radiusY)) {
    return false;
  }

  const acc = Math.min(100, Math.max(0, u.acc)) / 100;
  const firstHitDelay = u.rng > 1 ? (u.attackDelaySeconds ?? 0) : 0;
  const values = [u.hp, u.rof, acc, u.rng, u.spd, u.minr, firstHitDelay, ...Object.values(attack), ...Object.values(armor)];
  if (!values.every(Number.isFinite)) return false;
  if (u.hp <= FIGHTER_EPS || acc < 0 || acc > 1 || u.rng < 0 || u.minr < 0 || u.minr > u.rng || firstHitDelay < 0) {
    return false;
  }
  return true;
}

/** 与单位 PK 同源的单兵种可战性预检（零硬编码排除名单）。 */
export function evaluateUnitCombatEligibility(
  unit: Unit | undefined,
  ctx?: { readonly core: Pick<Core, 'unitById'>; readonly trees: Trees; readonly civ?: string; readonly reachedAge?: SandboxDuelAge },
): UnitCombatEligibility {
  if (!unit) {
    return { eligible: false, code: 'unknown_unit', reasonZh: '未在单位目录中找到该兵种' };
  }
  if (VILLAGER_FORM_UNIT_IDS.has(unit.id) || NON_COMBAT_ECO_UNIT_IDS.has(unit.id)) {
    return { eligible: false, code: 'eco_or_villager', reasonZh: '经济或运输单位，不参与单位 PK 战斗验算' };
  }
  if (isDuelExcludedUnit(unit.id)) {
    return { eligible: false, code: 'excluded_unit', reasonZh: '免费召唤单位（无训练造价），单位 PK 已排除' };
  }
  if (!hasValidBaseContactFighter(unit)) {
    if (isNonAttackingCaster(unit)) {
      return { eligible: false, code: 'non_attacking_caster', reasonZh: '无常规普通攻击，治疗与招降不在单位 PK 模型内' };
    }
    if (unit.rof <= 0 && hasNormalAttack(unit)) {
      return { eligible: false, code: 'self_destruct', reasonZh: '单次爆炸单位，无常规可重复普通攻击' };
    }
    return { eligible: false, code: 'no_repeatable_attack', reasonZh: '无常规可重复普通攻击，无法参与单位 PK 验算' };
  }
  if (ctx?.civ && ctx.civ !== 'Generic' && civByEn(ctx.civ) && ctx.trees.t[ctx.civ]) {
    if (!unit.civs.includes(ctx.civ)) {
      const civZh = civByEn(ctx.civ)?.zh ?? ctx.civ;
      return { eligible: false, code: 'civ_unavailable', reasonZh: `${civZh}无法训练该兵种` };
    }
    if (ctx.reachedAge && !unitAvailable({ core: ctx.core, trees: ctx.trees }, ctx.civ, unit.id, ctx.reachedAge)) {
      return { eligible: false, code: 'age_unavailable', reasonZh: `在${AGE_SHORT_ZH[ctx.reachedAge]}时代尚未解锁，无法送入单位 PK` };
    }
  }
  return { eligible: true };
}

function reachedAgeAt(timeline: BuildTimeline, atSec: number): SandboxDuelAge {
  let age: SandboxDuelAge = 1;
  for (const a of timeline.ageUps) {
    if (a.reachAt > 0 && a.reachAt <= atSec + EPS) {
      const n: SandboxDuelAge = a.age === 'imperial' ? 4 : a.age === 'castle' ? 3 : 2;
      if (n > age) age = n;
    }
  }
  return age;
}

const concreteCivOf = (rawCiv: string, trees: Trees): string | undefined =>
  rawCiv !== 'Generic' && civByEn(rawCiv) && trees.t[rawCiv] ? rawCiv : undefined;

function resolveBatchUnitIdAt(
  baseUnitId: number,
  atSec: number,
  timeline: BuildTimeline,
  concreteCiv: string | undefined,
  lookup: SandboxSnapshotLookup | undefined,
): number {
  const fromMap = lookup?.unitFromMap;
  if (!fromMap) return baseUnitId;
  const completedUpgrades = new Set<number>();
  for (const up of timeline.combatTrace?.unitUpgrades ?? []) {
    if (Number.isFinite(up.doneAt) && up.doneAt <= atSec + EPS) completedUpgrades.add(up.toUnitId);
  }
  if (concreteCiv && lookup.freeCivUnitUpgradesAtAge) {
    for (const uid of lookup.freeCivUnitUpgradesAtAge(concreteCiv, reachedAgeAt(timeline, atSec))) completedUpgrades.add(uid);
  }
  let cur = baseUnitId;
  for (let hop = 0; hop < 8; hop++) {
    let next: number | undefined;
    for (const toId of completedUpgrades) {
      if (fromMap[toId] === cur) {
        next = toId;
        break;
      }
    }
    if (next === undefined) break;
    cur = next;
  }
  return cur;
}

export function lastCombatBatchDoneAt(
  timeline: BuildTimeline,
  ctx: { readonly core: Pick<Core, 'unitById'>; readonly trees: Trees; readonly civ?: string; readonly lookup?: SandboxSnapshotLookup; readonly maxSec?: number },
): number | null {
  const baseEnd = effectiveTimelineEndSec(timeline);
  const limit = ctx.maxSec !== undefined && Number.isFinite(ctx.maxSec) ? r1(Math.min(baseEnd, Math.max(0, ctx.maxSec))) : baseEnd;
  const concreteCiv = concreteCivOf(ctx.civ?.trim() || timeline.civ, ctx.trees);
  if (!timeline.combatTrace) return null;
  let lastDoneAt: number | null = null;
  for (const batch of timeline.combatTrace.armyBatches) {
    if (batch.doneAt === null || !Number.isFinite(batch.doneAt) || batch.doneAt > limit + EPS) continue;
    if (VILLAGER_FORM_UNIT_IDS.has(batch.unitId) || NON_COMBAT_ECO_UNIT_IDS.has(batch.unitId)) continue;
    const effectiveUid = resolveBatchUnitIdAt(batch.unitId, batch.doneAt, timeline, concreteCiv, ctx.lookup);
    if (evaluateUnitCombatEligibility(ctx.core.unitById[effectiveUid], { core: ctx.core, trees: ctx.trees, civ: concreteCiv, reachedAge: reachedAgeAt(timeline, batch.doneAt) }).eligible) {
      lastDoneAt = lastDoneAt === null ? batch.doneAt : Math.max(lastDoneAt, batch.doneAt);
    }
  }
  return lastDoneAt !== null ? r1(lastDoneAt) : null;
}

export function findFirstCombatUnitTime(
  timeline: BuildTimeline,
  ctx: { readonly core: Pick<Core, 'unitById'>; readonly trees: Trees; readonly civ?: string; readonly lookup?: SandboxSnapshotLookup; readonly maxSec?: number },
): number | null {
  const baseEnd = effectiveTimelineEndSec(timeline);
  const limit = ctx.maxSec !== undefined && Number.isFinite(ctx.maxSec) ? r1(Math.min(baseEnd, Math.max(0, ctx.maxSec))) : baseEnd;
  const rawCiv = ctx.civ?.trim() || timeline.civ;
  const concreteCiv = concreteCivOf(rawCiv, ctx.trees);
  const uniqueTimes = [
    ...new Set(
      (timeline.combatTrace?.armyBatches ?? [])
        .filter((b) => b.doneAt !== null && Number.isFinite(b.doneAt) && b.doneAt <= limit + EPS && !VILLAGER_FORM_UNIT_IDS.has(b.unitId) && !NON_COMBAT_ECO_UNIT_IDS.has(b.unitId))
        .map((b) => r1(b.doneAt!)),
    ),
  ].sort((a, b) => a - b);
  for (const atSec of uniqueTimes) {
    const snap = extractSandboxSnapshotAt(timeline, atSec, { lookup: ctx.lookup, civ: rawCiv, maxSec: limit });
    if (snap.army.some((row) => evaluateUnitCombatEligibility(ctx.core.unitById[row.unitId], { core: ctx.core, trees: ctx.trees, civ: concreteCiv, reachedAge: snap.reachedAge }).eligible)) {
      return atSec;
    }
  }
  return null;
}
