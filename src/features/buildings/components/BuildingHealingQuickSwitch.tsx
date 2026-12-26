/** 13 座正治疗速率建筑速切条（issue 2626）：保留原始文明与时代，不把 pic=0 误判为空。 */
import { Link } from 'react-router-dom';
import { getGarrisonBuildingAge } from '../../../domain/garrisonGeneral';
import type { HealingContext } from '../../../domain/garrisonHealing';
import { AGE_ZH } from '../../../domain/ratings';
import { BuildingIcon } from '../../../shared/ui/art';

export const HEALING_QUICK_BUILDING_IDS = [
  109, 82, 104, 12, 87, 101, 79, 234, 235, 236, 1665, 1251, 1806,
] as const;

export function BuildingHealingQuickSwitch({
  ctx,
  currentBuildingId,
  civ,
  age,
}: {
  readonly ctx: HealingContext;
  readonly currentBuildingId: number;
  readonly civ: string | null;
  readonly age: number | null;
}) {
  return (
    <section className="healing-quick-switch" aria-labelledby="healing-quick-title" data-testid="healing-quick-switch">
      <div className="healing-quick-head">
        <h3 id="healing-quick-title">切至其他可回血建筑</h3>
        <p className="healing-note">沿用文明与时代。若条件不符，到目标建筑再调整。</p>
      </div>
      <nav aria-label="可回血建筑速切" className="healing-quick-grid">
        {HEALING_QUICK_BUILDING_IDS.map((id) => {
          const building = ctx.core.buildingById[id];
          if (!building) return null;
          const isCurrent = id === currentBuildingId;
          const hasCiv = Boolean(civ);
          const unowned = hasCiv && civ !== null && !building.civs.includes(civ);
          const minAge = hasCiv && civ !== null && !unowned ? getGarrisonBuildingAge(building, civ, ctx.trees) : null;
          const needsAge = minAge !== null && age !== null && age < minAge;
          const hint = unowned ? '需换文明' : needsAge ? `需${AGE_ZH[minAge] ?? `第 ${minAge} 时代`}` : null;

          const q = new URLSearchParams({ tab: 'garrison', gmode: 'heal' });
          if (civ) q.set('civ', civ);
          if (age !== null) q.set('age', String(age));

          const inner = (
            <>
              {building.pic !== null && building.pic !== undefined && <BuildingIcon b={building} />}
              <span className="healing-quick-text">
                <span className="healing-quick-name">{building.zh}</span>
                {isCurrent && <span className="healing-quick-tag nw">当前</span>}
                {!isCurrent && hint && <span className="healing-quick-tag is-warn nw">{hint}</span>}
              </span>
            </>
          );

          if (isCurrent) {
            return (
              <span key={id} className="healing-quick-item is-current" aria-current="page">
                {inner}
              </span>
            );
          }
          return (
            <Link
              key={id}
              className={`healing-quick-item${hint ? ' is-warn' : ''}`}
              to={`/building/${id}?${q.toString()}`}
              data-testid={`healing-quick-${id}`}
            >
              {inner}
            </Link>
          );
        })}
      </nav>
    </section>
  );
}
