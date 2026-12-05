import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import {
  TIMELINE_IMPACTS,
  assertTimelineShard,
  type EntitiesTimelineShard,
  type TimelineGroup,
  type TimelineRecord,
  type UnitsTimelineShard,
} from '../../src/data/entityTimelines';
import {
  TIMELINE_IMPACT_ORDER,
  countTimelineImpacts,
  filterTimelineGroupsByImpact,
  orderTimelineGroups,
  splitDefaultTimelineGroups,
  versionSortScore,
} from '../../src/domain/timelineText';
import { EntityTimeline } from '../../src/shared/ui/EntityTimeline';
import type { EntityTimelineState } from '../../src/shared/ui/useEntityTimeline';

const civsShard = assertTimelineShard('civs', JSON.parse(readFileSync('data/content/timelines/civs.json', 'utf8')) as EntitiesTimelineShard);
const unitsShard = assertTimelineShard('units', JSON.parse(readFileSync('data/content/timelines/units.json', 'utf8')) as UnitsTimelineShard);
const buildingsShard = assertTimelineShard('buildings', JSON.parse(readFileSync('data/content/timelines/buildings.json', 'utf8')) as EntitiesTimelineShard);

const readyState = (kind: EntityTimelineState['kind'], entityKey: string, record: TimelineRecord, isSharedPage = false): EntityTimelineState => ({
  kind,
  entityKey,
  status: 'ready',
  record,
  isSharedPage,
  retry: () => {},
});

function textOf(node: ReturnType<ReactTestRenderer['root']['findAll']>[number]): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
}

