import { existsSync, readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import type { EntitiesTimelineShard, TimelineGroup, UnitsTimelineShard } from '../../src/data/entityTimelines';
import { DLCS } from '../../src/domain/dlc';
import {
  TIMELINE_RELEASE_TO_DLC,
  orderTimelineGroups,
  splitDefaultTimelineGroups,
  timelineReleaseDlcIndex,
  tokenizeInlineAtoms,
  tokenizeTimelineText,
  versionSortScore,
  type InlineAtom,
} from '../../src/domain/timelineText';

const DATA_ARROW = String.fromCodePoint(0x2192);
const civsShard = JSON.parse(readFileSync('data/content/timelines/civs.json', 'utf8')) as EntitiesTimelineShard;
const unitsShard = JSON.parse(readFileSync('data/content/timelines/units.json', 'utf8')) as UnitsTimelineShard;
const buildingsShard = JSON.parse(readFileSync('data/content/timelines/buildings.json', 'utf8')) as EntitiesTimelineShard;

function collectTextAtoms(text: string): InlineAtom[] {
  const atoms: InlineAtom[] = [];
  for (const segment of tokenizeTimelineText(text)) {
    if (segment.kind === 'compare') {
      atoms.push(...segment.oldParts, ...segment.newParts);
    } else {
      atoms.push(segment);
    }
  }
  return atoms;
}

describe('timelineText 分组排序与默认折叠切分', () => {
  it('按时代倒序排列并兼容第 15 档成王败寇，组内按版本号稳定倒序', () => {
    const sample: TimelineGroup[] = [
      {
        release: 0,
        label: '帝国时代II',
        entries: [
          { versions: [], text: '首发条目' },
          { versions: ['1.0b'], text: '旧补丁 b' },
          { versions: ['1.0c'], text: '旧补丁 c' },
        ],
      },
      {
        release: 11,
        label: '成王败寇',
        entries: [
          { versions: ['111772'], text: '早期 DE 条目' },
          { versions: ['125283'], text: '同版第一条' },
          { versions: ['125283'], text: '同版第二条' },
          { versions: ['107882', '141935'], text: '多版本跨度条目' },
          { versions: [], text: '成王败寇首发条目' },
        ],
      },
      {
        release: 14,
        label: '维京传奇',
        entries: [{ versions: ['188329'], text: '最新条目' }],
      },
    ];

    expect(versionSortScore([])).toBe(-1);
    expect(versionSortScore(['1.0c'])).toBeGreaterThan(versionSortScore(['1.0b']));
    expect(versionSortScore(['36906'])).toBeGreaterThan(versionSortScore(['5.8']));
    expect(versionSortScore(['107882', '141935'])).toBe(versionSortScore(['141935']));

    const ordered = orderTimelineGroups(sample);
    expect(ordered.map((group) => `${group.release}:${group.label}`)).toEqual(['14:维京传奇', '11:成王败寇', '0:帝国时代II']);
    expect(ordered[1]!.entries.map((entry) => entry.text)).toEqual(['多版本跨度条目', '同版第一条', '同版第二条', '早期 DE 条目', '成王败寇首发条目']);
    expect(ordered[2]!.entries.map((entry) => entry.text)).toEqual(['旧补丁 c', '旧补丁 b', '首发条目']);
  });

  it('按整组切分满足至少 2 组且至少 3 条，覆盖 0/1/2 组与真实代表实体', () => {
    expect(splitDefaultTimelineGroups([])).toMatchObject({
      totalGroups: 0,
      totalEntries: 0,
      hiddenGroupCount: 0,
      hiddenEntryCount: 0,
      hasMore: false,
    });

    const single = orderTimelineGroups([{ release: 14, label: '维京传奇', entries: [{ versions: ['188329'], text: '仅一条' }] }]);
    expect(splitDefaultTimelineGroups(single)).toMatchObject({
      totalGroups: 1,
      totalEntries: 1,
      hiddenGroupCount: 0,
      hiddenEntryCount: 0,
      hasMore: false,
    });

    const chinese = splitDefaultTimelineGroups(orderTimelineGroups(civsShard.entities.Chinese!.groups));
    expect(chinese.totalGroups).toBe(11);
    expect(chinese.totalEntries).toBe(26);
    expect(chinese.visibleGroups).toHaveLength(3);
    expect(chinese.hiddenGroupCount).toBe(8);
    expect(chinese.hiddenEntryCount).toBe(19);
    expect(chinese.hasMore).toBe(true);

    const kipchakPage = unitsShard.idToPage['1231']!;
    const kipchak = splitDefaultTimelineGroups(orderTimelineGroups(unitsShard.pages[kipchakPage]!.groups));
    expect(kipchak.totalGroups).toBe(2);
    expect(kipchak.totalEntries).toBe(8);
    expect(kipchak.hasMore).toBe(false);

    const watchTower = splitDefaultTimelineGroups(orderTimelineGroups(buildingsShard.entities['79']!.groups));
    expect(watchTower.totalGroups).toBe(9);
    expect(watchTower.totalEntries).toBe(29);
    expect(watchTower.visibleGroups).toHaveLength(2);
    expect(watchTower.hiddenGroupCount).toBe(7);
    expect(watchTower.hiddenEntryCount).toBe(26);
    expect(watchTower.hasMore).toBe(true);
  });
});

describe('timelineText ReDoS 防护、复合词 0 拆词与全量 3,473 条不变量', () => {
  it('恶意长数字与混合串线性完成，绝不触发指数回溯', () => {
    const inputs = [
      '从' + '1'.repeat(22) + 'x',
      '从' + '1'.repeat(50) + 'x',
      '从' + '1'.repeat(200) + 'x',
      '1'.repeat(50) + DATA_ARROW + 'x',
      '从' + '1 '.repeat(50) + 'x',
      '从' + '10木'.repeat(50) + 'x',
      '从1到' + '10木'.repeat(30) + '+',
    ];
    for (const input of inputs) {
      const start = performance.now();
      const segments = tokenizeTimelineText(input);
      const elapsed = performance.now() - start;
      expect(elapsed, `input len ${input.length}`).toBeLessThan(50);
      expect(segments.length).toBeGreaterThan(0);
    }
  });

  it('真实库曼条目 50%木墙 零误伤资源图标且零拆断复合名词', () => {
    const sample = '47820版本后，团队的50%木墙生命值加成下调为33%';
    const segments = tokenizeTimelineText(sample);
    const atoms = collectTextAtoms(sample);
    expect(atoms.some((atom) => atom.kind === 'resource')).toBe(false);
    expect(atoms.some((atom) => atom.kind === 'num' && atom.value === '50%木')).toBe(false);
    expect(atoms.some((atom) => atom.kind === 'num' && atom.value === '50%')).toBe(true);
    expect(atoms.some((atom) => atom.kind === 'text' && atom.value.startsWith('木墙生命值加成'))).toBe(true);
    expect(segments.some((segment) => segment.kind === 'compare')).toBe(false);
  });

  it('精准命中特殊动词、跨段百分号斜杠、斜杠单位与箭号对比，且退化勃艮第公式与引号重做', () => {
    const castleCompare = tokenizeTimelineText('成本从400肉200金下调成200肉200木');
    expect(castleCompare.some((seg) => seg.kind === 'compare' && !seg.isArrow && seg.connector?.trim() === '下调成')).toBe(true);

    const uniCompare = tokenizeTimelineText('价格从300肉200木更变成200木50石');
    expect(uniCompare.some((seg) => seg.kind === 'compare' && !seg.isArrow && seg.connector?.trim() === '更变成')).toBe(true);

    const slashUnit = tokenizeTimelineText('训练时间从22秒/19秒下调到20秒/18秒');
    expect(slashUnit.some((seg) => seg.kind === 'compare' && !seg.isArrow)).toBe(true);

    const slashPctFood = tokenizeInlineAtoms('15%/20%/25%/30%食物成本');
    expect(slashPctFood[0]).toEqual({ kind: 'resource', resource: 'food', value: '15%/20%/25%/30%食物' });

    const arrowCmp = tokenizeTimelineText(`对步兵额外伤害 +9${DATA_ARROW}+0`);
    const arrowSeg = arrowCmp.find((seg) => seg.kind === 'compare');
    expect(arrowSeg).toBeDefined();
    expect(arrowSeg && arrowSeg.kind === 'compare' && arrowSeg.isArrow).toBe(true);

    const weiEco = tokenizeInlineAtoms('每分钟提供1.2食物每分钟');
    expect(weiEco.some((atom) => atom.kind === 'resource' && atom.resource === 'food' && atom.value === '1.2食物')).toBe(true);

    const burgundians = '弗拉芒革命的价格从1200肉650金调整为200肉+村民数*10肉+150金+村民数*5金';
    const burgSegments = tokenizeTimelineText(burgundians);
    expect(burgSegments.some((seg) => seg.kind === 'compare')).toBe(false);
    expect(burgSegments.filter((seg) => seg.kind === 'resource')).toHaveLength(6);

    const quotedRewrite = '从“团队成员可以在城堡生产10个钦察骑射手”修改为“团队成员每拥有一个城堡就生成5个精锐钦察骑射手”';
    expect(tokenizeTimelineText(quotedRewrite).some((seg) => seg.kind === 'compare')).toBe(false);
  });

  it('全量 3,473 条真实数据遍历：0 抛错、0 裸数字、0 复合词拆断、命中统计精确匹配', () => {
    const allTexts: string[] = [];
    for (const record of Object.values(civsShard.entities)) {
      for (const group of record.groups) for (const entry of group.entries) allTexts.push(entry.text);
    }
    for (const record of Object.values(unitsShard.pages)) {
      for (const group of record.groups) for (const entry of group.entries) allTexts.push(entry.text);
    }
    for (const record of Object.values(buildingsShard.entities)) {
      for (const group of record.groups) for (const entry of group.entries) allTexts.push(entry.text);
    }

    expect(allTexts).toHaveLength(3473);

    let cmpFrom = 0;
    let cmpArrow = 0;
    let cmpEntries = 0;
    let resHits = 0;
    let bareDigits = 0;
    let compoundSplits = 0;
    const compoundNext = /^[墙门塔矿质护工匠冠车手机箭场法盾甲兵艇船舟栅步卫骑战币]/u;

    for (const text of allTexts) {
      const segments = tokenizeTimelineText(text);
      let hasCompare = false;
      const flatAtoms: InlineAtom[] = [];
      for (const segment of segments) {
        if (segment.kind === 'compare') {
          hasCompare = true;
          if (segment.isArrow) cmpArrow += 1;
          else cmpFrom += 1;
          flatAtoms.push(...segment.oldParts, ...segment.newParts);
        } else {
          flatAtoms.push(segment);
        }
      }
      if (hasCompare) cmpEntries += 1;
      for (let i = 0; i < flatAtoms.length; i += 1) {
        const atom = flatAtoms[i]!;
        if (atom.kind === 'resource') resHits += 1;
        if (atom.kind === 'text' && /\d/.test(atom.value)) bareDigits += 1;
        if ((atom.kind === 'num' || atom.kind === 'resource') && /[肉木金石]$/.test(atom.value)) {
          const next = flatAtoms[i + 1];
          if (next?.kind === 'text' && compoundNext.test(next.value)) compoundSplits += 1;
        }
      }
    }

    expect(cmpFrom).toBe(1108);
    expect(cmpArrow).toBe(20);
    expect(cmpEntries).toBe(805);
    expect(resHits).toBe(1555);
    expect(bareDigits).toBe(0);
    expect(compoundSplits).toBe(0);
  });
});

describe('timelineReleaseDlcIndex 15 档显式映射与三份分片/资产一致性（issue 1670）', () => {
  it('显式映射表已冻结且严格覆盖 0..14 共 15 档，11 映射为 null、12..14 映射为 11..13', () => {
    expect(Object.isFrozen(TIMELINE_RELEASE_TO_DLC)).toBe(true);
    expect(Object.keys(TIMELINE_RELEASE_TO_DLC)).toEqual(Array.from({ length: 15 }, (_, index) => String(index)));
    for (let release = 0; release <= 10; release += 1) {
      expect(timelineReleaseDlcIndex(release), `release ${release}`).toBe(release);
    }
    expect(timelineReleaseDlcIndex(11)).toBeNull();
    expect(timelineReleaseDlcIndex(12)).toBe(11);
    expect(timelineReleaseDlcIndex(13)).toBe(12);
    expect(timelineReleaseDlcIndex(14)).toBe(13);
  });

  it('三份时间线分片 meta.releases 与 DLCS 中文名、public/img/dlc WebP 文件逐档一致', () => {
    const shards = [civsShard, unitsShard, buildingsShard] as const;
    for (const shard of shards) {
      expect(shard.meta.releases).toHaveLength(15);
      expect(shard.meta.releases[5]).toBe('最后的可汗');
      expect(shard.meta.releases[11]).toBe('成王败寇');
      for (let release = 0; release < shard.meta.releases.length; release += 1) {
        expect(Object.prototype.hasOwnProperty.call(TIMELINE_RELEASE_TO_DLC, release)).toBe(true);
        const dlcIdx = timelineReleaseDlcIndex(release);
        if (release === 11) {
          expect(dlcIdx).toBeNull();
          continue;
        }
        expect(dlcIdx, `release ${release}`).not.toBeNull();
        expect(shard.meta.releases[release]).toBe(DLCS[dlcIdx!]!.zh);
        expect(existsSync(`public/img/dlc/${dlcIdx}.webp`), `public/img/dlc/${dlcIdx}.webp`).toBe(true);
      }
    }

    const seenReleases = new Set<number>();
    const checkRecords = (records: readonly { readonly groups: readonly TimelineGroup[] }[], releases: readonly string[]) => {
      for (const record of records) {
        for (const group of record.groups) {
          expect(Object.prototype.hasOwnProperty.call(TIMELINE_RELEASE_TO_DLC, group.release)).toBe(true);
          expect(group.label).toBe(releases[group.release]);
          seenReleases.add(group.release);
        }
      }
    };
    checkRecords(Object.values(civsShard.entities), civsShard.meta.releases);
    checkRecords(Object.values(unitsShard.pages), unitsShard.meta.releases);
    checkRecords(Object.values(buildingsShard.entities), buildingsShard.meta.releases);
    expect([...seenReleases].sort((a, b) => a - b)).toEqual(Array.from({ length: 15 }, (_, index) => index));
  });

  it('未知 ID、非整数与原型链键均安全返回 null 且不抛错', () => {
    const invalidInputs: readonly unknown[] = [
      -1,
      15,
      999,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '0',
      'toString',
      'constructor',
      'valueOf',
      '__proto__',
      null,
      undefined,
    ];
    for (const input of invalidInputs) {
      expect(timelineReleaseDlcIndex(input as number), `input ${String(input)}`).toBeNull();
    }
  });
});
