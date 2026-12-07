import { Fragment, type CSSProperties } from 'react';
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
import { AGE_ZH } from '../../../domain/ratings';
import { useRankExpansion, type RankExpansion } from '../../../shared/hooks/useRankExpansion';
import { CivIcon } from '../../../shared/ui/art';
import { CivRankMechTag } from '../../../shared/ui/CivRankMechTag';
import { AutoRankCard, RankDetailRow, RankRowTrigger, RankSourceTrigger, sourceKindLabel } from '../../../shared/ui/CivRankSourceDetail';
import { Icon } from '../../../shared/ui/Icon';

interface BuildingCivRankTableProps {
  ctx: BuildingCivRankContext;
  data: BuildingCivRankResult;
  rows: readonly BuildingCivRankRow[];
  narrow: boolean;
  sortCol: BuildingRankSortCol;
  sortDir: SortDir;
  initialExpansion?: RankExpansion | null;
  onSort: (col: BuildingRankSortCol) => void;
}

const WORKSPACE_LINK_STATE = { scrollTo: 'building-workspace' } as const;

function ariaSortFor(active: boolean, dir: SortDir): 'ascending' | 'descending' | 'none' {
  if (!active) return 'none';
  return dir === 'asc' ? 'ascending' : 'descending';
}

function sortIconFor(active: boolean, dir: SortDir): 'arrow-up' | 'arrow-down' | 'arrow-up-down' {
  if (!active) return 'arrow-up-down';
  return dir === 'asc' ? 'arrow-up' : 'arrow-down';
}

function BuildingCivTags({
  row,
  narrow,
  panelId,
  activeKey,
  onToggle,
}: {
  row: BuildingCivRankRow;
  narrow: boolean;
  panelId: string;
  activeKey?: string;
  onToggle: (key: string) => void;
}) {
  return (
    <div className="ucr-civ-tags ds-row-wrap">
      {row.earlyUnlock && <span className="ucr-tag is-early ds-inline-sm">提前解锁</span>}
      {row.tags.map((tag) => (
        <CivRankMechTag key={tag} text={tag} />
      ))}
      {row.missingTechs.length > 0 ? (
        <span className="ucr-tag is-miss ds-inline-sm">
          <span>缺</span>{' '}
          {row.missingTechs.map((t, idx) => (
            <Fragment key={t.id}>
              {idx > 0 && '、'}
              <span className="nw">{t.zh}</span>
            </Fragment>
          ))}
        </span>
      ) : (
        <span className="ucr-all-tech ds-muted-xs">科技齐全</span>
      )}
      {row.autoSources?.map((group) => {
        const sharedLabel = row.autoSources?.some((other) => other.key !== group.key && other.kind === group.kind);
        const label = sharedLabel ? `生命（${group.title}）` : '生命';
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
          value={(col, value) => <span className="num nw">{formatBuildingRankMetric(col, value)}</span>}
        />
      ))}
    </div>
  );
}

function foodEvidenceText(row: BuildingCivRankRow): string | null {
  const fact = row.foodFact;
  if (!fact) return null;
  if (fact.status === 'pending') return fact.pendingReason ? `待核 · ${fact.pendingReason}` : '待核';
  const active = fact.contributions.filter((x) => x.active).map((x) => x.zh);
  const activeText = active.length > 0 ? `${active.join('、')}已生效` : '磨坊科技尚未生效';
  const missingCrop = fact.modifiers.missingCropRotation && row.civ === 'Chinese' ? '；中国缺轮作' : fact.modifiers.missingCropRotation ? '；缺轮作' : '';
  const base = fact.evidence.baseResource36;
  const modifier =
    fact.modifiers.chineseTeam === 'self-once'
      ? `。本方中国团队 +${fact.modifiers.chineseTeamMultiplier == null ? '待核' : Math.round((fact.modifiers.chineseTeamMultiplier - 1) * 1000) / 10}%，只计一次。`
      : fact.modifiers.sicilianUpgradeMultiplier != null
        ? `；升级新增食物 ×${fact.modifiers.sicilianUpgradeMultiplier}，基础 ${base} 保持原值。含本方常驻团队加成。`
        : '。含本方常驻团队加成。';
  return `${activeText}${missingCrop}${modifier}`;
}

function FoodFactDetail({ row }: { row: BuildingCivRankRow }) {
  const text = foodEvidenceText(row);
  if (!text) return null;
  return (
    <p className="bcr-food-evidence" data-t="bcr-food-evidence">
      {text}
    </p>
  );
}

