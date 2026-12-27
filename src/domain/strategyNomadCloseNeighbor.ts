/**
 * 游牧专题二「近邻前置拍堡」纯单方领域引擎（issue 2666，懒加载隔离）。
 * 退役 d2/d2src 与假双边 PK 链；落基锚定同规模实测 P50，城堡拆通用标准城堡 TC 109（省略 dciv）。
 */
import { civs, type Core } from '../data';
import { calculateConstruction, type ConstructionConfig } from './construction';
import { DAT } from './datEffects';
import type { MapPhysicalModel } from './mapModelTypes';
import { calculateSiege, type SiegeConfig } from './siege';
import {
  buildingUsableInAge,
  parseStrictDecimalParam,
  parseStrictIntParam,
  parseSourcedNumberParam,
  rejectUnknownQueryParams,
  unitUsableInAge,
  type StrategySourcedValue,
} from './strategyMatrixHelpers';
import type { ResolvedEvidenceDetail } from './strategyEvidence';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';
import { unitCost } from './unitCost';

export type NomadBuildingKind = 'tower' | 'castle';
export type NomadGapBucket = 'under18' | 'under25' | 'beyond25';
export const NOMAD_CLOSE_OWN_QUERY_KEYS = ['gap', 'd1', 'd1src', 'bldg', 'b'] as const;
const NOMAD_CLOSE_OWN_KEY_SET: ReadonlySet<string> = new Set(NOMAD_CLOSE_OWN_QUERY_KEYS);
const NOMAD_CLOSE_DEDICATED_KEYS: ReadonlySet<string> = new Set(['d2', 'd2src']);
export const NOMAD_GAP_PRESETS = [18, 25, 33] as const;

export interface NomadCloseState {
  readonly gapTiles: number;
  readonly selfDropSec: StrategySourcedValue<number | null>;
  readonly building: NomadBuildingKind;
  readonly builders: number;
}

export interface NomadBuildQuote {
  readonly buildingId: 79 | 82 | 1665 | 109;
  readonly buildingZh: string;
  readonly usable: boolean;
  readonly seconds: number | null;
  readonly stoneCost: number;
  readonly woodCost: number;
  readonly constructionConfig: ConstructionConfig | null;
}

export interface NomadSiegeTcExample {
  readonly unitId: 1258 | 1744;
  readonly unitZh: string;
  readonly usedArmoredElephant: boolean;
  readonly targetHp: number;
  readonly hits: number | null;
  readonly dmgPerHit: number | null;
  readonly seconds: number | null;
  readonly siegeConfig: SiegeConfig | null;
}

export interface NomadCloseComputation {
  readonly gapBucket: NomadGapBucket;
  readonly entersUnder18: boolean;
  readonly entersUnder25: boolean;
  readonly sampleP50Sec: number | null;
  readonly selfDropEffective: number | null;
  readonly dropDeltaVsP50: number | null;
  readonly startStone: number;
  readonly firstTc: NomadBuildQuote;
  readonly nextTc: NomadBuildQuote;
  readonly selfTower: NomadBuildQuote;
  readonly selfDonjon: NomadBuildQuote | null;
  readonly selfCastle: NomadBuildQuote | null;
  readonly siegeExample: NomadSiegeTcExample | null;
  readonly cumanFeudalRamSec: number | null;
}

export interface NomadCloseMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly firstTcSec: number | null;
  readonly nextTcSec: number | null;
  readonly towerUsable: boolean;
  readonly towerSec: number | null;
  readonly towerStone: number;
  readonly hasDonjon: boolean;
  readonly castleSec: number | null;
  readonly castleStone: number;
  readonly startStone: number;
  readonly hasBatteringRam: boolean;
  readonly siegeUnitZh: string;
  readonly siegeSec: number | null;
}

export function getCivStartStoneNomad(civEn: string): number {
  let stone = 200;
  for (const b of DAT.civs[civEn]?.bonus ?? []) {
    if (b.age > 1) continue;
    for (const e of b.eco ?? []) {
      if (e.res === 93 && typeof e.v === 'number') {
        if (e.op === 'add') stone += e.v;
        else if (e.op === 'set') stone = e.v;
      }
    }
  }
  return stone;
}

export function classifyNomadGap(gapTiles: number): { readonly bucket: NomadGapBucket; readonly entersUnder18: boolean; readonly entersUnder25: boolean } {
  if (gapTiles < 18) return { bucket: 'under18', entersUnder18: true, entersUnder25: true };
  if (gapTiles < 25) return { bucket: 'under25', entersUnder18: false, entersUnder25: true };
  return { bucket: 'beyond25', entersUnder18: false, entersUnder25: false };
}

