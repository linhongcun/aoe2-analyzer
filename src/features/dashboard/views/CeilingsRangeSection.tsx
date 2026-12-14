/** issue 1795：区块一谁射程最远（静态分包安全）。 */
import type { RangeBreakerItem, RangeBreakersResult, RangeCategoryFilter } from '../../../domain/dashboardCeilings';
import type { CeilingsAge } from '../../../domain/dashboardCeilingsPool';
import { Icon } from '../../../shared/ui/Icon';
import { DashboardSegmented } from '../components/DashboardPrimitives';
import { buildCeilingsItemActions, CeilingsActionBar, CeilingsEmptyState, CeilingsRowMain, CeilingsTopicFrame, CeilingsValue } from './CeilingsShared';

const CATEGORY_LABEL: Record<Exclude<RangeCategoryFilter, 'all'>, string> = { land: '陆战单位', naval: '海军单位', building: '防御建筑' };
const FILTER_LABELS: readonly [RangeCategoryFilter, string][] = [
  ['all', '全部'],
  ['land', '陆战'],
  ['naval', '海军'],
  ['building', '建筑'],
];
const fmtPlus = (value: number) => `+${String(Math.round(value * 100) / 100)}`;

function RangeRow({ item }: { item: RangeBreakerItem }) {
  return (
    <li className="ceil-range-row" data-entity={item.entityKind} data-dash-return-scope={`range:${item.key}`}>
      <CeilingsRowMain
        entityKind={item.entityKind}
        pic={item.pic}
        zh={item.zh}
        category={item.category}
        categoryLabel={CATEGORY_LABEL[item.category]}
        leaders={item.leaders}
        totalCivs={item.totalCivs}
        rowKey={`range:${item.key}`}
        titleExtra={
          item.isMonkConversionRange && (
            <span className="ceil-warn-badge ds-pill ds-tone-warn">
              <Icon name="triangle-alert" /> 招降射程
            </span>
          )
        }
      />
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
      <CeilingsActionBar actions={buildCeilingsItemActions(item)} />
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
  const ageJump = (target: CeilingsAge, label: string, primary: boolean) => {
    const count = cachedCounts[target];
    return (
      <button
        type="button"
        className={`btn ${primary ? 'btn-primary' : 'btn-secondary'}`}
        aria-label={count !== undefined ? `${label}（${count} 条）` : label}
        onClick={() => onAgeChange(target)}
      >
        {label}
        {count !== undefined && (
          <>
            （<span className="num nw">{count}</span> 条）
          </>
        )}
      </button>
    );
  };

  return (
    <CeilingsTopicFrame
      id="thresholds-range"
      titleId="ceil-range-title"
      icon="crosshair"
      kicker="RANGE BREAKERS"
      title="谁射程最远"
      desc="同代满科技下，射程比多数文明更远、且只有少数文明做得到的单位与防御建筑。"
      age={age}
      showLowerForms={showLowerForms}
      onAgeChange={onAgeChange}
      onShowLowerFormsChange={onShowLowerFormsChange}
      controls={
        <DashboardSegmented<RangeCategoryFilter>
          label="类别"
          value={category}
          options={FILTER_LABELS.map(([value, label]) => ({
            value,
            label: (
              <>
                {label} <span className="num nw">{countOf(value)}</span>
              </>
            ),
          }))}
          onChange={onCategoryChange}
        />
      }
    >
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
              {ageJump(4, '切回帝王时代', true)}
              {ageJump(3, '查看城堡时代', false)}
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
            <button type="button" className="btn btn-secondary" onClick={() => onCategoryChange('all')}>
              重置类别筛选
            </button>
          }
        >
          可切换类别或时代查看其他结果。
        </CeilingsEmptyState>
      )}
    </CeilingsTopicFrame>
  );
}
