/**
 * issue 2586 / issue 2635：混编页共用 .mix-quick-load-bar（位于 MixedRules 之后、fieldset.mix-editor-fieldset 之前）。
 * 内含可选稳态入口按钮 + 12 组「高光战术预设」列表、替换与覆盖提示及单步「恢复原配置」回执。
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import { MIXED_HIGHLIGHT_PRESETS, type MixedHighlightPreset, type MixedPresetUndoSnapshot } from '../logic/mixedPresets';
import '../mixed-presets.css';

export interface MixedPresetsBarProps {
  readonly open: boolean;
  readonly disabled?: boolean;
  readonly bPending?: boolean;
  readonly onToggleOpen: (next: boolean) => void;
  readonly onLoadPreset: (preset: MixedHighlightPreset) => void;
  readonly undoSnapshot: MixedPresetUndoSnapshot | null;
  readonly receiptError: string | null;
  readonly onUndo: () => void;
  readonly focusSignal?: { readonly kind: 'receipt' | 'toggle'; readonly nonce: number } | null;
  readonly rulesSlot?: ReactNode;
  readonly steadyButtonSlot?: ReactNode;
}

export function MixedPresetsBar({
  open,
  disabled = false,
  bPending = false,
  onToggleOpen,
  onLoadPreset,
  undoSnapshot,
  receiptError,
  onUndo,
  focusSignal,
  rulesSlot,
  steadyButtonSlot,
}: MixedPresetsBarProps) {
  const effectiveOpen = open && !disabled;
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const receiptRef = useRef<HTMLDivElement | null>(null);
  const lastFocusNonceRef = useRef(0);

  useEffect(() => {
    if (!focusSignal || focusSignal.nonce === lastFocusNonceRef.current) return;
    lastFocusNonceRef.current = focusSignal.nonce;
    if (focusSignal.kind === 'receipt' && undoSnapshot && !disabled) {
      receiptRef.current?.focus();
    } else if (focusSignal.kind === 'toggle' && !disabled) {
      toggleBtnRef.current?.focus();
    }
  }, [disabled, focusSignal, undoSnapshot]);

  useEffect(() => {
    if (!effectiveOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onToggleOpen(false);
        toggleBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [effectiveOpen, onToggleOpen]);

  return (
    <div
      className="mix-quick-load-bar"
      data-t="mix-quick-load-bar"
      data-testid="mix-quick-load-bar"
      role="region"
      aria-label="快捷载入"
    >
      <div className="mix-quick-load-actions">
        {rulesSlot}
        {steadyButtonSlot}
        <button
          ref={toggleBtnRef}
          type="button"
          className={`mix-quick-load-btn${effectiveOpen ? ' is-active' : ''}`}
          data-t="mix-presets-toggle"
          disabled={disabled}
          aria-expanded={effectiveOpen}
          aria-controls="mix-presets-panel"
          onClick={() => {
            if (disabled) return;
            onToggleOpen(!effectiveOpen);
          }}
        >
          <Icon name="sparkles" className="ic" />
          <span>高光战术预设</span>
        </button>
      </div>

      {effectiveOpen && (
        <div id="mix-presets-panel" className="mix-presets-panel" data-t="mix-presets-panel">
          <div className="mix-presets-head">
            <p className="mix-presets-notice" id="mix-presets-overwrite-note">
              载入将替换当前 A、B 双方配置（含建筑、驻军与科技）与战场环境并立即推演，可撤销恢复。双方均为帝王时代满战斗科技，未列建筑即纯野战，未标散阵即标准阵。
            </p>
            {bPending && (
              <p className="mix-presets-pending-warn" id="mix-presets-bpending-note" data-t="mix-presets-bpending-warn">
                将覆盖刚带入的 A 方阵地，撤销可还原
              </p>
            )}
            <button
              type="button"
              className="mix-quick-load-btn"
              data-t="mix-presets-close"
              onClick={() => {
                onToggleOpen(false);
                toggleBtnRef.current?.focus();
              }}
            >
              收起预设
            </button>
          </div>
          <div className="mix-presets-list">
            {MIXED_HIGHLIGHT_PRESETS.map((preset) => (
              <div key={preset.id} className="mix-preset-item" data-t={`mix-preset-item-${preset.id}`}>
                <div className="mix-preset-copy">
                  <div className="mix-preset-title-row">
                    <span className="mix-preset-name">{preset.name}</span>
                    <span className="mix-preset-tag">{preset.conditionTag}</span>
                  </div>
                  <p className="mix-preset-summary">{preset.summary}</p>
                  <p className="mix-preset-meta">
                    <span className="num nw">{preset.fieldCountLabel}</span>
                    {preset.note ? ` · ${preset.note}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  className="mix-quick-load-btn"
                  data-t={`mix-preset-load-${preset.id}`}
                  aria-label={`载入${preset.name}`}
                  aria-describedby={bPending ? 'mix-presets-overwrite-note mix-presets-bpending-note' : 'mix-presets-overwrite-note'}
                  onClick={() => {
                    if (disabled) return;
                    onLoadPreset(preset);
                  }}
                >
                  载入
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {!disabled && receiptError && (
        <div className="mix-preset-receipt is-error" role="status" aria-live="polite" data-t="mix-preset-error">
          <span>{receiptError}</span>
        </div>
      )}

      {!disabled && undoSnapshot && (
        <div
          ref={receiptRef}
          tabIndex={-1}
          className="mix-preset-receipt"
          role="status"
          aria-live="polite"
          data-t="mix-preset-receipt"
        >
          <span>已载入{undoSnapshot.presetName} · {undoSnapshot.fieldSummary}。已开始推演。</span>
          <button
            type="button"
            className="mix-quick-load-btn"
            data-t="mix-preset-undo"
            onClick={() => {
              if (disabled) return;
              onUndo();
            }}
          >
            <Icon name="rotate-ccw" className="ic" />
            <span>恢复原配置</span>
          </button>
        </div>
      )}
    </div>
  );
}
