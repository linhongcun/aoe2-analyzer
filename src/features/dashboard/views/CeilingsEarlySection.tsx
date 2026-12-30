import { useMemo } from 'react';
import type { EarlyKind, EarlyUnlockItem } from '../../../domain/dashboardCeilings';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { SectionFrame } from '../../../shared/ui/DashboardSectionShell';
import { DashboardAgeSegmented, DashboardSegmented } from '../components/DashboardPrimitives';
import { ensureDashboardElementUnobscured } from '../components/useDashboardFocus';
import { CeilingsActionBar, CeilingsCivChip, CeilingsEmptyState, CeilingsEntityIcon, type CeilingsAction } from './CeilingsShared';

type AgeFilter = 'all' | 1 | 2 | 3;
type KindFilter = 'all' | EarlyKind;
const KIND_LABEL: Record<EarlyKind, string> = { building: '建筑', unit: '单位', tech: '科技' };
const AGE_FILTERS: readonly { value: AgeFilter; age?: 1 | 2 | 3; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 1, age: 1, label: '黑暗' },
  { value: 2, age: 2, label: '封建' },
  { value: 3, age: 3, label: '城堡' },
];
const KIND_FILTERS: readonly [KindFilter, string][] = [['all', '全部'], ['building', '建筑'], ['unit', '单位'], ['tech', '科技']];

function itemActions(item: EarlyUnlockItem): CeilingsAction[] {
  if (item.kind === 'tech') {
    return [
      ...(item.techTreeHref ? [{
        href: item.techTreeHref,
        label: '看文明科技树',
        title: `看文明科技树（${item.civZh}，核对${item.zh}的提前解锁位置）`,
        primary: true,
      }] : []),
      ...(item.techHref ? [{
        href: item.techHref,
        label: '科技详情',
        title: `科技详情（${item.zh}的效果与费用）`,
      }] : []),
    ];
  }
  const detailLabel = `${item.kind === 'unit' ? '单位' : '建筑'}详情`;
  const actions: CeilingsAction[] = [
    ...(item.simHref ? [{
      href: item.simHref,
      label: '提前时代满科模拟',
      title: `提前时代满科模拟（${item.civZh}，${item.zh}）`,
      primary: true,
    }] : []),
    {
      href: item.detailHref,
      label: detailLabel,
      title: `${detailLabel}（${item.zh}）`,
    },
  ];
  if (item.duelHref && item.opponentCivZh) {
    actions.push({
      href: item.duelHref,
      label: `单位单挑 PK（vs ${item.opponentCivZh}）`,
      title: `单位单挑 PK（${item.civZh} 对 ${item.opponentCivZh}）`,
      icon: 'swords',
    });
  }
  return actions;
}

function EarlyCard({ item }: { item: EarlyUnlockItem }) {
  const earlyLabel = AGE_SHORT_ZH[item.earlyAge as keyof typeof AGE_SHORT_ZH];
  const modeLabel = AGE_SHORT_ZH[item.modeAge as keyof typeof AGE_SHORT_ZH];
  const ahead = item.modeAge - item.earlyAge;
  const soleException = item.totalCivs - item.modeCount === 1;
  const hasDuel = Boolean(item.duelHref && item.opponentCivZh);
  const showNoDuelHint = item.kind !== 'tech' && !hasDuel;
  return (
    <li className="ceil-early-card" data-dash-return-scope={`early:${item.key}`}>
      <div className="ceil-early-head">
        <CeilingsEntityIcon kind={item.kind} pic={item.pic} zh={item.zh} />
        <div className="ceil-early-copy">
          <div className="ceil-early-titleline">
            <h3>{item.zh}</h3>
            <span className={`ceil-kind-badge ${item.kind}`}>{KIND_LABEL[item.kind]}</span>
          </div>
          <div className="ceil-early-civ">
            <CeilingsCivChip en={item.civ} />
          </div>
        </div>
        <span className="ceil-early-ahead">
          {soleException && <span className="sr-only">仅该文明</span>}
          <span>提前 <span className="num nw">{ahead}</span> 时代</span>
        </span>
      </div>
      <dl className="ceil-early-ages">
        <div className="ceil-early-age-item">
          <dt>实际解锁</dt>
          <dd className="ceil-early-age-actual nw">{earlyLabel}</dd>
        </div>
        <div className="ceil-early-age-item">
          <dt>常规解锁</dt>
          <dd className="ceil-early-age-mode nw">{modeLabel}</dd>
        </div>
        <div className="ceil-early-age-item">
          <dt>多数 / 可用文明</dt>
          <dd className="ceil-early-age-ratio num nw">{item.modeCount} / {item.totalCivs}</dd>
        </div>
      </dl>
      <div className="ceil-early-foot">
        <CeilingsActionBar actions={itemActions(item)} />
        {showNoDuelHint && <p className="ceil-early-no-duel">无合适单挑对照</p>}
      </div>
    </li>
  );
}

