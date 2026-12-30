/** Full 56-civ team bonus section with separated filter feedback and global coverage (issue 2692). */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  filterTeamBonusHighlights,
  TEAM_BONUS_CATEGORY_LABELS,
  TEAM_BONUS_SCOPE_LABELS,
  type TeamBonusCatalog,
  type TeamBonusCategory,
  type TeamBonusHighlight,
  type TeamBonusScope,
} from '../../../domain/dashboardCombatTeamBonuses';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { DashboardCivName, DashboardSegmented } from '../components/DashboardPrimitives';
import { DashboardRankBar } from '../components/DashboardRankBar';
import {
  useDashboardEntryState,
  useDashboardExpandFocus,
  useDashboardRankCollapse,
} from '../components/useDashboardFocus';

type CategoryFilter = 'all' | TeamBonusCategory;
const DEFAULT_FILTER_KEY = 'all|all||0|0';

function renderOptionLabel(label: string, count: number) {
  if (label.length <= 2) {
    return (
      <span className="team-opt-label nw">
        {label} <span className="num">{count}</span>
      </span>
    );
  }
  const head = label.slice(0, -2);
  const tail = label.slice(-2);
  return (
    <span className="team-opt-label">
      {head}
      <span className="nw">
        {tail} <span className="num">{count}</span>
      </span>
    </span>
  );
}

function focusAndRevealScope(target: HTMLButtonElement | null, groupWrap: HTMLElement | null): void {
  if (!target) return;
  target.focus({ preventScroll: true });
  const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  const safeTop = topbarBottom + 20;
  const anchor = groupWrap ?? target;
  const anchorRect = anchor.getBoundingClientRect();
  const btnRect = target.getBoundingClientRect();
  if (anchorRect.top < safeTop) {
    window.scrollBy(0, anchorRect.top - safeTop);
  } else if (btnRect.bottom > window.innerHeight - 12) {
    window.scrollBy(0, btnRect.bottom - window.innerHeight + 12);
  }
}

function TeamBonusCard({ row }: { row: TeamBonusHighlight }) {
  const tags = [
    { cls: 'category', label: row.categoryLabel },
    ...(row.isTradeOnly
      ? [{ cls: 'trade', label: '纯团战商路' }]
      : row.isTradeRelated
        ? [{ cls: 'trade', label: '含单挑市场' }]
        : []),
    ...(row.ageLabel ? [{ cls: 'age', label: row.ageLabel }] : []),
    ...(row.hasWaterMapTag ? [{ cls: 'water', label: '水图' }] : []),
    ...(row.hasCompoundVisionTag ? [{ cls: 'vision', label: '兼含视野' }] : []),
  ];
  const pillCls = row.bonusLevel ? `level-${row.bonusLevel}` : 'level-pending';
  return (
    <article
      className="combat-card combat-team-card"
      data-team-civ={row.civEn}
      data-category={row.category}
      data-dash-row
    >
      <header className="combat-team-head">
        <h3 className="combat-team-civ ds-row">
          <DashboardCivName en={row.civEn} />
        </h3>
        <span className={`combat-level-pill ${pillCls}`}>{row.bonusLevelLabel}</span>
      </header>
      <p className="combat-team-text">
        <NumWrappedText text={row.tbZh} />
      </p>
      <div className="combat-tags ds-wrap" aria-label="团队加成标签">
        {tags.map((t) => (
          <span key={`${t.cls}-${t.label}`} className={`combat-tag ${t.cls}`}>
            {t.label}
          </span>
        ))}
      </div>
      <div className="combat-actions compact-row ds-wrap">
        <Link
          className="combat-action compact primary"
          to={row.bonusHref}
          data-dash-return-key={`team:${row.civEn}:bonus`}
        >
          团队加成证据
        </Link>
        <Link
          className="combat-action compact"
          to={row.civHref}
          data-dash-return-key={`team:${row.civEn}:civ`}
        >
          文明详情
        </Link>
      </div>
    </article>
  );
}

