/**
 * 沙盘 A/B 实验 URL 编解码（mode=ab&v=1 + 18 个增量 b_* + 未来扩展键无损透传，issue 1953 · Rule 4 冻结契约）。
 * 零 React 依赖，可独立单测。
 */
import { civByEn } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { getMapPhysicalModel } from '../../../data/mapModels';
import type { HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import {
  cloneHarassmentEvents,
  decodeHarassmentAbOverride,
  decodeHarassmentParam,
  encodeHarassmentParam,
  extractMapGoldRelocateDefaults,
} from '../../../domain/buildHarassment';
import { resolveBuildMapEnv } from '../../../domain/buildMapEnv';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import { sharePageUrl } from '../../../domain/sharePage';
import {
  cloneCustomBuildDraft,
  customBuildShareUrl,
  decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery,
  type CustomBuildDraft,
  type CustomBuildRulesFor,
} from './customBuildCodec';
import { supportsMapHerdChoice } from './customBuildHerdCodec';
import { reconcileDraftForCivAge, type CustomPlannerDataContext } from './customBuildCatalog';
import {
  SANDBOX_AB_B_KEYS,
  SANDBOX_FUTURE_EXTENSION_KEYS,
  type SandboxAbState,
  type SandboxCustomSide,
  type SandboxPresetSide,
  type SandboxSideConfig,
} from './sandboxAbTypes';

export { SANDBOX_AB_B_KEYS, SANDBOX_FUTURE_EXTENSION_KEYS };

export interface SandboxAbDecodeResult {
  readonly state: SandboxAbState;
  readonly notices: readonly string[];
  readonly hasExplicitPayload: boolean;
  readonly versionFallback: boolean;
}

const DEFAULT_PRESET_BO_ID = 'fast-castle-boom';
const CUSTOM_ONLY_KEYS = ['herd', 'age', 'bld', 'tech', 'loom', 'prod', 'ft', 'mkt', 'maint', 'deer', 'ov', 'hz'] as const;
const SHARED_ENV_KEYS = ['civ', 'map', 'tier', 'dist', 'house', 'ev'] as const;
const ALL_CUSTOM_DIFF_KEYS = [
  'civ',
  'map',
  'tier',
  'herd',
  'age',
  'bld',
  'tech',
  'loom',
  'prod',
  'ft',
  'mkt',
  'maint',
  'deer',
  'dist',
  'house',
  'ov',
  'ev',
  'hz',
] as const;

const FUTURE_KEY_SET: ReadonlySet<string> = new Set(SANDBOX_FUTURE_EXTENSION_KEYS);
const AB_RESERVED: ReadonlySet<string> = new Set<string>([
  'mode',
  'v',
  'bo',
  'civ',
  'map',
  'tier',
  'herd',
  'age',
  'bld',
  'tech',
  'loom',
  'prod',
  'ft',
  'mkt',
  'maint',
  'deer',
  'dist',
  'house',
  'step',
  'ov',
  'ev',
  'hz',
  ...SANDBOX_AB_B_KEYS,
]);

const DEFAULT_RESET_TOKEN: Readonly<Record<string, string>> = {
  civ: 'Generic',
  map: 'generic',
  tier: 'typical',
  herd: 'sheep',
  age: '3',
  bld: 'none',
  tech: '202',
  loom: 'dark',
  prod: '83:109:1',
  ft: 'none',
  mkt: 'none',
  maint: '1',
  deer: '0',
  dist: '4',
  house: '1',
  ov: 'none',
  hz: '0',
};

const uniqPush = (list: string[], msg: string) => {
  if (!list.includes(msg)) list.push(msg);
};

function presetParamMap(side: SandboxPresetSide): Map<string, string | null> {
  const m = new Map<string, string | null>();
  m.set('bo', side.boId);
  m.set('civ', side.civ !== 'Generic' ? side.civ : null);
  m.set('map', side.mapId);
  m.set('tier', side.mapId && side.tier !== 'typical' ? side.tier : null);
  m.set('dist', side.dist !== 4 ? String(side.dist) : null);
  m.set('house', !side.house ? '0' : null);
  const ev = encodeHarassmentParam(side.harassmentEvents);
  m.set('ev', ev || null);
  return m;
}

function customParamMap(draft: CustomBuildDraft): Map<string, string | null> {
  const sp = new URLSearchParams(encodeCustomBuildQuery({ ...draft, step: null }, { generated: false, includeMode: false }));
  const m = new Map<string, string | null>();
  for (const key of ALL_CUSTOM_DIFF_KEYS) {
    m.set(key, sp.has(key) ? sp.get(key)! : null);
  }
  return m;
}

const DEFAULT_CUSTOM_MAP = customParamMap(DEFAULT_CUSTOM_BUILD_DRAFT);

function encodeDiffField(sp: URLSearchParams, key: string, valA: string | null, valB: string | null): void {
  if (valA === valB) return;
  if (key === 'ev') {
    sp.set('b_ev', valB ?? '');
    return;
  }
  if (key === 'tech') {
    if (valB === null) sp.set('b_tech', '202');
    else if (valB === '') sp.set('b_tech', 'none');
    else sp.set('b_tech', valB);
    return;
  }
  if (valB === null) {
    sp.set(`b_${key}`, DEFAULT_RESET_TOKEN[key] ?? 'none');
    return;
  }
  sp.set(`b_${key}`, valB);
}

/** 编码整组 A/B 实验为固定键序查询串（含 mode=ab&v=1 与最小增量 b_*）。 */
export function encodeSandboxAbQuery(state: SandboxAbState): string {
  const sp = new URLSearchParams();
  sp.set('mode', 'ab');
  sp.set('v', '1');

  const { sideA, sideB } = state;
  if (sideA.kind === 'preset') {
    sp.set('bo', sideA.boId);
    if (sideA.civ !== 'Generic') sp.set('civ', sideA.civ);
    if (sideA.mapId) {
      sp.set('map', sideA.mapId);
      if (sideA.tier !== 'typical') sp.set('tier', sideA.tier);
    }
    if (sideA.dist !== 4) sp.set('dist', String(sideA.dist));
    if (!sideA.house) sp.set('house', '0');
    const evA = encodeHarassmentParam(sideA.harassmentEvents);
    if (evA) sp.set('ev', evA);
  } else {
    const aSp = new URLSearchParams(encodeCustomBuildQuery({ ...sideA.draft, step: null }, { generated: false, includeMode: false }));
    for (const [k, v] of aSp.entries()) sp.set(k, v);
  }

  if (sideA.kind === 'preset' && sideB.kind === 'preset') {
    const mapA = presetParamMap(sideA);
    const mapB = presetParamMap(sideB);
    if (sideB.boId !== sideA.boId) sp.set('b_bo', sideB.boId);
    encodeDiffField(sp, 'civ', mapA.get('civ') ?? null, mapB.get('civ') ?? null);
    encodeDiffField(sp, 'map', mapA.get('map') ?? null, mapB.get('map') ?? null);
    if (sideB.mapId !== null) encodeDiffField(sp, 'tier', mapA.get('tier') ?? null, mapB.get('tier') ?? null);
    encodeDiffField(sp, 'dist', mapA.get('dist') ?? null, mapB.get('dist') ?? null);
    encodeDiffField(sp, 'house', mapA.get('house') ?? null, mapB.get('house') ?? null);
    encodeDiffField(sp, 'ev', mapA.get('ev') ?? null, mapB.get('ev') ?? null);
  } else if (sideA.kind === 'custom' && sideB.kind === 'custom') {
    const mapA = customParamMap(sideA.draft);
    const mapB = customParamMap(sideB.draft);
    for (const key of ALL_CUSTOM_DIFF_KEYS) {
      if (key === 'tier' && sideB.draft.mapId === null) continue;
      if (key === 'herd' && !supportsMapHerdChoice(sideB.draft.mapId)) continue;
      encodeDiffField(sp, key, mapA.get(key) ?? null, mapB.get(key) ?? null);
    }
  } else if (sideA.kind === 'preset' && sideB.kind === 'custom') {
    sp.set('b_kind', 'custom');
    const mapA = presetParamMap(sideA);
    const mapB = customParamMap(sideB.draft);
    for (const key of SHARED_ENV_KEYS) {
      if (key === 'tier' && sideB.draft.mapId === null) continue;
      encodeDiffField(sp, key, mapA.get(key) ?? null, mapB.get(key) ?? null);
    }
    for (const key of CUSTOM_ONLY_KEYS) {
      if (key === 'herd' && !supportsMapHerdChoice(sideB.draft.mapId)) continue;
      encodeDiffField(sp, key, DEFAULT_CUSTOM_MAP.get(key) ?? null, mapB.get(key) ?? null);
    }
  } else if (sideA.kind === 'custom' && sideB.kind === 'preset') {
    sp.set('b_kind', 'preset');
    sp.set('b_bo', sideB.boId);
    const mapA = customParamMap(sideA.draft);
    const mapB = presetParamMap(sideB);
    for (const key of SHARED_ENV_KEYS) {
      if (key === 'tier' && sideB.mapId === null) continue;
      encodeDiffField(sp, key, mapA.get(key) ?? null, mapB.get(key) ?? null);
    }
  }

  for (const [key, value] of state.preservedFutureParams) {
    if (FUTURE_KEY_SET.has(key)) sp.append(key, value);
  }
  for (const [key, value] of state.unknownParams) {
    if (!AB_RESERVED.has(key) && !FUTURE_KEY_SET.has(key)) sp.append(key, value);
  }
  return sp.toString();
}

function intInRange(raw: string | null, min: number, max: number): number | null {
  if (raw === null || !/^-?\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

function decodePresetFromSp(sp: URLSearchParams, fallbackBoId: string, notices: string[], prefix: '' | 'b_', base?: SandboxPresetSide): SandboxPresetSide {
  const get = (k: string) => sp.get(`${prefix}${k}`);
  const has = (k: string) => sp.has(`${prefix}${k}`);

  let boId = base?.boId ?? fallbackBoId;
  const rawBo = get('bo');
  if (rawBo !== null) {
    if (buildOrders.some((b) => b.id === rawBo)) boId = rawBo;
    else {
      uniqPush(notices, `预置场景「${rawBo}」无效，已回落为「${buildOrders.find((b) => b.id === boId)?.name.zh ?? boId}」。`);
    }
  }

  let civ = base?.civ ?? 'Generic';
  if (has('civ')) {
    const rawCiv = (get('civ') ?? '').trim();
    if (!rawCiv || rawCiv === 'Generic') civ = 'Generic';
    else if (civByEn(rawCiv)) civ = civByEn(rawCiv)!.en;
    else {
      uniqPush(notices, `未知文明「${rawCiv}」，已回落为通用文明。`);
      civ = 'Generic';
    }
  }

  let mapId: string | null = base?.mapId ?? null;
  let tier: DistanceTier = base?.tier ?? 'typical';
  if (has('map') || has('tier')) {
    const rawMap = has('map') ? (get('map') ?? '').trim() : mapId;
    const effectiveRawMap = rawMap === '' || rawMap === 'generic' ? null : rawMap;
    const rawTier = has('tier') ? get('tier') : effectiveRawMap === mapId ? tier : null;
    const env = resolveBuildMapEnv(effectiveRawMap, rawTier);
    if (env.notice && effectiveRawMap !== null) uniqPush(notices, env.notice);
    mapId = env.mapId;
    tier = env.mapId ? env.tier : 'typical';
  }

  let dist = base?.dist ?? 4;
  if (has('dist')) {
    const parsed = intInRange(get('dist'), 1, 10);
    if (parsed !== null) dist = parsed;
    else {
      uniqPush(notices, '走路距离越界，已回落为中 4 格。');
      dist = 4;
    }
  }

  let house = base?.house ?? true;
  if (has('house')) {
    const rawHouse = get('house');
    house = rawHouse !== '0';
  }

  const mapModel = mapId ? getMapPhysicalModel(mapId) : null;
  const supportsThirdGold = extractMapGoldRelocateDefaults(mapModel, tier)?.thirdGoldToTcTiles != null;
  let harassmentEvents: HarassmentEvent[] = cloneHarassmentEvents(base?.harassmentEvents);
  if (has('ev')) {
    const dec =
      prefix === 'b_'
        ? decodeHarassmentAbOverride(get('ev'), base?.harassmentEvents ?? [], { supportsThirdGold })
        : decodeHarassmentParam(get('ev'), { supportsThirdGold });
    for (const n of dec.notices) uniqPush(notices, n);
    harassmentEvents = dec.events;
  }

  return {
    kind: 'preset',
    boId,
    civ,
    mapId,
    tier,
    dist,
    house,
    ...(harassmentEvents.length > 0 ? { harassmentEvents } : {}),
  };
}

function applyBOverridesToCustomSp(baseSp: URLSearchParams, srcSp: URLSearchParams): URLSearchParams {
  const bSp = new URLSearchParams(baseSp);
  const clearKeys = ['bo', 'mode', 'v', ...SANDBOX_AB_B_KEYS];
  for (const k of clearKeys) bSp.delete(k);

  if (srcSp.has('b_civ')) {
    const v = (srcSp.get('b_civ') ?? '').trim();
    if (!v || v === 'Generic') bSp.delete('civ');
    else bSp.set('civ', v);
  }
  if (srcSp.has('b_map')) {
    const v = (srcSp.get('b_map') ?? '').trim();
    if (!v || v === 'generic') {
      bSp.delete('map');
      bSp.delete('tier');
      bSp.delete('herd');
    } else {
      bSp.set('map', v);
      if (!supportsMapHerdChoice(v)) bSp.delete('herd');
    }
  }
  if (srcSp.has('b_tier')) {
    const v = (srcSp.get('b_tier') ?? '').trim();
    if (bSp.has('map')) {
      if (!v || v === 'typical') bSp.delete('tier');
      else bSp.set('tier', v);
    }
  }
  if (srcSp.has('b_herd')) {
    const v = (srcSp.get('b_herd') ?? '').trim();
    if (!v || v === 'sheep') bSp.delete('herd');
    else bSp.set('herd', v);
  }
  if (srcSp.has('b_age')) {
    const v = (srcSp.get('b_age') ?? '').trim();
    if (v) bSp.set('age', v);
    else bSp.delete('age');
  }
  if (srcSp.has('b_bld')) {
    const v = (srcSp.get('b_bld') ?? '').trim();
    if (!v || v === 'none') bSp.delete('bld');
    else bSp.set('bld', v);
  }
  if (srcSp.has('b_tech')) {
    const v = (srcSp.get('b_tech') ?? '').trim();
    if (!v || v === 'none') bSp.set('tech', '');
    else bSp.set('tech', v);
  }
  if (srcSp.has('b_loom')) {
    const v = (srcSp.get('b_loom') ?? '').trim();
    if (v === 'none' || v === '0') bSp.set('loom', '0');
    else if (v) bSp.set('loom', v);
    else bSp.delete('loom');
  }
  if (srcSp.has('b_prod')) {
    const v = (srcSp.get('b_prod') ?? '').trim();
    if (v) bSp.set('prod', v);
    else bSp.delete('prod');
  }
  if (srcSp.has('b_ft')) {
    const v = (srcSp.get('b_ft') ?? '').trim();
    if (!v || v === 'none') bSp.delete('ft');
    else bSp.set('ft', v);
  }
  if (srcSp.has('b_mkt')) {
    const v = (srcSp.get('b_mkt') ?? '').trim();
    if (!v || v === 'none') bSp.delete('mkt');
    else bSp.set('mkt', v);
  }
  if (srcSp.has('b_maint')) {
    const v = (srcSp.get('b_maint') ?? '').trim();
    if (v === '1') bSp.delete('maint');
    else bSp.set('maint', v);
  }
  if (srcSp.has('b_deer')) {
    const v = (srcSp.get('b_deer') ?? '').trim();
    if (v === '0') bSp.delete('deer');
    else bSp.set('deer', v);
  }
  if (srcSp.has('b_dist')) {
    const v = (srcSp.get('b_dist') ?? '').trim();
    if (v) bSp.set('dist', v);
    else bSp.delete('dist');
  }
  if (srcSp.has('b_house')) {
    const v = (srcSp.get('b_house') ?? '').trim();
    if (v === '1') bSp.delete('house');
    else bSp.set('house', v);
  }
  if (srcSp.has('b_ov')) {
    const v = (srcSp.get('b_ov') ?? '').trim();
    if (!v || v === 'none') bSp.delete('ov');
    else bSp.set('ov', v);
  }
  if (srcSp.has('b_ev')) {
    const v = (srcSp.get('b_ev') ?? '').trim();
    if (!v || v === 'none') bSp.delete('ev');
    else bSp.set('ev', v);
  }
  if (srcSp.has('b_hz')) {
    const v = (srcSp.get('b_hz') ?? '').trim();
    if (!v || v === '0' || v.toLowerCase() === 'none') bSp.delete('hz');
    else bSp.set('hz', v);
  }
  return bSp;
}

/** 解码 mode=ab 查询串为 SandboxAbState；保留 tc/b_tc 与未知参数。 */
export function decodeSandboxAbQuery(sp: URLSearchParams, rulesFor: CustomBuildRulesFor, ctx: CustomPlannerDataContext): SandboxAbDecodeResult {
  const notices: string[] = [];
  const preservedFutureParams: [string, string][] = [];
  const unknownParams: [string, string][] = [];
  for (const [key, value] of sp.entries()) {
    if (FUTURE_KEY_SET.has(key)) preservedFutureParams.push([key, value]);
    else if (!AB_RESERVED.has(key)) unknownParams.push([key, value]);
  }

  const rawVersion = sp.get('v');
  const versionFallback = rawVersion !== null && (!/^\d+$/.test(rawVersion) || Number(rawVersion) !== 1);
  if (versionFallback) uniqPush(notices, '分享链接版本高于或不同于当前支持的 v1，已按 v1 尽力解析。');

  const hasBo = sp.has('bo');
  const hasAnyBKey = SANDBOX_AB_B_KEYS.some((k) => sp.has(k));
  const customKeysPresent = ['v', 'age', 'bld', 'tech', 'loom', 'prod', 'ft', 'mkt', 'maint', 'deer', 'ov', 'hz'].some((k) => sp.has(k));
  const hasExplicitPayload = hasBo || hasAnyBKey || customKeysPresent;

  // 若携带 bo，则 A 为 preset；否则若有自定义规划键（含 v=1），A 为 custom；纯冷开无载荷退 preset 默认
  const sideAIsPreset = hasBo || (!customKeysPresent && !hasAnyBKey);
  let sideA: SandboxSideConfig;
  let aCustomSp: URLSearchParams | null = null;

  if (sideAIsPreset) {
    sideA = decodePresetFromSp(sp, DEFAULT_PRESET_BO_ID, notices, '');
  } else {
    const cleanA = new URLSearchParams(sp);
    cleanA.delete('v');
    for (const k of SANDBOX_AB_B_KEYS) cleanA.delete(k);
    const decodedA = decodeCustomBuildQuery(cleanA, rulesFor);
    const recA = reconcileDraftForCivAge(ctx, decodedA.draft);
    for (const n of [...decodedA.notices, ...recA.notices]) uniqPush(notices, n);
    sideA = { kind: 'custom', draft: { ...recA.draft, step: null } };
    aCustomSp = new URLSearchParams(encodeCustomBuildQuery(sideA.draft, { generated: false, includeMode: false }));
  }

  const rawBKind = sp.get('b_kind');
  const bKind: 'preset' | 'custom' = rawBKind === 'preset' ? 'preset' : rawBKind === 'custom' ? 'custom' : sideA.kind;

  let sideB: SandboxSideConfig;
  if (bKind === 'preset') {
    const basePreset: SandboxPresetSide =
      sideA.kind === 'preset'
        ? sideA
        : {
            kind: 'preset',
            boId: DEFAULT_PRESET_BO_ID,
            civ: sideA.draft.civ,
            mapId: sideA.draft.mapId,
            tier: sideA.draft.tier,
            dist: sideA.draft.dist,
            house: sideA.draft.house,
            ...(sideA.draft.harassmentEvents.length > 0 ? { harassmentEvents: cloneHarassmentEvents(sideA.draft.harassmentEvents) } : {}),
          };
    sideB = decodePresetFromSp(sp, basePreset.boId, notices, 'b_', basePreset);
  } else {
    let baseForB: URLSearchParams;
    if (sideA.kind === 'custom' && aCustomSp) {
      baseForB = aCustomSp;
    } else {
      const seedDraft = cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
      if (sideA.kind === 'preset') {
        seedDraft.civ = sideA.civ;
        seedDraft.mapId = sideA.mapId;
        seedDraft.tier = sideA.tier;
        seedDraft.dist = sideA.dist;
        seedDraft.house = sideA.house;
        seedDraft.harassmentEvents = cloneHarassmentEvents(sideA.harassmentEvents);
      }
      baseForB = new URLSearchParams(encodeCustomBuildQuery(seedDraft, { generated: false, includeMode: false }));
    }
    const bSp = applyBOverridesToCustomSp(baseForB, sp);
    const decodedB = decodeCustomBuildQuery(bSp, rulesFor);
    const recB = reconcileDraftForCivAge(ctx, decodedB.draft);
    for (const n of [...decodedB.notices, ...recB.notices]) uniqPush(notices, n);
    const customB: SandboxCustomSide = { kind: 'custom', draft: { ...recB.draft, step: null } };
    sideB = customB;
  }

  return {
    state: {
      sideA,
      sideB,
      lastChangedKey: null,
      preservedFutureParams,
      unknownParams,
    },
    notices,
    hasExplicitPayload,
    versionFallback,
  };
}

export function sandboxAbShareUrl(query: string, baseURI: string): string {
  const url = new URL('./', baseURI);
  url.hash = `#/sandbox?${query}`;
  return url.href;
}

export function sandboxSingleSideShareUrl(side: SandboxSideConfig, baseURI: string): string {
  if (side.kind === 'preset') {
    const sp = new URLSearchParams();
    sp.set('bo', side.boId);
    if (side.civ !== 'Generic') sp.set('civ', side.civ);
    if (side.mapId) {
      sp.set('map', side.mapId);
      if (side.tier !== 'typical') sp.set('tier', side.tier);
    }
    if (side.dist !== 4) sp.set('dist', String(side.dist));
    if (!side.house) sp.set('house', '0');
    const ev = encodeHarassmentParam(side.harassmentEvents);
    if (ev) sp.set('ev', ev);
    return sharePageUrl('/sandbox', sp.toString(), baseURI);
  }
  const query = encodeCustomBuildQuery({ ...side.draft, step: null }, { generated: true });
  return customBuildShareUrl(query, baseURI);
}
