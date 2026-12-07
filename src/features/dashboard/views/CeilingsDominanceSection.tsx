/** issue 1795：区块二满科第一霸主榜；引擎仅经类型导入，列元数据只来自纯 Meta 模块。 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { BUILDING_RANK_COL_META_BY_KEY, BUILDING_RANK_METRIC_COLS } from '../../../domain/buildingCivRankMeta';
import type { DominanceCategoryFilter, DominanceItem, DominanceMetricCol, DominanceMetricFilter, DominanceView } from '../../../domain/dashboardCeilings';
import type { CeilingsAge } from '../../../domain/dashboardCeilingsPool';
import { RANK_COL_META_BY_KEY, RANK_METRIC_COLS } from '../../../domain/unitCivRankMeta';
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { DashboardAgeSegmented, DashboardSegmented } from '../components/DashboardPrimitives';
import {
  CeilingsActionBar,
  CeilingsCivChips,
  CeilingsEmptyState,
  CeilingsEntityIcon,
  CeilingsLeaderMeta,
  CeilingsValue,
  type CeilingsAction,
} from './CeilingsShared';

const CATEGORY_LABEL: Record<DominanceCategoryFilter, string> = { land: '陆战单位', naval: '海军单位', building: '建筑', all: '全部' };
const BUILDING_CHAMPION_COLS = BUILDING_RANK_METRIC_COLS.filter((meta) => meta.col !== 'baseProj' && meta.col !== 'maxProj');

export function dominanceMetricColsForCategory(category: DominanceCategoryFilter): DominanceMetricCol[] {
  if (category === 'land' || category === 'naval') return RANK_METRIC_COLS.map((meta) => meta.col);
  if (category === 'building') return BUILDING_CHAMPION_COLS.map((meta) => meta.col as DominanceMetricCol);
  const out: DominanceMetricCol[] = [];
  const push = (col: DominanceMetricCol) => {
    if (!out.includes(col)) out.push(col);
  };
  RANK_METRIC_COLS.forEach((meta) => push(meta.col));
  BUILDING_CHAMPION_COLS.forEach((meta) => push(meta.col as DominanceMetricCol));
  return out;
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

function metricOptions(category: DominanceCategoryFilter) {
  return dominanceMetricColsForCategory(category).map((col) => ({ col, label: metricLabel(col, category) }));
}

function itemActions(item: DominanceItem): CeilingsAction[] {
  const unit = item.entityKind === 'unit';
  const actions: CeilingsAction[] = [
    { href: item.simHref, label: unit ? '满科模拟' : '建筑满科模拟', title: `${unit ? '满科模拟' : '建筑满科模拟'}（${item.primaryCivZh}）`, primary: true },
    { href: item.detailHref, label: unit ? '单位详情' : '建筑详情' },
  ];
  if (item.duelHref && item.opponentCivZh) {
    actions.push({
      href: item.duelHref,
      label: `1v1 单挑 PK（vs ${item.opponentCivZh}）`,
      title: `1v1 单挑 PK（${item.primaryCivZh} 对 ${item.opponentCivZh}）`,
      icon: 'swords',
    });
  }
  return actions;
}

function DominanceRow({ item }: { item: DominanceItem }) {
  return (
    <li className="ceil-dom-row">
      <div className="ceil-row-main ds-row">
        <CeilingsEntityIcon kind={item.entityKind} pic={item.pic} zh={item.zh} />
        <div className="ceil-row-copy">
          <div className="ceil-row-titleline ds-row-wrap">
            <h3>{item.zh}</h3>
            <span className={`ceil-kind-badge ${item.category}`}>{CATEGORY_LABEL[item.category]}</span>
          </div>
          <p className="ceil-line-meta ds-muted-xs">
            {item.rootZh}线 · 第 <span className="num nw">{item.tier + 1}</span> 阶
          </p>
          <div className="ceil-leaders-line ds-row-wrap">
            <CeilingsCivChips civs={item.leaders} />
            <CeilingsLeaderMeta leaders={item.leaders} totalCivs={item.totalCivs} />
          </div>
        </div>
      </div>
      <div className="ceil-dom-metric">
        <span className="ceil-metric-label">{item.col === 'dps' ? '面板每秒伤害最高' : item.colLabel}</span>
        <CeilingsValue value={item.formattedValue} unit={item.unitLabel} />
      </div>
      <CeilingsActionBar actions={itemActions(item)} />
    </li>
  );
}

function lineNoun(category: DominanceCategoryFilter): string {
  if (category === 'building') return '建筑线';
  if (category === 'all') return '实体线';
  return '兵线';
}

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
  const summaryKey = `${age}|${category}|${metricCol}`;
  const detailKey = `${summaryKey}|${selectedCiv ?? ''}|${showLowerForms ? 1 : 0}`;
  const [progression, setProgression] = useState({ summaryKey, detailKey, expandedCivs: false, visibleCount: 20 });
  if (progression.summaryKey !== summaryKey) setProgression({ summaryKey, detailKey, expandedCivs: false, visibleCount: 20 });
  else if (progression.detailKey !== detailKey) setProgression({ ...progression, detailKey, visibleCount: 20 });
  const expandedCivs = progression.expandedCivs;
  const visibleCount = progression.visibleCount;
  const setExpandedCivs = (update: (value: boolean) => boolean) => setProgression((current) => ({ ...current, expandedCivs: update(current.expandedCivs) }));
  const setVisibleCount = (update: (value: number) => number) => setProgression((current) => ({ ...current, visibleCount: update(current.visibleCount) }));
  const options = useMemo(() => metricOptions(category), [category]);
  const cards = expandedCivs ? view.summaries : view.summaries.slice(0, 8);
  const visibleItems = view.items.slice(0, visibleCount);
  const remaining = view.items.length - visibleItems.length;
  const selectedZh = selectedCiv ? (civByEn(selectedCiv)?.zh ?? selectedCiv) : null;
  const noun = lineNoun(category);

  return (
    <section id="thresholds-dominance" className="dash-topic ceil-topic ds-surface" aria-labelledby="ceil-dom-title">
      <header className="ceil-topic-head ds-grid-sm">
        <p className="ds-kicker">
          <Icon name="crown" />
          FULL-TECH NUMBER ONE
        </p>
        <div className="ceil-topic-titlerow">
          <h2 id="ceil-dom-title">各兵种/建筑满科第一</h2>
          <p>汇总同代满科技下，每个通用兵种和建筑在生命、射程、攻速、面板每秒伤害（不扣对手护甲）、训练速度或省金上的第一名。</p>
        </div>
      </header>
      <div className="ceil-controls ds-inset ds-wrap">
        <DashboardAgeSegmented
          label="时代"
          value={String(age)}
          options={buildAgeOptions([4, 3, 2], { short: true })}
          onChange={(v) => onAgeChange(Number(v) as CeilingsAge)}
        />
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
          <select className="ceil-select" value={metricCol} onChange={(event) => onMetricChange(event.currentTarget.value as DominanceMetricFilter)}>
            <option value="all">全部指标</option>
            {options.map((option) => (
              <option key={option.col} value={option.col}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="ceil-check ds-row ds-text2-sm">
          <input type="checkbox" checked={showLowerForms} onChange={(event) => onShowLowerFormsChange(event.currentTarget.checked)} />
          <span>显示同兵线低阶形态</span>
        </label>
      </div>

      <div className="ceil-subhead">
        <h3>各文明第一数量总览</h3>
        <p>
          按独立{noun}数排序；并列计入每个领先文明。当前 <span className="num nw">{view.summaries.length}</span> 国上榜。
        </p>
      </div>
      <div className="ceil-civ-grid ds-grid-2">
        {cards.map((summary, index) => {
          const active = selectedCiv === summary.civ;
          const top = index < 3;
          return (
            <article key={summary.civ} className={`ds-card ds-grid ceil-civ-card${active ? ' active' : ''}${top ? ' top' : ''}`}>
              <div className="ceil-civ-card-top ds-row">
                <span className="ceil-civ-rank num nw">第 {index + 1}</span>
                {top && <Icon name="crown" />}
                <button type="button" aria-pressed={active} className="ceil-civ-select ds-surface ds-row ds-flex-1" onClick={() => onSelectedCivChange(active ? null : summary.civ)}>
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
      {view.summaries.length > 8 && (
        <button type="button" className="btn btn-secondary ceil-expand-civs" aria-expanded={expandedCivs} onClick={() => setExpandedCivs((value) => !value)}>
          {expandedCivs ? (
            <>
              收起至 <span className="num nw">Top 8</span>
              <Icon name="chevron-up" />
            </>
          ) : (
            <>
              展开全部 <span className="num nw">{view.summaries.length} 国</span>
              <Icon name="chevron-down" />
            </>
          )}
        </button>
      )}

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
          当前显示 <span className="num nw">{visibleItems.length}</span> / <span className="num nw">{view.items.length}</span> 项（
          {showLowerForms ? '展开口径' : '折叠口径'}
          {selectedZh ? `，已按 ${selectedZh} 筛选` : ''}），全量未折叠 <span className="num nw">{view.totalCount}</span> 项。
        </p>
      </div>
      {view.items.length > 0 ? (
        <>
          <ul className="ceil-dom-list">
            {visibleItems.map((item) => (
              <DominanceRow key={item.key} item={item} />
            ))}
          </ul>
          {remaining > 0 && (
            <div className="ceil-more-actions ds-wrap">
              <button type="button" className="btn btn-secondary" onClick={() => setVisibleCount((count) => count + 20)}>
                显示更多（剩余 <span className="num nw">{remaining}</span> 项）
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setVisibleCount(() => view.items.length)}>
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
    </section>
  );
}
