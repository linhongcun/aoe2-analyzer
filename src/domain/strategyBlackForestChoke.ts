/**
 * 黑森林专题一「窄口封墙决战」纯单方领域引擎（issue 2666，懒加载隔离）。
 * 修复 bombardCannonBlast 命名错位并纳入玛雅团队城墙 -50%、混编 PendingB 窄口出口。
 */
import { civs, type Core } from '../data';
import { calculateConstruction } from './construction';
import { DAT } from './datEffects';
import type { MapPhysicalModel } from './mapModelTypes';
import { buildStrategyMixedDuelHref, buildStrategyMixedDuelPendingBHref } from './strategyMixLink';
export { buildStrategyMixedDuelHref, buildStrategyMixedDuelPendingBHref };
import {
  buildingUsableInAge,
  parseStrictIntParam,
  parseSourcedNumberParam,
  rejectUnknownQueryParams,
  techUsableInAge,
  unitUsableInAge,
  type StrategySourcedValue,
} from './strategyMatrixHelpers';
import type { ResolvedEvidenceDetail } from './strategyEvidence';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';
import { unitCost } from './unitCost';

export type ChokeWallKind = 'palisade' | 'stone';
export const BF_CHOKE_OWN_QUERY_KEYS = ['w', 'wsrc', 'wall', 'b'] as const;
const BF_CHOKE_OWN_KEY_SET: ReadonlySet<string> = new Set(BF_CHOKE_OWN_QUERY_KEYS);
export const BF_CHOKE_WIDTH_PRESETS = [5, 7, 8, 12] as const;
export const BF_CHOKE_BLAST_SLOT_IDS = [550, 588, 1907, 1709, 36] as const;
export type BfChokeBlastSlotId = (typeof BF_CHOKE_BLAST_SLOT_IDS)[number];
const EPS = 1e-9;

export interface BfChokeBlastBoostItem {
  readonly unitId: BfChokeBlastSlotId;
  readonly base: number;
  readonly boosted: number;
  readonly delta: number;
}

export interface BfChokeBlastTechBoost {
  readonly techIds: readonly number[];
  readonly techNames: readonly string[];
  readonly researchBuildingZh: string;
  readonly delta: number;
  readonly byUnitId: Readonly<Partial<Record<BfChokeBlastSlotId, BfChokeBlastBoostItem>>>;
}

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
  readonly teamDiscountApplied: boolean;
}

export interface BfChokeComputation {
  readonly effectiveWidth: number | null;
  readonly widthIsSampleDefault: boolean;
  readonly palisade: BfChokeWallQuote;
  readonly stone: BfChokeWallQuote;
  readonly selectedWall: BfChokeWallQuote;
  readonly teamWallDiscountApplied: boolean;
  readonly knightDiameter: number;
  readonly knightsTotal: number;
  readonly knightsFrontRow: number | null;
  readonly knightsOverflow: number | null;
  readonly onagerBlast: number | null;
  readonly siegeOnagerBlast: number | null;
  readonly heavyRocketCartBlast: number | null;
  readonly houfniceBlast: number | null;
  readonly bombardCannonBlast: number | null;
  readonly blastTechBoost?: BfChokeBlastTechBoost;
  readonly scorpionPassThrough: boolean;
}

