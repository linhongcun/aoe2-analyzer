/**
 * 沙盘时间节点「送入单位 PK 验算」导出预览与边界处置确认层（issue 2697）。
 * 桌面居中弹层 / 窄屏底部抽屉，z-index 50/51 严格低于 CivPicker & UnitOptionPicker（60/61），支持分层 Escape。
 */
import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Core } from '../../../data';
import type { BuildTimeline } from '../../../domain/buildSim';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxSnapshotLookup } from '../../../domain/sandboxSnapshot';
import type { Trees } from '../../../domain/types';
import { DEFAULT_FOCUSABLE_SELECTOR, trapFocusTab } from '../../../shared/ui/focusTrap';
import { Icon } from '../../../shared/ui/Icon';
import { lockBodyScroll } from '../../../shared/utils/bodyScrollLock';
import { SandboxDuelOmissionsCard } from './SandboxDuelOmissionsCard';
import { SandboxDuelOpponentCard } from './SandboxDuelOpponentCard';
import { SandboxDuelSideCard } from './SandboxDuelSideCard';
import { useSandboxDuelExportState } from './useSandboxDuelExportState';
import type { SandboxDuelOpenSource } from './useSandboxDuelModal';
import './sandboxExtras.css';

export interface SandboxDuelExportModalProps {
  readonly open: boolean;
  readonly core: Core;
  readonly trees: Trees;
  readonly lookup: SandboxSnapshotLookup;
  readonly timelineA: BuildTimeline;
  readonly civA: string;
  readonly labelA: string;
  readonly initialSec?: number;
  readonly openSource?: SandboxDuelOpenSource;
  readonly triggerEl?: HTMLElement | null;
  readonly onClose: (restoreFocus: boolean) => void;
}

type ExportState = ReturnType<typeof useSandboxDuelExportState>;