function MetricCellContent({ data, row, col }: { data: BuildingCivRankResult; row: BuildingCivRankRow; col: BuildingRankMetricCol }) {
  if ((col === 'baseProj' || col === 'maxProj') && data.category === 'A' && (data.garrisonStatus === 'idle' || data.garrisonStatus === 'loading')) {
    return <span className="bcr-skel" aria-label="加载中" />;
  }
  const value = row[col];
  if (value === null) {
    if (col === 'food' && row.foodStatus === 'pending') {
      return (
        <span className="ucr-na ucr-food-pending" title={row.foodReason ?? undefined} data-food-pending="true">
          待核
        </span>
      );
    }
    return (
      <span className="ucr-na" title={col === 'bt' ? (row.btReason ?? undefined) : undefined}>
        —
      </span>
    );
  }
  const best = isBuildingRankBestCell(data, col, value);
  const meta = BUILDING_RANK_COL_META_BY_KEY[col];
  const valNode = (
    <span className={best ? 'ucr-best num nw' : 'num nw'} title={best ? (meta.bestDir === 'desc' ? '本列最高' : '本列最低') : undefined}>
      {formatBuildingRankMetric(col, value)}
    </span>
  );
  if (col === 'totalCost' && row.estimatedCost) {
    return (
      <span className="ucr-cost-stack">
        <span className="ucr-est">估算</span>
        {valNode}
      </span>
    );
  }
  return valNode;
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
  const simHref = buildBuildingRankSimHref(data.buildingId, row, data.age);
  const garrisonHref = data.isGarrisonHost ? buildBuildingRankGarrisonHref(data.buildingId, row, data.age) : null;
  const constructionHref = buildBuildingRankConstructionHref(ctx, data.buildingId, row, data.age);

  const renderSlot = (slot: BuildingOpenSlot) => {
    if (slot === 'sim') {
      const label = `在模拟器打开${row.civZh}${ageLabel}满科技`;
      return (
        <Link key="sim" className="ucr-sim-btn" to={simHref} state={WORKSPACE_LINK_STATE} aria-label={label} title={label} data-bcr-open="sim">
          <Icon name="flask-conical" />
        </Link>
      );
    }
    if (slot === 'garrison') {
      if (!garrisonHref) return <span key="garrison" className="bcr-open-empty" aria-hidden="true" />;
      const label = `打开${row.civZh}驻军预览`;
      return (
        <Link key="garrison" className="ucr-sim-btn" to={garrisonHref} state={WORKSPACE_LINK_STATE} aria-label={label} title={label} data-bcr-open="garrison">
          <Icon name="shield" />
        </Link>
      );
    }
    if (!constructionHref) return <span key="construction" className="bcr-open-empty" aria-hidden="true" />;
    const label = `比较${row.civZh}多人施工`;
    return (
      <Link key="construction" className="ucr-sim-btn" to={constructionHref} aria-label={label} title={label} data-bcr-open="construction">
        <Icon name="users" />
      </Link>
    );
  };

  return (
    <td className="ucr-action-cell">
      <div className="bcr-open-group ds-inline-sm">{data.openSlots.map(renderSlot)}</div>
    </td>
  );
}

