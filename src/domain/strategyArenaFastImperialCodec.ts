/**
 * 竞技场直帝专题纯单方 URL 编解码、类型定义与文明切换清洗（issue 2661）。
 * 移除全部对手与反制参数（dimp / dtcs / ctr），仅保留 12 个纯自身私有键；
 * 严格保持全部文件 <= 600 物理行。
 */
import type { Core } from '../data';
import type { MapMatchSize, MapSpatialRouteId, TileRange } from './mapModelTypes';
import type { SiegeConfig, SiegeResult } from './siege';
import {
  parseStrictDecimalParam,
  parseStrictIntParam,
  techUsableInAge,
  unitUsableInAge,
} from './strategyMatrixHelpers';
import type { StrategyInvalidField } from './strategyRoute';
import type { Cost, Trees } from './types';

export type FastImperialDistTier = 'p10' | 'p50' | 'p90';
export type FastImperialRole = 'flank' | 'pocket';
export type FastImperialTargetId = 117 | 155 | 487 | 82 | 109;
export type FastImperialSiegeUnitId = 36 | 1709;
export type FastImperialRangeStatus = 'safe' | 'tie' | 'danger';
export type FastImperialGoldThresholdState = 'under' | 'exact' | 'over' | 'deficit';

export const FAST_IMPERIAL_OWN_QUERY_KEYS = [
  'aimp', 'post', 'ar', 'sw', 'pre', 'gtgt', 'gsu', 'gsn', 'se', 'gart', 'dtier', 'drole',
] as const;

export const FAST_IMPERIAL_TARGETS: readonly { readonly id: FastImperialTargetId; readonly label: string }[] = [
  { id: 117, label: '石墙' },
  { id: 155, label: '垛墙' },
  { id: 487, label: '石城门' },
  { id: 82, label: '城堡' },
  { id: 109, label: '城镇中心' },
];

export const FAST_IMPERIAL_BASE_PREREQ_BUILDINGS = [
  { id: 68, stage: '升封建' },
  { id: 562, stage: '升封建' },
  { id: 103, stage: '升城堡' },
  { id: 84, stage: '升城堡' },
  { id: 209, stage: '升帝王' },
  { id: 49, stage: '升帝王' },
  { id: 12, stage: '火枪链' },
  { id: 87, stage: '火枪链' },
] as const;

const VALID_TARGET_IDS = new Set<number>([117, 155, 487, 82, 109]);
const OWN_KEY_SET: ReadonlySet<string> = new Set(FAST_IMPERIAL_OWN_QUERY_KEYS);
// 公共键含 opp：单文明专题的 opp 拒绝由工作台在通用校验前统一发出单条提示，此处不重复报未知键。
const COMMON_KEY_SET: ReadonlySet<string> = new Set(['map', 'topic', 'size', 'civ', 'opp', 'age']);

export interface FastImperialState {
  readonly aimp: number;
  readonly post: number;
  readonly ar: number;
  readonly sw: number;
  readonly pre: boolean;
  readonly preExplicit: boolean;
  readonly gtgt: FastImperialTargetId;
  readonly gsu: FastImperialSiegeUnitId;
  readonly gsn: number;
  readonly se: boolean;
  readonly gart: boolean;
  readonly dtier: FastImperialDistTier;
  readonly drole: FastImperialRole;
}

export interface FastImperialConflictFlag {
  readonly param: 'pre' | 'gsu' | 'se' | 'gart';
  readonly label: string;
  readonly reason: string;
  readonly actionLabel: string;
}

export interface FastImperialAgeUpLedger {
  readonly feudal: { readonly food: number; readonly gold: number; readonly researchSec: number };
  readonly castle: { readonly food: number; readonly gold: number; readonly researchSec: number };
  readonly imperial: { readonly food: number; readonly gold: number; readonly researchSec: number };
  readonly totalFood: number;
  readonly totalGold: number;
  readonly totalResearchSec: number;
  readonly savedFood: number;
  readonly savedGold: number;
  readonly savedResearchSec: number;
}

export interface FastImperialPrereqWoodLedger {
  readonly baseWood: number;
  readonly effectiveWood: number;
  readonly savedWood: number;
  readonly buildingIds: readonly number[];
  readonly isKhmerMinimalChain: boolean;
  readonly isTurksNoUniversity: boolean;
  readonly altWithMonasteryWood: number | null;
  readonly disclosure: string | null;
}

