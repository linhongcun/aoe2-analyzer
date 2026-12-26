/**
 * 黑森林专题一「窄口封墙决战」纯领域引擎（issue 2645，懒加载隔离）。
 * 含下沉自 strategyDeepLinks.ts 的混编窄口 PK 链接封装（动态 mixedDataVersion + decodeMixedDuel 往返校验）。
 */
import { civs, type Core } from '../data';
import { calculateConstruction } from './construction';
import type { MapPhysicalModel } from './mapModelTypes';
import { decodeMixedDuel, encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from './mixedDuelParams';
import {
  buildingUsableInAge,
  parseStrictIntParam,
  parseSourcedNumberParam,
  unitUsableInAge,
  type StrategySourcedValue,
} from './strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';
import { unitCost } from './unitCost';

export type ChokeWallKind = 'palisade' | 'stone';
export const BF_CHOKE_OWN_QUERY_KEYS = ['w', 'wsrc', 'wall', 'b'] as const;
export const BF_CHOKE_WIDTH_PRESETS = [5, 7, 8, 12] as const;

export interface BfChokeState {
  readonly width: StrategySourcedValue<number | null>;
  readonly wall: ChokeWallKind;
  readonly builders: number;
}

export interface BfChokeWallQuote {
  readonly buildingId: 72 | 117;
  readonly usable: boolean;
  readonly secPerTile: number | null;
  readonly totalSec: number | null;
  readonly unitResourceAmount: number;
  readonly resourceKey: 'Wood' | 'Stone';
  readonly totalCostAmount: number | null;
}

export interface BfChokeComputation {
  readonly effectiveWidth: number | null;
  readonly widthIsSampleDefault: boolean;
  readonly palisade: BfChokeWallQuote;
  readonly stone: BfChokeWallQuote;
  readonly selectedWall: BfChokeWallQuote;
  readonly knightDiameter: number;
  readonly knightsTotal: number;
  readonly knightsFrontRow: number | null;
  readonly knightsOverflow: number | null;
  readonly siegeOnagerBlast: number | null;
  readonly mangonelBlast: number | null;
  readonly scorpionPassThrough: boolean;
}

export interface BfChokeMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly hasStoneWall: boolean;
  readonly hasSiegeOnager: boolean;
  readonly hasBombardCannon: boolean;
}

/** 混编窄口 PK 安全构造器（自 strategyDeepLinks 下沉至窄口专题模块，并经 decodeMixedDuel 0 错往返验证）。 */
export function buildStrategyMixedDuelHref(
  input: Omit<MixedDuelInput, 'data'>,
  sources: Parameters<typeof mixedDataVersion>[0],
): string {
  const version = mixedDataVersion(sources);
  const sp = encodeMixedDuel({ ...input, data: version });
  const decoded = decodeMixedDuel(sp);
  if (decoded.errors.length > 0) {
    throw new Error(`混编窄口链接编码校验失败：${decoded.errors.join('；')}`);
  }
  return `/duel?${sp.toString()}`;
}

export function resolveChokeSampleWidth(model: MapPhysicalModel | null): number | null {
  const p50 = model?.chokepointProfile?.mainChokeWidthTiles?.p50;
  if (typeof p50 !== 'number' || !Number.isFinite(p50)) return null;
  return Math.min(12, Math.max(5, Math.round(p50)));
}

export function createDefaultBfChokeState(model: MapPhysicalModel | null): BfChokeState {
  return {
    width: { value: resolveChokeSampleWidth(model), source: 'sample_default' },
    wall: 'stone',
    builders: 3,
  };
}

export function parseBfChokeQuery(
  sp: URLSearchParams,
  model: MapPhysicalModel | null,
): { readonly state: BfChokeState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  const sampleDefault = resolveChokeSampleWidth(model);
  const hasWidthInput = sp.has('w') || sp.has('wsrc');
  const widthParsed = hasWidthInput
    ? parseSourcedNumberParam(sp, 'w', 'wsrc', '窄口宽度', {
        isInt: true, min: 5, max: 12, sampleDefault: sampleDefault ?? 8, fieldId: 'st-choke-w',
      }, invalid)
    : { value: sampleDefault, source: 'sample_default' as const };
  const width: StrategySourcedValue<number | null> = widthParsed.source === 'custom'
    ? { value: widthParsed.value, source: 'custom' }
    : { value: sampleDefault, source: 'sample_default' };

  let wall: ChokeWallKind = 'stone';
  const wallVals = sp.getAll('wall');
  if (wallVals.length > 1) {
    invalid.push({ param: 'wall', fieldId: 'st-choke-wall', label: '墙种', reason: '参数 wall 重复出现。' });
  } else if (wallVals.length === 1) {
    const v = (wallVals[0] ?? '').trim();
    if (v === 'palisade' || v === 'stone') wall = v;
    else invalid.push({ param: 'wall', fieldId: 'st-choke-wall', label: '墙种', reason: `墙种「${v}」无效，应为 palisade 或 stone。` });
  }

  const builders = parseStrictIntParam(sp, 'b', '施工村民数', 1, 200, 3, invalid, 'st-choke-b');
  return { state: { width, wall, builders }, invalidFields: invalid, droppedNotices: [] };
}

