import { useLayoutEffect, useRef } from 'react';
import { ARABIA_SNAPSHOT } from '../../data/ladder';
import { viewBracket } from '../../domain/ladder';
import type { ArchiveElo } from '../../domain/ladderQuery';

export function HideLowSample({ checked, threshold, onChange }: { checked: boolean; threshold: number; onChange: (checked: boolean) => void }) {
  return (
    <label className="ladder-hide">
      <input type="checkbox" checked={checked} data-testid="ladder-hide-low" data-threshold={threshold} onChange={(event) => onChange(event.target.checked)} />
      隐藏低样本
    </label>
  );
}

export function ArchiveEloFilter({ elo, onSelect }: { elo: ArchiveElo; onSelect: (key: ArchiveElo) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const available: ArchiveElo = 'all';
  useLayoutEffect(() => {
    if (!pending.current) return;
    pending.current = false;
    box.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }, [elo]);

  const selectAll = () => {
    if (elo === available) return;
    pending.current = true;
    onSelect(available);
  };
  return (
    <div className="ladder-filter-row" role="radiogroup" aria-label="历史天梯分段" data-testid="ladder-elo" ref={box}>
      <button
        type="button"
        role="radio"
        className="ladder-elo-option"
        aria-checked={elo === available}
        tabIndex={elo === available ? 0 : -1}
        data-testid="ladder-elo-option"
        data-elo={available}
        onClick={selectAll}
      >
        全部
      </button>
      {elo !== available && (
        <button
          type="button"
          role="radio"
          className="ladder-elo-option"
          aria-checked="true"
          aria-disabled="true"
          data-testid="ladder-elo-disabled"
          data-elo={elo}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key))
              return;
            event.preventDefault();
            selectAll();
          }}
        >
          <span className="nw">{viewBracket(ARABIA_SNAPSHOT, elo).label}</span> 暂无数据
        </button>
      )}
    </div>
  );
}