export function BuildingCivRankTable({ ctx, data, rows, narrow: requestedNarrow, sortCol, sortDir, initialExpansion, onSort }: BuildingCivRankTableProps) {
  const { narrow, active, tableRef, toggle, panelId } = useRankExpansion({
    objectId: data.buildingId,
    age: data.age,
    rows,
    narrow: requestedNarrow,
    triggerKeys: (row) => row.autoSources?.map(({ key }) => key) ?? [],
    initial: initialExpansion,
  });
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
              const expanded = active?.civ === row.civ;
              const id = panelId(row.civ);
              const simHref = buildBuildingRankSimHref(data.buildingId, row, data.age);
              const garrisonHref = data.isGarrisonHost ? buildBuildingRankGarrisonHref(data.buildingId, row, data.age) : null;
              const constructionHref = buildBuildingRankConstructionHref(ctx, data.buildingId, row, data.age);
              return (
                <Fragment key={row.civ}>
                  <tr className="ucr-row" data-civ={row.civ} data-rank-civ={row.civ}>
                    <th scope="row" tabIndex={-1} className={sortCol === 'civ' ? 'ucr-civ-cell is-sorted' : 'ucr-civ-cell'}>
                      <div className="ucr-civ-head ds-row">
                        <CivIcon c={{ en: row.civ }} alt="" />
                        <span className="ucr-civ-name">{row.civZh}</span>
                      </div>
                      <BuildingCivTags row={row} narrow panelId={id} onToggle={(key) => toggle(row.civ, key)} />
                    </th>
                    <td className={sortCol === 'civ' ? 'ucr-num-cell' : 'ucr-num-cell is-sorted'}>
                      <MetricCellContent data={data} row={row} col={activeMetricCol} />
                    </td>
                    <td className="ucr-action-cell">
                      <RankRowTrigger civZh={row.civZh} panelId={id} expanded={expanded} onClick={() => toggle(row.civ)} />
                    </td>
                  </tr>
                  <RankDetailRow panelId={id} civ={row.civ} open={expanded} narrow colSpan={3}>
                    {expanded && (
                      <div className="ucr-detail-box">
                        <BuildingSourceCards row={row} />
                        <FoodFactDetail row={row} />
                        <dl className="ucr-dl ds-grid-2">
                          {data.visibleCols.map((col) => {
                            const meta = BUILDING_RANK_COL_META_BY_KEY[col];
                            return (
                              <div key={col} className="ucr-dl-item">
                                <dt>{meta.fullLabel}</dt>
                                <dd>
                                  <MetricCellContent data={data} row={row} col={col} />
                                </dd>
                              </div>
                            );
                          })}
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

  const desktopStyle = { '--bcr-min-w': `${data.desktopMinWidthPx}px` } as CSSProperties;

  return (
    <div className="ucr-table-wrap ds-surface">
      <table ref={tableRef} className="ucr-table bcr-table--desktop" style={desktopStyle}>
        <colgroup>
          <col className="ucr-c-civ" />
          {data.visibleCols.map((col) => (
            <col key={col} className={`bcr-c-${col}`} />
          ))}
          <col className={`bcr-c-open-${data.openSlots.length}`} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" aria-sort={ariaSortFor(sortCol === 'civ', sortDir)}>
              <button
                type="button"
                className={sortCol === 'civ' ? 'ucr-sort is-civ is-on ds-inline-sm ds-field-label' : 'ucr-sort is-civ ds-inline-sm ds-field-label'}
                title="按文明英文名排序"
                onClick={() => onSort('civ')}
              >
                <span>文明</span>
                <Icon name={sortIconFor(sortCol === 'civ', sortDir)} />
              </button>
            </th>
            {data.visibleCols.map((col) => {
              const meta = BUILDING_RANK_COL_META_BY_KEY[col];
              const sortable = sortableSet.has(col);
              const active = sortCol === col;
              const labelNode = meta.unitLabel ? (
                <span className="ucr-th-stack">
                  <span>{meta.shortLabel}</span>
                  <span className="ucr-th-unit ds-field-label">{meta.unitLabel}</span>
                </span>
              ) : (
                <span>{meta.shortLabel}</span>
              );
              return (
                <th key={col} scope="col" aria-sort={sortable ? ariaSortFor(active, sortDir) : undefined}>
                  {sortable ? (
                    <button type="button" className={active ? 'ucr-sort is-on ds-inline-sm ds-field-label' : 'ucr-sort ds-inline-sm ds-field-label'} title={meta.fullLabel} onClick={() => onSort(col)}>
                      {labelNode}
                      <Icon name={sortIconFor(active, sortDir)} />
                    </button>
                  ) : (
                    <span className="ucr-th-na ds-center ds-muted-xs" title={meta.fullLabel}>
                      {labelNode}
                    </span>
                  )}
                </th>
              );
            })}
            <th scope="col">
              <span className="bcr-th-open">打开</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const id = panelId(row.civ);
            const key = active?.civ === row.civ && active.kind === 'source' ? active.triggerKey : undefined;
            return (
              <Fragment key={row.civ}>
                <tr className="ucr-row" data-civ={row.civ} data-rank-civ={row.civ}>
                  <th scope="row" tabIndex={-1} className={sortCol === 'civ' ? 'ucr-civ-cell is-sorted' : 'ucr-civ-cell'}>
                    <div className="ucr-civ-head ds-row">
                      <CivIcon c={{ en: row.civ }} alt="" />
                      <span className="ucr-civ-name">{row.civZh}</span>
                    </div>
                    <BuildingCivTags row={row} narrow={false} panelId={id} activeKey={key} onToggle={(trigger) => toggle(row.civ, trigger)} />
                  </th>
                  {data.visibleCols.map((col) => (
                    <td key={col} className={sortCol === col ? 'ucr-num-cell is-sorted' : 'ucr-num-cell'}>
                      <MetricCellContent data={data} row={row} col={col} />
                    </td>
                  ))}
                  <DesktopOpenCell ctx={ctx} data={data} row={row} ageLabel={ageLabel} />
                </tr>
                {!!row.autoSources?.length && (
                  <RankDetailRow panelId={id} civ={row.civ} open={!!key} narrow={false} colSpan={data.visibleCols.length + 2}>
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
