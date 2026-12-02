/* issue 1779：从 CivDetail 拆出的套件单位组与数字着重辅助组件（零 core.ts 导入）。 */
import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import type { KitUnitItem } from '../../../domain/civKit';
import { civKitUnitInsights } from '../../../domain/insights';
import { AGE_ZH } from '../../../domain/ratings';
import type { Building } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { CivInlineNotes } from './CivInlineNotes';

export function EmNum({ text }: { text: string }) {
  return text.split(/((?:[+＋−-]\s*)?\d+(?:\.\d+)?\s*%?)/g).map((part, index) =>
    index % 2 ? (
      <span className="num nw" key={index}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function buildingZh(id: number, buildings: readonly Building[] | null): string | undefined {
  return buildings?.find((building) => building.id === id)?.zh;
}

export function KitUnits({
  civ,
  label,
  hint,
  lines,
  buildings,
  testId,
}: {
  civ: string;
  label: string;
  hint: string;
  lines: readonly KitUnitItem[];
  buildings: readonly Building[] | null;
  testId: string;
}) {
  if (!lines.length) return null;
  return (
    <div className="civ-kit-group" data-testid={testId}>
      <p className="civ-group-title">
        <b>{label}</b>
        <span>{hint}</span>
      </p>
      {lines.map(({ u, upgrade, upgradeLabel }) => {
        const made = buildingZh(u.b, buildings);
        const parts = [u.en, upgradeLabel, made ? `${made}生产` : ''].filter((part): part is string => Boolean(part));
        return (
          <Fragment key={u.id}>
            <Link className="kit-row uchips" to={`/unit/${u.id}?civ=${encodeURIComponent(civ)}`}>
              <span className="kit-icons">
                <UnitIcon u={u} />
                {upgrade && <UnitIcon u={upgrade} />}
              </span>
              <span className="kit-meta">
                <span className="kit-name">{u.zh}</span>
                <span className="kit-sub">
                  {parts.map((part, index) => (
                    <Fragment key={index}>
                      {index > 0 ? ' ' : null}
                      <span className="kit-sub-part nw">{index < parts.length - 1 ? `${part} ·` : part}</span>
                    </Fragment>
                  ))}
                </span>
              </span>
              <span className="kit-age">{AGE_ZH[u.age] ?? ''}</span>
            </Link>
            <CivInlineNotes items={civKitUnitInsights(civ, u.id)} variant="kit" />
          </Fragment>
        );
      })}
    </div>
  );
}
