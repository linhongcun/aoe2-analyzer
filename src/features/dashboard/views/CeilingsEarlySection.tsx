/** issue 1795：区块三早一时代解锁清单（静态分包安全）。 */
import { useMemo, useState } from 'react';
import type { EarlyKind, EarlyUnlockItem } from '../../../domain/dashboardCeilings';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { Icon } from '../../../shared/ui/Icon';
import { DashboardSegmented } from '../components/DashboardPrimitives';
import { CeilingsActionBar, CeilingsCivChip, CeilingsEmptyState, CeilingsEntityIcon, type CeilingsAction } from './CeilingsShared';

type AgeFilter = 'all' | 1 | 2 | 3;
type KindFilter = 'all' | EarlyKind;
const KIND_LABEL: Record<EarlyKind, string> = { building: '建筑', unit: '单位', tech: '科技' };

function itemActions(item: EarlyUnlockItem): CeilingsAction[] {
  if (item.kind === 'tech') {
    return [
      ...(item.techTreeHref ? [{ href: item.techTreeHref, label: '文明科技树验证', primary: true }] : []),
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
    <li className="ceil-early-card">
      <div className="ceil-early-head">
        <CeilingsEntityIcon kind={item.kind} pic={item.pic} zh={item.zh} />
        <div className="ceil-row-copy">
          <div className="ceil-row-titleline">
            <h3>{item.zh}</h3>
            <span className={`ceil-kind-badge ${item.kind}`}>{KIND_LABEL[item.kind]}</span>
          </div>
          <div className="ceil-leaders-line">
            <CeilingsCivChip en={item.civ} />
            <span className="ceil-badge solo">
              提前 <span className="num nw">{item.modeAge - item.earlyAge}</span> 时代
            </span>
          </div>
        </div>
      </div>
      <dl className="ceil-early-ages">
        <div>
          <dt>{item.civZh}解锁</dt>
          <dd className="num nw">{AGE_SHORT_ZH[item.earlyAge as keyof typeof AGE_SHORT_ZH]}</dd>
        </div>
        <div>
          <dt>标准时代</dt>
          <dd className="num nw">{AGE_SHORT_ZH[item.modeAge as keyof typeof AGE_SHORT_ZH]}</dd>
        </div>
        <div>
          <dt>众数占比</dt>
          <dd className="num nw">
            {item.modeCount} / {item.totalCivs}
          </dd>
        </div>
      </dl>
      <p className="ceil-early-note">
        目录基础时代为{AGE_SHORT_ZH[item.catalogAge as keyof typeof AGE_SHORT_ZH] ?? item.catalogAge}；
        {item.kind === 'tech' ? '科技详情页头展示通用目录时代，具体提前时代请于文明科技树核验。' : '科技树节点与建筑可用时代经全文明严格唯一众数自动判定。'}
      </p>
      <CeilingsActionBar actions={itemActions(item)} />
    </li>
  );
}

export default function CeilingsEarlySection({ items }: { items: readonly EarlyUnlockItem[] }) {
  const [ageFilter, setAgeFilter] = useState<AgeFilter>('all');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const filtered = useMemo(
    () => items.filter((item) => (ageFilter === 'all' || item.earlyAge === ageFilter) && (kindFilter === 'all' || item.kind === kindFilter)),
    [items, ageFilter, kindFilter],
  );
  const ageCount = (age: AgeFilter) => (age === 'all' ? items.length : items.filter((item) => item.earlyAge === age).length);
  const kindCount = (kind: KindFilter) => (kind === 'all' ? items.length : items.filter((item) => item.kind === kind).length);
  const reset = () => {
    setAgeFilter('all');
    setKindFilter('all');
  };

  return (
    <section id="thresholds-early" className="dash-topic ceil-topic" aria-labelledby="ceil-early-title">
      <header className="ceil-topic-head">
        <p className="ds-kicker">
          <Icon name="database" />
          EARLY UNLOCKS
        </p>
        <div className="ceil-topic-titlerow">
          <h2 id="ceil-early-title">早一时代解锁清单</h2>
          <p>从全文明科技树点亮节点与建筑可用时代自动检出，不设硬编码名单。</p>
        </div>
      </header>
      <div className="ceil-controls">
        <DashboardSegmented<AgeFilter>
          label="提前时代"
          value={ageFilter}
          options={[
            {
              value: 'all',
              label: (
                <>
                  全部 <span className="num nw">{ageCount('all')}</span>
                </>
              ),
            },
            {
              value: 1,
              label: (
                <>
                  黑暗 <span className="num nw">{ageCount(1)}</span>
                </>
              ),
            },
            {
              value: 2,
              label: (
                <>
                  封建 <span className="num nw">{ageCount(2)}</span>
                </>
              ),
            },
            {
              value: 3,
              label: (
                <>
                  城堡 <span className="num nw">{ageCount(3)}</span>
                </>
              ),
            },
          ]}
          onChange={setAgeFilter}
        />
        <DashboardSegmented<KindFilter>
          label="类别"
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
          onChange={setKindFilter}
        />
      </div>
      <p className="ceil-list-note">
        共 <span className="num nw">{items.length}</span> 项：<span className="num nw">{kindCount('building')}</span> 建筑 /{' '}
        <span className="num nw">{kindCount('unit')}</span> 单位 / <span className="num nw">{kindCount('tech')}</span> 科技。科技详情链接不携带时代参数。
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
          title="当前组合暂无早解锁条目"
          actions={
            <button type="button" className="btn btn-secondary" onClick={reset}>
              重置筛选
            </button>
          }
        >
          请切换提前时代或类别查看其他确定性结果。
        </CeilingsEmptyState>
      )}
    </section>
  );
}
