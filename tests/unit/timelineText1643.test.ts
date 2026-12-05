import { existsSync, readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import type { EntitiesTimelineShard, TimelineEntry, TimelineGroup, UnitsTimelineShard } from '../../src/data/entityTimelines';
import { DLCS } from '../../src/domain/dlc';
import {
  TIMELINE_RELEASE_TO_DLC,
  orderTimelineGroups,
  splitDefaultTimelineGroups,
  stripRedundantTimelineVersionPrefix,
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
          { versions: [], text: '首发条目', impact: 'other' },
          { versions: ['1.0b'], text: '旧补丁 b', impact: 'other' },
          { versions: ['1.0c'], text: '旧补丁 c', impact: 'other' },
        ],
      },
      {
        release: 11,
        label: '成王败寇',
        entries: [
          { versions: ['111772'], text: '早期 DE 条目', impact: 'other' },
          { versions: ['125283'], text: '同版第一条', impact: 'buff' },
          { versions: ['125283'], text: '同版第二条', impact: 'nerf' },
          { versions: ['107882', '141935'], text: '多版本跨度条目', impact: 'rework' },
          { versions: [], text: '成王败寇首发条目', impact: 'other' },
        ],
      },
      {
        release: 14,
        label: '维京传奇',
        entries: [{ versions: ['188329'], text: '最新条目', impact: 'buff' }],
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

    const single = orderTimelineGroups([{ release: 14, label: '维京传奇', entries: [{ versions: ['188329'], text: '仅一条', impact: 'other' }] }]);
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
    const allTexts = collectAllTimelineEntries().map(({ entry }) => entry.text);
    expect(allTexts).toHaveLength(3473);
    expect(timelineLexicalStats(allTexts)).toEqual({ cmpFrom: 1108, cmpArrow: 20, cmpEntries: 805, resHits: 1555, bareDigits: 0, compoundSplits: 0 });
  });
});

const TIMELINE_CIV_PREFIX_TEST_RE = /^([^：:，,、\s]{1,12}[：:])\s*/u;
const TIMELINE_REDUNDANT_SUFFIX_TEST_RE = /^(?:版本更新后|版本补丁后|版本后|补丁后|更新后|版本中|补丁中|更新中|版本)[，,]\s*/u;

interface RedundantPrefixExpectation {
  readonly kind: 'direct' | 'civ';
  readonly stripped: string;
  readonly body: string;
  readonly civName?: string;
}

function stripSuffixAtStart(version: string, body: string): string | null {
  if (!body.startsWith(version)) return null;
  const afterVersion = body.slice(version.length);
  const match = TIMELINE_REDUNDANT_SUFFIX_TEST_RE.exec(afterVersion);
  if (!match) return null;
  const stripped = afterVersion.slice(match[0].length);
  return stripped.trim().length > 0 ? stripped : null;
}

function redundantPrefixExpectation(versions: readonly string[], text: string): RedundantPrefixExpectation | null {
  if (versions.length !== 1) return null;
  const version = versions[0];
  if (!version) return null;
  const direct = stripSuffixAtStart(version, text);
  if (direct !== null) return { kind: 'direct', stripped: direct, body: direct };
  const civMatch = TIMELINE_CIV_PREFIX_TEST_RE.exec(text);
  if (!civMatch) return null;
  const civPrefix = civMatch[1]!;
  const body = stripSuffixAtStart(version, text.slice(civMatch[0].length));
  if (body === null) return null;
  return { kind: 'civ', stripped: `${civPrefix}${body}`, body, civName: civPrefix.slice(0, -1) };
}

function collectAllTimelineEntries(): { readonly location: string; readonly entry: TimelineEntry }[] {
  const all: { readonly location: string; readonly entry: TimelineEntry }[] = [];
  const addRecord = (location: string, record: { readonly groups: readonly TimelineGroup[] }) => {
    for (const group of record.groups) for (const entry of group.entries) all.push({ location, entry });
  };
  for (const [entity, record] of Object.entries(civsShard.entities)) addRecord(`civs/${entity}`, record);
  for (const [page, record] of Object.entries(unitsShard.pages)) addRecord(`units/${page}`, record);
  for (const [entity, record] of Object.entries(buildingsShard.entities)) addRecord(`buildings/${entity}`, record);
  return all;
}

function realTimelineEntry(fragment: string): TimelineEntry {
  const exactMatches = collectAllTimelineEntries().filter(({ entry }) => entry.text === fragment);
  const matches = exactMatches.length > 0 ? exactMatches : collectAllTimelineEntries().filter(({ entry }) => entry.text.includes(fragment));
  const uniqueInputs = new Set(matches.map(({ entry }) => `${entry.versions.join('\u0001')}\u0000${entry.text}`));
  if (uniqueInputs.size !== 1) throw new Error(`expected one real timeline entry for ${fragment}, got ${matches.length} matches / ${uniqueInputs.size} inputs`);
  return matches[0]!.entry;
}

