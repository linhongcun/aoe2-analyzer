/**
 * 战略页固定战例「问题列表 + 单组聚焦结论卡 + 按需原始明细」可复用视图（issue 2689）。
 * 零领域/sim2d 导入；样式局部限定在 .st-cs-*；切组默认收起明细、重复点当前题不折空、断点切换保持状态与同名焦点。
 */
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../../shared/ui/Icon';
import { useStrategyBreakpoint } from '../useStrategyBreakpoint';
import {
  FIXED_SAMPLES_INTRO,
  NEUTRAL_TARGET_LINE,
  assertNever,
  type StrategyAnyCaseStudyItem,
  type StrategyCaseDetailRow,
  type StrategyCaseStudySectionPrefix,
} from './strategyCaseStudyTypes';
import {
  DeterministicSiegeOutcomeBlock,
  DualSchemeOutcomeBlock,
  renderArenaTokens,
} from './StrategyCaseStudyExtraOutcomes';
import './strategy-case-study.css';

export interface StrategyCaseStudyViewerProps {
  readonly sectionPrefix: StrategyCaseStudySectionPrefix;
  readonly headingId: string;
  readonly heading: string;
  readonly items: readonly StrategyAnyCaseStudyItem[];
  readonly disabled: boolean;
  readonly disabledReason?: string;
  readonly fallbackDisabledReason: string;
  readonly introLines?: readonly string[];
  readonly missingHrefReason?: string;
  readonly useArenaTokens?: boolean;
  readonly variant?: 'default' | 'arena';
}

const TOKEN_RE =
  /(\d+(?:,\d{3})*(?:\.\d+)?\s*[–-]\s*\d+(?:,\d{3})*(?:\.\d+)?\s*秒|\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?:\d+|\d+(?:\.\d+)?×|\d+(?:,\d{3})*(?:\.\d+)?\s*(?:秒|资|HP|血|食|次|名|局|胜|组|骑|%|斥候|步弓|武士|掷矛|长矛|铁匠|科)|(?<![A-Za-z\d])\d+(?:,\d{3})*(?:\.\d+)?(?!D\b|\d))/gu;

const TECH_TOKEN_RE = /([^：、。；，\s]+(?:（[^）]*）)?[：、。；，]?)/gu;

function renderTokens(text: string): ReactNode {
  return text.split(TOKEN_RE).map((part, i) => (i % 2 === 1 ? <span key={i} className="num nw">{part}</span> : part));
}

function renderTechLine(text: string): ReactNode {
  const parts = text.match(TECH_TOKEN_RE);
  if (!parts) return text;
  return parts.map((part, i) => (
    <span key={i} className="nw">{i > 0 && <wbr />}{part}</span>
  ));
}

