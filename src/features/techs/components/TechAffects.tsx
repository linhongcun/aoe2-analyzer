import { useId, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { civByEn, type Core } from '../../../data';
import type { TechEffectEntry } from '../../../domain/techDetailView';
import type { Tech, Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { TECH_GROUP_TO_ZH, type TechGroupSlug, type TechTargetRef } from '../logic/techDetailQuery';
import { buildAffectedList, resolveSelectedAffectedRowKey, type AffectedRowItem } from '../logic/techDetailSummary';
import type { TechInlineSimResult } from '../logic/techInlineSimEngine';
import type { TechQualificationResult } from '../logic/techResearchEngine';
import { TechAffectsRow } from './TechAffectsRow';

const FOLD_THRESHOLD = 18;
const FOLD_VISIBLE = 8;

export interface TechAffectsProps {
  readonly tech: Tech;
  readonly core: Core;
  readonly entries: readonly TechEffectEntry[];
  readonly selectedCiv: string;
  readonly qualification: TechQualificationResult | null;
  readonly hasConditionError: boolean;
  readonly trees: Trees | null;
  readonly treesPending: boolean;
  readonly treesError: boolean;
  readonly researchPending: boolean;
  readonly researchError: boolean;
  readonly group: TechGroupSlug | null;
  readonly query: string;
  readonly selectedTarget: TechTargetRef | null;
  readonly activeRuleId: string | null;
  readonly simPending: boolean;
  readonly simError: boolean;
  readonly simResult: TechInlineSimResult | null;
  readonly excludedNotice: string;
  readonly forceExpandedAll: boolean;
  readonly forceExpandedLineKey: string | null;
  readonly onGroupChange: (group: TechGroupSlug | null) => void;
  readonly onQuerySubmit: (q: string) => void;
  readonly onClearFilters: () => void;
  readonly onSelectTarget: (targetToken: string | null, ruleId?: string | null) => void;
  readonly onClearCiv: () => void;
  readonly onJumpConditions: () => void;
  readonly onOpenCivPicker: () => void;
  readonly onSwitchAge: (age: number) => void;
  readonly onRetrySim: () => void;
  readonly onCaptureLeave: (opts: {
    rowKey: string;
    triggerSelector: string;
    expandedAll: boolean;
    expandedLineKey?: string;
    event: MouseEvent<HTMLAnchorElement>;
  }) => void;
}

export function TechAffects({
  tech,
  core,
  entries,
  selectedCiv,
  qualification,
  hasConditionError,
  treesPending,
  treesError,
  researchPending,
  researchError,
  group,
  query,
  selectedTarget,
  activeRuleId,
  simPending,
  simError,
  simResult,
  excludedNotice,
  forceExpandedAll,
  forceExpandedLineKey,
  onGroupChange,
  onQuerySubmit,
  onClearFilters,
  onSelectTarget,
  onClearCiv,
  onJumpConditions,
  onOpenCivPicker,
  onSwitchAge,
  onRetrySim,
  onCaptureLeave,
}: TechAffectsProps) {
  const searchInputId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const composingRef = useRef(false);
  const [draft, setDraft] = useState(query);
  const [observedQuery, setObservedQuery] = useState(query);
  if (observedQuery !== query) {
    setObservedQuery(query);
    setDraft(query);
  }

  const [expandedAllState, setExpandedAllState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const listScopeKey = `${tech.id}:${selectedCiv}:${group ?? ''}:${query}`;
  const expandedAll = forceExpandedAll || (expandedAllState.key === listScopeKey && expandedAllState.open);

  const [expandedLines, setExpandedLines] = useState<ReadonlySet<string>>(() => new Set());
  const isLineExpanded = (rowKey: string) => expandedLines.has(rowKey) || rowKey === forceExpandedLineKey;

  const civZh = selectedCiv ? (civByEn(selectedCiv)?.zh ?? selectedCiv) : null;

  const built = useMemo(
    () =>
      buildAffectedList({
        tech,
        entries,
        units: core.units,
        unitById: core.unitById,
        fam: core.fam,
        techs: core.techs,
        group,
        query,
        selectedTarget,
      }),
    [tech, entries, core.units, core.unitById, core.fam, core.techs, group, query, selectedTarget],
  );

  const selectedRowKey = useMemo(() => resolveSelectedAffectedRowKey(built.rows, selectedTarget, activeRuleId), [built.rows, selectedTarget, activeRuleId]);

  const selectedTargetRowIndex = useMemo(() => {
    if (!selectedRowKey) return -1;
    return built.rows.findIndex((row) => row.rowKey === selectedRowKey);
  }, [built.rows, selectedRowKey]);

  const shouldFold = !expandedAll && built.rows.length > FOLD_THRESHOLD && selectedTargetRowIndex < FOLD_VISIBLE;
  const visibleRows = useMemo(() => (shouldFold ? built.rows.slice(0, FOLD_VISIBLE) : built.rows), [built.rows, shouldFold]);

  const groupedVisible = useMemo(() => {
    const out: { ruleId: string; ruleKind: 'base' | 'combo'; rows: AffectedRowItem[] }[] = [];
    for (const row of visibleRows) {
      const prev = out[out.length - 1];
      if (prev && prev.ruleId === row.ruleId) {
        prev.rows.push(row);
      } else {
        out.push({ ruleId: row.ruleId, ruleKind: row.ruleKind, rows: [row] });
      }
    }
    return out;
  }, [visibleRows]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (composingRef.current) return;
    onQuerySubmit(draft.trim());
  };

  const handleClearSearch = () => {
    setDraft('');
    onQuerySubmit('');
    window.requestAnimationFrame(() => searchInputRef.current?.focus());
  };

  const toggleLine = (rowKey: string) => {
    setExpandedLines((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  if (hasConditionError) {
    return (
      <section id="affects" className="td-section ds-panel" aria-label="作用对象">
        <div className="td-section-head">
          <h2 tabIndex={-1}>作用对象</h2>
        </div>
        <div className="td-state-box ds-subcard" data-t="affects-blocked">
          <p>请先修正链接中的研究条件。</p>
          <button type="button" className="ds-cta-secondary" onClick={onJumpConditions}>
            查看研究条件
          </button>
        </div>
      </section>
    );
  }

  if (selectedCiv && (treesPending || researchPending)) {
    return (
      <section id="affects" className="td-section ds-panel" aria-label="作用对象">
        <div className="td-section-head">
          <h2 tabIndex={-1}>作用对象</h2>
        </div>
        <p className="td-kicker" role="status" data-t="affects-loading">
          正在核对当前文明的名单…
        </p>
      </section>
    );
  }

  if (selectedCiv && (treesError || researchError)) {
    return (
      <section id="affects" className="td-section ds-panel" aria-label="作用对象">
        <div className="td-section-head">
          <h2 tabIndex={-1}>作用对象</h2>
        </div>
        <div className="td-state-box ds-subcard" data-t="affects-error" role="alert">
          <p>无法读取当前文明的名单。</p>
          <button type="button" className="ds-cta-secondary" onClick={onJumpConditions}>
            查看研究条件
          </button>
        </div>
      </section>
    );
  }

  if (selectedCiv && qualification?.status === 'conflict') {
    return (
      <section id="affects" className="td-section ds-panel" aria-label="作用对象">
        <div className="td-section-head">
          <h2 tabIndex={-1}>作用对象</h2>
        </div>
        <div className="td-state-box ds-subcard" data-t="affects-conflict">
          <p>研究资格待核，暂不列出该文明的名单。</p>
          <button type="button" className="ds-cta-secondary" onClick={onJumpConditions}>
            查看研究条件
          </button>
        </div>
      </section>
    );
  }

  if (selectedCiv && qualification?.status === 'unavailable') {
    return (
      <section id="affects" className="td-section ds-panel" aria-label="作用对象">
        <div className="td-section-head">
          <h2 tabIndex={-1}>作用对象</h2>
        </div>
        <div className="td-state-box ds-subcard" data-t="affects-unavailable">
          <p>{`${civZh}无法研究${tech.zh}。`}</p>
          <button type="button" className="ds-cta-secondary" onClick={onJumpConditions}>
            查看研究条件
          </button>
        </div>
      </section>
    );
  }

  if (selectedCiv && qualification?.status === 'available' && built.totalScopeGroups === 0) {
    return (
      <section id="affects" className="td-section ds-panel" aria-label="作用对象">
        <div className="td-section-head">
          <h2 tabIndex={-1}>作用对象</h2>
        </div>
        <div className="td-state-box ds-subcard" data-t="affects-empty-civ">
          <p className="td-state-title">当前文明没有受益对象</p>
          <p className="td-kicker">可以研究这项科技，但没有名单中的对象。</p>
          <button type="button" className="ds-cta-secondary" onClick={onClearCiv}>
            清除文明
          </button>
        </div>
      </section>
    );
  }

  return (
    <section id="affects" className="td-section ds-panel" aria-label="作用对象">
      <div className="td-section-head">
        <h2 tabIndex={-1}>作用对象</h2>
        <span className="td-kicker">跨时代名单，按规则分组</span>
      </div>

      {excludedNotice && (
        <p className="td-notice-banner" role="status" data-t="target-excluded-notice">
          <Icon name="info" />
          <span>{excludedNotice}</span>
        </p>
      )}

      <div className="td-aff-controls">
        <form className="td-aff-search" role="search" aria-label="筛选作用对象" onSubmit={handleSearchSubmit}>
          <label className="sr-only" htmlFor={searchInputId}>
            搜索对象中英文名
          </label>
          <input
            ref={searchInputRef}
            id={searchInputId}
            type="search"
            className="td-aff-search-input"
            value={draft}
            placeholder="搜索对象中英文名"
            onChange={(e) => setDraft(e.target.value)}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
            }}
          />
          {draft && (
            <button type="button" className="td-aff-clear-input" aria-label="清空对象搜索词" onClick={handleClearSearch}>
              <Icon name="x" />
            </button>
          )}
          <button type="submit" className="td-aff-submit" aria-label="搜索对象">
            <Icon name="search" />
          </button>
        </form>

        {built.availableGroups.length > 1 && (
          <div className="td-aff-groups ds-wrap" role="group" aria-label="按对象类别筛选">
            <button type="button" className={`td-chip-btn${group === null ? ' is-on' : ''}`} aria-pressed={group === null} onClick={() => onGroupChange(null)}>
              全部
            </button>
            {built.availableGroups.map((slug) => (
              <button
                key={slug}
                type="button"
                className={`td-chip-btn${group === slug ? ' is-on' : ''}`}
                aria-pressed={group === slug}
                data-group={slug}
                onClick={() => onGroupChange(group === slug ? null : slug)}
              >
                {TECH_GROUP_TO_ZH[slug]}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="td-aff-meta" data-t="affects-count" role="status">
        <span>{civZh ?? '全部文明'}</span>
        <span> · </span>
        <span>
          {'命中 '}
          <span className="num nw">{`${built.rows.length} / ${built.totalScopeGroups} 组`}</span>
        </span>
        {query && (
          <span className="td-aff-active-q" data-t="active-object-query">
            {`关键词：${query}`}
          </span>
        )}
      </div>

      {built.rows.length === 0 ? (
        <div className="td-state-box ds-subcard" data-t="affects-filter-empty">
          <p className="td-state-title">没有符合筛选条件的对象</p>
          <p className="td-kicker">可更换关键词或类别，文明和时代将保留。</p>
          <button
            type="button"
            className="ds-cta-secondary"
            onClick={() => {
              onClearFilters();
              window.requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
          >
            清空对象筛选
          </button>
        </div>
      ) : (
        <div className="td-aff-list-wrap">
          <div className="td-aff-col-head" aria-hidden="true">
            <span>对象与档位</span>
            <span>类别</span>
            <span>效果</span>
            <span>前后值</span>
          </div>

          {groupedVisible.map((ruleGroup) => (
            <div className="td-aff-rule-group" key={ruleGroup.ruleId} data-t="affect-rule" data-kind={ruleGroup.ruleKind} data-rule={ruleGroup.ruleId}>
              {ruleGroup.rows.map((row) => (
                <TechAffectsRow
                  key={row.rowKey}
                  tech={tech}
                  row={row}
                  selectedCiv={selectedCiv}
                  selectedTarget={selectedTarget}
                  isSelected={row.rowKey === selectedRowKey}
                  tiersOpen={isLineExpanded(row.rowKey)}
                  expandedAll={expandedAll}
                  simPending={simPending}
                  simError={simError}
                  simResult={simResult}
                  onToggleLine={toggleLine}
                  onSelectTarget={onSelectTarget}
                  onOpenCivPicker={onOpenCivPicker}
                  onSwitchAge={onSwitchAge}
                  onRetrySim={onRetrySim}
                  onCaptureLeave={onCaptureLeave}
                />
              ))}
            </div>
          ))}

          {shouldFold && (
            <div className="td-fold-foot" data-t="affects-fold-foot">
              <span className="td-kicker">
                {'已列 '}
                <span className="num nw">{`${visibleRows.length}／共 ${built.rows.length} 组`}</span>
              </span>
              <button type="button" className="ds-cta-secondary td-expand-all-btn" onClick={() => setExpandedAllState({ key: listScopeKey, open: true })}>
                展开全部
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
