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
import { unitRankTriggers, type UnitRankTrigger } from '../../../domain/unitCivRankSources';
import { useRankExpansion, type RankExpansion } from '../../../shared/hooks/useRankExpansion';
import { CivIcon } from '../../../shared/ui/art';
import { CivRankMechTag } from '../../../shared/ui/CivRankMechTag';
import { AutoRankCard, RankDetailRow, RankRowTrigger, RankSourceTrigger, sourceKindLabel } from '../../../shared/ui/CivRankSourceDetail';
import { Icon } from '../../../shared/ui/Icon';
import { CivRankIgnoreArmorTag, CivRankModeledTag, formatBdrDetail, UnitCivRankDetailMech } from './UnitCivRankModeled';
import { UnitCivRankQuote } from './UnitCivRankQuote';
import { sourceMetricValue, UNIT_SOURCE_METRICS, UnitCivRankUTechDetail } from './UnitCivRankUTech';

interface UnitCivRankTableProps {
  data: UnitCivRankResult;
  rows: readonly UnitCivRankRow[];
  narrow: boolean;
  sortCol: RankSortCol;
  sortDir: SortDir;
  selected: readonly string[];
  /** issue 1567：允许勾选进入单位 PK（默认 data.canDuel && data.rows.length >= 2；科技筛选命中 < 2 家时关闭以隐藏无效单选圈） */
  allowSelect?: boolean;
  initialExpansion?: RankExpansion | null;
  onSort: (col: RankSortCol) => void;
  onToggleSelect: (civ: string) => void;
}

function handleSimLinkClick(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    document.getElementById('unit-sim')?.scrollIntoView({ block: 'start' });
  }
}

function CivTags({
  row,
  narrow,
  panelId,
  triggers,
  activeKey,
  onToggle,
}: {
  row: UnitCivRankRow;
  narrow: boolean;
  panelId: string;
  triggers: UnitRankTrigger[];
  activeKey?: string;
  onToggle: (key: string) => void;
}) {
  const relic = row.relicBonus;
  return (
    <div className="ucr-civ-tags ds-row-wrap">
      {row.earlyUnlock && <span className="ucr-tag is-early ds-inline-sm">提前解锁</span>}
      {relic && (
        <span
          className="ucr-tag is-relic ds-inline-sm"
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
        <span className="ucr-tag is-modeled ds-inline-sm" data-t="ucr-bdr-tag" title={formatBdrDetail(row.bonusDamageReduction)}>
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
        <span className="ucr-tag is-miss ds-inline-sm">
          <span>缺</span>{' '}
          {row.missingTechs.map((t, i) => (
            <Fragment key={t.id}>
              {i > 0 && '、'}
              <span className="nw">{t.zh}</span>
            </Fragment>
          ))}
        </span>
      ) : (
        <span className="ucr-all-tech ds-muted-xs">科技齐全</span>
      )}
      {triggers.map((trigger) => {
        const { key, auto } = trigger;
        const condition = auto ? sourceKindLabel[auto.kind] : trigger.standing ? '文明自动' : '需研究';
        const name = auto ? auto.diffs.map(({ col }) => UNIT_SOURCE_METRICS[col]).join('、') : trigger.name;
        const sameLabel =
          auto &&
          triggers.some(
            (item) => item.auto?.kind === auto.kind && item.key !== key && item.auto.diffs.map(({ col }) => UNIT_SOURCE_METRICS[col]).join('、') === name,
          );
        const title = sameLabel ? `${name}（${auto.title}）` : name;
        const testId = auto ? 'rank-auto-trigger' : trigger.research ? (narrow ? 'ucr-utech-text' : 'ucr-utech-btn') : 'rank-quote-trigger';
        const label = `${row.civZh}${title}${auto ? '来源' : trigger.research ? '研发明细' : trigger.standing ? '来源' : '训练价来源'}`;
        return (
          <RankSourceTrigger
            key={key}
            triggerKey={key}
            narrow={narrow}
            panelId={panelId}
            label={label}
            expanded={activeKey === key}
            testId={testId}
            onClick={() => onToggle(key)}
            text={`${condition} · ${title}`}
          />
        );
      })}
    </div>
  );
}

