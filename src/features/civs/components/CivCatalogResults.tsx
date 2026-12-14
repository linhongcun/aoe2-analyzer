import type { MouseEvent as ReactMouseEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Civ } from '../../../domain/types';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { supplementalCivTypes, typeLabel, uniqueUnitLabel } from '../logic/browse';
import { UniqueUnitText } from './uniqueUnitText';

interface CivCatalogResultsProps {
  civs: Civ[];
  view: 'grid' | 'compact';
  selectedEn: string | null;
  previewOpen: boolean;
  listReturnTargetEn: string | null;
  detailPath: (en: string) => string;
  onOpenDetail: (en: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onPreview: (en: string, fromKeyboard: boolean) => void;
  onReset: () => void;
}

export default function CivCatalogResults({
  civs,
  view,
  selectedEn,
  previewOpen,
  listReturnTargetEn,
  detailPath,
  onOpenDetail,
  onPreview,
  onReset,
}: CivCatalogResultsProps) {
  if (!civs.length) {
    return (
      <div className="civ-empty" data-testid="civ-empty">
        <strong>没有符合当前条件的文明</strong>
        <p>试试其他名称，或清空筛选查看全部文明。</p>
        <button type="button" className="civ-empty-reset" onClick={onReset}>
          清空筛选
        </button>
      </div>
    );
  }

  return (
    <div id="grid" data-view={view} data-count={civs.length}>
      {civs.map((civ) => {
        const isSelected = selectedEn === civ.en;
        const previewing = previewOpen && isSelected;
        const isReturn = listReturnTargetEn === civ.en;
        const cardClass = `card${isReturn ? ' is-return-target' : ''}${isSelected ? ' is-selected' : ''}${previewing ? ' is-previewing' : ''}`;
        const crest = (
          <span className="civ-crest" aria-hidden="true">
            <CivIcon c={civ} alt="" />
          </span>
        );
        const detailLink = (
          <Link className="civ-card-link" to={detailPath(civ.en)} onClick={(event) => onOpenDetail(civ.en, event)}>
            <span className="civ-names">
              <span className="civ-zh">{civ.zh}</span> <small className="civ-en ds-muted-sm">{civ.en}</small>
            </span>
          </Link>
        );
        const previewButton = (
          <button
            type="button"
            className="civ-preview-btn"
            aria-label={`速览 ${civ.zh} ${civ.en}`}
            aria-controls="civ-preview"
            aria-pressed={isSelected}
            aria-expanded={previewing}
            onClick={(event) => onPreview(civ.en, event.detail === 0)}
          >
            <span className="civ-preview-pill">
              <Icon name="eye" />
              <span>速览</span>
            </span>
          </button>
        );
        const returnBadge =
          isReturn && !previewing ? (
            <span className="civ-return-badge" data-testid="civ-return-badge">
              <Icon name="check" />
              <span>刚查看</span>
            </span>
          ) : null;
        const uniqueBlock = (
          <span className="civ-unique">
            <span className="civ-unique-label">
              <Icon name="swords" />
              独特单位
            </span>
            <span className="civ-uu" data-testid="civ-unique">
              <UniqueUnitText label={uniqueUnitLabel(civ.uu)} />
            </span>
          </span>
        );

        const supplementalTypes = view === 'grid' ? supplementalCivTypes(civ) : [];

        return (
          <article key={civ.en} className={cardClass} data-civ={civ.en} data-ty={civ.ty[0]}>
            {view === 'grid' ? (
              <>
                <div className="civ-card-identity">
                  <div className="civ-card-top">
                    {crest}
                    {detailLink}
                    {previewButton}
                  </div>
                  <div className="civ-identity-meta">
                    <span className="civ-type">{civ.desc}</span>
                    {supplementalTypes.length > 0 && (
                      <span className="civ-type-badges">
                        {supplementalTypes.map((type) => (
                          <span className="civ-type-badge" key={type}>
                            {typeLabel(type)}
                          </span>
                        ))}
                      </span>
                    )}
                    {returnBadge}
                  </div>
                </div>
                <div className="civ-card-playstyle">
                  <span className="civ-bonus-preview">
                    <NumWrappedText text={civ.bon[0] ?? ''} />
                  </span>
                  {uniqueBlock}
                </div>
              </>
            ) : (
              <>
                {crest}
                {detailLink}
                <span className="civ-type">{civ.desc}</span>
                {uniqueBlock}
                {returnBadge}
                {previewButton}
              </>
            )}
          </article>
        );
      })}
    </div>
  );
}
