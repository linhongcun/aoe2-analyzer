/** 沙盘方案对比 URL 编解码（mode=ab&v=1 + 18 个增量 b_* + 未来扩展键无损透传 + 旧经典参数优雅降级，issue 1953 / issue 2005 / issue 2012）。 */
import { resolveBuildMapEnv } from '../../../domain/buildMapEnv';
import { appendExtraParams, hashRouteUrl, partitionExtraParams, pushUnique } from '../../../shared/utils/queryCodec';
import {
  decodeCustomBuildQuery,
  encodeCustomBuildQuery,
  type CustomBuildDraft,
  type CustomBuildRulesFor,
} from './customBuildCodec';
import { supportsMapHerdChoice } from './customBuildHerdCodec';
import { reconcileDraftForCivAge, type CustomPlannerDataContext } from './customBuildCatalog';
import {
  SANDBOX_AB_B_KEYS,
  SANDBOX_FUTURE_EXTENSION_KEYS,
  SANDBOX_LEGACY_CLASSIC_KEYS,
  type SandboxAbState,
  type SandboxCustomSide,
} from './sandboxAbTypes';

interface SandboxAbDecodeResult {
  readonly state: SandboxAbState;
  readonly notices: readonly string[];
  readonly hasExplicitPayload: boolean;
  readonly versionFallback: boolean;
  readonly shouldCleanUrl: boolean;
}

