/**
 * 沙盘四张建模地图与 16 档能力 7 级优先级坏链状态机。
 * 零 features/maps 导入：回程与编码助手统一由 sandboxMapOrigin.ts 转出。
 */
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import { buildReturnToMapDetailHref } from '../../../domain/mapDetailHref';
import type { DistanceTier, MapMatchSize } from '../../../domain/mapModelTypes';
import { getDefaultMatchSizeForMap, isMapMatchSize } from '../../../domain/mapSpatial';
import { resolveSandboxMapCapability, type SandboxMapCapability, type SandboxMapOrigin } from '../../../domain/sandboxMapCapability';
import { SANDBOX_CUSTOM_TARGET_KEYS } from '../sandboxLegacyKeys';
import {
  buildInlineOriginFromRequest,
  parseOriginFromParams,
  parseTierOrNull,
  VALID_DISTANCE_TIERS,
  type ResolvedSandboxMapRequest,
  type SandboxMapRequestError,
} from './sandboxMapOrigin';

export * from './sandboxMapOrigin';

/** 地图与版本组 6 键重复检查；开局组 9 键（sv/sp/so_*）由 sandboxStartCodec.ts 独立校验并路由至 openingDecodeError。 */
const DUPLICATE_CHECK_KEYS = Object.freeze([
  'v',
  'map',
  'size',
  'tier',
  'herd',
  'trial',
] as const);

function makeError(
  kind: SandboxMapRequestError['kind'],
  headlineZh: string,
  detailZh: string,
  extra: Partial<SandboxMapRequestError> = {},
): SandboxMapRequestError {
  return {
    kind,
    headlineZh,
    requestLabelZh: null,
    detailZh,
    rawMap: null,
    rawSize: null,
    returnHref: null,
    canConvertTo1v1: false,
    convertTargetMapId: null,
    convertCtaLabelZh: null,
    convertDropsTier: false,
    ...extra,
  };
}

/**
 * 严格按 1 → 7 优先级求值沙盘地图与链接参数；一次只让最高优先级问题阻断主操作。
 * 阻断态一律返回 openingEffectiveMapId: null，绝不提前触发游牧预设预支首城补给。
 */
