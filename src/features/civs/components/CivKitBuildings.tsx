import { Link } from 'react-router-dom';
import { buildingFirstParagraph } from '../../../domain/civBuildings';
import { AGE_ZH } from '../../../domain/ratings';
import type { Building } from '../../../domain/types';
import { BuildingIcon } from '../../../shared/ui/art';
import { EmNum } from './CivKitUnits';

export function KitBuildings({
  civ,
  list,
  label,
  hint,
  toneClass,
  testId,
}: {
  civ: string;
  list: readonly Building[];
  label: string;
  hint: string;
  toneClass: 'is-unique' | 'is-shared';
  testId: string;
}) {
  if (!list.length) return null;
  return (
    <div className="civ-kit-group" data-testid={testId}>
      <h3 className={`civ-group-title ${toneClass}`}>
        <b>{label}</b>
        <span>{hint}</span>
      </h3>
      {list.map((b) => (
        <Link key={b.id} className="kit-row kit-bld-row" to={`/building/${b.id}?${new URLSearchParams({ civ, age: String(b.age) })}`}>
          <span className="kit-bld-head">
            <span className="kit-icons">
              <BuildingIcon b={b} />
            </span>
            <span className="kit-bld-title">
              <span className="kit-name">{b.zh}</span>
              <span className="kit-en">{b.en}</span>
            </span>
            <span className="kit-age">{AGE_ZH[b.age] ?? ''}</span>
          </span>
          <span className="kit-bdesc">
            <EmNum text={buildingFirstParagraph(b.desc)} />
          </span>
        </Link>
      ))}
    </div>
  );
}
