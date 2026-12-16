import type { MouseEvent as ReactMouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { buildingIdentityMark } from '../../../domain/buildingDetailView';
import { BUILDING_TYPE_ZH } from '../../../domain/buildings';
import { DLCS } from '../../../domain/dlc';
import { formatHp } from '../../../domain/hpFormat';
import { AGE_ZH } from '../../../domain/ratings';
import { BuildingIcon, CostView } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { BuildingCatalogEntry } from '../logic/buildingCatalog';

function visibleCostCount(cost: BuildingCatalogEntry['b']['cost']): number {
  return Object.values(cost).filter(Boolean).length;
}

function buildingCardFlags(entry: BuildingCatalogEntry): string {
  const { b } = entry;
  const bits: string[] = [];
  const mark = buildingIdentityMark(b.id);
  if (mark) bits.push(mark);
  if (b.dlc != null && b.dlc !== 0) {
    const name = DLCS[b.dlc]?.zh;
    if (name && name !== '国王时代') bits.push(name);
  }
  return bits.join(' · ');
}

interface BuildingCatalogResultsProps {
  items: readonly BuildingCatalogEntry[];
  view: 'grid' | 'compact';
  selectedId: string | null;
  previewOpen: boolean;
  returnTargetId: string | null;
  onOpenDetail: (id: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onPreview: (id: string, fromKeyboard: boolean) => void;
}

export default function BuildingCatalogResults({
  items,
  view,
  selectedId,
  previewOpen,
  returnTargetId,
  onOpenDetail,
  onPreview,
}: BuildingCatalogResultsProps) {
  return (
    <div id="bgrid" data-view={view} data-count={items.length}>
      {view === 'compact' && (
        <div className="b-head" aria-hidden="true">
          <span>建筑</span>
          <span>类型 / 时代</span>
          <span>基础造价</span>
          <span>工期 / 生命</span>
          <span>生产 / 研究</span>
          <span>速览</span>
        </div>
      )}
      {items.map((entry) => {
        const { b, id, prodUnits, researchTechs } = entry;
        const isSelected = selectedId === id;
        const isPreviewing = previewOpen && isSelected;
        const isReturn = returnTargetId === id;
        const flags = buildingCardFlags(entry);
        const costItems = visibleCostCount(b.cost);
        const detailHref = `/building/${b.id}`;
        const statusText = isReturn && !isPreviewing ? '刚看过' : isSelected ? '已选中' : null;
        const ariaParts = [`速览${b.zh} ${b.en}`];
        if (isSelected) ariaParts.push('已选中');
        if (isReturn && !isPreviewing) ariaParts.push('刚看过');

        const nameLink = (
          <Link
            className="ec-name-link b-name-link"
            to={detailHref}
            onClick={(event) => onOpenDetail(id, detailHref, event)}
          >
            <span className="b-zh">{b.zh}</span>
            <span className="b-en ds-muted-sm" lang="en">
              {b.en}
            </span>
          </Link>
        );

        const previewBtn = (
          <button
            type="button"
            className="ec-preview-trigger b-preview-btn"
            aria-label={ariaParts.join(' ')}
            aria-controls="building-preview"
            aria-pressed={isSelected}
            aria-expanded={isPreviewing}
            onClick={(event) => onPreview(id, event.detail === 0)}
          >
            <Icon name={isSelected ? 'check' : 'eye'} />
            <span>{isSelected ? '已选中' : '速览'}</span>
          </button>
        );

        const cardCls = `ec-item ${view === 'grid' ? 'card b-card' : 'b-row'}${isSelected ? ' is-selected' : ''}${isReturn ? ' is-return-target' : ''}`;

        if (view === 'compact') {
          return (
            <article key={id} className={cardCls} data-building-id={b.id} data-cost-items={costItems}>
              <div className="b-row-id ds-row">
                <BuildingIcon b={b} />
                {nameLink}
                {statusText && statusText !== '已选中' && <span className="ec-item-status">{statusText}</span>}
              </div>
              <div className="b-row-meta">
                <span className="b-type-tag">{BUILDING_TYPE_ZH[b.type]}</span>
                <span className="nw">{AGE_ZH[b.age] ?? ''}</span>
                {flags && <span className="b-row-flags ds-muted-sm">{flags}</span>}
              </div>
              <div className="b-row-cost ds-wrap">
                <CostView c={b.cost} />
              </div>
              <div className="b-row-stats">
                <span className="num nw">
                  <span className="b-row-stat-label">工期 </span>
                  {`${b.bt} 秒`}
                </span>
                <span className="num nw">{`生命 ${formatHp(b.hp)}`}</span>
              </div>
              <div className="b-row-roster">
                <span className="num nw">{`生产 ${prodUnits.length}`}</span>
                <span className="num nw">{`研究 ${researchTechs.length}`}</span>
              </div>
              <div className="b-row-action">{previewBtn}</div>
            </article>
          );
        }

        return (
          <article key={id} className={cardCls} data-building-id={b.id}>
            <div className="b-card-head">
              <BuildingIcon b={b} />
              {nameLink}
              {previewBtn}
            </div>
            <div className="b-meta ds-row-wrap ds-text2-sm">
              <span className="b-type-tag">{BUILDING_TYPE_ZH[b.type]}</span>
              <span className="nw">{AGE_ZH[b.age] ?? ''}</span>
              {flags && <span className="b-flags ds-muted-sm">{flags}</span>}
              {statusText && statusText !== '已选中' && <span className="ec-item-status">{statusText}</span>}
            </div>
            <div className="b-cost ds-wrap">
              <span className="b-cost-label">造价</span>
              <CostView c={b.cost} />
            </div>
            <div className="b-card-metrics">
              <span className="num nw">{`工期 ${b.bt} 秒`}</span>
              <span className="num nw">{`生命 ${formatHp(b.hp)}`}</span>
              <span className="num nw">{`生产 ${prodUnits.length}`}</span>
              <span className="num nw">{`研究 ${researchTechs.length}`}</span>
            </div>
          </article>
        );
      })}
    </div>
  );
}
