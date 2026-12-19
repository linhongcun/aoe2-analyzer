import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { civByEn, loadCore, type Core } from '../../src/data';
import { CORE } from '../../src/data/core';
import { civStatus } from '../../src/domain/civStatus';
import { buildFamilies } from '../../src/domain/family';
import {
  CIV_INSIGHTS,
  civBonusInsights,
  civInsights,
  civKitTechInsights,
  civKitUnitInsights,
  insightText,
  UNIT_INSIGHTS,
  unitInsights,
} from '../../src/domain/insights';
import type { Unit } from '../../src/domain/types';
import { CivInlineNotes } from '../../src/features/civs/components/CivInlineNotes';
import UnitDetail from '../../src/features/units/components/UnitDetail';
import { InsightSlot } from '../../src/shared/ui/InsightSlot';
import { TREES as T } from './helpers/coreContext';

const detailState = vi.hoisted(() => ({ core: null as Core | null }));
vi.mock('../../src/data/hooks', () => ({ useCore: () => detailState.core, useTrees: () => T }));
vi.mock('../../src/shared/utils/useCoreTrees', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/shared/utils/useCoreTrees')>();
  return {
    ...actual,
    useCoreTrees: () => ({
      core: { data: detailState.core, pending: !detailState.core, error: false, retry: () => {} },
      trees: { data: T, pending: false, error: false, retry: () => {} },
      retry: () => {},
    }),
  };
});

