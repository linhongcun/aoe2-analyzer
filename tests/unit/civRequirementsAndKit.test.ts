import { describe, expect, it } from 'vitest';
import pageMetadata from '../../data/game/page-metadata.json';
import searchPy from '../../data/game/search-py.json';
// @ts-expect-error 纯 JS 分层脚本
import { coreStaticViolations, parseImports, sourceFiles } from '../../scripts/check-layers.mjs';
import { civByEn, civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ARCH_SETS, civArchSet, isArchSetId } from '../../src/domain/civArchitecture';
import { allCivBonuses } from '../../src/domain/civBonus';
import { buildingFirstParagraph, regionalBuildings, uniqueBuildings } from '../../src/domain/civBuildings';
import { civRegionalUnitItems } from '../../src/domain/civKit';
import { openingBuildIds, openingText } from '../../src/domain/civOpening';
import {
  EMPTY_CIV_FILTERS,
  filterCivsByRequirements,
  parseRequirements,
  readCivRequirements,
  requirementToken,
  resolveRequirements,
  searchRequirements,
  writeCivRequirements,
  type CivRequirementFilters,
} from '../../src/domain/civRequirements';
import { civStatus } from '../../src/domain/civStatus';
import { DAT } from '../../src/domain/datEffects';
import { regionalUnitLines } from '../../src/domain/civUnits';
import { search, withSearchPy } from '../../src/domain/search';
import type { Civ } from '../../src/domain/types';
import { filterCivs } from '../../src/features/civs/logic/filter';
import { TREES as trees } from './helpers/coreContext';

const reqCtx = { units: CORE.units, techs: CORE.techs, trees };
const names = (list: readonly Civ[]) => list.map((c) => c.en);
const conds = (...v: string[]) => parseRequirements(v);
const select = (...v: string[]) => names(filterCivsByRequirements(civs, conds(...v), reqCtx));
const paladinBloodlines = ['Cumans', 'Huns', 'Lithuanians', 'Magyars', 'Spanish', 'Teutons'];
const sticky: CivRequirementFilters = { q: '接收者的搜索', ty: 'naval', dlc: '13' };

const EXPECTED_ARCH: Record<string, number> = {
  Armenians: 6, Aztecs: 5, Bengalis: 7, Berbers: 4, Bohemians: 8, Britons: 2, Bulgarians: 8, Burgundians: 2,
  Burmese: 10, Byzantines: 6, Celts: 2, Chinese: 3, Cumans: 11, Danes: 13, Dravidians: 7, Ethiopians: 9,
  Franks: 2, Georgians: 6, Goths: 1, Gurjaras: 7, Hindustanis: 7, Huns: 1, Incas: 12, Italians: 6,
  Japanese: 3, Jurchens: 3, Khitans: 3, Khmer: 10, Koreans: 3, Lithuanians: 8, Magyars: 8, Malay: 10,
  Malians: 9, Mapuche: 12, Mayans: 5, Mongols: 3, Muisca: 12, Persians: 4, Poles: 8, Portuguese: 6,
  Romans: 6, Saracens: 4, Saxons: 2, Shu: 3, Sicilians: 6, Slavs: 8, Spanish: 6, Tatars: 11,
  Teutons: 1, Tupi: 12, Turks: 4, Varangians: 13, Vietnamese: 3, Vikings: 13, Wei: 3, Wu: 3,
};

const EXPECTED_REG_BLDG: Record<string, number[]> = {
  Armenians: [1806, 1808], Georgians: [1806, 1808], Hindustanis: [1754], Persians: [1754],
  Khitans: [1889], Incas: [2556], Mapuche: [2556], Muisca: [2556], Tupi: [2556],
};
const EXPECTED_UNIQ_BLDG: Record<string, number[]> = { Portuguese: [1021], Malay: [1189], Bulgarians: [1251], Sicilians: [1665], Poles: [1734] };

