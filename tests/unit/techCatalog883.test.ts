import { describe, expect, it } from 'vitest';
import { TECH_AKA } from '../../src/data/aliases';
import { civByEn } from '../../src/data';
import { DLCS } from '../../src/domain/dlc';
import {
  filterTechList,
  techBuildingOptions,
  techCivLabel,
  techIsUnlabeled,
  techQueryMatches,
  techReleaseLabel,
  unlabeledTechCount,
  type TechListFilters,
} from '../../src/features/techs/components/techQuery';
import { tech, techById, techs } from './helpers';

const filters = (overrides: Partial<TechListFilters> = {}): TechListFilters => ({ query: '', type: '', age: '', building: '', release: '', ...overrides });
const ids = (overrides: Partial<TechListFilters>) => filterTechList(techs, filters(overrides)).map((t) => t.id);
const releaseOrder = [
  'dlc:0',
  'dlc:1',
  'dlc:2',
  'dlc:3',
  'dlc:4',
  'dlc:5',
  'update:42848',
  'dlc:6',
  'dlc:7',
  'dlc:8',
  'update:81058',
  'dlc:9',
  'dlc:10',
  'update:99311',
  'update:141935',
  'dlc:11',
  'dlc:12',
  'dlc:13',
] as const;
const knownReleaseKeys = new Set<string>(releaseOrder);
const releaseKey = (t: (typeof techs)[number]) => (t.introducedUpdate ? `update:${t.introducedUpdate}` : `dlc:${t.dlc}`);
const expectedDefaultIds = [
  ...releaseOrder.flatMap((key) => techs.filter((t) => releaseKey(t) === key).map((t) => t.id)),
  ...techs.filter((t) => t.introducedUpdate && !knownReleaseKeys.has(releaseKey(t))).map((t) => t.id),
  ...techs.filter((t) => techIsUnlabeled(t)).map((t) => t.id),
];
const originalReleaseIds = techs.filter((t) => t.dlc === 0 && !t.introducedUpdate).map((t) => t.id);
const originalReleaseCount = originalReleaseIds.length;

