/**
 * 游牧专题二「近邻前置拍堡」纯领域引擎（issue 2645，懒加载隔离）。
 * 严禁导入 React、features 或 mapModels JSON。
 */
import { civs, type Core } from '../data';
import { calculateConstruction, type ConstructionConfig } from './construction';
import type { MapPhysicalModel } from './mapModelTypes';
import { calculateSiege, type SiegeConfig } from './siege';
import {
  buildingUsableInAge,
  parseStrictDecimalParam,
  parseStrictIntParam,
  parseSourcedNumberParam,
  unitUsableInAge,
  type StrategySourcedValue,
} from './strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';
import { unitCost } from './unitCost';

export type NomadBuildingKind = 'tower' | 'castle';
export type NomadGapBucket = 'under18' | 'under25' | 'beyond25';
export const NOMAD_CLOSE_OWN_QUERY_KEYS = ['gap', 'd1', 'd1src', 'd2', 'd2src', 'bldg', 'b'] as const;
export const NOMAD_GAP_PRESETS = [18, 25, 33] as const;

export interface NomadCloseState {
  readonly gapTiles: number;
  readonly selfDropSec: StrategySourcedValue<number | null>;
  readonly oppDropSec: StrategySourcedValue<number | null>;
  readonly building: NomadBuildingKind;
  readonly builders: number;
}

export interface NomadBuildQuote {
  readonly buildingId: 79 | 82 | 1665;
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
  readonly dropDeltaSec: number | null;
  readonly selfDropEffective: number | null;
  readonly oppDropEffective: number | null;
  readonly selfTower: NomadBuildQuote;
  readonly selfDonjon: NomadBuildQuote | null;
  readonly oppTower: NomadBuildQuote;
  readonly oppDonjon: NomadBuildQuote | null;
  readonly selfCastle: NomadBuildQuote | null;
  readonly oppCastle: NomadBuildQuote | null;
  readonly siegeExample: NomadSiegeTcExample | null;
}

export interface NomadCloseMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly towerUsable: boolean;
  readonly hasDonjon: boolean;
  readonly hasBatteringRam: boolean;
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
    oppDropSec: { value: w?.p50 ?? null, source: 'sample_default' },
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
  const gapParsed = parseStrictDecimalParam(sp, 'gap', '敌我落城距', 0, 300, 2, 18, invalid, 'st-close-gap');
  const win = resolveDropWindow(model);
  const minSec = win?.min ?? 0;
  const maxSec = win?.max ?? 600;
  const p50 = win?.p50 ?? 29.08;

  const parseDrop = (vKey: string, sKey: string, label: string, fieldId: string): StrategySourcedValue<number | null> => {
    if (!sp.has(vKey) && !sp.has(sKey)) return { value: win?.p50 ?? null, source: 'sample_default' };
    const r = parseSourcedNumberParam(sp, vKey, sKey, label, {
      min: minSec, max: maxSec, maxDecimals: 2, sampleDefault: p50, fieldId,
    }, invalid);
    return r.source === 'custom' ? { value: r.value, source: 'custom' } : { value: win?.p50 ?? null, source: 'sample_default' };
  };
  const selfDropSec = parseDrop('d1', 'd1src', '己方落基秒数', 'st-close-d1');
  const oppDropSec = parseDrop('d2', 'd2src', '对手落基秒数', 'st-close-d2');

  let building: NomadBuildingKind = age === 2 ? 'tower' : 'castle';
  const bldgVals = sp.getAll('bldg');
  if (bldgVals.length > 1) {
    invalid.push({ param: 'bldg', fieldId: 'st-close-bldg', label: '建筑类型', reason: '参数 bldg 重复出现。' });
  } else if (bldgVals.length === 1) {
    const v = (bldgVals[0] ?? '').trim();
    if (v === 'tower' || v === 'castle') {
      building = v;
      if (age === 2 && v === 'castle') {
        invalid.push({ param: 'bldg', fieldId: 'st-close-bldg', label: '建筑类型', reason: '封建时代尚不可建造城堡，请切至城堡时代或选择箭塔。' });
      }
    } else {
      invalid.push({ param: 'bldg', fieldId: 'st-close-bldg', label: '建筑类型', reason: `建筑类型「${v}」无效，应为 tower 或 castle。` });
    }
  }

  const builders = parseStrictIntParam(sp, 'b', '施工村民数', 1, 200, 8, invalid, 'st-close-b');
  return { state: { gapTiles: gapParsed.value, selfDropSec, oppDropSec, building, builders }, invalidFields: invalid, droppedNotices: [] };
}

export function encodeNomadCloseQuery(state: NomadCloseState, age: StrategyAge): Readonly<Record<string, string | undefined>> {
  const defaultBldg: NomadBuildingKind = age === 2 ? 'tower' : 'castle';
  return {
    gap: state.gapTiles !== 18 ? String(state.gapTiles) : undefined,
    d1: state.selfDropSec.source === 'custom' && state.selfDropSec.value !== null ? String(state.selfDropSec.value) : undefined,
    d1src: state.selfDropSec.source === 'custom' && state.selfDropSec.value !== null ? 'custom' : undefined,
    d2: state.oppDropSec.source === 'custom' && state.oppDropSec.value !== null ? String(state.oppDropSec.value) : undefined,
    d2src: state.oppDropSec.source === 'custom' && state.oppDropSec.value !== null ? 'custom' : undefined,
    bldg: state.building !== defaultBldg ? state.building : undefined,
    b: state.builders !== 8 ? String(state.builders) : undefined,
  };
}

