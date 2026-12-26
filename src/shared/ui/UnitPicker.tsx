/** 共享单位选择器（Issue 1280）：中文/英文/拼音/别名搜索、文明可用置顶与过滤、兵种快捷芯片、分批挂载与焦点陷阱。 */
import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent, type UIEvent } from 'react';
import { civByEn } from '../../data';
import { displayUnitAge } from '../../domain/availabilityAge';
import { civNote, dupIdsIn } from '../../domain/dupNames';
import type { FamilyEntry } from '../../domain/family';
import { AGE_ZH } from '../../domain/ratings';
import type { Unit } from '../../domain/types';
import { buildUnitPickerModel, cleanBuildingName, resolveValidCiv, sliceUnitPickerRows, unitPickerEnterTarget } from '../../domain/unitOrder';
import { UNIT_ROLE_ZH, type UnitRole } from '../../domain/unitRoles';
import { EliteBadge, UnitIcon } from './art';
import { Icon } from './Icon';
import { PickerEmptyState, PickerFoot, PickerPortalDialog, PickerSearchHead, handlePickerKeyDown, usePickerDismiss, useResetOnDisable, useScrollActiveOption } from './PickerShell';
import { useFixedPopover } from './useFixedPopover';
import './UnitPicker.css';

const INITIAL_RENDER_LIMIT = 48;
const RENDER_BATCH_STEP = 48;
const SCROLL_LOAD_MARGIN = 240;
const ROLE_KEYS = Object.keys(UNIT_ROLE_ZH) as UnitRole[];

export interface UnitPickerProps {
  id: string;
  value?: Unit;
  list: readonly FamilyEntry[];
  onChange: (u: Unit) => void;
  label: string;
  civ?: string;
  allowUnavailable?: boolean;
  unavailableGroupTitle?: string;
  disabled?: boolean;
  describedBy?: string;
  invalid?: boolean;
  unavailableText?: string;
  rawValue?: number | string;
  formatLabel?: (unit: Unit) => string;
  optionBadge?: (unit: Unit) => string | null;
  portalClassName?: string;
}

