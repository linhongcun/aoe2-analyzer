import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../data';
import { formatGames, formatWinDelta, toggleSort, type SortDir, type SortKey } from '../../domain/ladder';
import { ROLLING_SAMPLE_FLOOR, compareStatsColumn, rankedStats, rollingPercent, type ReadyStats } from '../../domain/ladderStats';
import { CivIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';
import { LadderMeta, LadderTiers } from './LadderBands';
import { LadderStatMethods } from './LadderStatMethods';
import type { LadderViewId } from './LadderViewSwitch';

const COLUMNS = [
  ['name', '文明'],
  ['win', '胜率'],
  ['games', '出场人次'],
  ['play', '出场率'],
] as const;
export type TeamSort = { key: SortKey; dir: SortDir };

export function LadderTeam({
  result,
  view,
  hideLow,
  sort,
  onSort,
}: {
  result: ReadyStats;
  view: LadderViewId;
  hideLow: boolean;
  sort: TeamSort;
  onSort: (value: TeamSort) => void;
}) {
  const rows = useMemo(
    () =>
      rankedStats(result.rows, hideLow).map((stat) => {
        const civ = civByEn(stat.en);
        return { ...stat, zh: civ?.zh ?? stat.en, linked: Boolean(civ), nameKey: civ?.py || stat.en, tierRank: 0 };
      }),
    [result.rows, hideLow],
  );
  const sorted = useMemo(() => [...rows].sort((a, b) => compareStatsColumn(a, b, sort.key, sort.dir)), [rows, sort]);
  const scroll = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);

  useEffect(() => {
    const box = scroll.current;
    const table = box?.querySelector('table');
    if (!box || !table) return;
    const resize = new ResizeObserver(() => setOverflow(box.scrollWidth > box.clientWidth));
    resize.observe(box);
    resize.observe(table);
    return () => resize.disconnect();
  }, [view]);

  if (view === 'tiers') return <LadderTiers civs={rows} percent={rollingPercent} />;
  if (view === 'meta') return <LadderMeta civs={rows} sampleUnit="人次" percent={rollingPercent} />;
  return (
    <>
      <LadderStatMethods playerSample interval trend={false} />
      {overflow && <p className="ladder-slice">横向滚动可查看完整表格。</p>}
      <div className="ladder-team-scroll" ref={scroll} tabIndex={overflow ? 0 : undefined} role="region" aria-label="文明排行表">
        <table className="ladder-table ladder-table-team" data-testid="ladder-table">
          <caption className="ladder-sr">此条件各文明胜率</caption>
          <thead>
            <tr>
              <th>名次</th>
              {COLUMNS.map(([key, label]) => {
                const active = sort.key === key;
                return (
                  <th
                    key={key}
                    className={key === 'name' ? undefined : 'ladder-num'}
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  >
                    <button type="button" className="ladder-sort nw" data-testid={`ladder-sort-${key}`} onClick={() => onSort(toggleSort(sort, key))}>
                      {label}
                      <Icon name={!active ? 'arrow-up-down' : sort.dir === 'asc' ? 'arrow-up' : 'arrow-down'} />
                    </button>
                  </th>
                );
              })}
              <th className="ladder-num nw">95% 区间</th>
              <th className="ladder-num nw">相对 50%</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, index) => {
              const delta = formatWinDelta(row.winRate);
              return (
                <tr key={row.en} data-testid={`ladder-row-${row.en}`} data-games={row.games}>
                  <td className="ladder-num">
                    <span className="num">{index + 1}</span>
                  </td>
                  <td>
                    <Link className="ladder-civ" to={`/civ/${row.en}`}>
                      <CivIcon c={{ en: row.en }} />
                      <span>{row.zh}</span>
                      <span className="ladder-sr" lang="en">
                        {row.en}
                      </span>
                    </Link>
                  </td>
                  <td className="ladder-num">
                    <strong className="num">{rollingPercent(row.winRate)}</strong>
                  </td>
                  <td className="ladder-num">
                    <span className="num">{formatGames(row.games)}</span>
                    {row.games < ROLLING_SAMPLE_FLOOR && <span className="ladder-few">样本少</span>}
                  </td>
                  <td className="ladder-num">
                    <span className="num">{rollingPercent(row.playRate)}</span>
                  </td>
                  <td className="ladder-num">
                    <span className="num nw">
                      {rollingPercent(row.ci95Low)}–{rollingPercent(row.ci95High)}
                    </span>
                  </td>
                  <td className="ladder-num">
                    <span className="num ladder-delta" data-tone={delta.tone}>
                      {delta.text}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="ladder-slice" data-testid="ladder-series-note">
        走势：本快照未收录。来源的月度走势不在近 <span className="num nw">90 天</span>窗口内，已省略，不估算。
      </p>
    </>
  );
}