function quoteBuilding(core: Core, trees: Trees, civ: string, age: StrategyAge, buildingId: 79 | 82 | 1665, builders: number): NomadBuildQuote {
  const b = core.buildingById[buildingId];
  const buildingZh = b?.zh ?? String(buildingId);
  const usable = Boolean(b && buildingUsableInAge(core, trees, civ, buildingId, age));
  const c = b ? unitCost(b, civ, age, []).cost : {};
  const stoneCost = c.Stone ?? 0;
  const woodCost = c.Wood ?? 0;
  if (!usable) return { buildingId, buildingZh, usable: false, seconds: null, stoneCost, woodCost, constructionConfig: null };
  const constructionConfig: ConstructionConfig = {
    buildingId, civ, age, techs: [], builders: String(builders), baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0',
  };
  const res = calculateConstruction({ core, trees }, constructionConfig);
  return { buildingId, buildingZh, usable: true, seconds: res.target?.seconds ?? null, stoneCost, woodCost, constructionConfig };
}

export function computeNomadClose(
  state: NomadCloseState,
  civ: string,
  opp: string,
  age: StrategyAge,
  model: MapPhysicalModel | null,
  core: Core,
  trees: Trees,
): NomadCloseComputation {
  const gapInfo = classifyNomadGap(state.gapTiles);
  const win = resolveDropWindow(model);
  const selfDropEffective = state.selfDropSec.source === 'custom' ? state.selfDropSec.value : (win?.p50 ?? null);
  const oppDropEffective = state.oppDropSec.source === 'custom' ? state.oppDropSec.value : (win?.p50 ?? null);
  const dropDeltaSec = selfDropEffective !== null && oppDropEffective !== null ? selfDropEffective - oppDropEffective : null;

  const selfTower = quoteBuilding(core, trees, civ, age, 79, state.builders);
  const selfDonjon = !selfTower.usable && civ === 'Sicilians' ? quoteBuilding(core, trees, civ, age, 1665, state.builders) : null;
  const oppTower = quoteBuilding(core, trees, opp, age, 79, state.builders);
  const oppDonjon = !oppTower.usable && opp === 'Sicilians' ? quoteBuilding(core, trees, opp, age, 1665, state.builders) : null;
  const selfCastle = age >= 3 ? quoteBuilding(core, trees, civ, age, 82, state.builders) : null;
  const oppCastle = age >= 3 ? quoteBuilding(core, trees, opp, age, 82, state.builders) : null;

  let siegeExample: NomadSiegeTcExample | null = null;
  const tc = core.buildingById[109];
  if (age >= 3 && tc) {
    const unitId: 1258 | 1744 = unitUsableInAge(core, trees, civ, 1258, age) ? 1258 : 1744;
    const unit = core.unitById[unitId];
    if (unit && unitUsableInAge(core, trees, civ, unitId, age)) {
      const sr = calculateSiege(unit, tc, 1, civ, [], [], { techs: core.techs, trees }, age, age);
      const siegeConfig: SiegeConfig = { unit: unitId, n: 1, bldg: 109, civ, armor: [], techs: [], aage: age, bage: age };
      siegeExample = {
        unitId,
        unitZh: unit.zh,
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
    dropDeltaSec, selfDropEffective, oppDropEffective,
    selfTower, selfDonjon, oppTower, oppDonjon, selfCastle, oppCastle,
    siegeExample,
  };
}

export function buildNomadCloseMatrix56(core: Core, trees: Trees, age: StrategyAge, builders = 8): readonly NomadCloseMatrixRow[] {
  return civs.map((c) => {
    const tw = quoteBuilding(core, trees, c.en, age, 79, builders);
    const hasDonjon = !tw.usable && buildingUsableInAge(core, trees, c.en, 1665, age);
    const dj = hasDonjon ? quoteBuilding(core, trees, c.en, age, 1665, builders) : null;
    const cs = quoteBuilding(core, trees, c.en, Math.max(3, age) as StrategyAge, 82, builders);
    const hasRam = unitUsableInAge(core, trees, c.en, 1258, 3);
    const colA = tw.usable && tw.seconds !== null
      ? `瞭望箭塔 · ${tw.seconds.toFixed(2)} 秒`
      : dj?.seconds !== null && dj?.seconds !== undefined
        ? `无箭塔 · 城楼 ${dj.seconds.toFixed(2)} 秒`
        : '瞭望箭塔 · 不可建造';
    const colB = cs.usable && cs.seconds !== null
      ? `城堡 · ${cs.seconds.toFixed(2)} 秒（${cs.stoneCost} 石）`
      : '城堡 · 不可建造';
    const colC = hasRam ? '攻城锤 · 可训练' : '无攻城锤（装甲战象替代）';
    return { civEn: c.en, civZh: c.zh, cols: [colA, colB, colC], towerUsable: tw.usable, hasDonjon, hasBatteringRam: hasRam };
  });
}
