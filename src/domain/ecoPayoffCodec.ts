/** issue 2614：经济科技收益配置默认值与 11 键 URL 编解码（无循环依赖）。 */
import { civByEn } from '../data';
import { RES_ZH } from './ratings';
import type { GatherRes } from './realCost';

export const DEFAULT_FARM_TILES = 1;
export const PAYOFF_RESOURCES: GatherRes[] = ['Food', 'Wood', 'Gold', 'Stone'];

export interface EcoPayoffConfig {
  civ: string;
  age: number;
  target: number;
  known: number[];
  workers: Record<GatherRes, string>;
  distance: string;
  minutes: string;
  /** 农田单程距离（格），领域真源默认 1；须为 0–10 有限实数。 */
  farmTiles: number;
}

export const DEFAULT_PAYOFF: EcoPayoffConfig = {
  civ: 'Franks',
  age: 2,
  target: 202,
  known: [],
  workers: { Food: '0', Wood: '10', Gold: '0', Stone: '0' },
  distance: '3',
  minutes: '10',
  farmTiles: DEFAULT_FARM_TILES,
};

const URL_KEYS = ['civ', 'age', 'target', 'known', 'distance', 'farm', 'minutes', 'food', 'wood', 'gold', 'stone'] as const;

export function encodeEcoPayoff(c: EcoPayoffConfig): string {
  return new URLSearchParams({
    civ: c.civ,
    age: String(c.age),
    target: String(c.target),
    known: [...new Set(c.known)].sort((a, b) => a - b).join(','),
    distance: c.distance,
    farm: String(c.farmTiles),
    minutes: c.minutes,
    food: c.workers.Food,
    wood: c.workers.Wood,
    gold: c.workers.Gold,
    stone: c.workers.Stone,
  }).toString();
}

export function decodeEcoPayoff(search: string): { config: EcoPayoffConfig; errors: string[] } {
  const p = new URLSearchParams(search);
  const errors: string[] = [];
  const config: EcoPayoffConfig = { ...DEFAULT_PAYOFF, known: [], workers: { ...DEFAULT_PAYOFF.workers } };
  for (const key of URL_KEYS) {
    if (p.getAll(key).length > 1) errors.push(`链接参数 ${key} 重复，请重置后重新配置。`);
  }
  if (p.has('civ')) {
    const raw = p.get('civ')!;
    config.civ = raw;
    if (!raw || civByEn(raw) === undefined) errors.push('链接中的文明无效。');
  }
  if (p.has('age')) {
    const raw = p.get('age')!;
    if (/^\d+$/.test(raw) && Number.isSafeInteger(+raw)) {
      config.age = +raw;
      if (![1, 2, 3, 4].includes(+raw)) errors.push('链接中的时代无效。');
    } else errors.push('链接参数 age 不是有效整数。');
  }
  if (p.has('target')) {
    const raw = p.get('target')!;
    if (/^\d+$/.test(raw) && Number.isSafeInteger(+raw)) config.target = +raw;
    else errors.push('链接参数 target 不是有效整数。');
  }
  if (p.has('known')) {
    const raw = p.get('known')!;
    if (!raw) {
      config.known = [];
    } else if (!/^\d+(,\d+)*$/.test(raw)) {
      errors.push('已有科技链接格式无效。');
    } else {
      const nums = raw.split(',').map(Number);
      if (nums.some((n) => !Number.isSafeInteger(n))) errors.push('已有科技链接格式无效。');
      else config.known = [...new Set(nums)];
    }
  }
  if (p.has('distance')) {
    const raw = p.get('distance')!;
    config.distance = raw;
    const n = Number(raw);
    if (!raw.trim() || !Number.isFinite(n) || n < 0 || n > 10) errors.push('链接中的木金石单程距离须为 0–10 格。');
  }
  if (p.has('farm')) {
    const raw = p.get('farm')!;
    const n = Number(raw);
    if (!raw.trim() || !Number.isFinite(n) || n < 0 || n > 10) errors.push('链接中的农田单程距离须为 0–10 格。');
    else config.farmTiles = n;
  }
  if (p.has('minutes')) {
    const raw = p.get('minutes')!;
    config.minutes = raw;
    const n = Number(raw);
    if (!raw.trim() || !Number.isFinite(n) || n <= 0 || n > 120) errors.push('链接中的观察时长须大于 0 且不超过 120 分钟。');
  }
  for (const key of PAYOFF_RESOURCES) {
    const param = key.toLowerCase();
    if (!p.has(param)) continue;
    const raw = p.get(param)!;
    config.workers[key] = raw;
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(+raw) || +raw > 200) {
      errors.push(`链接中的${RES_ZH[key]}村民数须为 0–200 的整数。`);
    }
  }
  return { config, errors };
}