export function encodeBfChokeQuery(state: BfChokeState): Readonly<Record<string, string | undefined>> {
  const isCustomWidth = state.width.source === 'custom' && state.width.value !== null;
  return {
    w: isCustomWidth ? String(state.width.value) : undefined,
    wsrc: isCustomWidth ? 'custom' : undefined,
    wall: state.wall !== 'stone' ? state.wall : undefined,
    b: state.builders !== 3 ? String(state.builders) : undefined,
  };
}

function quoteWall(core: Core, trees: Trees, civ: string, age: StrategyAge, buildingId: 72 | 117, builders: number, width: number | null): BfChokeWallQuote {
  const resourceKey = buildingId === 72 ? 'Wood' : 'Stone';
  const b = core.buildingById[buildingId];
  const usable = Boolean(b && buildingUsableInAge(core, trees, civ, buildingId, age));
  const unitResourceAmount = b ? (unitCost(b, civ, age, []).cost[resourceKey] ?? 0) : 0;
  if (!usable) {
    return { buildingId, usable: false, secPerTile: null, totalSec: null, unitResourceAmount, resourceKey, totalCostAmount: null };
  }
  const cons = calculateConstruction({ core, trees }, {
    buildingId, civ, age, techs: [], builders: String(builders), baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0',
  });
  const secPerTile = cons.target?.seconds ?? null;
  return {
    buildingId, usable: true, secPerTile,
    totalSec: secPerTile !== null && width !== null ? secPerTile * width : null,
    unitResourceAmount, resourceKey,
    totalCostAmount: width !== null ? unitResourceAmount * width : null,
  };
}

export function computeBfChoke(
  state: BfChokeState,
  civ: string,
  age: StrategyAge,
  model: MapPhysicalModel | null,
  core: Core,
  trees: Trees,
): BfChokeComputation {
  const effectiveWidth = state.width.source === 'custom' ? state.width.value : resolveChokeSampleWidth(model);
  const palisade = quoteWall(core, trees, civ, age, 72, state.builders, effectiveWidth);
  const stone = quoteWall(core, trees, civ, age, 117, state.builders, effectiveWidth);
  const selectedWall = state.wall === 'palisade' ? palisade : stone;
  const knightRadius = core.unitById[38]?.collisionRadiusX ?? 0.25;
  const knightDiameter = knightRadius * 2;
  const knightsTotal = 20;
  const knightsFrontRow = effectiveWidth !== null ? Math.min(knightsTotal, Math.floor(effectiveWidth / knightDiameter)) : null;
  const knightsOverflow = knightsFrontRow !== null ? Math.max(0, knightsTotal - knightsFrontRow) : null;

  return {
    effectiveWidth,
    widthIsSampleDefault: state.width.source === 'sample_default',
    palisade, stone, selectedWall,
    knightDiameter, knightsTotal, knightsFrontRow, knightsOverflow,
    siegeOnagerBlast: core.unitById[588]?.blast ?? null,
    mangonelBlast: core.unitById[36]?.blast ?? null,
    scorpionPassThrough: Boolean(core.unitById[542]?.projectilePassThrough),
  };
}

export function buildBfChokeMatrix56(core: Core, trees: Trees, age: StrategyAge, builders = 3): readonly BfChokeMatrixRow[] {
  return civs.map((c) => {
    const stone = quoteWall(core, trees, c.en, age, 117, builders, null);
    const hasSO = unitUsableInAge(core, trees, c.en, 588, age);
    const hasBBC = unitUsableInAge(core, trees, c.en, 36, age);
    const colA = stone.usable && stone.secPerTile !== null
      ? `石墙 · 每段 ${stone.secPerTile.toFixed(1)} 秒`
      : '石墙 · 不可建造';
    const colB = hasSO ? '重型投石车 · 可训练' : '重型投石车 · 不可训练';
    const colC = hasBBC ? '手推炮 · 可训练' : '手推炮 · 不可训练';
    return { civEn: c.en, civZh: c.zh, cols: [colA, colB, colC], hasStoneWall: stone.usable, hasSiegeOnager: hasSO, hasBombardCannon: hasBBC };
  });
}

/**
 * 严格判空的黑森林 1v1 非排位/探索视野门禁（R2 P2-2）：
 * 仅当 n === 1、来源数组非空且全为 'unranked'、探索局 === 1 且常规局 === 0 时返回 true。
 */
export function isSingleUnrankedExploredChokeSample(
  calibration: {
    readonly sampleMatchCount: number;
    readonly manifestSummary: { readonly leaderboardSources?: readonly string[] } | null;
  },
  model: MapPhysicalModel | null,
): boolean {
  const profile = model?.chokepointProfile;
  if (!profile || calibration.sampleMatchCount !== 1) return false;
  const sources = calibration.manifestSummary?.leaderboardSources ?? [];
  if (sources.length === 0 || !sources.every((s) => s === 'unranked')) return false;
  const reveal = profile.revealMapBreakdown;
  return reveal?.exploredMatchCount === 1 && reveal?.normalMatchCount === 0;
}
