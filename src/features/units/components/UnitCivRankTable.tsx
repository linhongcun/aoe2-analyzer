import { Fragment, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatBdrSigned } from '../../../domain/damageCore';
import { AGE_ZH } from '../../../domain/ratings';
import {
  buildCivRankSimHref,
  formatRankMetric,
  isRankBestCell,
  RANK_COL_META_BY_KEY,
  RANK_METRIC_COLS,
  type RankMetricCol,
  type RankSortCol,
  type SortDir,
  type UnitCivRankResult,
  type UnitCivRankRow,
} from '../../../domain/unitCivRank';
import { CivIcon } from '../../../shared/ui/art';
import { CivRankMechTag } from '../../../shared/ui/CivRankMechTag';
import { Icon } from '../../../shared/ui/Icon';
import { CivRankIgnoreArmorTag, CivRankModeledTag, formatBdrDetail, UnitCivRankDetailMech } from './UnitCivRankModeled';
import { UnitCivRankUTechDetail, UnitCivRankUTechTag, type UtechExpansion } from './UnitCivRankUTech';

interface UnitCivRankTableProps {
  data: UnitCivRankResult;
  rows: readonly UnitCivRankRow[];
  narrow: boolean;
  sortCol: RankSortCol;
  sortDir: SortDir;
  selected: readonly string[];
  /** issue 1567：允许勾选进入单位 PK（默认 data.canDuel && data.rows.length >= 2；科技筛选命中 < 2 家时关闭以隐藏无效单选圈） */
  allowSelect?: boolean;
  utechExp: UtechExpansion | null;
  preserveSearch: string;
  onSort: (col: RankSortCol) => void;
  onToggleSelect: (civ: string) => void;
  onToggleUtech: (civ: string, techId: number | null) => void;
}

function handleSimLinkClick(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    document.getElementById('unit-sim')?.scrollIntoView({ block: 'start' });
  }
}

function CivTags({
  row,
  narrow,
  utechExp,
  onToggleUtech,
}: {
  row: UnitCivRankRow;
  narrow: boolean;
  utechExp: UtechExpansion | null;
  onToggleUtech: (civ: string, techId: number | null) => void;
}) {
  const relic = row.relicBonus;
  return (
    <div className="ucr-civ-tags">
      {row.earlyUnlock && <span className="ucr-tag is-early">提前解锁</span>}
      {relic && (
        <span
          className="ucr-tag is-relic"
          data-t="ucr-relic-tag"
          title={`驻守圣物：${AGE_ZH[relic.minAge] ?? `${relic.minAge}时代`}起每件攻击 +${relic.perRelicAtk}，最多 +${relic.maxAtk}；排行按 0 件计算`}
        >
          <span className="nw">圣物加攻：</span>
          <span className="nw">
            按 <span className="num">0</span> 件；
          </span>
          <span className="nw">
            每件 <span className="num">+{relic.perRelicAtk}</span>，
          </span>
          <span className="nw">
            最多 <span className="num">+{relic.maxAtk}</span>
          </span>
        </span>
      )}
      {row.ignoreArmorTech && <CivRankIgnoreArmorTag techZh={row.ignoreArmorTech} />}
      {row.bonusDamageReduction !== undefined && row.bonusDamageReduction > 0 && (
        <span className="ucr-tag is-modeled" data-t="ucr-bdr-tag" title={formatBdrDetail(row.bonusDamageReduction)}>
          <span className="nw ucr-seg-sp">额外伤害减免</span>{' '}
          <span className="nw">
            <span className="num">{formatBdrSigned(row.bonusDamageReduction)}</span>（已计入）
          </span>
        </span>
      )}
      {row.modeledMechs?.map((mech) => (
        <CivRankModeledTag key={mech.key} mech={mech} />
      ))}
      {row.unmodeledPills.map((pill) => (
        <CivRankMechTag key={pill} text={`未计入：${pill}`} />
      ))}
      {row.missingTechs.length > 0 ? (
        <span className="ucr-tag is-miss">
          <span>缺</span>{' '}
          {row.missingTechs.map((t, i) => (
            <Fragment key={t.id}>
              {i > 0 && '、'}
              <span className="nw">{t.zh}</span>
            </Fragment>
          ))}
        </span>
      ) : (
        <span className="ucr-all-tech">科技齐全</span>
      )}
      {row.uniqueTechs?.map((tech) => (
        <UnitCivRankUTechTag
          key={tech.techId}
          civ={row.civ}
          civZh={row.civZh}
          tech={tech}
          narrow={narrow}
          open={!narrow && utechExp?.civ === row.civ && utechExp.techId === tech.techId}
          onToggle={onToggleUtech}
        />
      ))}
    </div>
  );
}

