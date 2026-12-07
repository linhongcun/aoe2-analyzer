/** issue 1795：区块一谁射程最远（静态分包安全）。 */
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { Icon } from '../../../shared/ui/Icon';
import type { CeilingsAge } from '../../../domain/dashboardCeilingsPool';
import type { RangeBreakerItem, RangeBreakersResult, RangeCategoryFilter } from '../../../domain/dashboardCeilings';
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

const CATEGORY_LABEL: Record<Exclude<RangeCategoryFilter, 'all'>, string> = { land: '陆战单位', naval: '海军单位', building: '防御建筑' };
const fmtPlus = (value: number) => `+${String(Math.round(value * 100) / 100)}`;

function itemActions(item: RangeBreakerItem): CeilingsAction[] {
  const entityLabel = item.entityKind === 'unit' ? '单位' : '建筑';
  const actions: CeilingsAction[] = [
    {
      href: item.simHref,
      label: item.entityKind === 'unit' ? '满科模拟' : '建筑满科模拟',
      title: `${item.entityKind === 'unit' ? '满科模拟' : '建筑满科模拟'}（${item.primaryCivZh}）`,
      primary: true,
    },
    { href: item.detailHref, label: `${entityLabel}详情` },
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

function RangeRow({ item }: { item: RangeBreakerItem }) {
  return (
    <li className="ceil-range-row" data-entity={item.entityKind}>
      <div className="ceil-row-main ds-row">
        <CeilingsEntityIcon kind={item.entityKind} pic={item.pic} zh={item.zh} />
        <div className="ceil-row-copy">
          <div className="ceil-row-titleline ds-row-wrap">
            <h3>{item.zh}</h3>
            <span className={`ceil-kind-badge ${item.category}`}>{CATEGORY_LABEL[item.category]}</span>
            {item.isMonkConversionRange && (
              <span className="ceil-warn-badge ds-pill ds-tone-warn">
                <Icon name="triangle-alert" /> 招降射程
              </span>
            )}
          </div>
          <div className="ceil-leaders-line ds-row-wrap">
            <CeilingsCivChips civs={item.leaders} />
            <CeilingsLeaderMeta leaders={item.leaders} totalCivs={item.totalCivs} />
          </div>
        </div>
      </div>
      <div className="ceil-range-figure">
        <CeilingsValue value={item.maxRng} unit="射程" />
        <div className="ceil-range-diffs ds-wrap ds-text2-xs">
          <span>
            比常见值 <strong className="num nw">{fmtPlus(item.diffMode)}</strong>
          </span>
          <span>
            比白板 <strong className="num nw">{fmtPlus(item.diffBase)}</strong>
          </span>
        </div>
        <p className="ceil-range-base ds-muted-xs">
          常见射程 <span className="num nw">{item.modeRng}</span> · 白板射程 <span className="num nw">{item.baseRng}</span>
        </p>
      </div>
      <CeilingsActionBar actions={itemActions(item)} />
    </li>
  );
}

export default function CeilingsRangeSection({
  result,
  age,
  category,
  showLowerForms,
  cachedCounts,
  onAgeChange,
  onCategoryChange,
  onShowLowerFormsChange,
}: {
  result: RangeBreakersResult;
  age: CeilingsAge;
  category: RangeCategoryFilter;
  showLowerForms: boolean;
  cachedCounts: Partial<Record<CeilingsAge, number>>;
  onAgeChange: (age: CeilingsAge) => void;
  onCategoryChange: (category: RangeCategoryFilter) => void;
  onShowLowerFormsChange: (value: boolean) => void;
}) {
  const source = showLowerForms ? result.unfolded : result.folded;
  const items = category === 'all' ? source : source.filter((item) => item.category === category);
  const countOf = (key: RangeCategoryFilter) => (key === 'all' ? source.length : source.filter((item) => item.category === key).length);
  const resetCategory = () => onCategoryChange('all');
  const imperialCount = cachedCounts[4];
  const castleCount = cachedCounts[3];

  return (
    <section id="thresholds-range" className="dash-topic ceil-topic ds-surface" aria-labelledby="ceil-range-title">
      <header className="ceil-topic-head ds-grid-sm">
        <p className="ds-kicker">
          <Icon name="crosshair" />
          RANGE BREAKERS
        </p>
        <div className="ceil-topic-titlerow">
          <h2 id="ceil-range-title">谁射程最远</h2>
          <p>同代满科技下，射程比多数文明更远、且只有少数文明做得到的单位与防御建筑。</p>
        </div>
      </header>
      <div className="ceil-controls ds-inset ds-wrap">
        <DashboardAgeSegmented
          label="时代"
          value={String(age)}
          options={buildAgeOptions([4, 3, 2], { short: true })}
          onChange={(v) => onAgeChange(Number(v) as CeilingsAge)}
        />
        <DashboardSegmented<RangeCategoryFilter>
          label="类别"
          value={category}
          options={[
            {
              value: 'all',
              label: (
                <>
                  全部 <span className="num nw">{countOf('all')}</span>
                </>
              ),
            },
            {
              value: 'land',
              label: (
                <>
                  陆战 <span className="num nw">{countOf('land')}</span>
                </>
              ),
            },
            {
              value: 'naval',
              label: (
                <>
                  海军 <span className="num nw">{countOf('naval')}</span>
                </>
              ),
            },
            {
              value: 'building',
              label: (
                <>
                  建筑 <span className="num nw">{countOf('building')}</span>
                </>
              ),
            },
          ]}
          onChange={onCategoryChange}
        />
        <label className="ceil-check ds-row ds-text2-sm">
          <input type="checkbox" checked={showLowerForms} onChange={(event) => onShowLowerFormsChange(event.currentTarget.checked)} />
          <span>显示同兵线低阶形态</span>
        </label>
      </div>
      <p className="ceil-list-note ds-muted-xs">
        当前{showLowerForms ? '展开' : '按兵线合并'} <span className="num nw">{items.length}</span> 条；仅收录满科射程超过常见值、且领先文明不到一半（最多{' '}
        <span className="num nw">6</span> 国）的条目。
      </p>
      {items.length > 0 ? (
        <ul className="ceil-range-list">
          {items.map((item) => (
            <RangeRow key={`${showLowerForms ? 'all' : 'top'}:${item.key}`} item={item} />
          ))}
        </ul>
      ) : age === 2 ? (
        <CeilingsEmptyState
          icon="crosshair"
          title="封建时代暂无射程领先条目"
          actions={
            <>
              <button
                type="button"
                className="btn btn-primary"
                aria-label={imperialCount !== undefined ? `切回帝王时代（${imperialCount} 条）` : '切回帝王时代'}
                onClick={() => onAgeChange(4)}
              >
                切回帝王时代
                {imperialCount !== undefined && (
                  <>
                    （<span className="num nw">{imperialCount}</span> 条）
                  </>
                )}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                aria-label={castleCount !== undefined ? `查看城堡时代（${castleCount} 条）` : '查看城堡时代'}
                onClick={() => onAgeChange(3)}
              >
                查看城堡时代
                {castleCount !== undefined && (
                  <>
                    （<span className="num nw">{castleCount}</span> 条）
                  </>
                )}
              </button>
            </>
          }
        >
          封建时代没有任何单位或防御建筑的满科射程超过多数文明，这是准确统计结果，并非加载失败。
        </CeilingsEmptyState>
      ) : (
        <CeilingsEmptyState
          icon="filter"
          title="当前类别暂无上榜条目"
          actions={
            <button type="button" className="btn btn-secondary" onClick={resetCategory}>
              重置类别筛选
            </button>
          }
        >
          可切换类别或时代查看其他结果。
        </CeilingsEmptyState>
      )}
    </section>
  );
}