describe('文明必备条件筛选、搜索与分享 URL', () => {
  it('全部 199 科技与 248 单位单条件查询与科技树一致，AND 交集与形态区分正确', () => {
    expect([CORE.techs.length, CORE.units.length]).toEqual([199, 248]);
    for (const t of CORE.techs) {
      const lit = civs.filter((c) => civStatus(trees, c.en)[`t${t.id}`] === 1);
      const exp = lit.filter((c) => !(DAT.treeDisabled && Object.hasOwn(DAT.treeDisabled, c.en) && DAT.treeDisabled[c.en]?.includes(t.id)));
      expect([[...t.civs].sort(), select(`t:${t.id}`)], `t:${t.id}`).toEqual([names(lit).sort(), names(exp)]);
    }
    for (const u of CORE.units) {
      const exp = civs.filter((c) => civStatus(trees, c.en)[`u${u.id}`] === 1);
      expect([[...u.civs].sort(), select(`u:${u.id}`)], `u:${u.id}`).toEqual([names(exp).sort(), names(exp)]);
    }
    expect([select('u:569,t:435'), select('t:435,u:569'), select('u:569,t:435,t:39')]).toEqual([
      paladinBloodlines, paladinBloodlines, ['Huns', 'Lithuanians', 'Magyars', 'Spanish'],
    ]);
    expect([select('u:1813'), select('u:569').includes('Persians'), select('u:1813,u:569'), select('u:530,t:437'), select('u:7').includes('Turks'), select('u:6').includes('Turks'), select('t:213,t:249').includes('Vikings')]).toEqual([
      ['Persians'], false, [], [], true, false, true,
    ]);
    const both39 = conds('u:39,t:39');
    expect([both39.map((c) => requirementToken(c.ref!)), resolveRequirements(both39, reqCtx).map((c) => c.entity?.en), select('u:39,t:39').includes('Cumans'), select('u:39,t:39').includes('Huns')]).toEqual([
      ['u:39', 't:39'], ['Cavalry Archer', 'Husbandry'], false, true,
    ]);
  });

  it('语法/未知 ID 阻断放宽、447 项全量搜索、URL 与 sticky 组合', () => {
    const dupSp = new URLSearchParams('req=u%3A569&req=t%3A435%2Ct%3A39&req=u%3A569');
    expect(names(filterCivsByRequirements(civs, conds(...dupSp.getAll('req')), reqCtx))).toEqual(['Huns', 'Lithuanians', 'Magyars', 'Spanish']);
    expect([conds(), conds(''), conds('', 'u:569', '')]).toEqual([[], [], conds('u:569')]);
    for (const bad of ['u569', 'x:569', 'U:569', 'u:', 'u:0569', 'u:569 ', 'u:5e2', 't:0', 'u:1.5', 'u:-1', 'u:9007199254740992', `t:${'9'.repeat(400)}`, 'u:999999999', 't:999999999']) {
      expect(select(`u:569,${bad}`), bad).toEqual([]);
    }
    for (const emptySeg of [',u:569', 'u:569,', 'u:569,,t:435']) {
      expect(names(filterCivsByRequirements(civs, conds(emptySeg), reqCtx)), emptySeg).toEqual([]);
    }

    expect([searchRequirements(reqCtx, '', 'all').length, searchRequirements(reqCtx, '', 'unit').length, searchRequirements(reqCtx, '', 'tech').length]).toEqual([447, 248, 199]);
    expect([
      searchRequirements(reqCtx, '近卫军', 'unit').map((o) => o.ref.id),
      searchRequirements(reqCtx, '精锐钦察', 'unit').map((o) => o.ref.id),
      searchRequirements(reqCtx, '  ELITE SKIRMISHER  ', 'unit').map((o) => o.ref),
    ]).toEqual([[759, 761, 41, 555], [1233, 1260], [{ kind: 'unit', id: 6 }]]);
    for (const q of ['血统', ' BLOODLINES ', 'xuetong', 'xt']) expect(searchRequirements(reqCtx, q, 'tech').map((o) => o.ref)).toContainEqual({ kind: 'tech', id: 435 });

    expect(readCivRequirements(new URLSearchParams('utm_source=community'), sticky)).toEqual({ filters: sticky, conditions: [], owned: false });
    expect(readCivRequirements(new URLSearchParams('req='), sticky)).toEqual({ filters: EMPTY_CIV_FILTERS, conditions: [], owned: true });
    expect(readCivRequirements(new URLSearchParams('ty=cav'), sticky)).toEqual({ filters: { ...EMPTY_CIV_FILTERS, ty: 'cav' }, conditions: [], owned: true });
    const orig = new URLSearchParams('utm_source=community&req=u%3A7&q=old');
    const written = writeCivRequirements(orig, { q: 'Huns', ty: 'cav', dlc: '1' }, conds('u:569,t:435'));
    expect([orig.get('q'), written.get('utm_source'), written.getAll('req')]).toEqual(['old', 'community', ['u:569,t:435']]);
    expect(readCivRequirements(written, sticky)).toEqual({ filters: { q: 'Huns', ty: 'cav', dlc: '1' }, conditions: conds('u:569,t:435'), owned: true });
    const withErr = writeCivRequirements(new URLSearchParams(), EMPTY_CIV_FILTERS, conds('u:39,u:999999999,bad,'));
    expect(filterCivsByRequirements(civs, readCivRequirements(withErr, sticky).conditions, reqCtx)).toEqual([]);
    const fHuns = { q: 'Hun', ty: 'cav', dlc: '1' };
    expect(names(filterCivsByRequirements(filterCivs(civs, fHuns), conds('u:569,t:435'), reqCtx))).toEqual(['Huns']);
  });
});

