import type { Core } from '../../../data';
import {
  reverseCounterBuildingsText,
  reverseCounterUnitLabel,
  type ReverseCounterCatalogMeta,
  type ReverseCounterFilter,
  type ReverseCounterResult,
  type ReverseCounterUnit,
} from '../../../domain/reverseCounters';
import type { Trees, Unit } from '../../../domain/types';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { CounterGroup, rowId } from './CounterGroup';
import { CounterCombatBasis } from './CounterCombatBasis';
import { KnightResponseCase } from './KnightResponseCase';
import { AGE_ZH } from './ReverseCounterAvailability';
import { ReverseCounterEmptyState } from './ReverseCounterEmptyState';
import { RetainedPkSummary } from './ReverseCounterPkSummary';

type PkState = { category: string; id: number } | null;
type PkSummaryMode = 'filtered' | 'retained' | null;

export function ReverseCounterDetails({
  target,
  rawTarget,
  targetIssues,
  targetDataWarning,
  targetLabel,
  targetCiv,
  result,
  catalogMeta,
  filter,
  core,
  corePending,
  coreError,
  retryCore,
  trees,
  rawTrees,
  treesPending,
  treesError,
  retryTrees,
  restoreNote,
  collapsed,
  expandedRows,
  openPk,
  basePkRow,
  pkSummaryMode,
  pkAllowed,
  pkUnavailableReason,
  treeAvailabilityUnresolved,
  knightSpearRow,
  knightMonk,
  civNames,
  onFilterChange,
  onToggleGroup,
  onExpandRows,
  onOpenPk,
  onClosePk,
  resolvePkButtonId,
}: {
  target: Unit;
  rawTarget: Unit;
  targetIssues: string[];
  targetDataWarning: boolean;
  targetLabel: string;
  targetCiv: string;
  result: ReverseCounterResult;
  catalogMeta: ReverseCounterCatalogMeta;
  filter: ReverseCounterFilter;
  core: Core;
  corePending: boolean;
  coreError: boolean;
  retryCore: () => void;
  trees: Trees | null;
  rawTrees: unknown;
  treesPending: boolean;
  treesError: boolean;
  retryTrees: () => void;
  restoreNote: string;
  collapsed: string[];
  expandedRows: string[];
  openPk: PkState;
  basePkRow: ReverseCounterUnit | null;
  pkSummaryMode: PkSummaryMode;
  pkAllowed: boolean;
  pkUnavailableReason: string;
  treeAvailabilityUnresolved: boolean;
  knightSpearRow?: ReverseCounterUnit;
  knightMonk?: Unit;
  civNames: readonly string[];
  onFilterChange: (next: ReverseCounterFilter) => void;
  onToggleGroup: (category: string) => void;
  onExpandRows: (category: string) => void;
  onOpenPk: (category: string, id: number, buttonId: string) => void;
  onClosePk: (focusId?: string) => void;
  resolvePkButtonId: (category: string, id: number) => string;
}) {
  const filterActive = !!filter.civ || filter.age !== null;
  const queryCount = result.groups.reduce((sum, group) => sum + group.rows.length, 0);
  const dataIsResolved = !corePending && !coreError && !treesPending && !treesError;
  const readyResults = result.state === 'ready' && dataIsResolved && targetIssues.length === 0;
  const emptyPanelKind = queryCount === 0 && readyResults ? (filterActive ? 'filtered' : 'base') : null;
  const partialEmpty = queryCount === 0 && result.state === 'partial' && dataIsResolved;
  const visibleGroups = emptyPanelKind || (queryCount === 0 && !readyResults) ? [] : result.groups;

  return (
    <>
      <CounterCombatBasis u={target} invalid={targetIssues.length > 0} />
      {target.id === 38 ? <KnightResponseCase target={rawTarget} spearmanRow={knightSpearRow} monk={knightMonk} /> : null}
      <div className="ud-reverse-directory" data-t="reverse-counter-directory">
        <h3 className="ud-reverse-directory-title">对本单位有类别加成的单位（完整目录与筛选）</h3>
        <p className="ud-reverse-intro">按本单位的护甲类别查找，只列扣除该类护甲后贡献为正的形态。</p>
        <p className="ud-reverse-model">基础目录参考 · 文明仅筛可用性，数值未套文明、团队或自选科技加成。</p>
        <p className="ud-reverse-boundary">未评估射程、穿透／范围伤害、走位及特殊能力。没列出不代表不能应对；类别贡献不等于单次总伤害或胜负。</p>
        <p className="ud-reverse-summary" role="status" aria-live="polite" aria-atomic="true" data-t="reverse-counter-summary">
          {corePending ? (
            '正在重新核验目录资料。'
          ) : coreError ? (
            '目录资料核验失败；当前结果不完整。'
          ) : treesPending ? (
            '正在核对可用性筛选。'
          ) : result.state === 'availability-unknown' ? (
            '可用性尚未核实；当前结果不是零匹配。'
          ) : result.state === 'unreadable' ? (
            '类别资料无法解析；当前结果不是零匹配。'
          ) : result.state === 'partial' ? (
            <>
              当前保留 <span className="num nw">{queryCount} 项类别贡献</span>；部分资料无法解析。
            </>
          ) : (
            <>
              {filterActive ? '当前筛选' : '基础目录'}：<span className="num nw">{queryCount} 项类别贡献</span>。
            </>
          )}
        </p>
        {target.id === 331 && (
          <p className="ud-reverse-special" role="note">
            此形态使用目录打包护甲；进攻资料使用展开攻击。反向列表仅针对目录打包护甲，不代表展开态。
          </p>
        )}

        <div className="ud-reverse-controls">
          <div>
            <label>敌方文明</label>
            <CivPicker
              id="reverse-counter-civ"
              label="筛选敌方文明"
              value={filter.civ}
              allowed={civNames}
              none="不限"
              onChange={(civ) => onFilterChange({ ...filter, civ })}
            />
          </div>
          <div>
            <label htmlFor="reverse-counter-age">敌方时代</label>
            <select
              id="reverse-counter-age"
              value={filter.age ?? ''}
              onChange={(event) => onFilterChange({ ...filter, age: event.target.value ? Number(event.target.value) : null })}
            >
              <option value="">不限</option>
              {[1, 2, 3, 4].map((age) => (
                <option key={age} value={age}>
                  {AGE_ZH[age]}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="ud-btn" onClick={() => onFilterChange({ civ: '', age: null })}>
            清除筛选
          </button>
        </div>
        <p className="ud-reverse-age-note">时代表示截至该时代可用的形态，包含早期形态；不代表已研究科技。</p>
        {restoreNote && (
          <p className="ud-reverse-restore" role="status">
            {restoreNote}
          </p>
        )}
        {treesError && (
          <p className="ud-reverse-warning" role="alert">
            {treesPending
              ? '正在重试科技树资料；目录基础资料仍可查看。'
              : rawTrees
                ? '科技树结构无法解析，暂时不能判断筛选结果。'
                : '可用性资料加载失败，暂时不能判断筛选结果。'}
            <button type="button" className="ud-btn" onClick={retryTrees} disabled={treesPending}>
              {treesPending ? '正在重试…' : '重试目录资料'}
            </button>
          </p>
        )}
        {(result.state === 'partial' || result.state === 'unreadable' || corePending || coreError) && (
          <p className="ud-reverse-warning" role={coreError ? 'alert' : 'status'}>
            {corePending
              ? '正在重试目录资料；当前结果尚未重新核实。'
              : coreError
                ? '目录资料重试失败；当前结果不能视为完整。'
                : '查询数据部分或全部无法解析，可能是缓存结构异常；可重新读取并核验目录资料。'}
            <button type="button" className="ud-btn" onClick={retryCore} disabled={corePending}>
              {corePending ? '正在重试…' : '重试目录资料'}
            </button>
          </p>
        )}
        {targetDataWarning && (
          <p className="ud-reverse-warning" role="status">
            本单位攻击或护甲类别资料部分无法解析；异常值未补成 0，PK 核对已停用。
          </p>
        )}
        {result.state === 'availability-unknown' && !treesError && (
          <p className="ud-reverse-warning" role="status">
            {treesPending ? '正在核对可用性资料；目录基础资料仍可阅读。' : '科技树资料尚不可用，当前不能把筛选结果当作零匹配。'}
            {!treesPending && (
              <button type="button" className="ud-btn" onClick={retryTrees}>
                重试目录资料
              </button>
            )}
          </p>
        )}
        {result.problems.length > 0 && result.state !== 'availability-unknown' && (
          <div className="ud-reverse-warning" role={result.state === 'unreadable' ? 'alert' : 'status'}>
            {result.problems.map((problem) => (
              <p key={problem}>{problem}</p>
            ))}
          </div>
        )}
        {emptyPanelKind === 'base' ? <ReverseCounterEmptyState kind="base" /> : null}
        {emptyPanelKind === 'filtered' ? (
          <ReverseCounterEmptyState kind="filtered" targetName={target.zh} onClear={() => onFilterChange({ civ: '', age: null })} />
        ) : null}
        {!emptyPanelKind && partialEmpty ? <ReverseCounterEmptyState kind="partial" /> : null}
        {visibleGroups.map((group) => (
          <CounterGroup
            key={group.category}
            group={group}
            catalogMeta={catalogMeta}
            collapsed={collapsed.includes(group.category)}
            expanded={expandedRows.includes(group.category)}
            onToggle={() => onToggleGroup(group.category)}
            onExpandRows={() => onExpandRows(group.category)}
            onOpenPk={(id, buttonId) => onOpenPk(group.category, id, buttonId)}
            openPk={pkSummaryMode === 'filtered' && openPk?.category === group.category ? openPk.id : null}
            target={target}
            targetLabel={targetLabel}
            targetCiv={targetCiv}
            enemyCiv={filter.civ}
            age={filter.age}
            core={core}
            trees={trees}
            treesPending={treesPending}
            treesError={treesError}
            retryTrees={retryTrees}
            pkAllowed={pkAllowed}
            pkUnavailableReason={pkUnavailableReason}
            filterActive={filterActive}
            showNoRows={readyResults}
            returnFocus={onClosePk}
          />
        ))}
        {pkSummaryMode === 'retained' && openPk && basePkRow && (
          <RetainedPkSummary
            id={rowId(openPk.category, openPk.id)}
            row={basePkRow}
            buttonId={resolvePkButtonId(openPk.category, openPk.id)}
            target={target}
            targetLabel={targetLabel}
            counterLabel={reverseCounterUnitLabel(core, basePkRow.unit, catalogMeta)}
            buildingsText={reverseCounterBuildingsText(core, basePkRow, catalogMeta)}
            targetCiv={targetCiv}
            enemyCiv={filter.civ}
            age={filter.age}
            core={core}
            trees={trees}
            treesPending={treesPending}
            treesError={treesError}
            retryTrees={retryTrees}
            unresolved={treeAvailabilityUnresolved}
            returnFocus={onClosePk}
          />
        )}
        <p className="ud-reverse-footer">
          基础目录来源：DE <span className="num nw">{DATA_SOURCES.patch?.build ?? '待确认'}</span>
        </p>
      </div>
    </>
  );
}
