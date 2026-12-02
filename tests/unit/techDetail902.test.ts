import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Route, Routes } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { civStatus } from '../../src/domain/civStatus';
import { BUILDING_EFFECTS, GENERIC_FX, TECH_EFFECTS } from '../../src/domain/effects';
import { applyTechCivFilter, effectSummary, listedGroupCount, techEffectEntries, techTypeMark, type TechEffectEntry } from '../../src/domain/techDetailView';
import type { Unit } from '../../src/domain/types';
import { TechRepeatableRule } from '../../src/features/techs/components/TechRepeatableRule';
import TechDetail from '../../src/features/techs/components/TechDetail';
import { techEffectText } from '../../src/features/techs/techEffectText';

const visible = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const markup = (location: string) =>
  renderToStaticMarkup(
    createElement(StaticRouter, { location }, createElement(Routes, null, createElement(Route, { path: '/tech/:id', element: createElement(TechDetail) }))),
  );
const render = (location: string) => visible(markup(location));
const summaries = (html: string) => [...html.matchAll(/data-t="effect-summary"[^>]*>([\s\S]*?)<\/p>/g)].map((match) => visible(match[1]!));

let core: Core;

beforeAll(async () => {
  core = await loadCore();
  await loadTrees();
});

describe('#902 科技详情按源码规则呈现', () => {
  it('type 只映射三种目录值，缺失不当成通用', () => {
    expect(techTypeMark('Research')).toEqual({ kind: 'research', label: '通用科技' });
    expect(techTypeMark('UniqueTech')).toEqual({ kind: 'unique', label: '独特科技' });
    expect(techTypeMark('RegionalTech')).toEqual({ kind: 'regional', label: '区域科技' });
    for (const type of [undefined, null, '', 'Foo', 'Unique']) {
      const mark = techTypeMark(type);
      expect(mark.kind).toBe('unknown');
      expect(mark.label).not.toContain('通用');
    }
    expect(core.techById[1014]!.type).toBe('Research');
    expect(core.techById[1013]!.type).toBe('Research');
    expect(core.techById[1012]!.type).toBe('Research');
    expect(core.techById[1452]!.type).toBe('RegionalTech');
  });

  it('血统是一条生命规则，组数随数据计算', () => {
    const tech = core.techById[435]!;
    const entries = techEffectEntries(tech, core.units, core.buildings);
    const rule = TECH_EFFECTS[tech.en]![0]!;
    const matched = core.units.filter((unit) => rule[0](unit));
    expect(entries).toHaveLength(1);
    expect(entries[0]!.kind).toBe('base');
    expect(entries[0]!.units.map((unit) => unit.id).sort((a, b) => a - b)).toEqual(matched.map((unit) => unit.id).sort((a, b) => a - b));
    expect(matched).toHaveLength(92);
    expect(effectSummary(entries[0]!.parts)).toBe('+20 生命值（作用于下方完整名单）');
    expect(BUILDING_EFFECTS[tech.en]).toBeUndefined();
    expect(GENERIC_FX.some((item) => item.req.includes(tech.en))).toBe(false);
    const groups = listedGroupCount(entries, core.units, core.unitById, core.fam);
    expect(groups).toBeGreaterThan(1);
    expect(groups).not.toBe(matched.length);
    expect(readFileSync('src/domain/techDetailView.ts', 'utf8')).not.toMatch(/45\s*组/);
    expect(readFileSync('src/features/techs/components/TechAffects.tsx', 'utf8')).not.toMatch(/45\s*组/);
  });

  it('英皇侍卫的单位视野射程和建筑攻击分成两条', () => {
    const tech = core.techById[3]!;
    const entries = techEffectEntries(tech, core.units, core.buildings);
    expect(entries.map((entry) => entry.id)).toEqual(['unit-0', 'building-0']);
    expect(effectSummary(entries[0]!.parts)).toBe('+1 视野，+1 射程（作用于下方完整名单）');
    expect(entries[0]!.buildings).toHaveLength(0);
    expect(effectSummary(entries[1]!.parts)).toBe('+2 攻击（作用于下方完整名单）');
    expect(entries[1]!.units).toHaveLength(0);
    expect(entries[1]!.buildings.map((building) => building.id).sort((a, b) => a - b)).toEqual([79, 234, 235, 236, 1665]);
  });

  it('中型战船没有编码规则，便携弯弩装置保留视野', () => {
    expect(techEffectEntries(core.techById[34]!, core.units, core.buildings)).toEqual([]);
    const regional = techEffectEntries(core.techById[1452]!, core.units, core.buildings);
    expect(regional).toHaveLength(1);
    expect(regional[0]!.kind).toBe('base');
    expect(effectSummary(regional[0]!.parts)).toContain('+1 视野');
    expect(effectSummary(regional[0]!.parts)).toContain('+1 射程');
    expect(effectSummary(regional[0]!.parts)).toContain('步兵');
    expect(TECH_EFFECTS[core.techById[1452]!.en]).toHaveLength(1);
  });

  it('相同数字的另一条规则或另一组条件不合并，空 req 不挂到普通科技', () => {
    const slits = techEffectEntries(core.techById[608]!, core.units, core.buildings);
    expect(slits.map((entry) => entry.kind)).toEqual(['base', 'combo', 'combo']);
    expect(new Set(slits.map((entry) => effectSummary(entry.parts))).size).toBe(1);
    expect(slits[0]!.req).toEqual([]);
    expect(slits[1]!.req).toEqual(['Arrowslits', 'Guard Tower']);
    expect(slits[2]!.req).toEqual(['Arrowslits', 'Keep']);
    expect(slits[1]!.buildings.map((building) => building.id).sort((a, b) => a - b)).toEqual(
      slits[0]!.buildings.map((building) => building.id).sort((a, b) => a - b),
    );

    const sea = techEffectEntries(core.techById[624]!, core.units, core.buildings);
    expect(sea.every((entry) => entry.kind === 'combo')).toBe(true);
    const fletching = sea.filter((entry) => entry.req.join('|') === 'Fletching|Thalassocracy');
    expect(fletching).toHaveLength(2);
    expect(fletching[0]!.buildings.map((building) => building.id)).not.toEqual(fletching[1]!.buildings.map((building) => building.id));
    expect(sea.filter((entry) => entry.req.includes('Bodkin Arrow'))).toHaveLength(1);
    expect(sea.filter((entry) => entry.req.includes('Bracer'))).toHaveLength(1);

    const empty = GENERIC_FX.map((item, index) => (item.req.length ? -1 : index)).filter((index) => index >= 0);
    expect(empty.length).toBeGreaterThan(0);
    for (const id of [435, 3, 608, 624, 199]) {
      for (const entry of techEffectEntries(core.techById[id]!, core.units, core.buildings)) {
        if (entry.kind !== 'combo') continue;
        expect(entry.req.length).toBeGreaterThan(0);
        expect(entry.req).toContain(core.techById[id]!.en);
        expect(empty).not.toContain(Number(entry.id.slice('combo-'.length)));
      }
    }
  });

  it('筛选保留无法研究、没有对象和未知，只有清空才回到全量', async () => {
    const trees = await loadTrees();
    const tech = core.techById[435]!;
    const entries = techEffectEntries(tech, core.units, core.buildings);
    const known = civs.map((civ) => civ.en);
    const absent = known.find((en) => !tech.civs.includes(en));
    const present = known.find((en) => tech.civs.includes(en));
    expect(absent).toBeTruthy();
    expect(present).toBeTruthy();
    expect(applyTechCivFilter('', tech.civs, known, entries, null).kind).toBe('all');
    expect(applyTechCivFilter('NotACiv', tech.civs, known, entries, civStatus(trees, 'NotACiv')).kind).toBe('unknown');
    expect(applyTechCivFilter(absent!, tech.civs, known, entries, civStatus(trees, absent!)).entries).toEqual([]);
    expect(applyTechCivFilter(absent!, tech.civs, known, entries, civStatus(trees, absent!)).kind).toBe('unavailable');
    const narrowed = applyTechCivFilter(present!, tech.civs, known, entries, civStatus(trees, present!));
    expect(narrowed.kind).toBe('narrowed');
    expect(narrowed.entries[0]!.units.length).toBeLessThan(entries[0]!.units.length);
    expect(applyTechCivFilter(present!, tech.civs, known, entries, null).kind).toBe('pending');

    const lone: TechEffectEntry = {
      id: 'unit-0',
      kind: 'base',
      req: [],
      parts: entries[0]!.parts,
      units: [{ id: 1, civs: ['Franks'] } as Unit],
      buildings: [],
    };
    expect(applyTechCivFilter('Britons', ['Britons'], ['Britons', 'Franks'], [lone], { u1: 0 }).kind).toBe('empty');
    expect(applyTechCivFilter('', ['Britons'], ['Britons'], [lone], null).entries).toHaveLength(1);
  });

  it('页面摘要不拆血统、不给中型战船编无效果，区域科技和目录关联按字面展示', () => {
    const blood = render('/tech/435');
    expect(
      summaries(
        renderToStaticMarkup(
          createElement(
            StaticRouter,
            { location: '/tech/435' },
            createElement(Routes, null, createElement(Route, { path: '/tech/:id', element: createElement(TechDetail) })),
          ),
        ),
      ),
    ).toEqual(['+20 生命值（作用于下方完整名单）']);
    expect(blood).not.toContain('基础效果');
    expect(blood).toContain('未筛选文明');
    expect(blood).toContain('马厩');
    expect(blood).toContain('秒');

    const galley = render('/tech/34');
    expect(galley).not.toContain('无效果');
    expect(galley).toContain('游戏说明');
    expect(galley).toContain('战船');
    expect(galley).not.toContain('+0');

    const regional = render('/tech/1452');
    expect(regional).toContain('区域科技');
    expect(regional).toContain('维京传奇');
    expect(regional).toContain('2026');
    expect(regional).toContain('+1 视野');
    expect(regional).not.toContain('1993');

    const pasture = render('/tech/1014');
    expect(pasture).toContain('通用科技');
    expect(pasture).not.toContain('独特科技');
    expect(pasture).not.toContain('牧场线');
    expect(pasture).toContain('驯化术');

    const chain = render('/tech/199');
    expect(chain).toContain('目录关联');
    expect(chain).toContain('钓线');
    expect(chain).not.toContain('必须');

    const yeomen = render('/tech/3');
    expect(yeomen).toContain('征服者');
    expect(yeomen).toContain('2000');
    expect(yeomen).toContain('+1 视野，+1 射程');
    expect(yeomen).toContain('+2 攻击');
    expect(yeomen).not.toContain('1993');

    const withCiv = markup('/tech/435?civ=Britons&me=Britons&opp=Franks');
    expect(withCiv).toContain('href="/civ/Britons"');
    expect(withCiv).not.toContain('回对局助手');
    expect(withCiv).toContain('data-value=""');
    expect(withCiv).toContain('150');
    expect(withCiv).toContain('100');
    expect(visible(withCiv)).toContain('未筛选文明');
    const trained = render('/tech/884');
    expect(trained).toContain('+50% 训练速度');
    expect(trained).not.toContain('建造速度');
    expect(techEffectText(884, '建造速度 +50%')).toBe('训练速度 +50%');
  });

  it('#1474：箭羽/锥子箭/护腕/化学/斯万箭塔作用对象命中强化教堂（1806）、排除修道院（104）且省略自指前缀', async () => {
    const trees = await loadTrees();
    const known = civs.map((civ) => civ.en);
    for (const tid of [199, 200, 201, 47, 923]) {
      const tech = core.techById[tid]!;
      const entries = techEffectEntries(tech, core.units, core.buildings);
      const allBuildingIds = entries.flatMap((entry) => entry.buildings.map((b) => b.id));
      expect(allBuildingIds, `tech ${tid} includes 1806`).toContain(1806);
      expect(allBuildingIds, `tech ${tid} excludes 104`).not.toContain(104);
      const churchEntry = entries.find((entry) => entry.kind === 'combo' && entry.buildings.some((b) => b.id === 1806));
      expect(churchEntry, `tech ${tid} combo entry`).toBeDefined();
      expect(churchEntry!.req).toEqual([tech.en]);
      expect(churchEntry!.buildings.map((b) => b.id)).toEqual([1806]);
    }

    // 按文明筛选：亚美尼亚保留 1806，法兰克过滤后不含 1806 也不含 104
    const fletching = core.techById[199]!;
    const fEntries = techEffectEntries(fletching, core.units, core.buildings);
    const armFiltered = applyTechCivFilter('Armenians', fletching.civs, known, fEntries, civStatus(trees, 'Armenians'));
    expect(armFiltered.kind).toBe('narrowed');
    expect(armFiltered.entries.flatMap((e) => e.buildings.map((b) => b.id))).toContain(1806);
    expect(armFiltered.entries.flatMap((e) => e.buildings.map((b) => b.id))).not.toContain(104);
    const frFiltered = applyTechCivFilter('Franks', fletching.civs, known, fEntries, civStatus(trees, 'Franks'));
    expect(frFiltered.kind).toBe('narrowed');
    expect(frFiltered.entries.flatMap((e) => e.buildings.map((b) => b.id))).not.toContain(1806);
    expect(frFiltered.entries.flatMap((e) => e.buildings.map((b) => b.id))).not.toContain(104);

    // 自指 combo 省略「需要<本科技>：」前缀，保留 data-kind="combo" 与 data-req，同时保留多科技组合前缀
    const fletchingHtml = markup('/tech/199');
    expect(fletchingHtml).toContain('data-kind="combo"');
    expect(fletchingHtml).toContain('data-req="Fletching"');
    const fletchingSummaries = summaries(fletchingHtml);
    expect(fletchingSummaries).toContain('+1 攻击，+2 射程（作用于下方完整名单）');
    expect(fletchingSummaries.some((s) => s.startsWith('需要箭羽：'))).toBe(false);
    expect(fletchingSummaries.some((s) => s.startsWith('需要箭羽、海上霸主：'))).toBe(true);

    const svanHtml = markup('/tech/923');
    expect(svanHtml).toContain('data-req="Svan Towers"');
    const svanSummaries = summaries(svanHtml);
    expect(svanSummaries).toContain('+2 攻击（作用于下方完整名单）');
    expect(svanSummaries.some((s) => s.startsWith('需要斯万箭塔：'))).toBe(false);
  });

  it('Issue 1477：#/tech/506 呈现经济科技收益直达入口并保留 DetailSource，非收益科技不渲染入口', () => {
    const html506 = markup('/tech/506');
    expect(html506).toContain('class="ulink tech-payoff-entry" href="/eco-payoff?civ=Hindustanis&amp;target=506&amp;age=3"');
    expect(visible(html506)).toContain('查看经济科技收益与研究投入');
    expect(visible(html506)).toContain('本页不逐条模拟属性；持续生产、市场与圣物收益工具已采用固定数据编码，其余效果以游戏说明为准');

    const html202 = markup('/tech/202');
    expect(html202).toContain('class="ulink tech-payoff-entry" href="/eco-payoff?civ=Byzantines&amp;target=202&amp;age=2"');

    for (const id of [213, 13, 34]) {
      expect(markup(`/tech/${id}`), `tech ${id}`).not.toContain('tech-payoff-entry');
    }
  });
});

