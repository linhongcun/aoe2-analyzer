import type { MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { formatGames } from '../../../domain/ladder';
import { decodeMapStats, encodeStatsSearch } from '../../../domain/ladderQuery';
import { ROLLING_SAMPLE_FLOOR, rankedStats, rollingPercent, type SliceKey, type StatsQuery } from '../../../domain/ladderStats';
import { StatsFeedback, StatsPanel } from '../../../shared/ladder-stats/StatsPanel';
import { useLadderStats } from '../../../shared/ladder-stats/useLadderStats';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import './map-ladder-recommendations.css';

export const STATS_MAP_LINK = 'map-stats-ladder-link';

export function MapLadderRecommendations({
  params,
  onChange,
  onOpen,
}: {
  params: URLSearchParams;
  onChange: (query: StatsQuery, unpin?: boolean) => void;
  onOpen: (expected: StatsQuery, query: StatsQuery, to: string, link: HTMLAnchorElement) => void;
}) {
  const selected = decodeMapStats(params);
  const { result, retry } = useLadderStats(selected.kind === 'rolling' ? selected : null);
  const setCondition = (requestedKey: SliceKey) => onChange({ requestedKey, requestedVersion: null });
  const top = result?.status === 'ready' ? rankedStats(result.rows, true).slice(0, 3) : null;
  const query =
    selected.kind === 'rolling'
      ? {
          ...selected,
          requestedVersion: selected.requestedVersion ?? (result?.status === 'ready' ? result.effectiveVersion : null),
        }
      : null;
  const to = query ? `/ladder${encodeStatsSearch(query, 'table', '', true)}` : null;
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      selected.kind !== 'rolling' ||
      !query ||
      !to ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      (event.currentTarget.target && event.currentTarget.target !== '_self')
    )
      return;
    event.preventDefault();
    onOpen(selected, query, to, event.currentTarget);
  };
  return (
    <div className="map-ladder-recommendations">
      <StatsPanel title="本图文明推荐" mapOnly selected={result?.requestedKey} onSelect={setCondition}>
        <StatsFeedback
          result={result}
          mapOnly
          error={selected.kind === 'unsupported' ? selected.message : undefined}
          onRetry={retry}
          onUnpin={selected.kind === 'rolling' ? () => onChange({ ...selected, requestedVersion: null }, true) : undefined}
        >
          {top &&
            (top.length ? (
              <ol className="map-ladder-top">
                {top.map((row) => (
                  <li key={row.en}>
                    <Link to={`/civ/${row.en}`}>
                      <CivIcon alt="" c={{ en: row.en }} />
                      {civByEn(row.en)?.zh ?? row.en}
                    </Link>
                    <span className="num nw">{rollingPercent(row.winRate)}</span>
                    <span className="num nw">{formatGames(row.games)} 出场人次</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p>
                暂无文明达到 <span className="num nw">{ROLLING_SAMPLE_FLOOR} 出场人次</span>
              </p>
            ))}
          {to && (
            <Link className="stats-action" data-testid={STATS_MAP_LINK} to={to} onClick={open} reloadDocument>
              {top ? '查看完整排行' : '在天梯查看此条件'}
              <Icon name="arrow-right" />
            </Link>
          )}
        </StatsFeedback>
      </StatsPanel>
    </div>
  );
}