function getSafeViewportBounds(): { top: number; bottom: number } {
  const topbar = document.querySelector<HTMLElement>('header.topbar');
  const topbarRect = topbar?.isConnected ? topbar.getBoundingClientRect() : null;
  const top = (topbarRect && topbarRect.height > 0 ? Math.max(0, topbarRect.bottom) : 0) + 10;

  let bottom = window.innerHeight - 10;
  // 手机端 .calc-dock 常为 display: contents（高度 0），实际 fixed 吸底的是外层 .tool-head-actions.tool-head-dock-fixed（issue 2689）。
  const docks = document.querySelectorAll<HTMLElement>('.tool-head-actions.tool-head-dock-fixed, .calc-dock');
  for (const dock of docks) {
    if (!dock.isConnected || getComputedStyle(dock).position !== 'fixed') continue;
    const dockRect = dock.getBoundingClientRect();
    if (dockRect.height > 0) bottom = Math.min(bottom, dockRect.top - 10);
  }
  return { top, bottom };
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function scrollDelta(deltaY: number): void {
  if (Math.abs(deltaY) < 1) return;
  window.scrollBy({ top: deltaY, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

function ensureRangeVisible(topEl: Element | null, bottomEl: Element | null): void {
  if (!topEl || !bottomEl) return;
  const { top: safeTop, bottom: safeBottom } = getSafeViewportBounds();
  const topRect = topEl.getBoundingClientRect();
  const botRect = bottomEl.getBoundingClientRect();
  const span = botRect.bottom - topRect.top;
  const avail = safeBottom - safeTop;
  if (span <= avail) {
    if (topRect.top < safeTop) scrollDelta(Math.floor(topRect.top - safeTop));
    else if (botRect.bottom > safeBottom) scrollDelta(Math.ceil(botRect.bottom - safeBottom));
    return;
  }
  scrollDelta(Math.floor(topRect.top - safeTop));
}

interface PendingScrollAction {
  readonly kind: 'select' | 'details-open' | 'details-close';
  readonly id: string;
}

function renderOutcomeBlock(
  item: StrategyAnyCaseStudyItem,
  opts: {
    readonly sectionPrefix: string;
    readonly dualHrefs: readonly [string | null, string | null] | null;
    readonly fmt: (text: string) => ReactNode;
  },
): ReactNode {
  const { outcome } = item;
  const { fmt } = opts;
  switch (outcome.kind) {
    case 'comparison':
      return (
        <div className="st-cs-outcome is-comparison">
          <div className="st-cs-cmp-grid">
            {outcome.sides.map((side) => (
              <div
                key={side.label}
                className={`st-cs-cmp-side${side.isReplayTarget ? ' is-replay-target' : ''}`}
              >
                <div className="st-cs-cmp-head">
                  <Icon name={side.icon} className="ic" />
                  <span className="st-cs-cmp-label">{side.label}</span>
                  <span className="st-cs-cmp-sep" aria-hidden="true">·</span>
                  <span className="st-cs-cmp-tactic">{side.tactic}</span>
                </div>
                <div className="st-cs-cmp-result">
                  <span className="st-cs-winner">{side.winner}</span>
                  <span className="st-cs-win-count num nw">{side.wins} 胜</span>
                </div>
              </div>
            ))}
          </div>
          <p className="st-cs-metrics">{fmt(outcome.extraSummary)}</p>
          <p className="st-cs-sample-note">{fmt(outcome.sampleNote)}</p>
        </div>
      );
    case 'monte-carlo':
      return (
        <div className="st-cs-outcome">
          <div className={`st-cs-mc-sides${outcome.sides.length === 2 ? ' is-dual' : ''}`}>
            {outcome.sides.map((side) => (
              <div key={side.winner} className="st-cs-mc-side">
                <span className="st-cs-winner">{side.winner}</span>
                <span className="st-cs-win-count num nw">{side.wins} 胜</span>
              </div>
            ))}
          </div>
          <p className="st-cs-metrics">{fmt(outcome.metricsLine)}</p>
          <p className="st-cs-sample-note">{fmt(outcome.sampleNote)}</p>
        </div>
      );
    case 'deterministic':
      return (
        <div className="st-cs-outcome">
          <div className="st-cs-mc-sides">
            <span className="st-cs-winner">{outcome.winner}</span>
          </div>
          <p className="st-cs-metrics">{fmt(outcome.metricsLine)}</p>
          <p className="st-cs-sample-note">{fmt(outcome.sampleNote)}</p>
        </div>
      );
    case 'dual-scheme-monte-carlo':
      return (
        <DualSchemeOutcomeBlock
          outcome={outcome}
          sectionPrefix={opts.sectionPrefix}
          itemId={item.id}
          replayHrefs={opts.dualHrefs}
        />
      );
    case 'deterministic-siege':
      return <DeterministicSiegeOutcomeBlock outcome={outcome} />;
    default:
      return assertNever(outcome);
  }
}

function buildDetailRows(item: StrategyAnyCaseStudyItem): readonly StrategyCaseDetailRow[] {
  const { details } = item;
  switch (details.kind) {
    case 'comparison':
      return [
        { label: '封建编组', lines: details.matchupLines },
        { label: '双方科技', lines: details.techLines },
        { label: '费用', lines: [details.costLine] },
        { label: `拉扯 · 默认单局 · 种子 ${details.defaultSingleSeed}`, lines: [details.defaultSingleResult] },
        { label: '拉扯 · 另跑 10 局蒙特卡洛（不含首局）', lines: [details.batch10Result] },
        { label: '站桩 · 关闭拉扯', lines: [details.standGroundResult] },
        { label: '中性标靶', lines: [details.neutralTargetLine] },
      ];
    case 'monte-carlo': {
      const rows: StrategyCaseDetailRow[] = [
        { label: '封建编组', lines: details.matchupLines },
        { label: '双方科技', lines: details.techLines },
        { label: '费用', lines: [details.costLine] },
        { label: `默认单局 · 种子 ${details.defaultSingleSeed}`, lines: [details.defaultSingleResult] },
        { label: '另跑 10 局蒙特卡洛（不含首局）', lines: [details.batch10Result] },
      ];
      if (details.noteLine) rows.push({ label: '说明', lines: [details.noteLine] });
      rows.push({ label: '中性标靶', lines: [details.neutralTargetLine] });
      return rows;
    }
    case 'deterministic':
      return [
        { label: '封建编组', lines: details.matchupLines },
        { label: '双方科技', lines: details.techLines },
        { label: '费用', lines: [details.costLine] },
        { label: '确定性单局', lines: [details.deterministicResult] },
        { label: '说明', lines: [details.noteLine] },
        { label: '中性标靶', lines: [details.neutralTargetLine] },
      ];
    case 'dual-scheme-monte-carlo':
    case 'monte-carlo-arena':
    case 'deterministic-siege':
      return details.rows;
    default:
      return assertNever(details);
  }
}

export function StrategyCaseStudyViewer({
  sectionPrefix,
  headingId,
  heading,
  items,
  disabled,
  disabledReason,
  fallbackDisabledReason,
  introLines,
  missingHrefReason,
  useArenaTokens = false,
  variant = 'default',
}: StrategyCaseStudyViewerProps) {
  const fmt = useArenaTokens ? renderArenaTokens : renderTokens;
  const headerLines = introLines ?? [FIXED_SAMPLES_INTRO, NEUTRAL_TARGET_LINE];
  const isArena = variant === 'arena';
  const { isCompact } = useStrategyBreakpoint();
  const rootRef = useRef<HTMLDivElement>(null);
  const focusedIdRef = useRef<string | null>(null);
  const prevCompactRef = useRef(isCompact);
  const pendingScrollRef = useRef<PendingScrollAction | null>(null);

  const firstId = items[0]?.id ?? '';
  const [activeId, setActiveId] = useState<string>(firstId);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);

  const currentId = items.some((it) => it.id === activeId) ? activeId : firstId;

  const btnId = (id: string) => `${sectionPrefix}-cs-btn-${id}`;
  const panelId = (id: string) => `${sectionPrefix}-cs-panel-${id}`;
  const detailsBtnId = (id: string) => `${sectionPrefix}-cs-detail-btn-${id}`;
  const detailsPanelId = (id: string) => `${sectionPrefix}-cs-detail-panel-${id}`;
  const replayLinkId = (id: string) => `${sectionPrefix}-cs-replay-${id}`;

  // 断点切换（> 900px <-> <= 900px）时保留当前组、明细开合与同名控件焦点；仅原焦点属战例区且重排后离屏时就近滚入安全区。
  const reflowTimerRef = useRef<number>(0);
  const reflowRafRef = useRef<number>(0);

  const scheduleFocusEnsure = (targetId: string) => {
    window.cancelAnimationFrame(reflowRafRef.current);
    window.clearTimeout(reflowTimerRef.current);
    const run = () => {
      const target = document.getElementById(targetId);
      if (!target || !rootRef.current?.contains(target) || document.activeElement !== target) return;
      ensureRangeVisible(target, target);
    };
    // 跨断点与同档重排时 sibling 布局/表格换行与滚动锚定可能晚 1–2 帧完成，稳定帧后再复核一次（issue 2695）。
    reflowRafRef.current = window.requestAnimationFrame(() => {
      reflowRafRef.current = window.requestAnimationFrame(run);
    });
    reflowTimerRef.current = window.setTimeout(run, 100);
  };

  useLayoutEffect(() => {
    const changed = prevCompactRef.current !== isCompact;
    prevCompactRef.current = isCompact;
    if (!changed) return;
    const savedId = focusedIdRef.current;
    if (!savedId) return;
    const el = document.getElementById(savedId);
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
    }
    focusedIdRef.current = savedId;
    scheduleFocusEnsure(savedId);
    return () => {
      window.cancelAnimationFrame(reflowRafRef.current);
      window.clearTimeout(reflowTimerRef.current);
    };
  }, [isCompact]);

  // 同档重排（如桌面 1280 -> 901 或 900 -> 360）时，仅原焦点仍属战例区且重排后离屏才就近纠偏（issue 2695）。
  useEffect(() => {
    const onResize = () => {
      const savedId = focusedIdRef.current;
      if (!savedId) return;
      scheduleFocusEnsure(savedId);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.cancelAnimationFrame(reflowRafRef.current);
      window.clearTimeout(reflowTimerRef.current);
    };
  }, []);

  // 仅在用户主动切组或开合明细后的稳定帧做视口避让，不干扰初次挂载与条件联动。
  useEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending) return;
    pendingScrollRef.current = null;
    const raf = window.requestAnimationFrame(() => {
      if (pending.kind === 'select') {
        const headingEl = document.getElementById(btnId(pending.id));
        const panelEl = document.getElementById(panelId(pending.id));
        ensureRangeVisible(isCompact ? headingEl : panelEl, panelEl);
      } else if (pending.kind === 'details-open') {
        const toggleEl = document.getElementById(detailsBtnId(pending.id));
        const firstRow = document.querySelector(`#${detailsPanelId(pending.id)} .st-cs-detail-row`);
        ensureRangeVisible(toggleEl, firstRow ?? toggleEl);
      } else {
        const toggleEl = document.getElementById(detailsBtnId(pending.id));
        ensureRangeVisible(toggleEl, toggleEl);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  });

  const handleContainerFocus = (ev: ReactFocusEvent<HTMLDivElement>) => {
    if (ev.target instanceof HTMLElement && ev.target.id) {
      focusedIdRef.current = ev.target.id;
    }
  };

  const handleContainerBlur = (ev: ReactFocusEvent<HTMLDivElement>) => {
    const next = ev.relatedTarget as Node | null;
    if (!next || !rootRef.current?.contains(next)) {
      focusedIdRef.current = null;
    }
  };

  const handleSelect = (id: string) => {
    if (id === currentId) return;
    setActiveId(id);
    setDetailsOpen(false);
    pendingScrollRef.current = { kind: 'select', id };
  };

  const handleToggleDetails = (id: string) => {
    setDetailsOpen((prev) => {
      const next = !prev;
      pendingScrollRef.current = { kind: next ? 'details-open' : 'details-close', id };
      return next;
    });
  };

  const handleHeadingKeyDown = (ev: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const len = items.length;
    if (len === 0) return;
    let targetIndex = -1;
    if (ev.key === 'ArrowDown') targetIndex = (index + 1) % len;
    else if (ev.key === 'ArrowUp') targetIndex = (index - 1 + len) % len;
    else if (ev.key === 'Home') targetIndex = 0;
    else if (ev.key === 'End') targetIndex = len - 1;
    if (targetIndex < 0) return;
    ev.preventDefault();
    const targetItem = items[targetIndex];
    if (targetItem) document.getElementById(btnId(targetItem.id))?.focus();
  };

  const renderQuestionButton = (item: StrategyAnyCaseStudyItem, index: number) => {
    const isSelected = item.id === currentId;
    const idLabel = item.displayId ?? item.id;
    const iconName = isCompact
      ? (isSelected ? 'chevron-up' : 'chevron-down')
      : (isSelected ? 'check' : 'chevron-right');
    return (
      <h3 key={`h-${item.id}`} className="st-cs-q-heading">
        <button
          type="button"
          id={btnId(item.id)}
          className={`st-cs-q-btn${isSelected ? ' is-active' : ''}`}
          aria-expanded={isSelected}
          aria-controls={panelId(item.id)}
          aria-disabled={isSelected ? 'true' : undefined}
          onClick={() => handleSelect(item.id)}
          onKeyDown={(ev) => handleHeadingKeyDown(ev, index)}
        >
          {!isCompact && item.groupLabel ? (
            <span className="st-cs-q-heading-stack">
              <span className="st-cs-q-meta">
                <span className="st-cs-q-id num nw">{idLabel}</span>
                <span className="st-cs-q-group">{item.groupLabel}</span>
              </span>
              <span className="st-cs-q-text">{item.question}</span>
            </span>
          ) : (
            <>
              <span className="st-cs-q-id num nw">{idLabel}</span>
              <span className="st-cs-q-text">{item.question}</span>
            </>
          )}
          <Icon name={iconName} className="ic st-cs-q-icon" />
        </button>
      </h3>
    );
  };

  const renderPanel = (item: StrategyAnyCaseStudyItem) => {
    const isSelected = item.id === currentId;
    const idLabel = item.displayId ?? item.id;
    const isDualScheme = item.outcome.kind === 'dual-scheme-monte-carlo';
    const singleReplay = 'replay' in item ? item.replay : undefined;
    let dualHrefs: readonly [string | null, string | null] | null = null;
    let singleHref: string | null = null;
    if (isSelected && !disabled) {
      if (item.outcome.kind === 'dual-scheme-monte-carlo') {
        const h0 = item.outcome.schemes[0].href();
        const h1 = item.outcome.schemes[1].href();
        dualHrefs = h0 && h1 ? [h0, h1] : null;
      } else if (singleReplay) {
        singleHref = singleReplay.href();
      }
    }
    const linksAvailable = isDualScheme ? dualHrefs !== null : singleHref !== null;
    const detailRows = isSelected && detailsOpen ? buildDetailRows(item) : null;
    const reasonText = disabled
      ? (disabledReason ?? fallbackDisabledReason)
      : (missingHrefReason ?? fallbackDisabledReason);
    return (
      <div
        key={`p-${item.id}`}
        id={panelId(item.id)}
        role="region"
        aria-labelledby={btnId(item.id)}
        hidden={!isSelected}
        className="st-cs-panel"
      >
        {isSelected && (
          <>
            {isCompact && item.groupLabel && (
              <p className="st-cs-panel-group">{item.groupLabel}</p>
            )}
            <div className="st-cs-premise">
              {item.premise.map((line) => (
                <p key={line} className="st-cs-premise-line">{fmt(line)}</p>
              ))}
            </div>
            {renderOutcomeBlock(item, { sectionPrefix, dualHrefs, fmt })}
            <div className="st-cs-actions">
              <button
                type="button"
                id={detailsBtnId(item.id)}
                className="btn btn-secondary st-cs-btn st-cs-detail-btn"
                aria-expanded={detailsOpen}
                aria-controls={detailsPanelId(item.id)}
                aria-label={`${detailsOpen ? '收起明细' : '查看明细'}（${idLabel}）`}
                onClick={() => handleToggleDetails(item.id)}
              >
                <span>{detailsOpen ? '收起明细' : '查看明细'}</span>
                <Icon name={detailsOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
              </button>
              {!isDualScheme && singleHref && singleReplay ? (
                <Link
                  id={replayLinkId(item.id)}
                  className="btn btn-primary st-cs-btn st-cs-replay-link"
                  to={singleHref}
                  aria-label={singleReplay.ariaLabel}
                >
                  <span>{singleReplay.label}</span>
                  <Icon name="arrow-right" className="ic" />
                </Link>
              ) : !linksAvailable ? (
                <p className="st-cs-disabled-reason" role="status" aria-disabled="true">
                  {reasonText}
                </p>
              ) : null}
            </div>
            <div id={detailsPanelId(item.id)} className="st-cs-details" hidden={!detailsOpen}>
              {detailRows && (
                <dl className="st-cs-details-dl">
                  {detailRows.map((row) => (
                    <div key={row.label} className="st-cs-detail-row">
                      <dt>{fmt(row.label)}</dt>
                      <dd>
                        {row.lines.map((line) => (
                          <span key={line} className="st-cs-detail-line">
                            {row.label === '双方科技' ? renderTechLine(line) : fmt(line)}
                          </span>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <section
      className={`st-card st-cs-section${isArena ? ' is-arena' : ''}`}
      aria-labelledby={headingId}
      data-testid={`${sectionPrefix}-case-studies`}
    >
      <header className={`st-cs-header${isArena ? ' is-arena-header' : ''}`}>
        <h2 id={headingId}>{heading}</h2>
        {headerLines.map((line) => (
          <p key={line} className="st-cs-boundary">{fmt(line)}</p>
        ))}
      </header>
      <div
        ref={rootRef}
        className={isCompact ? 'st-cs-accordion' : 'st-cs-desktop'}
        onFocus={handleContainerFocus}
        onBlur={handleContainerBlur}
      >
        {isCompact ? (
          items.map((item, idx) => (
            <div key={item.id} className="st-cs-acc-item">
              {renderQuestionButton(item, idx)}
              {renderPanel(item)}
            </div>
          ))
        ) : (
          <>
            <div className="st-cs-list">
              {items.map((item, idx) => renderQuestionButton(item, idx))}
            </div>
            <div className="st-cs-stage">
              {items.map((item) => renderPanel(item))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
