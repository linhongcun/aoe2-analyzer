/**
 * 战略工作台共享四段式容器（issue 2644 P1-6）。
 * 真实消费冻结的 StrategyWorkbenchShellProps，零硬编码专题分支，供二期 issue 2645 零返工接入。
 */
import { useRef } from 'react';
import type { StrategyCivHighlight, StrategyColumnMeta } from '../../../data/mapStrategies';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import type { StrategyMapId, StrategyTopicSlug } from '../../../domain/strategyRoute';
import { CalcDock } from '../../../shared/ui/CalcDock';
import { Icon } from '../../../shared/ui/Icon';
import { ToolPageHeader } from '../../../shared/ui/ToolPageHeader';
import type { StrategyWorkbenchShellProps } from '../strategyWorkbenchContract';
import { StrategyCivMatrix } from './StrategyCivMatrix';
import { StrategyEvidenceFooter } from './StrategyEvidenceFooter';
import { StrategyPhysicalStrip } from './StrategyPhysicalStrip';
import '../strategy-topics.css';

const SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];

export interface StrategyShellMetaProps {
  readonly mapTitle: string;
  readonly mapOptions?: readonly { readonly mapId: StrategyMapId; readonly title: string }[];
  readonly topicOptions: readonly { readonly slug: StrategyTopicSlug; readonly shortTitle: string }[];
  readonly columns?: readonly [StrategyColumnMeta, StrategyColumnMeta, StrategyColumnMeta];
  readonly highlights?: readonly StrategyCivHighlight[];
  readonly boundaries?: readonly string[];
  readonly sourceSummaryLine?: string;
  readonly headerDescription?: string;
  readonly onBackToWorkbench?: () => void;
}