export interface BfChokeMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly hasStoneWall: boolean;
  readonly wallSecPerTile: number | null;
  readonly wallUnitCost: number;
  readonly wallResourceZh: string;
  readonly hasFortifiedWall: boolean;
  readonly hasSiegeOnager: boolean;
  readonly hasHeavyRocketCart: boolean;
  readonly hasOnager: boolean;
  readonly hasHeavyScorpion: boolean;
  readonly hasHoufnice: boolean;
  readonly hasBombardCannon: boolean;
  readonly hasSiegeEngineers: boolean;
  readonly hasTrebuchet: boolean;
  readonly hasTractionTrebuchet: boolean;
  readonly teamWallDiscountApplied: boolean;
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
  ctx?: { readonly core: Core | null; readonly trees: Trees | null; readonly civ: string; readonly age: StrategyAge },
): { readonly state: BfChokeState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  rejectUnknownQueryParams(sp, BF_CHOKE_OWN_KEY_SET, invalid);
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
    invalid.push({ param: 'wall', fieldId: 'st-choke-wall', label: '墙种', reason: '墙种重复出现，请只保留一个值。' });
  } else if (wallVals.length === 1) {
    const v = (wallVals[0] ?? '').trim();
    if (v === 'palisade' || v === 'stone') {
      wall = v;
      if (v === 'stone' && ctx?.core && ctx.trees && !buildingUsableInAge(ctx.core, ctx.trees, ctx.civ, 117, ctx.age)) {
        invalid.push({ param: 'wall', fieldId: 'st-choke-wall', label: '墙种', reason: '本文明不能修建石墙，请改选木栅栏或恢复默认。' });
      }
    } else {
      invalid.push({ param: 'wall', fieldId: 'st-choke-wall', label: '墙种', reason: '墙种超出可用范围，请重新选择。' });
    }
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

export function sanitizeBfChokeForCiv(
  prev: BfChokeState,
  nextCiv: string,
  nextAge: StrategyAge,
  core: Core,
  trees: Trees,
): { readonly state: BfChokeState; readonly removedLabels: readonly string[] } {
  if (prev.wall === 'stone' && !buildingUsableInAge(core, trees, nextCiv, 117, nextAge)) {
    return { state: { ...prev, wall: 'palisade' }, removedLabels: ['本文明不能修建石墙，已选木栅栏'] };
  }
  return { state: prev, removedLabels: [] };
}

export function patchBfChokeShared(
  currentSp: URLSearchParams,
  patch: { readonly civ?: string; readonly age?: StrategyAge },
  prevCiv: string,
  prevAge: StrategyAge,
  core: Core,
  trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const nextSp = new URLSearchParams(currentSp);
  const nextCiv = patch.civ ?? prevCiv;
  const nextAge = patch.age ?? prevAge;
  if (patch.civ !== undefined) nextSp.set('civ', patch.civ);
  if (patch.age !== undefined) nextSp.set('age', String(patch.age));

  const removedLabels: string[] = [];
  const wallVals = currentSp.getAll('wall');
  const prevWall = wallVals.length === 0 ? 'stone' : wallVals.length === 1 ? (wallVals[0] ?? '').trim() : '';
  const prevValid = (prevWall === 'stone' || prevWall === 'palisade');
  if (prevValid && prevWall === 'stone' && !buildingUsableInAge(core, trees, nextCiv, 117, nextAge)) {
    nextSp.set('wall', 'palisade');
    removedLabels.push('本文明不能修建石墙，已选木栅栏');
  }
  return { nextSp, removedLabels };
}

function teamWallCostMultiplier(civ: string, buildingId: 72 | 117): number {
  const rules = DAT.civs[civ]?.team?.eco ?? [];
  let mul = 1;
  for (const r of rules) {
    if (r.a === 100 && r.op === 'mul' && typeof r.v === 'number' && Array.isArray(r.t) && r.t.includes(buildingId)) {
      mul *= r.v;
    }
  }
  return mul;
}

function quoteWall(core: Core, trees: Trees, civ: string, age: StrategyAge, buildingId: 72 | 117, builders: number, width: number | null): BfChokeWallQuote {
  const resourceKey = buildingId === 72 ? 'Wood' : 'Stone';
  const b = core.buildingById[buildingId];
  const usable = Boolean(b && buildingUsableInAge(core, trees, civ, buildingId, age));
  const baseUnitCost = b ? (unitCost(b, civ, age, []).cost[resourceKey] ?? 0) : 0;
  const teamMul = teamWallCostMultiplier(civ, buildingId);
  const unitResourceAmount = baseUnitCost * teamMul;
  const teamDiscountApplied = teamMul < 1;
  if (!usable) {
    return { buildingId, usable: false, secPerTile: null, totalSec: null, unitResourceAmount, resourceKey, totalCostAmount: null, teamDiscountApplied };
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
    teamDiscountApplied,
  };
}

/** 动态派生当前时代可用科技对 5 个圆形溅射槽位的正增量（issue 2752：不硬编码增量、仅复用 DAT 与 techUsableInAge）。 */
function deriveBlastTechBoost(
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
  baseBlasts: Readonly<Partial<Record<BfChokeBlastSlotId, number | null>>>,
): BfChokeBlastTechBoost | undefined {
  const usableSlotIds = BF_CHOKE_BLAST_SLOT_IDS.filter(
    (uid) => typeof baseBlasts[uid] === 'number' && Number.isFinite(baseBlasts[uid]!),
  );
  if (!usableSlotIds.length) return undefined;

  const perUnitAdd: Partial<Record<BfChokeBlastSlotId, number>> = {};
  const techIds: number[] = [];
  const techNames: string[] = [];
  const buildings: string[] = [];

  for (const t of core.techs) {
    if (!techUsableInAge(core, trees, civ, t.id, age)) continue;
    const eco = DAT.techs[t.en]?.eco;
    if (!eco?.length) continue;
    let hitTech = false;
    for (const e of eco) {
      if (e.a !== 22 || e.op !== 'add' || typeof e.v !== 'number' || !Number.isFinite(e.v) || e.v <= 0 || !e.t?.length) continue;
      for (const uid of usableSlotIds) {
        if (!e.t.includes(uid)) continue;
        perUnitAdd[uid] = (perUnitAdd[uid] ?? 0) + e.v;
        hitTech = true;
      }
    }
    if (hitTech) {
      techIds.push(t.id);
      const techMeta = core.techById[t.id];
      techNames.push(techMeta?.zh ?? t.zh);
      if (techMeta?.bz && !buildings.includes(techMeta.bz)) buildings.push(techMeta.bz);
    }
  }

  const byUnitId: Partial<Record<BfChokeBlastSlotId, BfChokeBlastBoostItem>> = {};
  let firstDelta: number | null = null;
  for (const uid of usableSlotIds) {
    const add = perUnitAdd[uid];
    const base = baseBlasts[uid];
    if (typeof add !== 'number' || !(add > EPS) || typeof base !== 'number') continue;
    byUnitId[uid] = { unitId: uid, base, boosted: base + add, delta: add };
    if (firstDelta === null) firstDelta = add;
  }
  if (firstDelta === null) return undefined;
  return {
    techIds,
    techNames,
    researchBuildingZh: buildings.join('、') || '城堡',
    delta: firstDelta,
    byUnitId,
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

  const onagerBlast = unitUsableInAge(core, trees, civ, 550, age) ? (core.unitById[550]?.blast ?? null) : null;
  const siegeOnagerBlast = unitUsableInAge(core, trees, civ, 588, age) ? (core.unitById[588]?.blast ?? null) : null;
  const heavyRocketCartBlast = unitUsableInAge(core, trees, civ, 1907, age) ? (core.unitById[1907]?.blast ?? null) : null;
  const houfniceBlast = unitUsableInAge(core, trees, civ, 1709, age) ? (core.unitById[1709]?.blast ?? null) : null;
  const bombardCannonBlast = unitUsableInAge(core, trees, civ, 36, age) ? (core.unitById[36]?.blast ?? null) : null;
  const blastTechBoost = deriveBlastTechBoost(core, trees, civ, age, {
    550: onagerBlast,
    588: siegeOnagerBlast,
    1907: heavyRocketCartBlast,
    1709: houfniceBlast,
    36: bombardCannonBlast,
  });

  return {
    effectiveWidth,
    widthIsSampleDefault: state.width.source === 'sample_default',
    palisade, stone, selectedWall,
    teamWallDiscountApplied: palisade.teamDiscountApplied || stone.teamDiscountApplied,
    knightDiameter, knightsTotal, knightsFrontRow, knightsOverflow,
    onagerBlast,
    siegeOnagerBlast,
    heavyRocketCartBlast,
    houfniceBlast,
    bombardCannonBlast,
    ...(blastTechBoost ? { blastTechBoost } : {}),
    scorpionPassThrough: unitUsableInAge(core, trees, civ, 542, age) && Boolean(core.unitById[542]?.projectilePassThrough),
  };
}

export function buildBfChokeMatrix56(core: Core, trees: Trees, age: StrategyAge, builders = 3): readonly BfChokeMatrixRow[] {
  return civs.map((c) => {
    const stone = quoteWall(core, trees, c.en, age, 117, builders, null);
    const wallQuote = stone.usable ? stone : quoteWall(core, trees, c.en, age, 72, builders, null);
    const wallResourceZh = stone.usable ? '石' : '木';
    const hasFortifiedWall = techUsableInAge(core, trees, c.en, 194, 3);
    const hasSO = unitUsableInAge(core, trees, c.en, 588, 4);
    const hasHRC = unitUsableInAge(core, trees, c.en, 1907, 4);
    const hasOnager = unitUsableInAge(core, trees, c.en, 550, 4);
    const hasHeavyScorpion = unitUsableInAge(core, trees, c.en, 542, 4);
    const hasHoufnice = unitUsableInAge(core, trees, c.en, 1709, 4);
    const hasBBC = unitUsableInAge(core, trees, c.en, 36, 4);
    const hasSE = techUsableInAge(core, trees, c.en, 377, 4);
    const hasTreb = unitUsableInAge(core, trees, c.en, 331, 4);
    const hasTractionTreb = unitUsableInAge(core, trees, c.en, 1942, 4);

    const costFmt = Number.isInteger(wallQuote.unitResourceAmount) ? String(wallQuote.unitResourceAmount) : wallQuote.unitResourceAmount.toFixed(1);
    const colA = stone.usable && wallQuote.secPerTile !== null
      ? `石墙 ${costFmt} ${wallResourceZh} · ${wallQuote.secPerTile.toFixed(2)} 秒 · 垛墙${hasFortifiedWall ? '有' : '无'}`
      : `仅木栅栏 ${costFmt} ${wallResourceZh} · ${wallQuote.secPerTile?.toFixed(2) ?? '—'} 秒`;
    const pushParts: string[] = [];
    if (hasSO) pushParts.push('重投');
    else if (hasHRC) pushParts.push('重型火箭推车');
    else if (hasOnager) pushParts.push('中投');
    if (hasHeavyScorpion) pushParts.push('重弩炮');
    const colB = pushParts.length ? pushParts.join(' · ') : '无中重型溅射攻城';
    const fireParts: string[] = [];
    if (hasHoufnice) fireParts.push('榴弹炮');
    else if (hasBBC) fireParts.push('手推炮');
    if (hasSE) fireParts.push('攻城技师');
    if (hasTractionTreb) fireParts.push('牵引抛石机');
    else if (hasTreb) fireParts.push('巨投');
    const colC = fireParts.join(' · ');

    return {
      civEn: c.en, civZh: c.zh, cols: [colA, colB, colC],
      hasStoneWall: stone.usable, wallSecPerTile: wallQuote.secPerTile,
      wallUnitCost: wallQuote.unitResourceAmount, wallResourceZh, hasFortifiedWall,
      hasSiegeOnager: hasSO, hasHeavyRocketCart: hasHRC, hasOnager, hasHeavyScorpion,
      hasHoufnice, hasBombardCannon: hasBBC, hasSiegeEngineers: hasSE,
      hasTrebuchet: hasTreb, hasTractionTrebuchet: hasTractionTreb,
      teamWallDiscountApplied: wallQuote.teamDiscountApplied,
    };
  });
}

export function buildBfChokeRowEvidence(row: BfChokeMatrixRow): ResolvedEvidenceDetail {
  const teamNote = row.teamWallDiscountApplied ? '（含玛雅团队加成城墙费用 −50%）' : '';
  const wallTxt = row.hasStoneWall
    ? `石墙单段 ${row.wallUnitCost} ${row.wallResourceZh}${teamNote}、${row.wallSecPerTile?.toFixed(2) ?? '—'} 秒，垛墙${row.hasFortifiedWall ? '可研' : '不可研'}`
    : `禁用石墙，仅木栅栏单段 ${row.wallUnitCost} ${row.wallResourceZh}、${row.wallSecPerTile?.toFixed(2) ?? '—'} 秒`;
  return {
    id: `row:${row.civEn}`,
    subject: `${row.civZh}封墙与窄口火力`,
    condition: '有城镇中心下 3 民单段墙施工与帝王窄口攻城准入核对',
    dataBasis: `${wallTxt}；推进线：${row.cols[1]}；远射压制：${row.cols[2]}。`,
    version: 'DE Update 188329',
    sourceLabel: '游戏数据建筑施工、团队加成与科技树',
    participates: 'calculated',
  };
}

/**
 * 严格判空的黑森林 1v1 非排位/探索视野门禁：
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
