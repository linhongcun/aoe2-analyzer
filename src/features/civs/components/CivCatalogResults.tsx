import type { Civ } from '../../../domain/types';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { typeLabel, uniqueUnitLabel } from '../logic/browse';
import { UniqueUnitText } from './uniqueUnitText';

interface CivCatalogResultsProps {
  civs: Civ[];
  view: 'grid' | 'compact';
  detailOpen: boolean;
  detailEn: string | null;
  listReturnTargetEn: string | null;
  onOpen: (en: string) => void;
  onReset: () => void;
}

export default function CivCatalogResults({ civs, view, detailOpen, detailEn, listReturnTargetEn, onOpen, onReset }: CivCatalogResultsProps) {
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
      {civs.map((civ) => (
        <button
          key={civ.en}
          type="button"
          className={`card${listReturnTargetEn === civ.en ? ' is-return-target' : ''}`}
          data-civ={civ.en}
          aria-label={`${civ.zh} ${civ.en}`}
          aria-pressed={detailOpen && detailEn === civ.en}
          onClick={() => onOpen(civ.en)}
        >
          <span className="civ-card-head">
            <CivIcon c={civ} alt="" />
            <span className="civ-names">
              <span className="civ-zh">{civ.zh}</span>
              <small className="civ-en">{civ.en}</small>
            </span>
          </span>
          {view === 'grid' && (
            <>
              <span className="civ-type-badges">
                {civ.ty.slice(0, 2).map((type) => (
                  <span className="civ-type-badge" key={type}>
                    {typeLabel(type)}
                  </span>
                ))}
              </span>
              <span className="civ-type">{civ.desc}</span>
              <span className="civ-bonus-preview">
                <NumWrappedText text={civ.bon[0] ?? ''} />
              </span>
            </>
          )}
          <span className="civ-unique">
            <span className="civ-unique-label">
              <Icon name="swords" />
              独特单位
            </span>
            <span className="civ-uu" data-testid="civ-unique">
              {<UniqueUnitText label={uniqueUnitLabel(civ.uu)} />}
            </span>
          </span>
          <Icon name="chevron-right" className="civ-go" />
        </button>
      ))}
    </div>
  );
}