export interface FastImperialChemGoldLedger {
  readonly unlockAge: number;
  readonly isFree: boolean;
  readonly cost: Cost | null;
  readonly researchSec: number;
  readonly waitAfterImpSec: number;
  readonly goldTechIds: readonly number[];
  readonly goldRatePerMin: number;
  readonly firstBbcGold: number;
  readonly requiredGold: number;
  readonly goldVillagerMinutes: number | null;
}

export interface FastImperialRouteSnapshot {
  readonly routeId: MapSpatialRouteId;
  readonly label: string;
  readonly status: 'known' | 'unknown' | 'loading';
  readonly range: TileRange | null;
  readonly selectedTiles: number | null;
  readonly marchSec: number | null;
  readonly marchP10Sec: number | null;
  readonly marchP90Sec: number | null;
  readonly forwardWorkshopStatus: 'known' | 'unknown' | 'loading';
}

export interface FastImperialGoldSources {
  readonly insideGold: number | null;
  readonly mainGold: number | null;
  readonly secondaryGold: number | null;
  readonly insideStone: number | null;
}

export interface FastImperialGoldExposureSnapshot {
  readonly forwardCount: number;
  readonly totalSpawns: number;
  readonly forwardPct: number;
  readonly within10Count: number | null;
  readonly within10Total: number | null;
  readonly frontWallExtP50: number | null;
  readonly frontWallNetP50: number | null;
  readonly roleForwardCount: number | null;
  readonly roleTotalSpawns: number | null;
  readonly roleForwardPct: number | null;
}

export interface FastImperialTimelineLedger {
  readonly aimpSec: number;
  readonly chemReadySec: number;
  readonly hcCycleSec: number | null;
  readonly bbcCycleSec: number | null;
  readonly firstHcOutSec: number | null;
  readonly firstHcReadyAtImp: boolean;
  readonly firstHcPreBuiltSec: number | null;
  readonly firstBbcOutSec: number | null;
  readonly arriveWallSec: number | null;
  readonly secondBbcArriveWallSec: number | null;
  readonly totalPrepAndMarchSec: number | null;
  readonly rangeEarlyFireTiles: number;
  readonly rangeEarlyFireSec: number;
  readonly hcPreBuiltCount: number;
  readonly hcAfterImpAddedCount: number;
  readonly hcTotalCount: number;
  readonly hcNoPreCompareCount: number;
  readonly bbcTotalCount: number;
  readonly armyCost: Cost;
  readonly armyNoPreCost: Cost | null;
}

export interface FastImperialThreatRow {
  readonly id: string;
  readonly label: string;
  readonly range: number;
  readonly diff: number;
  readonly status: FastImperialRangeStatus;
  readonly isException?: boolean;
}

export interface FastImperialRangeDiffLedger {
  readonly cannonBaseRange: number;
  readonly cannonEffectiveRange: number;
  readonly seApplied: boolean;
  readonly gartApplied: boolean;
  readonly threats: readonly FastImperialThreatRow[];
}

export interface FastImperialSiegeTargetRow {
  readonly targetId: FastImperialTargetId;
  readonly label: string;
  readonly result: SiegeResult;
}

export interface FastImperialSiegeLedger {
  readonly unitId: FastImperialSiegeUnitId;
  readonly targetId: FastImperialTargetId;
  readonly count: number;
  readonly result: SiegeResult;
  readonly allTargets: readonly FastImperialSiegeTargetRow[];
  readonly siegeConfig: SiegeConfig | null;
  readonly supported: boolean;
}

export interface FastImperialAccess {
  readonly hasHc: boolean;
  readonly hasBbc: boolean;
  readonly hasBombard: boolean;
  readonly hasSe: boolean;
  readonly hasArtillery: boolean;
  readonly teamSpeedApplied: boolean;
}

export function createDefaultFastImperialState(): FastImperialState {
  return {
    aimp: 20.5, post: 5, ar: 2, sw: 1,
    pre: true, preExplicit: false, gtgt: 82, gsu: 36, gsn: 2,
    se: false, gart: false, dtier: 'p50', drole: 'flank',
  };
}

