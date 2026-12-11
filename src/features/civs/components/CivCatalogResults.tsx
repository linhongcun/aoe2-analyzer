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
  detailOpen: boolean;
  detailEn: string | null;
  listReturnTargetEn: string | null;
  detailPath: (en: string) => string;
  onOpenDetail: (en: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onPreview: (en: string) => void;
  onReset: () => void;
}

export default function CivCatalogResults({
  civs,
  view,
  detailOpen,
  detailEn,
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
    <div id="grid" data-view={view}>
      {civs.map((civ) => {
        const previewing = detailOpen && detailEn === civ.en;
        const cardClass = `card${listReturnTargetEn === civ.en ? ' is-return-target' : ''}${previewing ? ' is-previewing' : ''}`;
        const detailLink = (
          <Link className="civ-card-link" to={detailPath(civ.en)} onClick={(event) => onOpenDetail(civ.en, event)}>
            <CivIcon c={civ} alt="" />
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
            aria-pressed={previewing}
            onClick={() => onPreview(civ.en)}
          >
            <Icon name="eye" />
            <span>速览</span>
          </button>
        );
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
                {detailLink}
                {uniqueBlock}
                {previewButton}
              </>
            )}
          </article>
        );
      })}
    </div>
  );
}
