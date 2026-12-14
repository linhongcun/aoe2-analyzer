/** issue 1795：区块三早一时代解锁清单（静态分包安全）。 */
import { useMemo } from 'react';
import type { EarlyKind, EarlyUnlockItem } from '../../../domain/dashboardCeilings';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { Icon } from '../../../shared/ui/Icon';
import { DashboardAgeSegmented, DashboardSegmented } from '../components/DashboardPrimitives';
import { CeilingsActionBar, CeilingsCivChip, CeilingsEmptyState, CeilingsEntityIcon, type CeilingsAction } from './CeilingsShared';

type AgeFilter = 'all' | 1 | 2 | 3;
type KindFilter = 'all' | EarlyKind;
const KIND_LABEL: Record<EarlyKind, string> = { building: '建筑', unit: '单位', tech: '科技' };

function itemActions(item: EarlyUnlockItem): CeilingsAction[] {
  if (item.kind === 'tech') {
    return [
      ...(item.techTreeHref ? [{ href: item.techTreeHref, label: '看文明科技树', primary: true }] : []),
      ...(item.techHref ? [{ href: item.techHref, label: '科技详情' }] : []),
    ];
  }
  const entity = item.kind === 'unit' ? '单位' : '建筑';
  const actions: CeilingsAction[] = [
    ...(item.simHref ? [{ href: item.simHref, label: '提前时代满科模拟', primary: true, title: `提前时代满科模拟（${item.civZh}）` }] : []),
    { href: item.detailHref, label: `${entity}详情` },
  ];
  if (item.duelHref && item.opponentCivZh) {
    actions.push({
      href: item.duelHref,
      label: `1v1 单挑 PK（vs ${item.opponentCivZh}）`,
      title: `1v1 单挑 PK（${item.civZh} 对 ${item.opponentCivZh}）`,
      icon: 'swords',
    });
  }
  return actions;
}