function UnitRankSourceCards({ row, narrow, trigger }: { row: UnitCivRankRow; narrow: boolean; trigger?: UnitRankTrigger }) {
  const sources = narrow ? row.autoSources : trigger?.auto ? [trigger.auto] : undefined;
  const research = narrow ? row.uniqueTechs : trigger?.research ? [trigger.research] : undefined;
  const quote = narrow || trigger?.quoteKey === row.rankQuote?.quoteKey ? row.rankQuote : undefined;
  if (!sources?.length && !research?.length && !quote) return null;
  return (
    <div className="ucr-source-list ds-grid-sm">
      {sources?.map((group) => (
        <AutoRankCard key={group.key} group={group} civZh={row.civZh} labels={UNIT_SOURCE_METRICS} value={sourceMetricValue} />
      ))}
      {quote && <UnitCivRankQuote quote={quote} narrow={narrow} />}
      {research?.map((tech) => (
        <UnitCivRankUTechDetail key={tech.techId} tech={tech} />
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
      <span className="ucr-circle ds-center" aria-hidden="true">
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
  narrow: requestedNarrow,
  sortCol,
  sortDir,
  selected,
  allowSelect,
  initialExpansion,
  onSort,
  onToggleSelect,
}: UnitCivRankTableProps) {
  const { narrow, active, tableRef, toggle, panelId } = useRankExpansion({
    objectId: data.unitId,
    age: data.age,
    rows,
    narrow: requestedNarrow,
    triggerKeys: (row) => unitRankTriggers(row).map(({ key }) => key),
    initial: initialExpansion,
  });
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
      <div className="ucr-table-wrap is-mobile ds-surface">
        <table ref={tableRef} className={showSelectCol ? 'ucr-table ucr-table--mobile' : 'ucr-table ucr-table--mobile is-no-duel'}>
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
              const expanded = active?.civ === row.civ;
              const id = panelId(row.civ);
              const simHref = buildCivRankSimHref(data.unitId, row, data.age);
              return (
                <Fragment key={row.civ}>
                  <tr className={slot ? 'ucr-row is-selected' : 'ucr-row'} data-civ={row.civ} data-rank-civ={row.civ}>
                    {showSelectCol && (
                      <td className="ucr-action-cell">
                        <SelectButton row={row} slot={slot} full={full} onToggle={onToggleSelect} />
                      </td>
                    )}
                    <th scope="row" tabIndex={-1} className={sortCol === 'civ' ? 'ucr-civ-cell is-sorted' : 'ucr-civ-cell'}>
                      <div className="ucr-civ-head ds-row">
                        <CivIcon c={{ en: row.civ }} alt="" />
                        <span className="ucr-civ-name">{row.civZh}</span>
                      </div>
                      <CivTags row={row} narrow panelId={id} triggers={unitRankTriggers(row)} onToggle={(key) => toggle(row.civ, key)} />
                    </th>
                    <td className={sortCol === 'civ' ? 'ucr-num-cell' : 'ucr-num-cell is-sorted'}>
                      <MetricCellContent data={data} row={row} col={activeMetricCol} />
                    </td>
                    <td className="ucr-action-cell">
                      <RankRowTrigger civZh={row.civZh} panelId={id} expanded={expanded} onClick={() => toggle(row.civ)} />
                    </td>
                  </tr>
                  <RankDetailRow panelId={id} civ={row.civ} open={expanded} narrow colSpan={colSpan}>
                    {expanded && (
                      <div className="ucr-detail-box">
                        <UnitRankSourceCards row={row} narrow />
                        <dl className="ucr-dl ds-grid-2">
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
      <table ref={tableRef} className={showSelectCol ? 'ucr-table ucr-table--desktop' : 'ucr-table ucr-table--desktop is-no-duel'}>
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
                className={sortCol === 'civ' ? 'ucr-sort is-civ is-on ds-inline-sm ds-field-label' : 'ucr-sort is-civ ds-inline-sm ds-field-label'}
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
                  <span className="ucr-th-unit ds-field-label">{meta.unitLabel}</span>
                </span>
              ) : (
                <span>{meta.shortLabel}</span>
              );
              return (
                <th key={meta.col} scope="col" aria-sort={sortable ? ariaSortFor(active, sortDir) : undefined}>
                  {sortable ? (
                    <button type="button" className={active ? 'ucr-sort is-on ds-inline-sm ds-field-label' : 'ucr-sort ds-inline-sm ds-field-label'} title={meta.fullLabel} onClick={() => onSort(meta.col)}>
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
            <th scope="col" className="ucr-th-action" aria-label="模拟器" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const slot = slotOf(row.civ);
            const simHref = buildCivRankSimHref(data.unitId, row, data.age);
            const triggers = unitRankTriggers(row);
            const activeKey = active?.civ === row.civ && active.kind === 'source' ? active.triggerKey : undefined;
            const openTrigger = triggers.find((trigger) => trigger.key === activeKey);
            const id = panelId(row.civ);
            return (
              <Fragment key={row.civ}>
                <tr className={slot ? 'ucr-row is-selected' : 'ucr-row'} data-civ={row.civ} data-rank-civ={row.civ}>
                  {showSelectCol && (
                    <td className="ucr-action-cell">
                      <SelectButton row={row} slot={slot} full={full} onToggle={onToggleSelect} />
                    </td>
                  )}
                  <th scope="row" tabIndex={-1} className={sortCol === 'civ' ? 'ucr-civ-cell is-sorted' : 'ucr-civ-cell'}>
                    <div className="ucr-civ-head ds-row">
                      <CivIcon c={{ en: row.civ }} alt="" />
                      <span className="ucr-civ-name">{row.civZh}</span>
                    </div>
                    <CivTags row={row} narrow={false} panelId={id} triggers={triggers} activeKey={activeKey} onToggle={(key) => toggle(row.civ, key)} />
                  </th>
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
                {triggers.length > 0 && (
                  <RankDetailRow panelId={id} civ={row.civ} open={!!openTrigger} narrow={false} colSpan={RANK_METRIC_COLS.length + 2 + (showSelectCol ? 1 : 0)}>
                    {openTrigger && <UnitRankSourceCards row={row} narrow={false} trigger={openTrigger} />}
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