const ALL_CUSTOM_DIFF_KEYS = ['civ', 'map', 'tier', 'herd', 'age', 'bld', 'tech', 'loom', 'prod', 'ft', 'mkt', 'maint', 'deer', 'dist', 'house', 'ov', 'ev', 'hz'] as const;
const FUTURE_KEY_SET: ReadonlySet<string> = new Set(SANDBOX_FUTURE_EXTENSION_KEYS);
const AB_RESERVED: ReadonlySet<string> = new Set<string>([
  'mode',
  'v',
  'step',
  ...ALL_CUSTOM_DIFF_KEYS,
  ...SANDBOX_AB_B_KEYS,
  ...SANDBOX_LEGACY_CLASSIC_KEYS,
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

function customParamMap(draft: CustomBuildDraft): Map<string, string | null> {
  const sp = new URLSearchParams(encodeCustomBuildQuery({ ...draft, step: null }, { generated: false, includeMode: false }));
  return new Map(ALL_CUSTOM_DIFF_KEYS.map((k) => [k, sp.has(k) ? sp.get(k)! : null]));
}

function encodeDiffField(sp: URLSearchParams, key: string, valA: string | null, valB: string | null): void {
  if (valA === valB) return;
  if (key === 'ev') sp.set('b_ev', valB ?? '');
  else if (key === 'tech') sp.set('b_tech', valB === null ? '202' : valB === '' ? 'none' : valB);
  else sp.set(`b_${key}`, valB ?? DEFAULT_RESET_TOKEN[key] ?? 'none');
}

export function encodeSandboxAbQuery(state: SandboxAbState): string {
  const sp = new URLSearchParams({ mode: 'ab', v: '1' });
  const { sideA, sideB } = state;
  for (const [k, v] of new URLSearchParams(encodeCustomBuildQuery({ ...sideA.draft, step: null }, { generated: false, includeMode: false }))) {
    sp.set(k, v);
  }

  const mapA = customParamMap(sideA.draft);
  const mapB = customParamMap(sideB.draft);
  for (const k of ALL_CUSTOM_DIFF_KEYS) {
    if ((k === 'tier' && sideB.draft.mapId === null) || (k === 'herd' && !supportsMapHerdChoice(sideB.draft.mapId))) continue;
    encodeDiffField(sp, k, mapA.get(k) ?? null, mapB.get(k) ?? null);
  }

  appendExtraParams(sp, state.preservedFutureParams, state.unknownParams, AB_RESERVED, FUTURE_KEY_SET);
  return sp.toString();
}

const B_CLEAR_TOKENS: Readonly<Record<string, readonly string[]>> = {
  civ: ['', 'Generic'],
  herd: ['', 'sheep'],
  age: [''],
  bld: ['', 'none'],
  prod: [''],
  ft: ['', 'none'],
  mkt: ['', 'none'],
  maint: ['1'],
  deer: ['0'],
  dist: [''],
  house: ['1'],
  ov: ['', 'none'],
  ev: ['', 'none'],
};

function applyBOverridesToCustomSp(baseSp: URLSearchParams, srcSp: URLSearchParams): URLSearchParams {
  const bSp = new URLSearchParams(baseSp);
  for (const k of ['mode', 'v', ...SANDBOX_AB_B_KEYS, ...SANDBOX_LEGACY_CLASSIC_KEYS]) bSp.delete(k);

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

  const hasLegacyClassicPreset = sp.has('bo') || sp.has('b_bo') || sp.get('b_kind') === 'preset';
  if (hasLegacyClassicPreset) {
    pushUnique(notices, '经典开局预设已下线，已保留双方环境参数并转为自由推演对比。');
  }

  const hasAnyBKey = SANDBOX_AB_B_KEYS.some((k) => sp.has(k));
  const hasAPayloadKey = ['v', ...ALL_CUSTOM_DIFF_KEYS].some((k) => sp.has(k));
  const hasExplicitPayload = hasLegacyClassicPreset || hasAnyBKey || hasAPayloadKey;

  // A/B 地图环境提示传播：先规范化 B 侧 generic 与条件 b_tier，再统一调用 resolveBuildMapEnv
  const mapEnvA = resolveBuildMapEnv(sp.get('map'), sp.get('tier'));
  if (mapEnvA.notice) pushUnique(notices, mapEnvA.notice);

  let mapEnvBShouldClean = false;
  if (sp.has('b_map') || sp.has('b_tier')) {
    const rawBMap = sp.has('b_map') ? (sp.get('b_map') ?? '').trim() : mapEnvA.mapId;
    const effBMap = !rawBMap || rawBMap === 'generic' ? null : rawBMap;
    const rawBTier = sp.has('b_tier')
      ? (sp.get('b_tier') ?? '').trim()
      : effBMap !== null && effBMap === mapEnvA.mapId
        ? mapEnvA.tier
        : null;
    const mapEnvB = resolveBuildMapEnv(effBMap, rawBTier);
    if (mapEnvB.notice) pushUnique(notices, mapEnvB.notice);
    mapEnvBShouldClean = mapEnvB.shouldCleanUrl;
  }

  const cleanA = new URLSearchParams(sp);
  cleanA.delete('v');
  for (const k of SANDBOX_AB_B_KEYS) cleanA.delete(k);
  for (const k of SANDBOX_LEGACY_CLASSIC_KEYS) cleanA.delete(k);
  const decodedA = decodeCustomBuildQuery(cleanA, rulesFor);
  const recA = reconcileDraftForCivAge(ctx, decodedA.draft);
  for (const n of [...decodedA.notices, ...recA.notices]) pushUnique(notices, n);
  const sideA: SandboxCustomSide = { kind: 'custom', draft: { ...recA.draft, step: null } };

  const baseForB = new URLSearchParams(encodeCustomBuildQuery(sideA.draft, { generated: false, includeMode: false }));
  const decodedB = decodeCustomBuildQuery(applyBOverridesToCustomSp(baseForB, sp), rulesFor);
  const recB = reconcileDraftForCivAge(ctx, decodedB.draft);
  for (const n of [...decodedB.notices, ...recB.notices]) pushUnique(notices, n);
  const sideB: SandboxCustomSide = { kind: 'custom', draft: { ...recB.draft, step: null } };

  const shouldCleanUrl =
    notices.length > 0 ||
    sp.has('bo') ||
    sp.has('b_bo') ||
    sp.has('b_kind') ||
    sp.has('view') ||
    sp.has('var') ||
    mapEnvA.shouldCleanUrl ||
    mapEnvBShouldClean;

  return { state: { sideA, sideB, preservedFutureParams, unknownParams }, notices, hasExplicitPayload, versionFallback, shouldCleanUrl };
}

export const sandboxAbShareUrl = (query: string, baseURI: string): string => hashRouteUrl('/sandbox', query, baseURI);