/** issue 1399：表底条件圣物加攻口径注脚（遍历全量稳定行，不受搜索、列排序与折叠影响）。 */
export function UnitCivRankRelicNotes({ rows }: { rows: readonly UnitCivRankRow[] }) {
  return (
    <>
      {rows.map((row) => {
        const relic = row.relicBonus;
        if (!relic) return null;
        const minAgeLabel = AGE_ZH[relic.minAge] ?? `${relic.minAge}时代`;
        return (
          <li key={`relic-${row.civ}`} data-t="ucr-relic-note" data-civ={row.civ}>
            「圣物加攻」：排行按驻守 <span className="num nw">0 件</span>圣物计算；{row.civZh}从{minAgeLabel}起每驻守 <span className="num nw">1 件</span>
            圣物攻击 <span className="num nw">+{relic.perRelicAtk}</span>，最多 <span className="num nw">+{relic.maxAtk}</span>，可在模拟器或单位 PK 里选{' '}
            <span className="num nw">0–{relic.maxRelics} 件</span>。
          </li>
        );
      })}
    </>
  );
}

function SelectButton({ row, slot, full, onToggle }: { row: UnitCivRankRow; slot: 'A' | 'B' | null; full: boolean; onToggle: (civ: string) => void }) {
  const disabled = slot === null && full;
  const label = slot ? `移出${row.civZh}（已选为 ${slot} 方）` : `选${row.civZh}进单位 PK`;
  return (
    <button
      type="button"
      className={slot ? `ucr-sel-btn is-${slot.toLowerCase()}` : disabled ? 'ucr-sel-btn is-full' : 'ucr-sel-btn'}
      aria-label={label}
      aria-pressed={slot !== null}
      aria-disabled={disabled ? 'true' : undefined}
      onClick={() => {
        if (!disabled) onToggle(row.civ);
      }}
    >
      <span className="ucr-circle" aria-hidden="true">
        {slot ?? ''}
      </span>
    </button>
  );
}