export function getFastImperialAccess(core: Core, trees: Trees, civ: string): FastImperialAccess {
  const hasHc = unitUsableInAge(core, trees, civ, 5, 4);
  const hasBbc = unitUsableInAge(core, trees, civ, 36, 4);
  const hasBombard = civ === 'Bohemians' && unitUsableInAge(core, trees, civ, 1709, 4);
  const hasSe = techUsableInAge(core, trees, civ, 377, 4);
  const hasArtillery = civ === 'Turks' && techUsableInAge(core, trees, civ, 10, 4);
  return { hasHc, hasBbc, hasBombard, hasSe, hasArtillery, teamSpeedApplied: civ === 'Turks' };
}

function readSingleToken(sp: URLSearchParams, key: string, label: string, invalid: StrategyInvalidField[], fieldId?: string): string | null {
  const vals = sp.getAll(key);
  if (vals.length === 0) return null;
  if (vals.length > 1) {
    invalid.push({ param: key, fieldId, label, reason: `参数 ${key} 重复出现。` });
    return null;
  }
  const raw = (vals[0] ?? '').trim();
  if (!raw) {
    invalid.push({ param: key, fieldId, label, reason: `${label}不能为空。` });
    return null;
  }
  return raw;
}

function parseBool01(sp: URLSearchParams, key: string, label: string, fallback: boolean, invalid: StrategyInvalidField[], fieldId?: string): { present: boolean; value: boolean } {
  const raw = readSingleToken(sp, key, label, invalid, fieldId);
  if (raw === null) return { present: sp.has(key), value: fallback };
  if (raw === '1') return { present: true, value: true };
  if (raw === '0') return { present: true, value: false };
  invalid.push({ param: key, fieldId, label, reason: `${label}须为 0 或 1。` });
  return { present: true, value: fallback };
}