export function StrategyWorkbenchShell({
  shared,
  civMode,
  renderModel,
  invalidFields,
  notices,
  busyMessage,
  failureBanner,
  controlsSlot,
  resultsSlot,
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
}: StrategyWorkbenchShellProps & StrategyShellMetaProps) {
  const manualCopyInputRef = useRef<HTMLInputElement>(null);
  const effectiveCivMode = civMode ?? shared.civMode ?? 'dual';
  const isSingleCiv = effectiveCivMode === 'single';
  const copyDisabled = renderModel.copyDisabled || invalidFields.length > 0;
  const scrollBehavior = (): ScrollBehavior =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

  const focusMatrix = () => {
    const el = document.getElementById('st-matrix-heading');
    el?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    el?.focus({ preventScroll: true });
  };

  const focusResults = () => {
    if (invalidFields.length > 0) {
      const candidateIds = [renderModel.firstErrorFieldId, ...invalidFields.map((f) => f.fieldId)].filter((x): x is string => Boolean(x));
      for (const id of candidateIds) {
        const target = document.getElementById(id);
        if (target) {
          target.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
          target.focus({ preventScroll: true });
          return;
        }
      }
      const resetBtn = document.getElementById('st-banner-reset');
      resetBtn?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
      resetBtn?.focus({ preventScroll: true });
      return;
    }
    const el = document.getElementById('strategy-results');
    el?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    el?.focus({ preventScroll: true });
  };

  const handleCopyClick = () => {
    void onCopyShareUrl().then((ok) => {
      if (!ok) window.requestAnimationFrame(() => manualCopyInputRef.current?.select());
    });
  };

  const handleBack = onBackToWorkbench ?? (() => {
    document.getElementById('strategy-civ-self')?.focus({ preventScroll: false });
  });

  return (
    <section id="strategy-page" className={`pane st-page${isSingleCiv ? ' is-single' : ''}`} data-civ-mode={effectiveCivMode}>
      <ToolPageHeader
        title="战略"
        crumb="战略"
        description={headerDescription ?? '按图推演资源与攻防。依据 DE 188329，持续扩充。'}
        dock={
          <CalcDock
            actions={[
              { label: '复制方案', icon: 'copy', disabled: copyDisabled, onClick: handleCopyClick },
              { label: '重置', icon: 'rotate-ccw', onClick: onResetTopic },
              { label: '文明机制', icon: 'users', onClick: focusMatrix },
              {
                label: invalidFields.length > 0 ? '修正条件' : '看结果',
                icon: invalidFields.length > 0 ? 'triangle-alert' : 'arrow-down',
                primary: true,
                onClick: focusResults,
              },
            ]}
          />
        }
      />

      {shareUrlForManualCopy && (
        <div className="st-banner st-banner-warn" role="status">
          <span>未能复制，请手动复制链接。</span>
          <input ref={manualCopyInputRef} type="text" readOnly value={shareUrlForManualCopy} className="st-manual-copy" aria-label="方案链接" />
        </div>
      )}

      {(invalidFields.length > 0 || failureBanner) && (
        <div className="st-banner st-banner-bad" role="alert">
          <Icon name="triangle-alert" className="ic" />
          <div className="st-banner-copy">
            {invalidFields.length > 0 && (
              <span>
                {isSingleCiv ? (
                  <>
                    {invalidFields.map((f) => (f.reason.includes('不支持对手文明参数') || f.reason.startsWith('参数 ') ? f.reason : `${f.label}（${f.reason}）`)).join(' ')}
                    {' '}已保留有效条件，暂停复制方案和工具链接。
                  </>
                ) : (
                  <>
                    部分条件无效：{invalidFields.map((f) => `${f.label}（${f.reason}）`).join(' ')}
                    已暂停受影响的计算、链接与分享。
                  </>
                )}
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

      <section className="st-card st-top-strip" aria-label="地图与专题选择">
        <div className="st-map-id">
          <Icon name="map" className="ic" />
          {mapOptions && mapOptions.length > 1 ? (
            <div className="st-seg-row" role="group" aria-label="选择地图">
              {mapOptions.map((m) => (
                <button key={m.mapId} type="button" className="st-chip" aria-pressed={shared.map === m.mapId} onClick={() => onSelectMap(m.mapId)}>
                  {m.title}
                </button>
              ))}
            </div>
          ) : (
            <strong>{mapTitle}</strong>
          )}
        </div>

        <div className="st-seg-row" role="group" aria-label="选择专题">
          {topicOptions.map((t) => (
            <button key={t.slug} type="button" className="st-chip st-topic-tab" aria-pressed={shared.topic === t.slug} onClick={() => onSelectTopic(t.slug)}>
              {t.shortTitle}
            </button>
          ))}
        </div>

        <div className="st-seg-row" role="group" aria-label="选择对局规模">
          {SIZES.map((sz) => (
            <button key={sz} type="button" className="st-chip" aria-pressed={shared.size === sz} onClick={() => onSelectSize(sz)}>
              <span className="num nw">{sz}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="st-topic-wrap">
        <StrategyPhysicalStrip
          cards={renderModel.physicalCards}
          sampleMetaLine={renderModel.sampleMetaLine}
          sampleLimitsLines={renderModel.sampleLimitsLines}
          busyMessage={busyMessage}
        />

        <div className="st-workbench-grid">
          {controlsSlot}
          <div id="strategy-results" className="st-results" tabIndex={-1}>
            {resultsSlot}
          </div>
        </div>

        {columns && highlights && (
          <StrategyCivMatrix
            columns={columns}
            highlights={highlights}
            rows56={renderModel.matrixRows56}
            pairSummary={renderModel.pairSummary}
            selfCiv={shared.civ}
            oppCiv={isSingleCiv ? '' : shared.opp}
            civMode={effectiveCivMode}
            matrixSummaryLine={renderModel.matrixSummaryLine}
            onAssignCiv={onAssignCivFromMatrix}
            onBackToWorkbench={handleBack}
          />
        )}

        <StrategyEvidenceFooter
          sourceSummaryLine={sourceSummaryLine}
          methodologyNotes={renderModel.methodologyNotes}
          boundaries={boundaries ?? []}
          toolLinks={renderModel.toolLinks}
        />
        {renderModel.footerExtra}
      </div>
    </section>
  );
}