describe('战车无粮训练造价与鲜为人知/文明轻注槽位', () => {
  const trainingNote = '训练不消耗食物。';
  let fixedCore: Core;
  beforeAll(async () => {
    fixedCore = await loadCore();
  });

  function renderDetail(id: number, replacement?: Unit) {
    const displayUnits = replacement ? fixedCore.units.map((u) => (u.id === id ? replacement : u)) : fixedCore.units;
    const unitIndex = replacement ? { ...fixedCore.unitById, [id]: replacement } : fixedCore.unitById;
    detailState.core = replacement ? { ...fixedCore, units: displayUnits, unitById: unitIndex, fam: buildFamilies(displayUnits, unitIndex) } : fixedCore;
    return renderToStaticMarkup(createElement(StaticRouter, { location: `/unit/${id}` }, createElement(UnitDetail)));
  }

  const region = (html: string, tag: 'section' | 'aside', label: string) => {
    const content = html.match(new RegExp(`<${tag}\\b[^>]*aria-label="${label}"[^>]*>([\\s\\S]*?)<\\/${tag}>`))?.[1];
    expect(content, `应有 ${label}`).toBeDefined();
    return content!;
  };

  it('战车 1759/1761 造价无粮提示、增加食物撤下提示且不抹去精锐升级 800食/800木/45秒', () => {
    for (const id of [1759, 1761]) {
      const html = renderDetail(id);
      const cost = region(html, 'aside', '权威造价与训练');
      expect(cost).toMatch(/alt="木材"[^>]*>60</);
      expect(cost).toMatch(/alt="黄金"[^>]*>60</);
      expect([cost.includes('alt="食物"'), html.includes('data-testid="insight-empty"'), cost.includes(trainingNote), cost.indexOf(trainingNote) > cost.indexOf('data-t="catalog-cost"')]).toEqual([
        false, false, true, true,
      ]);
      const orig = fixedCore.unitById[id]!;
      const replaced = region(renderDetail(id, { ...orig, cost: { ...orig.cost, Food: 1 } }), 'aside', '权威造价与训练');
      expect(replaced).toMatch(/alt="食物"[^>]*>1</);
      expect(replaced).not.toContain(trainingNote);
    }
    for (const id of [38, 1962, 39]) expect(region(renderDetail(id), 'aside', '权威造价与训练')).not.toContain(trainingNote);
    const upgrade = region(renderDetail(1761), 'section', '如何获得与升级');
    expect(upgrade).toMatch(/alt="食物"[^>]*>800</);
    expect(upgrade).toMatch(/alt="木材"[^>]*>800</);
    expect([upgrade.includes('45秒'), upgrade.includes(trainingNote)]).toEqual([true, false]);
  });

  it('单位与文明种子槽位内容、数据核对、InsightSlot .num/.nw 与 CivInlineNotes 挂点', () => {
    const hearthLines = ['近战前自带投掷标枪，无需先研远程科技；造价无粮（80 木 + 35 金）。', '无粮步兵（对照火矛兵）。'];
    expect([unitInsights(2705).map(insightText), unitInsights(2706).map(insightText)]).toEqual([hearthLines, hearthLines]);
    expect([unitInsights(1759), unitInsights(1761), civInsights('Bengalis').map(insightText)]).toEqual([
      [], [], ['战车造价无粮（60 木 + 60 金）。', '无粮骑兵 UU（对照骑士线）。'],
    ]);
    expect(Object.values(CIV_INSIGHTS).flatMap((xs) => xs.map((x) => x.id)).sort()).toEqual([
      'incas-stone', 'persians-tc-hp', 'ratha-cost', 'ratha-foodless', 'saxons-stone', 'teutons-crenellations',
    ]);
    for (const c of ['Malians', 'Koreans', 'Lithuanians', 'Chinese', 'Franks']) expect(civInsights(c)).toEqual([]);

    expect([civStatus(T, 'Teutons').t199, civStatus(T, 'Teutons').t200, civStatus(T, 'Teutons').t201]).toEqual([1, 1, 0]);
    const teut = civInsights('Teutons').map(insightText).join('\n');
    expect([teut.includes('叠箭羽+锥子'), teut.includes('13'), teut.includes('手推炮'), /大学|不怕|护腕/.test(teut)]).toEqual([true, true, true, false]);
    expect([civInsights('Saxons').map(insightText).join('\n'), civInsights('Incas').map(insightText).join('\n')]).toEqual([
      '资源点建成得石，利于早塔/防塔爆。石矿挖尽后，每 100 木建点固定换 10 石、35 食，不受市场涨价影响，支撑前线塔堡推进与修防。',
      '开局 200 石可盖城镇中心 + 瞭望箭塔。',
    ]);
    expect([unitInsights(73).map(insightText), unitInsights(559)]).toEqual([
      ['非精锐每轮 3 箭、精锐 5 箭；次级弹含 0 近战，对负甲冲车有额外咬伤。', '成群可远程磨掉冲车突袭。'],
      unitInsights(73),
    ]);
    expect([CORE.buildingById[109]!.hp, CORE.buildingById[82]!.hp, civByEn('Persians')!.bon.some((l) => l.includes('城镇中心和码头的生命值 +100%'))]).toEqual([2400, 4800, true]);
    expect(civInsights('Persians').map(insightText)).toEqual([`城镇中心 2400${String.fromCharCode(0x2192)}4800 血（同砌体与城堡基础齐），可当前线伪城堡。`]);

    const unitTexts = new Set(Object.values(UNIT_INSIGHTS).flat().map(insightText));
    for (const t of Object.values(CIV_INSIGHTS).flat().map(insightText)) expect(unitTexts.has(t)).toBe(false);

    const filled = renderToStaticMarkup(createElement(InsightSlot, { items: unitInsights(2705) }));
    expect(filled).toContain('data-state="filled"');
    expect(filled).toContain('<span class="nw"><span class="num">80</span><span> 木 + </span><span class="num">35</span><span> 金</span></span>');
    expect(renderToStaticMarkup(createElement(InsightSlot, { items: [] }))).toContain('data-testid="insight-empty">暂无</p>');
    const fixture = [unitInsights(2705)[0]!, unitInsights(73)[0]!, civInsights('Bengalis')[0]!];
    const shells = [1, 2, 3].map((n) => renderToStaticMarkup(createElement(InsightSlot, { items: fixture.slice(0, n) })).replace(/<ul\b[^>]*>.*?<\/ul>/s, '<ul></ul>'));
    expect([shells[1], shells[2]]).toEqual([shells[0], shells[0]]);

    expect([
      civBonusInsights('Incas', 1).map((x) => x.id), civBonusInsights('Incas', 0), civBonusInsights('Saxons', 0).map((x) => x.id),
      civBonusInsights('Persians', 1).map((x) => x.id), civKitUnitInsights('Bengalis', 1759).map((x) => x.id),
      civKitTechInsights('Teutons', 11).map((x) => x.id), civBonusInsights('toString', 0),
    ]).toEqual([['incas-stone'], [], ['saxons-stone'], ['persians-tc-hp'], ['ratha-cost', 'ratha-foodless'], ['teutons-crenellations'], []]);
    expect(renderToStaticMarkup(createElement(CivInlineNotes, { items: [], variant: 'bonus' }))).toBe('');
    const saxonHtml = renderToStaticMarkup(createElement(CivInlineNotes, { items: civBonusInsights('Saxons', 0), variant: 'bonus' }));
    expect([saxonHtml.match(/class="nw"/g)?.length, saxonHtml.match(/class="num"/g)?.length]).toEqual([3, 3]);
    expect(renderToStaticMarkup(createElement(CivInlineNotes, { items: civKitUnitInsights('Bengalis', 1759), variant: 'kit' }))).toContain('class="civ-inline-note is-kit"');
  });
});
