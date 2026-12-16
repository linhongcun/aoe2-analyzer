/** 文明选择器（issue 2028 双模式）：桌面弹层 / 窄屏底部抽屉，支持中英拼音搜索、按资料片分组、双模式筛选与空态原因、键盘导航与焦点陷阱。 */
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { civByEn } from '../../data';
import {
  buildCivPickerModel,
  civMatches,
  enterTarget,
  formatCivSheetTitle,
  type CivPickerScope,
} from '../../domain/civPickerModel';
import { CivIcon, DlcImg } from './art';
import { Icon } from './Icon';
import { PickerSearchHead, handlePickerKeyDown, usePickerDismiss } from './PickerShell';
import { useFixedPopover } from './useFixedPopover';
import { Ban, SearchX } from 'lucide-react';

export { civMatches, enterTarget, type CivPickerScope };
export type CivPickerCloseReason = 'select' | 'clear' | 'cancel' | 'outside';

const NUM_SPAN_RE = /(\d+(?:\s*\/\s*\d+)?(?:\s*个)?)/g;

function WrapNums({ text }: { text: string }) {
  return (
    <>
      {text.split(NUM_SPAN_RE).map((part, idx) =>
        idx % 2 ? (
          <span className="num nw" key={idx}>
            {part}
          </span>
        ) : (
          <Fragment key={idx}>{part}</Fragment>
        ),
      )}
    </>
  );
}

export interface CivPickerProps {
  id: string;
  value: string;
  onChange: (en: string) => void;
  allowed?: readonly string[];
  none?: string;
  label: string;
  suffix?: string;
  isEnabled?: (en: string) => boolean;
  disabledGroup?: string;
  disabledNote?: string;
  disabledNoteFor?: (en: string) => string | undefined;
  disabledTitleFor?: (en: string) => string | undefined;
  emptyText?: string;
  selectedPrefix?: string;
  hideEmptyIcon?: boolean;
  compactTrigger?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  restoreFocusOnSelect?: boolean;
  onClose?: (reason: CivPickerCloseReason) => void;
  /** 实体/筛选上下文（用于模式 1 与模式 2 的分组标题、顶部范围说明与搜索不可选真实原因）。 */
  scope?: CivPickerScope;
  /** 模式 1 开关：受限文明少于全站文明时默认展示全量文明并分组（可训练置顶 + 不可训练沉底选后自动换兵）。 */
  allowUnavailable?: boolean;
  /** 模式 2 对照文明上下文：当前主文明英文名，排除自身并展示对照专属说明与搜索主文明空态。 */
  excludeCiv?: string;
  /** 桌面并排速览栏内按视口固定定位，避免被面板自身滚动区裁切。 */
  fixedPopover?: boolean;
}