describe('timelineText 语义计数与跨时代按类筛选（issue 1876）', () => {
  it('TIMELINE_IMPACT_ORDER 对齐上游四档顺序，countTimelineImpacts 与 filterTimelineGroupsByImpact 保倒序且零突变', () => {
    expect(TIMELINE_IMPACT_ORDER).toEqual(['buff', 'nerf', 'rework', 'other']);
    expect(TIMELINE_IMPACT_ORDER).toEqual(TIMELINE_IMPACTS);
    expect(countTimelineImpacts([])).toEqual({ buff: 0, nerf: 0, rework: 0, other: 0 });
    expect(filterTimelineGroupsByImpact([], 'buff')).toEqual([]);

    const ordered = orderTimelineGroups([
      {
        release: 5,
        label: '最后的可汗',
        entries: [
          { versions: ['36906'], text: '早期削弱', impact: 'nerf' },
          { versions: ['42848'], text: '中期增强', impact: 'buff' },
          { versions: ['42848'], text: '同版第二增强', impact: 'buff' },
        ],
      },
      {
        release: 11,
        label: '成王败寇',
        entries: [{ versions: ['111772'], text: '纯调整时代', impact: 'rework' }],
      },
      {
        release: 14,
        label: '维京传奇',
        entries: [
          { versions: ['185872'], text: '较早增强', impact: 'buff' },
          { versions: ['188329'], text: '最新增强', impact: 'buff' },
        ],
      },
    ]);
    const snapshot = JSON.stringify(ordered);

    expect(countTimelineImpacts(ordered)).toEqual({ buff: 4, nerf: 1, rework: 1, other: 0 });
    const buffs = filterTimelineGroupsByImpact(ordered, 'buff');
    expect(buffs.map((g) => `${g.release}:${g.label}`)).toEqual(['14:维京传奇', '5:最后的可汗']);
    expect(buffs[0]!.entries.map((e) => e.text)).toEqual(['最新增强', '较早增强']);
    expect(buffs[1]!.entries.map((e) => e.text)).toEqual(['中期增强', '同版第二增强']);
    expect(filterTimelineGroupsByImpact(ordered, 'other')).toEqual([]);
    expect(JSON.stringify(ordered)).toBe(snapshot);
  });

  it('全库 267 来源页 / 3,473 条闭环：四档之和恒等总条数、无零命中可见类、筛选保倒序且条数一致', () => {
    const records: { readonly location: string; readonly groups: readonly TimelineGroup[] }[] = [
      ...Object.entries(civsShard.entities).map(([k, r]) => ({ location: `civs/${k}`, groups: r.groups })),
      ...Object.entries(unitsShard.pages).map(([k, r]) => ({ location: `units/${k}`, groups: r.groups })),
      ...Object.entries(buildingsShard.entities).map(([k, r]) => ({ location: `buildings/${k}`, groups: r.groups })),
    ];
    expect(records).toHaveLength(267);

    let totalEntriesAll = 0;
    let emptyPages = 0;
    let singleCategoryPages = 0;
    let multiCategoryPages = 0;

    for (const { location, groups } of records) {
      const ordered = orderTimelineGroups(groups);
      const split = splitDefaultTimelineGroups(ordered);
      const counts = countTimelineImpacts(ordered);
      const sumAll = TIMELINE_IMPACT_ORDER.reduce((acc, key) => acc + counts[key], 0);
      expect(sumAll, location).toBe(split.totalEntries);
      totalEntriesAll += split.totalEntries;

      const nonZero = TIMELINE_IMPACT_ORDER.filter((key) => counts[key] > 0);
      if (split.totalEntries === 0) emptyPages += 1;
      else if (nonZero.length === 1) singleCategoryPages += 1;
      else multiCategoryPages += 1;

      if (nonZero.length >= 2) {
        expect(
          nonZero.every((key) => counts[key] >= 1),
          location,
        ).toBe(true);
        expect(
          nonZero.reduce((acc, key) => acc + counts[key], 0),
          location,
        ).toBe(split.totalEntries);
      }

      for (const impact of TIMELINE_IMPACT_ORDER) {
        const filtered = filterTimelineGroupsByImpact(ordered, impact);
        if (counts[impact] === 0) {
          expect(filtered, `${location}:${impact}`).toEqual([]);
          continue;
        }
        expect(
          filtered.every((g) => g.entries.length > 0),
          `${location}:${impact}`,
        ).toBe(true);
        expect(
          filtered.reduce((acc, g) => acc + g.entries.length, 0),
          `${location}:${impact}`,
        ).toBe(counts[impact]);
        for (let i = 0; i < filtered.length; i += 1) {
          const group = filtered[i]!;
          if (i > 0) expect(group.release, `${location}:${impact}`).toBeLessThanOrEqual(filtered[i - 1]!.release);
          let prevScore = Number.POSITIVE_INFINITY;
          for (const entry of group.entries) {
            expect(entry.impact, `${location}:${impact}`).toBe(impact);
            const score = versionSortScore(entry.versions);
            expect(score, `${location}:${impact}`).toBeLessThanOrEqual(prevScore);
            prevScore = score;
          }
        }
      }
    }

    expect(totalEntriesAll).toBe(3473);
    expect(emptyPages).toBe(19);
    expect(singleCategoryPages).toBe(29);
    expect(multiCategoryPages).toBe(219);
    expect(countTimelineImpacts(orderTimelineGroups(buildingsShard.entities['12']!.groups))).toEqual({ buff: 12, nerf: 4, rework: 4, other: 14 });
    expect(countTimelineImpacts(orderTimelineGroups(civsShard.entities.Aztecs!.groups))).toEqual({ buff: 9, nerf: 3, rework: 2, other: 11 });
    expect(countTimelineImpacts(orderTimelineGroups(unitsShard.pages[unitsShard.idToPage['1759']!]!.groups))).toEqual({
      buff: 3,
      nerf: 4,
      rework: 0,
      other: 0,
    });
    expect(countTimelineImpacts(orderTimelineGroups(unitsShard.pages[unitsShard.idToPage['1225']!]!.groups))).toEqual({
      buff: 5,
      nerf: 2,
      rework: 1,
      other: 1,
    });
    expect(countTimelineImpacts(orderTimelineGroups(unitsShard.pages[unitsShard.idToPage['1747']!]!.groups))).toEqual({
      buff: 1,
      nerf: 1,
      rework: 0,
      other: 0,
    });
    expect(countTimelineImpacts(orderTimelineGroups(buildingsShard.entities['1808']!.groups))).toEqual({ buff: 1, nerf: 0, rework: 0, other: 0 });
  });
});