function EarlyCard({ item }: { item: EarlyUnlockItem }) {
  return (
    <li className="ceil-early-card ds-grid" data-dash-return-scope={`early:${item.key}`}>
      <div className="ceil-early-head ds-row">
        <CeilingsEntityIcon kind={item.kind} pic={item.pic} zh={item.zh} />
        <div className="ceil-row-copy">
          <div className="ceil-row-titleline ds-row-wrap">
            <h3>{item.zh}</h3>
            <span className={`ceil-kind-badge ${item.kind}`}>{KIND_LABEL[item.kind]}</span>
          </div>
          <div className="ceil-leaders-line ds-row-wrap">
            <CeilingsCivChip en={item.civ} />
            <span className="ceil-badge solo">
              提前 <span className="num nw">{item.modeAge - item.earlyAge}</span> 时代
            </span>
          </div>
        </div>
      </div>
      <dl className="ceil-early-ages ds-grid-2-sm">
        <div>
          <dt>{item.civZh}解锁</dt>
          <dd className="num nw">{AGE_SHORT_ZH[item.earlyAge as keyof typeof AGE_SHORT_ZH]}</dd>
        </div>
        <div>
          <dt>多数文明解锁</dt>
          <dd className="num nw">{AGE_SHORT_ZH[item.modeAge as keyof typeof AGE_SHORT_ZH]}</dd>
        </div>
        <div>
          <dt>多数 / 可用文明</dt>
          <dd className="num nw">
            {item.modeCount} / {item.totalCivs}
          </dd>
        </div>
      </dl>
      <p className="ceil-early-note ds-muted-xs">
        通用词条显示常规时代，提前解锁请查文明科技树。
        {item.kind !== 'tech' && !item.duelHref
          ? '没有合适的单挑对照。'
          : item.kind === 'tech'
            ? '点「看文明科技树」可核对提前解锁位置。'
            : '按全部可用文明中多数派的解锁时代判定。'}
      </p>
      <CeilingsActionBar actions={itemActions(item)} />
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
    () => items.filter((item) => (ageFilter === 'all' || item.earlyAge === ageFilter) && (kindFilter === 'all' || item.kind === kindFilter)),
    [items, ageFilter, kindFilter],
  );
  const ageCount = (age: AgeFilter) => (age === 'all' ? items.length : items.filter((item) => item.earlyAge === age).length);
  const kindCount = (kind: KindFilter) => (kind === 'all' ? items.length : items.filter((item) => item.kind === kind).length);
  const reset = () => {
    onResetFilters();
    window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>('[role="radiogroup"][aria-label="解锁时代"] [data-value="all"]');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, 80);
  };

  return (
    <section id="thresholds-early" className="dash-topic ceil-topic ds-surface" aria-labelledby="ceil-early-title">
      <header className="ceil-topic-head ds-grid-sm">
        <p className="ds-kicker">
          <Icon name="database" />
          EARLY UNLOCKS
        </p>
        <div className="ceil-topic-titlerow">
          <h2 id="ceil-early-title">早一时代解锁清单</h2>
          <p>直接对比全 56 国科技树与建筑解锁时代自动检出，看看哪些文明能抢先出兵、起楼或升科技。</p>
        </div>
      </header>
      <div className="ceil-controls ds-inset ds-wrap">
        <DashboardAgeSegmented
          label="解锁时代"
          value={String(ageFilter)}
          options={[
            {
              value: 'all',
              label: (
                <>
                  全部 <span className="num nw">{ageCount('all')}</span>
                </>
              ),
              ariaLabel: `全部 ${ageCount('all')}`,
            },
            {
              value: '1',
              age: 1,
              label: (
                <>
                  黑暗 <span className="num nw">{ageCount(1)}</span>
                </>
              ),
              ariaLabel: `黑暗 ${ageCount(1)}`,
            },
            {
              value: '2',
              age: 2,
              label: (
                <>
                  封建 <span className="num nw">{ageCount(2)}</span>
                </>
              ),
              ariaLabel: `封建 ${ageCount(2)}`,
            },
            {
              value: '3',
              age: 3,
              label: (
                <>
                  城堡 <span className="num nw">{ageCount(3)}</span>
                </>
              ),
              ariaLabel: `城堡 ${ageCount(3)}`,
            },
          ]}
          onChange={(v) => onAgeFilterChange(v === 'all' ? 'all' : (Number(v) as 1 | 2 | 3))}
        />
        <DashboardSegmented<KindFilter>
          label="类型"
          value={kindFilter}
          options={[
            {
              value: 'all',
              label: (
                <>
                  全部 <span className="num nw">{kindCount('all')}</span>
                </>
              ),
            },
            {
              value: 'building',
              label: (
                <>
                  建筑 <span className="num nw">{kindCount('building')}</span>
                </>
              ),
            },
            {
              value: 'unit',
              label: (
                <>
                  单位 <span className="num nw">{kindCount('unit')}</span>
                </>
              ),
            },
            {
              value: 'tech',
              label: (
                <>
                  科技 <span className="num nw">{kindCount('tech')}</span>
                </>
              ),
            },
          ]}
          onChange={onKindFilterChange}
        />
      </div>
      <p className="ceil-list-note ds-muted-xs" role="status">
        选项数字按全库计算。下方只列同时符合两个条件的条目。命中 <span className="num nw">{filtered.length}</span> /{' '}
        <span className="num nw">{items.length}</span> 项；全库：
        <span className="num nw">{kindCount('building')}</span> 建筑 / <span className="num nw">{kindCount('unit')}</span> 单位 /{' '}
        <span className="num nw">{kindCount('tech')}</span> 科技。通用词条显示常规时代，提前解锁请查文明科技树。
      </p>
      {filtered.length > 0 ? (
        <ul className="ceil-early-grid">
          {filtered.map((item) => (
            <EarlyCard key={item.key} item={item} />
          ))}
        </ul>
      ) : (
        <CeilingsEmptyState
          icon="filter"
          title="当前筛选暂无提前解锁条目"
          actions={
            <button type="button" className="btn btn-secondary" onClick={reset}>
              重置筛选
            </button>
          }
        >
          请切换解锁时代或类型查看其他结果。
        </CeilingsEmptyState>
      )}
    </section>
  );
}
