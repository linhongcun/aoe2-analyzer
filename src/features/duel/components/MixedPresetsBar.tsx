/**
 * issue 2586 / issue 2635 / issue 2696：混编页共用 .mix-quick-load-bar（位于 MixedRules 之后、fieldset.mix-editor-fieldset 之前）。
 * 两步解耦交互：2 列 6 行只读战术目录（零副作用预览）+ 就近确认区（双方/特例/原局归属/覆盖提醒/唯一主载入按钮）+ 单步撤销回执。
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { civByEn } from '../../../data';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { MIXED_HIGHLIGHT_PRESETS, type MixedHighlightPreset, type MixedPresetUndoSnapshot } from '../logic/mixedPresets';
import '../mixed-presets.css';

const OVERWRITE_NOTE_TEXT = '载入将替换当前 A、B 双方配置（含建筑、驻军与科技）与战场环境并立即推演，可撤销恢复。双方均为帝王时代满战斗科技，未列建筑即纯野战，未标散阵即标准阵。';
const BPENDING_WARN_TEXT = '将覆盖刚带入的 A 方阵地，撤销可还原';
const STACKED_QUERY = '(max-width: 960px)';
const VIEWPORT_GAP = 12;
const NUM_UNIT_RE = /\d+(?:\.\d+)?\s*(?:座炮塔|[\u4e00-\u9fa5]+?(?=存|双塔|\s|[（）、，。+＋]|$))/g;

export type MixedPresetCurrentState =
  | { readonly kind: 'b-pending'; readonly aCiv: string }
  | { readonly kind: 'result'; readonly aCiv: string; readonly bCiv: string }
  | { readonly kind: 'stale' }
  | { readonly kind: 'none' };

export interface MixedPresetsBarProps {
  readonly open: boolean;
  readonly disabled?: boolean;
  readonly bPending?: boolean;
  readonly currentState?: MixedPresetCurrentState;
  readonly onToggleOpen: (next: boolean) => void;
  readonly onLoadPreset: (preset: MixedHighlightPreset) => void;
  readonly undoSnapshot: MixedPresetUndoSnapshot | null;
  readonly receiptError: string | null;
  readonly onUndo: () => void;
  readonly focusSignal?: { readonly kind: 'receipt' | 'toggle'; readonly nonce: number } | null;
  readonly rulesSlot?: ReactNode;
  readonly steadyButtonSlot?: ReactNode;
}

const civZhOf = (civEn: string) => civByEn(civEn)?.zh ?? civEn;

/** 按「 vs 」拆分预设原文并去掉与文明徽记重复的前导文明名。 */
export function splitPresetSummary(summary: string, aCivZh: string, bCivZh: string): { readonly a: string; readonly b: string } {
  const parts = summary.split(' vs ');
  const rawA = (parts[0] ?? '').trim();
  const rawB = (parts.slice(1).join(' vs ') || '').trim();
  const strip = (raw: string, civZh: string) => (civZh && raw.startsWith(`${civZh} `) ? raw.slice(civZh.length + 1) : raw);
  return { a: strip(rawA, aCivZh), b: strip(rawB, bCivZh) };
}

/** 计算主载入按钮的 aria-describedby（仅引用当前状态实际渲染且唯一的 ID）。 */
export function buildPresetDescribedBy(bPending: boolean): string {
  return ['mix-presets-origin', 'mix-presets-overwrite-note', ...(bPending ? ['mix-presets-bpending-note'] : [])].join(' ');
}

/** 解析当前局归属提示文案（只读反映已载入局，绝不预写候选胜负）。 */
export function formatCurrentStateCopy(
  bPending: boolean,
  currentState?: MixedPresetCurrentState,
): { readonly kind: MixedPresetCurrentState['kind']; readonly lines: readonly string[] } {
  if (bPending || currentState?.kind === 'b-pending') {
    const aCiv = currentState && 'aCiv' in currentState && currentState.aCiv ? civZhOf(currentState.aCiv) : '';
    return { kind: 'b-pending', lines: [`当前仅带入 A 方（${aCiv}），B 方待配置，尚无战果。`] };
  }
  if (currentState?.kind === 'result') {
    return {
      kind: 'result',
      lines: ['页面与底栏战果仍属原局', `A ${civZhOf(currentState.aCiv)} vs B ${civZhOf(currentState.bCiv)}`],
    };
  }
  if (currentState?.kind === 'stale') {
    return { kind: 'stale', lines: ['当前配置已修改，需重新计算，暂无有效战果。'] };
  }
  return { kind: 'none', lines: ['当前配置暂无有效战果。'] };
}

