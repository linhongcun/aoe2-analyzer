import { useEffect, useMemo, useRef, useState } from 'react';
import { unitTierOf, type Families } from '../../domain/family';
import type { Unit } from '../../domain/types';
import { unitQueryMatches } from '../../domain/unitFilters';
import { cleanBuildingName, sortUnitFamilies, unitEntryMatchKind } from '../../domain/unitOrder';
import { Icon } from '../../shared/ui/Icon';
import { UnitAvatar, UnitTierBadge } from '../../shared/ui/UnitOptionPicker';

export interface ArmyUnitPickerProps {
  units: Unit[];
  civ?: string;
  fam?: Families;
  selectedUnitId?: number;
  editingRowIndex?: number;
  onSelect: (u: Unit) => void;
  onClose: () => void;
}

export function ArmyUnitPicker({ units, civ, fam, selectedUnitId, editingRowIndex, onSelect, onClose }: ArmyUnitPickerProps) {
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const mode = editingRowIndex !== undefined ? 'edit' : 'add';
  const ordered = useMemo(
    () =>
      sortUnitFamilies(
        units.map((u) => ({ u })),
        { civ },
      ),
    [units, civ],
  );
  const matches = useMemo(() => ordered.filter((entry) => unitQueryMatches(entry.u, query)), [ordered, query]);

  useEffect(() => {
    if (mode !== 'edit' || selectedUnitId === undefined) return;
    const listEl = listRef.current;
    const selectedEl = listEl?.querySelector<HTMLElement>(`[data-unit="${selectedUnitId}"]`);
    if (!listEl || !selectedEl) return;
    const listRect = listEl.getBoundingClientRect();
    const itemRect = selectedEl.getBoundingClientRect();
    if (itemRect.top < listRect.top || itemRect.bottom > listRect.bottom) {
      listEl.scrollTop = selectedEl.offsetTop - listEl.offsetTop - Math.max(0, (listEl.clientHeight - selectedEl.clientHeight) / 2);
    }
  }, [mode, selectedUnitId]);

  return (
    <div
      className="army-picker"
      data-mode={mode}
      ref={root}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
          return;
        }
        if (
          e.key === 'ArrowDown' ||
          e.key === 'ArrowUp' ||
          ((e.key === 'Home' || e.key === 'End') && (e.target as HTMLElement)?.hasAttribute('data-unit-option'))
        ) {
          e.preventDefault();
          const buttons = [...(root.current?.querySelectorAll<HTMLButtonElement>('[data-unit-option]') ?? [])];
          if (!buttons.length) return;
          if (e.key === 'Home') {
            buttons[0]?.focus();
            return;
          }
          if (e.key === 'End') {
            buttons[buttons.length - 1]?.focus();
            return;
          }
          const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const index = e.key === 'ArrowDown' ? (current + 1) % buttons.length : current <= 0 ? buttons.length - 1 : current - 1;
          buttons[index]?.focus();
        }
      }}
    >
      <div className="army-picker-head ds-row-wrap-between">
        <span className="army-picker-title">
          {mode === 'edit' ? (
            <>
              正在更换<span className="num nw">第 {editingRowIndex! + 1} 行</span>兵种
            </>
          ) : (
            '添加新兵种'
          )}
        </span>
        <span className="army-picker-count ds-muted-xs">
          已显示 <span className="num nw">{`${matches.length} / ${ordered.length}`}</span> 项
        </span>
      </div>
      <label>
        搜索兵种
        <input
          id="army-unit-search"
          type="search"
          autoFocus
          placeholder="搜索兵种（中文、英文或拼音）"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && matches[0]) {
              e.preventDefault();
              onSelect(matches[0].u);
            }
          }}
        />
      </label>
      <div
        className="army-picker-options ds-grid-sm"
        ref={listRef}
        role="listbox"
        aria-label={mode === 'edit' ? `第 ${editingRowIndex! + 1} 行可选兵种` : '添加新兵种列表'}
        hidden={!matches.length}
      >
        {matches.map((entry) => {
          const isSelected = mode === 'edit' && selectedUnitId !== undefined && entry.u.id === selectedUnitId;
          const tier = fam ? unitTierOf(entry.u.id, fam) : undefined;
          return (
            <button
              type="button"
              role="option"
              aria-selected={isSelected}
              className={'btn army-opt' + (isSelected ? ' is-selected' : '')}
              data-unit-option
              data-unit={entry.u.id}
              key={entry.u.id}
              onClick={() => onSelect(entry.u)}
            >
              <UnitAvatar pic={entry.u.pic} zh={entry.u.zh} size="md" />
              <span className="army-opt-body">
                <span className="army-opt-main ds-row-wrap">
                  <span className="army-opt-zh">{entry.u.zh}</span>
                  <span className="army-opt-site ds-muted-xs"> · {cleanBuildingName(entry.u.bz)}</span>
                  <UnitTierBadge tier={tier} />
                  {unitEntryMatchKind(entry, query) === 'py' && <span className="up-badge up-badge-py">拼音命中</span>}
                </span>
              </span>
              {isSelected && (
                <span className="army-opt-cur nw">
                  <Icon name="check" />
                  当前
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!matches.length && (
        <p className="note army-picker-empty" role="status">
          没有匹配的兵种，请修改关键词。
        </p>
      )}
      <button type="button" className="btn" onClick={onClose}>
        取消选择
      </button>
    </div>
  );
}