function MetricCellContent({ data, row, col }: { data: UnitCivRankResult; row: UnitCivRankRow; col: RankMetricCol }) {
  const value = row[col];
  if (value === null) return <span className="ucr-na">—</span>;
  const best = isRankBestCell(data, col, value);
  const meta = RANK_COL_META_BY_KEY[col];
  const valNode = (
    <span className={best ? 'ucr-best num nw' : 'num nw'} title={best ? (meta.bestDir === 'desc' ? '本列最高' : '本列最低') : undefined}>
      {formatRankMetric(col, value)}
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

function ariaSortFor(active: boolean, dir: SortDir): 'ascending' | 'descending' | 'none' {
  if (!active) return 'none';
  return dir === 'asc' ? 'ascending' : 'descending';
}

function sortIconFor(active: boolean, dir: SortDir): 'arrow-up' | 'arrow-down' | 'arrow-up-down' {
  if (!active) return 'arrow-up-down';
  return dir === 'asc' ? 'arrow-up' : 'arrow-down';
}

export function UnitCivRankTable({
  data,
  rows,
  narrow,
  sortCol,
  sortDir,
  selected,
  allowSelect,
  utechExp,
  preserveSearch,
  onSort,
  onToggleSelect,
  onToggleUtech,
}: UnitCivRankTableProps) {
  const showSelectCol = allowSelect ?? (data.canDuel && data.rows.length >= 2);
  const applicableSet = new Set(data.applicableCols);
  const slotOf = (civ: string): 'A' | 'B' | null => {
    const idx = selected.indexOf(civ);
    return idx === 0 ? 'A' : idx === 1 ? 'B' : null;
  };
  const full = selected.length >= 2;
  const ageLabel = AGE_ZH[data.age] ?? `${data.age}时代`;

  if (narrow) {
    const activeMetricCol: RankMetricCol = sortCol === 'civ' ? data.defaultSortCol : sortCol;
    const activeMeta = RANK_COL_META_BY_KEY[activeMetricCol];
    const colSpan = showSelectCol ? 4 : 3;
    return (
      <div className="ucr-table-wrap is-mobile">
        <table className={showSelectCol ? 'ucr-table ucr-table--mobile' : 'ucr-table ucr-table--mobile is-no-duel'}>
          <colgroup>
            {showSelectCol && <col className="ucr-m-sel" />}
            <col className="ucr-m-civ" />
            <col className="ucr-m-val" />
            <col className="ucr-m-exp" />
          </colgroup>
          <thead>
            <tr>
              {showSelectCol && <th scope="col" className="ucr-th-action" aria-label="选入 PK" />}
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
              const slot = slotOf(row.civ);
              const expanded = utechExp?.civ === row.civ;
              const simHref = buildCivRankSimHref(data.unitId, row, data.age, preserveSearch);
              return (
                <Fragment key={row.civ}>
                  <tr className={slot ? 'ucr-row is-selected' : 'ucr-row'} data-civ={row.civ}>
                    {showSelectCol && (
                      <td className="ucr-action-cell">
                        <SelectButton row={row} slot={slot} full={full} onToggle={onToggleSelect} />
                      </td>
                    )}
                    <td className={sortCol === 'civ' ? 'ucr-civ-cell is-sorted' : 'ucr-civ-cell'}>
                      <div className="ucr-civ-head">
                        <CivIcon c={{ en: row.civ }} alt="" />
                        <span className="ucr-civ-name">{row.civZh}</span>
                      </div>
                      <CivTags row={row} narrow={narrow} utechExp={utechExp} onToggleUtech={onToggleUtech} />
                    </td>
                    <td className={sortCol === 'civ' ? 'ucr-num-cell' : 'ucr-num-cell is-sorted'}>
                      <MetricCellContent data={data} row={row} col={activeMetricCol} />
                    </td>
                    <td className="ucr-action-cell">
                      <button
                        type="button"
                        className="ucr-exp-btn"
                        aria-expanded={expanded}
                        aria-controls={expanded ? `ucr-detail-${row.civ}` : undefined}
                        aria-label={expanded ? `收起${row.civZh}明细` : `展开${row.civZh}明细`}
                        onClick={() => onToggleUtech(row.civ, null)}
                      >
                        <Icon name={expanded ? 'chevron-up' : 'chevron-down'} />
                      </button>
                    </td>
                  </tr>
                  {expanded && (
                    <tr className="ucr-detail-row" id={`ucr-detail-${row.civ}`} data-civ-detail={row.civ}>
                      <td colSpan={colSpan}>
                        <div className="ucr-detail-box">
                          {row.uniqueTechs?.length ? (
                            <div className="ucr-utech-detail-list">
                              {row.uniqueTechs.map((tech) => (
                                <UnitCivRankUTechDetail key={tech.techId} tech={tech} />
                              ))}
                            </div>
                          ) : null}
                          <dl className="ucr-dl">
                            {RANK_METRIC_COLS.map((meta) => (
                              <div key={meta.col} className="ucr-dl-item">
                                <dt>{meta.fullLabel}</dt>
                                <dd>
                                  <MetricCellContent data={data} row={row} col={meta.col} />
                                </dd>
                              </div>
                            ))}
                          </dl>
                          <UnitCivRankDetailMech row={row} />
                          <Link className="ud-btn ucr-dl-sim" to={simHref} onClick={handleSimLinkClick}>
                            <Icon name="flask-conical" />
                            <span>在模拟器打开{ageLabel}满科技</span>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="ucr-table-wrap">
      <table className={showSelectCol ? 'ucr-table ucr-table--desktop' : 'ucr-table ucr-table--desktop is-no-duel'}>
        <colgroup>
          {showSelectCol && <col className="ucr-c-sel" />}
          <col className="ucr-c-civ" />
          {RANK_METRIC_COLS.map((meta) => (
            <col key={meta.col} className={`ucr-c-${meta.col}`} />
          ))}
          <col className="ucr-c-sim" />
        </colgroup>
        <thead>
          <tr>
            {showSelectCol && <th scope="col" className="ucr-th-action" aria-label="选入 PK" />}
            <th scope="col" aria-sort={ariaSortFor(sortCol === 'civ', sortDir)}>
              <button
                type="button"
                className={sortCol === 'civ' ? 'ucr-sort is-civ is-on' : 'ucr-sort is-civ'}
                title="按文明英文名排序"
                onClick={() => onSort('civ')}
              >
                <span>文明</span>
                <Icon name={sortIconFor(sortCol === 'civ', sortDir)} />
              </button>
            </th>
            {RANK_METRIC_COLS.map((meta) => {
              const sortable = applicableSet.has(meta.col);
              const active = sortCol === meta.col;
              const labelNode = meta.unitLabel ? (
                <span className="ucr-th-stack">
                  <span>{meta.shortLabel}</span>
                  <span className="ucr-th-unit">{meta.unitLabel}</span>
                </span>
              ) : (
                <span>{meta.shortLabel}</span>
              );
              return (
                <th key={meta.col} scope="col" aria-sort={sortable ? ariaSortFor(active, sortDir) : undefined}>
                  {sortable ? (
                    <button type="button" className={active ? 'ucr-sort is-on' : 'ucr-sort'} title={meta.fullLabel} onClick={() => onSort(meta.col)}>
                      {labelNode}
                      <Icon name={sortIconFor(active, sortDir)} />
                    </button>
                  ) : (
                    <span className="ucr-th-na" title={meta.fullLabel}>
                      {labelNode}
                    </span>
                  )}
                </th>
              );
            })}
            <th scope="col" className="ucr-th-action" aria-label="模拟器" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const slot = slotOf(row.civ);
            const simHref = buildCivRankSimHref(data.unitId, row, data.age, preserveSearch);
            const openTech = row.uniqueTechs?.find((tech) => utechExp?.civ === row.civ && utechExp.techId === tech.techId);
            return (
              <Fragment key={row.civ}>
                <tr className={slot ? 'ucr-row is-selected' : 'ucr-row'} data-civ={row.civ}>
                  {showSelectCol && (
                    <td className="ucr-action-cell">
                      <SelectButton row={row} slot={slot} full={full} onToggle={onToggleSelect} />
                    </td>
                  )}
                  <td className={sortCol === 'civ' ? 'ucr-civ-cell is-sorted' : 'ucr-civ-cell'}>
                    <div className="ucr-civ-head">
                      <CivIcon c={{ en: row.civ }} alt="" />
                      <span className="ucr-civ-name">{row.civZh}</span>
                    </div>
                    <CivTags row={row} narrow={narrow} utechExp={utechExp} onToggleUtech={onToggleUtech} />
                  </td>
                  {RANK_METRIC_COLS.map((meta) => (
                    <td key={meta.col} className={sortCol === meta.col ? 'ucr-num-cell is-sorted' : 'ucr-num-cell'}>
                      <MetricCellContent data={data} row={row} col={meta.col} />
                    </td>
                  ))}
                  <td className="ucr-action-cell">
                    <Link
                      className="ucr-sim-btn"
                      to={simHref}
                      aria-label={`在模拟器打开${row.civZh}${ageLabel}满科技`}
                      title={`在模拟器打开${row.civZh}${ageLabel}满科技`}
                      onClick={handleSimLinkClick}
                    >
                      <Icon name="flask-conical" />
                    </Link>
                  </td>
                </tr>
                {openTech && (
                  <tr
                    className="ucr-detail-row ucr-utech-detail-row"
                    id={`ucr-utech-${row.civ}-${openTech.techId}`}
                    data-civ-utech-detail={`${row.civ}-${openTech.techId}`}
                  >
                    <td colSpan={RANK_METRIC_COLS.length + 2 + (showSelectCol ? 1 : 0)}>
                      <UnitCivRankUTechDetail tech={openTech} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
