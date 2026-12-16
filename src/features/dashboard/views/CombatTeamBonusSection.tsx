import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  filterTeamBonusHighlights,
  TEAM_BONUS_CATEGORY_LABELS,
  type TeamBonusCatalog,
  type TeamBonusCategory,
  type TeamBonusHighlight,
} from '../../../domain/dashboardCombatTeamBonuses';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { DashboardCivName, DashboardSegmented } from '../components/DashboardPrimitives';
import { DashboardRankBar } from '../components/DashboardRankBar';
import { useDashboardEntryState, useDashboardExpandFocus } from '../components/useDashboardFocus';

type CategoryFilter = 'all' | TeamBonusCategory;

function TeamBonusCard({ row }: { row: TeamBonusHighlight }) {
  return (
    <article className="combat-card combat-team-card" data-team-civ={row.civEn} data-category={row.category} data-dash-row>
      <header className="combat-team-head">
        <div className="combat-team-civ ds-row">
          <DashboardCivName en={row.civEn} />
        </div>
        <span className={`combat-level-pill level-${row.bonusLevel}`}>{row.bonusLevelLabel}</span>
      </header>
      <p className="combat-team-text">
        <NumWrappedText text={row.tbZh} />
      </p>
      <div className="combat-tags ds-wrap" aria-label="团队加成标签">
        <span className="combat-tag category">{row.categoryLabel}</span>
        {row.ageLabel && <span className="combat-tag age">{row.ageLabel}</span>}
        {row.hasWaterMapTag && <span className="combat-tag water">水图</span>}
        {row.hasCompoundVisionTag && <span className="combat-tag vision">兼含视野</span>}
      </div>
      <div className="combat-actions compact-row ds-wrap">
        <Link className="combat-action compact primary" to={row.bonusHref}>
          团队加成证据
        </Link>
        <Link className="combat-action compact" to={row.civHref}>
          文明详情
        </Link>
      </div>
    </article>
  );
}