export function resolveDropWindow(model: MapPhysicalModel | null): { readonly min: number; readonly p50: number; readonly max: number } | null {
  const q = model?.nomadProfile?.tcDropFoundationSec;
  if (!q || !Number.isFinite(q.min) || !Number.isFinite(q.p50) || !Number.isFinite(q.max)) return null;
  return { min: q.min, p50: q.p50, max: q.max };
}

export function createDefaultNomadCloseState(model: MapPhysicalModel | null, age: StrategyAge): NomadCloseState {
  const w = resolveDropWindow(model);
  return {
    gapTiles: 18,
    selfDropSec: { value: w?.p50 ?? null, source: 'sample_default' },
    building: age === 2 ? 'tower' : 'castle',
    builders: 8,
  };
}

export function parseNomadCloseQuery(
  sp: URLSearchParams,
  model: MapPhysicalModel | null,
  age: StrategyAge,
): { readonly state: NomadCloseState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  if (sp.has('d2') || sp.has('d2src')) {
    invalid.push({ param: 'd2', label: '已停用参数', reason: '链接（已停用第二个落基时刻及其来源，请恢复默认条件。）' });
  }
  rejectUnknownQueryParams(sp, NOMAD_CLOSE_OWN_KEY_SET, invalid, NOMAD_CLOSE_DEDICATED_KEYS);
  const gapParsed = parseStrictDecimalParam(sp, 'gap', '预设近邻间距', 0, 300, 2, 18, invalid, 'st-close-gap');
  const win = resolveDropWindow(model);
  const minSec = win?.min ?? 0;
  const maxSec = win?.max ?? 600;
  const p50 = win?.p50 ?? 29.08;

  const parseDrop = (): StrategySourcedValue<number | null> => {
    if (!sp.has('d1') && !sp.has('d1src')) return { value: win?.p50 ?? null, source: 'sample_default' };
    const r = parseSourcedNumberParam(sp, 'd1', 'd1src', '己方落基秒数', {
      min: minSec, max: maxSec, maxDecimals: 2, sampleDefault: p50, fieldId: 'st-close-d1',
    }, invalid);
    return r.source === 'custom' ? { value: r.value, source: 'custom' } : { value: win?.p50 ?? null, source: 'sample_default' };
  };
  const selfDropSec = parseDrop();

  let building: NomadBuildingKind = age === 2 ? 'tower' : 'castle';
  const bldgVals = sp.getAll('bldg');
  if (bldgVals.length > 1) {
    invalid.push({ param: 'bldg', fieldId: 'st-close-bldg', label: '建筑类型', reason: '建筑类型重复出现，请只保留一个值。' });
  } else if (bldgVals.length === 1) {
    const v = (bldgVals[0] ?? '').trim();
    if (v === 'tower' || v === 'castle') {
      building = v;
      if (age === 2 && v === 'castle') {
        invalid.push({ param: 'bldg', fieldId: 'st-close-bldg', label: '建筑类型', reason: '封建时代尚不可建造城堡，请切至城堡时代或选择箭塔。' });
      }
    } else {
      invalid.push({ param: 'bldg', fieldId: 'st-close-bldg', label: '建筑类型', reason: '建筑类型超出可用范围，请重新选择。' });
    }
  }

  const builders = parseStrictIntParam(sp, 'b', '施工村民数', 1, 200, 8, invalid, 'st-close-b');
  return { state: { gapTiles: gapParsed.value, selfDropSec, building, builders }, invalidFields: invalid, droppedNotices: [] };
}

export function encodeNomadCloseQuery(state: NomadCloseState, age: StrategyAge): Readonly<Record<string, string | undefined>> {
  const defaultBldg: NomadBuildingKind = age === 2 ? 'tower' : 'castle';
  return {
    gap: state.gapTiles !== 18 ? String(state.gapTiles) : undefined,
    d1: state.selfDropSec.source === 'custom' && state.selfDropSec.value !== null ? String(state.selfDropSec.value) : undefined,
    d1src: state.selfDropSec.source === 'custom' && state.selfDropSec.value !== null ? 'custom' : undefined,
    bldg: state.building !== defaultBldg ? state.building : undefined,
    b: state.builders !== 8 ? String(state.builders) : undefined,
  };
}