export function CivPicker({
  id, value, onChange, allowed, none, label, suffix, isEnabled, disabledGroup, disabledNote,
  disabledNoteFor, disabledTitleFor, emptyText, selectedPrefix, hideEmptyIcon, compactTrigger,
  disabled, invalid, restoreFocusOnSelect = true, onClose, scope, allowUnavailable, excludeCiv, fixedPopover = false,
}: CivPickerProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [act, setAct] = useState(0);
  const [onlyAvailable, setOnlyAvailable] = useState(false);

  const scopeName = scope && 'name' in scope ? scope.name : '';
  const allowedSig = allowed ? `${scope?.kind ?? ''}:${scopeName}:${allowUnavailable ? 1 : 0}:${allowed.join(',')}` : '';
  const [prevAllowedSig, setPrevAllowedSig] = useState(allowedSig);
  if (prevAllowedSig !== allowedSig) {
    setPrevAllowedSig(allowedSig);
    if (onlyAvailable) setOnlyAvailable(false);
  }

  const btn = useRef<HTMLButtonElement>(null);
  const mask = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const listId = useId();
  const cur = value ? civByEn(value) : undefined;
  const model = useMemo(
    () =>
      buildCivPickerModel({
        allowed,
        none,
        query: q,
        scope,
        allowUnavailable,
        excludeCiv,
        onlyAvailable,
        isEnabled,
        disabledGroup,
      }),
    [allowed, none, q, scope, allowUnavailable, excludeCiv, onlyAvailable, isEnabled, disabledGroup],
  );
  const safeAct = model.opts.length ? Math.min(act, model.opts.length - 1) : 0;

  const close = useCallback((restoreFocus = true, reason: CivPickerCloseReason = 'cancel') => {
    if (!openRef.current) return;
    openRef.current = false;
    setOpen(false);
    setQ('');
    if (restoreFocus) btn.current?.focus();
    onCloseRef.current?.(reason);
  }, []);

  const focusInput = useCallback(() => input.current?.focus(), []);
  usePickerDismiss(open, panel, btn, close, { maskRef: mask, onFocusOpen: focusInput, preventEscDefault: false });
  useEffect(() => {
    if (open && model.opts.length) {
      panel.current?.querySelector(`[data-idx="${safeAct}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [safeAct, open, model.opts.length]);

  const resetListScroll = () => {
    setAct(0);
    if (listRef.current) listRef.current.scrollTop = 0;
  };

  const pick = (en: string) => {
    onChange(en);
    close(restoreFocusOnSelect, en ? 'select' : 'clear');
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) =>
    handlePickerKeyDown(e, {
      panel: panel.current,
      focusSelector: 'input:not([disabled]), button:not([disabled])',
      onEscape: () => close(true, 'cancel'),
      canNavigate: (ev) => ev.target === input.current,
      onArrow: (step) =>
        setAct((a) => (!model.opts.length ? 0 : Math.max(0, Math.min(model.opts.length - 1, Math.min(a, model.opts.length - 1) + step)))),
      onEdge: (start) => setAct(!model.opts.length ? 0 : start ? 0 : model.opts.length - 1),
      onEnter: () => {
        const en = enterTarget(input.current?.value ?? q, q, model.opts, safeAct, model.activePool, !!none);
        if (en !== undefined) pick(en);
      },
      preventHomeEnd: false,
    });

  const handleEmptyAction = () => {
    if (model.empty?.kind === 'mode1-filtered') {
      setOnlyAvailable(false);
    } else if (model.empty?.kind === 'mode2-excluded') {
      setQ('');
    }
    resetListScroll();
    input.current?.focus();
  };

  const closeOffscreen = useCallback(() => close(false, 'outside'), [close]);
  const fixedPopoverLayout = useFixedPopover(open && fixedPopover, btn, panel, closeOffscreen, { maxWidth: 420, maxHeight: 440 });

  const sheetTitle = formatCivSheetTitle(label);
  const unitScopeName = scope && 'name' in scope ? scope.name : '';
  const emptyLabel = emptyText ?? none ?? '未选择';
  const selectedName = cur ? (compactTrigger ? `${cur.zh}（${cur.en}）` : `${cur.zh} ${cur.en}`) : emptyLabel;
  const prefixedName = cur && !compactTrigger && selectedPrefix && !label.endsWith(selectedPrefix) ? `${selectedPrefix} ${selectedName}` : selectedName;
  const triggerAriaLabel = label === prefixedName ? label : `${label}：${prefixedName}`;
  let idx = -1;

  const popoverContent = open ? (
    <>
          <div ref={mask} className="cp-mask" onMouseDown={(event) => { event.preventDefault(); close(true, 'cancel'); }} />
          <div
            ref={panel}
            className="cp-panel"
            role="dialog"
            aria-modal="true"
            aria-label={label}
            data-placement={fixedPopover ? fixedPopoverLayout.placement : undefined}
            style={fixedPopover ? fixedPopoverLayout.style : undefined}
            onKeyDown={onKey}
          >
            <div className="cp-sheet-bar">
              <span className="cp-grip" aria-hidden="true" />
              <div className="cp-sheet-head">
                <span className="cp-sheet-title">{sheetTitle}</span>
                <button type="button" className="cp-sheet-close" aria-label="关闭" onClick={() => close(true, 'cancel')}>
                  <Icon name="x" />
                </button>
              </div>
            </div>
            <PickerSearchHead
              className="cp-head"
              inputRef={input}
              value={q}
              onChange={(v) => { setQ(v); resetListScroll(); }}
              onClose={() => close(true, 'cancel')}
              placeholder="搜索文明（中/英）"
              listId={listId}
              activeDescendant={model.opts[safeAct] ? `${listId}-${safeAct}` : undefined}
              closeClassName="cp-x cp-desktop-close"
            />
            {model.mode === 'mode1' && (
              <div className="cp-controls">
                <button
                  type="button"
                  className={'cp-filter-toggle' + (onlyAvailable ? ' is-on' : '')}
                  aria-pressed={onlyAvailable}
                  onClick={() => {
                    setOnlyAvailable((v) => !v);
                    resetListScroll();
                  }}
                >
                  {onlyAvailable && <Icon name="check" className="ic cp-filter-check" />}
                  <span>{`仅看可训练「${unitScopeName}」`}</span>
                  <span className="num nw">{`（${model.availCount}）`}</span>
                </button>
              </div>
            )}
            {model.mode === 'mode2' && model.scopeBanner && (
              <div className="cp-scope-bar" data-t="cp-scope-bar">
                <Icon name="info" className="ic cp-scope-ic" />
                <span>
                  <WrapNums text={model.scopeBanner} />
                </span>
              </div>
            )}
            <div ref={listRef} className="cp-list" id={listId} role="listbox" aria-label={label} hidden={!model.hasVisibleItem}>
              {model.rows.map((r) => {
                if (r.kind === 'section') {
                  return (
                    <div key={r.key} className={`cp-sec is-${r.tone}`} data-civ-group={r.group} role="presentation">
                      <span>{r.title}</span>
                      <span className="num nw cp-sec-cnt">{r.count}</span>
                    </div>
                  );
                }
                if (r.kind === 'head') {
                  return (
                    <div key={r.key} className="cp-gh" role="presentation">
                      {r.dlc != null && (
                        <span className="cp-dlc-wrap" aria-hidden="true">
                          <DlcImg i={r.dlc} className="cp-dlc" />
                        </span>
                      )}
                      {r.title}
                    </div>
                  );
                }
                if (r.kind === 'dis') {
                  const note = disabledNoteFor?.(r.c.en) ?? disabledNote;
                  const tip = `${r.c.zh}：${disabledTitleFor?.(r.c.en) ?? note ?? '暂不可选'}，暂不能选`;
                  return (
                    <div key={r.key} className="cp-opt dis" role="option" aria-selected={false} aria-disabled="true" data-civ={r.c.en} title={tip} aria-label={tip}>
                      <CivIcon c={r.c} />
                      <span className="cp-name">
                        {r.c.zh}<small>{r.c.en}</small>{note && <small className="cp-dis-note">{note}</small>}
                      </span>
                      <Ban size={16} aria-hidden />
                    </div>
                  );
                }
                idx++;
                const i = idx;
                const sel = r.en === value;
                return (
                  <div
                    key={r.key}
                    id={`${listId}-${i}`}
                    data-idx={i}
                    data-civ={r.en || '__none'}
                    data-available={r.available ? 'true' : 'false'}
                    role="option"
                    aria-selected={sel}
                    className={
                      'cp-opt' +
                      (i === safeAct ? ' act' : '') +
                      (sel ? ' sel' : '') +
                      (r.c ? '' : ' none') +
                      (!r.available ? ' is-unavail' : '')
                    }
                    onMouseMove={() => setAct(i)}
                    onClick={() => pick(r.en)}
                  >
                    {r.c ? <CivIcon c={r.c} /> : <span className="cp-noico" />}
                    <span className="cp-name">
                      {r.c ? (
                        r.available ? (
                          r.c.zh
                        ) : (
                          <span className="cp-row-main">
                            <span className="cp-zh">{r.c.zh}</span>
                            <span className="cp-swap-tag nw">换兵</span>
                          </span>
                        )
                      ) : (
                        none
                      )}
                      {r.c && <small>{r.c.en}</small>}
                      {r.c && suffix && <small className="cp-suf">{suffix}</small>}
                    </span>
                    {sel && <Icon name="check" />}
                  </div>
                );
              })}
            </div>
            {model.empty && (
              <div className="cp-empty" role="status" data-t="cp-empty">
                <SearchX size={24} aria-hidden />
                <p>
                  <WrapNums text={model.empty.main} />
                </p>
                {model.empty.kind === 'not-found' ? (
                  <p className="cp-hint">{model.empty.hint}</p>
                ) : (
                  <>
                    <p className="cp-empty-sub">
                      <WrapNums text={model.empty.sub} />
                    </p>
                    <button type="button" className="cp-empty-action" onClick={handleEmptyAction}>
                      <Icon name="rotate-ccw" />
                      {model.empty.actionLabel}
                    </button>
                  </>
                )}
              </div>
            )}
            {(model.mode === 'mode1' || model.mode === 'mode2') && (
              <div className="cp-foot" data-t="cp-foot">
                <span className="cp-foot-count">
                  {model.mode === 'mode1' ? (
                    onlyAvailable ? (
                      <>
                        已显示 <span className="num nw">{`${model.shownCivCount} / ${model.totalCivs}`}</span> 个文明（仅看可训练）
                      </>
                    ) : (
                      <>
                        已显示 <span className="num nw">{`${model.shownCivCount} / ${model.totalCivs}`}</span> 个文明（可训练{' '}
                        <span className="num nw">{model.availCount}</span>）
                      </>
                    )
                  ) : q.trim() ? (
                    <>
                      已匹配 <span className="num nw">{`${model.shownCivCount} / ${model.availCount}`}</span> 个可选文明
                    </>
                  ) : (
                    <>
                      可选 <span className="num nw">{`${model.availCount} / ${model.totalCivs}`}</span> 个文明
                    </>
                  )}
                </span>
                <span className="cp-foot-keys">方向键 · Enter · Esc</span>
              </div>
            )}
          </div>
    </>
  ) : null;

  return (
    <span className="civpick">
      <button
        ref={btn}
        id={id}
        type="button"
        className="cp-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={triggerAriaLabel}
        title={compactTrigger ? (cur ? `${cur.zh} ${cur.en}` : (emptyText ?? none)) : undefined}
        aria-invalid={invalid || undefined}
        data-value={value}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (open) return close(true, 'cancel');
          const i = model.opts.findIndex((o) => o.en === value);
          setAct(i < 0 ? 0 : i);
          openRef.current = true;
          setOpen(true);
        }}
      >
        {cur && selectedPrefix ? <span className="cp-lab">{selectedPrefix}</span> : null}
        {cur ? <CivIcon c={cur} /> : hideEmptyIcon ? null : <span className="cp-noico" />}
        <span className="cp-name">
          {cur ? cur.zh : (emptyText ?? none)}
          {cur && !compactTrigger && <small> {cur.en}</small>}
        </span>
        <Icon name="chevron-down" />
      </button>
      {fixedPopover && popoverContent && typeof document !== 'undefined' ? createPortal(popoverContent, document.body) : popoverContent}
    </span>
  );
}