/** 将「数字 + 单位/兵种/射程/小数」包裹为 .num.nw，其余文本保留自然换行。 */
export function tokenizeNumUnits(text: string): readonly { readonly text: string; readonly isNumUnit: boolean }[] {
  const out: { text: string; isNumUnit: boolean }[] = [];
  let last = 0;
  NUM_UNIT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = NUM_UNIT_RE.exec(text)) !== null) {
    if (match.index > last) out.push({ text: text.slice(last, match.index), isNumUnit: false });
    out.push({ text: match[0], isNumUnit: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), isNumUnit: false });
  return out;
}

function NumText({ text }: { readonly text: string }) {
  const parts = tokenizeNumUnits(text);
  if (parts.length === 1 && !parts[0]?.isNumUnit) return <>{text}</>;
  return (
    <>
      {parts.map((part, idx) =>
        part.isNumUnit ? (
          <span key={idx} className="num nw">
            {part.text}
          </span>
        ) : (
          <Fragment key={idx}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}

function getSafeViewportBand() {
  const topbar = document.querySelector('header.topbar');
  const safeTop = (topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0) + VIEWPORT_GAP;
  const sticky = document.querySelector<HTMLElement>('aside.duel-sticky');
  const stickyRect = sticky && sticky.getBoundingClientRect().height > 0 ? sticky.getBoundingClientRect() : null;
  const safeBottom = (stickyRect ? Math.min(window.innerHeight, stickyRect.top) : window.innerHeight) - VIEWPORT_GAP;
  return { safeTop, safeBottom };
}

function isStackedViewport() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(STACKED_QUERY).matches;
}

function ensureElementInSafeBand(el: HTMLElement | null) {
  if (!el || typeof window === 'undefined') return;
  const rect = el.getBoundingClientRect();
  const { safeTop, safeBottom } = getSafeViewportBand();
  if (rect.top < safeTop) {
    window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - safeTop), behavior: 'auto' });
  } else if (rect.bottom > safeBottom) {
    const avail = safeBottom - safeTop;
    const delta = rect.height > avail ? rect.top - safeTop : rect.bottom - safeBottom;
    window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: 'auto' });
  }
}

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function MixedPresetsBar({
  open,
  disabled = false,
  bPending = false,
  currentState,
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
  const defaultId = MIXED_HIGHLIGHT_PRESETS[0]!.id;
  const [selectedId, setSelectedId] = useState<string>(defaultId);
  const [wasOpen, setWasOpen] = useState(effectiveOpen);
  if (wasOpen !== effectiveOpen) {
    setWasOpen(effectiveOpen);
    if (!effectiveOpen) setSelectedId(defaultId);
  }

  const barRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const confirmRef = useRef<HTMLDivElement | null>(null);
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const receiptRef = useRef<HTMLDivElement | null>(null);
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const lastFocusNonceRef = useRef(0);
  const prevOpenRef = useRef(effectiveOpen);
  const hasAlignedConfirmRef = useRef(false);
  const alignRafRef = useRef<number | null>(null);
  const alignFollowRafRef = useRef<number | null>(null);

  const selectedIndex = Math.max(
    0,
    MIXED_HIGHLIGHT_PRESETS.findIndex((p) => p.id === selectedId),
  );
  const selectedPreset = MIXED_HIGHLIGHT_PRESETS[selectedIndex] ?? MIXED_HIGHLIGHT_PRESETS[0]!;
  const aCivZh = civZhOf(selectedPreset.a.civ);
  const bCivZh = civZhOf(selectedPreset.b.civ);
  const splitSummary = splitPresetSummary(selectedPreset.summary, aCivZh, bCivZh);
  const originCopy = formatCurrentStateCopy(bPending, currentState);
  const describedBy = buildPresetDescribedBy(bPending);

  const cancelAlignFrames = useCallback(() => {
    if (alignRafRef.current !== null) {
      cancelAnimationFrame(alignRafRef.current);
      alignRafRef.current = null;
    }
    if (alignFollowRafRef.current !== null) {
      cancelAnimationFrame(alignFollowRafRef.current);
      alignFollowRafRef.current = null;
    }
  }, []);

  const alignConfirmNow = useCallback(() => {
    const confirmEl = confirmRef.current;
    if (!confirmEl || typeof window === 'undefined') return;
    const { safeTop, safeBottom } = getSafeViewportBand();
    const confirmRect = confirmEl.getBoundingClientRect();
    if (confirmRect.top >= safeTop && confirmRect.bottom <= safeBottom) return;

    const avail = safeBottom - safeTop;
    const minY = Math.max(0, window.scrollY + confirmRect.bottom - safeBottom);
    const maxY = Math.max(0, window.scrollY + confirmRect.top - safeTop);
    let targetY = maxY;
    if (confirmRect.height <= avail && isStackedViewport()) {
      const rowTops: number[] = [];
      for (let i = 0; i < radioRefs.current.length; i += 2) {
        const el = radioRefs.current[i];
        if (!el) continue;
        rowTops.push(Math.round(window.scrollY + el.getBoundingClientRect().top));
      }
      const snapped = rowTops.map((top) => Math.max(0, top - safeTop)).find((y) => y >= minY - 0.5 && y <= maxY + 0.5);
      targetY = snapped !== undefined ? snapped : maxY;
    } else if (confirmRect.height <= avail) {
      targetY = confirmRect.top < safeTop ? maxY : minY;
    }
    window.scrollTo({ top: targetY, behavior: 'auto' });
  }, []);

  const scheduleConfirmAlign = useCallback(() => {
    cancelAlignFrames();
    hasAlignedConfirmRef.current = true;
    if (typeof requestAnimationFrame !== 'function') return;
    alignRafRef.current = requestAnimationFrame(() => {
      alignRafRef.current = null;
      alignConfirmNow();
      // 滚位变化可能触发窄屏底栏显隐，下一帧二次复核底部净空。
      alignFollowRafRef.current = requestAnimationFrame(() => {
        alignFollowRafRef.current = null;
        alignConfirmNow();
      });
    });
  }, [alignConfirmNow, cancelAlignFrames]);

  const scheduleExpandAlign = useCallback(() => {
    cancelAlignFrames();
    hasAlignedConfirmRef.current = false;
    if (typeof requestAnimationFrame !== 'function') return;
    alignRafRef.current = requestAnimationFrame(() => {
      alignRafRef.current = null;
      const barEl = barRef.current;
      const panelEl = panelRef.current;
      if (!barEl || !panelEl || typeof window === 'undefined') return;
      const { safeTop, safeBottom } = getSafeViewportBand();
      const barRect = barEl.getBoundingClientRect();
      const panelRect = panelEl.getBoundingClientRect();
      if (isStackedViewport() || barRect.top < safeTop || panelRect.bottom > safeBottom) {
        window.scrollTo({ top: Math.max(0, window.scrollY + barRect.top - safeTop), behavior: 'auto' });
      }
    });
  }, [cancelAlignFrames]);

  useEffect(() => () => cancelAlignFrames(), [cancelAlignFrames]);

  useIsoLayoutEffect(() => {
    if (effectiveOpen && !prevOpenRef.current) {
      scheduleExpandAlign();
    } else if (!effectiveOpen && prevOpenRef.current) {
      cancelAlignFrames();
      hasAlignedConfirmRef.current = false;
    }
    prevOpenRef.current = effectiveOpen;
  }, [effectiveOpen, cancelAlignFrames, scheduleExpandAlign]);

  useEffect(() => {
    if (effectiveOpen && (hasAlignedConfirmRef.current || receiptError)) {
      scheduleConfirmAlign();
    }
  }, [effectiveOpen, bPending, receiptError, scheduleConfirmAlign]);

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
    if (!effectiveOpen || typeof window === 'undefined') return;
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

  const handleRadioKeyDown = (ev: ReactKeyboardEvent<HTMLButtonElement>, idx: number) => {
    const count = MIXED_HIGHLIGHT_PRESETS.length;
    let nextIdx: number | null = null;
    if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % count;
    else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + count) % count;
    else if (ev.key === 'ArrowDown') nextIdx = (idx + 2) % count;
    else if (ev.key === 'ArrowUp') nextIdx = (idx - 2 + count) % count;
    else if (ev.key === 'Home') nextIdx = 0;
    else if (ev.key === 'End') nextIdx = count - 1;
    else if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      const current = MIXED_HIGHLIGHT_PRESETS[idx];
      if (current) setSelectedId(current.id);
      return;
    }
    if (nextIdx === null) return;
    ev.preventDefault();
    const target = MIXED_HIGHLIGHT_PRESETS[nextIdx];
    if (!target) return;
    setSelectedId(target.id);
    const btn = radioRefs.current[nextIdx];
    if (btn) {
      btn.focus({ preventScroll: true });
      ensureElementInSafeBand(btn);
    }
  };

  return (
    <div
      ref={barRef}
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
        <div ref={panelRef} id="mix-presets-panel" className="mix-presets-panel" data-t="mix-presets-panel">
          <div className="mix-presets-head">
            <h2 id="mix-presets-dir-title" className="mix-presets-dir-title">选择战术</h2>
            <button
              type="button"
              className="mix-preset-close-btn"
              data-t="mix-presets-close"
              onClick={() => {
                onToggleOpen(false);
                toggleBtnRef.current?.focus();
              }}
            >
              收起预设
            </button>
          </div>

          <div className="mix-presets-body">
            <div className="mix-presets-dir" role="radiogroup" aria-labelledby="mix-presets-dir-title">
              <div className="mix-presets-grid">
                {MIXED_HIGHLIGHT_PRESETS.map((preset, idx) => {
                  const checked = preset.id === selectedPreset.id;
                  return (
                    <button
                      key={preset.id}
                      ref={(el) => {
                        radioRefs.current[idx] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      tabIndex={checked ? 0 : -1}
                      className={`mix-preset-radio${checked ? ' is-selected' : ''}`}
                      data-t={`mix-preset-item-${preset.id}`}
                      onClick={() => {
                        setSelectedId(preset.id);
                        scheduleConfirmAlign();
                      }}
                      onKeyDown={(ev) => handleRadioKeyDown(ev, idx)}
                      onFocus={(ev) => ensureElementInSafeBand(ev.currentTarget)}
                    >
                      <span className="mix-preset-radio-dot" aria-hidden="true" />
                      <span className="mix-preset-radio-copy">
                        <span className="mix-preset-name">{preset.name}</span>
                        <span className="mix-preset-tag">
                          <NumText text={preset.conditionTag} />
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              ref={confirmRef}
              className="mix-presets-confirm"
              role="region"
              aria-labelledby="mix-presets-confirm-title"
              data-t="mix-presets-confirm"
            >
              <div className="mix-preset-confirm-head">
                <div className="mix-preset-confirm-title-row">
                  <h3 id="mix-presets-confirm-title" className="mix-preset-confirm-title">
                    {selectedPreset.name}
                  </h3>
                  <span className="mix-preset-status-badge">尚未载入</span>
                </div>
                <p className="mix-preset-confirm-tag">
                  <NumText text={selectedPreset.conditionTag} />
                </p>
              </div>

              <div className="mix-preset-sides">
                <div className="mix-preset-side is-a">
                  <div className="mix-preset-side-head">
                    <CivIcon c={{ en: selectedPreset.a.civ }} alt="" />
                    <span className="mix-preset-camp is-a">A</span>
                    <span className="mix-preset-civ">{aCivZh}</span>
                  </div>
                  <p className="mix-preset-side-spec">
                    <NumText text={splitSummary.a} />
                  </p>
                </div>
                <div className="mix-preset-side is-b">
                  <div className="mix-preset-side-head">
                    <CivIcon c={{ en: selectedPreset.b.civ }} alt="" />
                    <span className="mix-preset-camp is-b">B</span>
                    <span className="mix-preset-civ">{bCivZh}</span>
                  </div>
                  <p className="mix-preset-side-spec">
                    <NumText text={splitSummary.b} />
                  </p>
                </div>
                <div className="mix-preset-sides-meta">
                  <p className="mix-preset-meta">
                    <NumText text={selectedPreset.fieldCountLabel} />
                  </p>
                  {selectedPreset.note && (
                    <p className="mix-preset-note">
                      <NumText text={selectedPreset.note} />
                    </p>
                  )}
                </div>
              </div>

              <div className="mix-preset-confirm-foot">
                <div id="mix-presets-origin" className={`mix-preset-origin is-${originCopy.kind}`}>
                  {originCopy.lines.map((line, i) => (
                    <p key={i} className={i === 1 ? 'mix-preset-origin-match' : 'mix-preset-origin-line'}>
                      {line}
                    </p>
                  ))}
                </div>
                <p className="mix-presets-notice" id="mix-presets-overwrite-note">
                  {OVERWRITE_NOTE_TEXT}
                </p>
                {bPending && (
                  <p className="mix-presets-pending-warn" id="mix-presets-bpending-note" data-t="mix-presets-bpending-warn">
                    {BPENDING_WARN_TEXT}
                  </p>
                )}
                {receiptError && (
                  <div className="mix-preset-receipt is-error" role="status" aria-live="polite" data-t="mix-preset-error">
                    <span>{receiptError}</span>
                  </div>
                )}
                <div className="mix-preset-actions">
                  <button
                    type="button"
                    className="mix-preset-load-btn"
                    data-t={`mix-preset-load-${selectedPreset.id}`}
                    aria-describedby={describedBy}
                    onFocus={scheduleConfirmAlign}
                    onClick={() => {
                      if (disabled) return;
                      onLoadPreset(selectedPreset);
                    }}
                  >
                    载入{selectedPreset.name}
                  </button>
                  <button
                    type="button"
                    className="mix-preset-back-btn"
                    data-t="mix-presets-back"
                    onClick={() => {
                      const target = radioRefs.current[selectedIndex];
                      if (target) {
                        target.focus({ preventScroll: true });
                        ensureElementInSafeBand(target);
                      }
                    }}
                  >
                    返回目录
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {!disabled && !effectiveOpen && receiptError && (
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
          <span>
            已载入{undoSnapshot.presetName} · <NumText text={undoSnapshot.fieldSummary} />。已开始推演。
          </span>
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
