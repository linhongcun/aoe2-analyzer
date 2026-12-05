import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TIMELINE_IMPACTS,
  assertTimelineShard,
  isTimelineImpact,
  loadEntityTimeline,
  resolveTimelineTarget,
  safeTimelineSourceUrl,
  type EntitiesTimelineShard,
  type TimelineImpact,
  type TimelineRecord,
  type UnitsTimelineShard,
} from '../../src/data/entityTimelines';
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

  it('TIMELINE_IMPACTS 与 isTimelineImpact 仅放行四档合法字面量', () => {
    expect(TIMELINE_IMPACTS).toEqual(['buff', 'nerf', 'rework', 'other']);
    const validSamples: readonly TimelineImpact[] = ['buff', 'nerf', 'rework', 'other'];
    for (const val of validSamples) {
      expect(isTimelineImpact(val), val).toBe(true);
    }
    const invalidSamples: readonly unknown[] = ['', 'unknown', 'BUFF', 'Nerf', 'buff ', null, undefined, 123, {}, []];
    for (const val of invalidSamples) {
      expect(isTimelineImpact(val), String(val)).toBe(false);
    }
  });

  it('非法 JSON、类型不匹配或缺失/非法 impact 的分片严格拒收，真实三片全部通过', () => {
    expect(() => assertTimelineShard('civs', null)).toThrow('更新日志格式无效');
    expect(() => assertTimelineShard('civs', { meta: { schemaVersion: 2, entityType: 'civs', releases: [] }, entities: {} })).toThrow('更新日志格式无效');
    expect(() => assertTimelineShard('units', { meta: { schemaVersion: 1, entityType: 'civs', releases: [] }, idToPage: {}, pages: {} })).toThrow(
      '更新日志格式无效',
    );
    expect(() => assertTimelineShard('units', { meta: { schemaVersion: 1, entityType: 'units', releases: [] }, entities: {} })).toThrow('更新日志格式无效');

    const makeCivShard = (entry: Record<string, unknown>) => ({
      meta: { schemaVersion: 1, entityType: 'civs', releases: ['国王时代'] },
      entities: {
        Chinese: {
          sourceUrl: 'https://seicing.com/html/aoe2/2/中国.html',
          status: 'ok',
          groups: [{ release: 0, label: '国王时代', entries: [entry] }],
        },
      },
    });

    expect(() => assertTimelineShard('civs', makeCivShard({ versions: [], text: '缺 impact' }))).toThrow('更新日志格式无效');
    for (const badImpact of ['unknown', '', null, 123, 'BUFF', undefined]) {
      expect(() => assertTimelineShard('civs', makeCivShard({ versions: [], text: '非法 impact', impact: badImpact }))).toThrow('更新日志格式无效');
    }
    expect(() => assertTimelineShard('civs', makeCivShard({ versions: '188329', text: '非数组 versions', impact: 'buff' }))).toThrow('更新日志格式无效');
    expect(() => assertTimelineShard('civs', makeCivShard({ versions: [188329], text: '非字符串 version', impact: 'buff' }))).toThrow('更新日志格式无效');
    expect(() => assertTimelineShard('civs', makeCivShard({ versions: [], text: 42, impact: 'buff' }))).toThrow('更新日志格式无效');
    expect(() =>
      assertTimelineShard('civs', {
        meta: { schemaVersion: 1, entityType: 'civs', releases: ['国王时代'] },
        entities: { Chinese: null },
      }),
    ).toThrow('更新日志格式无效');
    expect(() =>
      assertTimelineShard('civs', {
        meta: { schemaVersion: 1, entityType: 'civs', releases: ['国王时代'] },
        entities: {
          Chinese: {
            sourceUrl: 'https://seicing.com/html/aoe2/2/中国.html',
            status: 'broken',
            groups: [],
          },
        },
      }),
    ).toThrow('更新日志格式无效');
    expect(() =>
      assertTimelineShard('units', {
        meta: { schemaVersion: 1, entityType: 'units', releases: ['国王时代'] },
        idToPage: { '1': '测试' },
        pages: {
          测试: {
            sourceUrl: 'https://seicing.com/html/aoe2/unit/测试.html',
            status: 'ok',
            groups: [{ release: '0', label: '国王时代', entries: [] }],
          },
        },
      }),
    ).toThrow('更新日志格式无效');

    expect(assertTimelineShard('civs', civsShard)).toBe(civsShard);
    expect(assertTimelineShard('units', unitsShard)).toBe(unitsShard);
    expect(assertTimelineShard('buildings', buildingsShard)).toBe(buildingsShard);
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
      groups: [{ release: 14, label: '维京传奇', entries: [{ versions: ['188329'], text: '成本从50食物下调到45食物', impact: 'buff' }] }],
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

describe('EntityTimeline 展示层重复版本前缀精简渲染（Issue 1806）', () => {
  it('SSR 端到端输出去重正文、文明冒号、资源/对比胶囊、多版本与句中反例及空正文兜底', () => {
    const record: TimelineRecord = {
      sourceUrl: 'https://seicing.com/html/aoe2/unit/test',
      status: 'ok',
      groups: [
        {
          release: 12,
          label: '三国',
          entries: [
            { versions: ['185872'], text: '185872版本补丁后，战车训练时间从20秒上调到24秒', impact: 'nerf' },
            { versions: ['141935'], text: '罗马：141935版本更新后，失去纵火', impact: 'nerf' },
            { versions: ['81058'], text: '81058版本后，供给研发时间从35秒下调到20秒，成本从150食物100黄金下调到75食物75黄金', impact: 'buff' },
            { versions: ['39284', '42848'], text: '葡萄牙：39284版本后，黄金成本减少20%，42848版本后，受益的科技研究速度+30%', impact: 'buff' },
            { versions: ['4.8'], text: '无法建造爆破筏，4.8版本后可以建造', impact: 'buff' },
            { versions: ['99999'], text: '99999版本补丁后，  ', impact: 'other' },
          ],
        },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(EntityTimeline, {
        id: 'unit-history',
        headingLevel: 2,
        state: { kind: 'units', entityKey: 'test', status: 'ready', record, isSharedPage: false, retry: () => {} },
      }),
    );
    const visible = html.replace(/<[^>]+>/g, '');

    expect(html.match(/class="et-ver num nw"/g)).toHaveLength(7);
    expect(html.match(/class="et-res nw"/g)).toHaveLength(4);
    expect(html).toContain('class="et-old"');
    expect(html).toContain('class="et-new"');
    expect(visible).toContain('战车训练时间从20秒上调到24秒');
    expect(visible).toContain('罗马：失去纵火');
    expect(visible).toContain('供给研发时间从35秒下调到20秒，成本从150食物100黄金下调到75食物75黄金');
    expect(visible).toContain('葡萄牙：39284版本后，黄金成本减少20%，42848版本后，受益的科技研究速度+30%');
    expect(visible).toContain('无法建造爆破筏，4.8版本后可以建造');
    expect(visible).toContain('99999版本补丁后，');
    expect(visible).not.toContain('185872版本补丁后，战车训练时间');
    expect(visible).not.toContain('罗马：141935版本更新后');
    expect(visible).not.toContain('81058版本后，供给研发时间');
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
          state: makeState([{ release, label, entries: [{ versions: ['188329'], text: '生命值提升', impact: 'buff' }] }]),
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
          { release: 11, label: '成王败寇', entries: [{ versions: ['111772'], text: '防御调整', impact: 'rework' }] },
          { release: 99, label: '未知资料片', entries: [{ versions: ['199999'], text: '未知版本', impact: 'other' }] },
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
        state: makeState([{ release, label, entries: [{ versions: ['188329'], text: '生命值调整', impact: 'rework' }] }]),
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

describe('EntityTimeline 语义徽章与单分类/零记录 SSR 边界（issue 1876）', () => {
  const ready = (kind: EntityTimelineState['kind'], entityKey: string, record: TimelineRecord, isSharedPage = false): EntityTimelineState => ({
    kind,
    entityKey,
    status: 'ready',
    record,
    isSharedPage,
    retry: () => {},
  });

  it('单分类（骡车）与 19 个零记录页隐藏筛选栏，多分类兵营输出全部 4 档徽章与 5 枚胶囊', () => {
    const muleHtml = renderToStaticMarkup(
      createElement(EntityTimeline, { id: 'building-history', headingLevel: 2, state: ready('buildings', '1808', buildingsShard.entities['1808']!) }),
    );
    expect(muleHtml).toContain('class="et-count"');
    expect(muleHtml).toContain('class="et-impact is-buff nw" data-impact="buff">增强<');
    expect(muleHtml).not.toContain('data-testid="et-filters"');

    const emptyRecords: readonly (readonly [EntityTimelineState['kind'], string, TimelineRecord, boolean])[] = [
      ...Object.entries(civsShard.entities)
        .filter(([, r]) => r.status === 'no-log' || r.groups.length === 0)
        .map(([k, r]) => ['civs', k, r, false] as const),
      ...Object.entries(unitsShard.pages)
        .filter(([, r]) => r.status === 'no-log' || r.groups.length === 0)
        .map(([k, r]) => ['units', k, r, true] as const),
      ...Object.entries(buildingsShard.entities)
        .filter(([, r]) => r.status === 'no-log' || r.groups.length === 0)
        .map(([k, r]) => ['buildings', k, r, false] as const),
    ];
    expect(emptyRecords).toHaveLength(19);
    for (const [kind, key, rec, shared] of emptyRecords) {
      const html = renderToStaticMarkup(createElement(EntityTimeline, { id: 'empty-history', headingLevel: 2, state: ready(kind, key, rec, shared) }));
      expect(html, `${kind}/${key}`).toContain('data-testid="et-empty"');
      expect(html, `${kind}/${key}`).not.toContain('class="et-count"');
      expect(html, `${kind}/${key}`).not.toContain('data-testid="et-filters"');
      expect(html, `${kind}/${key}`).not.toContain('et-impact');
    }

    const barracksHtml = renderToStaticMarkup(
      createElement(EntityTimeline, { id: 'building-history', headingLevel: 2, state: ready('buildings', '12', buildingsShard.entities['12']!) }),
    );
    expect(barracksHtml).toContain('data-testid="et-filters"');
    for (const [filter, count] of [
      ['all', '34'],
      ['buff', '12'],
      ['nerf', '4'],
      ['rework', '4'],
      ['other', '14'],
    ] as const) {
      expect(barracksHtml).toContain(`data-filter="${filter}"`);
      expect(barracksHtml).toContain(`class="et-filter-count num nw">${count}<`);
    }
    for (const [impact, label] of [
      ['buff', '增强'],
      ['nerf', '削弱'],
      ['rework', '调整'],
      ['other', '其他'],
    ] as const) {
      expect(barracksHtml).toContain(`class="et-impact is-${impact} nw" data-impact="${impact}">${label}<`);
    }
  });
});
