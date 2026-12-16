import type { MouseEvent as ReactMouseEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import { AGE_ZH } from '../../../domain/ratings';
import type { Tech } from '../../../domain/types';
import { CostView, TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { techUniqueCivCount } from '../logic/techCatalog';
import { techCivLabel, techReleaseLabel } from './techQuery';

interface TechCatalogResultsProps {
  items: readonly Tech[];
  core: Core;
  view: 'grid' | 'compact';
  selectedId: string | null;
  previewOpen: boolean;
  returnTargetId: string | null;
  onOpenDetail: (id: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onPreview: (id: string, fromKeyboard: boolean) => void;
}

export default function TechCatalogResults({
  items,
  core,
  view,
  selectedId,
  previewOpen,
  returnTargetId,
  onOpenDetail,
  onPreview,
}: TechCatalogResultsProps) {
  return (
    <div id="tgrid" data-view={view} data-count={items.length}>
      {view === 'compact' && (
        <div className="tech-head" aria-hidden="true">
          <span>科技</span>
          <span>主研究建筑 / 时代</span>
          <span>费用 / 时长</span>
          <span>文明 / 首发</span>
          <span>速览</span>
        </div>
      )}
      {items.map((t) => {
        const id = String(t.id);
        const isSelected = selectedId === id;
        const isPreviewing = previewOpen && isSelected;
        const isReturn = returnTargetId === id;
        const buildingName = core.buildingById[t.b]?.zh ?? t.bz;
        const civ = techCivLabel(t);
        const release = techReleaseLabel(t);
        const civCount = techUniqueCivCount(t);
        const detailHref = `/tech/${t.id}`;
        const statusText = isReturn && !isPreviewing ? '刚看过' : isSelected ? '已选中' : null;
        const ariaParts = [`速览${t.zh} ${t.en}`];
        if (isSelected) ariaParts.push('已选中');
        if (isReturn && !isPreviewing) ariaParts.push('刚看过');

        const nameLink = (
          <Link
            className="ec-name-link tech-name-link"
            to={detailHref}
            onClick={(event) => onOpenDetail(id, detailHref, event)}
          >
            <span className="tech-zh">{t.zh}</span>
            <span className="tech-en" lang="en">
              {t.en}
            </span>
          </Link>
        );

        const previewBtn = (
          <button
            type="button"
            className="ec-preview-trigger tech-preview-btn"
            aria-label={ariaParts.join(' ')}
            aria-controls="tech-preview"
            aria-pressed={isSelected}
            aria-expanded={isPreviewing}
            onClick={(event) => onPreview(id, event.detail === 0)}
          >
            <Icon name={isSelected ? 'check' : 'eye'} />
            <span>{isSelected ? '已选中' : '速览'}</span>
          </button>
        );

        const cardCls = `ec-item ${view === 'grid' ? 'tech-card' : 'tech-row'}${isSelected ? ' is-selected' : ''}${isReturn ? ' is-return-target' : ''}`;

        if (view === 'grid') {
          return (
            <article key={id} className={cardCls} data-tech-id={t.id}>
              <div className="tech-card-head">
                <TechIcon t={t} />
                {nameLink}
                {previewBtn}
              </div>
              <div className="tech-card-meta">
                <span>{buildingName}</span>
                <span className="nw">{AGE_ZH[t.age] ?? ''}</span>
                <span className="num nw">{`${t.rt} 秒`}</span>
                <span className="num nw">{`${civCount} 文明`}</span>
                {statusText && statusText !== '已选中' && <span className="ec-item-status">{statusText}</span>}
              </div>
              {(civ || release) && (
                <div className="tech-card-tags">
                  {civ && <span className="tech-card-tag">{civ}</span>}
                  {release && <span className="tech-card-tag nw">{release}</span>}
                </div>
              )}
              <div className="tech-card-cost">
                <span className="tech-cost-label">费用</span>
                <CostView c={t.cost} />
              </div>
            </article>
          );
        }

        return (
          <article key={id} className={cardCls} data-tech-id={t.id} data-unique={civ ? 'true' : 'false'}>
            <div className="tech-id">
              <TechIcon t={t} />
              {nameLink}
              {statusText && statusText !== '已选中' && <span className="ec-item-status">{statusText}</span>}
            </div>
            <div className="tech-pair">
              <span className="tech-bz">{buildingName}</span>
              <span className="tech-age nw">{AGE_ZH[t.age] ?? ''}</span>
            </div>
            <div className="tech-cost">
              <CostView c={t.cost} />
              <span className="tech-rt num nw">{`${t.rt} 秒`}</span>
            </div>
            <div className="tech-tail">
              <span className="tech-civ">{civ || `${civCount} 文明`}</span>
              {release && <span className="tech-release nw">{release}</span>}
            </div>
            <div className="tech-row-action">{previewBtn}</div>
          </article>
        );
      })}
    </div>
  );
}