export function patchNomadCloseShared(
  currentSp: URLSearchParams,
  patch: { readonly civ?: string; readonly age?: StrategyAge },
  prevAge: StrategyAge,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const nextSp = new URLSearchParams(currentSp);
  const nextAge = patch.age ?? prevAge;
  if (patch.civ !== undefined) nextSp.set('civ', patch.civ);
  if (patch.age !== undefined) nextSp.set('age', String(patch.age));

  const removedLabels: string[] = [];
  if (nextAge === 2) {
    const bldgVals = currentSp.getAll('bldg');
    if (bldgVals.length === 1 && (bldgVals[0] ?? '').trim() === 'castle' && prevAge >= 3) {
      nextSp.delete('bldg');
      removedLabels.push('城堡（封建不可建，已改为箭塔）');
    }
  }
  return { nextSp, removedLabels };
}

function quoteBuilding(
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
  buildingId: 79 | 82 | 1665 | 109,
  builders: number,
  hasTownCenter = true,
): NomadBuildQuote {
  const b = core.buildingById[buildingId];
  const buildingZh = b?.zh ?? String(buildingId);
  const usable = Boolean(b && (buildingId === 109 || buildingUsableInAge(core, trees, civ, buildingId, age)));
  const c = b ? unitCost(b, civ, age, []).cost : {};
  const stoneCost = c.Stone ?? 0;
  const woodCost = c.Wood ?? 0;
  if (!usable) return { buildingId, buildingZh, usable: false, seconds: null, stoneCost, woodCost, constructionConfig: null };
  const constructionConfig: ConstructionConfig = {
    buildingId, civ, age, techs: [], builders: String(builders), baseline: '1', hasTownCenter, task: '', walk: '3', farm: '0',
  };
  const res = calculateConstruction({ core, trees }, constructionConfig);
  return { buildingId, buildingZh, usable: true, seconds: res.target?.seconds ?? null, stoneCost, woodCost, constructionConfig };
}

export function computeNomadClose(
  state: NomadCloseState,
  civ: string,
  age: StrategyAge,
  model: MapPhysicalModel | null,
  core: Core,
  trees: Trees,
): NomadCloseComputation {
  const gapInfo = classifyNomadGap(state.gapTiles);
  const win = resolveDropWindow(model);
  const sampleP50Sec = win?.p50 ?? null;
  const selfDropEffective = state.selfDropSec.source === 'custom' ? state.selfDropSec.value : sampleP50Sec;
  const dropDeltaVsP50 = selfDropEffective !== null && sampleP50Sec !== null ? selfDropEffective - sampleP50Sec : null;
  const startStone = getCivStartStoneNomad(civ);

  const firstTc = quoteBuilding(core, trees, civ, 1, 109, 3, false);
  const nextTc = quoteBuilding(core, trees, civ, 3, 109, 3, true);
  const selfTower = quoteBuilding(core, trees, civ, age, 79, state.builders, true);
  const selfDonjon = !selfTower.usable && civ === 'Sicilians' ? quoteBuilding(core, trees, civ, age, 1665, state.builders, true) : null;
  const selfCastle = age >= 3 ? quoteBuilding(core, trees, civ, age, 82, state.builders, true) : null;

  let siegeExample: NomadSiegeTcExample | null = null;
  let cumanFeudalRamSec: number | null = null;
  const tc = core.buildingById[109];
  if (tc && age === 2 && civ === 'Cumans') {
    const ram = core.unitById[1258];
    if (ram) {
      const sr = calculateSiege(ram, tc, 1, civ, [], [], { techs: core.techs, trees }, 2, 2);
      if (sr.verified) cumanFeudalRamSec = sr.gameSeconds;
    }
  }
  if (age >= 3 && tc) {
    const hasRam = unitUsableInAge(core, trees, civ, 1258, age);
    const unitId: 1258 | 1744 = hasRam ? 1258 : 1744;
    const unit = core.unitById[unitId];
    if (unit && unitUsableInAge(core, trees, civ, unitId, age)) {
      const sr = calculateSiege(unit, tc, 1, civ, [], [], { techs: core.techs, trees }, age, age);
      const siegeConfig: SiegeConfig = { unit: unitId, n: 1, bldg: 109, civ, armor: [], techs: [], aage: age, bage: age };
      siegeExample = {
        unitId,
        unitZh: unit.zh,
        usedArmoredElephant: !hasRam,
        targetHp: sr.verified ? sr.targetHp : tc.hp,
        hits: sr.verified ? sr.hits : null,
        dmgPerHit: sr.verified ? sr.damage : null,
        seconds: sr.verified ? sr.gameSeconds : null,
        siegeConfig: sr.verified ? siegeConfig : null,
      };
    }
  }

  return {
    gapBucket: gapInfo.bucket,
    entersUnder18: gapInfo.entersUnder18,
    entersUnder25: gapInfo.entersUnder25,
    sampleP50Sec, selfDropEffective, dropDeltaVsP50, startStone,
    firstTc, nextTc, selfTower, selfDonjon, selfCastle,
    siegeExample, cumanFeudalRamSec,
  };
}

