import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { trees } from './helpers';
import { setNomadTrialPublicEnabledForTest } from '../../src/domain/sandboxMapCapability';
import { resolveOpeningState } from '../../src/domain/sandboxStartConfig';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import {
  cloneCustomBuildDraft,
  decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery,
} from '../../src/features/builds/custom/customBuildCodec';
import {
  buildSandboxReturnMapHref,
  formatOriginBannerZh,
  resolveSandboxMapRequest,
} from '../../src/features/builds/custom/sandboxMapCodec';
import { hasPendingParentClean } from '../../src/features/builds/custom/useCustomBuildPlanner';

const rulesFor = rulesForCustomBuild({ core: CORE, trees });

describe('沙盘四图 16 档编解码：7 级优先级、防预支补给、防死锁与 10 类坏链 Fail-Closed', () => {
  it('P1-2 防预支专项：?map=nomad&size=2v2 与 ?v=1&map=nomad&civ=Franks 绝不预支游牧补给', () => {
    for (const qs of ['map=nomad&size=2v2', 'v=1&map=nomad&civ=Franks']) {
      const dec = decodeCustomBuildQuery(new URLSearchParams(qs), rulesFor);
      expect(dec.mapRequestError, qs).not.toBeNull();
      expect(dec.draft.mapId, qs).toBeNull();
      expect(dec.draft.opening.preset, qs).toBe('standard');
      expect(dec.hasPlanKeys, qs).toBe(false);

      const opening = resolveOpeningState({
        config: dec.draft.opening,
        civ: dec.draft.civ,
        effectiveMapId: dec.draft.mapId,
        core: CORE,
        eco: ECO,
      });
      expect(opening.nomadSupplyIncluded, qs).toEqual({ food: 0, wood: 0, gold: 0, stone: 0 });
      expect(opening.stock, qs).toEqual({ food: 200, wood: 200, gold: 100, stone: 200 });
    }
  });

  it('P1-4 优先级与防死锁专项：legacy_trial_link 优先于缺省 4v4、tier=typical 兼容、冷开 trial 报错、门控防自动求解与 hasPendingParentClean', () => {
    // 1. ?v=1&map=black-forest&civ=Franks 命中 legacy_trial_link 且单条合并提示（非 team_size_reference_only）
    const bfLegacy = decodeCustomBuildQuery(new URLSearchParams('v=1&map=black-forest&civ=Franks'), rulesFor);
    expect(bfLegacy.mapRequestError?.kind).toBe('legacy_trial_link');
    expect(bfLegacy.mapRequestError?.headlineZh).toBe('这是旧版分享链接');
    expect(bfLegacy.mapRequestError?.requestLabelZh).toBe('原请求 · 黑森林（未写人数）');
    expect(bfLegacy.mapRequestError?.detailZh).toContain('4v4');
    expect(bfLegacy.mapRequestError?.convertCtaLabelZh).toBe('选择 1v1 林道试算');
    expect(bfLegacy.hasPlanKeys).toBe(false);

    // 2. 冷开 ?map=black-forest（无 v=1 与目标键）命中 team_size_reference_only (4v4)
    const bfCold = decodeCustomBuildQuery(new URLSearchParams('map=black-forest'), rulesFor);
    expect(bfCold.mapRequestError?.kind).toBe('team_size_reference_only');
    expect(bfCold.mapRequestError?.requestLabelZh).toBe('原请求 · 黑森林（未写人数）');
    expect(bfCold.mapRequestError?.convertCtaLabelZh).toBe('改用 1v1 林道试算');

    // 3. ?map=black-forest&size=1v1&tier=typical 满校准正常接收且生成链接显式保留 tier 与 trial
    const bfTyp = decodeCustomBuildQuery(new URLSearchParams('map=black-forest&size=1v1&tier=typical'), rulesFor);
    expect(bfTyp.mapRequestError).toBeNull();
    expect(bfTyp.draft.mapId).toBe('black-forest');
    const bfEncoded = encodeCustomBuildQuery(bfTyp.draft, { generated: true });
    expect(bfEncoded).toContain('map=black-forest');
    expect(bfEncoded).toContain('size=1v1');
    expect(bfEncoded).toContain('tier=typical');
    expect(bfEncoded).toContain('trial=bf_1v1');

    // 4. 满校准下黑森林 1v1 min/max 放行且三档 × 羊牛 6 组唯一；小样本夹具触发 bf_tier_not_supported
    const bfMax = decodeCustomBuildQuery(new URLSearchParams('map=black-forest&size=1v1&tier=max'), rulesFor);
    expect(bfMax.mapRequestError).toBeNull();
    expect(bfMax.draft.tier).toBe('max');
    const bfKeys = new Set<string>();
    for (const tier of ['min', 'typical', 'max'] as const) {
      for (const herd of ['sheep', 'cow'] as const) {
        const d = { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Franks', mapId: 'black-forest', tier, herd };
        const q = encodeCustomBuildQuery(d, { generated: true });
        const dec = decodeCustomBuildQuery(new URLSearchParams(q), rulesFor);
        expect([dec.mapRequestError, dec.draft.tier, dec.draft.herd]).toEqual([null, tier, herd]);
        bfKeys.add(encodeCustomBuildQuery(d, { generated: false }));
      }
    }
    expect(bfKeys.size).toBe(6);

    // 5. 冷开 trial 不匹配 -> incompatible_map_params
    for (const qs of ['map=arabia&trial=nomad_1v1', 'trial=bf_1v1', 'map=black-forest&size=1v1&trial=nomad_1v1']) {
      const res = resolveSandboxMapRequest(new URLSearchParams(qs));
      expect(res.error?.kind, qs).toBe('incompatible_map_params');
      expect(res.error?.headlineZh, qs).toBe('地图条件不相容');
    }

    // 6. 门控关闭时 ?v=1&map=nomad&size=1v1&trial=nomad_1v1&sv=1&sp=nomad 强制 hasPlanKeys=false 且 restricted_nomad
    setNomadTrialPublicEnabledForTest(false);
    try {
      const decGated = decodeCustomBuildQuery(
        new URLSearchParams('v=1&map=nomad&size=1v1&trial=nomad_1v1&sv=1&sp=nomad&civ=Franks'),
        rulesFor,
      );
      expect(decGated.mapRequestError).toBeNull();
      expect(decGated.hasPlanKeys).toBe(false);
      expect(decGated.mapCapability.gatedByReleaseHold).toBe(true);
      const opening = resolveOpeningState({
        config: decGated.draft.opening,
        civ: decGated.draft.civ,
        effectiveMapId: decGated.draft.mapId,
        core: CORE,
        eco: ECO,
      });
      expect(opening.playability.kind).toBe('restricted_nomad');
    } finally {
      setNomadTrialPublicEnabledForTest(null);
    }

    // 7. hasPendingParentClean 对非法地图/档位/孤立 tier 全部返回 false（绝不锁死 solving）
    for (const qs of ['map=not-a-map', 'map=arena&tier=bad', 'tier=min', 'map=black-forest&size=5v5', 'size=2v2']) {
      expect(hasPendingParentClean(new URLSearchParams(qs)), qs).toBe(false);
    }
    expect(hasPendingParentClean(new URLSearchParams('mode=ab&b_map=arena'))).toBe(true);
  });

  it('四图 1v1 编解码往返零漂移；多人改用 1v1 带 src_* 分享重开不循环弹窗且无损回原资料', () => {
    // 1. 阿拉伯 1v1 max
    const arabia = { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Franks', mapId: 'arabia', tier: 'max' as const };
    const qArabia = encodeCustomBuildQuery(arabia, { generated: true });
    const dArabia = decodeCustomBuildQuery(new URLSearchParams(qArabia), rulesFor);
    expect([dArabia.mapRequestError, dArabia.hasPlanKeys, dArabia.draft.mapId, dArabia.draft.tier]).toEqual([null, true, 'arabia', 'max']);
    expect(encodeCustomBuildQuery(dArabia.draft, { generated: true })).toBe(qArabia);

    // 2. 竞技场 1v1 min + cow
    const arena = { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Franks', mapId: 'arena', tier: 'min' as const, herd: 'cow' as const };
    const qArena = encodeCustomBuildQuery(arena, { generated: true });
    const dArena = decodeCustomBuildQuery(new URLSearchParams(qArena), rulesFor);
    expect([dArena.mapRequestError, dArena.hasPlanKeys, dArena.draft.mapId, dArena.draft.tier, dArena.draft.herd]).toEqual([
      null, true, 'arena', 'min', 'cow',
    ]);
    expect(encodeCustomBuildQuery(dArena.draft, { generated: true })).toBe(qArena);

    // 3. 黑森林 1v1 + cow（显式写 size=1v1 & tier=typical & herd=cow & trial=bf_1v1）
    const bf = { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Franks', mapId: 'black-forest', tier: 'typical' as const, herd: 'cow' as const };
    const qBf = encodeCustomBuildQuery(bf, { generated: true });
    expect(qBf).toContain('map=black-forest&size=1v1');
    expect(qBf).toContain('tier=typical');
    expect(qBf).toContain('herd=cow');
    expect(qBf).toContain('trial=bf_1v1');
    const dBf = decodeCustomBuildQuery(new URLSearchParams(qBf), rulesFor);
    expect([dBf.mapRequestError, dBf.hasPlanKeys, dBf.draft.mapId, dBf.draft.tier, dBf.draft.herd]).toEqual([null, true, 'black-forest', 'typical', 'cow']);
    expect(encodeCustomBuildQuery(dBf.draft, { generated: true })).toBe(qBf);

    // 4. 游牧 1v1 min（写 size=1v1 & tier=min & trial=nomad_1v1 & sv=1 & sp=nomad，不写 herd）
    const nomad = {
      ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
      civ: 'Franks',
      mapId: 'nomad',
      tier: 'min' as const,
      opening: { version: 1 as const, preset: 'nomad' as const, overrides: {} },
    };
    const qNomad = encodeCustomBuildQuery(nomad, { generated: true });
    expect(qNomad).toContain('map=nomad&size=1v1&tier=min&trial=nomad_1v1');
    expect(qNomad).not.toContain('herd=');
    const dNomad = decodeCustomBuildQuery(new URLSearchParams(qNomad), rulesFor);
    expect([dNomad.mapRequestError, dNomad.hasPlanKeys, dNomad.draft.mapId, dNomad.draft.tier, dNomad.draft.opening.preset]).toEqual([
      null, true, 'nomad', 'min', 'nomad',
    ]);
    expect(encodeCustomBuildQuery(dNomad.draft, { generated: true })).toBe(qNomad);

    // 5. 竞技场 3v3 内家改用 1v1 后分享重开：直接有效 1v1、无阻断弹窗、原资料标识与回程链接完整
    const converted = {
      ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
      civ: 'Franks',
      mapId: 'arena',
      tier: 'min' as const,
      mapOrigin: { mapId: 'arena', mapNameZh: '竞技场', matchSize: '3v3' as const, role: 'pocket' as const, seed: 'min' as const, herd: 'cow' as const },
    };
    const qConv = encodeCustomBuildQuery(converted, { generated: true });
    const dConv = decodeCustomBuildQuery(new URLSearchParams(qConv), rulesFor);
    expect(dConv.mapRequestError).toBeNull();
    expect(dConv.hasPlanKeys).toBe(true);
    expect(dConv.draft.mapOrigin).toMatchObject({ mapId: 'arena', matchSize: '3v3', role: 'pocket', seed: 'min', herd: 'cow' });
    expect(formatOriginBannerZh(dConv.draft.mapOrigin ?? null, 'arena')).toContain('竞技场 3v3');
    expect(
      buildSandboxReturnMapHref({
        origin: dConv.draft.mapOrigin ?? null,
        mapId: 'arena',
        matchSize: '1v1',
        tier: 'min',
        herd: 'sheep',
      }),
    ).toBe('/maps?map=arena&size=3v3&role=pocket&seed=min&herd=cow');
  });

  it('全部 10 类坏链 Fail-Closed 与退役键 b_map / tc / b_tc 隔离不变', () => {
    const cases: readonly [string, string][] = [
      ['v=99&civ=Franks', 'unsupported_version'],
      ['map=arena&map=arabia', 'duplicate_param'],
      ['size=2v2', 'missing_map_for_size'],
      ['map=not-a-map', 'unknown_map'],
      ['map=four-lakes&size=4v4', 'unmodeled_catalog'],
      ['map=arena&size=5v5', 'invalid_size'],
      ['v=1&map=black-forest&civ=Franks', 'legacy_trial_link'],
      ['map=arena&size=2v2', 'team_size_reference_only'],
      ['map=black-forest&size=1v1&tier=bad', 'incompatible_map_params'],
      ['map=arena&tier=bad', 'incompatible_map_params'],
    ];
    for (const [qs, expectedKind] of cases) {
      const dec = decodeCustomBuildQuery(new URLSearchParams(qs), rulesFor);
      expect(dec.mapRequestError?.kind, qs).toBe(expectedKind);
      expect(dec.hasPlanKeys, `${qs} must not auto-solve`).toBe(false);
    }

    // 未建模目录图 four-lakes 4v4 保留合法回程链接；未知图返回 null
    expect(decodeCustomBuildQuery(new URLSearchParams('map=four-lakes&size=4v4'), rulesFor).mapRequestError?.returnHref).toBe(
      '/maps?map=four-lakes&size=4v4',
    );
    expect(decodeCustomBuildQuery(new URLSearchParams('map=not-a-map'), rulesFor).mapRequestError?.returnHref).toBeNull();

    // 退役键 b_map / tc / b_tc 隔离不变
    const retired = decodeCustomBuildQuery(new URLSearchParams('mode=ab&map=arena&b_map=arabia&tc=1&b_tc=2'), rulesFor);
    expect(retired.unknown.some(([k]) => k === 'b_map' || k === 'b_tc')).toBe(false);
    expect(retired.draft.mapId).toBe('arena');
  });
});