function deriveExportGuidance(st: ExportState): {
  readonly scoutSuffix: ReactNode | null;
  readonly scoutNote: string | null;
  readonly emptyGuide: ReactNode | null;
  readonly blockSummary: string;
} {
  if (st.timeError) return { scoutSuffix: null, scoutNote: null, emptyGuide: null, blockSummary: '请修正取值时刻。' };

  const planA = st.exportResult.sideA;
  const scout = planA.startingScout;
  const hasZeroScout = scout.count <= 0 || scout.unavailableKind === 'zero_starting_scout';
  const scoutSuffix: ReactNode | null =
    !hasZeroScout && scout.count > 0
      ? <>（<span className="num nw">+{scout.count}</span>{scout.unitZh ? ` · ${scout.unitZh}` : ''}）</>
      : null;

  const scoutNote = scout.available
    ? null
    : hasZeroScout
      ? '本次开局没有初始侦察单位。'
      : scout.unavailableKind === 'generic_civ'
        ? planA.age === 1
          ? '黑暗时代仅蔷琵斥候可用，其余自封建时代解锁。'
          : '选具体文明后可勾选'
        : st.scoutCtrl.noteZh;

  let emptyGuide: ReactNode | null = null;
  let emptySummary: string | null = null;
  if (planA.eligibleCandidates.length === 0) {
    const atSec = planA.atSec ?? st.activeSec;
    const atClock = formatSandboxClock(atSec);
    const firstAt = planA.firstCombatUnitAt;
    const canJump = firstAt !== null && firstAt > atSec;
    if (canJump) {
      const firstClock = formatSandboxClock(firstAt);
      const prefix = planA.isGeneric ? '先选具体文明，再' : '';
      const scoutAltOk = !hasZeroScout && scout.count > 0 && (scout.available || (planA.isGeneric && scout.unavailableKind === 'generic_civ' && planA.age >= 2));
      emptyGuide = <>{prefix}跳至首兵{scoutAltOk && scoutSuffix ? <>，或计入初始侦察{scoutSuffix}</> : null}。</>;
      emptySummary = `${prefix}跳至首兵（${firstClock}）${scoutAltOk ? '，或计入初始侦察' : ''}`;
    } else if (hasZeroScout) {
      emptyGuide = planA.isGeneric
        ? '选具体文明后仍无兵。开局无初始侦察，也无产兵目标。请回沙盘换方案、添加产兵目标或恢复初始侦察。'
        : '开局无初始侦察，也无产兵目标。请回沙盘换方案、添加产兵目标或恢复初始侦察。';
      emptySummary = planA.isGeneric ? '选具体文明后仍无兵，请回沙盘改方案' : '请回沙盘改方案';
    } else if (planA.isGeneric && scout.unavailableKind === 'generic_civ') {
      if (planA.age >= 2) {
        emptyGuide = <><strong>先在本窗选具体文明，再按需勾选上方「计入初始侦察单位」{scoutSuffix}，即可只用侦察验算。</strong>本方案无产兵目标。要带其他兵种，请回沙盘换方案或添加产兵目标。</>;
        emptySummary = '先选具体文明，再计入初始侦察或改方案';
      } else {
        emptyGuide = '可选蔷琵斥候文明，或改至封建及以后再选文明、按需勾选侦察。未达封建可回沙盘改方案。';
        emptySummary = '选蔷琵斥候文明，或改至封建再选具体文明';
      }
    } else if (!planA.isGeneric && scout.available && scout.count > 0) {
      emptyGuide = <><strong>勾选上方「计入初始侦察单位」{scoutSuffix}，即可只用侦察验算。</strong>本方案无产兵目标。要带其他兵种，请回沙盘换方案或添加产兵目标。</>;
      emptySummary = `${atClock} 尚无成军部队，计入初始侦察或改方案`;
    } else if (!planA.isGeneric && scout.unavailableKind === 'dark_age_locked') {
      emptyGuide = '该文明的初始斥候自封建解锁。若方案已达封建，请改至封建或更晚时刻再勾选，否则请回沙盘改方案。';
      emptySummary = '封建时代解锁，请改时或回沙盘改方案';
    } else {
      emptyGuide = '请回沙盘换方案或添加产兵目标。';
      emptySummary = '请回沙盘改方案';
    }
  }

  const blockParts: string[] = [];
  const emptyMerged = emptySummary !== null;
  if (emptySummary !== null) blockParts.push(emptySummary);
  const sideABlockers = st.exportResult.blockers.filter((b) => b.side === 'a');
  const sideBBlockers = st.exportResult.blockers.filter((b) => b.side !== 'a');
  const orderedA = [...sideABlockers].sort((a, b) => (a.code === 'needs_civ' ? -1 : b.code === 'needs_civ' ? 1 : 0));
  for (const b of [...orderedA, ...sideBBlockers]) {
    if (emptyMerged && b.side === 'a' && (b.code === 'needs_civ' || b.code === 'empty_army')) continue;
    blockParts.push(b.side === 'a' && b.code === 'needs_civ' ? '先选具体文明' : b.messageZh);
  }
  return { scoutSuffix, scoutNote, emptyGuide, blockSummary: blockParts.join('；') };
}

