import { Link } from 'react-router-dom';
import { ballisticsBoundary, catalogAccuracyAssumesHit, catalogAccuracyFeedsExpectedHit, type CatalogTech } from '../../../domain/accuracyBoundary';
import { ballisticsScope } from '../../../domain/ballistics';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import './unit-notes-traits.css';

type AccuracyReading = Pick<Unit, 'id' | 'rng' | 'acc' | 'atks'>;

export function AccuracyBoundaryNote({ unit, techs }: { unit: AccuracyReading; techs: readonly CatalogTech[] }) {
  if (!catalogAccuracyFeedsExpectedHit(unit)) return null;
  const known = Number.isFinite(unit.acc) && unit.acc >= 0 && unit.acc <= 100;
  const assumesHit = known && catalogAccuracyAssumesHit(unit);
  const ballisticsApplicable = ballisticsScope(unit.id) === 'normal';
  const facts = ballisticsApplicable ? ballisticsBoundary(techs) : null;

  return (
    <div className="ud-trait-row" data-trait="accuracy" data-accuracy="panel">
      <span className="ud-trait-label ds-row-sm ds-field-label">
        <Icon name="crosshair" />
        准确度
      </span>
      <div className="ud-trait-main">
        <strong className="ud-trait-val">
          {known ? (
            <span className="num nw" data-accuracy="percent">
              {unit.acc}%
            </span>
          ) : (
            <span data-accuracy="percent">待确认</span>
          )}
        </strong>
        {unit.id === 331 && <span className="ud-trait-sub ds-muted-sm">（打包记录）</span>}
        {ballisticsApplicable ? (
          facts?.found ? (
            <Link className="ud-trait-link" to={'/tech/' + facts.id} data-accuracy="ballistics" data-ballistics-applicable="true">
              <span className="ud-trait-link-pill">
                受弹道学影响
                <Icon name="chevron-right" />
              </span>
            </Link>
          ) : (
            <span className="ud-trait-pill is-link" data-accuracy="ballistics" data-ballistics-applicable="true">
              受弹道学影响
            </span>
          )
        ) : (
          <span className="ud-trait-pill is-neutral" data-accuracy="ballistics" data-ballistics-applicable="false">
            不受大学弹道学影响
          </span>
        )}
      </div>
      {!known && (
        <p className="ud-trait-note" data-accuracy="invalid-note">
          目录准确度待确认。
        </p>
      )}
      {assumesHit && (
        <p className="ud-trait-note" data-accuracy="zero-clarification">
          目录 <span className="num nw">0%</span> 不表示打不中，主弹照常命中主目标。
        </p>
      )}
    </div>
  );
}
