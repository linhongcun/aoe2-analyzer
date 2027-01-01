import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAP_CATALOG } from '../../src/data/mapCatalog';
import { MAP_CATALOG_LITE, MAP_CATALOG_LITE_BY_ID } from '../../src/data/mapCatalogLite';
import { getMapPhysicalModel, MAP_MODELS_ALL } from '../../src/data/mapModels';
// @ts-expect-error 纯 JS 脚本，没有类型声明
import { parseImports } from '../../scripts/check-layers.mjs';
// @ts-expect-error 纯 JS 脚本，没有类型声明
import { buildMapCatalogLite } from '../../scripts/vite-data-slices.mjs';
import {
  buildDomainMapSandboxHref,
  buildReturnToMapDetailHref,
  serializeCanonicalMapDetailParams,
} from '../../src/domain/mapDetailHref';
import type { MapMatchSize } from '../../src/domain/mapModelTypes';
import {
  canSolveWaterGoals,
  isNomadTrialPublicEnabled,
  mapCapabilityBadgeLabelZh,
  mapDetailSandboxCtaLabelZh,
  NOMAD_TRIAL_PUBLIC_ENABLED,
  resolveSandboxMapCapability,
  SANDBOX_SELECTABLE_MAPS,
  shouldAutoStripWaterGoals,
} from '../../src/domain/sandboxMapCapability';