describe('文明建筑风格、区域/独特兵建、静态边界、文案与推荐开局', () => {
  it('56 国建筑风格、10 栋建筑首段、区域单位线与区域/独特建筑及 core 静态隔离', () => {
    expect([Object.keys(ARCH_SETS).map(Number).sort((a, b) => a - b), civs.length]).toEqual([[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], 56]);
    const archCounts = new Map<number, number>();
    for (const c of civs) {
      expect([c.archSet, isArchSetId(c.archSet)], c.en).toEqual([EXPECTED_ARCH[c.en], true]);
      archCounts.set(c.archSet, (archCounts.get(c.archSet) ?? 0) + 1);
    }
    expect(Array.from({ length: 13 }, (_, i) => archCounts.get(i + 1) ?? 0)).toEqual([3, 5, 10, 4, 2, 8, 4, 6, 2, 3, 2, 4, 3]);
    expect([civArchSet(1)?.zh, civArchSet(13)?.zh, civArchSet(0), civArchSet(14), isArchSetId(1.5)]).toEqual(['中欧', '北欧', undefined, undefined, false]);

    for (const id of [1021, 1189, 1251, 1665, 1734, 1754, 1806, 1808, 1889, 2556]) {
      const p = buildingFirstParagraph(CORE.buildingById[id]!.desc);
      expect([p.length > 0, p.includes('升级：'), p.includes('\n')], String(id)).toEqual([true, false, false]);
    }
    expect([buildingFirstParagraph(''), buildingFirstParagraph('  首段。\n升级：后续段。')]).toEqual(['', '首段。']);

    const byCiv = new Map(civs.map((c) => [c.en, civRegionalUnitItems(c, CORE.units, CORE.techs)]));
    for (const c of civs) {
      const st = civStatus(trees, c.en);
      const expU = CORE.units.filter((u) => u.type === 'RegionalUnit' && st['u' + u.id] === 1).map((u) => u.id).sort((a, b) => a - b);
      expect(byCiv.get(c.en)!.flatMap((i) => i.stages.map((u) => u.id)).sort((a, b) => a - b), c.en).toEqual(expU);
      expect(regionalUnitLines(c.en, CORE.units).flat().map((u) => u.id).sort((a, b) => a - b), c.en).toEqual(expU);
      expect(regionalBuildings(c.en, CORE.buildings).map((b) => b.id).sort((a, b) => a - b), c.en).toEqual(EXPECTED_REG_BLDG[c.en] ?? []);
      expect(uniqueBuildings(c.en, CORE.buildings).map((b) => b.id), c.en).toEqual(EXPECTED_UNIQ_BLDG[c.en] ?? []);
    }
    const flat = [...byCiv.values()].flat();
    expect([
      [...byCiv.values()].filter((x) => x.length > 0).length, flat.length, flat.reduce((n, x) => n + x.stages.length, 0),
      [1, 2, 3, 4].map((l) => flat.filter((x) => x.stages.length === l).length),
      [flat.filter((x) => x.related).length, flat.filter((x) => !x.related).length],
    ]).toEqual([51, 103, 179, [37, 60, 2, 4], [57, 46]]);
    expect([
      byCiv.get('Aztecs')![0]!.stages.map((u) => u.id), byCiv.get('Aztecs')![0]!.related, byCiv.get('Mayans')![0]!.related,
      byCiv.get('Muisca')![0]!.stages.map((u) => u.id), regionalUnitLines('Hindustanis', CORE.units).flat().includes(CORE.unitById[207]!),
      regionalUnitLines('unknown', CORE.units), regionalBuildings('unknown', CORE.buildings), uniqueBuildings('unknown', CORE.buildings),
    ]).toEqual([[751, 753, 752], false, true, [2550, 2588, 2552, 2554], false, [], [], []]);

    const edges = (sourceFiles as () => string[])().flatMap((f) => (parseImports as (p: string) => unknown[])(f));
    expect((coreStaticViolations as (e: unknown[], iso: string[], t: string) => unknown[])(edges, ['src/app/CivDetailPage.tsx', 'src/domain/civArchitecture.ts'], 'src/data/core.ts')).toEqual([]);
  });

  it('文明文字、撒克逊 +35 索引同步与推荐开局匹配', () => {
    for (const c of civs) {
      for (const v of Object.values(c)) {
        const text = Array.isArray(v) ? v.filter((x) => typeof x === 'string').join('\n') : typeof v === 'string' ? v : '';
        expect(/可可|•/.test(text), `${c.en}:${text}`).toBe(false);
      }
    }
    const t1379 = CORE.techById[1379]!;
    expect(civByEn('Mapuche')!.ct).toBe(`${t1379.zh} (${t1379.desc.replace(/。$/, '')})｜${t1379.en}`);
    expect([CORE.unitById[2552]!.zh, CORE.techById[1496]!.zh, civByEn('Franks')!.ct]).toEqual([
      '蔷琵战士', '王家敕令骑兵', '王家敕令骑兵 (骑马弩手花费的黄金 -40%)｜Ordonnance Companies',
    ]);

    const NEW_TEXT = '磨坊、木料和采矿场建成后，提供的食物 +35、石料 +10';
    const NEW_BON1 = '每控制一个城镇中心或城堡，徒步士兵（步兵、步弓手与掷矛手）花费 -5% (最多 -20%)';
    expect([civByEn('Saxons')!.bon[0], civByEn('Saxons')!.bon[1], JSON.stringify(civs).includes('提供的食物 +50'), JSON.stringify(pageMetadata).includes('提供的食物 +50'), JSON.stringify(civs).includes('每控制一个城镇中心或城堡，步兵花费 -5%')]).toEqual([NEW_TEXT, NEW_BON1, false, false, false]);
    const pyMap = searchPy as Record<string, { py: string; pyi: string }>;
    expect([Object.hasOwn(pyMap, NEW_TEXT), Object.hasOwn(pyMap, NEW_BON1), (pageMetadata as Record<string, { description?: string }>)['/civ/Saxons/bonus/0']?.description, (pageMetadata as Record<string, { description?: string }>)['/civ/Saxons/bonus/1']?.description]).toEqual([true, true, NEW_TEXT, NEW_BON1]);
    const bonusItems = allCivBonuses(civs).map((b) =>
      withSearchPy({ kind: 'bonus', id: b.id, zh: b.zh, en: b.en, href: `/civ/${b.civ}/bonus/${b.idx}`, sub: '', img: '', alt: [civByEn(b.civ)!.zh + b.zh] }),
    );
    expect([
      search(bonusItems, '提供的食物 +35').some((x) => x.href === '/civ/Saxons/bonus/0'),
      search(bonusItems, 'mofang').some((x) => x.href === '/civ/Saxons/bonus/0'),
      search(bonusItems, '提供的食物 +50').some((x) => x.href === '/civ/Saxons/bonus/0'),
    ]).toEqual([true, true, false]);

    expect([
      openingText('芒古代/藤牌弓手/Monaspa', CORE.units),
      openingText('羽冠弓手/骑射手/步弓手/诸葛弩', CORE.units),
      openingText('侦察骑兵 -> 骑射/芒古代', CORE.units),
      openingBuildIds('侦察骑兵 -> 城堡藤牌弓手'),
      openingBuildIds('鹰侦察 -> 城堡弓手'),
      openingBuildIds('速城堡(提前农田) -> 骑士'),
      openingBuildIds('民兵/弓手 -> 城堡骑士'),
    ]).toEqual([
      '蒙古突骑/藤弓兵/莫纳斯帕', '羽箭手/骑射手/步弓手/诸葛弩', '斥候骑兵 -> 骑射手/蒙古突骑',
      ['scouts-18'], [], ['fast-castle-boom'], ['maa-archers-18', 'archers-19'],
    ]);
  });
});
