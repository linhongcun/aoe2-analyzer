import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { expect, it, vi } from 'vitest';
import { ARABIA_TEAM, OLD_TEAM, type ReadyStats, type StatsRow } from '../../src/domain/ladderStats';
import { MapLadderRecommendations } from '../../src/features/maps/components/MapLadderRecommendations';

const { state } = vi.hoisted(() => ({ state: { result: null as ReadyStats | null } }));
vi.mock('../../src/shared/ladder-stats/useLadderStats', () => ({
  useLadderStats: () => ({ result: state.result, retry: vi.fn() }),
}));

function render(...rows: StatsRow[]) {
  state.result = {
    status: 'ready',
    requestedKey: ARABIA_TEAM,
    requestedVersion: null,
    effectiveVersion: OLD_TEAM.version,
    provenance: OLD_TEAM,
    sample: { unit: 'player', civilizations: rows.length, appearances: rows.reduce((sum, row) => sum + row.games, 0) },
    rows,
  };
  return renderToStaticMarkup(
    createElement(
      StaticRouter,
      { location: '/maps' },
      createElement(MapLadderRecommendations, {
        params: new URLSearchParams(),
        onChange: vi.fn(),
        onOpen: vi.fn(),
      }),
    ),
  );
}

it('合成就绪地图用同一排序和门槛：两条照实，零达标不是缺档', () => {
  const row = (en: string, games: number, winRate: number): StatsRow => ({ en, games, winRate, wins: 0, playRate: 1, ci95Low: 0, ci95High: 100 });
  const low = row('Romans', 49, 90);
  const html = render(low, row('Franks', 50, 52), row('Britons', 51, 52));
  expect(html.match(/href="\/civ\/[^"]*"/g)).toEqual(['href="/civ/Britons"', 'href="/civ/Franks"']);
  expect(html).toContain('查看完整排行');
  expect(html).toContain(`&amp;v=${OLD_TEAM.version}`);
  const none = render(low);
  expect(none).toContain('暂无文明达到');
  expect(none).toContain('查看完整排行');
  expect(none).not.toContain('此条件尚无已核验数据');
});
