/** 沙盘四张建模地图与 16 档能力 7 级优先级坏链状态机（零 features/maps 导入）。 */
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

const DUPLICATE_CHECK_KEYS = Object.freeze(['v', 'map', 'size', 'tier', 'herd', 'trial'] as const);

const makeError = (kind: SandboxMapRequestError['kind'], headlineZh: string, detailZh: string, extra: Partial<SandboxMapRequestError> = {}): SandboxMapRequestError => ({
  kind, headlineZh, requestLabelZh: null, detailZh, rawMap: null, rawSize: null, returnHref: null,
  canConvertTo1v1: false, convertTargetMapId: null, convertCtaLabelZh: null, convertDropsTier: false,
  ...extra,
});

/** 严格按 1 → 7 优先级求值沙盘地图与链接参数；阻断态一律返回 openingEffectiveMapId: null。 */
export function resolveSandboxMapRequest(sp: URLSearchParams, options: { readonly nomadPublicEnabled?: boolean } = {}): ResolvedSandboxMapRequest {
  const genericCap = resolveSandboxMapCapability(null, null, options);
  const vAll = sp.getAll('v');
  const rawMap = sp.get('map')?.trim() || null;
  const rawSize = sp.get('size')?.trim() || null;
  const rawTier = sp.get('tier')?.trim() || null;
  const rawTrial = sp.get('trial')?.trim() || null;
  const explicitOrigin = parseOriginFromParams(sp);

  const fail = (error: SandboxMapRequestError, cap: SandboxMapCapability = genericCap, origin: SandboxMapOrigin | null = explicitOrigin, versionFallback = false): ResolvedSandboxMapRequest => ({
    mapId: null, matchSize: null, tier: 'typical', trialKind: null, capability: cap, openingEffectiveMapId: null, origin, error, versionFallback,
  });

  const failMap = (
    cap: SandboxMapCapability,
    originSize: MapMatchSize | null,
    kind: SandboxMapRequestError['kind'],
    headlineZh: string,
    detailZh: string,
    extra: Partial<SandboxMapRequestError> = {},
    sizeWasOmitted = false,
  ) => {
    const inlineOrigin = buildInlineOriginFromRequest(rawMap!, originSize, sp, sizeWasOmitted);
    return fail(
      makeError(kind, headlineZh, detailZh, { rawMap, rawSize, returnHref: buildReturnToMapDetailHref({ origin: inlineOrigin }), ...extra }),
      cap,
      inlineOrigin,
    );
  };

  if (vAll.length === 1 && (!/^\d+$/.test(vAll[0]!) || Number(vAll[0]) !== 1)) {
    return fail(makeError('unsupported_version', '暂不支持此链接版本', '当前仅支持 v1 沙盘链接。已保留可辨条件，请重新选图或改用通用标准陆图。', { requestLabelZh: `链接版本 v=${vAll[0]}`, rawMap, rawSize }), genericCap, explicitOrigin, true);
  }
  for (const key of DUPLICATE_CHECK_KEYS) {
    if (sp.getAll(key).length > 1) {
      return fail(makeError('duplicate_param', '链接中有重复条件', `链接里的「${key}」参数出现了多次，无法确定实际条件。请重新选图或改用通用标准陆图。`, { requestLabelZh: `重复参数 · ${key}`, rawMap, rawSize }));
    }
  }
  if (!rawMap && rawSize !== null) {
    return fail(makeError('missing_map_for_size', '缺少地图名', '链接只写了人数规模，无法反推对应地图。请重新选图或改用通用标准陆图。', { requestLabelZh: `原请求 · 规模 ${rawSize}（未写地图）`, rawSize }));
  }

  if (rawMap) {
    const baseCap = resolveSandboxMapCapability(rawMap, isMapMatchSize(rawSize ?? '') ? (rawSize as MapMatchSize) : null, options);
    if (baseCap.kind === 'unknown_map') {
      return fail(makeError('unknown_map', '未找到这张地图', '无法识别链接中的地图名称。请重新选图或改用通用标准陆图。', { requestLabelZh: `原请求 · ${rawMap}`, rawMap, rawSize }), baseCap);
    }
    if (baseCap.kind === 'unmodeled_catalog') {
      const validSize = rawSize && isMapMatchSize(rawSize) ? (rawSize as MapMatchSize) : null;
      return failMap(baseCap, validSize, 'unmodeled_catalog', '这张地图尚未建模', '这张地图目前仅有基础简介，暂未建立物理模型。可查看原资料、重新选图或改用通用标准陆图。', {
        requestLabelZh: validSize ? `原请求 · ${baseCap.mapNameZh} ${validSize}` : `原请求 · ${baseCap.mapNameZh}`,
      });
    }
    if (rawSize !== null && !isMapMatchSize(rawSize)) {
      const fallback1v1 = resolveSandboxMapCapability(rawMap, '1v1', options);
      const cta = fallback1v1.kind === 'full_plan' ? '改用 1v1 生成方案' : fallback1v1.kind === 'forest_choke_trial' ? (fallback1v1.supportsTierChoice ? '改用 1v1 林道试算' : '改用 1v1 中位试算') : '改用 1v1 算至首民';
      return failMap(baseCap, null, 'invalid_size', '地图条件不相容', `不支持的对局人数「${rawSize}」。仅支持 1v1、2v2、3v3、4v4；当前沙盘可按 1v1 推演或改用通用标准陆图。`, {
        requestLabelZh: `原请求 · ${baseCap.mapNameZh} ${rawSize}`, canConvertTo1v1: true, convertTargetMapId: rawMap, convertCtaLabelZh: cta, convertDropsTier: rawMap === 'black-forest' && !fallback1v1.supportsTierChoice,
      });
    }

    const hasLegacyGenSignal = sp.get('v') === '1' || SANDBOX_CUSTOM_TARGET_KEYS.some((k) => sp.has(k));
    if ((rawMap === 'black-forest' || rawMap === 'nomad') && hasLegacyGenSignal && !sp.has('trial') && (rawSize === null || rawSize === '1v1')) {
      const bfMissing = rawMap === 'black-forest' && rawSize === null;
      const bf1v1Cap = rawMap === 'black-forest' ? resolveSandboxMapCapability('black-forest', '1v1', options) : null;
      const canBfColdOpen = Boolean(rawMap === 'black-forest' && rawSize === '1v1' && bf1v1Cap?.supportsTierChoice && !sp.has('v'));
      if (!canBfColdOpen) {
        const bfCta = bf1v1Cap?.supportsTierChoice ? '选择 1v1 林道试算' : '选择 1v1 中位试算';
        return failMap(
          baseCap,
          rawSize === '1v1' ? '1v1' : getDefaultMatchSizeForMap(rawMap),
          'legacy_trial_link',
          '这是旧版分享链接',
          bfMissing ? '旧版会改用通用标准陆图；且未写人数（默认 4v4 仅查资料）。已保留可辨条件，请重新选择计算方式。' : '旧版会改用通用标准陆图。已保留可辨条件，请重新选择计算方式。',
          {
            requestLabelZh: bfMissing ? '原请求 · 黑森林（未写人数）' : `原请求 · ${baseCap.mapNameZh} 1v1`,
            canConvertTo1v1: true, convertTargetMapId: rawMap,
            convertCtaLabelZh: rawMap === 'black-forest' ? bfCta : '选择 1v1 首民试算', convertDropsTier: Boolean(rawMap === 'black-forest' && !bf1v1Cap?.supportsTierChoice),
          },
          rawSize === null,
        );
      }
    }

    const effectiveSize: MapMatchSize = rawSize ? (rawSize as MapMatchSize) : getDefaultMatchSizeForMap(rawMap);
    const sizedCap = resolveSandboxMapCapability(rawMap, effectiveSize, options);
    if (effectiveSize !== '1v1') {
      const omittedBf = rawMap === 'black-forest' && rawSize === null;
      return failMap(
        sizedCap, effectiveSize, 'team_size_reference_only', '本档仅查资料',
        omittedBf ? '按地图默认 4v4 查看。本档仅有物理资料，暂不支持多人推演。' : '本档仅有物理资料，暂不支持多人推演。',
        {
          requestLabelZh: omittedBf ? '原请求 · 黑森林（未写人数）' : `原请求 · ${sizedCap.mapNameZh} ${effectiveSize}`,
          canConvertTo1v1: sizedCap.convertibleTo1v1 !== null, convertTargetMapId: rawMap,
          convertCtaLabelZh: sizedCap.convertibleTo1v1?.ctaLabelZh ?? null, convertDropsTier: sizedCap.convertibleTo1v1?.dropsTierChoice ?? false,
        },
        rawSize === null,
      );
    }

    if (sp.has('trial') && (!sizedCap.trialKind || rawTrial !== sizedCap.trialKind)) {
      return failMap(sizedCap, '1v1', 'incompatible_map_params', '地图条件不相容', '链接中的试算类型与当前地图不匹配。请重新选图或改用通用标准陆图。', {
        requestLabelZh: `原请求 · ${sizedCap.mapNameZh} 1v1（trial=${rawTrial ?? ''}）`,
      });
    }
    if (rawMap === 'black-forest' && !sizedCap.canSolveDirectly) {
      return failMap(
        sizedCap, '1v1', 'incompatible_map_params', '暂无同版录像',
        '暂无同版录像，无法进行林道试算。',
        { requestLabelZh: '原请求 · 黑森林 1v1' },
      );
    }
    if (rawMap === 'black-forest' && rawTier !== null && rawTier !== 'typical') {
      const isMinMax = rawTier === 'min' || rawTier === 'max';
      if (!isMinMax) {
        return failMap(
          sizedCap, '1v1', 'incompatible_map_params', '地图条件不相容',
          '链接中的布局档位无效。请改用典型档或重新选图。',
          {
            requestLabelZh: `原请求 · 黑森林 1v1（tier=${rawTier}）`,
            rawSize: '1v1', canConvertTo1v1: true, convertTargetMapId: 'black-forest', convertCtaLabelZh: '改用典型档试算', convertDropsTier: true, canUseBfSingleValue: true,
          },
        );
      }
      if (!sizedCap.supportsTierChoice) {
        return failMap(
          sizedCap, '1v1', 'bf_tier_not_supported', '当前档位不可用',
          `未满 30 局，无法按${BUILD_MAP_TIER_LABELS[rawTier]}档试算。`,
          {
            requestLabelZh: `原请求 · 黑森林 1v1 · ${BUILD_MAP_TIER_LABELS[rawTier]}`,
            rawSize: '1v1', canConvertTo1v1: true, convertTargetMapId: 'black-forest', convertCtaLabelZh: '改用样本中位试算', convertDropsTier: true, canUseBfSingleValue: true,
          },
        );
      }
    }
    if (rawMap === 'nomad' && sp.has('herd')) {
      return failMap(sizedCap, '1v1', 'incompatible_map_params', '地图条件不相容', '标准游牧不适用 8 羊 / 7 牛牲畜档位。可清除牲畜参数后恢复标准游牧 1v1，或改用通用标准陆图。', {
        requestLabelZh: `原请求 · 标准游牧 1v1（herd=${sp.get('herd') ?? ''}）`, rawSize: '1v1', canConvertTo1v1: true, convertTargetMapId: 'nomad', convertCtaLabelZh: '清除牲畜后恢复游牧 1v1', canStripHerdForNomad: true,
      });
    }
    if (rawMap !== 'black-forest' && rawTier !== null && !VALID_DISTANCE_TIERS.has(rawTier as DistanceTier)) {
      const isNomad = rawMap === 'nomad';
      return failMap(
        sizedCap, '1v1', 'incompatible_map_params', '地图条件不相容',
        `链接中的${isNomad ? '汇合' : '布局'}档位无效。请重新选图或改用通用标准陆图。`,
        {
          requestLabelZh: `原请求 · ${isNomad ? '标准游牧' : sizedCap.mapNameZh} 1v1（tier=${rawTier}）`, rawSize: '1v1',
          canConvertTo1v1: true, convertTargetMapId: rawMap, convertCtaLabelZh: isNomad ? '改用 1v1 算至首民' : '改用 1v1 生成方案',
        },
      );
    }

    return {
      mapId: sizedCap.mapId, matchSize: '1v1', tier: rawMap === 'black-forest' && !sizedCap.supportsTierChoice ? 'typical' : (parseTierOrNull(rawTier) ?? 'typical'),
      trialKind: sizedCap.trialKind, capability: sizedCap, openingEffectiveMapId: sizedCap.mapId, origin: explicitOrigin, error: null, versionFallback: false,
    };
  }

  if (sp.has('trial') || sp.has('tier')) {
    return fail(makeError('incompatible_map_params', '地图条件不相容', '通用标准陆图不带专图档位或试算标识。请重新选图或改用通用标准陆图。', {
      requestLabelZh: sp.has('trial') ? `原请求 · trial=${rawTrial ?? ''}` : `原请求 · tier=${rawTier ?? ''}`,
    }));
  }
  return { mapId: null, matchSize: null, tier: 'typical', trialKind: null, capability: genericCap, openingEffectiveMapId: null, origin: explicitOrigin, error: null, versionFallback: false };
}