describe('256 倍科技特殊规则', () => {
  it.each([
    [22, true],
    [8, false],
    [93, false],
  ] as const)('科技 %d 在研究区保留固定源标记', (id, repeatable) => {
    expect(core.techById[id]?.repeatable).toBe(repeatable);
    const research = markup('/tech/' + id).match(/<section[^>]*id="tech-research"[^>]*>([\s\S]*?)<\/section>/)?.[1];
    expect(visible(research ?? '')).toContain(`256 倍模式：${repeatable ? '可重复研究' : '不可重复研究'}`);
  });
  it('间谍的研究标记和弑君模式的叛徒指令有各自的适用范围', () => {
    const spies = render('/tech/408');
    expect(spies).toContain('256 倍模式：不可重复研究');
    expect(spies).toContain('只指随机地图的「间谍」。弑君模式的「叛徒」是可以反复付费使用的指令。');
    expect(render('/tech/8')).not.toContain('弑君模式的「叛徒」');
  });
  it.each([undefined, null, 0, 'false'])('缺失或非布尔源值 %s 走未知态', (repeatable) => {
    const rule = createElement(TechRepeatableRule, { repeatable });
    const html = renderToStaticMarkup(createElement(StaticRouter, { location: '/tech/22' }, rule));
    expect(visible(html)).toContain('256 倍模式：暂无源值');
    expect(visible(html)).toContain('不作可／不可重复判断');
  });
});