export function buildNomadCloseMatrix56(core: Core, trees: Trees, age: StrategyAge, builders = 8): readonly NomadCloseMatrixRow[] {
  const tc = core.buildingById[109];
  return civs.map((c) => {
    const firstTc = quoteBuilding(core, trees, c.en, 1, 109, 3, false);
    const nextTc = quoteBuilding(core, trees, c.en, 3, 109, 3, true);
    const tw = quoteBuilding(core, trees, c.en, age, 79, builders, true);
    const hasDonjon = !tw.usable && buildingUsableInAge(core, trees, c.en, 1665, age);
    const dj = hasDonjon ? quoteBuilding(core, trees, c.en, age, 1665, builders, true) : null;
    const cs = quoteBuilding(core, trees, c.en, Math.max(3, age) as StrategyAge, 82, builders, true);
    const startStone = getCivStartStoneNomad(c.en);
    const hasRam = unitUsableInAge(core, trees, c.en, 1258, 3);
    const siegeUid: 1258 | 1744 = hasRam ? 1258 : 1744;
    const siegeUnit = core.unitById[siegeUid];
    const siegeRes = tc && siegeUnit ? calculateSiege(siegeUnit, tc, 1, c.en, [], [], { techs: core.techs, trees }, 3, 3) : null;
    const siegeSec = siegeRes?.verified ? siegeRes.gameSeconds : null;

    const towerSec = tw.usable ? tw.seconds : dj?.seconds ?? null;
    const towerStone = tw.usable ? tw.stoneCost : dj?.stoneCost ?? 0;
    const colA = `首 TC ${firstTc.seconds?.toFixed(2) ?? '—'} 秒 · ${hasDonjon ? '城楼' : '箭塔'} ${towerSec?.toFixed(2) ?? '—'} 秒`;
    const colB = `首堡 ${cs.seconds?.toFixed(2) ?? '—'} 秒（${cs.stoneCost} 石）· 起石 ${startStone}`;
    const colC = `${siegeUnit?.zh ?? '攻城锤'} ${siegeSec !== null ? `${siegeSec.toFixed(1)} 秒` : '—'}`;
    return {
      civEn: c.en, civZh: c.zh, cols: [colA, colB, colC],
      firstTcSec: firstTc.seconds, nextTcSec: nextTc.seconds,
      towerUsable: tw.usable, towerSec, towerStone, hasDonjon,
      castleSec: cs.seconds, castleStone: cs.stoneCost, startStone,
      hasBatteringRam: hasRam, siegeUnitZh: siegeUnit?.zh ?? '攻城锤', siegeSec,
    };
  });
}

export function buildNomadCloseRowEvidence(row: NomadCloseMatrixRow): ResolvedEvidenceDetail {
  const tcNote = row.nextTcSec !== null && row.firstTcSec !== null && Math.abs(row.nextTcSec - row.firstTcSec) > 0.05
    ? `续 TC ${row.nextTcSec.toFixed(2)} 秒`
    : '续 TC 同速';
  return {
    id: `row:${row.civEn}`,
    subject: `${row.civZh}落基施工与近邻攻城`,
    condition: '首座 TC 无城镇中心 3 民、前置塔/堡有 TC 8 民与城堡拆通用标准城镇中心核对',
    dataBasis: `首 TC ${row.firstTcSec?.toFixed(2) ?? '—'} 秒（${tcNote}），${row.hasDonjon ? '城楼' : '瞭望箭塔'} ${row.towerSec?.toFixed(2) ?? '—'} 秒（${row.towerStone} 石）；首堡 ${row.castleSec?.toFixed(2) ?? '—'} 秒（${row.castleStone} 石），起石 ${row.startStone}；拆通用城堡城镇中心主力：${row.siegeUnitZh} ${row.siegeSec !== null ? `${row.siegeSec.toFixed(1)} 秒` : '—'}。`,
    version: 'DE Update 188329',
    sourceLabel: '游戏数据施工工期、起始石料与攻城计算',
    participates: 'calculated',
  };
}
