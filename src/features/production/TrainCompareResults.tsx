import { Fragment, useCallback, useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { civByEn } from '../../data';
import type { ProductionContext } from '../../domain/production';
import { CivIcon, CostView } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';
import { AppliedText, CompareNumberText } from './ProductionResources';
import type { TrainCompareConfig } from './trainCompareCodec';
import type { TrainCompareResult } from './trainCompareModel';
import {
  COMMON_UNAVAILABLE_REASON,
  defaultUnavailableExpanded,
  deriveTrainCompareBaseline,
  formatBaselineCostEntries,
  formatTrainNumber,
  groupTrainCompareRows,
  matchesSelectedCiv,
  partitionUnavailableEntries,
  type DecoratedTrainCompareRow,
} from './trainCompareView';

function ensureFocusVisible(el: HTMLElement): void {
  if (!el.matches(':focus-visible')) return;
  const table = el.closest('.train-compare-table');
  const heads = table ? [...table.querySelectorAll<HTMLElement>('thead > tr > th')] : [];
  const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  const stickyBottom = heads.length ? Math.max(...heads.map((th) => th.getBoundingClientRect().bottom)) : 0;
  const topLimit = Math.max(stickyBottom, topbarBottom);
  const dock = document.querySelector<HTMLElement>('.tool-head-actions');
  const dockStyle = dock ? getComputedStyle(dock) : null;
  const bottomLimit =
    dock && dockStyle && dockStyle.position === 'fixed' && dock.getBoundingClientRect().height > 0
      ? dock.getBoundingClientRect().top
      : window.innerHeight;
  const rect = el.getBoundingClientRect();
  const pad = 4;
  if (rect.top - pad < topLimit) {
    window.scrollBy({ top: rect.top - pad - topLimit, behavior: 'auto' });
  } else if (rect.bottom + pad > bottomLimit) {
    window.scrollBy({ top: rect.bottom + pad - bottomLimit, behavior: 'auto' });
  }
}

function BaselineRefSentence({
  baseline,
  targetCount,
  includeDetailsHint,
}: {
  baseline: NonNullable<ReturnType<typeof deriveTrainCompareBaseline>>;
  targetCount: number;
  includeDetailsHint?: boolean;
}) {
  const costEntries = formatBaselineCostEntries(baseline.cost);
  return (
    <p className="train-compare-ref">
      常规基准（无加成）为每个 <span className="num nw">{formatTrainNumber(baseline.seconds)} 秒</span>
      {costEntries.length > 0 && (
        <>
          、
          {costEntries.map((entry, idx) => (
            <Fragment key={entry.key}>
              {idx > 0 && ' '}
              <span className="num nw">
                {formatTrainNumber(entry.value)} {entry.unit}
              </span>
            </Fragment>
          ))}
        </>
      )}
      ，<span className="num nw">{targetCount} 个</span>共{' '}
      <span className="num nw">{formatTrainNumber(baseline.total)} 秒</span>。
      {includeDetailsHint !== false && '点文明名查看来源与限制。'}
    </p>
  );
}

export function TrainCompareResults({
  context,
  config,
  result,
  availableCount,
  resetToken,
}: {
  context: ProductionContext;
  config: TrainCompareConfig;
  result: TrainCompareResult;
  availableCount: number;
  resetToken: number;
}) {
  const baseId = useId();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchComposingRef = useRef(false);

  const [query, setQuery] = useState('');
  const [baseExpanded, setBaseExpanded] = useState(false);
  const [openDetailCivs, setOpenDetailCivs] = useState<ReadonlySet<string>>(() => new Set());
  const [searchOpenCivs, setSearchOpenCivs] = useState<ReadonlySet<string> | null>(null);
  const [unavailExpanded, setUnavailExpanded] = useState<boolean | null>(null);

  const civKey = result.civs.join(',');
  const resetScopeKey = `${resetToken}:${config.unit}:${result.civs.length === 0 ? 'empty' : 'active'}`;
  const [observedResetScope, setObservedResetScope] = useState(resetScopeKey);
  const [observedCivKey, setObservedCivKey] = useState(civKey);

  if (observedResetScope !== resetScopeKey) {
    setObservedResetScope(resetScopeKey);
    setObservedCivKey(civKey);
    setQuery('');
    setBaseExpanded(false);
    setOpenDetailCivs(new Set());
    setSearchOpenCivs(null);
    setUnavailExpanded(null);
  } else if (observedCivKey !== civKey) {
    setObservedCivKey(civKey);
    setUnavailExpanded(null);
  }

  const baseline = useMemo(
    () => deriveTrainCompareBaseline(context, config.unit, config.n),
    [context, config.unit, config.n],
  );
  const unitZh = baseline?.unitZh ?? context.core.unitById[config.unit]?.zh ?? String(config.unit);
  const groups = useMemo(
    () => groupTrainCompareRows(result, baseline, context),
    [result, baseline, context],
  );

  const trimmedQuery = query.trim().toLowerCase();
  const isSearching = trimmedQuery.length > 0;

  const matchedDiffRows = useMemo(
    () => (isSearching ? groups.diffRows.filter((item) => matchesSelectedCiv(item.row.civ, trimmedQuery)) : groups.diffRows),
    [groups.diffRows, isSearching, trimmedQuery],
  );
  const matchedBaseRows = useMemo(
    () => (isSearching ? groups.baseRows.filter((item) => matchesSelectedCiv(item.row.civ, trimmedQuery)) : groups.baseRows),
    [groups.baseRows, isSearching, trimmedQuery],
  );
  const matchedUnavailable = useMemo(
    () => (isSearching ? result.unavailable.filter((entry) => matchesSelectedCiv(entry.civ, trimmedQuery)) : result.unavailable),
    [result.unavailable, isSearching, trimmedQuery],
  );

  const activeOpenCivs = isSearching ? (searchOpenCivs ?? openDetailCivs) : openDetailCivs;

  const toggleDetail = useCallback(
    (civ: string) => {
      const updateSet = (prev: ReadonlySet<string>) => {
        const next = new Set(prev);
        if (next.has(civ)) next.delete(civ);
        else next.add(civ);
        return next;
      };
      if (isSearching) {
        setSearchOpenCivs((prev) => updateSet(prev ?? openDetailCivs));
      } else {
        setOpenDetailCivs(updateSet);
      }
    },
    [isSearching, openDetailCivs],
  );

  const clearSearch = useCallback((refocus = true) => {
    setQuery('');
    setSearchOpenCivs(null);
    if (refocus) {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, []);

  const handleSearchChange = (nextVal: string) => {
    const nextTrimmed = nextVal.trim();
    if (!isSearching && nextTrimmed.length > 0) {
      setSearchOpenCivs(new Set(openDetailCivs));
    } else if (nextTrimmed.length === 0) {
      setSearchOpenCivs(null);
    }
    setQuery(nextVal);
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && !searchComposingRef.current && query.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch(true);
    }
  };

  const handleFocusCapture = useCallback((event: FocusEvent<HTMLElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (!target.matches('button, input, summary, a')) return;
    window.requestAnimationFrame(() => {
      if (document.activeElement === target) ensureFocusVisible(target);
    });
  }, []);

  if (result.errors.length) {
    return (
      <p role="alert">
        <CompareNumberText text={result.errors.join(' ')} />
      </p>
    );
  }

  if (!result.civs.length) {
    return (
      <div className="train-compare-empty" data-testid="train-compare-empty">
        <p className="note">选择文明后对照。</p>
        {availableCount === 0 && (
          <p className="note">城堡时代暂无文明可在马厩训练{unitZh}。请更换对照单位。</p>
        )}
      </div>
    );
  }

  const totalSelected = result.civs.length;
  const availTotal = result.rows.length;
  const diffTotal = groups.diffRows.length;
  const baseTotal = groups.baseRows.length;
  const unavailTotal = result.unavailable.length;

  const matchedAvailCount = matchedDiffRows.length + matchedBaseRows.length;
  const matchedTotalCount = matchedAvailCount + matchedUnavailable.length;

  const showBaseMergeRow = !isSearching && baseTotal >= 2 && baseline !== null;
  const displayedRows: DecoratedTrainCompareRow[] = isSearching
    ? [...matchedDiffRows, ...matchedBaseRows]
    : baseTotal === 1
      ? [...groups.diffRows, ...groups.baseRows]
      : groups.diffRows;
  const expandedBaseRows = showBaseMergeRow && baseExpanded ? groups.baseRows : [];
  const hasTable = displayedRows.length > 0 || showBaseMergeRow;

  const unavailOpen = isSearching
    ? true
    : (unavailExpanded ?? defaultUnavailableExpanded(availTotal, unavailTotal));
  const { common: commonUnavail, special: specialUnavail } = partitionUnavailableEntries(matchedUnavailable);
  const unavailListId = `${baseId}-unavail-list`;

  const renderCivRow = (item: DecoratedTrainCompareRow) => {
    const { row, civZh, sublabel, diffs } = item;
    const detailId = `${baseId}-detail-${row.civ}`;
    const detailOpen = activeOpenCivs.has(row.civ);
    const isLongName = civZh.length >= 5;
    const memberId = `${baseId}-member-${row.civ}`;
    return (
      <tbody key={row.civ} id={memberId} data-testid="train-compare-row" data-civ={row.civ} className={item.isBase ? 'train-compare-base-member' : undefined}>
        <tr className="train-compare-data-row">
          <th scope="row" className="train-compare-civ-cell">
            <button
              type="button"
              className={`train-compare-civ-btn${isLongName ? ' is-long-name' : ''}`}
              aria-expanded={detailOpen}
              aria-controls={detailId}
              onClick={() => toggleDetail(row.civ)}
            >
              <span className="train-compare-emblem" aria-hidden="true">
                <CivIcon c={{ en: row.civ }} alt="" />
              </span>
              <span className="train-compare-civ-text">
                <span className="train-compare-civ-name">{civZh}</span>
                <span className={`train-compare-civ-sub${sublabel.startsWith('需') ? ' is-tech' : ''}`}>
                  {sublabel}
                </span>
                {sublabel !== '来源与限制' && <span className="sr-only">，来源与限制</span>}
              </span>
              <Icon name={detailOpen ? 'chevron-up' : 'chevron-down'} className="ic train-compare-chevron" />
            </button>
          </th>
          <td className="train-compare-metric-cell">
            <span className="num nw train-compare-val">{formatTrainNumber(row.line.seconds)} 秒</span>
            {diffs.interval && (
              <span className={`num nw train-compare-diff is-${diffs.interval.direction}`}>{diffs.interval.text}</span>
            )}
          </td>
          <td className="train-compare-metric-cell">
            <span className="train-compare-cost ds-wrap">
              <CostView c={row.line.cost} />
            </span>
            {diffs.costs.length > 0 && (
              <span className="train-compare-cost-diff">
                {diffs.costs.map((costDiff, idx) => (
                  <Fragment key={costDiff.key}>
                    {idx > 0 && <span className="train-compare-diff-sep">、</span>}
                    <span className={`num nw train-compare-diff is-${costDiff.direction}`}>{costDiff.text}</span>
                  </Fragment>
                ))}
              </span>
            )}
          </td>
          <td className="train-compare-metric-cell">
            <span className="num nw train-compare-val">{formatTrainNumber(row.total)} 秒</span>
            {diffs.total && (
              <span className={`num nw train-compare-diff is-${diffs.total.direction}`}>{diffs.total.text}</span>
            )}
          </td>
        </tr>
        <tr id={detailId} hidden={!detailOpen} className="train-compare-detail-row">
          <td colSpan={4} className="train-compare-details-cell">
            <div className="train-compare-detail-box">
              <h3>{civZh}的来源与限制</h3>
              <p>
                已计入训练/费用：
                {row.line.applied.length > 0 ? (
                  <AppliedText items={row.line.applied} />
                ) : (
                  '固定单位基础训练时间与费用，无额外已计入项。'
                )}
              </p>
              <p>
                城堡时代，所选形态已解锁；<span className="num nw">1 座马厩</span>，本时代可用生产相关科技已研究。不计研究时间和费用。
              </p>
              {row.warnings.length > 0 && (
                <ul>
                  {row.warnings.map((w) => (
                    <li key={w}>
                      <CompareNumberText text={w} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </td>
        </tr>
      </tbody>
    );
  };

  const renderSummary = () => {
    if (isSearching) return null;
    if (availTotal === 0) {
      return (
        <p className="train-compare-summary">
          所选 <span className="num nw">{totalSelected} 个</span>文明均不可用
        </p>
      );
    }
    if (availTotal === 1) {
      const onlyCiv = civByEn(result.rows[0]!.civ)?.zh ?? result.rows[0]!.civ;
      return <p className="train-compare-summary">仅{onlyCiv}可用</p>;
    }
    if (diffTotal === 0) {
      return (
        <p className="train-compare-summary">
          <span className="num nw">{availTotal} 个</span>文明的训练结果相同
        </p>
      );
    }
    if (baseTotal === 0) {
      return (
        <p className="train-compare-summary">
          <span className="num nw">{availTotal} 个</span>文明均与常规基准不同
        </p>
      );
    }
    return (
      <p className="train-compare-summary">
        <span className="num nw">{availTotal} 个</span>文明可用，<span className="num nw">{diffTotal} 个</span>有差异
      </p>
    );
  };

  const renderRef = () => {
    if (!hasTable) return null;
    if (isSearching) {
      if (matchedBaseRows.length === 0 && baseline) {
        return <BaselineRefSentence baseline={baseline} targetCount={config.n} />;
      }
      if (matchedDiffRows.length === 0) {
        return <p className="train-compare-ref">常规基准按无加成计算。点文明名查看来源与限制。</p>;
      }
      return <p className="train-compare-ref">差值相对无加成的常规基准。点文明名查看来源与限制。</p>;
    }
    if (availTotal === 1) {
      if (baseTotal === 1) {
        return <p className="train-compare-ref">常规基准按无加成计算。点文明名查看来源与限制。</p>;
      }
      if (baseline) return <BaselineRefSentence baseline={baseline} targetCount={config.n} />;
      return null;
    }
    if (diffTotal === 0) {
      return (
        <p className="train-compare-ref">
          常规基准按无加成计算。{baseExpanded ? '点文明名查看来源与限制。' : '展开后点文明名查看来源与限制。'}
        </p>
      );
    }
    if (baseTotal === 0 && baseline) {
      return <BaselineRefSentence baseline={baseline} targetCount={config.n} />;
    }
    return <p className="train-compare-ref">差值相对无加成的常规基准。点文明名查看来源与限制。</p>;
  };

  const baseControlsIds =
    showBaseMergeRow && baseExpanded ? groups.baseRows.map((item) => `${baseId}-member-${item.row.civ}`).join(' ') : undefined;

  return (
    <div className="train-compare-results-body" onFocusCapture={handleFocusCapture}>
      <p className="train-compare-meta">
        {unitZh} · 城堡时代 · <span className="num nw">1 座马厩</span> · 目标 <span className="num nw">{config.n} 个</span>
      </p>
      <div className="train-compare-toolbar">
        <div className="train-compare-summary-wrap">
          {renderSummary()}
          {isSearching && (
            <p className="train-compare-search-status" role="status" aria-live="polite">
              已选 <span className="num nw">{totalSelected} 个</span>文明，找到{' '}
              <span className="num nw">{matchedTotalCount} 个</span>
            </p>
          )}
        </div>
        <div className="train-compare-search">
          <Icon name="search" className="ic train-compare-search-icon" />
          <input
            ref={searchInputRef}
            type="text"
            enterKeyHint="search"
            autoComplete="off"
            aria-label="查找已选文明"
            placeholder="查找已选文明"
            value={query}
            onCompositionStart={() => {
              searchComposingRef.current = true;
            }}
            onCompositionEnd={(event) => {
              searchComposingRef.current = false;
              handleSearchChange(event.currentTarget.value);
            }}
            onChange={(event) => handleSearchChange(event.target.value)}
            onKeyDown={handleSearchKeyDown}
          />
          {query.length > 0 && (
            <button
              type="button"
              className="train-compare-search-clear"
              aria-label="清空查找"
              onClick={() => clearSearch(true)}
            >
              <Icon name="x" />
            </button>
          )}
        </div>
      </div>

      {isSearching && matchedTotalCount === 0 ? (
        <p className="note train-compare-no-match" data-testid="train-compare-no-match">
          已选文明中没有匹配项。请换个关键词或清空查找。
        </p>
      ) : (
        <>
          {renderRef()}
          {hasTable && (
            <table className="train-compare-table">
              <caption className="sr-only">
                {unitZh} · 城堡时代 · <span className="num nw">1 座马厩</span> · 目标 <span className="num nw">{config.n} 个</span>
              </caption>
              <thead>
                <tr>
                  <th scope="col">文明</th>
                  <th scope="col">单个间隔</th>
                  <th scope="col">单个费用</th>
                  <th scope="col">
                    <span className="num nw">{config.n} 个</span>总耗时
                  </th>
                </tr>
              </thead>
              {displayedRows.map(renderCivRow)}
              {showBaseMergeRow && baseline && (
                <tbody data-testid="train-compare-base" className="train-compare-base-group">
                  <tr
                    className={`train-compare-base-row${baseExpanded ? ' is-open' : ''}`}
                    onClick={() => setBaseExpanded((prev) => !prev)}
                  >
                    <th scope="row" className="train-compare-civ-cell">
                      <button
                        type="button"
                        className="train-compare-civ-btn train-compare-base-btn"
                        aria-expanded={baseExpanded}
                        aria-controls={baseControlsIds}
                        onClick={(event) => {
                          event.stopPropagation();
                          setBaseExpanded((prev) => !prev);
                        }}
                      >
                        <span className="train-compare-base-icon" aria-hidden="true">
                          <Icon name="users" />
                        </span>
                        <span className="train-compare-civ-text">
                          <span className="train-compare-civ-name">常规基准</span>
                          <span className="train-compare-civ-sub">
                            {baseExpanded ? '收起 ' : '展开 '}
                            <span className="num nw">{baseTotal} 国</span>
                          </span>
                        </span>
                        <Icon name={baseExpanded ? 'chevron-up' : 'chevron-down'} className="ic train-compare-chevron" />
                      </button>
                    </th>
                    <td className="train-compare-metric-cell">
                      <span className="num nw train-compare-val">{formatTrainNumber(baseline.seconds)} 秒</span>
                    </td>
                    <td className="train-compare-metric-cell">
                      <span className="train-compare-cost ds-wrap">
                        <CostView c={baseline.cost} />
                      </span>
                    </td>
                    <td className="train-compare-metric-cell">
                      <span className="num nw train-compare-val">{formatTrainNumber(baseline.total)} 秒</span>
                    </td>
                  </tr>
                </tbody>
              )}
              {expandedBaseRows.map(renderCivRow)}
            </table>
          )}
          {matchedUnavailable.length > 0 && (
            <section className="train-compare-unavailable-list" aria-label="不可用请求">
              <div className="train-compare-unavail-head">
                <h3>
                  所选形态不可用（<span className="num nw">{matchedUnavailable.length} 个</span>文明）
                </h3>
                {!isSearching && (
                  <button
                    type="button"
                    className="train-compare-unavail-toggle"
                    aria-expanded={unavailOpen}
                    aria-controls={unavailListId}
                    onClick={() => setUnavailExpanded((prev) => !(prev ?? defaultUnavailableExpanded(availTotal, unavailTotal)))}
                  >
                    <span>{unavailOpen ? '收起' : '展开'}</span>
                    <Icon name={unavailOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
                  </button>
                )}
              </div>
              {commonUnavail.length > 0 && <p className="train-compare-unavail-reason">{COMMON_UNAVAILABLE_REASON}</p>}
              <div id={unavailListId} hidden={!unavailOpen} className="train-compare-unavail-body">
                {commonUnavail.length > 0 && (
                  <ul className="train-compare-unavail-chips">
                    {commonUnavail.map((entry) => (
                      <li key={entry.civ} data-testid="train-compare-unavailable" data-civ={entry.civ}>
                        {civByEn(entry.civ)?.zh ?? entry.civ}
                      </li>
                    ))}
                  </ul>
                )}
                {specialUnavail.length > 0 && (
                  <ul className="train-compare-unavail-special">
                    {specialUnavail.map((entry) => (
                      <li key={entry.civ} data-testid="train-compare-unavailable" data-civ={entry.civ}>
                        <b>{civByEn(entry.civ)?.zh ?? entry.civ}</b>
                        <span>{entry.reason}</span>
                        {entry.warnings?.map((warning) => (
                          <p key={warning}>
                            <CompareNumberText text={warning} />
                          </p>
                        ))}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
