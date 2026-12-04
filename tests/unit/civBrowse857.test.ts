import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { DLCS } from '../../src/domain/dlc';
import { parseRequirements } from '../../src/domain/civRequirements';
import { civStatus } from '../../src/domain/simulator';
import { filterCivs } from '../../src/features/civs/logic/filter';
import {
  browseCivs,
  browseDetailPath,
  coveredCivTypesFromDesc,
  readBrowseReturn,
  suggestedRequirements,
  splitUniqueUnitLabel,
  supplementalCivTypes,
  uniqueUnitLabel,
  writeBrowseQuery,
  type BrowseFilters,
} from '../../src/features/civs/logic/browse';
import { techs, trees, units } from './helpers';

const ctx = { units, techs, trees };
const empty: BrowseFilters = { q: '', ty: '', dlc: '' };
const names = (list: readonly { en: string }[]) => list.map((civ) => civ.en).sort();
const available = (key: string) => civs.filter((civ) => civStatus(trees, civ.en)[key] === 1);

describe('#857 文明列表筛选', () => {
  it('默认列出全部文明，名称支持拼音前缀，不按团战位置过滤', () => {
    expect(browseCivs(civs, empty, [], null).civs).toHaveLength(civs.length);
    expect(names(browseCivs(civs, { q: 'falanke', ty: '', dlc: '' }, [], null).civs)).toContain('Franks');
    expect(names(browseCivs(civs, { q: 'ymny', ty: '', dlc: '' }, [], null).civs)).toContain('Armenians');
    expect(names(filterCivs(civs, { q: '法兰克', ty: 'cav', dlc: '' }))).toEqual(['Franks']);
    expect(names(browseCivs(civs, { q: '法兰克', ty: 'cav', dlc: '' }, [], null).civs)).toEqual(['Franks']);
  });

  it('骑士与西方霸主按科技树和首发版本取交集', () => {
    const knight = browseCivs(civs, empty, parseRequirements(['u:38']), ctx);
    expect(names(knight.civs)).toEqual(names(available('u38')));
    expect(names(knight.civs)).toContain('Franks');
    expect(names(knight.civs)).not.toContain('Aztecs');
    const west = String(DLCS.findIndex((dlc) => dlc.zh === '西方霸主'));
    const both = browseCivs(civs, { q: '', ty: '', dlc: west }, parseRequirements(['u:38']), ctx);
    const expected = available('u38').filter((civ) => String(civ.dlc) === west);
    expect(names(both.civs)).toEqual(names(expected));
    expect(names(browseCivs(civs, { q: '勃艮第', ty: 'cav', dlc: west }, [], null).civs)).toEqual(['Burgundians']);
  });

  it('无效条件或数据未加载时不放宽结果', () => {
    expect(browseCivs(civs, empty, parseRequirements(['bad']), ctx)).toMatchObject({ civs: [], blocked: true, loading: false });
    expect(browseCivs(civs, empty, parseRequirements(['u:38']), null)).toMatchObject({ civs: [], blocked: false, loading: true });
  });

  it('候选默认项按中文精确名取可用文明更多的记录', () => {
    expect(suggestedRequirements(ctx).map((item) => `${item.ref.kind}:${item.ref.id}:${item.entity.zh}`)).toEqual([
      'unit:38:骑士',
      'unit:24:弩手',
      'unit:359:长戟兵',
      'tech:435:血统',
      'tech:437:扳指',
    ]);
  });

  it('独特单位标签去掉英文对照', () => {
    const armenians = civs.find((civ) => civ.en === 'Armenians');
    expect(uniqueUnitLabel(armenians?.uu ?? '')).toBe('复合弓箭手 (步弓手)，牧师战士 (步兵)');
  });

  it('独特单位两级软换行拆分保持 56 文明原文逐字节一致', () => {
    let entryCount = 0;
    for (const civ of civs) {
      const label = uniqueUnitLabel(civ.uu);
      const entries = splitUniqueUnitLabel(label);
      entryCount += entries.length;
      expect(entries.map((entry) => entry.raw).join(''), civ.en).toBe(label);
      for (const entry of entries.filter((item) => !item.plain)) {
        expect(entry.type).toMatch(/^\([^)]+\)$/u);
        expect(entry.raw).toBe(`${entry.name}${entry.space}${entry.type}${entry.sep}`);
      }
    }
    expect(civs).toHaveLength(56);
    expect(entryCount).toBe(86);
    const armenians = splitUniqueUnitLabel('复合弓箭手 (步弓手)，牧师战士 (步兵)');
    expect(armenians).toHaveLength(2);
    expect(armenians[0]).toMatchObject({ name: '复合弓箭手', space: ' ', type: '(步弓手)', sep: '，', plain: false });
    expect(splitUniqueUnitLabel('胡斯派战车 (攻城火药单位)、')[0]).toMatchObject({ name: '胡斯派战车', type: '(攻城火药单位)', sep: '、' });
    expect(splitUniqueUnitLabel('无括号异常文本')[0]).toMatchObject({ raw: '无括号异常文本', plain: true });
  });

  it('重置写入会清掉位置与历史视图参数，并保留真正无关查询', () => {
    const next = writeBrowseQuery(new URLSearchParams('q=法兰克&ty=cav&pos=pk&dlc=6&req=u:38&view=compact&foo=bar'), empty, []);
    expect(next.toString()).toBe('foo=bar');
    expect(writeBrowseQuery(new URLSearchParams('view=globe&q=法兰克'), empty, []).toString()).toBe('');
  });
});