export function CombatTeamBonusSection({
  catalog,
  category,
  query,
  waterOnly,
  ageOnly,
  onCategoryChange,
  onQueryChange,
  onWaterOnlyChange,
  onAgeOnlyChange,
  onClearFilters,
}: {
  catalog: TeamBonusCatalog;
  category: CategoryFilter;
  query: string;
  waterOnly: boolean;
  ageOnly: boolean;
  onCategoryChange: (category: CategoryFilter) => void;
  onQueryChange: (query: string) => void;
  onWaterOnlyChange: (value: boolean) => void;
  onAgeOnlyChange: (value: boolean) => void;
  onClearFilters: () => void;
}) {
  const [draftState, setDraftState] = useState({ query, draft: query });
  if (draftState.query !== query) setDraftState({ query, draft: query });
  const draft = draftState.draft;
  const setDraft = (draftValue: string) => setDraftState({ query, draft: draftValue });
  const composing = useRef(false);
  const commitTimer = useRef(0);
  const queryRef = useRef(query);
  useEffect(() => {
    queryRef.current = query;
  }, [query]);
  const clearCommitTimer = useCallback(() => {
    if (commitTimer.current) window.clearTimeout(commitTimer.current);
    commitTimer.current = 0;
  }, []);
  const commitNow = useCallback(
    (value: string) => {
      clearCommitTimer();
      const committed = value.trim();
      if (committed !== queryRef.current) onQueryChange(committed);
    },
    [clearCommitTimer, onQueryChange],
  );
  const commitSoon = useCallback(
    (value: string) => {
      clearCommitTimer();
      commitTimer.current = window.setTimeout(() => commitNow(value), 350);
    },
    [clearCommitTimer, commitNow],
  );
  useEffect(() => clearCommitTimer, [clearCommitTimer]);

  const filtered = useMemo(
    () => filterTeamBonusHighlights(catalog.rows, { category, query, waterOnly, ageOnly }),
    [catalog.rows, category, query, waterOnly, ageOnly],
  );
  const filterKey = `${category}|${query}|${waterOnly ? 1 : 0}|${ageOnly ? 1 : 0}`;
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('combat.team.expanded', {});
  const expanded = expandedMap[filterKey] === true;
  const visible = expanded ? filtered : filtered.slice(0, 12);
  const gridRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const categoryOptions = [
    { value: 'all' as const, label: `全部 ${catalog.totalKept}` },
    ...(Object.entries(TEAM_BONUS_CATEGORY_LABELS) as [TeamBonusCategory, string][]).map(([key, label]) => ({
      value: key,
      label: `${label} ${catalog.countsByCategory[key]}`,
    })),
  ];
  const clearAll = () => {
    clearCommitTimer();
    setDraft('');
    onClearFilters();
  };

  return (
    <section
      className="dash-topic combat-topic"
      id="dash-combat-team-bonuses"
      aria-labelledby="combat-team-title"
      data-testid="combat-team-bonuses"
      data-dash-rank-scope
      data-rank-expanded={expanded && visible.length > 0 ? 'true' : undefined}
    >
      <header className="dash-topic-head">
        <div>
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" />
            03 TEAM BONUS
          </p>
          <h2 id="combat-team-title">1v1 自己也生效的团队加成</h2>
          <p>
            单排 1v1 时本方团队加成同样一直生效。收录{' '}
            <span className="num nw">
              {catalog.totalKept}/{catalog.totalCivs}
            </span>{' '}
            国；「已计入 / 部分计入 / 仅文本」只说明站内工具算了多少，不代表游戏内是否生效，也不是强弱排行。
          </p>
        </div>
      </header>
      <div className="combat-redline soft" role="note">
        <Icon name="info" />
        <p>
          已排除纯贸易团队加成：
          <span className="dash-civ-list">
            {catalog.excluded.map((row, index) => {
              const hasNext = index < catalog.excluded.length - 1;
              return (
                <Fragment key={row.civEn}>
                  <span className="dash-civ-item nw">
                    <Link to={row.civHref}>{row.civZh}</Link>
                    {hasNext ? '、' : ''}
                  </span>
                  {hasNext ? <wbr /> : null}
                </Fragment>
              );
            })}
          </span>
          。这两项在 1v1 没有队友可贸易，不进入下方列表。
        </p>
      </div>
      <div className="combat-filter-panel team" aria-label="团队加成筛选">
        <DashboardSegmented<CategoryFilter> label="用途" value={category} options={categoryOptions} onChange={onCategoryChange} />
        <label className="combat-search">
          <span className="dash-control-label">搜索文明、加成或标签</span>
          <span className="combat-searchbox ds-surface ds-row">
            <Icon name="search" />
            <input
              type="search"
              value={draft}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setDraft(value);
                if (!composing.current) commitSoon(value);
              }}
              onCompositionStart={() => {
                composing.current = true;
                clearCommitTimer();
              }}
              onCompositionEnd={(event) => {
                composing.current = false;
                commitSoon(event.currentTarget.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !composing.current) commitNow(event.currentTarget.value);
              }}
              onBlur={(event) => {
                if (!composing.current) commitNow(event.currentTarget.value);
              }}
              placeholder="例如：视野、波斯、水图"
            />
          </span>
        </label>
        <div className="combat-checks ds-wrap ds-text2-sm">
          <label>
            <input type="checkbox" checked={waterOnly} onChange={(event) => onWaterOnlyChange(event.currentTarget.checked)} />
            只看水图 <span className="num nw">({catalog.waterCount})</span>
          </label>
          <label>
            <input type="checkbox" checked={ageOnly} onChange={(event) => onAgeOnlyChange(event.currentTarget.checked)} />
            只看有时代限制 <span className="num nw">({catalog.agePrereqCount})</span>
          </label>
        </div>
      </div>
      <div className="combat-team-summary" role="status">
        命中{' '}
        <span className="num nw">
          {filtered.length} / {catalog.totalKept}
        </span>{' '}
        条 · 已显示 <span className="num nw">{visible.length}</span> 条；工具已计入 <span className="num nw">{catalog.countsByLevel.all}</span>、部分计入{' '}
        <span className="num nw">{catalog.countsByLevel.part}</span>、仅文字说明 <span className="num nw">{catalog.countsByLevel.none}</span>
      </div>
      {expanded && visible.length > 0 && (
        <DashboardRankBar
          title="1v1 本方团队加成"
          count={filtered.length}
          unit="条"
          conditions={[
            category === 'all' ? '全部类别' : TEAM_BONUS_CATEGORY_LABELS[category],
            ...(waterOnly ? ['只看水图'] : []),
            ...(ageOnly ? ['有时代限制'] : []),
            ...(query ? [`搜索「${query}」`] : []),
          ]}
          onCollapse={() => setExpandedMap((current) => ({ ...current, [filterKey]: false }))}
        />
      )}
      {visible.length ? (
        <div ref={gridRef} className="combat-card-grid combat-team-grid ds-grid-2">
          {visible.map((row) => (
            <TeamBonusCard key={row.civEn} row={row} />
          ))}
        </div>
      ) : (
        <div className="combat-empty combat-empty-card" role="status">
          <h3>未找到匹配{query ? `「${query}」` : ''}的 1v1 本方团队加成</h3>
          <p>孟加拉与西班牙 2 条纯贸易团战项已按 1v1 单排边界排除；请尝试搜索其他兵种、建筑或文明名称。</p>
          <button type="button" className="btn btn-primary" onClick={clearAll}>
            清除筛选
          </button>
        </div>
      )}
      {filtered.length > 12 && (
        <div className="combat-expand-row">
          <button
            type="button"
            className="btn btn-secondary dash-expand-btn"
            aria-expanded={expanded}
            onClick={(event) => {
              expandFocus({ resolveContainer: () => gridRef.current, expanded, viaKeyboard: event.detail === 0 });
              setExpandedMap((current) => ({ ...current, [filterKey]: !expanded }));
            }}
          >
            {expanded ? (
              <>
                收起至前 <span className="num nw">12 条</span>
                <Icon name="chevron-up" />
              </>
            ) : (
              <>
                展开全部 <span className="num nw">{filtered.length} 条</span>
                <Icon name="chevron-down" />
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
}
