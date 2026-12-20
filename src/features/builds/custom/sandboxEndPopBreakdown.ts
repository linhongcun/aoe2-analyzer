/**
 * 方案末村民互斥分解与核对纯函数：
 * 严格校验 steadyObserverVils 是否对应同一末采样，防止观察者与闲置重复累加或伪造归因。
 */
import type { BuildTimeline, TimelineSeriesSample } from '../../../domain/buildSim';

export interface EndPopBreakdown {
  readonly total: number;
  readonly gathering: number;
  readonly food: number;
  readonly wood: number;
  readonly gold: number;
  readonly stone: number;
  readonly build: number;
  readonly harassed: number;
  /** 当且仅当观察者口径可严格对应时为非 null；否则回退使用 rawIdle。 */
  readonly observerVils: number | null;
  readonly otherIdleVils: number | null;
  readonly rawIdle: number;
  readonly splitVerified: boolean;
}

export function resolveEndPopBreakdown(input: {
  readonly endSample: TimelineSeriesSample | null;
  readonly timeline: BuildTimeline | null;
  readonly effectiveEndSec: number;
  readonly isTimeout?: boolean;
}): EndPopBreakdown | null {
  const { endSample, timeline, effectiveEndSec, isTimeout = false } = input;
  if (!endSample) return null;

  const v = endSample.villagers;
  const food = v.food;
  const wood = v.wood;
  const gold = v.gold;
  const stone = v.stone;
  const gathering = food + wood + gold + stone;
  const build = v.build;
  const harassed = v.harassed;
  const rawIdle = v.idle;
  const total = endSample.aliveVillagers;

  const series = timeline?.timelineSeries;
  const landingEndSec = series?.landingEndSec ?? effectiveEndSec;
  const isExtended = effectiveEndSec > landingEndSec + 0.05;
  const hasTimeoutAnomaly = Boolean(timeline?.anomalies.some((a) => a.type === 'timeout'));
  const obs = timeline?.customTrace?.steadyObserverVils;
  const obsEndAt = timeline?.customTrace?.observationEndAt;

  const obsValid = typeof obs === 'number' && Number.isInteger(obs) && obs >= 0 && obs <= rawIdle;
  const obsEndMatches = obsEndAt === undefined || (Number.isFinite(obsEndAt) && Math.abs(obsEndAt - effectiveEndSec) <= 0.5);
  const sumMatches = gathering + build + harassed + (obsValid ? obs : rawIdle) + (obsValid ? rawIdle - obs : 0) === total;

  if (!isTimeout && !hasTimeoutAnomaly && !isExtended && obsValid && obsEndMatches && sumMatches) {
    return {
      total,
      gathering,
      food,
      wood,
      gold,
      stone,
      build,
      harassed,
      observerVils: obs,
      otherIdleVils: rawIdle - obs,
      rawIdle,
      splitVerified: true,
    };
  }

  return {
    total,
    gathering,
    food,
    wood,
    gold,
    stone,
    build,
    harassed,
    observerVils: null,
    otherIdleVils: null,
    rawIdle,
    splitVerified: false,
  };
}