export function resolveSandboxMapRequest(
  sp: URLSearchParams,
  options: { readonly nomadPublicEnabled?: boolean } = {},
): ResolvedSandboxMapRequest {
  const genericCap = resolveSandboxMapCapability(null, null, options);
  const vAll = sp.getAll('v');
  const rawMap = sp.get('map')?.trim() || null;
  const rawSize = sp.get('size')?.trim() || null;
  const rawTier = sp.get('tier')?.trim() || null;
  const rawTrial = sp.get('trial')?.trim() || null;
  const explicitOrigin = parseOriginFromParams(sp);

  const fail = (
    error: SandboxMapRequestError,
    cap: SandboxMapCapability = genericCap,
    origin: SandboxMapOrigin | null = explicitOrigin,
    versionFallback = false,
  ): ResolvedSandboxMapRequest => ({
    mapId: null,
    matchSize: null,
    tier: 'typical',
    trialKind: null,
    capability: cap,
    openingEffectiveMapId: null,
    origin,
    error,
    versionFallback,
  });

  // 1. unsupported_version（单键非 1；双 v 键由第 2 级 duplicate_param 捕获）
  if (vAll.length === 1 && (!/^\d+$/.test(vAll[0]!) || Number(vAll[0]) !== 1)) {
    return fail(
      makeError('unsupported_version', '暂不支持此链接版本', '当前仅支持 v1 沙盘链接。已保留可辨条件，请重新选图或改用通用标准陆图。', {
        requestLabelZh: `链接版本 v=${vAll[0]}`,
        rawMap,
        rawSize,
      }),
      genericCap,
      explicitOrigin,
      true,
    );
  }

  // 2. duplicate_param（地图与版本组 6 键；开局组 9 键由 sandboxStartCodec 校验）
  for (const key of DUPLICATE_CHECK_KEYS) {
    if (sp.getAll(key).length > 1) {
      return fail(
        makeError('duplicate_param', '链接中有重复条件', `链接里的「${key}」参数出现了多次，无法确定实际条件。请重新选图或改用通用标准陆图。`, {
          requestLabelZh: `重复参数 · ${key}`,
          rawMap,
          rawSize,
        }),
      );
    }
  }

  // 3. 基础地图与规模身份核验
  if (!rawMap && rawSize !== null) {
    return fail(
      makeError('missing_map_for_size', '缺少地图名', '链接只写了人数规模，无法反推对应地图。请重新选图或改用通用标准陆图。', {
        requestLabelZh: `原请求 · 规模 ${rawSize}（未写地图）`,
        rawSize,
      }),
    );
  }

  if (rawMap) {
    const baseCap = resolveSandboxMapCapability(rawMap, isMapMatchSize(rawSize ?? '') ? (rawSize as MapMatchSize) : null, options);
    if (baseCap.kind === 'unknown_map') {
      return fail(
        makeError('unknown_map', '未找到这张地图', '无法识别链接中的地图名称。请重新选图或改用通用标准陆图。', {
          requestLabelZh: `原请求 · ${rawMap}`,
          rawMap,
          rawSize,
        }),
        baseCap,
      );
    }

    if (baseCap.kind === 'unmodeled_catalog') {
      const validSize = rawSize && isMapMatchSize(rawSize) ? (rawSize as MapMatchSize) : null;
      const inlineOrigin = buildInlineOriginFromRequest(rawMap, validSize, sp);
      return fail(
        makeError('unmodeled_catalog', '这张地图尚未建模', '这张地图目前仅有基础简介，暂未建立物理模型。可查看原资料、重新选图或改用通用标准陆图。', {
          requestLabelZh: validSize ? `原请求 · ${baseCap.mapNameZh} ${validSize}` : `原请求 · ${baseCap.mapNameZh}`,
          rawMap,
          rawSize,
          returnHref: buildReturnToMapDetailHref({ origin: inlineOrigin }),
        }),
        baseCap,
        inlineOrigin,
      );
    }

    if (rawSize !== null && !isMapMatchSize(rawSize)) {
      const fallback1v1 = resolveSandboxMapCapability(rawMap, '1v1', options);
      const inlineOrigin = buildInlineOriginFromRequest(rawMap, null, sp);
      const cta =
        fallback1v1.kind === 'full_plan'
          ? '改用 1v1 生成方案'
          : fallback1v1.kind === 'single_match_trial'
            ? '改用 1v1 单局试算'
            : '改用 1v1 算至首民';
      return fail(
        makeError(
          'invalid_size',
          '地图条件不相容',
          `不支持的对局人数「${rawSize}」。仅支持 1v1、2v2、3v3、4v4；当前沙盘可按 1v1 推演或改用通用标准陆图。`,
          {
            requestLabelZh: `原请求 · ${baseCap.mapNameZh} ${rawSize}`,
            rawMap,
            rawSize,
            returnHref: buildReturnToMapDetailHref({ origin: inlineOrigin }),
            canConvertTo1v1: true,
            convertTargetMapId: rawMap,
            convertCtaLabelZh: cta,
            convertDropsTier: rawMap === 'black-forest',
          },
        ),
        baseCap,
        inlineOrigin,
      );
    }

    // 4. legacy_trial_link（必须排在缺省 4v4 的 team_size_reference_only 之前）
    const hasLegacyGenSignal = sp.get('v') === '1' || SANDBOX_CUSTOM_TARGET_KEYS.some((k) => sp.has(k));
    if ((rawMap === 'black-forest' || rawMap === 'nomad') && hasLegacyGenSignal && !sp.has('trial') && (rawSize === null || rawSize === '1v1')) {
      const bfMissingSize = rawMap === 'black-forest' && rawSize === null;
      const inlineOrigin = buildInlineOriginFromRequest(rawMap, rawSize === '1v1' ? '1v1' : getDefaultMatchSizeForMap(rawMap), sp, rawSize === null);
      return fail(
        makeError(
          'legacy_trial_link',
          '这是旧版分享链接',
          bfMissingSize
            ? '旧版会改用通用标准陆图；且未写人数（默认 4v4 仅查资料）。已保留可辨条件，请重新选择计算方式。'
            : '旧版会改用通用标准陆图。已保留可辨条件，请重新选择计算方式。',
          {
            requestLabelZh: bfMissingSize ? '原请求 · 黑森林（未写人数）' : `原请求 · ${baseCap.mapNameZh} 1v1`,
            rawMap,
            rawSize,
            returnHref: buildReturnToMapDetailHref({ origin: inlineOrigin }),
            canConvertTo1v1: true,
            convertTargetMapId: rawMap,
            convertCtaLabelZh: rawMap === 'black-forest' ? '选择 1v1 单局试算' : '选择 1v1 首民试算',
            convertDropsTier: rawMap === 'black-forest',
          },
        ),
        baseCap,
        inlineOrigin,
      );
    }

    // 5. team_size_reference_only（12 个多人档 + 无生成信号冷开黑森林缺省 4v4）
    const effectiveSize: MapMatchSize = rawSize ? (rawSize as MapMatchSize) : getDefaultMatchSizeForMap(rawMap);
    const sizedCap = resolveSandboxMapCapability(rawMap, effectiveSize, options);
    if (effectiveSize !== '1v1') {
      const omittedBf = rawMap === 'black-forest' && rawSize === null;
      const inlineOrigin = buildInlineOriginFromRequest(rawMap, effectiveSize, sp, rawSize === null);
      return fail(
        makeError(
          'team_size_reference_only',
          '本档仅查资料',
          omittedBf ? '按地图默认 4v4 查看。本档仅有物理资料，暂不支持多人推演。' : '本档仅有物理资料，暂不支持多人推演。',
          {
            requestLabelZh: omittedBf ? '原请求 · 黑森林（未写人数）' : `原请求 · ${sizedCap.mapNameZh} ${effectiveSize}`,
            rawMap,
            rawSize,
            returnHref: buildReturnToMapDetailHref({ origin: inlineOrigin }),
            canConvertTo1v1: sizedCap.convertibleTo1v1 !== null,
            convertTargetMapId: rawMap,
            convertCtaLabelZh: sizedCap.convertibleTo1v1?.ctaLabelZh ?? null,
            convertDropsTier: sizedCap.convertibleTo1v1?.dropsTierChoice ?? false,
          },
        ),
        sizedCap,
        inlineOrigin,
      );
    }

    // 6. bf_tier_not_supported & incompatible_map_params（此时 effectiveSize === '1v1'）
    if (sp.has('trial') && (!sizedCap.trialKind || rawTrial !== sizedCap.trialKind)) {
      const inlineOrigin = buildInlineOriginFromRequest(rawMap, '1v1', sp);
      return fail(
        makeError('incompatible_map_params', '地图条件不相容', '链接中的试算类型与当前地图不匹配。请重新选图或改用通用标准陆图。', {
          requestLabelZh: `原请求 · ${sizedCap.mapNameZh} 1v1（trial=${rawTrial ?? ''}）`,
          rawMap,
          rawSize,
          returnHref: buildReturnToMapDetailHref({ origin: inlineOrigin }),
        }),
        sizedCap,
        inlineOrigin,
      );
    }

    if (rawMap === 'black-forest') {
      if (rawTier === 'min' || rawTier === 'max') {
        const inlineOrigin = buildInlineOriginFromRequest('black-forest', '1v1', sp);
        return fail(
          makeError('bf_tier_not_supported', '没有近远档试算', '黑森林 1v1 只有一局观测，可改用单局中位值。', {
            requestLabelZh: `原请求 · 黑森林 1v1 · ${BUILD_MAP_TIER_LABELS[rawTier]}`,
            rawMap,
            rawSize: '1v1',
            returnHref: buildReturnToMapDetailHref({ origin: inlineOrigin }),
            canConvertTo1v1: true,
            convertTargetMapId: 'black-forest',
            convertCtaLabelZh: '改用单局值试算',
            convertDropsTier: true,
            canUseBfSingleValue: true,
          }),
          sizedCap,
          inlineOrigin,
        );
      }
      if (rawTier !== null && rawTier !== 'typical') {
        const inlineOrigin = buildInlineOriginFromRequest('black-forest', '1v1', sp);
        return fail(
          makeError('incompatible_map_params', '地图条件不相容', '链接中的布局档位无效。请改用黑森林单局中位值或通用标准陆图。', {
            requestLabelZh: `原请求 · 黑森林 1v1（tier=${rawTier}）`,
            rawMap,
            rawSize: '1v1',
            returnHref: buildReturnToMapDetailHref({ origin: inlineOrigin }),
            canConvertTo1v1: true,
            convertTargetMapId: 'black-forest',
            convertCtaLabelZh: '改用单局值试算',
            convertDropsTier: true,
            canUseBfSingleValue: true,
          }),
          sizedCap,
          inlineOrigin,
        );
      }
    } else if (rawMap === 'nomad') {
      if (sp.has('herd')) {
        const inlineOrigin = buildInlineOriginFromRequest('nomad', '1v1', sp);
        return fail(
          makeError('incompatible_map_params', '地图条件不相容', '标准游牧不适用 8 羊 / 7 牛牲畜档位。可清除牲畜参数后恢复标准游牧 1v1，或改用通用标准陆图。', {
            requestLabelZh: `原请求 · 标准游牧 1v1（herd=${sp.get('herd') ?? ''}）`,
            rawMap,
            rawSize: '1v1',
            returnHref: buildReturnToMapDetailHref({ origin: inlineOrigin }),
            canConvertTo1v1: true,
            convertTargetMapId: 'nomad',
            convertCtaLabelZh: '清除牲畜后恢复游牧 1v1',
            canStripHerdForNomad: true,
          }),
          sizedCap,
          inlineOrigin,
        );
      }
      if (rawTier !== null && !VALID_DISTANCE_TIERS.has(rawTier as DistanceTier)) {
        const inlineOrigin = buildInlineOriginFromRequest('nomad', '1v1', sp);
        return fail(
          makeError('incompatible_map_params', '地图条件不相容', '链接中的汇合档位无效。请重新选图或改用通用标准陆图。', {
            requestLabelZh: `原请求 · 标准游牧 1v1（tier=${rawTier}）`,
            rawMap,
            rawSize: '1v1',
            returnHref: buildReturnToMapDetailHref({ origin: inlineOrigin }),
            canConvertTo1v1: true,
            convertTargetMapId: 'nomad',
            convertCtaLabelZh: '改用 1v1 算至首民',
          }),
          sizedCap,
          inlineOrigin,
        );
      }
    } else if (rawTier !== null && !VALID_DISTANCE_TIERS.has(rawTier as DistanceTier)) {
      const inlineOrigin = buildInlineOriginFromRequest(rawMap, '1v1', sp);
      return fail(
        makeError('incompatible_map_params', '地图条件不相容', '链接中的布局档位无效。请重新选图或改用通用标准陆图。', {
          requestLabelZh: `原请求 · ${sizedCap.mapNameZh} 1v1（tier=${rawTier}）`,
          rawMap,
          rawSize: '1v1',
          returnHref: buildReturnToMapDetailHref({ origin: inlineOrigin }),
          canConvertTo1v1: true,
          convertTargetMapId: rawMap,
          convertCtaLabelZh: '改用 1v1 生成方案',
        }),
        sizedCap,
        inlineOrigin,
      );
    }

    const tier: DistanceTier = rawMap === 'black-forest' ? 'typical' : (parseTierOrNull(rawTier) ?? 'typical');
    return {
      mapId: sizedCap.mapId,
      matchSize: '1v1',
      tier,
      trialKind: sizedCap.trialKind,
      capability: sizedCap,
      openingEffectiveMapId: sizedCap.mapId,
      origin: explicitOrigin,
      error: null,
      versionFallback: false,
    };
  }

  // rawMap === null（通用标准陆图）：检查孤立 trial 或孤立 tier
  if (sp.has('trial') || sp.has('tier')) {
    return fail(
      makeError('incompatible_map_params', '地图条件不相容', '通用标准陆图不带专图档位或试算标识。请重新选图或改用通用标准陆图。', {
        requestLabelZh: sp.has('trial') ? `原请求 · trial=${rawTrial ?? ''}` : `原请求 · tier=${rawTier ?? ''}`,
      }),
    );
  }

  return {
    mapId: null,
    matchSize: null,
    tier: 'typical',
    trialKind: null,
    capability: genericCap,
    openingEffectiveMapId: null,
    origin: explicitOrigin,
    error: null,
    versionFallback: false,
  };
}