export function parseFastImperialQuery(
  sp: URLSearchParams,
  size: MapMatchSize,
  core: Core,
  trees: Trees,
  civ: string,
): {
  readonly state: FastImperialState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly conflicts: readonly FastImperialConflictFlag[];
  readonly droppedNotices: readonly string[];
} {
  const invalid: StrategyInvalidField[] = [];
  const conflicts: FastImperialConflictFlag[] = [];
  const droppedNotices: string[] = [];
  const def = createDefaultFastImperialState();
  const access = getFastImperialAccess(core, trees, civ);

  // 已退役参数（dimp / dtcs / ctr）及其他未知键逐键去重拒绝。
  for (const key of new Set(sp.keys())) {
    if (!COMMON_KEY_SET.has(key) && !OWN_KEY_SET.has(key)) {
      invalid.push({ param: key, label: `参数 ${key}`, reason: `参数 ${key} 不适用于直帝专题。` });
    }
  }

  const aimp = parseStrictDecimalParam(sp, 'aimp', '抵帝时刻', 18, 24, 2, def.aimp, invalid, 'fi-aimp').value;
  const post = parseStrictDecimalParam(sp, 'post', '抵帝后观察', 0, 10, 2, def.post, invalid, 'fi-post').value;
  const ar = parseStrictIntParam(sp, 'ar', '靶场座数', 1, 4, def.ar, invalid, 'fi-ar');
  const sw = parseStrictIntParam(sp, 'sw', '攻城厂座数', 1, 2, def.sw, invalid, 'fi-sw');

  const preRes = parseBool01(sp, 'pre', '升帝途中预攒', true, invalid, 'fi-pre');
  let pre = preRes.value;
  if (preRes.present && civ !== 'Bohemians') {
    const msg = '升帝途中预攒仅适用于波希米亚。';
    conflicts.push({ param: 'pre', label: '升帝途中预攒', reason: msg, actionLabel: '移除不适用的预攒参数' });
    invalid.push({ param: 'pre', fieldId: 'fi-conflict-pre', label: '升帝途中预攒', reason: msg });
    pre = false;
  } else if (civ !== 'Bohemians') {
    pre = false;
  }

  const rawGtgt = readSingleToken(sp, 'gtgt', '拆除目标', invalid, 'fi-gtgt');
  let gtgt: FastImperialTargetId = def.gtgt;
  if (rawGtgt !== null) {
    const n = Number(rawGtgt);
    if (/^\d+$/u.test(rawGtgt) && VALID_TARGET_IDS.has(n)) gtgt = n as FastImperialTargetId;
    else invalid.push({ param: 'gtgt', fieldId: 'fi-gtgt', label: '拆除目标', reason: '拆除目标建筑无效。' });
  }

  const rawGsu = readSingleToken(sp, 'gsu', '齐射炮型', invalid, 'fi-gsu');
  let gsu: FastImperialSiegeUnitId = def.gsu;
  if (rawGsu !== null) {
    if (rawGsu === '36') gsu = 36;
    else if (rawGsu === '1709') {
      gsu = 1709;
      if (!access.hasBombard) {
        const msg = '榴弹炮仅适用于波希米亚。';
        conflicts.push({ param: 'gsu', label: '齐射炮型', reason: msg, actionLabel: '切回手推炮' });
        invalid.push({ param: 'gsu', fieldId: 'fi-conflict-gsu', label: '齐射炮型', reason: msg });
      }
    } else {
      invalid.push({ param: 'gsu', fieldId: 'fi-gsu', label: '齐射炮型', reason: '齐射炮型仅支持手推炮或榴弹炮。' });
    }
  }

  const gsn = parseStrictIntParam(sp, 'gsn', '齐射炮数', 1, 4, def.gsn, invalid, 'fi-gsn');
  const seRes = parseBool01(sp, 'se', '攻城技师', false, invalid, 'fi-se');
  const se = seRes.value;
  if (seRes.present && se && !access.hasSe) {
    const msg = '当前文明不可研究攻城技师。';
    conflicts.push({ param: 'se', label: '攻城技师', reason: msg, actionLabel: '移除不适用的攻城技师' });
    invalid.push({ param: 'se', fieldId: 'fi-conflict-se', label: '攻城技师', reason: msg });
  }

  const gartRes = parseBool01(sp, 'gart', '火炮术', false, invalid, 'fi-gart');
  const gart = gartRes.value;
  if (gartRes.present && gart && !access.hasArtillery) {
    const msg = '火炮术仅适用于土耳其。';
    conflicts.push({ param: 'gart', label: '火炮术', reason: msg, actionLabel: '移除不适用的火炮术' });
    invalid.push({ param: 'gart', fieldId: 'fi-conflict-gart', label: '火炮术', reason: msg });
  }

  const rawDtier = readSingleToken(sp, 'dtier', '推进距离', invalid, 'fi-dtier');
  let dtier: FastImperialDistTier = def.dtier;
  if (rawDtier !== null) {
    if (rawDtier === 'p10' || rawDtier === 'p50' || rawDtier === 'p90') dtier = rawDtier;
    else invalid.push({ param: 'dtier', fieldId: 'fi-dtier', label: '推进距离', reason: '推进距离分位须为 p10、p50 或 p90。' });
  }

  const rawDrole = readSingleToken(sp, 'drole', '团战位置', invalid, 'fi-drole');
  let drole: FastImperialRole = def.drole;
  if (rawDrole !== null) {
    if (rawDrole === 'flank' || rawDrole === 'pocket') {
      if (size !== '3v3' && size !== '4v4') {
        drole = 'flank';
        droppedNotices.push('当前规模不含内家路线，已按默认边家或单挑计算。');
      } else {
        drole = rawDrole;
      }
    } else {
      invalid.push({ param: 'drole', fieldId: 'fi-drole', label: '团战位置', reason: '团战位置须为 flank 或 pocket。' });
    }
  }

  return {
    state: { aimp, post, ar, sw, pre, preExplicit: preRes.present, gtgt, gsu, gsn, se, gart, dtier, drole },
    invalidFields: invalid,
    conflicts,
    droppedNotices,
  };
}

export function encodeFastImperialQuery(state: FastImperialState, size: MapMatchSize, civ: string): Readonly<Record<string, string | undefined>> {
  return {
    aimp: state.aimp !== 20.5 ? String(state.aimp) : undefined,
    post: state.post !== 5 ? String(state.post) : undefined,
    ar: state.ar !== 2 ? String(state.ar) : undefined,
    sw: state.sw !== 1 ? String(state.sw) : undefined,
    pre: civ === 'Bohemians' && !state.pre ? '0' : undefined,
    gtgt: state.gtgt !== 82 ? String(state.gtgt) : undefined,
    gsu: state.gsu !== 36 ? String(state.gsu) : undefined,
    gsn: state.gsn !== 2 ? String(state.gsn) : undefined,
    se: state.se ? '1' : undefined,
    gart: state.gart ? '1' : undefined,
    dtier: state.dtier !== 'p50' ? state.dtier : undefined,
    drole: (size === '3v3' || size === '4v4') && state.drole !== 'flank' ? state.drole : undefined,
  };
}

