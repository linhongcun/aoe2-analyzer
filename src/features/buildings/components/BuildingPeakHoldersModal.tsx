/** 建筑详情七轴帝王峰值完整并列文明名单原生对话框（焦点陷阱、Esc 关闭回焦、选为当前文明不改档）。 */
import { useEffect, useId, useRef } from 'react';
import { civByEn } from '../../../data';
import type { BuildingPeakCellView } from '../../../domain/buildingPeakPortraitView';
import type { BuildingPeakAxisKey } from '../../../domain/buildingPeakScale';
import { CivIcon } from '../../../shared/ui/art';
import { DRAWER_FOCUSABLE_SELECTOR, trapFocusTab } from '../../../shared/ui/focusTrap';
import { Icon } from '../../../shared/ui/Icon';
import { resolvePeakCellDisplay } from './BuildingPeakPortrait';

export interface BuildingPeakHoldersModalProps {
  readonly buildingZh: string;
  readonly cell: BuildingPeakCellView | null;
  readonly currentCiv: string | null;
  readonly onPickCiv: (civEn: string) => void;
  readonly onVerifyAxis: (axis: BuildingPeakAxisKey) => void;
  readonly onClose: () => void;
}

export function BuildingPeakHoldersModal({ buildingZh, cell, currentCiv, onPickCiv, onVerifyAxis, onClose }: BuildingPeakHoldersModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const backdropDownRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const display = cell ? resolvePeakCellDisplay(cell) : null;
  const openKey = cell && display?.kind === 'trigger' ? `${cell.key}:${cell.refStatus}` : null;

  useEffect(() => {
    if (!openKey || typeof document === 'undefined') return;
    backdropDownRef.current = false;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      trapFocusTab(event, dialogRef.current, DRAWER_FOCUSABLE_SELECTOR);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openKey]);

  if (!cell || !display || display.kind !== 'trigger') return null;

  return (
    <div
      className="bd-modal-backdrop"
      data-t="building-peak-holders-modal"
      onMouseDown={(event) => {
        const startedOnBackdrop = event.target === event.currentTarget;
        backdropDownRef.current = startedOnBackdrop;
        if (startedOnBackdrop) event.preventDefault();
      }}
      onClick={(event) => {
        const shouldClose = event.target === event.currentTarget && (backdropDownRef.current || event.detail === 0);
        backdropDownRef.current = false;
        if (shouldClose) onClose();
      }}
    >
      <div ref={dialogRef} className="bd-modal-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="bd-modal-head">
          <div className="bd-modal-title-group">
            <h2 id={titleId}>
              {display.modalHeadingPrefix} <span className="num nw">{display.valueText}</span>
            </h2>
            <p className="bd-modal-sub">
              {buildingZh} · 帝王满科技 · 有效{' '}
              <span className="num nw">
                {cell.validCount}/{cell.expectedCount}
              </span>{' '}
              · {display.modalTieText}
            </p>
          </div>
          <button ref={closeBtnRef} type="button" className="bd-btn bd-modal-close" onClick={onClose} aria-label="关闭名单">
            <Icon name="x" />
            <span>关闭</span>
          </button>
        </header>

        <div className="bd-modal-body">
          <ul className="bd-modal-list" data-t="peak-holders-list">
            {cell.holders.map((holder) => {
              const civInfo = civByEn(holder.civ);
              const isCurrent = holder.civ === currentCiv;
              return (
                <li key={holder.civ} className={`bd-modal-row${isCurrent ? ' is-current' : ''}`} data-holder-civ={holder.civ}>
                  <span className="bd-modal-civ">
                    {civInfo && <CivIcon c={civInfo} />}
                    <span className="bd-modal-civ-name">{holder.civZh}</span>
                    <span className="bd-modal-civ-val num nw">{display.valueText}</span>
                  </span>
                  {isCurrent ? (
                    <span className="bd-modal-current-badge">当前文明</span>
                  ) : (
                    <button type="button" className="bd-btn bd-modal-pick" onClick={() => onPickCiv(holder.civ)}>
                      选为当前文明
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <footer className="bd-modal-foot">
          <button type="button" className="bd-btn" data-t="modal-verify-peak" onClick={() => onVerifyAxis(cell.key)}>
            <Icon name="table" />
            <span>核对帝王峰值</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