function projectTimelineLexemes(text: string): unknown[] {
  const projected: unknown[] = [];
  for (const segment of tokenizeTimelineText(text)) {
    if (segment.kind === 'compare') {
      projected.push({
        kind: 'compare',
        prefix: segment.prefix,
        oldParts: segment.oldParts,
        connector: segment.connector,
        newParts: segment.newParts,
        isArrow: segment.isArrow,
      });
    } else if (segment.kind === 'resource') {
      projected.push(segment);
    }
  }
  return projected;
}

function timelineLexicalStats(texts: readonly string[]) {
  let cmpFrom = 0;
  let cmpArrow = 0;
  let cmpEntries = 0;
  let resHits = 0;
  let bareDigits = 0;
  let compoundSplits = 0;
  const compoundNext = /^[墙门塔矿质护工匠冠车手机箭场法盾甲兵艇船舟栅步卫骑战币]/u;
  for (const text of texts) {
    let hasCompare = false;
    const flatAtoms: InlineAtom[] = [];
    for (const segment of tokenizeTimelineText(text)) {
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
  return { cmpFrom, cmpArrow, cmpEntries, resHits, bareDigits, compoundSplits };
}

describe('stripRedundantTimelineVersionPrefix 展示层重复版本前缀精简（Issue 1806）', () => {
  it('全库 3,473 条实数据命中、保留、文明名、安全不变量与词法零漂移精确成立', () => {
    const rows = collectAllTimelineEntries();
    const civNames = new Set((JSON.parse(readFileSync('data/game/civs.json', 'utf8')) as readonly { readonly zh: string }[]).map((civ) => civ.zh));
    expect(rows).toHaveLength(3473);

    let direct = 0;
    let civ = 0;
    let kept = 0;
    const strippedTexts: string[] = [];
    const transformMismatches: string[] = [];
    const lexemeDrifts: string[] = [];
    const safetyErrors: string[] = [];

    rows.forEach(({ location, entry }, index) => {
      const actual = stripRedundantTimelineVersionPrefix(entry.versions, entry.text);
      const expected = redundantPrefixExpectation(entry.versions, entry.text);
      const expectedText = expected?.stripped ?? entry.text;
      strippedTexts.push(actual);
      if (actual !== expectedText) transformMismatches.push(`${location}#${index}: ${entry.text}`);
      if (JSON.stringify(projectTimelineLexemes(actual)) !== JSON.stringify(projectTimelineLexemes(entry.text))) lexemeDrifts.push(`${location}#${index}`);

      if (!expected) {
        kept += 1;
        return;
      }
      if (expected.kind === 'direct') direct += 1;
      else civ += 1;
      const version = entry.versions[0]!;
      if (!expected.body.trim()) safetyErrors.push(`${location}#${index}: empty body`);
      if (/^[\s，,、：:；;。.]/u.test(expected.body)) safetyErrors.push(`${location}#${index}: leading punctuation or whitespace`);
      if (expected.body.includes(version)) safetyErrors.push(`${location}#${index}: residual version`);
      if (expected.kind === 'civ' && !civNames.has(expected.civName!)) safetyErrors.push(`${location}#${index}: non-civ prefix ${expected.civName}`);
    });

    expect({ direct, civ, stripped: direct + civ, kept }).toEqual({ direct: 1356, civ: 278, stripped: 1634, kept: 1839 });
    expect(safetyErrors.slice(0, 10)).toEqual([]);
    expect(transformMismatches.slice(0, 5)).toEqual([]);
    expect(lexemeDrifts.slice(0, 5)).toEqual([]);
    expect(timelineLexicalStats(strippedTexts)).toEqual({ cmpFrom: 1108, cmpArrow: 20, cmpEntries: 805, resHits: 1555, bareDigits: 0, compoundSplits: 0 });
  });

  it('战车 7 条与 9 种同义后缀真实正例（含柏柏尔 5.3、缅甸 51737 与半角逗号）逐条精简', () => {
    const positives = [
      ['185872版本补丁后，战车训练时间', '战车训练时间从20秒上调到24秒'],
      ['169123版本更新后，普通战车的远程护甲从2下调到1，战车的骑射手护甲', '普通战车的远程护甲从2下调到1，战车的骑射手护甲从1下调到0'],
      ['141935版本更新后，战车生命值', '战车生命值从105下调到100，训练时间从18秒增加到20秒(精锐无变化)'],
      ['111772版本更新后，孟加拉人失去帕提亚战术', '孟加拉人失去帕提亚战术'],
      ['111772版本更新后，战车/精锐战车的近战护甲', '战车/精锐战车的近战护甲从2/2提高到3/3，远程护甲从1/1提高到2/3'],
      ['111772版本更新后，战车/精锐战车对长矛兵系部队附加伤害', '战车/精锐战车对长矛兵系部队附加伤害从0/0上调到1/2'],
      ['99311版本后，战车骑射手护甲', '战车骑射手护甲+1，近战模式附带20%区域伤害'],
      ['5.3补丁后，骆驼射手不再对步兵有伤害加成', '骆驼射手不再对步兵有伤害加成'],
      ['51737更新中，象轿的护甲加成', '象轿的护甲加成从+1/+1上调到+1/+2'],
      ['44725更新后，下马龙骑兵和龙骑兵的视野一致了', '下马龙骑兵和龙骑兵的视野一致了'],
      ['1.0c版本中，可以升级到戟兵', '可以升级到戟兵'],
      ['5.7版本，免费长戟兵升级被删除', '免费长戟兵升级被删除'],
      ['4.8补丁中，射箭孔更变为为箭塔提供额外2支箭', '射箭孔更变为为箭塔提供额外2支箭'],
      ['42848版本后,可以免费升级射手护甲', '可以免费升级射手护甲'],
    ] as const;
    for (const [fragment, expected] of positives) {
      const entry = realTimelineEntry(fragment);
      expect(stripRedundantTimelineVersionPrefix(entry.versions, entry.text), fragment).toBe(expected);
    }
  });

  it('单文明冒号真实正例保留文明限定词，长戟兵版本后接文明冒号仍按直接句首精简', () => {
    const positives = [
      ['罗马：141935版本更新后，失去纵火', '罗马：失去纵火'],
      ['孟加拉：81058版本后，获得供给', '孟加拉：获得供给'],
      ['萨拉森：95810版本补丁后，狂热行为科技删除，修改为健康之家科技', '萨拉森：狂热行为科技删除，修改为健康之家科技'],
      ['孟加拉：81058版本后，大乘佛教可以作用于僧侣了', '孟加拉：大乘佛教可以作用于僧侣了'],
      ['5.7版本后，埃塞俄比亚：免费升级到长戟兵删除', '埃塞俄比亚：免费升级到长戟兵删除'],
    ] as const;
    for (const [fragment, expected] of positives) {
      const entry = realTimelineEntry(fragment);
      expect(stripRedundantTimelineVersionPrefix(entry.versions, entry.text), fragment).toBe(expected);
    }
  });

  it('句中/句末、前后对照、版本作主语、倒装、漏逗号、多版本与无版本起句反例全部原样保留', () => {
    const fragments = [
      '无法建造爆破筏，4.8版本后可以建造',
      '高丽：长枪兵系木材消耗-15%，39284版本后，木材消耗-20%',
      '44725更新之前，中国人的额外村民适用于每个城镇中心',
      '意大利：4.8补丁前，大盾影响掷矛手',
      '42848版本修复了一个bug，这个bug导致火炮战船无法从加快火药单位装填时间加成中受益',
      '1.0c版本开始，步兵从封建时代开始便宜35%',
      '补丁1.0c后，以-200食物和-50木材开始游戏',
      '34699更新后获得雕版印刷术',
      '鞑靼：35584版本后可以研发长戟兵',
      '42848版本后，飞镖骑兵/精锐飞镖骑兵攻击间隔时间是2.2',
      '葡萄牙：39284版本后，黄金成本减少20%，42848版本后，受益的科技研究速度+30%',
      '0远程护甲',
      '1远程护甲',
    ] as const;
    for (const fragment of fragments) {
      const entry = realTimelineEntry(fragment);
      expect(stripRedundantTimelineVersionPrefix(entry.versions, entry.text), fragment).toBe(entry.text);
    }
  });

  it('点分版本、空版本、多版本、空正文、空白规范化、冒号边界与正则元字符防御及 ReDoS 线性边界', () => {
    const unchanged = [
      [['4.8'], '408版本后，测试'],
      [['4.8'], '4.8b版本后，测试'],
      [['1.0'], '1.0c版本中，测试'],
      [['185872'], '185871版本更新后，测试'],
      [[] as readonly string[], '185872版本更新后，测试'],
      [[''], '185872版本更新后，测试'],
      [['111772', '141935'], '111772版本更新后，测试'],
      [['185872'], '185872版本补丁后，'],
      [['185872'], '185872版本补丁后， \u3000'],
      [['141935'], '罗马：141935版本更新后，'],
      [['141935'], '罗马：141935版本更新后，  '],
      [['37650'], '中国、库曼：37650补丁后，无法研发供给'],
      [['141935'], '一二三四五六七八九十甲乙丙：141935版本更新后，测试'],
      [['141935'], '：141935版本更新后，测试'],
      [['.*'], 'aaa版本后，测试'],
    ] as const;
    for (const [versions, text] of unchanged) expect(stripRedundantTimelineVersionPrefix(versions, text), text.slice(0, 30)).toBe(text);

    expect(stripRedundantTimelineVersionPrefix(['141935'], '罗马: 141935版本更新后， 失去纵火')).toBe('罗马:失去纵火');
    expect(stripRedundantTimelineVersionPrefix(['.*'], '.*版本后，测试')).toBe('测试');
    expect(stripRedundantTimelineVersionPrefix(['(a+)+$'], '(a+)+$版本后，测试')).toBe('测试');

    const hostile = [
      ['185872', '甲'.repeat(100_000)],
      ['141935', `罗马：${' '.repeat(100_000)}x`],
      ['185872', `185872${'版本'.repeat(50_000)}`],
      ['(a+)+$', `${'(a+)+$版本后，'}${'a'.repeat(100_000)}`],
    ] as const;
    const start = performance.now();
    for (const [version, input] of hostile) stripRedundantTimelineVersionPrefix([version], input);
    expect(performance.now() - start).toBeLessThan(50);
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