describe('issue 1831 56 国定位去重与 104 项类型闭环', () => {
  const byEn = new Map(civs.map((civ) => [civ.en, civ] as const));

  it('全 56 国补充标签分布精确为 32/18/6/0 且保留原序', () => {
    const buckets: Record<0 | 1 | 2 | 3, string[]> = { 0: [], 1: [], 2: [], 3: [] };
    for (const civ of civs) {
      const count = Math.min(supplementalCivTypes(civ).length, 3) as 0 | 1 | 2 | 3;
      buckets[count].push(civ.en);
    }
    expect(civs).toHaveLength(56);
    expect(buckets[0]).toHaveLength(32);
    expect(buckets[1]).toHaveLength(18);
    expect(buckets[2]).toHaveLength(6);
    expect(buckets[3]).toHaveLength(0);
    expect(buckets[0]).toEqual(expect.arrayContaining(['Armenians', 'Aztecs', 'Bulgarians', 'Celts', 'Vietnamese', 'Britons', 'Gurjaras', 'Mapuche']));
    for (const [en, expected] of [
      ['Poles', ['eco']],
      ['Chinese', ['naval']],
      ['Burmese', ['monk']],
      ['Dravidians', ['arch']],
      ['Koreans', ['arch']],
      ['Mongols', ['cav']],
      ['Bengalis', ['cav']],
      ['Khmer', ['cav']],
    ] as const) {
      expect(supplementalCivTypes(byEn.get(en)!), en).toEqual([...expected]);
    }
    for (const [en, expected] of [
      ['Bohemians', ['inf', 'siege']],
      ['Byzantines', ['arch', 'naval']],
      ['Hindustanis', ['cav', 'arch']],
      ['Saracens', ['arch', 'cav']],
      ['Tatars', ['cav', 'arch']],
      ['Turks', ['siege', 'cav']],
    ] as const) {
      expect(supplementalCivTypes(byEn.get(en)!), en).toEqual([...expected]);
    }
    expect(civs.every((civ) => supplementalCivTypes(civ).length <= 2)).toBe(true);
  });

  it('104 项原始类型逐项满足定位涵盖与补充标签互斥闭环', () => {
    let total = 0;
    for (const civ of civs) {
      const covered = coveredCivTypesFromDesc(civ.desc);
      const supplemental = supplementalCivTypes(civ);
      for (const type of civ.ty) {
        total += 1;
        expect(covered.has(type) !== supplemental.includes(type), `${civ.en}:${type}`).toBe(true);
      }
    }
    expect(total).toBe(104);
  });

  it('5 个第三类型在主定位或补充标签中闭环可见', () => {
    expect(byEn.get('Burmese')?.desc).toContain('骑兵');
    expect(supplementalCivTypes(byEn.get('Burmese')!)).toEqual(['monk']);
    expect(byEn.get('Dravidians')?.desc).toContain('海军');
    expect(supplementalCivTypes(byEn.get('Dravidians')!)).toEqual(['arch']);
    expect(byEn.get('Koreans')?.desc).toContain('海军');
    expect(supplementalCivTypes(byEn.get('Koreans')!)).toEqual(['arch']);
    expect(supplementalCivTypes(byEn.get('Bohemians')!)).toContain('siege');
    expect(supplementalCivTypes(byEn.get('Byzantines')!)).toContain('naval');
  });

  it('14 个专有词文明共 15 处词项、2 个步弓手文明原文保留且不误折叠', () => {
    const specialWords = ['火药', '骆驼', '骑射手', '象兵', '大象', '反制单位'] as const;
    const specialCivs = civs.filter((civ) => specialWords.some((word) => civ.desc.includes(word)));
    const stepArcherCivs = civs.filter((civ) => civ.desc.includes('步弓手'));
    expect(specialCivs.map((civ) => civ.en).sort()).toEqual(
      [
        'Bengalis',
        'Bohemians',
        'Chinese',
        'Gurjaras',
        'Hindustanis',
        'Jurchens',
        'Khmer',
        'Mapuche',
        'Mongols',
        'Portuguese',
        'Saracens',
        'Spanish',
        'Tatars',
        'Turks',
      ].sort(),
    );
    expect(specialCivs.reduce((sum, civ) => sum + specialWords.filter((word) => civ.desc.includes(word)).length, 0)).toBe(15);
    expect(stepArcherCivs.map((civ) => civ.en).sort()).toEqual(['Britons', 'Chinese']);
    expect(new Set([...specialCivs, ...stepArcherCivs].map((civ) => civ.en)).size).toBe(15);
    expect(byEn.get('Hindustanis')?.desc).toBe('骆驼和火药文明');
    expect(byEn.get('Mapuche')?.desc).toBe('骑兵与反制单位文明');
    expect(byEn.get('Mongols')?.desc).toBe('骑射手文明');
    expect(byEn.get('Britons')?.desc).toBe('步弓手文明');
    expect(byEn.get('Chinese')?.desc).toBe('步弓手和火药文明');
    expect(new Set(coveredCivTypesFromDesc('骑射手文明'))).toEqual(new Set());
    expect(new Set(coveredCivTypesFromDesc('骆驼和火药文明'))).toEqual(new Set());
    expect(new Set(coveredCivTypesFromDesc('象兵和海军文明'))).toEqual(new Set(['naval']));
    expect(new Set(coveredCivTypesFromDesc('攻城武器和大象文明'))).toEqual(new Set(['siege']));
    expect(new Set(coveredCivTypesFromDesc('步弓手文明'))).toEqual(new Set(['arch']));
    expect(new Set(coveredCivTypesFromDesc('步弓手和火药文明'))).toEqual(new Set(['arch']));
  });

  it('边界输入、原型键与 8 类筛选计数零退化', () => {
    expect(new Set(coveredCivTypesFromDesc(''))).toEqual(new Set());
    expect(new Set(coveredCivTypesFromDesc('   '))).toEqual(new Set());
    expect(new Set(coveredCivTypesFromDesc(' 步兵与海军文明 '))).toEqual(new Set(['inf', 'naval']));
    expect(new Set(coveredCivTypesFromDesc('骑兵和弓兵'))).toEqual(new Set(['cav', 'arch']));
    expect(new Set(coveredCivTypesFromDesc('constructor文明'))).toEqual(new Set());
    expect(new Set(coveredCivTypesFromDesc('toString与prototype文明'))).toEqual(new Set());
    const counts = { cav: 28, inf: 23, arch: 17, monk: 7, naval: 14, siege: 9, eco: 1, def: 5 };
    for (const [ty, count] of Object.entries(counts)) {
      expect(filterCivs(civs, { q: '', ty, dlc: '' }), ty).toHaveLength(count);
    }
  });
});