describe('EntityTimeline 跨时代筛选与四路径折叠状态机（issue 1876）', () => {
  it('覆盖无折叠多分类（古拉姆）、折叠四路径状态机（战车）、同源切形态双复位（保加利亚骑兵）与幂等点击', () => {
    const ghulamRecord = unitsShard.pages[unitsShard.idToPage['1747']!]!;
    const rathaRecord = unitsShard.pages[unitsShard.idToPage['1759']!]!;
    const konnikRecord = unitsShard.pages[unitsShard.idToPage['1225']!]!;
    const render = (kind: EntityTimelineState['kind'], key: string, rec: TimelineRecord, shared: boolean) =>
      createElement(EntityTimeline, { id: 'unit-history', headingLevel: 2, state: readyState(kind, key, rec, shared) });

    let view: ReactTestRenderer | undefined;
    try {
      act(() => {
        view = create(render('units', '1747', ghulamRecord, true));
      });
      const filterBtns = () => view!.root.findAll((n) => n.type === 'button' && typeof n.props['data-filter'] === 'string');
      const btnByFilter = (f: string) => filterBtns().find((b) => b.props['data-filter'] === f)!;
      const statusNodes = () => view!.root.findAll((n) => n.props['data-testid'] === 'et-filter-status');
      const toggleNodes = () => view!.root.findAll((n) => n.type === 'button' && n.props.className === 'et-toggle');
      const groupNodes = () => view!.root.findAll((n) => n.type === 'li' && typeof n.props.className === 'string' && n.props.className.startsWith('et-group'));
      const entryNodes = () => view!.root.findAll((n) => n.type === 'li' && n.props.className === 'et-entry');

      // 无折叠多分类（古拉姆）：提示不含「已展开全部时代」，切精锐 1749 自动复位
      expect(filterBtns().map((b) => b.props['data-filter'])).toEqual(['all', 'buff', 'nerf']);
      expect(toggleNodes()).toHaveLength(0);
      act(() => btnByFilter('buff').props.onClick());
      expect(statusNodes()).toHaveLength(1);
      expect(textOf(statusNodes()[0]!)).toBe('筛选「增强」：1 个时代 · 1 条');
      expect(textOf(statusNodes()[0]!)).not.toContain('已展开全部时代');
      expect(entryNodes()).toHaveLength(1);
      expect(entryNodes()[0]!.props['data-impact']).toBe('buff');

      act(() => view!.update(render('units', '1749', ghulamRecord, true)));
      expect(btnByFilter('all').props['aria-pressed']).toBe(true);
      expect(statusNodes()).toHaveLength(0);
      expect(entryNodes()).toHaveLength(2);

      // 战车：路径 1（收起 -> buff 跨折叠展开 -> 幂等点击 -> 回 all 恢复收起）
      act(() => view!.update(render('units', '1759', rathaRecord, true)));
      expect(filterBtns().map((b) => b.props['data-filter'])).toEqual(['all', 'buff', 'nerf']);
      expect(groupNodes()).toHaveLength(3);
      expect(toggleNodes()[0]!.props['aria-expanded']).toBe(false);

      act(() => btnByFilter('buff').props.onClick());
      expect(btnByFilter('buff').props['aria-pressed']).toBe(true);
      expect(toggleNodes()).toHaveLength(0);
      expect(textOf(statusNodes()[0]!)).toBe('筛选「增强」（已展开全部时代）：2 个时代 · 3 条');
      expect(groupNodes()).toHaveLength(2);
      expect(entryNodes()).toHaveLength(3);
      expect(entryNodes().every((e) => e.props['data-impact'] === 'buff')).toBe(true);

      act(() => btnByFilter('buff').props.onClick());
      expect(btnByFilter('buff').props['aria-pressed']).toBe(true);
      expect(entryNodes()).toHaveLength(3);

      act(() => btnByFilter('all').props.onClick());
      expect(statusNodes()).toHaveLength(0);
      expect(groupNodes()).toHaveLength(3);
      expect(toggleNodes()[0]!.props['aria-expanded']).toBe(false);

      // 战车：路径 2（展开 -> buff -> 横向切 nerf -> 回 all 恢复展开）
      act(() => toggleNodes()[0]!.props.onClick());
      expect(toggleNodes()[0]!.props['aria-expanded']).toBe(true);
      expect(groupNodes()).toHaveLength(5);
      act(() => btnByFilter('buff').props.onClick());
      expect(groupNodes()).toHaveLength(2);
      act(() => btnByFilter('nerf').props.onClick());
      expect(textOf(statusNodes()[0]!)).toBe('筛选「削弱」（已展开全部时代）：4 个时代 · 4 条');
      expect(groupNodes()).toHaveLength(4);
      expect(entryNodes()).toHaveLength(4);
      expect(entryNodes().every((e) => e.props['data-impact'] === 'nerf')).toBe(true);
      act(() => btnByFilter('all').props.onClick());
      expect(statusNodes()).toHaveLength(0);
      expect(groupNodes()).toHaveLength(5);
      expect(toggleNodes()[0]!.props['aria-expanded']).toBe(true);

      // 保加利亚骑兵：路径 3（展开 + 筛选后切换同源形态 1225 -> 1252 双复位）
      act(() => view!.update(render('units', '1225', konnikRecord, true)));
      expect(filterBtns().map((b) => b.props['data-filter'])).toEqual(['all', 'buff', 'nerf', 'rework', 'other']);
      act(() => toggleNodes()[0]!.props.onClick());
      act(() => btnByFilter('nerf').props.onClick());
      expect(btnByFilter('nerf').props['aria-pressed']).toBe(true);
      expect(entryNodes()).toHaveLength(2);

      act(() => view!.update(render('units', '1252', konnikRecord, true)));
      expect(btnByFilter('all').props['aria-pressed']).toBe(true);
      expect(statusNodes()).toHaveLength(0);
      expect(toggleNodes()[0]!.props['aria-expanded']).toBe(false);
      expect(groupNodes()).toHaveLength(3);
    } finally {
      if (view) act(() => view!.unmount());
    }
  });
});
