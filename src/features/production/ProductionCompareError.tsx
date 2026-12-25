import { useMemo, useState } from 'react';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { useLocation, useNavigate } from 'react-router-dom';
import { PRODUCTION_MODE_LABELS, TRAIN_COMPARE_ENTRY } from '../../domain/productionMode';
import { CompareNumberText } from './ProductionResources';
import { readProductionDrafts } from './productionDrafts';
import { ProductionCrumbs, ProductionModeNav } from './ProductionModeNav';
import { buildProductionTargets } from './productionTargets';

export function ProductionCompareError({ errors }: { errors: string[] }) {
  const location = useLocation(),
    navigate = useNavigate();
  const [raw, setRaw] = useState(location.search);
  const targets = useMemo(
    () => buildProductionTargets({ ctx: null, current: 'compare', search: location.search, drafts: readProductionDrafts() }),
    [location.search],
  );
  return (
    <section className="pane train-compare-page">
      <ToolPageHeader
        className="prod-head"
        title={PRODUCTION_MODE_LABELS.compare}
        top={<ProductionCrumbs crumb={PRODUCTION_MODE_LABELS.compare} legacyTarget={targets.legacy} />}
        subnav={<ProductionModeNav targets={targets} />}
      />
      <div role="alert">
        <p>对照链接无法完整恢复，未生成结果。</p>
        <ul>
          {errors.map((error) => (
            <li key={error}>
              <CompareNumberText text={error} />
            </li>
          ))}
        </ul>
      </div>
      <form
        className="train-compare-error-form ds-grid"
        onSubmit={(event) => {
          event.preventDefault();
          navigate({ pathname: '/production', search: raw.startsWith('?') ? raw : '?' + raw });
        }}
      >
        <label>
          原始对照参数
          <textarea aria-label="原始对照参数" value={raw} onChange={(event) => setRaw(event.target.value)} rows={4} />
        </label>
        <div className="train-compare-actions">
          <button className="btn btn-primary" type="submit">
            应用参数
          </button>
          <button className="btn btn-secondary" type="button" onClick={() => navigate(TRAIN_COMPARE_ENTRY)}>
            重置对照
          </button>
          <button className="btn btn-secondary" type="button" disabled>
            复制对照链接
          </button>
        </div>
      </form>
    </section>
  );
}