export function UnitPicker({
  id, value, list, onChange, label, civ, allowUnavailable = true, unavailableGroupTitle,
  disabled, describedBy, invalid, unavailableText, rawValue, formatLabel, optionBadge, portalClassName,
}: UnitPickerProps) {
  const validCiv = resolveValidCiv(civ);
  const [open, setOpen] = useState(false);
  const [prevCiv, setPrevCiv] = useState(validCiv);
  const [prevAllowUnavailable, setPrevAllowUnavailable] = useState(allowUnavailable);
  const [q, setQ] = useState('');
  const [role, setRole] = useState<UnitRole | ''>('');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [act, setAct] = useState(0);
  const [renderLimit, setRenderLimit] = useState(INITIAL_RENDER_LIMIT);

  useResetOnDisable(disabled, open, () => { setOpen(false); setQ(''); setRole(''); setRenderLimit(INITIAL_RENDER_LIMIT); });
  if (prevCiv !== validCiv || prevAllowUnavailable !== allowUnavailable) {
    setPrevCiv(validCiv);
    setPrevAllowUnavailable(allowUnavailable);
    if (onlyAvailable) setOnlyAvailable(false);
  }

  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lid = useId();
  const civZh = validCiv ? (civByEn(validCiv)?.zh ?? validCiv) : undefined;
  const effectiveOnlyAvailable = Boolean(validCiv && allowUnavailable && onlyAvailable);
  const isOpen = open && !disabled;

  const model = useMemo(
    () => buildUnitPickerModel({ list, civ: validCiv, query: q, role, onlyAvailable: effectiveOnlyAvailable, allowUnavailable, unavailableGroupTitle }),
    [list, validCiv, q, role, effectiveOnlyAvailable, allowUnavailable, unavailableGroupTitle],
  );
  const dup = useMemo(() => dupIdsIn(model.opts.map((entry) => entry.u)), [model.opts]);
  const visibleRows = useMemo(() => sliceUnitPickerRows(model.rows, renderLimit), [model.rows, renderLimit]);
  const hasMore = model.opts.length > renderLimit;

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    setQ('');
    setRole('');
    setRenderLimit(INITIAL_RENDER_LIMIT);
    if (restoreFocus) btn.current?.focus();
  }, []);
  const closeOffscreen = useCallback(() => close(false), [close]);
  const popover = useFixedPopover(isOpen, btn, panel, closeOffscreen);
  const focusInput = useCallback(() => input.current?.focus(), []);
  usePickerDismiss(isOpen, panel, btn, close, { onFocusOpen: focusInput });
  useScrollActiveOption(isOpen, listRef, act, model.opts.length);

  const resetViewport = () => {
    setAct(0);
    setRenderLimit(INITIAL_RENDER_LIMIT);
    if (listRef.current) listRef.current.scrollTop = 0;
  };
  const updateQuery = (next: string) => { setQ(next); resetViewport(); };
  const updateRole = (next: UnitRole | '') => { setRole(next); resetViewport(); };
  const clearAllFilters = () => { setQ(''); setRole(''); setOnlyAvailable(false); resetViewport(); input.current?.focus(); };
  const pick = (u: Unit) => { onChange(u); close(true); };

  const onListScroll = (e: UIEvent<HTMLDivElement>) => {
    if (!hasMore) return;
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_LOAD_MARGIN) setRenderLimit((n) => Math.min(model.opts.length, n + RENDER_BATCH_STEP));
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) =>
    handlePickerKeyDown(e, {
      panel: panel.current,
      focusSelector: 'input:not([disabled]), button:not([disabled])',
      onEscape: () => close(true),
      canNavigate: (ev) => ev.target === input.current,
      onArrow: (step) => {
        if (!model.opts.length) return setAct(0);
        const next = Math.max(0, Math.min(model.opts.length - 1, act + step));
        setAct(next);
        if (step > 0 && next >= renderLimit - 8) setRenderLimit((n) => Math.min(model.opts.length, Math.max(n + RENDER_BATCH_STEP, next + 16)));
      },
      onEdge: (start) => {
        if (!model.opts.length) return setAct(0);
        if (!start) setRenderLimit(model.opts.length);
        setAct(start ? 0 : model.opts.length - 1);
      },
      onEnter: () => {
        const target = unitPickerEnterTarget(input.current?.value ?? q, q, model.opts, act, model.pool);
        if (target) pick(target);
      },
    });

  const toggleOpen = () => {
    if (disabled) return;
    if (isOpen) return close(true);
    setQ('');
    setRole('');
    const fresh = buildUnitPickerModel({ list, civ: validCiv, query: '', role: '', onlyAvailable: effectiveOnlyAvailable, allowUnavailable, unavailableGroupTitle });
    const found = fresh.opts.findIndex((entry) => entry.u.id === value?.id || (!!value && entry.elite?.id === value.id));
    const initialAct = found < 0 ? 0 : found;
    setAct(initialAct);
    setRenderLimit(Math.max(INITIAL_RENDER_LIMIT, initialAct + 16));
    setOpen(true);
  };

  const hasFilters = Boolean(role || effectiveOnlyAvailable);
  const triggerText = unavailableText ?? (value ? (formatLabel ? formatLabel(value) : value.zh) : '请选择单位');
  const visibleSub = value && !unavailableText ? value.en : '';
  const triggerAriaLabel = visibleSub ? `${label}：${triggerText} ${visibleSub}` : `${label}：${triggerText}`;
  const dataValue = rawValue !== undefined ? String(rawValue) : value?.id !== undefined ? String(value.id) : undefined;

  return (
    <span className="civpick unitpick">
      <button
        ref={btn}
        id={id}
        type="button"
        className="cp-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={triggerAriaLabel}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        data-value={dataValue}
        onClick={toggleOpen}
      >
        {value && <UnitIcon u={value} eager />}
        <span className="cp-name">
          {triggerText}
          {visibleSub && <small> {visibleSub}</small>}
        </span>
        <Icon name="chevron-down" />
      </button>
      <PickerPortalDialog
        isOpen={isOpen}
        label={label}
        panelRef={panel}
        panelClassName={portalClassName ? `cp-panel up-panel ${portalClassName}` : 'cp-panel up-panel'}
        maskClassName="cp-mask up-mask"
        placement={popover.placement}
        style={popover.style}
        sheetPrefix="up"
        onClose={() => close(true)}
        onKeyDown={onKey}
      >
        <PickerSearchHead
          className="cp-head up-head"
          inputRef={input}
          value={q}
          onChange={updateQuery}
          onClear={() => { updateQuery(''); input.current?.focus(); }}
          onClose={() => close(true)}
          placeholder="搜索单位（中文、英文、拼音或别名）"
          listId={lid}
          activeDescendant={model.opts[act] ? `${lid}-${act}` : undefined}
        />
        <div className="up-controls">
          {validCiv && allowUnavailable && (
            <div className="up-civ-row">
              <button
                type="button"
                className={'up-civ-toggle' + (onlyAvailable ? ' is-on' : '')}
                aria-pressed={onlyAvailable}
                onClick={() => { setOnlyAvailable((v) => !v); resetViewport(); }}
              >
                <span>{`仅看 ${civZh}可用`}</span>
                <span className="num nw">{`（${model.availableCount}）`}</span>
              </button>
            </div>
          )}
          <div className="up-chips" role="group" aria-label="兵种快捷筛选">
            <button type="button" className={'up-chip' + (role === '' ? ' is-on' : '')} aria-pressed={role === ''} onClick={() => updateRole('')}>全部</button>
            {ROLE_KEYS.map((rk) => (
              <button
                key={rk}
                type="button"
                className={'up-chip' + (role === rk ? ' is-on' : '')}
                aria-pressed={role === rk}
                aria-label={rk === 'other' ? UNIT_ROLE_ZH.other : undefined}
                onClick={() => updateRole(rk)}
              >
                {rk === 'other' ? '其他' : UNIT_ROLE_ZH[rk]}
              </button>
            ))}
          </div>
        </div>
        <div ref={listRef} className="cp-list up-list" id={lid} role="listbox" aria-label={label} hidden={!model.opts.length} onScroll={onListScroll}>
          {visibleRows.map((row) => {
            if (row.kind === 'head') {
              return (
                <div key={row.key} className="cp-gh up-gh" data-unit-group={row.group} role="presentation">
                  <span>{row.title}</span>
                  <span className="num nw up-gh-cnt">{row.count}</span>
                </div>
              );
            }
            const { entry, available, matchKind, idx } = row;
            const sel = entry.u.id === value?.id || (!!value && entry.elite?.id === value.id);
            const dispAge = displayUnitAge(entry.u.id, entry.u.age, validCiv ?? '');
            const site = cleanBuildingName(entry.u.bz) || '—';
            const ageText = AGE_ZH[dispAge] ?? '';
            return (
              <div
                key={row.key}
                id={`${lid}-${idx}`}
                data-idx={idx}
                data-unit={entry.u.id}
                data-available={available ? 'true' : 'false'}
                role="option"
                aria-selected={sel}
                className={'cp-opt up-opt' + (idx === act ? ' act' : '') + (sel ? ' sel' : '') + (available ? '' : ' is-unavail')}
                onMouseMove={() => setAct(idx)}
                onClick={() => pick(entry.u)}
              >
                <UnitIcon u={entry.u} />
                <span className="cp-name up-name">
                  <span className="up-main">
                    <span className="up-zh">{formatLabel ? formatLabel(entry.u) : entry.u.zh}</span>
                    {dup.has(entry.u.id) && <span className="civnote">{civNote(entry.u, (en) => civByEn(en)?.zh)}</span>}
                    {entry.elite && <EliteBadge />}
                    {validCiv && available && entry.u.type === 'UniqueUnit' && <span className="up-badge up-badge-uq">独特单位</span>}
                    {matchKind === 'py' && <span className="up-badge up-badge-py">拼音命中</span>}
                    {optionBadge?.(entry.u) && <span className="up-badge up-badge-unavail">{optionBadge(entry.u)}</span>}
                    {!available && civZh && <span className="up-badge up-badge-unavail">{`${civZh}不可用`}</span>}
                  </span>
                  <small className="up-sub">{`${entry.u.en} · ${site}${ageText ? ` · ${ageText}` : ''}`}</small>
                </span>
                {sel && <Icon name="check" />}
              </div>
            );
          })}
        </div>
        {!model.opts.length && (
          <PickerEmptyState
            message={q.trim() ? `没有找到匹配“${q.trim()}”的单位` : '当前筛选下没有单位'}
            hint={hasFilters ? '当前已启用文明/兵种筛选' : undefined}
            resetLabel={q || hasFilters ? '清除筛选并查看全部' : undefined}
            onReset={clearAllFilters}
          />
        )}
        <PickerFoot shown={model.shown} total={model.total} />
      </PickerPortalDialog>
    </span>
  );
}