export function CombatTeamBonusSection({
  catalog,
  category,
  scope,
  query,
  waterOnly,
  ageOnly,
  levelState = 'ready',
  onRetryLevels,
  onCategoryChange,
  onScopeChange,
  onQueryChange,
  onWaterOnlyChange,
  onAgeOnlyChange,
  onClearFilters,
}: {
  catalog: TeamBonusCatalog;
  category: CategoryFilter;
  scope: TeamBonusScope;
  query: string;
  waterOnly: boolean;
  ageOnly: boolean;
  levelState?: 'loading' | 'ready' | 'unavailable';
  onRetryLevels?: () => void;
  onCategoryChange: (category: CategoryFilter) => void;
  onScopeChange: (scope: TeamBonusScope) => void;
  onQueryChange: (query: string) => void;
  onWaterOnlyChange: (value: boolean) => void;
  onAgeOnlyChange: (value: boolean) => void;
  onClearFilters: () => void;
}) {
  const [draftState, setDraftState] = useState({ query, draft: query });
  if (draftState.query !== query) setDraftState({ query, draft: query });
  const composing = useRef(false);
  const timer = useRef(0);
  const queryRef = useRef(query);
  useEffect(() => {
    queryRef.current = query;
  }, [query]);
  const clearTimer = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = 0;
  }, []);
  const commitNow = useCallback(
    (v: string) => {
      clearTimer();
      const t = v.trim();
      if (t !== queryRef.current) onQueryChange(t);
    },
    [clearTimer, onQueryChange],
  );
  const commitSoon = useCallback(
    (v: string) => {
      clearTimer();
      timer.current = window.setTimeout(() => commitNow(v), 350);
    },
    [clearTimer, commitNow],
  );
  useEffect(() => clearTimer, [clearTimer]);

  const trimmedQuery = query.trim();
  const filtered = useMemo(
    () => filterTeamBonusHighlights(catalog.rows, { category, scope, query, waterOnly, ageOnly }),
    [catalog.rows, category, scope, query, waterOnly, ageOnly],
  );
  const filterKey = `${category}|${scope}|${query}|${waterOnly ? 1 : 0}|${ageOnly ? 1 : 0}`;
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('combat.team.expanded', {});
  const expanded = expandedMap[filterKey] === true;
  const visible = expanded ? filtered : filtered.slice(0, 12);

  const scopeRef = useRef<HTMLDivElement>(null);
  const scopeSlotRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<'clear' | 'retry' | null>(null);
  const expandFocus = useDashboardExpandFocus();
  const collapseReturn = useDashboardRankCollapse();

  const findScopeButton = useCallback((mode: 'first' | 'selected') => {
    const slot = scopeSlotRef.current;
    if (!slot) return null;
    if (mode === 'selected') {
      return (
        slot.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ??
        slot.querySelector<HTMLButtonElement>('button')
      );
    }
    return slot.querySelector<HTMLButtonElement>('button');
  }, []);

  useLayoutEffect(() => {
    const intent = pendingFocusRef.current;
    if (!intent) return;
    if (intent === 'clear' && filterKey === DEFAULT_FILTER_KEY) {
      pendingFocusRef.current = null;
      focusAndRevealScope(findScopeButton('first'), scopeSlotRef.current);
    } else if (intent === 'retry' && levelState === 'loading') {
      pendingFocusRef.current = null;
      focusAndRevealScope(findScopeButton('selected'), scopeSlotRef.current);
    }
  }, [filterKey, levelState, findScopeButton]);

  const handleClearFilters = () => {
    clearTimer();
    composing.current = false;
    setDraftState({ query, draft: '' });
    setExpandedMap((cur) => (cur[DEFAULT_FILTER_KEY] ? { ...cur, [DEFAULT_FILTER_KEY]: false } : cur));
    pendingFocusRef.current = 'clear';
    focusAndRevealScope(findScopeButton('first'), scopeSlotRef.current);
    onClearFilters();
  };

  const handleRetryLevels = () => {
    if (!onRetryLevels) return;
    pendingFocusRef.current = 'retry';
    focusAndRevealScope(findScopeButton('selected'), scopeSlotRef.current);
    onRetryLevels();
  };

  const scopeOptions = (Object.entries(TEAM_BONUS_SCOPE_LABELS) as [TeamBonusScope, string][]).map(([key, label]) => ({
    value: key,
    label: renderOptionLabel(label, catalog.countsByScope[key]),
  }));
  const categoryOptions = [
    { value: 'all' as const, label: renderOptionLabel('全部', catalog.totalCivs) },
    ...(Object.entries(TEAM_BONUS_CATEGORY_LABELS) as [TeamBonusCategory, string][]).map(([key, label]) => ({
      value: key,
      label: renderOptionLabel(label, catalog.countsByCategory[key]),
    })),
  ];

  const activeConditions: { key: string; label: string; isQuery?: boolean }[] = [];
  if (scope !== 'all') activeConditions.push({ key: 'scope', label: `适用场景：${TEAM_BONUS_SCOPE_LABELS[scope]}` });
  if (category !== 'all') {
    activeConditions.push({ key: 'use', label: `用途：${TEAM_BONUS_CATEGORY_LABELS[category]}` });
  }
  if (trimmedQuery) activeConditions.push({ key: 'q', label: `关键词：${trimmedQuery}`, isQuery: true });
  if (waterOnly) activeConditions.push({ key: 'water', label: '只看水图' });
  if (ageOnly) activeConditions.push({ key: 'limited', label: '只看有时代限制' });

  const rankConditions = [
    scope === 'all' ? '全部场景' : TEAM_BONUS_SCOPE_LABELS[scope],
    category === 'all' ? '全部用途' : TEAM_BONUS_CATEGORY_LABELS[category],
    ...(waterOnly ? ['只看水图'] : []),
    ...(ageOnly ? ['有时代限制'] : []),
    ...(trimmedQuery ? [`搜索「${trimmedQuery}」`] : []),
  ];

  return (
    <section
      id="dash-combat-team-bonuses"
      className="dash-section dash-topic combat-topic team-bonus-root"
      aria-labelledby="combat-team-title"
    >
      <header className="combat-redline soft team-trade-callout">
        <div className="team-trade-head">
          <Icon name="info" />
          <h2 id="combat-team-title" className="team-trade-title" tabIndex={-1}>
            <span className="sr-only">团队加成筛选与</span>商路规则
          </h2>
        </div>
        <div className="team-trade-facts">
          <p>西班牙与孟加拉仅在团战商路生效。</p>
          <p>波希米亚市场效率在单挑和团战均生效。</p>
        </div>
        <Link to="/dashboards/gold-and-cost#dash-econ-trade" className="team-trade-link">
          查看商路对照
        </Link>
      </header>

      <div
        ref={scopeRef}
        className="dash-rank-scope"
        data-testid="combat-team-bonuses"
        data-dash-rank-scope
        data-dash-rank-origin-title="combat-team-title"
        data-rank-expanded={expanded && visible.length > 0 ? 'true' : undefined}
      >
        {levelState === 'unavailable' && (
          <div className="dash-fallback-banner team-fallback-banner" role="status">
            <Icon name="info" />
            <p>计入状态暂不可用，仍可筛选团队加成。</p>
            {onRetryLevels && (
              <button type="button" className="btn btn-secondary team-retry-btn" onClick={handleRetryLevels}>
                重试计入状态
              </button>
            )}
          </div>
        )}

        <div className="combat-filter-panel team" role="search" aria-label="团队加成筛选">
          <div ref={scopeSlotRef} className="team-scope-slot">
            <DashboardSegmented<TeamBonusScope>
              label="适用场景"
              value={scope}
              options={scopeOptions}
              onChange={onScopeChange}
            />
          </div>
          <DashboardSegmented<CategoryFilter>
            label="用途"
            value={category}
            options={categoryOptions}
            onChange={onCategoryChange}
            className="team-category-slot"
          />
          <label className="combat-search">
            <span className="dash-control-label">搜索文明、加成或标签</span>
            <span className="combat-searchbox ds-surface ds-row">
              <Icon name="search" />
              <input
                type="search"
                maxLength={80}
                value={draftState.draft}
                onChange={(e) => {
                  const v = e.currentTarget.value;
                  setDraftState({ query, draft: v });
                  if (!composing.current) commitSoon(v);
                }}
                onCompositionStart={() => {
                  composing.current = true;
                  clearTimer();
                }}
                onCompositionEnd={(e) => {
                  composing.current = false;
                  commitSoon(e.currentTarget.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !composing.current && !e.nativeEvent.isComposing) {
                    commitNow(e.currentTarget.value);
                  }
                }}
                onBlur={(e) => {
                  if (!composing.current) commitNow(e.currentTarget.value);
                }}
                placeholder="例如：视野、波斯、水图、贸易"
              />
            </span>
          </label>
          <div className="combat-checks ds-wrap ds-text2-sm" role="group" aria-label="附加筛选条件">
            <label className={`combat-check-chip${waterOnly ? ' is-checked' : ''}`}>
              <input
                type="checkbox"
                checked={waterOnly}
                onChange={(e) => onWaterOnlyChange(e.currentTarget.checked)}
              />
              {waterOnly && <Icon name="check" />}
              <span className="nw">
                只看水图 <span className="num">({catalog.waterCount})</span>
              </span>
            </label>
            <label className={`combat-check-chip${ageOnly ? ' is-checked' : ''}`}>
              <input
                type="checkbox"
                checked={ageOnly}
                onChange={(e) => onAgeOnlyChange(e.currentTarget.checked)}
              />
              {ageOnly && <Icon name="check" />}
              <span className="nw">
                只看有时代限制 <span className="num">({catalog.agePrereqCount})</span>
              </span>
            </label>
          </div>
        </div>

        {expanded && visible.length > 0 && (
          <DashboardRankBar
            title="全文明团队加成"
            count={filtered.length}
            unit="条"
            conditions={rankConditions}
            onCollapse={() => setExpandedMap((cur) => ({ ...cur, [filterKey]: false }))}
          />
        )}

        <div className="combat-team-summary" role="status" aria-atomic="true">
          <span className="combat-summary-hit">
            命中 <span className="num nw">{filtered.length} 条</span>
          </span>{' '}
          <span className="combat-summary-shown">
            已显示 <span className="num nw">{visible.length} 条</span>
          </span>
        </div>

        {visible.length ? (
          <div ref={gridRef} className="combat-card-grid combat-team-grid">
            {visible.map((row) => (
              <TeamBonusCard key={row.civEn} row={row} />
            ))}
          </div>
        ) : (
          <div className="combat-empty combat-empty-card">
            <h3>没有同时符合以下条件的团队加成</h3>
            {activeConditions.length > 0 && (
              <ul className="team-empty-conditions" aria-label="当前筛选条件">
                {activeConditions.map((cond) => (
                  <li
                    key={cond.key}
                    className={`team-empty-condition${cond.isQuery ? ' is-query' : ''}`}
                  >
                    {cond.label}
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="btn btn-primary team-clear-btn" onClick={handleClearFilters}>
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
              onClick={(e) => {
                if (expanded) {
                  collapseReturn(() => scopeRef.current);
                  setExpandedMap((cur) => ({ ...cur, [filterKey]: false }));
                } else {
                  expandFocus({ resolveContainer: () => gridRef.current, expanded: false, viaKeyboard: e.detail === 0 });
                  setExpandedMap((cur) => ({ ...cur, [filterKey]: true }));
                }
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
      </div>

      <section className="team-coverage" aria-labelledby="combat-team-coverage-title">
        <h3 id="combat-team-coverage-title" className="team-coverage-title">
          全部 <span className="num nw">{catalog.totalCivs} 个文明</span>（不随筛选变化）
        </h3>
        {levelState === 'ready' ? (
          <dl className="team-coverage-stats">
            <div className="team-coverage-item is-all">
              <dt>工具已计入</dt>
              <dd className="num nw">{catalog.countsByLevel.all}</dd>
            </div>
            <div className="team-coverage-item is-part">
              <dt>部分计入</dt>
              <dd className="num nw">{catalog.countsByLevel.part}</dd>
            </div>
            <div className="team-coverage-item is-none">
              <dt>仅文本</dt>
              <dd className="num nw">{catalog.countsByLevel.none}</dd>
            </div>
          </dl>
        ) : levelState === 'loading' ? (
          <p className="team-coverage-pending is-loading">
            正在加载全部 <span className="num nw">{catalog.totalCivs} 个文明</span>的计入状态…
          </p>
        ) : (
          <p className="team-coverage-pending is-unavailable">
            全部 <span className="num nw">{catalog.totalCivs} 个文明</span>的计入状态暂不可用
          </p>
        )}
        <p className="team-coverage-note">计入状态仅说明站内工具建模覆盖度，不代表实战强弱。</p>
      </section>
    </section>
  );
}
