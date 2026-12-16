/** issue 1795：区块二满科第一霸主榜；引擎仅经类型导入，列元数据只来自纯 Meta 模块。 */
import { useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { BUILDING_RANK_COL_META_BY_KEY, BUILDING_RANK_METRIC_COLS } from '../../../domain/buildingCivRankMeta';
import type { DominanceCategoryFilter, DominanceItem, DominanceMetricCol, DominanceMetricFilter, DominanceView } from '../../../domain/dashboardCeilings';
import type { CeilingsAge } from '../../../domain/dashboardCeilingsPool';
import { RANK_COL_META_BY_KEY, RANK_METRIC_COLS } from '../../../domain/unitCivRankMeta';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { DashboardExpandButton, DashboardRankBadge, DashboardSegmented } from '../components/DashboardPrimitives';
import { rankCompetition, sliceTopWithTies } from '../../../domain/dashboardRank';
import { DashboardRankBar } from '../components/DashboardRankBar';
import { useDashboardEntryState, useDashboardExpandFocus } from '../components/useDashboardFocus';
import { buildCeilingsItemActions, CeilingsActionBar, CeilingsEmptyState, CeilingsRowMain, CeilingsTopicFrame, CeilingsValue } from './CeilingsShared';

const CATEGORY_LABEL: Record<DominanceCategoryFilter, string> = { land: '陆战单位', naval: '海军单位', building: '建筑', all: '全部' };
const BUILDING_CHAMPION_COLS = BUILDING_RANK_METRIC_COLS.filter((meta) => meta.col !== 'baseProj' && meta.col !== 'maxProj');

export function dominanceMetricColsForCategory(category: DominanceCategoryFilter): DominanceMetricCol[] {
  if (category === 'land' || category === 'naval') return RANK_METRIC_COLS.map((meta) => meta.col);
  if (category === 'building') return BUILDING_CHAMPION_COLS.map((meta) => meta.col as DominanceMetricCol);
  return [...new Set<DominanceMetricCol>([...RANK_METRIC_COLS.map((m) => m.col), ...BUILDING_CHAMPION_COLS.map((m) => m.col as DominanceMetricCol)])];
}

function metricLabel(col: DominanceMetricCol, category: DominanceCategoryFilter): string {
  if (col === 'dps') return '面板每秒伤害';
  if (category === 'all' && col === 'bt') return '训练 / 工期';
  return (
    RANK_COL_META_BY_KEY[col as keyof typeof RANK_COL_META_BY_KEY]?.shortLabel ??
    BUILDING_RANK_COL_META_BY_KEY[col as keyof typeof BUILDING_RANK_COL_META_BY_KEY]?.shortLabel ??
    col
  );
}

function DominanceRow({ item }: { item: DominanceItem }) {
  return (
    <li className="ceil-dom-row" data-dash-return-scope={`dominance:${item.key}`}>
      <CeilingsRowMain
        entityKind={item.entityKind}
        pic={item.pic}
        zh={item.zh}
        category={item.category}
        categoryLabel={CATEGORY_LABEL[item.category]}
        leaders={item.leaders}
        totalCivs={item.totalCivs}
        rowKey={`dominance:${item.key}`}
        meta={
          <p className="ceil-line-meta ds-muted-xs">
            {item.rootZh}线 · 第 <span className="num nw">{item.tier + 1}</span> 阶
          </p>
        }
      />
      <div className="ceil-dom-metric">
        <span className="ceil-metric-label">{item.col === 'dps' ? '面板每秒伤害最高' : item.colLabel}</span>
        <CeilingsValue value={item.formattedValue} unit={item.unitLabel} />
      </div>
      <CeilingsActionBar actions={buildCeilingsItemActions(item)} />
    </li>
  );
}

const lineNoun = (category: DominanceCategoryFilter) => (category === 'building' ? '建筑线' : category === 'all' ? '实体线' : '兵线');

export default function CeilingsDominanceSection({
  view,
  age,
  category,
  metricCol,
  selectedCiv,
  showLowerForms,
  onAgeChange,
  onCategoryChange,
  onMetricChange,
  onSelectedCivChange,
  onShowLowerFormsChange,
  onResetFilters,
}: {
  view: DominanceView;
  age: CeilingsAge;
  category: DominanceCategoryFilter;
  metricCol: DominanceMetricFilter;
  selectedCiv: string | null;
  showLowerForms: boolean;
  onAgeChange: (age: CeilingsAge) => void;
  onCategoryChange: (category: DominanceCategoryFilter) => void;
  onMetricChange: (metric: DominanceMetricFilter) => void;
  onSelectedCivChange: (civ: string | null) => void;
  onShowLowerFormsChange: (value: boolean) => void;
  onResetFilters: () => void;
}) {
  const summaryKey = `${age}|${category}|${metricCol}|${showLowerForms ? 1 : 0}`;
  const detailKey = `${summaryKey}|${selectedCiv ?? ''}|${showLowerForms ? 1 : 0}`;
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('ceilings.summary.expanded', {});
  const [visibleMap, setVisibleMap] = useDashboardEntryState<Record<string, number>>('ceilings.detail.visibleCount', {});
  const expandedCivs = expandedMap[summaryKey] === true;
  const visibleCount = visibleMap[detailKey] ?? 20;
  const gridRef = useRef<HTMLDivElement>(null);
  const detailListRef = useRef<HTMLUListElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const options = useMemo(() => dominanceMetricColsForCategory(category).map((col) => ({ col, label: metricLabel(col, category) })), [category]);
  const summaryRanked = useMemo(
    () =>
      rankCompetition(
        view.summaries,
        (summary) => summary.lines,
        (a, b) => b.lines - a.lines || b.solo - a.solo || b.total - a.total || a.civ.localeCompare(b.civ),
      ),
    [view.summaries],
  );
  const firstSummaryRows = sliceTopWithTies(summaryRanked, 8);
  const cards = expandedCivs ? summaryRanked : firstSummaryRows;
  const visibleItems = view.items.slice(0, visibleCount);
  const remaining = view.items.length - visibleItems.length;
  const selectedZh = selectedCiv ? (civByEn(selectedCiv)?.zh ?? selectedCiv) : null;
  const noun = lineNoun(category);
  const setExpandedCivs = (next: boolean) => setExpandedMap((current) => ({ ...current, [summaryKey]: next }));
  const setVisibleCount = (next: number | ((current: number) => number)) =>
    setVisibleMap((current) => ({
      ...current,
      [detailKey]: typeof next === 'function' ? next(current[detailKey] ?? 20) : next,
    }));

  return (
    <CeilingsTopicFrame
      id="thresholds-dominance"
      titleId="ceil-dom-title"
      icon="crown"
      kicker="FULL-TECH NUMBER ONE"
      title="单位与建筑单项第一"
      desc="汇总同代满科技下，每个通用兵种和建筑在生命、射程、攻速、面板每秒伤害（不扣对手护甲）、训练速度或省金上的第一名。"
      age={age}
      showLowerForms={showLowerForms}
      onAgeChange={onAgeChange}
      onShowLowerFormsChange={onShowLowerFormsChange}
      controls={
        <>
          <DashboardSegmented<DominanceCategoryFilter>
            label="类别"
            value={category}
            options={(['land', 'naval', 'building', 'all'] as const).map((value) => ({ value, label: CATEGORY_LABEL[value] }))}
            onChange={onCategoryChange}
          />
          <label className="ceil-select-label">
            <span className="dash-control-label">
              <Icon name="filter" /> 指标
            </span>
            <select className="ceil-select" value={metricCol} onChange={(e) => onMetricChange(e.currentTarget.value as DominanceMetricFilter)}>
              <option value="all">全部指标</option>
              {options.map((o) => (
                <option key={o.col} value={o.col}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </>
      }
    >
      <div className="dash-rank-scope" data-dash-rank-scope data-rank-expanded={expandedCivs ? 'true' : undefined}>
        <div className="ceil-subhead">
          <h3>各文明第一数量总览</h3>
          <p>
            按独立{noun}数排序；并列计入每个领先文明。点文明仅筛下方明细。当前 <span className="num nw">{view.summaries.length}</span> 国上榜。
          </p>
        </div>
        {expandedCivs && (
          <DashboardRankBar
            title="各文明第一数量总览"
            count={summaryRanked.length}
            unit="国"
            conditions={[
              age === 4 ? '帝王' : age === 3 ? '城堡' : '封建',
              CATEGORY_LABEL[category],
              metricCol === 'all' ? '全部指标' : metricLabel(metricCol, category),
              ...(showLowerForms ? ['含低阶'] : []),
            ]}
            onCollapse={() => setExpandedCivs(false)}
          />
        )}
        <div ref={gridRef} className="ceil-civ-grid ds-grid-2">
          {cards.map(({ rank, tied, item: summary }) => {
            const active = selectedCiv === summary.civ;
            const top = rank <= 3;
            return (
              <article key={summary.civ} data-dash-row className={`ds-card ds-grid ceil-civ-card${active ? ' active' : ''}${top ? ' top' : ''}`}>
                <div className="ceil-civ-card-top ds-row">
                  <DashboardRankBadge rank={rank} tied={tied} />
                  {top && <Icon name="crown" />}
                  <button
                    type="button"
                    aria-pressed={active}
                    className="ceil-civ-select ds-surface ds-row ds-flex-1"
                    onClick={() => onSelectedCivChange(active ? null : summary.civ)}
                  >
                    <CivIcon c={{ en: summary.civ }} alt="" />
                    <span>{summary.civZh}</span>
                  </button>
                </div>
                <dl className="ceil-civ-stats ds-grid-2-sm">
                  <div>
                    <dt>{noun}</dt>
                    <dd className="num nw">{summary.lines}</dd>
                  </div>
                  <div>
                    <dt>独占</dt>
                    <dd className="num nw">{summary.solo}</dd>
                  </div>
                  <div>
                    <dt>并列</dt>
                    <dd className="num nw">{summary.tied}</dd>
                  </div>
                </dl>
                <Link className="ceil-civ-detail" to={`/civ/${summary.civ}`}>
                  文明详情 <Icon name="arrow-right" />
                </Link>
              </article>
            );
          })}
        </div>
        <DashboardExpandButton
          expanded={expandedCivs}
          total={summaryRanked.length}
          initialCount={firstSummaryRows.length}
          onToggle={(viaKeyboard) => {
            expandFocus({ resolveContainer: () => gridRef.current, expanded: expandedCivs, viaKeyboard });
            setExpandedCivs(!expandedCivs);
          }}
        />
      </div>
      {selectedCiv && selectedZh && (
        <div className="ceil-filter-status ds-row-between" role="status" aria-live="polite">
          <span>
            正在筛选 <strong>{selectedZh}</strong>：命中 <span className="num nw">{view.matchedCount}</span> 项，当前显示{' '}
            <span className="num nw">{view.items.length}</span> 项。
          </span>
          <button type="button" className="btn btn-secondary" onClick={() => onSelectedCivChange(null)}>
            清除文明筛选
          </button>
        </div>
      )}
      <div className="ceil-subhead detail">
        <h3>单项第一明细</h3>
        <p>
          全量 <span className="num nw">{view.totalCount}</span> 项 · 命中 <span className="num nw">{view.matchedCount}</span> 项 ·{' '}
          {showLowerForms ? '展开低阶' : '按线合并'} <span className="num nw">{view.items.length}</span> 项 · 已显示{' '}
          <span className="num nw">{visibleItems.length}</span> 项{selectedZh ? ` · 已按 ${selectedZh} 筛选` : ''}
        </p>
      </div>
      {view.items.length > 0 ? (
        <>
          <ul ref={detailListRef} className="ceil-dom-list">
            {visibleItems.map((item) => (
              <DominanceRow key={item.key} item={item} />
            ))}
          </ul>
          {remaining > 0 && (
            <div className="ceil-more-actions ds-wrap">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={(event) => {
                  expandFocus({ resolveContainer: () => detailListRef.current, expanded: false, viaKeyboard: event.detail === 0 });
                  setVisibleCount((current) => current + 20);
                }}
              >
                显示更多（剩余 <span className="num nw">{remaining}</span> 项）
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={(event) => {
                  expandFocus({ resolveContainer: () => detailListRef.current, expanded: false, viaKeyboard: event.detail === 0 });
                  setVisibleCount(view.items.length);
                }}
              >
                展开全部 <span className="num nw">{view.items.length}</span> 项
              </button>
            </div>
          )}
        </>
      ) : (
        <CeilingsEmptyState
          icon="filter"
          title="当前筛选暂无单项第一"
          actions={
            <button type="button" className="btn btn-secondary" onClick={onResetFilters}>
              重置筛选
            </button>
          }
        >
          请清除文明筛选、恢复全部指标，或切换时代与类别查看。
        </CeilingsEmptyState>
      )}
    </CeilingsTopicFrame>
  );
}
