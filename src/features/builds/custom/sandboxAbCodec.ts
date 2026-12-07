/** 沙盘 A/B 实验 URL 编解码（mode=ab&v=1 + 18 个增量 b_* + 未来扩展键无损透传，issue 1953）。 */
import { civByEn } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { getMapPhysicalModel } from '../../../data/mapModels';
import type { HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import {
  cloneHarassmentEvents, decodeHarassmentAbOverride, decodeHarassmentParam, encodeHarassmentParam, extractMapGoldRelocateDefaults,
} from '../../../domain/buildHarassment';
import { resolveBuildMapEnv } from '../../../domain/buildMapEnv';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import { sharePageUrl } from '../../../domain/sharePage';
import { appendExtraParams, hashRouteUrl, parseIntInRange, partitionExtraParams, pushUnique, setIfNotDefault } from '../../../shared/utils/queryCodec';
import {
  cloneCustomBuildDraft, customBuildShareUrl, decodeCustomBuildQuery, DEFAULT_CUSTOM_BUILD_DRAFT, encodeCustomBuildQuery,
  type CustomBuildDraft, type CustomBuildRulesFor,
} from './customBuildCodec';
import { supportsMapHerdChoice } from './customBuildHerdCodec';
import { reconcileDraftForCivAge, type CustomPlannerDataContext } from './customBuildCatalog';
import {
  SANDBOX_AB_B_KEYS, SANDBOX_FUTURE_EXTENSION_KEYS,
  type SandboxAbState, type SandboxCustomSide, type SandboxPresetSide, type SandboxSideConfig,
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
const ALL_CUSTOM_DIFF_KEYS = ['civ', 'map', 'tier', 'herd', 'age', 'bld', 'tech', 'loom', 'prod', 'ft', 'mkt', 'maint', 'deer', 'dist', 'house', 'ov', 'ev', 'hz'] as const;
const FUTURE_KEY_SET: ReadonlySet<string> = new Set(SANDBOX_FUTURE_EXTENSION_KEYS);
const AB_RESERVED: ReadonlySet<string> = new Set<string>(['mode', 'v', 'bo', 'step', ...ALL_CUSTOM_DIFF_KEYS, ...SANDBOX_AB_B_KEYS]);

const DEFAULT_RESET_TOKEN: Readonly<Record<string, string>> = {
  civ: 'Generic', map: 'generic', tier: 'typical', herd: 'sheep', age: '3', bld: 'none', tech: '202', loom: 'dark',
  prod: '83:109:1', ft: 'none', mkt: 'none', maint: '1', deer: '0', dist: '4', house: '1', ov: 'none', hz: '0',
};

function writePresetParams(sp: URLSearchParams, side: SandboxPresetSide): void {
  sp.set('bo', side.boId);
  setIfNotDefault(sp, 'civ', side.civ, 'Generic');
  if (side.mapId) {
    sp.set('map', side.mapId);
    setIfNotDefault(sp, 'tier', side.tier, 'typical');
  }
  setIfNotDefault(sp, 'dist', side.dist, 4);
  if (!side.house) sp.set('house', '0');
  setIfNotDefault(sp, 'ev', encodeHarassmentParam(side.harassmentEvents));
}

function presetParamMap(side: SandboxPresetSide): Map<string, string | null> {
  const sp = new URLSearchParams();
  writePresetParams(sp, side);
  return new Map(['bo', ...SHARED_ENV_KEYS].map((k) => [k, sp.get(k)]));
}

function customParamMap(draft: CustomBuildDraft): Map<string, string | null> {
  const sp = new URLSearchParams(encodeCustomBuildQuery({ ...draft, step: null }, { generated: false, includeMode: false }));
  return new Map(ALL_CUSTOM_DIFF_KEYS.map((k) => [k, sp.has(k) ? sp.get(k)! : null]));
}

const DEFAULT_CUSTOM_MAP = customParamMap(DEFAULT_CUSTOM_BUILD_DRAFT);

function encodeDiffField(sp: URLSearchParams, key: string, valA: string | null, valB: string | null): void {
  if (valA === valB) return;
  if (key === 'ev') sp.set('b_ev', valB ?? '');
  else if (key === 'tech') sp.set('b_tech', valB === null ? '202' : valB === '' ? 'none' : valB);
  else sp.set(`b_${key}`, valB ?? DEFAULT_RESET_TOKEN[key] ?? 'none');
}

export function encodeSandboxAbQuery(state: SandboxAbState): string {
  const sp = new URLSearchParams({ mode: 'ab', v: '1' });
  const { sideA, sideB } = state;
  if (sideA.kind === 'preset') writePresetParams(sp, sideA);
  else for (const [k, v] of new URLSearchParams(encodeCustomBuildQuery({ ...sideA.draft, step: null }, { generated: false, includeMode: false }))) sp.set(k, v);

  const mapA = sideA.kind === 'preset' ? presetParamMap(sideA) : customParamMap(sideA.draft);
  const mapB = sideB.kind === 'preset' ? presetParamMap(sideB) : customParamMap(sideB.draft);

  if (sideA.kind === 'preset' && sideB.kind === 'preset') {
    if (sideB.boId !== sideA.boId) sp.set('b_bo', sideB.boId);
    for (const k of SHARED_ENV_KEYS) if (k !== 'tier' || sideB.mapId !== null) encodeDiffField(sp, k, mapA.get(k) ?? null, mapB.get(k) ?? null);
  } else if (sideA.kind === 'custom' && sideB.kind === 'custom') {
    for (const k of ALL_CUSTOM_DIFF_KEYS) {
      if ((k === 'tier' && sideB.draft.mapId === null) || (k === 'herd' && !supportsMapHerdChoice(sideB.draft.mapId))) continue;
      encodeDiffField(sp, k, mapA.get(k) ?? null, mapB.get(k) ?? null);
    }
  } else if (sideA.kind === 'preset' && sideB.kind === 'custom') {
    sp.set('b_kind', 'custom');
    for (const k of SHARED_ENV_KEYS) if (k !== 'tier' || sideB.draft.mapId !== null) encodeDiffField(sp, k, mapA.get(k) ?? null, mapB.get(k) ?? null);
    for (const k of CUSTOM_ONLY_KEYS) if (k !== 'herd' || supportsMapHerdChoice(sideB.draft.mapId)) encodeDiffField(sp, k, DEFAULT_CUSTOM_MAP.get(k) ?? null, mapB.get(k) ?? null);
  } else if (sideA.kind === 'custom' && sideB.kind === 'preset') {
    sp.set('b_kind', 'preset');
    sp.set('b_bo', sideB.boId);
    for (const k of SHARED_ENV_KEYS) if (k !== 'tier' || sideB.mapId !== null) encodeDiffField(sp, k, mapA.get(k) ?? null, mapB.get(k) ?? null);
  }

  appendExtraParams(sp, state.preservedFutureParams, state.unknownParams, AB_RESERVED, FUTURE_KEY_SET);
  return sp.toString();
}

function decodePresetFromSp(sp: URLSearchParams, fallbackBoId: string, notices: string[], prefix: '' | 'b_', base?: SandboxPresetSide): SandboxPresetSide {
  const get = (k: string) => sp.get(`${prefix}${k}`);
  const has = (k: string) => sp.has(`${prefix}${k}`);

  let boId = base?.boId ?? fallbackBoId;
  const rawBo = get('bo');
  if (rawBo !== null) {
    if (buildOrders.some((b) => b.id === rawBo)) boId = rawBo;
    else pushUnique(notices, `预置场景「${rawBo}」无效，已回落为「${buildOrders.find((b) => b.id === boId)?.name.zh ?? boId}」。`);
  }

  let civ = base?.civ ?? 'Generic';
  if (has('civ')) {
    const rawCiv = (get('civ') ?? '').trim();
    if (!rawCiv || rawCiv === 'Generic') civ = 'Generic';
    else if (civByEn(rawCiv)) civ = civByEn(rawCiv)!.en;
    else { pushUnique(notices, `未知文明「${rawCiv}」，已回落为通用文明。`); civ = 'Generic'; }
  }

  let mapId: string | null = base?.mapId ?? null;
  let tier: DistanceTier = base?.tier ?? 'typical';
  if (has('map') || has('tier')) {
    const rawMap = has('map') ? (get('map') ?? '').trim() : mapId;
    const eff = rawMap === '' || rawMap === 'generic' ? null : rawMap;
    const env = resolveBuildMapEnv(eff, has('tier') ? get('tier') : eff === mapId ? tier : null);
    if (env.notice && eff !== null) pushUnique(notices, env.notice);
    mapId = env.mapId;
    tier = env.mapId ? env.tier : 'typical';
  }

  let dist = base?.dist ?? 4;
  if (has('dist')) {
    const parsed = parseIntInRange(get('dist'), 1, 10);
    if (parsed !== null) dist = parsed;
    else { pushUnique(notices, '走路距离越界，已回落为中 4 格。'); dist = 4; }
  }

  const house = has('house') ? get('house') !== '0' : (base?.house ?? true);
  const supportsThirdGold = extractMapGoldRelocateDefaults(mapId ? getMapPhysicalModel(mapId) : null, tier)?.thirdGoldToTcTiles != null;
  let harassmentEvents: HarassmentEvent[] = cloneHarassmentEvents(base?.harassmentEvents);
  if (has('ev')) {
    const dec = prefix === 'b_' ? decodeHarassmentAbOverride(get('ev'), base?.harassmentEvents ?? [], { supportsThirdGold }) : decodeHarassmentParam(get('ev'), { supportsThirdGold });
    for (const n of dec.notices) pushUnique(notices, n);
    harassmentEvents = dec.events;
  }

  return { kind: 'preset', boId, civ, mapId, tier, dist, house, ...(harassmentEvents.length > 0 ? { harassmentEvents } : {}) };
}

const B_CLEAR_TOKENS: Readonly<Record<string, readonly string[]>> = {
  civ: ['', 'Generic'], herd: ['', 'sheep'], age: [''], bld: ['', 'none'], prod: [''], ft: ['', 'none'],
  mkt: ['', 'none'], maint: ['1'], deer: ['0'], dist: [''], house: ['1'], ov: ['', 'none'], ev: ['', 'none'],
};

function applyBOverridesToCustomSp(baseSp: URLSearchParams, srcSp: URLSearchParams): URLSearchParams {
  const bSp = new URLSearchParams(baseSp);
  for (const k of ['bo', 'mode', 'v', ...SANDBOX_AB_B_KEYS]) bSp.delete(k);

  if (srcSp.has('b_map')) {
    const v = (srcSp.get('b_map') ?? '').trim();
    if (!v || v === 'generic') { bSp.delete('map'); bSp.delete('tier'); bSp.delete('herd'); }
    else { bSp.set('map', v); if (!supportsMapHerdChoice(v)) bSp.delete('herd'); }
  }
  if (srcSp.has('b_tier') && bSp.has('map')) {
    const v = (srcSp.get('b_tier') ?? '').trim();
    if (!v || v === 'typical') bSp.delete('tier');
    else bSp.set('tier', v);
  }
  if (srcSp.has('b_tech')) {
    const v = (srcSp.get('b_tech') ?? '').trim();
    bSp.set('tech', !v || v === 'none' ? '' : v);
  }
  if (srcSp.has('b_loom')) {
    const v = (srcSp.get('b_loom') ?? '').trim();
    if (v === 'none' || v === '0') bSp.set('loom', '0');
    else if (v) bSp.set('loom', v);
    else bSp.delete('loom');
  }
  if (srcSp.has('b_hz')) {
    const v = (srcSp.get('b_hz') ?? '').trim();
    if (!v || v === '0' || v.toLowerCase() === 'none') bSp.delete('hz');
    else bSp.set('hz', v);
  }
  for (const [key, clears] of Object.entries(B_CLEAR_TOKENS)) {
    if (!srcSp.has(`b_${key}`)) continue;
    const v = (srcSp.get(`b_${key}`) ?? '').trim();
    if (clears.includes(v)) bSp.delete(key);
    else bSp.set(key, v);
  }
  return bSp;
}

export function decodeSandboxAbQuery(sp: URLSearchParams, rulesFor: CustomBuildRulesFor, ctx: CustomPlannerDataContext): SandboxAbDecodeResult {
  const notices: string[] = [];
  const { preservedFuture: preservedFutureParams, unknown: unknownParams } = partitionExtraParams(sp, AB_RESERVED, FUTURE_KEY_SET);

  const rawVersion = sp.get('v');
  const versionFallback = rawVersion !== null && (!/^\d+$/.test(rawVersion) || Number(rawVersion) !== 1);
  if (versionFallback) pushUnique(notices, '分享链接版本高于或不同于当前支持的 v1，已按 v1 尽力解析。');

  const hasBo = sp.has('bo');
  const hasAnyBKey = SANDBOX_AB_B_KEYS.some((k) => sp.has(k));
  const customKeysPresent = ['v', 'age', 'bld', 'tech', 'loom', 'prod', 'ft', 'mkt', 'maint', 'deer', 'ov', 'hz'].some((k) => sp.has(k));
  const hasExplicitPayload = hasBo || hasAnyBKey || customKeysPresent;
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
    for (const n of [...decodedA.notices, ...recA.notices]) pushUnique(notices, n);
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
            kind: 'preset', boId: DEFAULT_PRESET_BO_ID, civ: sideA.draft.civ, mapId: sideA.draft.mapId,
            tier: sideA.draft.tier, dist: sideA.draft.dist, house: sideA.draft.house,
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
        Object.assign(seedDraft, {
          civ: sideA.civ, mapId: sideA.mapId, tier: sideA.tier, dist: sideA.dist, house: sideA.house,
          harassmentEvents: cloneHarassmentEvents(sideA.harassmentEvents),
        });
      }
      baseForB = new URLSearchParams(encodeCustomBuildQuery(seedDraft, { generated: false, includeMode: false }));
    }
    const decodedB = decodeCustomBuildQuery(applyBOverridesToCustomSp(baseForB, sp), rulesFor);
    const recB = reconcileDraftForCivAge(ctx, decodedB.draft);
    for (const n of [...decodedB.notices, ...recB.notices]) pushUnique(notices, n);
    sideB = { kind: 'custom', draft: { ...recB.draft, step: null } } satisfies SandboxCustomSide;
  }

  return { state: { sideA, sideB, lastChangedKey: null, preservedFutureParams, unknownParams }, notices, hasExplicitPayload, versionFallback };
}

export const sandboxAbShareUrl = (query: string, baseURI: string): string => hashRouteUrl('/sandbox', query, baseURI);

export function sandboxSingleSideShareUrl(side: SandboxSideConfig, baseURI: string): string {
  if (side.kind === 'preset') {
    const sp = new URLSearchParams();
    writePresetParams(sp, side);
    return sharePageUrl('/sandbox', sp.toString(), baseURI);
  }
  return customBuildShareUrl(encodeCustomBuildQuery({ ...side.draft, step: null }, { generated: true }), baseURI);
}