function SandboxDuelExportModalInner(props: Omit<SandboxDuelExportModalProps, 'open'>) {
  const { core, trees, labelA, onClose } = props;
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const timeInputRef = useRef<HTMLInputElement | null>(null);
  const st = useSandboxDuelExportState(props);
  const { scoutSuffix, scoutNote, emptyGuide, blockSummary } = deriveExportGuidance(st);

  // issue 2697: 首次打开聚焦关闭键与锁定滚动只执行一次，避免父层重绘把焦点拉回关闭键。
  useEffect(() => {
    closeBtnRef.current?.focus({ preventScroll: true });
    return lockBodyScroll();
  }, []);

  useEffect(() => {
    const hasNestedPicker = () => document.querySelectorAll('.cp-panel, .uop-panel').length > 0;
    const escOwnedByPicker = new WeakSet<KeyboardEvent>();
    const onCaptureKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape' && hasNestedPicker()) escOwnedByPicker.add(e); };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented || escOwnedByPicker.has(e) || hasNestedPicker()) return;
        e.preventDefault();
        onClose(true);
      } else if (e.key === 'Tab' && !hasNestedPicker()) trapFocusTab(e, dialogRef.current, DEFAULT_FOCUSABLE_SELECTOR);
    };
    window.addEventListener('keydown', onCaptureKeyDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onCaptureKeyDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const handleGoDuel = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!st.canExport || !st.exportResult.routePath) { e.preventDefault(); return; }
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
      e.preventDefault();
      onClose(false);
      navigate(st.exportResult.routePath, { replace: false });
    }
  };

  const scoutDisabled = Boolean(st.timeError) || st.scoutCtrl.disabled;
  const protocolBadge = !st.canExport ? { text: '待补全后可验算', cls: 'is-warn' }
    : st.exportResult.protocol === 'mix' ? { text: '混编实战（m=mix）', cls: 'is-mix' } : { text: '单兵 N vs M（m=n）', cls: 'is-n' };
  const sourceBaseLabel = `${props.openSource === 'endpoint' ? '方案终点' : '当前时刻'} · ${formatSandboxClock(st.initSec)}`;
  const sourceBadgeText = st.timeEdited ? `${sourceBaseLabel} · 已改时` : sourceBaseLabel;

  return (
    <>
      <div className="sde-scrim" data-testid="sde-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && document.querySelectorAll('.cp-panel, .uop-panel').length === 0) onClose(true); }} />
      <div className="sde-layer ds-center">
        <div ref={dialogRef} className="sde-dialog ds-surface" role="dialog" aria-modal="true" aria-labelledby="sde-modal-title" data-testid="sde-modal">
          <header className="sde-head ds-row-wrap-between">
            <h2 id="sde-modal-title" className="sde-title">送入单位 PK 验算</h2>
            <div className="sde-head-right ds-row">
              <span className="sde-source-pill nw" data-testid="sde-source-pill">{sourceBadgeText}</span>
              <span className={`sde-proto-pill nw ${protocolBadge.cls}`} data-testid="sde-proto-pill">{protocolBadge.text}</span>
              <button ref={closeBtnRef} type="button" className="sde-close-btn ds-surface ds-center" aria-label="关闭导出预览" onClick={() => onClose(true)}><Icon name="x" /></button>
            </div>
          </header>

          <div className="sde-body">
            <div className="sde-toolbar">
              <div className="sde-time-row ds-row-wrap">
                <label htmlFor="sde-time-input" className="sde-time-lbl ds-row-sm"><Icon name="clock" /><span>取值时刻</span></label>
                <input ref={timeInputRef} id="sde-time-input" type="text" className={`sde-time-input num${st.timeError ? ' is-invalid' : ''}`} value={st.timeDraft} aria-invalid={st.timeError ? true : undefined} aria-describedby={st.timeError ? 'sde-time-err' : undefined} onChange={(e) => st.handleTimeDraftChange(e.currentTarget.value)} />
                <span className="sde-time-cap ds-text2-xs">上限 <span className="num nw">{formatSandboxClock(st.maxSec)}</span></span>
                {st.keyNodes.length > 0 && (
                  <div className="sde-key-nodes ds-wrap" role="group" aria-label="快捷关键节点">
                    {st.keyNodes.map((node) => {
                      const active = !st.timeError && Math.abs(st.activeSec - node.atSec) <= 0.05;
                      const clock = formatSandboxClock(node.atSec);
                      return (
                        <button key={node.id} type="button" className={`ds-surface ds-inline-sm sde-node-pill${active ? ' is-on' : ''}`} aria-pressed={active} data-node-kind={node.kind} onClick={() => st.commitSec(node.atSec, true)}>
                          {node.labelZh === clock ? <span className="num nw">{clock}</span> : <><span>{node.labelZh}</span> <span className="num nw">{clock}</span></>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="sde-scout-row">
                <label className="sde-scout-toggle ds-row">
                  <input type="checkbox" id="sde-include-scout" checked={!scoutDisabled && st.includeScout} disabled={scoutDisabled} aria-describedby={scoutNote ? 'sde-scout-note' : undefined} onChange={(e) => st.handleIncludeScoutChange(e.currentTarget.checked)} />
                  <span>计入初始侦察单位{scoutSuffix}</span>
                </label>
                {scoutNote && <p id="sde-scout-note" className={`ds-text2-xs sde-scout-note is-${st.scoutCtrl.tone}`} data-testid="sde-scout-note">{scoutNote}</p>}
              </div>
              {st.timeError && <p id="sde-time-err" className="sde-field-err sde-time-err" data-testid="sde-time-err">{st.timeError}</p>}
            </div>

            {st.timeError ? (
              <div className="sde-invalid-placeholder" data-testid="sde-invalid-placeholder"><Icon name="circle-alert" /><span>请修正取值时刻。非法时刻已撤下旧部队预览与导出链接。</span></div>
            ) : (
              <>
                <div className="sde-sides-grid ds-grid-2">
                  <SandboxDuelSideCard
                    side="a" headingTag="我方方案" label={labelA} plan={st.exportResult.sideA} core={core} trees={trees}
                    civOverride={st.ovA.civOverride} includeScoutRequested={st.includeScout} emptyGuide={emptyGuide} manualQtyDrafts={st.ovA.manualQtyByUnitId}
                    onCivOverrideChange={st.handleCivOverrideChange} onJumpFirstUnit={(sec) => { st.commitSec(sec, true); timeInputRef.current?.focus({ preventScroll: true }); }}
                    onToggleCandidate={st.handleToggleCandidate} onMoveRow={st.handleMoveRow} onCapModeChange={st.handleCapModeChange} onManualQtyChange={st.handleManualQtyChange}
                  />
                  <SandboxDuelOpponentCard
                    core={core} trees={trees} simCtx={st.simCtx} opponent={st.opponent} plan={st.exportResult.sideB}
                    onSelectPreset={st.handleSelectOpponentPreset} onCivChange={st.handleOpponentCivChange}
                    onUnitChange={st.handleOpponentUnitChange} onQtyChange={st.handleOpponentQtyChange} onToggleTechs={st.handleOpponentTechToggle}
                  />
                </div>
                <SandboxDuelOmissionsCard result={st.exportResult} />
              </>
            )}

            {st.canExport && st.share.status && <p {...st.share.statusProps} className="sde-share-status ds-title-sm" data-testid="sde-share-status">{st.share.status}</p>}
            {st.canExport && st.share.manualLink && (
              <label className="sde-manual-copy ds-text2-xs">
                <span>手动复制单位 PK 验算链接</span>
                <textarea aria-label="手动复制单位 PK 验算链接" readOnly value={st.share.manualLink} rows={2} onFocus={(e) => e.currentTarget.select()} />
              </label>
            )}
          </div>

          <footer className="sde-foot ds-row-wrap-between">
            {!st.canExport && <p id="sde-block-summary" className="sde-block-summary ds-row-sm" data-testid="sde-block-summary"><Icon name="circle-alert" /><span>{blockSummary}</span></p>}
            <div className="sde-foot-actions ds-row-wrap">
              {st.canExport && st.exportResult.routePath ? (
                <a className="sde-cta is-ready" data-testid="sde-go-duel" href={`#${st.exportResult.routePath}`} onClick={handleGoDuel}><Icon name="swords" /><span>在单位 PK 中验算</span></a>
              ) : (
                <button type="button" className="sde-cta is-blocked" data-testid="sde-go-duel" disabled aria-describedby="sde-block-summary"><Icon name="swords" /><span>在单位 PK 中验算</span></button>
              )}
              <button type="button" className="sde-btn" data-testid="sde-copy-link" disabled={!st.canExport} aria-describedby={!st.canExport ? 'sde-block-summary' : undefined} onClick={st.handleCopyLink}><Icon name={st.share.copied ? 'check' : 'copy'} /><span>复制 PK 验算链接</span></button>
              <button type="button" className="sde-btn is-ghost" data-testid="sde-cancel" onClick={() => onClose(true)}>取消</button>
            </div>
          </footer>
        </div>
      </div>
    </>
  );
}

export function SandboxDuelExportModal(props: SandboxDuelExportModalProps) {
  if (!props.open) return null;
  const { open: _open, ...rest } = props;
  void _open;
  return <SandboxDuelExportModalInner {...rest} />;
}
