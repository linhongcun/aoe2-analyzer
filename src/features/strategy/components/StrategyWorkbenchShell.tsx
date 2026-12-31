/**
 * 战略工作台共享结论先行壳层（issue 2644 / issue 2681）。
 * 单一自然 DOM 顺序：顶部选择 → 窄屏条件摘要条 → 条件区（桌面左栏吸顶）→ 结果区 → 56 国比较 → 地图统计与工具。
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { StrategyCivHighlight, StrategyColumnMeta } from '../../../data/mapStrategies';
import type { StrategyMapId, StrategyTopicSlug } from '../../../domain/strategyRoute';
import { CalcDock } from '../../../shared/ui/CalcDock';
import { Icon } from '../../../shared/ui/Icon';
import { ToolPageHeader } from '../../../shared/ui/ToolPageHeader';
import { deriveFallbackConditionSummary, focusStrategyErrorField } from '../strategyPageHelpers';
import type { StrategyWorkbenchShellProps } from '../strategyWorkbenchContract';
import { useStrategyBreakpoint } from '../useStrategyBreakpoint';
import { StrategyCivComparisonTable } from './StrategyCivComparisonTable';
import { StrategyCivMatrix } from './StrategyCivMatrix';
import { StrategyEvidenceFooter } from './StrategyEvidenceFooter';
import { StrategyPhysicalStrip } from './StrategyPhysicalStrip';
import { StrategyTopSelectors } from './StrategyTopSelectors';
import '../strategy-topics.css';
import '../strategy-workbench-ui.css';

function getStrategyScrollBehavior(): ScrollBehavior {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

function scrollAndFocusStrategyResults(): void {
  const el = document.getElementById('strategy-results');
  el?.scrollIntoView({ behavior: getStrategyScrollBehavior(), block: 'start' });
  el?.focus({ preventScroll: true });
}

export interface StrategyShellMetaProps {
  readonly mapTitle: string;
  readonly mapOptions?: readonly { readonly mapId: StrategyMapId; readonly title: string; readonly topicCount?: number }[];
  readonly topicOptions: readonly { readonly slug: StrategyTopicSlug; readonly shortTitle: string; readonly title?: string; readonly question?: string }[];
  readonly columns?: readonly [StrategyColumnMeta, StrategyColumnMeta, StrategyColumnMeta];
  readonly highlights?: readonly StrategyCivHighlight[];
  readonly boundaries?: readonly string[];
  readonly sourceSummaryLine?: string;
  readonly headerDescription?: string;
  readonly onBackToWorkbench?: () => void;
  readonly controlsOpenOverride?: boolean;
  readonly onControlsOpenChange?: (open: boolean) => void;
}

export function StrategyWorkbenchShell({
  shared,
  renderModel,
  invalidFields,
  notices,
  busyMessage,
  topicPending = false,
  failureBanner,
  controlsSlot,
  resultsSlot,
  civComparisonSlot,
  onSelectMap,
  onSelectTopic,
  onSelectSize,
  onAssignCivFromMatrix,
  onCopyShareUrl,
  shareUrlForManualCopy,
  onResetTopic,
  mapTitle,
  mapOptions,
  topicOptions,
  columns,
  highlights,
  boundaries,
  sourceSummaryLine,
  headerDescription,
  onBackToWorkbench,
  controlsOpenOverride,
  onControlsOpenChange,
}: StrategyWorkbenchShellProps & StrategyShellMetaProps) {
  const { isCompact, isMobileTop } = useStrategyBreakpoint();
  const manualCopyInputRef = useRef<HTMLInputElement>(null);
  const controlsPanelRef = useRef<HTMLDivElement>(null);
  const prevCompactRef = useRef(isCompact);
  const prevInvalidLenRef = useRef(invalidFields.length);
  const hadFocusInsideControlsRef = useRef(false);
  const deferredTopIdRef = useRef<string | null>(null);
  const userMovedAwayRef = useRef(false);
  const pendingScrollToResultsRef = useRef(false);

  const [internalOpen, setInternalOpen] = useState<boolean>(() => invalidFields.length > 0);
  const [customLimitsOpen, setCustomLimitsOpen] = useState(false);
  const didColdInvalidFocusRef = useRef(false);
  const mobileControlsOpen = controlsOpenOverride ?? internalOpen;
  const setMobileControlsOpen = (next: boolean) => {
    setInternalOpen(next);
    onControlsOpenChange?.(next);
  };

  // 冷开带坏参时（仅在焦点尚停留 BODY 时），主动落焦到「恢复默认条件」避免键盘焦点悬空（issue 2681 R1 P2-1）。
  useEffect(() => {
    if (didColdInvalidFocusRef.current || invalidFields.length === 0) return;
    didColdInvalidFocusRef.current = true;
    if (typeof document === 'undefined' || document.activeElement !== document.body) return;
    document.getElementById('st-banner-reset')?.focus({ preventScroll: true });
  }, [invalidFields.length]);

  // 坏参从 0 变为 >0 时自动展开真实 state；最后一条错误修复归 0 时绝不自动收起，保留用户当前焦点。
  useLayoutEffect(() => {
    const prevLen = prevInvalidLenRef.current;
    prevInvalidLenRef.current = invalidFields.length;
    if (prevLen === 0 && invalidFields.length > 0) {
      pendingScrollToResultsRef.current = false;
      setInternalOpen(true);
      onControlsOpenChange?.(true);
    }
  }, [invalidFields.length, onControlsOpenChange]);

  // 紧凑端收起条件面板提交隐藏布局后，再滚动并落焦结果区，避免按展开态旧坐标过滚（issue 2737）。
  useLayoutEffect(() => {
    if (!pendingScrollToResultsRef.current || (isCompact && mobileControlsOpen)) return;
    pendingScrollToResultsRef.current = false;
    scrollAndFocusStrategyResults();
  }, [isCompact, mobileControlsOpen]);

  // 1280 -> 900 跨断点时，若活动焦点或已打开的弹层触发器位于条件区内，立即锁存展开避免焦点落回 BODY。
  useLayoutEffect(() => {
    const wasCompact = prevCompactRef.current;
    prevCompactRef.current = isCompact;
    if (!wasCompact && isCompact) {
      const panel = controlsPanelRef.current;
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const focusInside = Boolean(panel && (hadFocusInsideControlsRef.current || (active && panel.contains(active))));
      const expandedTriggerInside = Boolean(panel?.querySelector('[aria-expanded="true"]'));
      if (focusInside || expandedTriggerInside) {
        setInternalOpen(true);
        onControlsOpenChange?.(true);
      }
    }
  }, [isCompact, onControlsOpenChange]);

  // 若懒加载顶部下拉触发器未在 3 帧内挂出，先兜底聚焦重置按钮，挂出后（用户未主动移焦）补焦目标触发器。
  useEffect(() => {
    const targetId = deferredTopIdRef.current;
    if (!targetId) return;
    let cancelled = false;
    let frames = 0;
    const onManualFocus = (ev: FocusEvent) => {
      const el = ev.target as HTMLElement | null;
      if (el && el.id !== 'st-banner-reset' && el.id !== targetId) {
        userMovedAwayRef.current = true;
      }
    };
    document.addEventListener('focusin', onManualFocus);
    const tick = () => {
      if (cancelled) return;
      const el = document.getElementById(targetId);
      if (el) {
        deferredTopIdRef.current = null;
        if (!userMovedAwayRef.current) el.focus({ preventScroll: true });
        return;
      }
      frames += 1;
      if (frames === 3 && !userMovedAwayRef.current) {
        document.getElementById('st-banner-reset')?.focus({ preventScroll: true });
      }
      if (frames < 120) window.requestAnimationFrame(tick);
    };
    const rafId = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('focusin', onManualFocus);
    };
  }, [invalidFields]);

  const copyDisabled = renderModel.copyDisabled || invalidFields.length > 0;

  const focusMatrix = () => {
    pendingScrollToResultsRef.current = false;
    const el = document.getElementById('st-matrix-heading');
    el?.scrollIntoView({ behavior: getStrategyScrollBehavior(), block: 'start' });
    el?.focus({ preventScroll: true });
  };

  const focusFirstError = () => {
    pendingScrollToResultsRef.current = false;
    if (isCompact) setMobileControlsOpen(true);
    userMovedAwayRef.current = false;
    const needsExpand = isCompact && !mobileControlsOpen;
    if (!needsExpand) {
      const res = focusStrategyErrorField(invalidFields, renderModel.firstErrorFieldId, getStrategyScrollBehavior());
      if (res.deferredTopId) deferredTopIdRef.current = res.deferredTopId;
      return;
    }
    window.requestAnimationFrame(() => {
      const res = focusStrategyErrorField(invalidFields, renderModel.firstErrorFieldId, getStrategyScrollBehavior());
      if (res.deferredTopId) deferredTopIdRef.current = res.deferredTopId;
    });
  };

  const openControlsAndFocusCiv = () => {
    pendingScrollToResultsRef.current = false;
    setMobileControlsOpen(true);
    window.requestAnimationFrame(() => {
      const target = document.getElementById('strategy-civ-self');
      target?.scrollIntoView({ behavior: getStrategyScrollBehavior(), block: 'center' });
      target?.focus({ preventScroll: true });
    });
  };

  const closeControlsToToggle = () => {
    pendingScrollToResultsRef.current = false;
    document.getElementById('st-cond-toggle')?.focus({ preventScroll: true });
    setMobileControlsOpen(false);
  };

  const closeControlsToResults = () => {
    if (isCompact && mobileControlsOpen) {
      pendingScrollToResultsRef.current = true;
      setMobileControlsOpen(false);
      return;
    }
    pendingScrollToResultsRef.current = false;
    scrollAndFocusStrategyResults();
  };

  const handlePrimaryDockClick = () => {
    if (invalidFields.length > 0) {
      focusFirstError();
      return;
    }
    if (isMobileTop && !mobileControlsOpen) {
      openControlsAndFocusCiv();
      return;
    }
    closeControlsToResults();
  };

  const handleCopyClick = () => {
    void onCopyShareUrl().then((ok) => {
      if (!ok) window.requestAnimationFrame(() => manualCopyInputRef.current?.select());
    });
  };

  const handleBack = onBackToWorkbench ?? (() => {
    if (isCompact) {
      openControlsAndFocusCiv();
      return;
    }
    document.getElementById('strategy-civ-self')?.focus({ preventScroll: false });
  });

  const handleSectionKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Escape' || !isCompact || !mobileControlsOpen) return;
    if (document.querySelector('.cp-panel, [role="dialog"]')) return;
    e.preventDefault();
    closeControlsToToggle();
  };

  const summaryText = renderModel.conditionSummary ?? deriveFallbackConditionSummary(shared);
  const controlsHidden = isCompact && !mobileControlsOpen;
  const primaryLabel = invalidFields.length > 0
    ? '修正条件'
    : isMobileTop
      ? (mobileControlsOpen ? '看结果' : '改条件')
      : '看结果';
  const primaryIcon = invalidFields.length > 0
    ? 'triangle-alert'
    : isMobileTop && !mobileControlsOpen
      ? 'filter'
      : 'arrow-down';

  return (
    <section id="strategy-page" className="pane st-page" onKeyDown={handleSectionKeyDown}>
      <ToolPageHeader
        title="战略"
        description={headerDescription ?? '选地图和问题，看看这套方案要花多少时间和资源。'}
        dock={
          <CalcDock
            actions={[
              { actionId: 'copy', label: isMobileTop ? '复制' : '复制方案', icon: 'copy', disabled: copyDisabled, onClick: handleCopyClick },
              { actionId: 'reset', label: '重置', icon: 'rotate-ccw', onClick: onResetTopic },
              { actionId: 'matrix', label: isMobileTop ? '文明' : '文明比较', icon: 'users', onClick: focusMatrix },
              { actionId: 'primary-nav', label: primaryLabel, icon: primaryIcon, primary: true, onClick: handlePrimaryDockClick },
            ]}
          />
        }
      />

      {shareUrlForManualCopy && (
        <div className="st-banner st-banner-warn" role="status">
          <span>复制失败，请手动复制下方链接。</span>
          <input ref={manualCopyInputRef} type="text" readOnly value={shareUrlForManualCopy} className="st-manual-copy" aria-label="方案链接" />
        </div>
      )}

      {(invalidFields.length > 0 || failureBanner) && (
        <div className="st-banner st-banner-bad" role="alert">
          <Icon name="triangle-alert" className="ic" />
          <div className="st-banner-copy">
            {invalidFields.length > 0 && (
              <span>
                {invalidFields.map((f) => (f.reason.includes('不支持对手文明参数') || f.reason.startsWith('参数 ') || f.reason.startsWith('链接（') ? f.reason : `${f.label}（${f.reason}）`)).join(' ')}
                {' '}已保留有效条件，暂停复制方案和工具链接。
              </span>
            )}
            {failureBanner && <span>{failureBanner.message}</span>}
          </div>
          {failureBanner && (
            <button type="button" className="st-btn st-btn-secondary" onClick={failureBanner.onRetry}>重试</button>
          )}
          {(invalidFields.length > 0 || failureBanner?.onResetDefault) && (
            <button id="st-banner-reset" type="button" className="st-btn st-btn-secondary" onClick={failureBanner?.onResetDefault ?? onResetTopic}>恢复默认条件</button>
          )}
        </div>
      )}

      {(notices.length > 0 || renderModel.statusAnnouncement) && (
        <p className="st-live-status" role="status" aria-live="polite">
          {notices.join(' ')} {renderModel.statusAnnouncement}
        </p>
      )}

      <StrategyTopSelectors
        map={shared.map}
        topic={shared.topic}
        size={shared.size}
        mapTitle={mapTitle}
        mapOptions={mapOptions}
        topicOptions={topicOptions}
        topicPending={topicPending}
        hasAnyInvalid={invalidFields.length > 0}
        invalidParams={{
          map: invalidFields.some((f) => f.param === 'map'),
          topic: invalidFields.some((f) => f.param === 'topic'),
          size: invalidFields.some((f) => f.param === 'size'),
        }}
        onSelectMap={onSelectMap}
        onSelectTopic={onSelectTopic}
        onSelectSize={onSelectSize}
      />

      <div className="st-topic-wrap">
        <div className="st-cond-summary-bar" role="region" aria-label={renderModel.conditionSummaryAriaLabel ?? '当前条件摘要'}>
          <span className="st-cond-summary-text">{summaryText}</span>
          <button
            id="st-cond-toggle"
            type="button"
            className="st-btn st-btn-secondary st-cond-toggle-btn"
            aria-expanded={mobileControlsOpen}
            aria-controls="st-controls-panel"
            onClick={() => (mobileControlsOpen ? closeControlsToToggle() : openControlsAndFocusCiv())}
          >
            <span>{mobileControlsOpen ? '收起' : '改条件'}</span>
            <Icon name={mobileControlsOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
          </button>
        </div>

        <div className="st-workbench-grid">
          <div
            ref={controlsPanelRef}
            id="st-controls-panel"
            className="st-controls-rail"
            hidden={controlsHidden}
            onFocusCapture={() => { hadFocusInsideControlsRef.current = true; }}
            onBlurCapture={(e) => {
              const next = e.relatedTarget as Node | null;
              if (!next || !controlsPanelRef.current?.contains(next)) {
                hadFocusInsideControlsRef.current = false;
              }
            }}
          >
            {controlsSlot}
            {isCompact && mobileControlsOpen && (
              <div className="st-mobile-controls-actions">
                <button type="button" className="st-btn st-btn-ghost" onClick={closeControlsToToggle}>收起</button>
                <button type="button" className="st-btn st-btn-secondary" onClick={closeControlsToResults}>收起并看结果</button>
              </div>
            )}
          </div>
          <div id="strategy-results" className="st-results" tabIndex={-1}>
            {resultsSlot}
          </div>
        </div>

        {civComparisonSlot !== undefined ? (
          civComparisonSlot
        ) : renderModel.civComparison !== undefined ? (
          <StrategyCivComparisonTable
            model={renderModel.civComparison}
            selfCiv={shared.civ}
            onAssignCiv={onAssignCivFromMatrix}
            onBackToWorkbench={handleBack}
          />
        ) : (
          columns && highlights && (
            <StrategyCivMatrix
              columns={columns}
              highlights={highlights}
              rows56={renderModel.matrixRows56}
              selfCiv={shared.civ}
              matrixSummaryLine={renderModel.matrixSummaryLine}
              onAssignCiv={onAssignCivFromMatrix}
              onBackToWorkbench={handleBack}
            />
          )
        )}

        {renderModel.physicalCustomBody !== undefined ? (
          <section
            className="st-card st-physical"
            aria-label={renderModel.physicalSectionTitle ?? '地图物理条件'}
            aria-busy={busyMessage ? 'true' : undefined}
          >
            {renderModel.physicalSectionTitle && (
              <h2 className="st-physical-title">{renderModel.physicalSectionTitle}</h2>
            )}
            {renderModel.physicalCustomBody}
            <div className="st-physical-meta">
              <span className="st-meta-text">{busyMessage ?? renderModel.sampleMetaLine}</span>
              {renderModel.sampleLimitsLines.length > 0 && (
                <button
                  type="button"
                  className="st-link-btn"
                  aria-expanded={customLimitsOpen}
                  aria-controls="strategy-sample-limits"
                  onClick={() => setCustomLimitsOpen((v) => !v)}
                >
                  <span>查看样本与限制</span>
                  <Icon name={customLimitsOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
                </button>
              )}
            </div>
            {customLimitsOpen && renderModel.sampleLimitsLines.length > 0 && (
              <div id="strategy-sample-limits" className="st-limits-panel">
                <ul>
                  {renderModel.sampleLimitsLines.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        ) : (
          <StrategyPhysicalStrip
            cards={renderModel.physicalCards}
            sampleMetaLine={renderModel.sampleMetaLine}
            sampleLimitsLines={renderModel.sampleLimitsLines}
            busyMessage={busyMessage}
          />
        )}

        {!renderModel.suppressDefaultEvidenceFooter && (
          <StrategyEvidenceFooter
            sourceSummaryLine={sourceSummaryLine}
            methodologyNotes={renderModel.methodologyNotes}
            boundaries={boundaries ?? []}
            toolLinks={renderModel.toolLinks}
          />
        )}
        {renderModel.footerExtra}
      </div>
    </section>
  );
}
