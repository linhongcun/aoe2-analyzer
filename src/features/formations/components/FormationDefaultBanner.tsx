import type { FormationBatchEvaluation, FormationCatalog } from '../../../domain/civFormations';
import type { FormationSteadyQuery } from '../../../domain/formationSteadyRoute';
import { UnitIcon } from '../../../shared/ui/art';
import { fmtInt } from '../logic/formationQueryParams';

function describeDefaultScope(age: 2 | 3 | 4, steadyQuery: FormationSteadyQuery): string {
  if (age === 2) return '封建时代';
  if (age === 3) return '城堡时代';
  if (steadyQuery.kind !== 'valid') return '200 人口稳态';
  const v = steadyQuery.values;
  let modeText: string;
  if (v.mode === 'split') modeText = `农军 ${fmtInt(v.splitVillagerPop)} 村民`;
  else if (v.mode === 'bldg') modeText = '按建筑座数';
  else if (v.paceMinutes === 4.5) modeText = '稳健 4.5 分';
  else if (v.paceMinutes === 2) modeText = '激战 2.0 分';
  else modeText = '常规 3.0 分';
  return `200 人口稳态 · ${modeText}${v.closeFarmReseed ? ' · 含补种' : ''}`;
}

/** 裸 /formations 或裸 ?age=2/3/4 默认展示法兰克代表阵容时的轻提示条（issue 2615）。 */
export function FormationDefaultBanner({
  civZh,
  age,
  evaluation,
  catalog,
  steadyQuery,
}: {
  readonly civZh: string;
  readonly age: 2 | 3 | 4;
  readonly evaluation: FormationBatchEvaluation;
  readonly catalog: FormationCatalog;
  readonly steadyQuery: FormationSteadyQuery;
}) {
  const rows = evaluation.rows ?? [];
  const scopeText = describeDefaultScope(age, steadyQuery);

  return (
    <aside className="fm-default-banner ds-row-wrap-between" role="note" data-testid="fm-default-example-banner">
      <div className="fm-default-banner-lead ds-row-wrap">
        <span className="fm-pill ds-pill fm-default-banner-badge">默认示例</span>
        <span className="fm-default-banner-scope">
          {civZh} · {scopeText}
        </span>
      </div>
      {rows.length > 0 && (
        <div className="fm-default-banner-roster ds-row-wrap">
          {rows.map((row) => {
            const unit = catalog.core.unitById[row.unitId];
            return (
              <span key={row.unitId} className="fm-default-banner-unit">
                {unit && <UnitIcon u={unit} />}
                <span>{row.unitZh}</span>
                <span className="num nw">×{fmtInt(row.qty)}</span>
              </span>
            );
          })}
          <span className="fm-default-banner-total num nw">共 {fmtInt(evaluation.totalQty)} 名</span>
        </div>
      )}
    </aside>
  );
}
