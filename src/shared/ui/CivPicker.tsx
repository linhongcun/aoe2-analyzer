/** 文明选择器：桌面弹层 / 窄屏底部抽屉，支持中英拼音搜索、按资料片分组、键盘导航与焦点陷阱。 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { civByEn, civs } from '../../data';
import { DLCS } from '../../domain/dlc';
import { pyMatch } from '../../domain/search';
import type { Civ } from '../../domain/types';
import { CivIcon, DlcImg } from './art';
import { Icon } from './Icon';
import { PickerSearchHead, handlePickerKeyDown, usePickerDismiss } from './PickerShell';
import { Ban, SearchX } from 'lucide-react';

export type CivPickerCloseReason = 'select' | 'clear' | 'cancel' | 'outside';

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
}

export const civMatches = (c: Pick<Civ, 'zh' | 'en' | 'py' | 'pyi'>, ql: string) =>
  !ql || c.zh.includes(ql) || c.en.toLowerCase().includes(ql) || pyMatch(c, ql.replace(/\s+/g, ''));

export function enterTarget(
  live: string,
  shown: string,
  opts: readonly { en: string; c?: Pick<Civ, 'zh' | 'en'> }[],
  act: number,
  pool: readonly Pick<Civ, 'zh' | 'en'>[],
  hasNone: boolean,
): string | undefined {
  const ql = live.trim().toLowerCase();
  const ok = (o: { en: string; c?: Pick<Civ, 'zh' | 'en'> }) => (o.c ? civMatches(o.c, ql) : hasNone && !ql);
  if (ql === shown.trim().toLowerCase()) {
    const o = opts[act];
    if (o && ok(o)) return o.en;
  }
  if (!ql) return hasNone ? '' : pool[0]?.en;
  return pool.find((c) => civMatches(c, ql))?.en;
}

type Row =
  | { kind: 'head'; key: string; dlc: number | null; title: string }
  | { kind: 'opt'; key: string; en: string; c?: Civ }
  | { kind: 'dis'; key: string; c: Civ };

export function CivPicker({
  id, value, onChange, allowed, none, label, suffix, isEnabled, disabledGroup, disabledNote,
  disabledNoteFor, disabledTitleFor, emptyText, selectedPrefix, hideEmptyIcon, compactTrigger,
  disabled, invalid, restoreFocusOnSelect = true, onClose,
}: CivPickerProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [act, setAct] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const mask = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const openRef = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const listId = useId();
  const cur = value ? civByEn(value) : undefined;
  const all = useMemo(() => (allowed ? civs.filter((c) => allowed.includes(c.en)) : civs), [allowed]);
  const pool = useMemo(() => (isEnabled ? all.filter((c) => isEnabled(c.en)) : all), [all, isEnabled]);
  const off = useMemo(() => (isEnabled ? all.filter((c) => !isEnabled(c.en)) : []), [all, isEnabled]);

  const rows: Row[] = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const out: Row[] = [];
    const tail = () => {
      const hit = off.filter((c) => civMatches(c, ql));
      if (!hit.length) return;
      out.push({ kind: 'head', key: 'h-off', dlc: null, title: disabledGroup ?? '暂不可选' });
      hit.forEach((c) => out.push({ kind: 'dis', key: 'off-' + c.en, c }));
    };
    if (none && !ql) out.push({ kind: 'opt', key: '__none', en: '' });
    if (ql) {
      pool.filter((c) => civMatches(c, ql)).forEach((c) => out.push({ kind: 'opt', key: c.en, en: c.en, c }));
      tail();
      return out;
    }
    const groups = new Map<number | null, Civ[]>();
    pool.forEach((c) => groups.set(c.dlc, [...(groups.get(c.dlc) ?? []), c]));
    [...groups.entries()]
      .sort((a, b) => (a[0] ?? 99) - (b[0] ?? 99))
      .forEach(([d, cs]) => {
        out.push({ kind: 'head', key: 'h' + d, dlc: d, title: d == null ? '其他' : `${DLCS[d]!.zh} · ${DLCS[d]!.year}` });
        cs.forEach((c) => out.push({ kind: 'opt', key: c.en, en: c.en, c }));
      });
    tail();
    return out;
  }, [q, pool, off, none, disabledGroup]);
  const opts = rows.filter((r): r is Extract<Row, { kind: 'opt' }> => r.kind === 'opt');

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
    if (open) panel.current?.querySelector(`[data-idx="${act}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [act, open]);

  const pick = (en: string) => {
    onChange(en);
    close(restoreFocusOnSelect, en ? 'select' : 'clear');
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) =>
    handlePickerKeyDown(e, {
      panel: panel.current,
      focusSelector: 'input,button',
      onEscape: () => close(true, 'cancel'),
      canNavigate: (ev) => !(ev.key === 'Enter' && (ev.target as HTMLElement | null)?.closest('button')),
      onArrow: (step) => setAct((a) => Math.max(0, Math.min(opts.length - 1, a + step))),
      onEdge: (start) => setAct(start ? 0 : opts.length - 1),
      onEnter: () => {
        const en = enterTarget(input.current?.value ?? q, q, opts, act, pool, !!none);
        if (en !== undefined) pick(en);
      },
      preventHomeEnd: false,
    });

  let idx = -1;
  return (
    <span className="civpick">
      <button
        ref={btn}
        id={id}
        type="button"
        className="cp-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}：${cur ? (compactTrigger ? `${cur.zh}（${cur.en}）` : cur.zh) : (emptyText ?? none ?? '未选择')}`}
        title={compactTrigger ? (cur ? `${cur.zh} ${cur.en}` : (emptyText ?? none)) : undefined}
        aria-invalid={invalid || undefined}
        data-value={value}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (open) return close(true, 'cancel');
          const i = opts.findIndex((o) => o.en === value);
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
      {open && (
        <>
          <div ref={mask} className="cp-mask" onMouseDown={(event) => { event.preventDefault(); close(true, 'cancel'); }} />
          <div ref={panel} className="cp-panel" role="dialog" aria-modal="true" aria-label={label} onKeyDown={onKey}>
            <PickerSearchHead
              className="cp-head"
              inputRef={input}
              value={q}
              onChange={(v) => { setQ(v); setAct(0); }}
              onClose={() => close(true, 'cancel')}
              placeholder="搜索文明（中/英）"
              listId={listId}
              activeDescendant={opts[act] ? `${listId}-${act}` : undefined}
              closeClassName="cp-x"
            />
            <div className="cp-list" id={listId} role="listbox" aria-label={label}>
              {rows.map((r) => {
                if (r.kind === 'head')
                  return (
                    <div key={r.key} className="cp-gh" role="presentation">
                      {r.dlc != null && <DlcImg i={r.dlc} className="cp-dlc" />}
                      {r.title}
                    </div>
                  );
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
                    role="option"
                    aria-selected={sel}
                    className={'cp-opt' + (i === act ? ' act' : '') + (sel ? ' sel' : '') + (r.c ? '' : ' none')}
                    onMouseMove={() => setAct(i)}
                    onClick={() => pick(r.en)}
                  >
                    {r.c ? <CivIcon c={r.c} /> : <span className="cp-noico" />}
                    <span className="cp-name">
                      {r.c ? r.c.zh : none}
                      {r.c && <small>{r.c.en}</small>}
                      {r.c && suffix && <small className="cp-suf">{suffix}</small>}
                    </span>
                    {sel && <Icon name="check" />}
                  </div>
                );
              })}
              {!rows.some((r) => r.kind !== 'head') && (
                <div className="cp-empty" role="status">
                  <SearchX size={24} aria-hidden />
                  <p>没有找到“{q.trim()}”</p>
                  <p className="cp-hint">可以试试英文名或拼音</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </span>
  );
}
