import { Fragment, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import {
  buildBuildingRankConstructionHref,
  buildBuildingRankGarrisonHref,
  buildBuildingRankSimHref,
  BUILDING_RANK_COL_META_BY_KEY,
  formatBuildingRankMetric,
  isBuildingRankBestCell,
  type BuildingCivRankContext,
  type BuildingCivRankResult,
  type BuildingCivRankRow,
  type BuildingOpenSlot,
  type BuildingRankMetricCol,
  type BuildingRankSortCol,
  type SortDir,
} from '../../../domain/buildingCivRank';
import { fmtTrim } from '../../../domain/civRankShared';
import { AGE_ZH } from '../../../domain/ratings';
import { useRankExpansion, type RankExpansion } from '../../../shared/hooks/useRankExpansion';
import { CivRankMechTag } from '../../../shared/ui/CivRankMechTag';
import { CivRankCivCell, CivRankCivHeaderCell, CivRankMetricHeaderCell, CivRankMetricVal, CivRankMissingTag } from '../../../shared/ui/CivRankPrimitives';
import { AutoRankCard, RankDetailRow, RankRowTrigger, RankSourceTrigger, sourceKindLabel } from '../../../shared/ui/CivRankSourceDetail';
import { Icon } from '../../../shared/ui/Icon';
import { OrderedCost } from '../../../shared/ui/sim/SimEffectiveCost';

interface BuildingCivRankTableProps {
  ctx: BuildingCivRankContext;
  data: BuildingCivRankResult;
  rows: readonly BuildingCivRankRow[];
  narrow: boolean;
  sortCol: BuildingRankSortCol;
  sortDir: SortDir;
  suppressBest?: boolean;
  highlightCivs?: readonly string[];
  focusInspectCiv?: string | null;
  focusInspectSeq?: number;
  initialExpansion?: RankExpansion | null;
  onSort: (col: BuildingRankSortCol) => void;
}

const WORKSPACE_LINK_STATE = { scrollTo: 'building-workspace' } as const;

function BuildingCivTags({
  row,
  narrow,
  panelId,
  activeKey,
  inspectOpen,
  onToggle,
  onToggleInspect,
}: {
  row: BuildingCivRankRow;
  narrow: boolean;
  panelId: string;
  activeKey?: string;
  inspectOpen?: boolean;
  onToggle: (key: string) => void;
  onToggleInspect?: () => void;
}) {
  return (
    <div className="ucr-civ-tags ds-row-wrap">
      {row.earlyUnlock && <span className="ucr-tag is-early ds-inline-sm">提前解锁</span>}
      {row.tags.map((tag) => (
        <CivRankMechTag key={tag} text={tag} />
      ))}
      <CivRankMissingTag missingTechs={row.missingTechs} />
      {!narrow && onToggleInspect && (
        <button
          type="button"
          className={`ucr-tag bd-inspect-btn${inspectOpen ? ' is-open' : ''}`}
          aria-expanded={Boolean(inspectOpen)}
          data-t="bcr-inspect-toggle"
          onClick={onToggleInspect}
        >
          视野与造价
        </button>
      )}
      {row.autoSources?.map((group) => {
        const label = row.autoSources?.some((o) => o.key !== group.key && o.kind === group.kind) ? `生命（${group.title}）` : '生命';
        return (
          <RankSourceTrigger
            key={group.key}
            narrow={narrow}
            panelId={panelId}
            triggerKey={group.key}
            label={`${row.civZh}${label}来源`}
            expanded={activeKey === group.key}
            onClick={() => onToggle(group.key)}
            testId="rank-auto-trigger"
            text={`${sourceKindLabel[group.kind]} · ${label}`}
          />
        );
      })}
    </div>
  );
}

function BuildingSourceCards({ row, activeKey }: { row: BuildingCivRankRow; activeKey?: string }) {
  const groups = row.autoSources?.filter(({ key }) => activeKey === undefined || activeKey === key);
  if (!groups?.length) return null;
  return (
    <div className="ucr-source-list ds-grid-sm">
      {groups.map((group) => (
        <AutoRankCard
          key={group.key}
          group={group}
          civZh={row.civZh}
          building
          labels={{ hp: '生命' }}
          value={(col, val) => <span className="num nw">{formatBuildingRankMetric(col, val)}</span>}
        />
      ))}
    </div>
  );
}

function BuildingLosCostDetail({ row }: { row: BuildingCivRankRow }) {
  return (
    <div className="bd-rank-inspect" data-t="bcr-los-cost-detail">
      <span>
        视野 <strong className="num nw">{row.los !== null && Number.isFinite(row.los) ? fmtTrim(row.los, 2) : '—'}</strong>
      </span>
      <span className="bd-rank-inspect-cost">
        分资源造价 <OrderedCost cost={row.costBreakdown} />
      </span>
    </div>
  );
}

function foodEvidenceText(row: BuildingCivRankRow): string | null {
  const fact = row.foodFact;
  if (!fact) return null;
  if (fact.status === 'pending') return fact.pendingReason ? `待核 · ${fact.pendingReason}` : '待核';
  const active = fact.contributions.filter((x) => x.active).map((x) => x.zh);
  const activeText = active.length ? `${active.join('、')}已生效` : '磨坊科技尚未生效';
  const missingCrop = fact.modifiers.missingCropRotation ? (row.civ === 'Chinese' ? '；中国缺轮作' : '；缺轮作') : '';
  const modifier =
    fact.modifiers.chineseTeam === 'self-once'
      ? `。本方中国团队 +${fact.modifiers.chineseTeamMultiplier == null ? '待核' : Math.round((fact.modifiers.chineseTeamMultiplier - 1) * 1000) / 10}%，只计一次。`
      : fact.modifiers.sicilianUpgradeMultiplier != null
        ? `；升级新增食物 ×${fact.modifiers.sicilianUpgradeMultiplier}，基础 ${fact.evidence.baseResource36} 保持原值。含本方常驻团队加成。`
        : '。含本方常驻团队加成。';
  return `${activeText}${missingCrop}${modifier}`;
}

function MetricCellContent({
  data,
  row,
  col,
  suppressBest,
}: {
  data: BuildingCivRankResult;
  row: BuildingCivRankRow;
  col: BuildingRankMetricCol;
  suppressBest?: boolean;
}) {
  if ((col === 'baseProj' || col === 'maxProj') && data.category === 'A' && (data.garrisonStatus === 'idle' || data.garrisonStatus === 'loading')) {
    return <span className="bcr-skel" aria-hidden="true" />;
  }
  const value = row[col];
  if (value === null) {
    if (col === 'food' && row.foodStatus === 'pending')
      return (
        <span className="ucr-na ucr-food-pending" title={row.foodReason ?? undefined} data-food-pending="true">
          待核
        </span>
      );
    return (
      <span className="ucr-na" title={col === 'bt' ? (row.btReason ?? undefined) : undefined}>
        —
      </span>
    );
  }
  return (
    <CivRankMetricVal
      formatted={formatBuildingRankMetric(col, value)}
      best={!suppressBest && isBuildingRankBestCell(data, col, value)}
      bestDir={BUILDING_RANK_COL_META_BY_KEY[col].bestDir}
      estimated={col === 'totalCost' && row.estimatedCost}
    />
  );
}

function DesktopOpenCell({
  ctx,
  data,
  row,
  ageLabel,
}: {
  ctx: BuildingCivRankContext;
  data: BuildingCivRankResult;
  row: BuildingCivRankRow;
  ageLabel: string;
}) {
  const hrefs: Record<
    BuildingOpenSlot,
    { href: string | null; icon: 'flask-conical' | 'shield' | 'users'; label: string; state?: typeof WORKSPACE_LINK_STATE }
  > = {
    sim: {
      href: buildBuildingRankSimHref(data.buildingId, row, data.age),
      icon: 'flask-conical',
      label: `在模拟器打开${row.civZh}${ageLabel}满科技`,
      state: WORKSPACE_LINK_STATE,
    },
    garrison: {
      href: data.isGarrisonHost ? buildBuildingRankGarrisonHref(data.buildingId, row, data.age) : null,
      icon: 'shield',
      label: `打开${row.civZh}驻军预览`,
      state: WORKSPACE_LINK_STATE,
    },
    construction: {
      href: buildBuildingRankConstructionHref(ctx, data.buildingId, row, data.age),
      icon: 'users',
      label: `比较${row.civZh}多人施工`,
    },
  };
  return (
    <td className="ucr-action-cell">
      <div className="bcr-open-group ds-inline-sm">
        {data.openSlots.map((slot) => {
          const item = hrefs[slot];
          return item.href ? (
            <Link key={slot} className="ucr-sim-btn" to={item.href} state={item.state} aria-label={item.label} title={item.label} data-bcr-open={slot}>
              <Icon name={item.icon} />
            </Link>
          ) : (
            <span key={slot} className="bcr-open-empty" aria-hidden="true" />
          );
        })}
      </div>
    </td>
  );
}

export function BuildingCivRankTable({
  ctx,
  data,
  rows,
  narrow: requestedNarrow,
  sortCol,
  sortDir,
  suppressBest,
  highlightCivs,
  focusInspectCiv,
  focusInspectSeq = 0,
  initialExpansion,
  onSort,
}: BuildingCivRankTableProps) {
  const { narrow, active, tableRef, toggle, panelId } = useRankExpansion({
    objectId: data.buildingId,
    age: data.age,
    rows,
    narrow: requestedNarrow,
    triggerKeys: (row) => row.autoSources?.map(({ key }) => key) ?? [],
    initial: initialExpansion,
  });
  const [inspectCiv, setInspectCiv] = useState<string | null>(null);
  const [handledInspectSeq, setHandledInspectSeq] = useState(0);
  if (focusInspectSeq !== handledInspectSeq) {
    setHandledInspectSeq(focusInspectSeq);
    setInspectCiv(focusInspectSeq > 0 ? (focusInspectCiv ?? null) : null);
  }

  const highlightSet = new Set(highlightCivs ?? []);
  const sortableSet = new Set(data.sortableCols);
  const ageLabel = AGE_ZH[data.age] ?? `${data.age}时代`;

  if (narrow) {
    const activeMetricCol: BuildingRankMetricCol = sortCol === 'civ' ? data.defaultSortCol : sortCol;
    const activeMeta = BUILDING_RANK_COL_META_BY_KEY[activeMetricCol];
    return (
      <div className="ucr-table-wrap is-mobile ds-surface">
        <table ref={tableRef} className="ucr-table ucr-table--mobile">
          <colgroup>
            <col className="ucr-m-civ" />
            <col className="ucr-m-val" />
            <col className="ucr-m-exp" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="ucr-th-civ-static">
                文明
              </th>
              <th scope="col" className="ucr-th-num-static" title={activeMeta.fullLabel}>
                {activeMeta.unitLabel ? `${activeMeta.shortLabel} ${activeMeta.unitLabel}` : activeMeta.shortLabel}
              </th>
              <th scope="col" className="ucr-th-action" aria-label="展开明细" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const expanded = active?.civ === row.civ || inspectCiv === row.civ,
                id = panelId(row.civ);
              const simHref = buildBuildingRankSimHref(data.buildingId, row, data.age);
              const garrisonHref = data.isGarrisonHost ? buildBuildingRankGarrisonHref(data.buildingId, row, data.age) : null;
              const constructionHref = buildBuildingRankConstructionHref(ctx, data.buildingId, row, data.age);
              const foodText = expanded ? foodEvidenceText(row) : null;
              const highlighted = highlightSet.has(row.civ);
              return (
                <Fragment key={row.civ}>
                  <tr className={`ucr-row${highlighted ? ' is-verify-hit' : ''}`} data-civ={row.civ} data-rank-civ={row.civ}>
                    <CivRankCivCell civ={row.civ} civZh={row.civZh} sorted={sortCol === 'civ'}>
                      <BuildingCivTags row={row} narrow panelId={id} onToggle={(key) => toggle(row.civ, key)} />
                    </CivRankCivCell>
                    <td className={sortCol === 'civ' ? 'ucr-num-cell' : 'ucr-num-cell is-sorted'}>
                      <MetricCellContent data={data} row={row} col={activeMetricCol} suppressBest={suppressBest} />
                    </td>
                    <td className="ucr-action-cell">
                      <RankRowTrigger
                        civZh={row.civZh}
                        panelId={id}
                        expanded={expanded}
                        onClick={() => {
                          if (inspectCiv === row.civ) setInspectCiv(null);
                          else toggle(row.civ);
                        }}
                      />
                    </td>
                  </tr>
                  <RankDetailRow panelId={id} civ={row.civ} open={expanded} narrow colSpan={3}>
                    {expanded && (
                      <div className="ucr-detail-box">
                        <BuildingSourceCards row={row} />
                        <BuildingLosCostDetail row={row} />
                        {foodText && (
                          <p className="bcr-food-evidence" data-t="bcr-food-evidence">
                            {foodText}
                          </p>
                        )}
                        <dl className="ucr-dl ds-grid-2">
                          {data.visibleCols.map((col) => (
                            <div key={col} className="ucr-dl-item">
                              <dt>{BUILDING_RANK_COL_META_BY_KEY[col].fullLabel}</dt>
                              <dd>
                                <MetricCellContent data={data} row={row} col={col} suppressBest={suppressBest} />
                              </dd>
                            </div>
                          ))}
                        </dl>
                        <div className="bcr-dl-actions ds-stack-md">
                          <Link className="bd-btn ucr-dl-sim" to={simHref} state={WORKSPACE_LINK_STATE} data-bcr-open="sim">
                            <Icon name="flask-conical" />
                            <span>在模拟器打开{ageLabel}满科技</span>
                          </Link>
                          {garrisonHref && (
                            <Link className="bd-btn ucr-dl-sim" to={garrisonHref} state={WORKSPACE_LINK_STATE} data-bcr-open="garrison">
                              <Icon name="shield" />
                              <span>打开驻军预览</span>
                            </Link>
                          )}
                          {constructionHref && (
                            <Link className="bd-btn ucr-dl-sim" to={constructionHref} data-bcr-open="construction">
                              <Icon name="users" />
                              <span>比较多人施工</span>
                            </Link>
                          )}
                        </div>
                      </div>
                    )}
                  </RankDetailRow>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="ucr-table-wrap ds-surface">
      <table ref={tableRef} className="ucr-table bcr-table--desktop" style={{ '--bcr-min-w': `${data.desktopMinWidthPx}px` } as CSSProperties}>
        <colgroup>
          <col className="ucr-c-civ" />
          {data.visibleCols.map((col) => (
            <col key={col} className={`bcr-c-${col}`} />
          ))}
          <col className={`bcr-c-open-${data.openSlots.length}`} />
        </colgroup>
        <thead>
          <tr>
            <CivRankCivHeaderCell active={sortCol === 'civ'} sortDir={sortDir} onSort={() => onSort('civ')} />
            {data.visibleCols.map((col) => (
              <CivRankMetricHeaderCell
                key={col}
                meta={BUILDING_RANK_COL_META_BY_KEY[col]}
                sortable={sortableSet.has(col)}
                active={sortCol === col}
                sortDir={sortDir}
                onSort={() => onSort(col)}
              />
            ))}
            <th scope="col">
              <span className="bcr-th-open">打开</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const id = panelId(row.civ);
            const key = active?.civ === row.civ && active.kind === 'source' ? active.triggerKey : undefined;
            const inspectOpen = inspectCiv === row.civ;
            const showDetail = Boolean(key || inspectOpen);
            const highlighted = highlightSet.has(row.civ);
            return (
              <Fragment key={row.civ}>
                <tr className={`ucr-row${highlighted ? ' is-verify-hit' : ''}`} data-civ={row.civ} data-rank-civ={row.civ}>
                  <CivRankCivCell civ={row.civ} civZh={row.civZh} sorted={sortCol === 'civ'}>
                    <BuildingCivTags
                      row={row}
                      narrow={false}
                      panelId={id}
                      activeKey={key}
                      inspectOpen={inspectOpen}
                      onToggle={(t) => toggle(row.civ, t)}
                      onToggleInspect={() => setInspectCiv((prev) => (prev === row.civ ? null : row.civ))}
                    />
                  </CivRankCivCell>
                  {data.visibleCols.map((col) => (
                    <td key={col} className={sortCol === col ? 'ucr-num-cell is-sorted' : 'ucr-num-cell'}>
                      <MetricCellContent data={data} row={row} col={col} suppressBest={suppressBest} />
                    </td>
                  ))}
                  <DesktopOpenCell ctx={ctx} data={data} row={row} ageLabel={ageLabel} />
                </tr>
                {showDetail && (
                  <RankDetailRow panelId={id} civ={row.civ} open={showDetail} narrow={false} colSpan={data.visibleCols.length + 2}>
                    {inspectOpen && <BuildingLosCostDetail row={row} />}
                    {key && <BuildingSourceCards row={row} activeKey={key} />}
                  </RankDetailRow>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