describe('#883 科技目录搜索与筛选', () => {
  it('默认按首发版本排序，版本内保持源序且目录无重复', () => {
    const shown = filterTechList(techs, filters({}));
    expect(shown.map((t) => t.id)).toEqual(expectedDefaultIds);
    expect(shown).toHaveLength(techs.length);
    expect(new Set(shown.map((t) => t.id)).size).toBe(techs.length);
    expect(shown.slice(0, originalReleaseCount).map((t) => t.id)).toEqual(originalReleaseIds);
    expect(ids({ release: 'update' })).toEqual([486, 49, 875, 46, 902]);
  });

  it('未知更新号排在已知时间线后、未标注前，两组都保留源序', () => {
    const sample = tech('Fletching');
    const knownUpdate = techById[875]!;
    const fixture = [
      { ...sample, id: -1, dlc: null, introducedUpdate: '99999' },
      { ...sample, id: -2, dlc: null, introducedUpdate: undefined },
      knownUpdate,
      { ...sample, id: -3, dlc: 13, introducedUpdate: undefined },
      { ...sample, id: -4, dlc: null, introducedUpdate: '1' },
      { ...sample, id: -5, dlc: null, introducedUpdate: undefined },
      { ...sample, id: -6, dlc: 0, introducedUpdate: undefined },
    ];
    expect(filterTechList(fixture, filters({})).map((t) => t.id)).toEqual([-6, 875, -3, -1, -4, -2, -5]);
    const unlabeledIds = filterTechList(fixture, filters({ release: 'none' }));
    expect(unlabeledIds.map((t) => t.id)).toEqual([-2, -5]);
    expect(unlabeledIds.every(techIsUnlabeled)).toBe(true);
    expect(filterTechList(fixture, filters({ release: 'update' })).map((t) => t.id)).toEqual([875, -1, -4]);
  });

  it('类别、时代、建筑、首发在同一条记录上 AND', () => {
    const yeomen = techById[3]!;
    const matched = filterTechList(techs, filters({ type: 'UniqueTech', age: String(yeomen.age), building: String(yeomen.b), release: String(yeomen.dlc) }));
    expect(matched.every((t) => t.type === 'UniqueTech' && t.age === yeomen.age && t.b === yeomen.b && t.dlc === yeomen.dlc)).toBe(true);
    expect(matched.map((t) => t.id)).toContain(3);
    expect(matched.map((t) => t.id)).toEqual(
      expectedDefaultIds.filter((id) => {
        const t = techById[id]!;
        return t.type === 'UniqueTech' && t.age === yeomen.age && t.b === yeomen.b && t.dlc === yeomen.dlc;
      }),
    );
  });

  it('主研究建筑 ID 选项按首次出现顺序，不按字母序重排且不含农田 50', () => {
    expect(techBuildingOptions(techs)).toEqual([82, 12, 45, 68, 84, 87, 101, 103, 104, 109, 209, 562, 584]);
    expect(ids({ building: '68' })).toEqual(expect.arrayContaining([14, 13, 12, 1014, 1013, 1012]));
    expect(ids({ building: '68' })).toHaveLength(6);
  });

  it('未标注计数与 none 筛选一致，免费更新走 introducedUpdate', () => {
    expect(unlabeledTechCount(techs)).toBe(techs.filter((t) => techIsUnlabeled(t)).length);
    expect(ids({ release: 'none' })).toEqual(expectedDefaultIds.filter((id) => techIsUnlabeled(techById[id]!)));
    expect(ids({ release: 'update' })).toEqual([486, 49, 875, 46, 902]);
    expect(ids({ release: 'update' })).toHaveLength(5);
    expect(unlabeledTechCount(techs)).toBe(0);
  });

  it.each(['英皇侍卫', 'yhsw', 'YHSW', 'yinghuangshiwei'])('%s 只命中英皇侍卫', (query) => {
    expect(ids({ query })).toEqual([3]);
  });

  it('效果文本仍可包含匹配，空白被 norm 忽略', () => {
    expect(ids({ query: '步弓手' })).toContain(3);
    expect(techQueryMatches(techById[3]!, 'ying huang shi wei')).toBe(true);
  });

  it('绞盘弩和 cranequins 命中 1452，且不扩充别名表', () => {
    expect(TECH_AKA).toEqual({ 1452: ['绞盘弩', 'cranequins'] });
    expect(ids({ query: '绞盘弩' })).toEqual([1452]);
    expect(ids({ query: 'cranequins' })).toEqual([1452]);
    expect(ids({ query: 'Crane quins' })).toEqual([1452]);
  });

  it('堡垒按首发顺序保留同名两条，并带上包含匹配', () => {
    expect(ids({ query: '堡垒' })).toEqual([482, 455, 7, 996]);
    const named = filterTechList(techs, filters({ query: '堡垒' })).filter((t) => t.zh === '堡垒');
    expect(named.map((t) => [t.id, t.en, t.age, t.civs[0]])).toEqual([
      [482, 'Stronghold', 3, 'Celts'],
      [7, 'Citadels', 4, 'Persians'],
    ]);
  });

  it('不搜 descEn，也不搜文明名', () => {
    const sample = techs[0]!;
    const decoy = { ...sample, id: -1, zh: '甲', en: 'A', desc: '乙', descEn: 'onlyenglishphrase', py: 'jia', pyi: 'j' };
    expect(techQueryMatches(decoy, 'onlyenglishphrase')).toBe(false);
    expect(techQueryMatches(techById[3]!, '不列颠')).toBe(false);
    expect(techQueryMatches(techById[3]!, 'Britons')).toBe(false);
    expect(ids({ query: '契丹' })).not.toEqual(expect.arrayContaining([1012, 1013, 1014]));
  });

  it('拼音 v 与 u 等价，独特科技才显示文明', () => {
    const sample = techs[0]!;
    expect(techQueryMatches({ ...sample, id: -2, zh: '甲', en: 'A', desc: '乙', py: 'nv', pyi: 'n' }, 'nu')).toBe(true);
    expect(techCivLabel(techById[3]!)).toBe(civByEn('Britons')?.zh);
    expect(techCivLabel({ type: 'UniqueTech', civs: ['Britons', 'Goths'] })).toBe([civByEn('Britons')?.zh, civByEn('Goths')?.zh].join('/'));
    expect(techCivLabel(techById[1452]!)).toBe('');
    expect(techCivLabel(techById[1014]!)).toBe('');
    expect(techCivLabel(techById[1013]!)).toBe('');
    expect(techCivLabel(techById[1012]!)).toBe('');
    expect(ids({ type: 'UniqueTech' })).toEqual(expectedDefaultIds.filter((id) => techById[id]!.type === 'UniqueTech'));
    expect(ids({ type: 'RegionalTech' })).toEqual([1452]);
  });

  it('原版行不写国王时代，免费更新和资料片写文字', () => {
    expect(techReleaseLabel(tech('Fletching'))).toBe('');
    expect(techReleaseLabel({ dlc: 0 })).toBe('');
    expect(techReleaseLabel(techById[875]!)).toBe('免费更新 · 81058');
    expect(techReleaseLabel({ dlc: null })).toBe('未标注');
    expect(techReleaseLabel(tech('Chivalry'))).toBe('失落帝国');
    expect(DLCS[0]?.zh).toBe('国王时代');
    const blank = techs.filter((t) => techReleaseLabel(t) === '');
    expect(blank.length).toBeGreaterThan(0);
    expect(blank.every((t) => t.dlc === 0 && !t.introducedUpdate)).toBe(true);
    expect(techs.map((t) => techReleaseLabel(t)).some((label) => label.includes('国王时代'))).toBe(false);
  });
});