describe('文明详情的列表筛选来源', () => {
  it('只传已应用的条件，并恢复名称、类型、版本及单位和科技', () => {
    const path = browseDetailPath('Aztecs', { q: ' 阿兹特克 ', ty: 'inf', dlc: '1' }, parseRequirements(['u:24', 't:437']));
    const params = new URLSearchParams(path.split('?')[1]);
    expect(params.get('civList')).toBe('q=%E9%98%BF%E5%85%B9%E7%89%B9%E5%85%8B&ty=inf&dlc=1&req=u%3A24%2Ct%3A437');
    params.set('returnTo', '/start?sgv=1');
    expect(readBrowseReturn(params, ctx, false)).toEqual({
      kind: 'filtered',
      to: '/civs?q=%E9%98%BF%E5%85%B9%E7%89%B9%E5%85%8B&ty=inf&dlc=1&req=u%3A24%2Ct%3A437',
      listQuery: 'q=%E9%98%BF%E5%85%B9%E7%89%B9%E5%85%8B&ty=inf&dlc=1&req=u%3A24%2Ct%3A437',
    });
    expect(browseDetailPath('Aztecs', empty, [])).toBe('/civ/Aztecs');
    expect(readBrowseReturn(new URLSearchParams({ returnTo: '/start?sgv=1' }), ctx, false)).toEqual({ kind: 'absent' });
  });

  it('沿用重复 req 的交集语义，等待目录验证，并在目录加载失败时回退', () => {
    const params = new URLSearchParams({ civList: 'ty=inf&req=u:24&req=t:437' });
    expect(readBrowseReturn(params, null, true)).toEqual({ kind: 'pending', listQuery: 'ty=inf&req=u%3A24%2Ct%3A437' });
    expect(readBrowseReturn(params, null, false)).toEqual({ kind: 'invalid' });
    expect(readBrowseReturn(params, ctx, false)).toEqual({
      kind: 'filtered',
      to: '/civs?ty=inf&req=u%3A24%2Ct%3A437',
      listQuery: 'ty=inf&req=u%3A24%2Ct%3A437',
    });
  });

  it('整组拒绝损坏、越界或冲突的来源', () => {
    for (const civList of [
      '',
      'https://example.com/#/civs?ty=inf',
      '../civs?ty=inf',
      '/units?q=弩手',
      'ty=inf&civList=q%3DAztecs',
      'ty=inf&ty=cav',
      'ty=constructor',
      'ty=inf&dlc=9999',
      'ty=inf&q=%E0',
      'ty=inf&req=u:24,broken',
      'ty=inf&req=u:24&req=t:999999999',
      'q=' + 'x'.repeat(4096),
    ]) {
      expect(readBrowseReturn(new URLSearchParams({ civList }), ctx, false), civList.slice(0, 42)).toEqual({ kind: 'invalid' });
    }
    expect(readBrowseReturn(new URLSearchParams('civList=q%3D%FF'), ctx, false)).toEqual({ kind: 'invalid' });
    expect(readBrowseReturn(new URLSearchParams('civList=ty%3Dinf&civList=ty%3Dcav'), ctx, false)).toEqual({ kind: 'invalid' });
  });

  it('历史地球标记只识别精确单值 view=globe，并降级为纯列表回程', () => {
    expect(readBrowseReturn(new URLSearchParams({ civList: 'view=globe' }), ctx, false)).toEqual({ kind: 'absent' });
    const filtered = new URLSearchParams({ civList: 'view=globe&q=Britons' });
    expect(readBrowseReturn(filtered, ctx, false)).toEqual({ kind: 'filtered', to: '/civs?q=Britons', listQuery: 'q=Britons' });

    const withReq = new URLSearchParams({ civList: 'view=globe&ty=inf&req=u:24' });
    expect(readBrowseReturn(withReq, null, true)).toEqual({ kind: 'pending', listQuery: 'ty=inf&req=u%3A24' });
    expect(readBrowseReturn(withReq, ctx, false)).toEqual({ kind: 'filtered', to: '/civs?ty=inf&req=u%3A24', listQuery: 'ty=inf&req=u%3A24' });

    for (const bad of [
      'view=foo',
      'view=list',
      'view=Globe',
      'view=',
      'view=globe&view=globe',
      'view=globe&view=list',
      'view=globe&q=%20%20',
      'view=globe&q=%20&ty=cav',
      'view=globe&req=u:999999999',
      'view=globe&unknown=1',
    ]) {
      expect(readBrowseReturn(new URLSearchParams({ civList: bad }), ctx, false), bad).toEqual({ kind: 'invalid' });
    }
  });
});
