/** 共享 56 国定量比较表（issue 2681，支持 numeric/category/na 三态判别联合与中性守卫）。 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { civByEn } from '../../../data';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import {
  filterAndSortComparisonRows,
  isColumnSortable,
  type ComparisonSortState,
} from '../strategyComparisonFormat';
import type { StrategyCivComparisonColumn, StrategyCivComparisonTableProps } from '../strategyWorkbenchContract';
import { useStrategyBreakpoint } from '../useStrategyBreakpoint';
import { ComparisonCellView } from './StrategyCivComparisonCell';

const PARTICIPATES_LABEL: Readonly<Record<string, string>> = {
  calculated: '已计入',
  'reference-only': '仅参考',
  unverified: '未核实，未计入',
};

export function StrategyCivComparisonTable({
  model,
  selfCiv,
  onAssignCiv,
  onBackToWorkbench,
}: StrategyCivComparisonTableProps) {
  const uid = useId();
  const { isMobileTop } = useStrategyBreakpoint();
  const [filterKey, setFilterKey] = useState('all');
  const [query, setQuery] = useState('');
  const [composing, setComposing] = useState(false);
  const [expandedAll, setExpandedAll] = useState(false);
  const [openEvidenceCiv, setOpenEvidenceCiv] = useState<string | null>(null);
  const [sort, setSort] = useState<ComparisonSortState | null>(null);
  const [announce, setAnnounce] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const pendingFocusCivRef = useRef<string | null>(null);
  const pendingFocusEvCivRef = useRef<string | null>(null);
  const tableWrapRef = useRef<HTMLDivElement>(null);

  const initialCap = model.initialVisibleCount ?? 7;

  const filters = useMemo(() => {
    const out: { key: string; label: string }[] = [
      { key: 'all', label: model.allFilterLabel ?? '全部' },
      { key: 'featured', label: model.featuredFilterLabel ?? '相关加成' },
    ];
    for (const g of model.groupFilters) {
      if (!out.some((x) => x.key === g.key)) out.push(g);
    }
    return out;
  }, [model.allFilterLabel, model.featuredFilterLabel, model.groupFilters]);

  // 切路线/切题后自动让失效旧分组与排序列安全复位，杜绝 0/56 空表残留（issue 2681 R1 P2-2）。
  const activeFilterKey = filters.some((f) => f.key === filterKey) ? filterKey : 'all';
  const activeSort = sort && model.columns.some((c) => c.key === sort.colKey) ? sort : null;

  const filteredRows = useMemo(
    () => filterAndSortComparisonRows(model.rows, activeFilterKey, query, selfCiv, activeSort),
    [model.rows, activeFilterKey, query, selfCiv, activeSort],
  );

  const visibleRows = expandedAll || query.trim() !== '' || activeFilterKey !== 'all'
    ? filteredRows
    : filteredRows.slice(0, initialCap);
  const hiddenCount = Math.max(0, filteredRows.length - visibleRows.length);

  // 行重排后按 data-civ-en 恢复焦点，关闭依据后恢复焦点至原依据按钮。
  useEffect(() => {
    const civKey = pendingFocusCivRef.current;
    if (civKey) {
      pendingFocusCivRef.current = null;
      const btn = tableWrapRef.current?.querySelector<HTMLButtonElement>(`[data-civ-assign="${civKey}"]`);
      btn?.focus({ preventScroll: true });
    }
    const evCiv = pendingFocusEvCivRef.current;
    if (evCiv && openEvidenceCiv === null) {
      pendingFocusEvCivRef.current = null;
      const btn = tableWrapRef.current?.querySelector<HTMLButtonElement>(`[data-civ-ev="${evCiv}"]`);
      btn?.focus({ preventScroll: true });
    }
  }, [selfCiv, filteredRows, openEvidenceCiv]);

  const handleAssign = (civEn: string, civZh: string) => {
    pendingFocusCivRef.current = civEn;
    if (civEn === selfCiv) {
      setAnnounce(`当前已选${civZh}。`);
      return;
    }
    onAssignCiv(civEn);
    setAnnounce(`已代入${civZh}，推演已更新。`);
  };

  const toggleEvidence = (civEn: string) => {
    if (openEvidenceCiv === civEn) {
      pendingFocusEvCivRef.current = civEn;
      setOpenEvidenceCiv(null);
    } else {
      setOpenEvidenceCiv(civEn);
    }
  };

  const toggleSort = (col: StrategyCivComparisonColumn) => {
    if (!isColumnSortable(col, model.rows)) return;
    setSort((prev) => {
      if (!prev || prev.colKey !== col.key) {
        const defaultDir = col.direction === 'lower-better' ? 'asc' : 'desc';
        return { colKey: col.key, dir: defaultDir };
      }
      if (prev.dir === (col.direction === 'lower-better' ? 'asc' : 'desc')) {
        return { colKey: col.key, dir: prev.dir === 'asc' ? 'desc' : 'asc' };
      }
      return null;
    });
  };

  const clearFilters = () => {
    setFilterKey('all');
    setQuery('');
    setSort(null);
    searchInputRef.current?.focus();
  };

  const colCount = 3 + model.columns.length;
  const selfZh = civByEn(selfCiv)?.zh ?? selfCiv;

  return (
    <section id="strategy-civ-matrix" className="st-card st-cmp-section" aria-labelledby="st-matrix-heading">
      <div className="st-section-head">
        <div>
          <h2 id="st-matrix-heading" tabIndex={-1}>{model.title}</h2>
          <p className="st-muted">
            {model.subtitle ?? '选行只换己方文明。'}
          </p>
        </div>
        <button type="button" className="st-btn st-btn-ghost" onClick={onBackToWorkbench}>
          <Icon name="arrow-up" className="ic" />
          <span>返回推演台</span>
        </button>
      </div>

      <div className="st-cmp-meta-strip">
        <p className="st-cmp-meta-line">{model.activeConditionLine}</p>
        <p className="st-muted-xs">{model.axisOrScopeLine}</p>
        {model.baselines.length > 0 && (
          <div className="st-cmp-baselines">
            {model.baselines.map((b) => (
              <div key={b.id} className="st-cmp-baseline-item">
                <span className="st-cmp-baseline-tag">{b.label}</span>
                <span className="st-muted-xs">{b.conditionSummary}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {model.scopeBanner && (
        <div
          className={`st-cmp-scope-banner is-${model.scopeBanner.status ?? 'ready'}`}
          role={model.scopeBanner.status === 'error' ? 'alert' : 'status'}
          aria-busy={model.scopeBanner.status === 'loading' ? 'true' : undefined}
        >
          <span>{model.scopeBanner.message}</span>
          {model.scopeBanner.status === 'error' && model.scopeBanner.onRetry && (
            <button type="button" className="st-btn st-btn-secondary" onClick={model.scopeBanner.onRetry}>
              重新加载
            </button>
          )}
        </div>
      )}

      {model.rows.length === 0 && model.unavailableReason ? (
        <div className="st-empty-box">
          <p>{model.unavailableReason}</p>
          {model.unavailableAction && (
            <button type="button" className="st-btn st-btn-secondary" onClick={model.unavailableAction.onAction}>
              {model.unavailableAction.label}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="st-matrix-toolbar">
            <div className="st-filter-group" role="group" aria-label="按机制筛选">
              {filters.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className="st-chip"
                  aria-pressed={activeFilterKey === f.key}
                  onClick={() => setFilterKey(f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <label className="st-search-wrap">
              <Icon name="search" className="ic" />
              <input
                ref={searchInputRef}
                type="search"
                className="st-search-input"
                value={query}
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={() => setComposing(false)}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="中文、英文或拼音"
                aria-label="搜索文明（中文、英文或拼音）"
              />
              {query && (
                <button
                  type="button"
                  className="st-search-clear"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                >
                  <Icon name="x" className="ic" />
                </button>
              )}
            </label>
          </div>

          <div className="st-matrix-status" role="status" aria-live={composing ? 'off' : 'polite'}>
            <span className="num nw">{filteredRows.length} / {model.rows.length} 国</span> · 当前己方：{selfZh}
            {!composing && announce ? ` · ${announce}` : ''}
          </div>

          {filteredRows.length === 0 ? (
            <div className="st-empty-box">
              <p>没有匹配的文明。</p>
              <button type="button" className="st-btn st-btn-secondary" onClick={clearFilters}>
                清空筛选
              </button>
            </div>
          ) : (
            <>
              <div ref={tableWrapRef} className="st-cmp-table-wrap">
                <table className="st-cmp-table">
                  <caption className="st-sr-only">{model.title}</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="st-cmp-th-civ">己方文明</th>
                      <th scope="col" className="st-cmp-th-mech">机制与条件</th>
                      {model.columns.map((col) => {
                        const sortable = isColumnSortable(col, model.rows);
                        const isSorted = activeSort?.colKey === col.key;
                        return (
                          <th
                            key={col.key}
                            scope="col"
                            className="st-cmp-th-metric"
                            aria-sort={isSorted ? (activeSort.dir === 'asc' ? 'ascending' : 'descending') : sortable ? 'none' : undefined}
                          >
                            {sortable && !isMobileTop ? (
                              <button
                                type="button"
                                className="st-cmp-sort-btn"
                                onClick={() => toggleSort(col)}
                              >
                                <span>{col.label}</span>
                                <Icon name={isSorted ? (activeSort.dir === 'asc' ? 'arrow-up' : 'arrow-down') : 'arrow-up-down'} className="ic" />
                              </button>
                            ) : (
                              <span>{col.label}</span>
                            )}
                            <span className="st-cmp-col-hint">{col.hint}</span>
                          </th>
                        );
                      })}
                      <th scope="col" className="st-cmp-th-ev">依据</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => {
                      const civObj = civByEn(row.civEn);
                      const isSelf = row.civEn === selfCiv;
                      const evOpen = openEvidenceCiv === row.civEn;
                      const evId = `${uid}-ev-${row.civEn}`;
                      return (
                        <FragmentRow
                          key={row.civEn}
                          row={row}
                          civObj={civObj}
                          isSelf={isSelf}
                          columns={model.columns}
                          colCount={colCount}
                          evOpen={evOpen}
                          evId={evId}
                          onAssign={handleAssign}
                          onToggleEvidence={toggleEvidence}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {query.trim() === '' && activeFilterKey === 'all' && filteredRows.length > initialCap && (
                <button
                  type="button"
                  className="st-expand-btn st-cmp-expand-btn"
                  aria-expanded={expandedAll}
                  onClick={() => setExpandedAll((v) => !v)}
                >
                  <span>{expandedAll ? '收起' : `查看全部 ${filteredRows.length} 国`}</span>
                  <Icon name={expandedAll ? 'chevron-up' : 'chevron-down'} className="ic" />
                </button>
              )}
              {hiddenCount > 0 && expandedAll && (
                <span className="st-sr-only">已展开全部文明</span>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

function FragmentRow({
  row,
  civObj,
  isSelf,
  columns,
  colCount,
  evOpen,
  evId,
  onAssign,
  onToggleEvidence,
}: {
  readonly row: StrategyCivComparisonTableProps['model']['rows'][number];
  readonly civObj: ReturnType<typeof civByEn>;
  readonly isSelf: boolean;
  readonly columns: StrategyCivComparisonTableProps['model']['columns'];
  readonly colCount: number;
  readonly evOpen: boolean;
  readonly evId: string;
  readonly onAssign: (civEn: string, civZh: string) => void;
  readonly onToggleEvidence: (civEn: string) => void;
}) {
  return (
    <>
      <tr
        data-civ-en={row.civEn}
        className={`st-cmp-row${isSelf ? ' is-self' : ''}`}
        onClick={() => onAssign(row.civEn, row.civZh)}
      >
        <th scope="row" className="st-cmp-cell-civ" data-label="己方文明">
          <button
            type="button"
            className="st-cmp-civ-btn"
            data-civ-assign={row.civEn}
            aria-pressed={isSelf}
            onClick={(e) => {
              e.stopPropagation();
              onAssign(row.civEn, row.civZh);
            }}
          >
            <CivIcon c={civObj ?? { en: row.civEn }} />
            <span className="st-cmp-civ-name">{row.civZh}</span>
            {isSelf && <span className="st-role-tag is-self">己方</span>}
          </button>
        </th>
        <td className="st-cmp-cell-mech" data-label="机制与条件">
          <p className="st-cmp-mech-text">{row.mechanism}</p>
          {row.conditionNote && <p className="st-cmp-cond-note">{row.conditionNote}</p>}
          {row.sideBadges && row.sideBadges.length > 0 && (
            <div className="st-cmp-badges">
              {row.sideBadges.map((b, idx) => (
                <span key={`${b.label}-${idx}`} className={`st-cmp-badge is-${b.kind}`} title={b.detail}>
                  {b.label}
                </span>
              ))}
            </div>
          )}
        </td>
        {columns.map((col) => (
          <td key={col.key} className="st-cmp-cell-metric" data-label={col.label}>
            <ComparisonCellView cell={row.cells[col.key]} col={col} />
          </td>
        ))}
        <td className="st-cmp-cell-ev" data-label="依据">
          {row.evidenceItems.length > 0 && (
            <button
              type="button"
              className="st-mini-btn st-cmp-ev-btn"
              data-civ-ev={row.civEn}
              aria-expanded={evOpen}
              aria-controls={evId}
              aria-label={`${row.civZh}依据`}
              onClick={(e) => {
                e.stopPropagation();
                onToggleEvidence(row.civEn);
              }}
            >
              依据
            </button>
          )}
        </td>
      </tr>
      {evOpen && row.evidenceItems.length > 0 && (
        <tr id={evId} className="st-cmp-ev-row">
          <td colSpan={colCount}>
            <div className="st-cmp-ev-panel">
              {row.evidenceItems.map((ev) => (
                <dl key={ev.id} className="st-evidence-dl">
                  <div><dt>对象</dt><dd>{ev.subject}</dd></div>
                  <div><dt>适用条件</dt><dd>{ev.condition}</dd></div>
                  <div><dt>实际数值</dt><dd>{ev.dataBasis}</dd></div>
                  <div><dt>数据来源</dt><dd>{ev.sourceLabel}（{ev.version}）</dd></div>
                  <div>
                    <dt>是否计入</dt>
                    <dd>
                      {PARTICIPATES_LABEL[ev.participates] ?? ev.participates}
                      {ev.uncalculatedReason ? ` · ${ev.uncalculatedReason}` : ''}
                    </dd>
                  </div>
                </dl>
              ))}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
