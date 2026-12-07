/**
 * 沙盘时间节点「送入单位 PK 验算」导出预览与边界处置确认层（issue 1959）。
 * 桌面居中弹层 / 窄屏底部抽屉，z-index 50/51 严格低于 CivPicker & UnitOptionPicker（60/61），支持分层 Escape。
 */
import { useEffect, useRef, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Core } from '../../../data';
import type { BuildTimeline } from '../../../domain/buildSim';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxSnapshotLookup } from '../../../domain/sandboxSnapshot';
import type { Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { SandboxDuelOmissionsCard } from './SandboxDuelOmissionsCard';
import { SandboxDuelOpponentCard } from './SandboxDuelOpponentCard';
import { SandboxDuelSideCard } from './SandboxDuelSideCard';
import { useSandboxDuelExportState } from './useSandboxDuelExportState';
import './sandboxDuelExport.css';
import './sandboxDuelCards.css';

export interface SandboxDuelExportModalProps {
  readonly open: boolean;
  readonly mode: 'ab' | 'single';
  readonly core: Core;
  readonly trees: Trees;
  readonly lookup: SandboxSnapshotLookup;
  readonly timelineA: BuildTimeline;
  readonly civA: string;
  readonly labelA: string;
  readonly timelineB?: BuildTimeline | null;
  readonly civB?: string;
  readonly labelB?: string;
  /** 可选：纵深入口显式传 selectedSec / atSec；非纵深入口省略，挂载时实时推导。 */
  readonly initialSec?: number;
  readonly triggerEl?: HTMLElement | null;
  readonly onClose: (restoreFocus: boolean) => void;
}

function visibleFocusables(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return [
    ...container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
}

function SandboxDuelExportModalInner(props: Omit<SandboxDuelExportModalProps, 'open'>) {
  const { mode, core, trees, labelA, labelB, onClose } = props;
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const st = useSandboxDuelExportState(props);

  useEffect(() => {
    closeBtnRef.current?.focus({ preventScroll: true });
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const hasNestedPicker = () => document.querySelectorAll('.cp-panel, .uop-panel').length > 0;
    const escOwnedByPicker = new WeakSet<KeyboardEvent>();
    const onCaptureKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && hasNestedPicker()) escOwnedByPicker.add(e);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented || escOwnedByPicker.has(e) || hasNestedPicker()) return;
        e.preventDefault();
        onClose(true);
        return;
      }
      if (e.key === 'Tab' && !hasNestedPicker()) {
        const items = visibleFocusables(dialogRef.current);
        if (!items.length) return;
        const idx = items.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey ? (idx <= 0 ? items.length - 1 : idx - 1) : idx === items.length - 1 ? 0 : idx + 1;
        e.preventDefault();
        items[next]!.focus();
      }
    };
    window.addEventListener('keydown', onCaptureKeyDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onCaptureKeyDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const handleGoDuel = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!st.canExport || !st.exportResult.routePath) {
      e.preventDefault();
      return;
    }
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
      e.preventDefault();
      onClose(false);
      navigate(st.exportResult.routePath, { replace: false });
    }
  };

  const protocolBadge = !st.canExport
    ? { text: '待补全后可验算', cls: 'is-warn' }
    : st.exportResult.protocol === 'mix'
      ? { text: '混编实战（m=mix）', cls: 'is-mix' }
      : { text: '单兵 N vs M（m=n）', cls: 'is-n' };

  const blockSummary = st.timeError ?? st.exportResult.blockers.map((b) => b.messageZh).join('；');

  return (
    <>
      <div
        className="sde-scrim"
        data-testid="sde-scrim"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && document.querySelectorAll('.cp-panel, .uop-panel').length === 0) onClose(true);
        }}
      />
      <div className="sde-layer ds-center">
        <div ref={dialogRef} className="sde-dialog ds-surface" role="dialog" aria-modal="true" aria-labelledby="sde-modal-title" data-testid="sde-modal">
          <header className="sde-head ds-row-wrap-between">
            <div className="sde-head-titles">
              <p className="sde-kicker ds-inline-sm ds-field-label">
                <span>SANDBOX</span>
                <Icon name="arrow-right" className="ic sde-arrow-ic" />
                <span>COMBAT DUEL</span>
              </p>
              <h2 id="sde-modal-title" className="sde-title">
                送入单位 PK 验算
              </h2>
            </div>
            <div className="sde-head-right ds-row">
              <span className={`sde-proto-pill nw ${protocolBadge.cls}`} data-testid="sde-proto-pill">
                {protocolBadge.text}
              </span>
              <button ref={closeBtnRef} type="button" className="sde-close-btn ds-surface ds-center" aria-label="关闭导出预览" onClick={() => onClose(true)}>
                <Icon name="x" />
              </button>
            </div>
          </header>

          <div className="sde-body">
            <div className="sde-toolbar ds-grid-sm">
              <div className="sde-time-row ds-row-wrap">
                <label htmlFor="sde-time-input" className="sde-time-lbl ds-row-sm">
                  <Icon name="clock" />
                  <span>取值时刻</span>
                </label>
                <input
                  id="sde-time-input"
                  type="text"
                  className={`sde-time-input num${st.timeError ? ' is-invalid' : ''}`}
                  value={st.timeDraft}
                  aria-invalid={st.timeError ? true : undefined}
                  aria-describedby={st.timeError ? 'sde-time-err' : undefined}
                  onChange={(e) => st.handleTimeDraftChange(e.currentTarget.value)}
                />
                <span className="sde-time-cap ds-text2-xs">
                  上限 <span className="num nw">{formatSandboxClock(st.maxSec)}</span>
                </span>
                {st.keyNodes.length > 0 && (
                  <div className="sde-key-nodes ds-wrap" role="group" aria-label="快捷关键节点">
                    {st.keyNodes.map((node) => {
                      const active = !st.timeError && Math.abs(st.activeSec - node.atSec) <= 0.05;
                      const clock = formatSandboxClock(node.atSec);
                      return (
                        <button
                          key={node.id}
                          type="button"
                          className={`ds-surface ds-inline-sm sde-node-pill${active ? ' is-on' : ''}`}
                          aria-pressed={active}
                          data-node-kind={node.kind}
                          onClick={() => st.commitSec(node.atSec, true)}
                        >
                          {node.labelZh === clock ? (
                            <span className="num nw">{clock}</span>
                          ) : (
                            <>
                              <span>{node.labelZh}</span> <span className="num nw">{clock}</span>
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              {st.timeError && (
                <p id="sde-time-err" className="sde-field-err" data-testid="sde-time-err">
                  {st.timeError}
                </p>
              )}

              <div className="sde-scout-row">
                <label className="sde-scout-toggle ds-row">
                  <input
                    type="checkbox"
                    id="sde-include-scout"
                    checked={!st.scoutCtrl.disabled && st.includeScout}
                    disabled={st.scoutCtrl.disabled}
                    aria-describedby={st.scoutCtrl.noteZh ? 'sde-scout-note' : undefined}
                    onChange={(e) => st.handleIncludeScoutChange(e.currentTarget.checked)}
                  />
                  <span>
                    计入初始侦察单位（<span className="num nw">+1</span>
                    {st.scoutCtrl.detailZh ? ` · ${st.scoutCtrl.detailZh}` : ''}）
                  </span>
                </label>
                {st.scoutCtrl.noteZh && (
                  <p id="sde-scout-note" className={`ds-text2-xs sde-scout-note is-${st.scoutCtrl.tone}`} data-testid="sde-scout-note">
                    {st.scoutCtrl.noteZh}
                  </p>
                )}
              </div>
            </div>

            <div className="sde-sides-grid ds-grid-2">
              <SandboxDuelSideCard
                side="a"
                headingTag={mode === 'ab' ? '方案 A' : '我方方案'}
                label={labelA}
                plan={st.exportResult.sideA}
                core={core}
                trees={trees}
                civOverride={st.ovA.civOverride}
                includeScoutRequested={st.includeScout}
                manualQtyDrafts={st.ovA.manualQtyByUnitId}
                onCivOverrideChange={(civ) => st.handleCivOverrideChange('a', civ)}
                onJumpFirstUnit={(sec) => st.commitSec(sec, true)}
                onToggleCandidate={(uid, checked) => st.handleToggleCandidate('a', uid, checked)}
                onMoveRow={(uid, delta) => st.handleMoveRow('a', uid, delta)}
                onCapModeChange={(m) => st.handleCapModeChange('a', m)}
                onManualQtyChange={(uid, raw) => st.handleManualQtyChange('a', uid, raw)}
              />

              {mode === 'ab' ? (
                <SandboxDuelSideCard
                  side="b"
                  headingTag="方案 B"
                  label={labelB ?? '方案 B'}
                  plan={st.exportResult.sideB}
                  core={core}
                  trees={trees}
                  civOverride={st.ovB.civOverride}
                  includeScoutRequested={st.includeScout}
                  manualQtyDrafts={st.ovB.manualQtyByUnitId}
                  onCivOverrideChange={(civ) => st.handleCivOverrideChange('b', civ)}
                  onJumpFirstUnit={(sec) => st.commitSec(sec, true)}
                  onToggleCandidate={(uid, checked) => st.handleToggleCandidate('b', uid, checked)}
                  onMoveRow={(uid, delta) => st.handleMoveRow('b', uid, delta)}
                  onCapModeChange={(m) => st.handleCapModeChange('b', m)}
                  onManualQtyChange={(uid, raw) => st.handleManualQtyChange('b', uid, raw)}
                />
              ) : (
                <SandboxDuelOpponentCard
                  core={core}
                  trees={trees}
                  simCtx={st.simCtx}
                  opponent={st.opponent}
                  plan={st.exportResult.sideB}
                  onSelectPreset={st.handleSelectOpponentPreset}
                  onCivChange={st.handleOpponentCivChange}
                  onUnitChange={st.handleOpponentUnitChange}
                  onQtyChange={st.handleOpponentQtyChange}
                  onToggleTechs={st.handleOpponentTechToggle}
                />
              )}
            </div>

            <SandboxDuelOmissionsCard mode={mode} result={st.exportResult} />

            {st.share.status && (
              <p {...st.share.statusProps} className="sde-share-status ds-title-sm" data-testid="sde-share-status">
                {st.share.status}
              </p>
            )}
            {st.share.manualLink && (
              <label className="sde-manual-copy ds-text2-xs">
                <span>手动复制单位 PK 验算链接</span>
                <textarea aria-label="手动复制单位 PK 验算链接" readOnly value={st.share.manualLink} rows={2} onFocus={(e) => e.currentTarget.select()} />
              </label>
            )}
          </div>

          <footer className="sde-foot ds-row-wrap-between">
            {!st.canExport && (
              <p id="sde-block-summary" className="sde-block-summary ds-row-sm" data-testid="sde-block-summary">
                <Icon name="circle-alert" />
                <span>{blockSummary}</span>
              </p>
            )}
            <div className="sde-foot-actions ds-row-wrap">
              {st.canExport && st.exportResult.routePath ? (
                <a className="sde-cta is-ready" data-testid="sde-go-duel" href={`#${st.exportResult.routePath}`} onClick={handleGoDuel}>
                  <Icon name="swords" />
                  <span>在单位 PK 中验算</span>
                </a>
              ) : (
                <button type="button" className="sde-cta is-blocked" data-testid="sde-go-duel" disabled aria-describedby="sde-block-summary">
                  <Icon name="swords" />
                  <span>在单位 PK 中验算</span>
                </button>
              )}
              <button type="button" className="sde-btn" data-testid="sde-copy-link" disabled={!st.canExport} onClick={st.handleCopyLink}>
                <Icon name={st.share.copied ? 'check' : 'copy'} />
                <span>复制 PK 验算链接</span>
              </button>
              <button type="button" className="sde-btn is-ghost" data-testid="sde-cancel" onClick={() => onClose(true)}>
                取消
              </button>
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
