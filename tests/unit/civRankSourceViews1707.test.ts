import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { buildBuildingCivRank } from '../../src/domain/buildingCivRank';
import { makeSimContext } from '../../src/domain/simulator';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { BuildingCivRankTable } from '../../src/features/buildings/components/BuildingCivRankTable';
import { UnitCivRankTable } from '../../src/features/units/components/UnitCivRankTable';
import type { RankExpansion } from '../../src/shared/hooks/useRankExpansion';
import { trainingFixture } from './rankTrainingFixture1707';

const trees = await loadTrees();
const ctx = makeSimContext(CORE.techs, trees);
const u = CORE.unitById[17]!;
const data = buildUnitCivRank(ctx, u, 4, {});
const base = data.rows.find((r) => r.civ === 'Italians')!;
const router = (view: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, view));
const pricePanel = /data-t="rank-training-quote"/g;
const techPanel = /data-t="ucr-utech-detail"/g;
const plain = (html: string) => html.replace(/<[^>]+>/g, '');
const noOp = () => {};

it.each([
  { ids: [], buttons: [], total: 150, techCount: 0, quoteCount: 0 },
  { ids: [499], buttons: [499], total: 75, techCount: 1, quoteCount: 1 },
  { ids: [373], buttons: [373], total: 130, techCount: 0, quoteCount: 1 },
  { ids: [373, 499], buttons: [373, 499], total: 65, techCount: 1, quoteCount: 1 },
])('renders each lawful trade cog quote configuration once: $ids', ({ ids, buttons, total, techCount, quoteCount }) => {
  const fixture = trainingFixture(ctx, u, 'Italians', 4, ids);
  const row = { ...base, ...fixture, selTechIds: ids, simTechIds: ids, autoSources: undefined };
  const render = (narrow: boolean, trigger?: number | 'row') => {
    const common = { objectId: 17, civ: 'Italians', age: 4 };
    const initialExpansion: RankExpansion | null =
      trigger === 'row' ? { ...common, kind: 'row' } : trigger ? { ...common, kind: 'source', triggerKey: `research:${trigger}` } : null;
    return router(
      createElement(UnitCivRankTable, {
        data,
        rows: [row],
        narrow,
        initialExpansion,
        sortCol: 'totalCost',
        sortDir: 'asc',
        selected: [],
        preserveSearch: '',
        onSort: noOp,
        onToggleSelect: noOp,
      }),
    );
  };
  const collapsed = render(false);
  const mobile = render(true);
  for (const fig of [collapsed, mobile]) {
    expect(fig).not.toMatch(pricePanel);
    expect(fig).not.toMatch(techPanel);
    expect(fig).toContain('scope="row"');
    expect(fig).toContain('scope="col"');
    expect(fig).toContain(String(total));
  }
  if (buttons.length) {
    const target = collapsed.match(/aria-controls="([^"]+)"/)?.[1];
    expect(target).toBeTruthy();
    expect(collapsed).toContain(`id="${target}" hidden=""`);
    expect([...collapsed.matchAll(/aria-controls="([^"]+)"/g)].map((m) => m[1])).toEqual(buttons.map(() => target));
    expect(mobile).toContain(`aria-controls="${target}"`);
    expect(mobile).toContain(`id="${target}" hidden=""`);
  } else expect(collapsed).not.toContain('data-rank-panel');
  expect(mobile.match(/<button[^>]*data-rank-trigger=/g)).toHaveLength(1);
  const open = render(true, 'row');
  expect(open.match(pricePanel) ?? []).toHaveLength(quoteCount);
  expect(open.match(techPanel) ?? []).toHaveLength(techCount);
  expect(open).toContain('class="ucr-dl"');
  expect(open).toContain('在模拟器打开帝王时代满科技');
  const words = plain(open);
  if (ids.length) {
    expect(words).toContain('目录价');
    expect(words).not.toContain('常驻折后价');
    expect(words).toContain('木材');
    expect(words).toContain('黄金');
  }
  if (ids.length === 2) {
    expect(words).toContain('最终训练价（已研究丝绸之路、造船匠）');
    expect(words).toContain('需研究 · 丝绸之路：木材、黄金均减免 50%。');
    expect(words).toContain('需研究 · 造船匠：在该步骤前的费用基础上再减木材费 20%，黄金不变。');
    expect(open.indexOf('data-t="rank-training-quote"')).toBeLessThan(open.indexOf('data-t="ucr-utech-detail"'));
  }
  for (const id of buttons) {
    const desktop = render(false, id);
    expect(desktop.match(/aria-expanded="true"/g)).toHaveLength(1);
    expect(desktop.match(pricePanel) ?? []).toHaveLength(id === 499 && ids.length === 2 ? 0 : 1);
    expect(desktop.match(techPanel) ?? []).toHaveLength(id === 499 ? 1 : 0);
  }
});

it('retains an estimated four-resource quote on a narrow row, wraps time as one token, and keeps the building negative shell absent', () => {
  const partial = trainingFixture(ctx, CORE.unitById[2569]!, 'Mapuche', 4, [1380]);
  const quote = partial.rankQuote!;
  const mapuche = {
    ...base,
    ...partial,
    civ: 'Mapuche',
    civZh: '马普切',
    autoSources: undefined,
    rankQuote: {
      ...quote,
      resources: ['Food', 'Wood', 'Gold', 'Stone'] as const as (typeof quote)['resources'],
    },
  };
  const html = router(
    createElement(UnitCivRankTable, {
      data: { ...data, unitId: 2569 },
      rows: [mapuche],
      narrow: true,
      sortCol: 'totalCost',
      sortDir: 'asc',
      selected: [],
      preserveSearch: '',
      initialExpansion: { objectId: 2569, age: 4, civ: 'Mapuche', kind: 'row' },
      onSort: noOp,
      onToggleSelect: noOp,
    }),
  );
  const text = plain(html);
  expect(html).toContain('ucr-quote-stages');
  expect(text).toContain('42.5');
  expect(text).toContain('89.5');
  expect(text).toContain('估算');
  expect(text).toContain('未计入：');
  expect(text).toContain('已套用可解码部分');
  expect(text).not.toContain('文明自动 · 训练价');

  const tower = CORE.buildingById[79]!;
  const bctx = { core: CORE, trees };
  const build = buildBuildingCivRank(bctx, tower, 4, { status: 'idle' }, {});
  const geo = router(
    createElement(BuildingCivRankTable, {
      ctx: bctx,
      data: build,
      rows: [build.rows.find((r) => r.civ === 'Georgians')!],
      narrow: false,
      sortCol: 'hp',
      sortDir: 'desc',
      onSort: noOp,
    }),
  );
  expect(geo).not.toContain('data-rank-panel');
  expect(geo).toContain('斯万箭塔');
  const gun = buildUnitCivRank(ctx, CORE.unitById[5]!, 4, {});
  const turkish = router(
    createElement(UnitCivRankTable, {
      data: gun,
      rows: [gun.rows.find((r) => r.civ === 'Turks')!],
      narrow: false,
      sortCol: 'hp',
      sortDir: 'desc',
      selected: [],
      preserveSearch: '',
      initialExpansion: { objectId: 5, age: 4, civ: 'Turks', kind: 'source', triggerKey: 'own-team:Turks' },
      onSort: noOp,
      onToggleSelect: noOp,
    }),
  );
  expect(turkish).toContain('<span class="num nw">34.0 秒</span>');
  expect(turkish).toContain('<span class="num nw">27.2 秒</span>');
});
