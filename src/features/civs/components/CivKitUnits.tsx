/* issue 1779：从 CivDetail 拆出的套件单位组与数字着重辅助组件（零 core.ts 导入）。 */
import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import type { KitUnitItem, RegionalUnitLineItem } from '../../../domain/civKit';
import { civKitUnitInsights } from '../../../domain/insights';
import { AGE_ZH } from '../../../domain/ratings';
import type { Building } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { CivInlineNotes } from './CivInlineNotes';

const KIT_NUM_UNIT_RE =
  /((?:[+＋−-]\s*)?\d+(?:\.\d+)?(?:\s*\/\s*(?:[+＋−-]\s*)?\d+(?:\.\d+)?)*\s*(?:%|个人口|人口空间|人口|生命值|格范围内|格范围|格|年|名|个|秒|分钟|条)?)/g;

export function EmNum({ text }: { text: string }) {
  return text.split(KIT_NUM_UNIT_RE).map((part, index) =>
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

function relationBadge() {
  return <span className="kit-rel-badge nw">加成/独科相关</span>;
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
      <h3 className="civ-group-title is-unique">
        <b>{label}</b>
        <span>{hint}</span>
      </h3>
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
                <span className="kit-sub kit-sub-meta">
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

export function KitRegionalUnits({
  civ,
  lines,
  buildings,
  testId,
}: {
  civ: string;
  lines: readonly RegionalUnitLineItem[];
  buildings: readonly Building[] | null;
  testId: string;
}) {
  if (!lines.length) return null;
  return (
    <div className="civ-kit-group" data-testid={testId}>
      <h3 className="civ-group-title is-shared">
        <b>区域单位</b>
        <span>与其他文明共享的可用单位</span>
      </h3>
      {lines.map(({ root, stages, related }) => {
        const made = buildingZh(root.b, buildings);
        if (stages.length === 1) {
          return (
            <Link key={root.id} className="kit-row kit-reg-single" to={`/unit/${root.id}?civ=${encodeURIComponent(civ)}`}>
              <span className="kit-icons">
                <UnitIcon u={root} />
              </span>
              <span className="kit-meta">
                <span className="kit-name">{root.zh}</span>
                <span className="kit-sub kit-sub-meta">
                  <span className="kit-sub-part">{root.en}</span>
                  {made ? (
                    <>
                      <span className="kit-sub-sep" aria-hidden="true">·</span>
                      <span className="kit-sub-part">{made}生产</span>
                    </>
                  ) : null}
                  {related ? relationBadge() : null}
                </span>
              </span>
              <span className="kit-age">{AGE_ZH[root.age] ?? ''}</span>
            </Link>
          );
        }
        const stageClass = stages.length === 4 ? 'kit-stage-list is-four' : stages.length === 3 ? 'kit-stage-list is-three' : 'kit-stage-list';
        return (
          <div className="kit-reg-line" data-root-unit={root.id} key={root.id}>
            <div className={stageClass}>
              {stages.map((stage, index) => (
                <Link key={stage.id} className="kit-stage-link" to={`/unit/${stage.id}?civ=${encodeURIComponent(civ)}`}>
                  {index > 0 ? <Icon name="chevron-right" className="ic kit-stage-arrow" /> : null}
                  <UnitIcon u={stage} />
                  <span className="kit-stage-name">{stage.zh}</span>
                </Link>
              ))}
            </div>
            <div className="kit-reg-meta">
              <span>{AGE_ZH[root.age] ?? ''}起</span>
              <span>{root.en}</span>
              {made ? <span>{made}生产</span> : null}
              {related ? relationBadge() : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
