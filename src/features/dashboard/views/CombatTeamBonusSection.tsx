/** Full 56-civ team bonus section with solo/team scope & two-stage level badges (issue 2643). */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { SectionFrame } from '../../../shared/ui/DashboardSectionShell';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { DashboardCivName, DashboardSegmented } from '../components/DashboardPrimitives';
import { DashboardRankBar } from '../components/DashboardRankBar';
import { useDashboardEntryState, useDashboardExpandFocus } from '../components/useDashboardFocus';

type CategoryFilter = 'all' | TeamBonusCategory;

function TeamBonusCard({ row }: { row: TeamBonusHighlight }) {
  const tags = [
    { cls: 'category', label: row.categoryLabel },
    ...(row.isTradeOnly ? [{ cls: 'trade', label: '纯团战商路' }] : row.isTradeRelated ? [{ cls: 'trade', label: '含单挑市场' }] : []),
    ...(row.ageLabel ? [{ cls: 'age', label: row.ageLabel }] : []),
    ...(row.hasWaterMapTag ? [{ cls: 'water', label: '水图' }] : []),
    ...(row.hasCompoundVisionTag ? [{ cls: 'vision', label: '兼含视野' }] : []),
  ];
  const pillCls = row.bonusLevel ? `level-${row.bonusLevel}` : 'level-pending';
  return (
    <article className="combat-card combat-team-card" data-team-civ={row.civEn} data-category={row.category} data-dash-row>
      <header className="combat-team-head">
        <div className="combat-team-civ ds-row"><DashboardCivName en={row.civEn} /></div>
        <span className={`combat-level-pill ${pillCls}`}>{row.bonusLevelLabel}</span>
      </header>
      <p className="combat-team-text"><NumWrappedText text={row.tbZh} /></p>
      <div className="combat-tags ds-wrap" aria-label="团队加成标签">
        {tags.map((t) => <span key={`${t.cls}-${t.label}`} className={`combat-tag ${t.cls}`}>{t.label}</span>)}
      </div>
      <div className="combat-actions compact-row ds-wrap">
        <Link className="combat-action compact primary" to={row.bonusHref} data-dash-return-key={`team:${row.civEn}:bonus`}>
          团队加成证据
        </Link>
        <Link className="combat-action compact" to={row.civHref} data-dash-return-key={`team:${row.civEn}:civ`}>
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
  useEffect(() => { queryRef.current = query; }, [query]);
  const clearTimer = useCallback(() => { if (timer.current) window.clearTimeout(timer.current); timer.current = 0; }, []);
  const commitNow = useCallback((v: string) => { clearTimer(); const t = v.trim(); if (t !== queryRef.current) onQueryChange(t); }, [clearTimer, onQueryChange]);
  const commitSoon = useCallback((v: string) => { clearTimer(); timer.current = window.setTimeout(() => commitNow(v), 350); }, [clearTimer, commitNow]);
  useEffect(() => clearTimer, [clearTimer]);

  const filtered = useMemo(
    () => filterTeamBonusHighlights(catalog.rows, { category, scope, query, waterOnly, ageOnly }),
    [catalog.rows, category, scope, query, waterOnly, ageOnly],
  );
  const filterKey = `${category}|${scope}|${query}|${waterOnly ? 1 : 0}|${ageOnly ? 1 : 0}`;
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('combat.team.expanded', {});
  const expanded = expandedMap[filterKey] === true;
  const visible = expanded ? filtered : filtered.slice(0, 12);
  const gridRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();

  const scopeOptions = (Object.entries(TEAM_BONUS_SCOPE_LABELS) as [TeamBonusScope, string][]).map(([key, label]) => ({
    value: key,
    label: `${label} ${catalog.countsByScope[key]}`,
  }));
  const categoryOptions = [
    { value: 'all' as const, label: `全部 ${catalog.totalCivs}` },
    ...(Object.entries(TEAM_BONUS_CATEGORY_LABELS) as [TeamBonusCategory, string][]).map(([key, label]) => ({
      value: key,
      label: `${label} ${catalog.countsByCategory[key]}`,
    })),
  ];

  return (
    <SectionFrame
      id="dash-combat-team-bonuses"
      titleId="combat-team-title"
      className="dash-topic combat-topic"
      headClassName="dash-topic-head"
      kicker="TEAM BONUS"
      title="全 56 国团队加成"
      desc={
        <>
          同时收录单排与团战全部 <span className="num nw">{catalog.totalCivs} 国</span>团队加成（单挑也生效{' '}
          <span className="num nw">{catalog.countsByScope.solo}</span>、团战商路{' '}
          <span className="num nw">{catalog.countsByScope['team-trade']}</span>、共享兵种/科技{' '}
          <span className="num nw">{catalog.countsByScope['shared-unit']}</span>）。「已计入 / 部分计入 / 仅文本」只说明站内工具建模覆盖度，不代表实战强弱。
        </>
      }
    >
      <div
        className="dash-rank-scope"
        data-testid="combat-team-bonuses"
        data-dash-rank-scope
        data-dash-rank-origin-title="combat-team-title"
        data-rank-expanded={expanded && visible.length > 0 ? 'true' : undefined}
      >
        <div className="combat-redline soft team-trade-callout" role="note">
          <Icon name="info" />
          <p>
            西班牙与孟加拉仅在团战商路生效；波希米亚市场效率在单挑和团战均生效。可切换「适用场景」筛选，或
            <Link to="/dashboards/gold-and-cost#dash-econ-trade" className="team-trade-link">查看商路对照</Link>。
          </p>
        </div>

        {levelState === 'unavailable' && (
          <div className="dash-fallback-banner" role="status">
            <Icon name="info" />
            <p>计入状态模块加载失败，当前显示「计入状态暂不可用」；全部 56 国团队加成列表不受影响。</p>
            {onRetryLevels && (
              <button type="button" className="btn btn-secondary" onClick={onRetryLevels}>
                重试计入状态
              </button>
            )}
          </div>
        )}

        <div className="combat-filter-panel team" aria-label="团队加成筛选">
          <DashboardSegmented<TeamBonusScope> label="适用场景" value={scope} options={scopeOptions} onChange={onScopeChange} />
          <DashboardSegmented<CategoryFilter> label="用途" value={category} options={categoryOptions} onChange={onCategoryChange} />
          <label className="combat-search">
            <span className="dash-control-label">搜索文明、加成或标签</span>
            <span className="combat-searchbox ds-surface ds-row">
              <Icon name="search" />
              <input
                type="search"
                maxLength={80}
                value={draftState.draft}
                onChange={(e) => { const v = e.currentTarget.value; setDraftState({ query, draft: v }); if (!composing.current) commitSoon(v); }}
                onCompositionStart={() => { composing.current = true; clearTimer(); }}
                onCompositionEnd={(e) => { composing.current = false; commitSoon(e.currentTarget.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !composing.current) commitNow(e.currentTarget.value); }}
                onBlur={(e) => { if (!composing.current) commitNow(e.currentTarget.value); }}
                placeholder="例如：视野、波斯、水图、贸易"
              />
            </span>
          </label>
          <div className="combat-checks ds-wrap ds-text2-sm">
            <label className={`combat-check-chip${waterOnly ? ' is-checked' : ''}`}>
              <input type="checkbox" checked={waterOnly} onChange={(e) => onWaterOnlyChange(e.currentTarget.checked)} />
              {waterOnly && <Icon name="check" />}
              <span>只看水图 <span className="num nw">({catalog.waterCount})</span></span>
            </label>
            <label className={`combat-check-chip${ageOnly ? ' is-checked' : ''}`}>
              <input type="checkbox" checked={ageOnly} onChange={(e) => onAgeOnlyChange(e.currentTarget.checked)} />
              {ageOnly && <Icon name="check" />}
              <span>只看有时代限制 <span className="num nw">({catalog.agePrereqCount})</span></span>
            </label>
          </div>
        </div>

        <div className="combat-team-summary" role="status">
          命中 <span className="num nw">{filtered.length} / {catalog.totalCivs}</span> 条 · 已显示{' '}
          <span className="num nw">{visible.length}</span> 条
          {levelState === 'ready' ? (
            <>
              ；工具已计入 <span className="num nw">{catalog.countsByLevel.all}</span>、部分计入{' '}
              <span className="num nw">{catalog.countsByLevel.part}</span>、仅文字说明{' '}
              <span className="num nw">{catalog.countsByLevel.none}</span>
            </>
          ) : levelState === 'loading' ? (
            <>；正在加载计入状态…</>
          ) : (
            <>；计入状态暂不可用</>
          )}
        </div>

        {expanded && visible.length > 0 && (
          <DashboardRankBar
            title="全文明团队加成"
            count={filtered.length}
            unit="条"
            conditions={[
              scope === 'all' ? '全部场景' : TEAM_BONUS_SCOPE_LABELS[scope],
              category === 'all' ? '全部用途' : TEAM_BONUS_CATEGORY_LABELS[category],
              ...(waterOnly ? ['只看水图'] : []),
              ...(ageOnly ? ['有时代限制'] : []),
              ...(query ? [`搜索「${query}」`] : []),
            ]}
            onCollapse={() => setExpandedMap((cur) => ({ ...cur, [filterKey]: false }))}
          />
        )}

        {visible.length ? (
          <div ref={gridRef} className="combat-card-grid combat-team-grid ds-grid-2">
            {visible.map((row) => <TeamBonusCard key={row.civEn} row={row} />)}
          </div>
        ) : (
          <div className="combat-empty combat-empty-card" role="status">
            <h3>未找到匹配{query ? `「${query}」` : ''}的团队加成</h3>
            <p>请放宽适用场景、用途筛选或搜索关键词。</p>
            <button type="button" className="btn btn-primary" onClick={() => { clearTimer(); setDraftState({ query, draft: '' }); onClearFilters(); }}>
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
                expandFocus({ resolveContainer: () => gridRef.current, expanded, viaKeyboard: e.detail === 0 });
                setExpandedMap((cur) => ({ ...cur, [filterKey]: !expanded }));
              }}
            >
              {expanded ? (
                <>收起至前 <span className="num nw">12 条</span><Icon name="chevron-up" /></>
              ) : (
                <>展开全部 <span className="num nw">{filtered.length} 条</span><Icon name="chevron-down" /></>
              )}
            </button>
          </div>
        )}
      </div>
    </SectionFrame>
  );
}
