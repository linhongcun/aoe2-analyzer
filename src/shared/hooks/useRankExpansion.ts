import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

export type RankExpansion = { objectId: number; age: number; civ: string } & ({ kind: 'row' } | { kind: 'source'; triggerKey: string });
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function useRankExpansion<Row extends { civ: string }>({
  objectId,
  age,
  rows,
  narrow,
  triggerKeys,
  initial,
}: {
  objectId: number;
  age: number;
  rows: readonly Row[];
  narrow: boolean;
  triggerKeys: (row: Row) => readonly string[];
  initial?: RankExpansion | null;
}) {
  const [layout, setLayout] = useState(narrow);
  const [selection, setSelection] = useState<RankExpansion | null>(initial ?? null);
  const tableRef = useRef<HTMLTableElement>(null);
  const previousSource = useRef<{ civ: string; key: string } | null>(null);
  const restore = useRef<{ civ: string; key?: string } | null>(null);
  const prefix = useId();
  const row = rows.find((r) => r.civ === selection?.civ);
  const active =
    selection &&
    row &&
    selection.objectId === objectId &&
    selection.age === age &&
    (layout ? selection.kind === 'row' : selection.kind === 'source' && triggerKeys(row).includes(selection.triggerKey))
      ? selection
      : null;

  useBrowserLayoutEffect(() => {
    if (layout !== narrow) {
      // Keep the old layout mounted until its focused node has been identified.
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && tableRef.current?.contains(focused)) {
        if (focused.matches('button[data-rank-trigger]') || focused.closest('tr[data-rank-panel]')) {
          const civ = focused.closest<HTMLElement>('tr[data-rank-civ]')?.dataset.rankCiv;
          if (civ) {
            const key = layout ? (previousSource.current?.civ === civ ? previousSource.current.key : undefined) : focused.dataset.rankTrigger;
            if (!layout && key) previousSource.current = { civ, key };
            restore.current = { civ, key };
          }
        }
      }
      if (narrow && active?.kind === 'source') {
        previousSource.current = { civ: active.civ, key: active.triggerKey };
        setSelection({ objectId, age, civ: active.civ, kind: 'row' });
      } else setSelection(null);
      setLayout(narrow);
      return;
    }
    if (selection && !active) setSelection(null);
    const target = restore.current;
    if (!target) return;
    restore.current = null;
    const titleRow = [...(tableRef.current?.querySelectorAll<HTMLElement>('tr[data-rank-civ]:not([data-rank-panel])') ?? [])].find(
      (element) => element.dataset.rankCiv === target.civ,
    );
    const buttons = [...(titleRow?.querySelectorAll<HTMLButtonElement>('button[data-rank-trigger]') ?? [])];
    (buttons.find((button) => button.dataset.rankTrigger === target.key) ?? buttons[0] ?? titleRow?.querySelector<HTMLElement>('th[scope="row"]'))?.focus();
  });

  const toggle = (civ: string, triggerKey?: string) => {
    if (active?.civ === civ && (active.kind === 'row' ? triggerKey === undefined : active.triggerKey === triggerKey)) setSelection(null);
    else setSelection(triggerKey === undefined ? { objectId, age, civ, kind: 'row' } : { objectId, age, civ, kind: 'source', triggerKey });
  };
  return { narrow: layout, active, tableRef, toggle, panelId: (civ: string) => `${prefix}-rank-${objectId}-${civ}` };
}