export default function CeilingsEarlySection({
  items,
  ageFilter,
  kindFilter,
  onAgeFilterChange,
  onKindFilterChange,
  onResetFilters,
}: {
  items: readonly EarlyUnlockItem[];
  ageFilter: AgeFilter;
  kindFilter: KindFilter;
  onAgeFilterChange: (age: AgeFilter) => void;
  onKindFilterChange: (kind: KindFilter) => void;
  onResetFilters: () => void;
}) {
  const filtered = useMemo(
    () => items.filter((i) => (ageFilter === 'all' || i.earlyAge === ageFilter) && (kindFilter === 'all' || i.kind === kindFilter)),
    [items, ageFilter, kindFilter],
  );
  const ageCount = (age: AgeFilter) => (age === 'all' ? items.length : items.filter((i) => i.earlyAge === age).length);
  const kindCount = (kind: KindFilter) => (kind === 'all' ? items.length : items.filter((i) => i.kind === kind).length);
  const reset = () => {
    onResetFilters();
    window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>('[role="radiogroup"][aria-label="解锁时代"] [data-value="all"]');
      if (!target) return;
      target.focus({ preventScroll: true });
      ensureDashboardElementUnobscured(target);
    }, 80);
  };

  return (
    <SectionFrame
      id="thresholds-early"
      titleId="ceil-early-title"
      className="dash-topic ceil-topic ds-surface"
      headClassName="ceil-topic-head"
      kicker="EARLY UNLOCKS"
      title="早一时代解锁清单"
      desc={<>直接对比全 <span className="num nw">56 国</span>科技树与建筑解锁时代自动检出，看看哪些文明能抢先出兵、起楼或升科技。</>}
    >
      <div className="ceil-controls ds-inset ds-wrap">
        <DashboardAgeSegmented
          label="解锁时代"
          value={String(ageFilter)}
          options={AGE_FILTERS.map((f) => {
            const count = ageCount(f.value);
            return {
              value: String(f.value),
              age: f.age,
              label: <>{f.label} <span className="num nw">{count}</span></>,
              ariaLabel: `${f.label} ${count}`,
            };
          })}
          onChange={(v) => onAgeFilterChange(v === 'all' ? 'all' : (Number(v) as 1 | 2 | 3))}
        />
        <DashboardSegmented<KindFilter>
          label="类型"
          value={kindFilter}
          options={KIND_FILTERS.map(([value, label]) => ({ value, label: <>{label} <span className="num nw">{kindCount(value)}</span></> }))}
          onChange={onKindFilterChange}
        />
      </div>
      <div className="ceil-early-summary">
        <p className="ceil-early-hit" role="status" aria-atomic="true">
          <strong className="ceil-early-hit-count">
            命中 <span className="num nw">{filtered.length} / {items.length}</span> 项
          </strong>
          <span>同时符合时代和类型</span>
        </p>
        <p className="ceil-early-counts">
          <span className="ceil-early-count-lead">选项按全库 <span className="num nw">{items.length}</span> 项计数</span>
          <span className="num nw">{kindCount('building')} 建筑</span>
          <span className="num nw">{kindCount('unit')} 单位</span>
          <span className="num nw">{kindCount('tech')} 科技</span>
        </p>
        <p className="ceil-early-guide">
          通用词条显示常规时代，实际解锁位置请查文明科技树。常规时代取全部可用文明中最常见的解锁时代，并列第一时不收录。
        </p>
      </div>
      {filtered.length > 0 ? (
        <ul className="ceil-early-grid">{filtered.map((item) => <EarlyCard key={item.key} item={item} />)}</ul>
      ) : (
        <CeilingsEmptyState icon="filter" title="当前筛选暂无提前解锁条目" actions={<button type="button" className="btn btn-secondary" onClick={reset}>重置筛选</button>}>
          请切换解锁时代或类型查看其他结果。
        </CeilingsEmptyState>
      )}
    </SectionFrame>
  );
}
