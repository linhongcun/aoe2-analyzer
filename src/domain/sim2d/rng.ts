/**
 * issue 2015：确定性 Mulberry32 PRNG、32 位混合哈希与严格 A/B 镜像对称单兵种子派生。
 * 绝不调用 Math.random()，全平台 Math.imul 比特级一致。
 */
import type { Fighter } from '../duelFighter';
import { SIM2D_DEFAULT_SEED } from './types';

/** 32 位 MurmurHash3 终结混淆 */
export function mix32(a: number, b = 0, c = 0): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = (h ^ (b + 0x9e3779b9 + (h << 6) + (h >>> 2))) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (c + 0x9e3779b9 + (h << 6) + (h >>> 2))) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Mulberry32 单步推进：返回 [nextState, uniform01] */
export function nextRand(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [next, ((t ^ (t >>> 14)) >>> 0) / 4294967296];
}

/** 从 Fighter 战斗数值稳定派生 32 位指纹（仅依赖战斗数值，绝不依赖 side / 全局 ID / 本地化名称顺序） */
export function fighterFingerprint(f: Fighter): number {
  let h = 2166136261 >>> 0;
  const pushNum = (n: number) => {
    const q = Math.round((Number.isFinite(n) ? n : 0) * 1000) | 0;
    h = Math.imul(h ^ (q >>> 0), 16777619) >>> 0;
  };
  pushNum(f.hp);
  pushNum(f.rof);
  pushNum(f.acc);
  pushNum(f.rng);
  pushNum(f.ranged ? 1 : 0);
  pushNum(f.projectiles ?? 1);
  pushNum(f.combatAbility ?? 0);
  pushNum(f.bonusDamageResistance ?? 0);
  pushNum(f.contact?.speed ?? 0);
  pushNum(f.contact?.minRange ?? 0);
  pushNum(f.contact?.attackDelaySeconds ?? f.contact?.firstHitDelay ?? 0);
  pushNum(f.contact?.projectileSpeed ?? 0);
  pushNum(f.contact?.accuracyDispersion ?? 0);
  pushNum(f.contact?.radiusX ?? 0);
  pushNum(f.contact?.radiusY ?? 0);
  pushNum(f.contact?.outlineRadiusX ?? 0);
  pushNum(f.contact?.outlineRadiusY ?? 0);
  const atkKeys = Object.keys(f.attack).sort();
  for (const k of atkKeys) pushNum(f.attack[k] ?? 0);
  const armKeys = Object.keys(f.armor).sort();
  for (const k of armKeys) pushNum(f.armor[k] ?? 0);
  return h >>> 0;
}

/** 规范化外部种子（缺省 SIM2D_DEFAULT_SEED） */
export function normalizeSeed(seed?: number): number {
  if (typeof seed !== 'number' || !Number.isFinite(seed)) return SIM2D_DEFAULT_SEED;
  return Math.trunc(seed) >>> 0;
}

/** 镜像对称单兵初始种子：不依赖 side 或全局 ID，确保同种镜像对称、异种去相关 */
export function unitInitialSeed(battleSeed: number, formationRowIndex: number, slotInRow: number, fighter: Fighter): number {
  return mix32(battleSeed, ((formationRowIndex & 0x3f) << 10) | (slotInRow & 0x3ff), fighterFingerprint(fighter));
}

/** 多局批跑第 k 局种子 */
export function batchRunSeed(baseSeed: number, runIndex: number): number {
  return mix32(baseSeed, Math.imul(runIndex + 1, 0x9e3779b9) >>> 0, runIndex);
}