export function sanitizeFastImperialForCiv(
  prev: FastImperialState,
  nextCiv: string,
  core: Core,
  trees: Trees,
): { readonly state: FastImperialState; readonly removedLabels: readonly string[] } {
  const access = getFastImperialAccess(core, trees, nextCiv);
  const removed: string[] = [];
  let { gsu, se, gart, pre, preExplicit } = prev;
  if (gsu === 1709 && !access.hasBombard) { gsu = 36; removed.push('榴弹炮（切回手推炮）'); }
  if (se && !access.hasSe) { se = false; removed.push('攻城技师'); }
  if (gart && !access.hasArtillery) { gart = false; removed.push('火炮术'); }
  if (nextCiv !== 'Bohemians' && (preExplicit || !pre)) {
    if (preExplicit) removed.push('升帝途中预攒');
    pre = false;
    preExplicit = false;
  } else if (nextCiv === 'Bohemians' && !preExplicit) {
    pre = true;
  }
  return { state: { ...prev, gsu, se, gart, pre, preExplicit }, removedLabels: removed };
}

export type FastImperialEditableKey = keyof Omit<FastImperialState, 'preExplicit'>;

/** 按键增量更新直帝专题 URL 查询参数，完整保留其余未触碰的原始参数（含未修复错误与退役参数）。 */
export function patchFastImperialQuery(
  currentSp: URLSearchParams,
  nextState: FastImperialState,
  changedKeys: readonly FastImperialEditableKey[],
  size: MapMatchSize,
  civ: string,
): URLSearchParams {
  const enc = encodeFastImperialQuery(nextState, size, civ);
  const next = new URLSearchParams(currentSp);
  for (const key of changedKeys) {
    const val = enc[key];
    next.delete(key);
    if (val !== undefined) next.set(key, val);
  }
  return next;
}

/** 仅更新直帝文明（绝不写入 opp，也绝不误清未修复的原始非法或退役参数）。 */
export function patchFastImperialCiv(
  currentSp: URLSearchParams,
  nextCivEn: string,
  core: Core,
  trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const next = new URLSearchParams(currentSp);
  const removedLabels: string[] = [];
  next.set('civ', nextCivEn);
  const access = getFastImperialAccess(core, trees, nextCivEn);
  if (next.getAll('gsu').length === 1 && next.get('gsu') === '1709' && !access.hasBombard) {
    next.delete('gsu');
    removedLabels.push('榴弹炮（切回手推炮）');
  }
  if (next.getAll('se').length === 1 && next.get('se') === '1' && !access.hasSe) {
    next.delete('se');
    removedLabels.push('攻城技师');
  }
  if (next.getAll('gart').length === 1 && next.get('gart') === '1' && !access.hasArtillery) {
    next.delete('gart');
    removedLabels.push('火炮术');
  }
  if (nextCivEn !== 'Bohemians' && next.getAll('pre').length === 1) {
    const preRaw = next.get('pre');
    if (preRaw === '0' || preRaw === '1') {
      next.delete('pre');
      removedLabels.push('升帝途中预攒');
    }
  }
  return { nextSp: next, removedLabels };
}

/** 仅更新对局规模并在切回 1v1/2v2 时清理合法的团战位置 drole（保留未修复的原始非法参数）。 */
export function patchFastImperialSize(
  currentSp: URLSearchParams,
  nextSize: MapMatchSize,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const next = new URLSearchParams(currentSp);
  const removedLabels: string[] = [];
  if (nextSize === '1v1') next.delete('size');
  else next.set('size', nextSize);
  if ((nextSize === '1v1' || nextSize === '2v2') && next.getAll('drole').length === 1) {
    const raw = next.get('drole');
    if (raw === 'flank' || raw === 'pocket') {
      next.delete('drole');
      removedLabels.push('团战位置');
    }
  }
  return { nextSp: next, removedLabels };
}
