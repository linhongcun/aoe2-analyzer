import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import {
  assertTimelineVersions,
  loadTimelineVersions,
  lookupTimelineReleaseDate,
  lookupTimelineVersion,
  safeOfficialPatchUrl,
  type EntitiesTimelineShard,
  type TimelineRecord,
  type TimelineVersionsMeta,
  type UnitsTimelineShard,
} from '../../src/data/entityTimelines';
import { EntityTimeline } from '../../src/shared/ui/EntityTimeline';
import type { EntityTimelineState } from '../../src/shared/ui/useEntityTimeline';

const VERSIONS_PATH = 'data/content/timelines/versions.json';
const versionsData = JSON.parse(readFileSync(VERSIONS_PATH, 'utf8')) as TimelineVersionsMeta;
const civsShard = JSON.parse(readFileSync('data/content/timelines/civs.json', 'utf8')) as EntitiesTimelineShard;
const unitsShard = JSON.parse(readFileSync('data/content/timelines/units.json', 'utf8')) as UnitsTimelineShard;
const buildingsShard = JSON.parse(readFileSync('data/content/timelines/buildings.json', 'utf8')) as EntitiesTimelineShard;

const okJsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

function cloneVersions(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(versionsData)) as Record<string, unknown>;
}

function compareVersionKeys(a: string, b: string): number {
  const keyOf = (ver: string): readonly [number, number, number, number] => {
    if (/^[0-9]{5,6}$/.test(ver)) return [0, -Number(ver), 0, 0];
    const m = /^([0-9]+)\.([0-9]+)([a-z])?$/.exec(ver);
    if (!m) throw new Error(`invalid version ${ver}`);
    return [1, -Number(m[1]), -Number(m[2]), -(m[3] ? m[3].charCodeAt(0) : 0)];
  };
  const ka = keyOf(a);
  const kb = keyOf(b);
  for (let i = 0; i < 4; i += 1) {
    if (ka[i]! !== kb[i]!) return ka[i]! - kb[i]!;
  }
  return 0;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('issue 1930 版本元数据表、Ajv2020 Schema 与键序契约', () => {
  it('真实 versions.json 通过 Schema 校验、100% 覆盖 15 时代与 55 唯一版本且键序一致', () => {
    const res = validateDocument(VERSIONS_PATH, versionsData);
    expect(res.valid).toBe(true);
    expect(res.problems).toEqual([]);

    expect(versionsData.releases.map((r) => r.label)).toEqual(civsShard.meta.releases);
    expect(versionsData.releases.map((r) => r.label)).toEqual(unitsShard.meta.releases);
    expect(versionsData.releases.map((r) => r.label)).toEqual(buildingsShard.meta.releases);

    const shardVersions = new Set<string>();
    const collect = (records: Readonly<Record<string, TimelineRecord>>) => {
      for (const rec of Object.values(records)) {
        for (const group of rec.groups) {
          for (const entry of group.entries) {
            for (const ver of entry.versions) shardVersions.add(ver);
          }
        }
      }
    };
    collect(civsShard.entities);
    collect(unitsShard.pages);
    collect(buildingsShard.entities);

    const rawText = readFileSync(VERSIONS_PATH, 'utf8');
    const versionsBlock = rawText.slice(rawText.indexOf('"versions": {'));
    const rawFileKeys = [...versionsBlock.matchAll(/^ {4}"([^"]+)": \{$/gm)].map((m) => m[1]!);
    const actualKeys = Object.keys(versionsData.versions);
    expect(shardVersions.size).toBe(55);
    expect(actualKeys).toHaveLength(55);
    expect(rawFileKeys).toHaveLength(55);
    expect(new Set(actualKeys)).toEqual(shardVersions);
    expect(rawFileKeys).toEqual([...rawFileKeys].sort(compareVersionKeys));
  });

  it('16 类 Schema 负向变异全部拒收', () => {
    const mutations: readonly [string, (doc: Record<string, unknown>) => void][] = [
      ['schemaVersion 非 1', (d) => ((d.meta as Record<string, unknown>).schemaVersion = 2)],
      ['schemaVersion 布尔真值', (d) => ((d.meta as Record<string, unknown>).schemaVersion = true)],
      ['meta 附加 generatedBy', (d) => ((d.meta as Record<string, unknown>).generatedBy = 'scripts/timeline_versions_sync.py')],
      ['officialApiUrl 篡改', (d) => ((d.meta as Record<string, unknown>).officialApiUrl = 'https://example.com/wp-json')],
      ['releases 少 1 项', (d) => (d.releases as unknown[]).pop()],
      ['releases 错名', (d) => ((d.releases as Record<string, unknown>[])[0]!.label = '征服者')],
      ['releases 非法月份 2025-13', (d) => ((d.releases as Record<string, unknown>[])[0]!.date = '2025-13')],
      ['顶层未知字段', (d) => (d.extra = true)],
      ['非法版本号键', (d) => ((d.versions as Record<string, unknown>)['bad-ver'] = { date: null, officialUrl: null })],
      ['条目多余字段', (d) => ((d.versions as Record<string, Record<string, unknown>>)['188329']!.extra = 'x')],
      ['非法日期格式', (d) => ((d.versions as Record<string, Record<string, unknown>>)['188329']!.date = '2026/10/27')],
      ['resolvedVersion 缺 note', (d) => delete (d.versions as Record<string, Record<string, unknown>>)['151401']!.note],
      ['resolvedVersion 配 null URL', (d) => ((d.versions as Record<string, Record<string, unknown>>)['151401']!.officialUrl = null)],
      [
        'officialUrl 非 https',
        (d) => ((d.versions as Record<string, Record<string, unknown>>)['188329']!.officialUrl = 'http://www.ageofempires.com/news/foo/'),
      ],
      [
        'officialUrl 大写主机与双斜杠',
        (d) => ((d.versions as Record<string, Record<string, unknown>>)['188329']!.officialUrl = 'https://WWW.AGEOFEMPIRES.COM/news//'),
      ],
      [
        'officialUrl 含裸 ? 或 <script>',
        (d) => ((d.versions as Record<string, Record<string, unknown>>)['188329']!.officialUrl = 'https://www.ageofempires.com/news/foo/?'),
      ],
    ];

    for (const [label, mutate] of mutations) {
      const bad = cloneVersions();
      mutate(bad);
      expect(validateDocument(VERSIONS_PATH, bad).valid, label).toBe(false);
    }
  });
});

describe('issue 1930 safeOfficialPatchUrl、结构守卫与异步加载缓存韧性', () => {
  it('safeOfficialPatchUrl 放行全部 49 条真实官方链接并拒绝全套非法 URL 矩阵', () => {
    const realUrls = Object.values(versionsData.versions)
      .map((entry) => entry.officialUrl)
      .filter((url): url is string => typeof url === 'string');
    expect(realUrls).toHaveLength(49);
    for (const url of realUrls) {
      expect(safeOfficialPatchUrl(url), url).toBe(url);
    }

    const ctrl = String.fromCharCode(0);
    const tab = String.fromCharCode(9);
    const badUrls = [
      '',
      'not-a-url',
      'http://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-188329/',
      'https://ageofempires.com/news/age-of-empires-ii-definitive-edition-update-188329/',
      'https://WWW.AGEOFEMPIRES.COM/news/foo/',
      'https://sub.www.ageofempires.com/news/foo/',
      'https://evil.example/news/foo/',
      'https://www.ageofempires.com:/news/foo/',
      'https://www.ageofempires.com:443/news/foo/',
      'https://www.ageofempires.com:8443/news/foo/',
      'https://user:pass@www.ageofempires.com/news/foo/',
      'https://www.ageofempires.com/news/',
      'https://www.ageofempires.com/news//',
      'https://www.ageofempires.com/games/aoe2/',
      'https://www.ageofempires.com/news/foo/?',
      'https://www.ageofempires.com/news/foo/#',
      'https://www.ageofempires.com/news/foo/?a=1',
      'https://www.ageofempires.com/news/foo/#section',
      'https://www.ageofempires.com/news/foo<script>',
      'https://www.ageofempires.com/news/..',
      'https://www.ageofempires.com/news/%2e%2e/secret',
      'https://www.ageofempires.com/news/foo\\bar',
      'https://www.ageofempires.com/news/foo bar/',
      `https://www.ageofempires.com/news/foo${ctrl}/`,
      `https://www.ageofempires.com/news/foo${tab}/`,
    ];
    for (const bad of badUrls) {
      expect(safeOfficialPatchUrl(bad), bad).toBeNull();
    }
  });

  it('assertTimelineVersions 与安全查表守卫正确处理正常值、非法结构与原型键', () => {
    expect(assertTimelineVersions(versionsData)).toBe(versionsData);
    expect(() => assertTimelineVersions(null)).toThrow('更新日志版本元数据格式无效');
    expect(() => assertTimelineVersions({ meta: { schemaVersion: 2, source: 's', officialApiUrl: 'u', syncedAt: 't' }, releases: [], versions: {} })).toThrow(
      '更新日志版本元数据格式无效',
    );
    expect(() =>
      assertTimelineVersions({
        meta: versionsData.meta,
        releases: [{ label: '国王时代', date: '1999-13' }],
        versions: {},
      }),
    ).toThrow('更新日志版本元数据格式无效');
    expect(() =>
      assertTimelineVersions({
        meta: versionsData.meta,
        releases: versionsData.releases,
        versions: { '188329': { date: 'bad-date', officialUrl: null } },
      }),
    ).toThrow('更新日志版本元数据格式无效');
    expect(() =>
      assertTimelineVersions({
        meta: versionsData.meta,
        releases: versionsData.releases,
        versions: { '188329': { date: null, officialUrl: 123 } },
      }),
    ).toThrow('更新日志版本元数据格式无效');

    expect(lookupTimelineReleaseDate(versionsData, 0)).toBe('1999-09');
    expect(lookupTimelineReleaseDate(versionsData, 14)).toBe('2026-09');
    expect(lookupTimelineReleaseDate(versionsData, -1)).toBeNull();
    expect(lookupTimelineReleaseDate(versionsData, 15)).toBeNull();
    expect(lookupTimelineReleaseDate(null, 0)).toBeNull();

    expect(lookupTimelineVersion(versionsData, '188329')?.date).toBe('2026-10-27');
    expect(lookupTimelineVersion(versionsData, 'toString')).toBeNull();
    expect(lookupTimelineVersion(versionsData, '__proto__')).toBeNull();
    expect(lookupTimelineVersion(undefined, '188329')).toBeNull();
  });

  it('loadTimelineVersions 并发去重、成功缓存、失败静默返回 null 可恢复且旧失败不淘汰新重试', async () => {
    // 1. 并发去重 + 成功缓存
    const fetchOk = vi.spyOn(globalThis, 'fetch').mockResolvedValue(okJsonResponse(versionsData));
    const [p1, p2] = await Promise.all([loadTimelineVersions(true), loadTimelineVersions()]);
    expect(p1).toEqual(versionsData);
    expect(p2).toBe(p1);
    expect(fetchOk).toHaveBeenCalledTimes(1);
    expect(await loadTimelineVersions()).toBe(p1);
    expect(fetchOk).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();

    // 2. 500 / 网络异常 / 坏 JSON 静默返回 null 且清缓存后恢复
    const fetchFlaky = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('err', { status: 500 }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(okJsonResponse({ broken: true }))
      .mockResolvedValueOnce(okJsonResponse(versionsData));

    expect(await loadTimelineVersions(true)).toBeNull();
    expect(await loadTimelineVersions()).toBeNull();
    expect(await loadTimelineVersions()).toBeNull();
    const recovered = await loadTimelineVersions();
    expect(recovered?.releases).toHaveLength(15);
    expect(fetchFlaky).toHaveBeenCalledTimes(4);
    vi.restoreAllMocks();

    // 3. 竞态回归：旧失败不淘汰新重试缓存
    let rejectFirst!: (err: unknown) => void;
    let resolveSecond!: (resp: Response) => void;
    const firstResp = new Promise<Response>((_, reject) => {
      rejectFirst = reject;
    });
    const secondResp = new Promise<Response>((resolve) => {
      resolveSecond = resolve;
    });
    const fetchRace = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(firstResp).mockReturnValueOnce(secondResp);

    const first = loadTimelineVersions(true);
    const second = loadTimelineVersions(true);
    rejectFirst(new Error('stale failure'));
    expect(await first).toBeNull();

    resolveSecond(okJsonResponse(versionsData));
    const loaded = await second;
    expect(loaded?.meta.schemaVersion).toBe(1);
    expect(await loadTimelineVersions()).toBe(loaded);
    expect(fetchRace).toHaveBeenCalledTimes(2);
  });
});

describe('issue 1930 EntityTimeline SSR 三态渲染、页脚独立门控与降级态', () => {
  const renderTimeline = (state: EntityTimelineState) => renderToStaticMarkup(createElement(EntityTimeline, { id: 'patches', headingLevel: 2, state }));

  it('覆盖态 A（常规/无日期兜底/别名映射）、态 B（仅日期与非法 URL 拦截降级）、态 C（纯徽章）', () => {
    const customVersions: TimelineVersionsMeta = {
      meta: versionsData.meta,
      releases: versionsData.releases,
      versions: {
        ...versionsData.versions,
        '99991': {
          date: null,
          officialUrl: 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-99991/',
        },
        '99992': {
          date: '2025-01-15',
          officialUrl: 'https://evil.example/news/fake/',
        },
        '99993': {
          date: null,
          officialUrl: 'javascript:alert(1)',
        },
        '99994': {
          date: null,
          officialUrl: 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-99994/',
          resolvedVersion: '99995',
          note: '测试映射',
        },
      },
    };
    const record: TimelineRecord = {
      sourceUrl: 'https://seicing.com/html/aoe2/2/柏柏尔.html',
      status: 'ok',
      groups: [
        {
          release: 13,
          label: '最后的酋长',
          entries: [
            { versions: ['188329', '5.3', '5.2'], text: '官方直达', impact: 'buff' },
            { versions: ['151401', '36909', '47725'], text: '别名映射', impact: 'rework' },
            { versions: ['99991', '99994'], text: '无日期外链兜底', impact: 'other' },
          ],
        },
        {
          release: 3,
          label: '非洲王国',
          entries: [
            { versions: ['4.8', '1.0b', '99992'], text: '仅日期态 B', impact: 'nerf' },
            { versions: ['158894', '4.8b', '99993'], text: '纯版本号态 C', impact: 'other' },
          ],
        },
      ],
    };
    const html = renderTimeline({
      kind: 'civs',
      entityKey: 'Berbers',
      status: 'ready',
      record,
      isSharedPage: false,
      versions: customVersions,
      retry: () => {},
    });

    // 时代发售年月
    expect(html).toContain('<span class="et-group-date nw"><span class="num">2026-02</span> 发售</span>');
    expect(html).toContain('<span class="et-group-date nw"><span class="num">2015-11</span> 发售</span>');

    // 全部 14 个版本均保留精确 .et-ver.num.nw 子节点
    expect(html.match(/class="et-ver num nw"/g)).toHaveLength(14);

    // 态 A：DE 188329、HD 5.3/5.2、无日期兜底 99991/99994、别名映射 151401/36909/47725 共 8 枚外链
    expect(html.match(/class="et-vtag is-link"/g)).toHaveLength(8);
    expect(html).toContain('aria-label="188329 2026-10-27，版本发布，打开官方更新公告（新窗口）"');
    expect(html).toContain('title="在新窗口打开 ageofempires.com 官方更新公告"');
    expect(html).toContain('aria-label="99991 版本，打开官方更新公告（新窗口）"');
    expect(html).toContain('aria-label="151401 2025-08-12，版本发布（对应正式版本 153015），打开官方更新公告（新窗口）"');
    expect(html).toContain('title="对应正式版本 153015 · 在新窗口打开 ageofempires.com 官方更新公告"');
    expect(html).toContain('aria-label="36909 2020-04-29，版本发布（对应正式版本 36906），打开官方更新公告（新窗口）"');
    expect(html).toContain('aria-label="47725 2021-01-25，版本发布（对应正式版本 44725），打开官方更新公告（新窗口）"');
    expect(html.match(/class="[^"]*\bic et-vtag-ic\b[^"]*"/g)).toHaveLength(8);
    expect(html).toContain('aria-label="99994 版本（对应正式版本 99995），打开官方更新公告（新窗口）"');
    expect(html).toContain('<span class="et-ver num nw">188329</span> <span class="et-vdate num nw">2026-10-27</span>');

    // 态 B：4.8、1.0b、99992（非法 URL 降级）共 3 枚不可点胶囊
    expect(html.match(/<span class="et-vtag">/g)).toHaveLength(3);
    expect(html.match(/<span class="et-sr">版本，发布于<\/span>/g)).toHaveLength(3);
    expect(html).not.toContain('evil.example');
    expect(html).not.toContain('javascript:');

    // 态 C：158894、4.8b、99993 无占位词
    for (const placeholder of ['暂无时间', '无链接', '未知时间']) {
      expect(html).not.toContain(placeholder);
    }

    // 页脚两句同时呈现
    expect(html).toContain('<span>条目整理参考：</span>');
    expect(html).toContain('class="et-source-note"');
    expect(html).toContain('版本日期与官方公告链接取自 <span class="nw">ageofempires.com</span>');
  });

  it('versions=null 降级态与页脚两句独立门控（P2-4）完全符合契约', () => {
    const deRecord: TimelineRecord = {
      sourceUrl: 'https://seicing.com/html/aoe2/2/柏柏尔.html',
      status: 'ok',
      groups: [{ release: 13, label: '最后的酋长', entries: [{ versions: ['169123'], text: '测试条目', impact: 'buff' }] }],
    };

    // 1. versions: null 无感降级：无时代年月、无胶囊、无官方归属句，保留整理参考
    const degraded = renderTimeline({
      kind: 'civs',
      entityKey: 'Berbers',
      status: 'ready',
      record: deRecord,
      isSharedPage: false,
      versions: null,
      retry: () => {},
    });
    expect(degraded).not.toContain('et-group-date');
    expect(degraded).not.toContain('et-vtag');
    expect(degraded).not.toContain('et-source-note');
    expect(degraded).toContain('<span class="et-ver num nw">169123</span>');
    expect(degraded).toContain('条目整理参考：');

    // 2. 有 sourceUrl 但零官方外链（仅 4.8）：仅渲染 seicing.com，不渲染 .et-source-note
    const noOfficialRecord: TimelineRecord = {
      sourceUrl: 'https://seicing.com/html/aoe2/buildings/垛墙.html',
      status: 'ok',
      groups: [{ release: 3, label: '非洲王国', entries: [{ versions: ['4.8'], text: '测试条目', impact: 'buff' }] }],
    };
    const onlySeicing = renderTimeline({
      kind: 'buildings',
      entityKey: '155',
      status: 'ready',
      record: noOfficialRecord,
      isSharedPage: false,
      versions: versionsData,
      retry: () => {},
    });
    expect(onlySeicing).toContain('条目整理参考：');
    expect(onlySeicing).not.toContain('et-source-note');

    // 3. 非法 sourceUrl 但有官方外链（P2-4 独立门控）：仍渲染 footer 与 .et-source-note，不渲染 seicing.com
    const badSourceWithOfficial: TimelineRecord = { ...deRecord, sourceUrl: 'https://evil.example/bad' };
    const onlyOfficial = renderTimeline({
      kind: 'civs',
      entityKey: 'Berbers',
      status: 'ready',
      record: badSourceWithOfficial,
      isSharedPage: false,
      versions: versionsData,
      retry: () => {},
    });
    expect(onlyOfficial).toContain('<footer class="et-source">');
    expect(onlyOfficial).not.toContain('条目整理参考：');
    expect(onlyOfficial).toContain('class="et-source-note"');

    // 4. 非法 sourceUrl 且无官方外链：不渲染 footer
    const neither = renderTimeline({
      kind: 'buildings',
      entityKey: '155',
      status: 'ready',
      record: { ...noOfficialRecord, sourceUrl: 'https://evil.example/bad' },
      isSharedPage: false,
      versions: versionsData,
      retry: () => {},
    });
    expect(neither).not.toContain('<footer class="et-source">');

    // 5. no-log 空态：不渲染 .et-source-note
    const emptyHtml = renderTimeline({
      kind: 'civs',
      entityKey: 'Danes',
      status: 'ready',
      record: { sourceUrl: 'https://seicing.com/html/aoe2/2/丹麦.html', status: 'no-log', groups: [] },
      isSharedPage: false,
      versions: versionsData,
      retry: () => {},
    });
    expect(emptyHtml).toContain('条目整理参考：');
    expect(emptyHtml).not.toContain('et-source-note');
  });
});