describe('四图 16 档沙盘能力矩阵、79 未建模图、水域双谓词与纯领域双向链接', () => {
  it('遍历 MAP_MODELS_ALL 全部 16 档：12 多人档一律 reference_only，4 张 1v1 按图分流且门控双态一致', () => {
    expect(MAP_MODELS_ALL).toHaveLength(16);
    expect(NOMAD_TRIAL_PUBLIC_ENABLED).toBe(true);
    expect(isNomadTrialPublicEnabled()).toBe(true);
    expect(SANDBOX_SELECTABLE_MAPS.map((x) => x.mapId)).toEqual([null, 'arabia', 'arena', 'black-forest', 'nomad']);
    expect(SANDBOX_SELECTABLE_MAPS.find((x) => x.mapId === 'nomad')?.subLabelZh).toBe('1v1 算至首民');

    let teamCount = 0;
    let oneVOneCount = 0;

    for (const model of MAP_MODELS_ALL) {
      const cap = resolveSandboxMapCapability(model.mapId, model.matchSize);
      if (model.matchSize !== '1v1') {
        teamCount += 1;
        expect(cap.kind, `${model.mapId}:${model.matchSize}`).toBe('reference_only');
        expect(cap.canSolveDirectly, `${model.mapId}:${model.matchSize}`).toBe(false);
        expect(cap.supportsFullStrategy, `${model.mapId}:${model.matchSize}`).toBe(false);
        expect(cap.supportsUnitDuelPk, `${model.mapId}:${model.matchSize}`).toBe(false);
        expect(cap.convertibleTo1v1, `${model.mapId}:${model.matchSize}`).not.toBeNull();
        expect(mapCapabilityBadgeLabelZh(cap)).toBe('本档仅查资料');
        expect(mapDetailSandboxCtaLabelZh(cap)).toBe(cap.convertibleTo1v1!.detailCtaLabelZh);
        continue;
      }

      oneVOneCount += 1;
      if (model.mapId === 'arabia' || model.mapId === 'arena') {
        expect(cap).toMatchObject({
          kind: 'full_plan',
          trialKind: null,
          canSolveDirectly: true,
          gatedByReleaseHold: false,
          supportsTierChoice: true,
          supportsHerdChoice: true,
          supportsFullStrategy: true,
          supportsUnitDuelPk: true,
          waterEvidence: { kind: 'none_in_rms' },
          convertibleTo1v1: null,
        });
        expect(mapDetailSandboxCtaLabelZh(cap)).toBe('带入 1v1 开局方案');
      } else if (model.mapId === 'black-forest') {
        expect(cap).toMatchObject({
          kind: 'forest_choke_trial',
          trialKind: 'bf_1v1',
          canSolveDirectly: true,
          gatedByReleaseHold: false,
          supportsTierChoice: true,
          supportsHerdChoice: true,
          supportsFullStrategy: false,
          supportsUnitDuelPk: false,
          waterEvidence: { kind: 'assumed_available' },
          isMultiSeedCalibrated: true,
          convertibleTo1v1: null,
        });
        expect(cap.sampleMatchCount).toBeGreaterThanOrEqual(32);
        expect(mapDetailSandboxCtaLabelZh(cap)).toBe('带入沙盘');
      } else if (model.mapId === 'nomad') {
        expect(cap).toMatchObject({
          kind: 'nomad_first_vil_trial',
          trialKind: 'nomad_1v1',
          canSolveDirectly: true,
          gatedByReleaseHold: false,
          supportsTierChoice: true,
          supportsHerdChoice: false,
          supportsFullStrategy: false,
          supportsUnitDuelPk: false,
          waterEvidence: { kind: 'out_of_trial_scope' },
          convertibleTo1v1: null,
        });
        expect(mapDetailSandboxCtaLabelZh(cap)).toBe('算至首名新训村民');

        const gated = resolveSandboxMapCapability('nomad', '1v1', { nomadPublicEnabled: false });
        expect(gated).toMatchObject({
          kind: 'nomad_first_vil_trial',
          canSolveDirectly: false,
          gatedByReleaseHold: true,
        });
      }
    }

    expect(teamCount).toBe(12);
    expect(oneVOneCount).toBe(4);
  });

  it('79 张未建模目录图与未知图严格识别；缺人数时黑森林走默认 4v4 仅资料，其余三图按 1v1', () => {
    const modeledIds = new Set(MAP_MODELS_ALL.map((m) => m.mapId));
    const unmodeled = MAP_CATALOG.maps.filter((m) => !modeledIds.has(m.id));
    expect(unmodeled.length).toBeGreaterThanOrEqual(70);
    for (const m of unmodeled) {
      const cap = resolveSandboxMapCapability(m.id, null);
      expect(cap.kind, m.id).toBe('unmodeled_catalog');
      expect(cap.canSolveDirectly).toBe(false);
      expect(cap.convertibleTo1v1).toBeNull();
      expect(mapDetailSandboxCtaLabelZh(cap)).toBeNull();
    }

    const unknown = resolveSandboxMapCapability('not-a-real-map', null);
    expect(unknown.kind).toBe('unknown_map');
    expect(unknown.canSolveDirectly).toBe(false);
    expect(mapDetailSandboxCtaLabelZh(unknown)).toBeNull();

    const generic = resolveSandboxMapCapability(null, null);
    expect(generic.kind).toBe('generic');
    expect(generic.canSolveDirectly).toBe(true);
    expect(generic.supportsUnitDuelPk).toBe(true);

    // 缺人数解析：黑森林默认 4v4 → reference_only；其他三图默认 1v1
    expect(resolveSandboxMapCapability('black-forest', null)).toMatchObject({
      matchSize: '4v4',
      kind: 'reference_only',
      canSolveDirectly: false,
    });
    expect(resolveSandboxMapCapability('arabia', null)).toMatchObject({ matchSize: '1v1', kind: 'full_plan' });
    expect(resolveSandboxMapCapability('arena', null)).toMatchObject({ matchSize: '1v1', kind: 'full_plan' });
    expect(resolveSandboxMapCapability('nomad', null)).toMatchObject({ matchSize: '1v1', kind: 'nomad_first_vil_trial' });
  });

  it('水域双谓词严格分离：仅阿拉伯/竞技场 1v1 自动移除水体目标，仅通用允许求解水体目标', () => {
    const cases: readonly [string | null, MapMatchSize | null, boolean, boolean][] = [
      [null, null, false, true],
      ['arabia', '1v1', true, false],
      ['arena', '1v1', true, false],
      ['black-forest', '1v1', false, true],
      ['nomad', '1v1', false, false],
      ['arena', '4v4', false, false],
      ['islands', '1v1', false, false],
    ];
    for (const [mapId, size, expectedStrip, expectedSolve] of cases) {
      const cap = resolveSandboxMapCapability(mapId, size);
      expect(shouldAutoStripWaterGoals(cap), `strip:${mapId}:${size}`).toBe(expectedStrip);
      expect(canSolveWaterGoals(cap), `solve:${mapId}:${size}`).toBe(expectedSolve);
    }
  });

  it('src/domain/mapDetailHref.ts：1v1 直带、多人改用携带合法 src_*、回程 100% 还原原档且未知图返回 null', () => {
    // 1v1 直带
    expect(buildDomainMapSandboxHref('arabia', { size: '1v1', seed: 'max', herd: 'cow' })).toBe(
      '/sandbox?map=arabia&tier=max&herd=cow',
    );
    expect(buildDomainMapSandboxHref('arena', { size: '1v1', seed: 'min', herd: 'sheep' })).toBe(
      '/sandbox?map=arena&tier=min',
    );
    expect(buildDomainMapSandboxHref('black-forest', { size: '1v1', seed: 'typical', herd: 'cow' })).toBe(
      '/sandbox?map=black-forest&size=1v1&trial=bf_1v1&tier=typical&herd=cow',
    );
    expect(buildDomainMapSandboxHref('black-forest', { size: '1v1', seed: 'max', herd: 'sheep' })).toBe(
      '/sandbox?map=black-forest&size=1v1&trial=bf_1v1&tier=max',
    );
    expect(buildDomainMapSandboxHref('nomad', { size: '1v1', seed: 'min', role: 'pocket', herd: 'cow' })).toBe(
      '/sandbox?map=nomad&size=1v1&tier=min',
    );

    // 多人档明示改用 1v1：保留完整只读 src_*，绝不写 v=1 或目标键
    const arena3v3Href = buildDomainMapSandboxHref('arena', { size: '3v3', role: 'pocket', seed: 'min', herd: 'cow' });
    expect(arena3v3Href).toBe(
      '/sandbox?map=arena&tier=min&herd=cow&src_map=arena&src_size=3v3&src_role=pocket&src_seed=min&src_herd=cow',
    );
    expect(arena3v3Href).not.toContain('v=1');

    const bf4v4Href = buildDomainMapSandboxHref('black-forest', { size: '4v4', role: 'flank', seed: 'max', herd: 'cow' });
    expect(bf4v4Href).toBe(
      '/sandbox?map=black-forest&size=1v1&herd=cow&src_map=black-forest&src_size=4v4&src_seed=max&src_herd=cow',
    );
    expect(bf4v4Href).not.toContain('tier=');

    const nomad2v2Href = buildDomainMapSandboxHref('nomad', { size: '2v2', role: 'flank', seed: 'max', herd: 'cow' });
    expect(nomad2v2Href).toBe('/sandbox?map=nomad&size=1v1&tier=max&src_map=nomad&src_size=2v2&src_seed=max');
    expect(nomad2v2Href).not.toContain('src_role=');
    expect(nomad2v2Href).not.toContain('src_herd=');

    // 返回原资料链接：100% 还原
    expect(
      buildReturnToMapDetailHref({
        origin: { mapId: 'arena', mapNameZh: '竞技场', matchSize: '3v3', role: 'pocket', seed: 'min', herd: 'cow' },
        current: { mapId: 'arena', matchSize: '1v1', tier: 'typical', herd: 'sheep' },
      }),
    ).toBe('/maps?map=arena&size=3v3&role=pocket&seed=min&herd=cow');

    expect(
      buildReturnToMapDetailHref({
        origin: { mapId: 'black-forest', mapNameZh: '黑森林', matchSize: '4v4', seed: 'max' },
        current: { mapId: 'black-forest', matchSize: '1v1' },
      }),
    ).toBe('/maps?map=black-forest&seed=max');

    // 黑森林当前 1v1 无 origin 时回程补写 size=1v1（因默认 4v4）
    expect(
      buildReturnToMapDetailHref({
        current: { mapId: 'black-forest', matchSize: '1v1', herd: 'cow' },
      }),
    ).toBe('/maps?map=black-forest&size=1v1&herd=cow');

    // 游牧 2v2 原资料还原
    expect(
      buildReturnToMapDetailHref({
        origin: { mapId: 'nomad', mapNameZh: '标准游牧', matchSize: '2v2', seed: 'max' },
      }),
    ).toBe('/maps?map=nomad&size=2v2&seed=max');

    // 未建模目录图 four-lakes 4v4 还原
    expect(
      buildReturnToMapDetailHref({
        origin: { mapId: 'four-lakes', mapNameZh: '四片湖泊', matchSize: '4v4' },
      }),
    ).toBe('/maps?map=four-lakes&size=4v4');

    // 未知地图或空上下文绝不伪造链接
    expect(serializeCanonicalMapDetailParams({ mapId: 'not-a-map' })).toBeNull();
    expect(buildReturnToMapDetailHref({ origin: { mapId: 'not-a-map', mapNameZh: '未知', matchSize: '1v1' } })).toBeNull();
    expect(buildReturnToMapDetailHref({ current: { mapId: null, matchSize: null } })).toBeNull();

    // 核对真实模型存在
    expect(getMapPhysicalModel('black-forest', '1v1')).not.toBeNull();
  });

  it('virtual:map-catalog-lite 与 83 图目录全字段等价、<4500B、非默认图片退四元组并阻断回流', () => {
    const raw = buildMapCatalogLite();
    expect(Buffer.byteLength(JSON.stringify(raw), 'utf8')).toBeLessThan(4500);
    expect(MAP_CATALOG_LITE).toHaveLength(MAP_CATALOG.maps.length);
    for (const m of MAP_CATALOG.maps) {
      expect(MAP_CATALOG_LITE_BY_ID.get(m.id)).toEqual({ id: m.id, name: m.name, en: m.en, previewImage: m.preview.image });
    }
    const dir = mkdtempSync(join(tmpdir(), 'aoe2-maplite-'));
    try {
      mkdirSync(join(dir, 'data/game'), { recursive: true });
      const first = structuredClone(MAP_CATALOG.maps[0]!);
      first.preview.image = 'img/maps/custom.webp';
      writeFileSync(join(dir, 'data/game/mapCatalog.json'), JSON.stringify({ meta: MAP_CATALOG.meta, maps: [first] }));
      expect(buildMapCatalogLite(dir)).toEqual([[first.id, first.name, first.en, 'img/maps/custom.webp']]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const seen = new Set<string>(), q = [
      'src/data/mapCatalogLite.ts', 'src/domain/buildMapEnv.ts', 'src/domain/mapDetailHref.ts',
      'src/domain/sandboxMapCapability.ts', 'src/domain/sandboxStartConfig.ts', 'src/features/builds/custom/CustomBuildResult.tsx',
    ];
    while (q.length) {
      const f = q.shift()!;
      if (seen.has(f)) continue;
      seen.add(f);
      if (/\.(?:ts|tsx)$/.test(f)) for (const e of parseImports(resolve(f))) if (e.to && !e.dynamic && !e.typeOnly && !seen.has(e.to)) q.push(e.to);
    }
    expect([...seen].filter((f) => f === 'src/data/mapCatalog.ts' || f === 'data/game/mapCatalog.json')).toEqual([]);
  });
});
