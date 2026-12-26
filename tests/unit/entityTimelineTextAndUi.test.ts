import { existsSync, readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import {
  resolveTimelineTarget,
  type EntitiesTimelineShard,
  type TimelineEntry,
  type TimelineGroup,
  type TimelineRecord,
  type TimelineVersionsMeta,
  type UnitsTimelineShard,
} from '../../src/data/entityTimelines';
import { DLCS } from '../../src/domain/dlc';
import {
  orderTimelineGroups,
  splitDefaultTimelineGroups,
  stripRedundantTimelineVersionPrefix,
  TIMELINE_RELEASE_TO_DLC,
  timelineReleaseDlcIndex,
  tokenizeInlineAtoms,
  tokenizeTimelineText,
  versionSortScore,
  type InlineAtom,
} from '../../src/domain/timelineText';
import { img } from '../../src/shared/ui/art';
import { EntityTimeline } from '../../src/shared/ui/EntityTimeline';
import type { EntityTimelineState } from '../../src/shared/ui/useEntityTimeline';

const DATA_ARROW = String.fromCodePoint(0x2192);
const civsShard = JSON.parse(readFileSync('data/content/timelines/civs.json', 'utf8')) as EntitiesTimelineShard;
const unitsShard = JSON.parse(readFileSync('data/content/timelines/units.json', 'utf8')) as UnitsTimelineShard;
const buildingsShard = JSON.parse(readFileSync('data/content/timelines/buildings.json', 'utf8')) as EntitiesTimelineShard;
const versionsData = JSON.parse(readFileSync('data/content/timelines/versions.json', 'utf8')) as TimelineVersionsMeta;

function collectAllEntries(): { readonly location: string; readonly entry: TimelineEntry }[] {
  const all: { readonly location: string; readonly entry: TimelineEntry }[] = [];
  const add = (loc: string, rec: { readonly groups: readonly TimelineGroup[] }) => {
    for (const g of rec.groups) for (const entry of g.entries) all.push({ location: loc, entry });
  };
  for (const [k, r] of Object.entries(civsShard.entities)) add(`civs/${k}`, r);
  for (const [k, r] of Object.entries(unitsShard.pages)) add(`units/${k}`, r);
  for (const [k, r] of Object.entries(buildingsShard.entities)) add(`buildings/${k}`, r);
  return all;
}

const ALL_ENTRIES = collectAllEntries();

function realEntry(fragment: string): TimelineEntry {
  const exact = ALL_ENTRIES.filter(({ entry }) => entry.text === fragment);
  const matches = exact.length ? exact : ALL_ENTRIES.filter(({ entry }) => entry.text.includes(fragment));
  return matches[0]!.entry;
}

function timelineLexicalStats(texts: readonly string[]) {
  let cmpFrom = 0, cmpArrow = 0, cmpEntries = 0, resHits = 0, bareDigits = 0, compoundSplits = 0;
  const compoundNext = /^[墙门塔矿质护工匠冠车手机箭场法盾甲兵艇船舟栅步卫骑战币]/u;
  for (const text of texts) {
    let hasCompare = false;
    const flat: InlineAtom[] = [];
    for (const seg of tokenizeTimelineText(text)) {
      if (seg.kind === 'compare') {
        hasCompare = true;
        if (seg.isArrow) cmpArrow += 1;
        else cmpFrom += 1;
        flat.push(...seg.oldParts, ...seg.newParts);
      } else flat.push(seg);
    }
    if (hasCompare) cmpEntries += 1;
    for (let i = 0; i < flat.length; i += 1) {
      const a = flat[i]!;
      if (a.kind === 'resource') resHits += 1;
      if (a.kind === 'text' && /\d/.test(a.value)) bareDigits += 1;
      if ((a.kind === 'num' || a.kind === 'resource') && /[肉木金石]$/.test(a.value) && flat[i + 1]?.kind === 'text' && compoundNext.test(flat[i + 1]!.value)) compoundSplits += 1;
    }
  }
  return { cmpFrom, cmpArrow, cmpEntries, resHits, bareDigits, compoundSplits };
}

describe('timelineText 排序、切分、词法、去重前缀与 DLC 映射', () => {
  it('分组倒序排序、默认折叠切分、ReDoS 线性边界与词法/复合词零拆断', () => {
    expect([versionSortScore([]), versionSortScore(['1.0c']) > versionSortScore(['1.0b']), versionSortScore(['36906']) > versionSortScore(['5.8']), versionSortScore(['107882', '141935']) === versionSortScore(['141935'])]).toEqual([-1, true, true, true]);
    const ordered = orderTimelineGroups([
      { release: 0, label: '帝国时代II', entries: [{ versions: [], text: '首发', impact: 'other' }, { versions: ['1.0b'], text: 'b', impact: 'other' }, { versions: ['1.0c'], text: 'c', impact: 'other' }] },
      { release: 11, label: '成王败寇', entries: [{ versions: ['111772'], text: '早期', impact: 'other' }, { versions: ['125283'], text: '同1', impact: 'buff' }, { versions: ['125283'], text: '同2', impact: 'nerf' }, { versions: ['107882', '141935'], text: '跨版', impact: 'rework' }, { versions: [], text: '首发11', impact: 'other' }] },
      { release: 14, label: '维京传奇', entries: [{ versions: ['188329'], text: '最新', impact: 'buff' }] },
    ]);
    expect(ordered.map((g) => `${g.release}:${g.label}`)).toEqual(['14:维京传奇', '11:成王败寇', '0:帝国时代II']);
    expect(ordered[1]!.entries.map((e) => e.text)).toEqual(['跨版', '同1', '同2', '早期', '首发11']);
    expect(ordered[2]!.entries.map((e) => e.text)).toEqual(['c', 'b', '首发']);

    expect(splitDefaultTimelineGroups([])).toMatchObject({ totalGroups: 0, totalEntries: 0, hasMore: false });
    expect(splitDefaultTimelineGroups(orderTimelineGroups(civsShard.entities.Chinese!.groups))).toMatchObject({ totalGroups: 11, totalEntries: 26, hiddenGroupCount: 8, hiddenEntryCount: 19, hasMore: true });
    expect(splitDefaultTimelineGroups(orderTimelineGroups(unitsShard.pages[unitsShard.idToPage['1231']!]!.groups))).toMatchObject({ totalGroups: 2, totalEntries: 8, hasMore: false });
    expect(splitDefaultTimelineGroups(orderTimelineGroups(buildingsShard.entities['79']!.groups))).toMatchObject({ totalGroups: 9, totalEntries: 29, hiddenGroupCount: 7, hiddenEntryCount: 26, hasMore: true });

    for (const bad of ['从' + '1'.repeat(200) + 'x', '1'.repeat(50) + DATA_ARROW + 'x', '从' + '10木'.repeat(50) + 'x']) {
      const t0 = performance.now();
      expect(tokenizeTimelineText(bad).length).toBeGreaterThan(0);
      expect(performance.now() - t0).toBeLessThan(50);
    }

    const cumanAtoms = tokenizeTimelineText('47820版本后，团队的50%木墙生命值加成下调为33%').flatMap((s) => (s.kind === 'compare' ? [...s.oldParts, ...s.newParts] : [s]));
    expect(cumanAtoms.some((a) => a.kind === 'resource')).toBe(false);
    expect(cumanAtoms.some((a) => a.kind === 'num' && a.value === '50%')).toBe(true);
    expect(tokenizeTimelineText('成本从400肉200金下调成200肉200木').some((s) => s.kind === 'compare' && s.connector?.trim() === '下调成')).toBe(true);
    expect(tokenizeTimelineText('价格从300肉200木更变成200木50石').some((s) => s.kind === 'compare' && s.connector?.trim() === '更变成')).toBe(true);
    expect(tokenizeInlineAtoms('15%/20%/25%/30%食物成本')[0]).toEqual({ kind: 'resource', resource: 'food', value: '15%/20%/25%/30%食物' });
    expect(tokenizeTimelineText(`对步兵额外伤害 +9${DATA_ARROW}+0`).some((s) => s.kind === 'compare' && s.isArrow)).toBe(true);
    expect(tokenizeTimelineText('弗拉芒革命的价格从1200肉650金调整为200肉+村民数*10肉+150金+村民数*5金').filter((s) => s.kind === 'resource')).toHaveLength(6);
    expect(tokenizeTimelineText('从“团队成员可以在城堡生产10个钦察骑射手”修改为“团队成员每拥有一个城堡就生成5个精锐钦察骑射手”').some((s) => s.kind === 'compare')).toBe(false);
  });

  it('全库 3,473 条词法统计与重复版本前缀精简（1356+278=1634 命中 / 1839 保留）零漂移', () => {
    const civZh = new Set((JSON.parse(readFileSync('data/game/civs.json', 'utf8')) as { zh: string }[]).map((c) => c.zh));
    expect(ALL_ENTRIES).toHaveLength(3473);
    expect(timelineLexicalStats(ALL_ENTRIES.map((r) => r.entry.text))).toEqual({ cmpFrom: 1108, cmpArrow: 20, cmpEntries: 805, resHits: 1555, bareDigits: 0, compoundSplits: 0 });

    const CIV_RE = /^([^：:，,、\s]{1,12}[：:])\s*/u;
    const SUF_RE = /^(?:版本更新后|版本补丁后|版本后|补丁后|更新后|版本中|补丁中|更新中|版本)[，,]\s*/u;
    const stripSuf = (v: string, body: string) => {
      if (!body.startsWith(v)) return null;
      const m = SUF_RE.exec(body.slice(v.length));
      const rest = m ? body.slice(v.length + m[0].length) : '';
      return m && rest.trim() ? rest : null;
    };
    let direct = 0, civ = 0, kept = 0;
    const strippedTexts: string[] = [];
    for (const { entry } of ALL_ENTRIES) {
      const actual = stripRedundantTimelineVersionPrefix(entry.versions, entry.text);
      strippedTexts.push(actual);
      if (entry.versions.length !== 1 || !entry.versions[0]) {
        expect(actual).toBe(entry.text);
        kept += 1;
        continue;
      }
      const v = entry.versions[0];
      const d = stripSuf(v, entry.text);
      if (d !== null) {
        direct += 1;
        expect(actual).toBe(d);
        expect(!/^[\s，,、：:；;。.]/u.test(d) && !d.includes(v)).toBe(true);
      } else {
        const cm = CIV_RE.exec(entry.text);
        const cb = cm ? stripSuf(v, entry.text.slice(cm[0].length)) : null;
        if (cm && cb !== null) {
          civ += 1;
          expect(actual).toBe(`${cm[1]}${cb}`);
          expect(civZh.has(cm[1]!.slice(0, -1))).toBe(true);
        } else {
          kept += 1;
          expect(actual).toBe(entry.text);
        }
      }
    }
    expect({ direct, civ, stripped: direct + civ, kept }).toEqual({ direct: 1356, civ: 278, stripped: 1634, kept: 1839 });
    expect(timelineLexicalStats(strippedTexts)).toEqual({ cmpFrom: 1108, cmpArrow: 20, cmpEntries: 805, resHits: 1555, bareDigits: 0, compoundSplits: 0 });

    for (const [frag, exp] of [
      ['185872版本补丁后，战车训练时间', '战车训练时间从20秒上调到24秒'],
      ['5.3补丁后，骆驼射手不再对步兵有伤害加成', '骆驼射手不再对步兵有伤害加成'],
      ['42848版本后,可以免费升级射手护甲', '可以免费升级射手护甲'],
      ['罗马：141935版本更新后，失去纵火', '罗马：失去纵火'],
      ['5.7版本后，埃塞俄比亚：免费升级到长戟兵删除', '埃塞俄比亚：免费升级到长戟兵删除'],
    ] as const) {
      const e = realEntry(frag);
      expect(stripRedundantTimelineVersionPrefix(e.versions, e.text)).toBe(exp);
    }
    for (const frag of ['无法建造爆破筏，4.8版本后可以建造', '44725更新之前，中国人的额外村民适用于每个城镇中心', '补丁1.0c后，以-200食物和-50木材开始游戏', '34699更新后获得雕版印刷术', '葡萄牙：39284版本后，黄金成本减少20%，42848版本后，受益的科技研究速度+30%']) {
      const e = realEntry(frag);
      expect(stripRedundantTimelineVersionPrefix(e.versions, e.text)).toBe(e.text);
    }
    for (const [vers, txt] of [[['4.8'], '408版本后，测试'], [['1.0'], '1.0c版本中，测试'], [['185872'], '185872版本补丁后，'], [['.*'], 'aaa版本后，测试']] as const) {
      expect(stripRedundantTimelineVersionPrefix(vers, txt)).toBe(txt);
    }
    expect(stripRedundantTimelineVersionPrefix(['(a+)+$'], '(a+)+$版本后，测试')).toBe('测试');
    const t0 = performance.now();
    stripRedundantTimelineVersionPrefix(['185872'], `185872${'版本'.repeat(50_000)}`);
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it('15 档 DLC 映射表、WebP 资源与原型链/越界键安全返回 null', () => {
    expect(Object.isFrozen(TIMELINE_RELEASE_TO_DLC)).toBe(true);
    expect(Object.keys(TIMELINE_RELEASE_TO_DLC)).toEqual(Array.from({ length: 15 }, (_, i) => String(i)));
    for (let r = 0; r <= 10; r += 1) expect(timelineReleaseDlcIndex(r)).toBe(r);
    expect([timelineReleaseDlcIndex(11), timelineReleaseDlcIndex(12), timelineReleaseDlcIndex(13), timelineReleaseDlcIndex(14)]).toEqual([null, 11, 12, 13]);
    for (const shard of [civsShard, unitsShard, buildingsShard]) {
      for (let r = 0; r < shard.meta.releases.length; r += 1) {
        const idx = timelineReleaseDlcIndex(r);
        if (idx === null) continue;
        expect(shard.meta.releases[r]).toBe(DLCS[idx]!.zh);
        expect(existsSync(`public/img/dlc/${idx}.webp`)).toBe(true);
      }
    }
    for (const bad of [-1, 15, 1.5, Number.NaN, '0', 'toString', '__proto__', null, undefined]) {
      expect(timelineReleaseDlcIndex(bad as number)).toBeNull();
    }
  });
});

describe('EntityTimeline 四态渲染、DLC onError 降级、版本三态与页脚独立门控', () => {
  const ready = (kind: EntityTimelineState['kind'], entityKey: string, record: TimelineRecord, extra: Partial<EntityTimelineState> = {}): EntityTimelineState => ({
    kind, entityKey, status: 'ready', record, isSharedPage: false, retry: () => {}, ...extra,
  });

  it('8 组 no-log 共享页、加载/错误态、标题层级、前缀去重、筛选徽章与 19 个空记录页', () => {
    for (const uid of ['1920', '1922', '1959', '1961', '1968', '1970', '2566', '2568', '2582', '2584', '2705', '2706', '2708', '2709', '2711', '2712']) {
      const target = resolveTimelineTarget('units', unitsShard, uid)!;
      expect([target.record.status, target.isSharedPage]).toEqual(['no-log', true]);
      const html = renderToStaticMarkup(createElement(EntityTimeline, { id: 'u', headingLevel: 2, state: ready('units', uid, target.record, { isSharedPage: true }) }));
      expect(html).toContain('data-testid="et-empty"');
      expect(html).not.toContain('et-shared-note');
    }

    const okRec: TimelineRecord = {
      sourceUrl: 'https://seicing.com/html/aoe2/unit/test',
      status: 'ok',
      groups: [{ release: 14, label: '维京传奇', entries: [{ versions: ['185872'], text: '185872版本补丁后，战车训练时间从20秒上调到24秒', impact: 'buff' }, { versions: ['141935'], text: '罗马：141935版本更新后，失去纵火', impact: 'nerf' }] }],
    };
    const sharedHtml = renderToStaticMarkup(createElement(EntityTimeline, { id: 'u', headingLevel: 2, state: ready('units', '1231', okRec, { isSharedPage: true }) }));
    expect(sharedHtml).toContain('data-testid="et-shared-note"');
    expect(sharedHtml.replace(/<[^>]+>/g, '')).toContain('罗马：失去纵火');
    expect(sharedHtml.replace(/<[^>]+>/g, '')).not.toContain('185872版本补丁后，战车训练时间');
    expect(renderToStaticMarkup(createElement(EntityTimeline, { id: 'n', headingLevel: 3, state: ready('civs', 'Chinese', okRec) }))).toContain('<h4 class="et-group-title">');
    expect(renderToStaticMarkup(createElement(EntityTimeline, { id: 'p', headingLevel: 2, state: { kind: 'civs', entityKey: 'Chinese', status: 'loading', record: null, isSharedPage: false, retry: () => {} } }))).toContain('role="status"');
    expect(renderToStaticMarkup(createElement(EntityTimeline, { id: 'p', headingLevel: 2, state: { kind: 'civs', entityKey: 'Chinese', status: 'error', record: null, isSharedPage: false, retry: () => {} } }))).toContain('role="alert"');

    const muleHtml = renderToStaticMarkup(createElement(EntityTimeline, { id: 'b', headingLevel: 2, state: ready('buildings', '1808', buildingsShard.entities['1808']!) }));
    expect(muleHtml).not.toContain('data-testid="et-filters"');
    const barracksHtml = renderToStaticMarkup(createElement(EntityTimeline, { id: 'b', headingLevel: 2, state: ready('buildings', '12', buildingsShard.entities['12']!) }));
    expect(barracksHtml).toContain('data-testid="et-filters"');
    for (const [f, c] of [['all', '34'], ['buff', '12'], ['nerf', '4'], ['rework', '4'], ['other', '14']] as const) {
      expect(barracksHtml).toContain(`data-filter="${f}"`);
      expect(barracksHtml).toContain(`class="et-filter-count num nw">${c}<`);
    }
    const emptyRecs = [
      ...Object.entries(civsShard.entities).filter(([, r]) => r.status === 'no-log' || !r.groups.length),
      ...Object.entries(unitsShard.pages).filter(([, r]) => r.status === 'no-log' || !r.groups.length),
      ...Object.entries(buildingsShard.entities).filter(([, r]) => r.status === 'no-log' || !r.groups.length),
    ];
    expect(emptyRecs).toHaveLength(19);
  });

  it('DLC 图标 SSR、运行期 onError 降级重挂载与版本元数据三态/页脚独立门控', () => {
    const mk = (release: number, label: string) =>
      createElement(EntityTimeline, { id: 'u', headingLevel: 2, state: ready('units', '83', { sourceUrl: 'https://seicing.com/html/aoe2/unit/v', status: 'ok', groups: [{ release, label, entries: [{ versions: ['188329'], text: '调整', impact: 'rework' }] }] }) });
    const ssrImg = renderToStaticMarkup(mk(14, '维京传奇'));
    expect(ssrImg).toContain(img('dlc/13.webp'));
    const fallbackSsr = renderToStaticMarkup(mk(11, '成王败寇'));
    expect(fallbackSsr).not.toContain('et-node-img');
    expect(fallbackSsr).toContain('lucide-swords');

    let view: ReactTestRenderer | undefined;
    try {
      act(() => { view = create(mk(14, '维京传奇')); });
      const imgs = () => view!.root.findAll((n) => n.type === 'img' && n.props.className === 'et-node-img');
      const svgs = () => view!.root.findAll((n) => n.type === 'svg' && typeof n.props.className === 'string' && /\bet-node-ic\b/.test(n.props.className));
      expect([imgs().length, svgs().length]).toEqual([1, 0]);
      act(() => { imgs()[0]!.props.onError(); });
      expect([imgs().length, svgs().length]).toEqual([0, 1]);
      act(() => { view!.update(mk(12, '三国')); });
      expect([imgs().length, svgs().length]).toEqual([1, 0]);
      act(() => { view!.update(mk(14, '维京传奇')); });
      expect([imgs().length, svgs().length]).toEqual([1, 0]);
    } finally {
      if (view) act(() => view!.unmount());
    }

    const customV: TimelineVersionsMeta = {
      ...versionsData,
      versions: {
        ...versionsData.versions,
        '99991': { date: null, officialUrl: 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-99991/' },
        '99992': { date: '2025-01-15', officialUrl: 'https://evil.example/news/fake/' },
        '99993': { date: null, officialUrl: 'javascript:alert(1)' },
      },
    };
    const rec: TimelineRecord = {
      sourceUrl: 'https://seicing.com/html/aoe2/2/柏柏尔.html', status: 'ok',
      groups: [
        { release: 13, label: '最后的酋长', entries: [{ versions: ['188329', '151401', '158894', '99991'], text: '官方', impact: 'buff' }] },
        { release: 3, label: '非洲王国', entries: [{ versions: ['4.8', '99992'], text: '仅日期', impact: 'nerf' }, { versions: ['4.8b', '99993'], text: '纯号', impact: 'other' }] },
      ],
    };
    const html = renderToStaticMarkup(createElement(EntityTimeline, { id: 'p', headingLevel: 2, state: ready('civs', 'Berbers', rec, { versions: customV }) }));
    expect(html).toContain('2026-02');
    expect(html).toContain('对应正式版本 169123');
    expect(html.match(/class="et-vtag is-link"/g)).toHaveLength(4);
    expect(html.match(/<span class="et-vtag">/g)).toHaveLength(2);
    expect(html).not.toMatch(/evil\.example|javascript:|暂无时间|无链接/);
    expect(html).toContain('class="et-source-note"');

    // versions=null 降级与页脚独立门控
    const degraded = renderToStaticMarkup(createElement(EntityTimeline, { id: 'p', headingLevel: 2, state: ready('civs', 'Berbers', rec, { versions: null }) }));
    expect(degraded).not.toMatch(/et-group-date|et-vtag|et-source-note/);
    const onlyOfficial = renderToStaticMarkup(createElement(EntityTimeline, { id: 'p', headingLevel: 2, state: ready('civs', 'Berbers', { ...rec, sourceUrl: 'https://evil.example/bad' }, { versions: versionsData }) }));
    expect(onlyOfficial).toContain('<footer class="et-source">');
    expect(onlyOfficial).not.toContain('条目整理参考：');
    const neither = renderToStaticMarkup(createElement(EntityTimeline, { id: 'p', headingLevel: 2, state: ready('buildings', '155', { sourceUrl: 'https://evil.example/bad', status: 'ok', groups: [{ release: 3, label: '非洲王国', entries: [{ versions: ['4.8'], text: 't', impact: 'buff' }] }] }, { versions: versionsData }) }));
    expect(neither).not.toContain('<footer class="et-source">');
  });
});
