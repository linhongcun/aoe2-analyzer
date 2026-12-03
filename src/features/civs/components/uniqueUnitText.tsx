import { Fragment } from 'react';
import { splitUniqueUnitLabel } from '../logic/browse';

export function UniqueUnitText({ label }: { label: string }) {
  return (
    <>
      {splitUniqueUnitLabel(label).map((entry, index) =>
        entry.plain ? (
          <Fragment key={index}>{entry.raw}</Fragment>
        ) : (
          <span className="civ-uu-entry" key={index}>
            <span className="civ-uu-name">{entry.name}</span>
            {entry.space}
            <span className="civ-uu-type">
              {entry.type}
              {entry.sep}
            </span>
          </span>
        ),
      )}
    </>
  );
}
