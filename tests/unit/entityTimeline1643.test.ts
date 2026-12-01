import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assertTimelineShard,
  loadEntityTimeline,
  resolveTimelineTarget,
  safeTimelineSourceUrl,
  type EntitiesTimelineShard,
  type TimelineRecord,
  type UnitsTimelineShard,
} from '../../src/data/entityTimelines';
import * as patchHistoryData from '../../src/data/patchHistory';
import { parseLegacyHistoryBookmark } from '../../src/domain/patches';
import { LegacyCatalogRedirect } from '../../src/features/patches/LegacyCatalogRedirect';
import Patches from '../../src/features/patches/Patches';
import { img } from '../../src/shared/ui/art';
import { EntityTimeline } from '../../src/shared/ui/EntityTimeline';
import type { EntityTimelineState } from '../../src/shared/ui/useEntityTimeline';

const civsShard = JSON.parse(readFileSync('data/content/timelines/civs.json', 'utf8')) as EntitiesTimelineShard;
const unitsShard = JSON.parse(readFileSync('data/content/timelines/units.json', 'utf8')) as UnitsTimelineShard;
const buildingsShard = JSON.parse(readFileSync('data/content/timelines/buildings.json', 'utf8')) as EntitiesTimelineShard;

const okJsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('entityTimelines 加载器缓存、竞态与结构守卫', () => {
  it('按实体类型拉取单分片并复用缓存；失败后可重试且旧失败不淘汰新重试', async () => {
    let rejectFirst!: (reason?: unknown) => void;
    let resolveSecond!: (response: Response) => void;
    const firstPromise = new Promise<Response>((_, reject) => {
      rejectFirst = reject;
    });
    const secondPromise = new Promise<Response>((resolve) => {
      resolveSecond = resolve;
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(firstPromise).mockReturnValueOnce(secondPromise);

    const first = loadEntityTimeline('buildings', true);
    const second = loadEntityTimeline('buildings', true);
    rejectFirst(new Error('stale network failure'));
    await expect(first).rejects.toThrow('stale network failure');

    resolveSecond(okJsonResponse(buildingsShard));
    const loaded = await second;
    expect(loaded.meta.entityType).toBe('buildings');

    const cached = await loadEntityTimeline('buildings');
    expect(cached).toBe(loaded);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('非法 JSON 或类型不匹配的分片严格拒收', () => {
    expect(() => assertTimelineShard('civs', null)).toThrow();
    expect(() => assertTimelineShard('civs', { meta: { schemaVersion: 2, entityType: 'civs', releases: [] }, entities: {} })).toThrow();
    expect(() => assertTimelineShard('units', { meta: { schemaVersion: 1, entityType: 'civs', releases: [] }, idToPage: {}, pages: {} })).toThrow();
    expect(() => assertTimelineShard('units', { meta: { schemaVersion: 1, entityType: 'units', releases: [] }, entities: {} })).toThrow();
    expect(assertTimelineShard('civs', civsShard)).toBe(civsShard);
  });

  it('safeTimelineSourceUrl 仅放行 https://seicing.com/html/aoe2/ 且拒绝凭据与异域链接', () => {
    expect(safeTimelineSourceUrl('https://seicing.com/html/aoe2/index-aoe2.html')).toBe('https://seicing.com/html/aoe2/index-aoe2.html');
    expect(safeTimelineSourceUrl('http://seicing.com/html/aoe2/index-aoe2.html')).toBeNull();
    expect(safeTimelineSourceUrl('https://example.com/html/aoe2/index-aoe2.html')).toBeNull();
    expect(safeTimelineSourceUrl('https://user:pass@seicing.com/html/aoe2/index-aoe2.html')).toBeNull();
    expect(safeTimelineSourceUrl('https://seicing.com/other/path')).toBeNull();
    expect(safeTimelineSourceUrl('not-a-url')).toBeNull();
  });
});

describe('resolveTimelineTarget 与 EntityTimeline 四态及 8 组 no-log 共享页渲染', () => {
  it('覆盖 56 文明、38 建筑、253 单位（含 5 个 .form 子形态）与 67 共享页动态判定', () => {
    expect(Object.keys(civsShard.entities)).toHaveLength(56);
    expect(Object.keys(buildingsShard.entities)).toHaveLength(38);
    expect(Object.keys(unitsShard.idToPage)).toHaveLength(253);

    expect(resolveTimelineTarget('civs', civsShard, 'Chinese')?.isSharedPage).toBe(false);
    expect(resolveTimelineTarget('buildings', buildingsShard, '79')?.isSharedPage).toBe(false);

    for (const subformId of ['1252', '1253', '1738', '1740', '1980']) {
      const target = resolveTimelineTarget('units', unitsShard, subformId);
      expect(target, `subform ${subformId}`).not.toBeNull();
      expect(target!.isSharedPage).toBe(true);
    }

    const sharedPages = new Set<string>();
    for (const [id, pageKey] of Object.entries(unitsShard.idToPage)) {
      if (resolveTimelineTarget('units', unitsShard, id)?.isSharedPage) sharedPages.add(pageKey);
    }
    expect(sharedPages.size).toBe(67);
    expect(resolveTimelineTarget('units', unitsShard, '38')?.isSharedPage).toBe(false);
    expect(resolveTimelineTarget('units', unitsShard, '1231')?.isSharedPage).toBe(true);
  });

  it('8 组 no-log 共享单位页渲染空态与来源链接，且绝不输出共享提示', () => {
    const noLogSharedIds = ['1920', '1922', '1959', '1961', '1968', '1970', '2566', '2568', '2582', '2584', '2705', '2706', '2708', '2709', '2711', '2712'];
    for (const unitId of noLogSharedIds) {
      const resolved = resolveTimelineTarget('units', unitsShard, unitId);
      expect(resolved).not.toBeNull();
      expect(resolved!.record.status).toBe('no-log');
      expect(resolved!.isSharedPage).toBe(true);

      const state: EntityTimelineState = {
        kind: 'units',
        entityKey: unitId,
        status: 'ready',
        record: resolved!.record,
        isSharedPage: resolved!.isSharedPage,
        retry: () => {},
      };
      const html = renderToStaticMarkup(createElement(EntityTimeline, { id: 'unit-history', headingLevel: 2, state }));
      expect(html).toContain('data-testid="et-empty"');
      expect(html).toContain('暂无已收录的平衡更新记录。');
      expect(html).toContain('seicing.com');
      expect(html).not.toContain('et-shared-note');
      expect(html).not.toContain('本页更新日志与同系列精锐或切换形态共享');
    }
  });

  it('有日志共享页渲染共享提示与无空 title 的 StatIcon，并覆盖加载中与失败态', () => {
    const okRecord: TimelineRecord = {
      sourceUrl: 'https://seicing.com/html/aoe2/unit/test',
      status: 'ok',
      groups: [{ release: 14, label: '维京传奇', entries: [{ versions: ['188329'], text: '成本从50食物下调到45食物' }] }],
    };
    const okHtml = renderToStaticMarkup(
      createElement(EntityTimeline, {
        id: 'unit-history',
        headingLevel: 2,
        state: { kind: 'units', entityKey: '1231', status: 'ready', record: okRecord, isSharedPage: true, retry: () => {} },
      }),
    );
    expect(okHtml).toContain('data-testid="et-shared-note"');
    expect(okHtml).toContain('alt=""');
    expect(okHtml).not.toContain('title=""');

    const civReadyHtml = renderToStaticMarkup(
      createElement(EntityTimeline, {
        id: 'patches',
        headingLevel: 2,
        state: { kind: 'civs', entityKey: 'Chinese', status: 'ready', record: okRecord, isSharedPage: false, retry: () => {} },
      }),
    );
    expect(civReadyHtml).toContain('<h2 id="patches-title" class="et-title" tabindex="-1">更新日志</h2>');
    expect(civReadyHtml).toContain('<h3 class="et-group-title">维京传奇</h3>');
    expect(civReadyHtml).not.toContain('<h4 class="et-group-title">');

    const nestedHtml = renderToStaticMarkup(
      createElement(EntityTimeline, {
        id: 'nested-patches',
        headingLevel: 3,
        state: { kind: 'civs', entityKey: 'Chinese', status: 'ready', record: okRecord, isSharedPage: false, retry: () => {} },
      }),
    );
    expect(nestedHtml).toContain('<h3 id="nested-patches-title" class="et-title" tabindex="-1">更新日志</h3>');
    expect(nestedHtml).toContain('<h4 class="et-group-title">维京传奇</h4>');

    const loadingHtml = renderToStaticMarkup(
      createElement(EntityTimeline, {
        id: 'patches',
        headingLevel: 2,
        state: { kind: 'civs', entityKey: 'Chinese', status: 'loading', record: null, isSharedPage: false, retry: () => {} },
      }),
    );
    expect(loadingHtml).toContain('<h2 id="patches-title" class="et-title" tabindex="-1">更新日志</h2>');
    expect(loadingHtml).toContain('正在加载更新日志…');
    expect(loadingHtml).toContain('role="status"');

    const errorHtml = renderToStaticMarkup(
      createElement(EntityTimeline, {
        id: 'patches',
        headingLevel: 2,
        state: { kind: 'civs', entityKey: 'Chinese', status: 'error', record: null, isSharedPage: false, retry: () => {} },
      }),
    );
    expect(errorHtml).toContain('<h2 id="patches-title" class="et-title" tabindex="-1">更新日志</h2>');
    expect(errorHtml).toContain('更新日志加载失败，请稍后重试。');
    expect(errorHtml).toContain('role="alert"');
  });
});

describe('旧历史书签解析与兼容路由失败状态', () => {
  it('覆盖全部 6 类旧书签、多值/冲突拒收、空 @retired 与非 @retired 旧退役科技边界', () => {
    expect(parseLegacyHistoryBookmark(new URLSearchParams('obj=civ:chinese'))).toEqual({ type: 'civ', id: 'chinese', retired: false });
    expect(parseLegacyHistoryBookmark(new URLSearchParams('histEntity=civ/Franks'))).toEqual({ type: 'civ', id: 'Franks', retired: false });
    expect(parseLegacyHistoryBookmark(new URLSearchParams('obj=unit:1252'))).toEqual({ type: 'unit', id: '1252', retired: false });
    expect(parseLegacyHistoryBookmark(new URLSearchParams('histEntity=unit/1231'))).toEqual({ type: 'unit', id: '1231', retired: false });
    expect(parseLegacyHistoryBookmark(new URLSearchParams('obj=building:79'))).toEqual({ type: 'building', id: '79', retired: false });
    expect(parseLegacyHistoryBookmark(new URLSearchParams('histEntity=building/109'))).toEqual({ type: 'building', id: '109', retired: false });
    expect(parseLegacyHistoryBookmark(new URLSearchParams('obj=tech:435'))).toEqual({ type: 'tech', id: '435', retired: false });
    expect(parseLegacyHistoryBookmark(new URLSearchParams('histEntity=tech/22'))).toEqual({ type: 'tech', id: '22', retired: false });
    expect(parseLegacyHistoryBookmark(new URLSearchParams('obj=tech:716@retired'))).toEqual({ type: 'tech', id: '716', retired: true });
    expect(parseLegacyHistoryBookmark(new URLSearchParams('histEntity=tech/legacy-berserkergang@retired'))).toEqual({
      type: 'tech',
      id: 'legacy-berserkergang',
      retired: true,
    });

    // 无效参数、多值冲突、空 @retired 与非 @retired 旧科技 slug 均拒收
    expect(parseLegacyHistoryBookmark(new URLSearchParams('obj=foo:1'))).toBeNull();
    expect(parseLegacyHistoryBookmark(new URLSearchParams('obj=civ:a&obj=civ:b'))).toBeNull();
    expect(parseLegacyHistoryBookmark(new URLSearchParams('obj=civ:Franks&histEntity=civ/Chinese'))).toBeNull();
    expect(parseLegacyHistoryBookmark(new URLSearchParams('obj=tech:@retired'))).toBeNull();
    expect(parseLegacyHistoryBookmark(new URLSearchParams('histEntity=tech/@retired'))).toBeNull();
    expect(parseLegacyHistoryBookmark(new URLSearchParams('obj=tech:legacy-berserkergang'))).toBeNull();
    // 不含 @retired 的旧退役数字科技 id 按常规在册科技解析，数据就绪后由目录判断落点
    expect(parseLegacyHistoryBookmark(new URLSearchParams('obj=tech:716'))).toEqual({ type: 'tech', id: '716', retired: false });
  });

  it('在册目标仍在等待目录加载时显示等待状态', () => {
    const html = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/patches?obj=unit:1252' },
        createElement(LegacyCatalogRedirect, { target: { type: 'unit', id: '1252', retired: false } }),
      ),
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('正在解析实体历史书签');
    expect(html).not.toContain('role="alert"');
  });

  it('退役科技档案加载失败保留原书签并提供可访问重试', () => {
    const retry = vi.fn();
    vi.spyOn(patchHistoryData, 'usePatchArchives').mockReturnValue({
      archives: null,
      error: true,
      retry,
    });
    let renderer: ReactTestRenderer;
    act(() => {
      renderer = create(
        createElement(StaticRouter, { location: '/patches?obj=tech:716@retired' }, createElement(Patches)),
      );
    });
    const html = JSON.stringify(renderer!.toJSON());
    expect(html).toContain('role":"alert"');
    expect(html).toContain('暂时无法解析此旧书签');
    expect(renderer!.root.findByType('button').props.children).toBe('重试');
    act(() => renderer!.root.findByType('button').props.onClick());
    act(() => renderer!.root.findByType('button').props.onClick());
    expect(retry).toHaveBeenCalledTimes(2);
    expect(renderer!.root.findByType('button').props.children).toBe('重试');
    act(() => renderer!.unmount());
  });
});

describe('EntityTimeline 15 档 DLC 图标节点、兜底与 onError 降级（issue 1670）', () => {
  const makeState = (groups: TimelineRecord['groups'], status: TimelineRecord['status'] = 'ok'): EntityTimelineState => ({
    kind: 'units',
    entityKey: '83',
    status: 'ready',
    record: { sourceUrl: 'https://seicing.com/html/aoe2/unit/villager', status, groups },
    isSharedPage: false,
    retry: () => {},
  });

  it('SSR 渲染有图资料片纯装饰 img 节点（相对子路径、无 title/链接）与成王败寇/未知/空态兜底', () => {
    const imgPairs: readonly [number, string, number][] = [
      [14, '维京传奇', 13],
      [12, '三国', 11],
      [5, '最后的可汗', 5],
      [0, '国王时代', 0],
    ];
    for (const [release, label, dlcIdx] of imgPairs) {
      const html = renderToStaticMarkup(
        createElement(EntityTimeline, {
          id: 'unit-history',
          headingLevel: 2,
          state: makeState([{ release, label, entries: [{ versions: ['188329'], text: '生命值提升' }] }]),
        }),
      );
      expect(html).toContain('<span class="et-node" aria-hidden="true">');
      const imgMatch = html.match(/<img[^>]*class="et-node-img"[^>]*>/);
      expect(imgMatch, `release ${release}`).not.toBeNull();
      const imgTag = imgMatch![0];
      expect(imgTag).toContain('alt=""');
      expect(imgTag).toContain('width="24"');
      expect(imgTag).toContain('height="24"');
      expect(imgTag).toContain('loading="lazy"');
      expect(imgTag).toContain('decoding="async"');
      expect(imgTag).not.toContain('title=');
      const srcMatch = imgTag.match(/src="([^"]+)"/);
      expect(srcMatch).not.toBeNull();
      const src = srcMatch![1]!;
      expect(src).toBe(img(`dlc/${dlcIdx}.webp`));
      expect(src.startsWith('/assets/')).toBe(false);
      expect(src).toMatch(/(?:^|\/)img\/dlc\/\d+\.webp$/);
      const nodeHtml = html.match(/<span class="et-node" aria-hidden="true">[\s\S]*?<\/span>/)?.[0] ?? '';
      expect(nodeHtml).not.toContain('<a ');
    }

    const fallbackHtml = renderToStaticMarkup(
      createElement(EntityTimeline, {
        id: 'building-history',
        headingLevel: 2,
        state: makeState([
          { release: 11, label: '成王败寇', entries: [{ versions: ['111772'], text: '防御调整' }] },
          { release: 99, label: '未知资料片', entries: [{ versions: ['199999'], text: '未知版本' }] },
        ]),
      }),
    );
    expect(fallbackHtml.match(/class="et-node"/g)).toHaveLength(2);
    expect(fallbackHtml).not.toContain('et-node-img');
    expect(fallbackHtml).not.toContain('img/dlc/');
    expect(fallbackHtml.match(/et-node-ic/g)).toHaveLength(2);
    expect(fallbackHtml.match(/lucide-swords/g)).toHaveLength(2);

    const noLogHtml = renderToStaticMarkup(
      createElement(EntityTimeline, {
        id: 'patches',
        headingLevel: 2,
        state: makeState([], 'no-log'),
      }),
    );
    expect(noLogHtml).toContain('<h2 id="patches-title" class="et-title" tabindex="-1">更新日志</h2>');
    expect(noLogHtml).not.toContain('et-node');
    expect(noLogHtml).not.toContain('img/dlc/');
  });

  it('运行期 onError 立即卸载破损 img 并降级为 swords，切换 release 后经 key 重挂载干净重置', () => {
    const buildElement = (release: number, label: string) =>
      createElement(EntityTimeline, {
        id: 'unit-history',
        headingLevel: 2,
        state: makeState([{ release, label, entries: [{ versions: ['188329'], text: '生命值调整' }] }]),
      });

    let view: ReactTestRenderer | undefined;
    try {
      act(() => {
        view = create(buildElement(14, '维京传奇'));
      });
      const findImgs = () => view!.root.findAll((node) => node.type === 'img' && node.props.className === 'et-node-img');
      const findFallbackSvgs = () =>
        view!.root.findAll((node) => node.type === 'svg' && typeof node.props.className === 'string' && /\bet-node-ic\b/.test(node.props.className));

      const initialImgs = findImgs();
      expect(initialImgs).toHaveLength(1);
      expect(String(initialImgs[0]!.props.src)).toContain('img/dlc/13.webp');
      expect(String(initialImgs[0]!.props.src).startsWith('/assets/')).toBe(false);
      expect(findFallbackSvgs()).toHaveLength(0);

      act(() => {
        initialImgs[0]!.props.onError();
      });
      expect(findImgs()).toHaveLength(0);
      expect(findFallbackSvgs()).toHaveLength(1);
      expect(view!.root.findAll((node) => node.type === 'li' && node.props.className === 'et-group is-latest')).toHaveLength(1);

      act(() => {
        view!.update(buildElement(12, '三国'));
      });
      const switchedImgs = findImgs();
      expect(switchedImgs).toHaveLength(1);
      expect(String(switchedImgs[0]!.props.src)).toContain('img/dlc/11.webp');
      expect(String(switchedImgs[0]!.props.src).startsWith('/assets/')).toBe(false);
      expect(findFallbackSvgs()).toHaveLength(0);

      // A(fail) -> B -> A 往返切回时凭 key={src} 重挂载，无 stale failed 残留
      act(() => {
        view!.update(buildElement(14, '维京传奇'));
      });
      const restoredImgs = findImgs();
      expect(restoredImgs).toHaveLength(1);
      expect(String(restoredImgs[0]!.props.src)).toContain('img/dlc/13.webp');
      expect(findFallbackSvgs()).toHaveLength(0);
    } finally {
      if (view) act(() => view!.unmount());
    }
  });
});
