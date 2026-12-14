import { Fragment, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formatCostDeltaParts, orderedCostEntries, type TechCostChangeView, type TechCostRow, type TechSubCostRow } from '../../../domain/techDetailCost';
import { RES_ZH } from '../../../domain/ratings';
import type { Building, Cost, Tech, Unit } from '../../../domain/types';
import { BuildingIcon, RK, StatIcon, TechIcon, UnitIcon } from '../../../shared/ui/art';
import { RegexNumText } from '../../../shared/ui/EvidenceDisclosure';
import { Icon } from '../../../shared/ui/Icon';

const COST_NUM_UNIT_RE = /((?:[+-]|×)?\d+(?:\.\d+)?(?:\s*(?:%|个|座|项|食|木|金|石))?)/g;
const CostWrappedText = ({ text }: { text: string }) => <RegexNumText text={text} pattern={COST_NUM_UNIT_RE} />;

function CostAmount({ cost, emphasis = false }: { cost: Cost; emphasis?: boolean }) {
  const entries = orderedCostEntries(cost);
  if (!entries.length) return <span className="num nw">0</span>;
  return (
    <span className={`td-cost-amount${emphasis ? ' is-after' : ''}`}>
      {entries.map(({ key, value }) => (
        <span className="res num nw" key={key}>
          <StatIcon k={RK[key]!} t={RES_ZH[key]} />
          <span>{value}</span>
        </span>
      ))}
    </span>
  );
}

function CostRowShell({
  href,
  icon,
  zh,
  base,
  after,
  deltas,
  dataProps,
}: {
  href: string;
  icon: ReactNode;
  zh: string;
  base: Cost;
  after: Cost;
  deltas: TechCostRow['deltas'];
  dataProps: Record<string, string | number>;
}) {
  const parts = formatCostDeltaParts(deltas);
  return (
    <div className="td-cost-row ds-subcard ds-row-between" {...dataProps}>
      <Link className="td-cost-entity" to={href}>
        {icon}
        <span>{zh}</span>
      </Link>
      <div className="td-cost-values ds-row">
        <div className="td-cost-pair ds-row-sm">
          <CostAmount cost={base} />
          <span className="td-cost-arrow" role="img" aria-label="改为">
            <Icon name="arrow-right" />
          </span>
          <CostAmount cost={after} emphasis />
        </div>
        <span className="td-cost-delta" data-t="cost-delta">
          {parts.map((part, i) => (
            <Fragment key={part}>
              {i > 0 && <span className="td-cost-sep"> / </span>}
              <span className="num nw">{part}</span>
            </Fragment>
          ))}
        </span>
      </div>
    </div>
  );
}

const EntityCostRow = ({
  row,
  unitById,
  buildingById,
}: {
  row: TechCostRow;
  unitById: Readonly<Record<number, Unit>>;
  buildingById: Readonly<Record<number, Building>>;
}) => {
  const icon =
    row.entityKind === 'building' ? (
      buildingById[row.id] ? (
        <BuildingIcon b={buildingById[row.id]!} />
      ) : null
    ) : unitById[row.id] ? (
      <UnitIcon u={unitById[row.id]!} />
    ) : null;
  return (
    <CostRowShell
      href={row.href}
      icon={icon}
      zh={row.zh}
      base={row.base}
      after={row.after}
      deltas={row.deltas}
      dataProps={{ 'data-t': 'cost-change-row', 'data-entity-kind': row.entityKind, 'data-entity-id': row.id }}
    />
  );
};

const SubTechCostRow = ({ row, techById }: { row: TechSubCostRow; techById: Readonly<Record<number, Tech>> }) => (
  <CostRowShell
    href={row.href}
    icon={techById[row.id] ? <TechIcon t={techById[row.id]!} /> : null}
    zh={row.zh}
    base={row.base}
    after={row.after}
    deltas={row.deltas}
    dataProps={{ 'data-t': 'cost-tech-row', 'data-tech-id': row.id }}
  />
);

export function TechCostChanges({
  view,
  unitById,
  buildingById,
  techById,
}: {
  view: TechCostChangeView;
  unitById: Readonly<Record<number, Unit>>;
  buildingById: Readonly<Record<number, Building>>;
  techById: Readonly<Record<number, Tech>>;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="td-section td-cost-changes ds-panel" id="tech-cost-changes" aria-label="费用变化" data-t="tech-cost-changes">
      <h2>费用变化</h2>
      <p className="td-kicker">
        <CostWrappedText text={view.introText} />
      </p>

      <div className="td-cost-pills ds-wrap" data-t="cost-summary-pills">
        <span className="td-cost-pill ds-pill ds-tone-link">
          <CostWrappedText text={view.countPill} />
        </span>
        {view.rulePills.map((pill) => (
          <span className={`td-cost-pill${pill === '含未解码效果' ? ' is-warn' : ''}`} key={pill}>
            <CostWrappedText text={pill} />
          </span>
        ))}
        {view.extraRows.length > 0 && (
          <span className="td-cost-pill ds-pill ds-tone-link" data-t="cost-collapse-state">
            {expanded ? '明细已展开' : '默认收起明细'}
          </span>
        )}
      </div>

      <div className="td-cost-list ds-stack-md">
        {view.previewRows.map((row) => (
          <EntityCostRow key={`${row.entityKind}-${row.id}`} row={row} unitById={unitById} buildingById={buildingById} />
        ))}
      </div>

      {view.extraRows.length > 0 && (
        <details
          className="td-cost-more"
          data-t="cost-extra-details"
          open={expanded}
          onToggle={(e) => {
            if (e.currentTarget.open !== expanded) setExpanded(e.currentTarget.open);
          }}
        >
          <summary>
            <Icon name="chevron-right" />
            <span>
              {expanded ? '收起其余 ' : '展开其余 '}
              <span className="num nw">{view.extraRows.length} 个</span>受影响单位明细
            </span>
          </summary>
          <div className="td-cost-list ds-stack-md">
            {view.extraRows.map((row) => (
              <EntityCostRow key={`${row.entityKind}-${row.id}`} row={row} unitById={unitById} buildingById={buildingById} />
            ))}
          </div>
        </details>
      )}

      {view.techRows.length > 0 && (
        <details className="td-cost-more" data-t="cost-tech-details">
          <summary>
            <Icon name="chevron-right" />
            <span>
              同步改费的 <span className="num nw">{view.techRows.length} 项</span>科技研究费用明细
            </span>
          </summary>
          <div className="td-cost-list ds-stack-md">
            {view.techRows.map((row) => (
              <SubTechCostRow key={row.id} row={row} techById={techById} />
            ))}
          </div>
        </details>
      )}

      {view.actions.length > 0 && (
        <div className="td-cost-actions ds-wrap" data-t="cost-actions">
          {view.actions.map((action) => (
            <Link key={`${action.kind}-${action.to}`} className="td-cost-action" data-action={action.kind} to={action.to}>
              {action.label}
            </Link>
          ))}
        </div>
      )}

      <p className="td-kicker td-cost-boundary" data-t="cost-boundary">
        <CostWrappedText text={view.boundaryNote} />
      </p>
    </section>
  );
}
