import { useLayoutEffect, useRef } from 'react';
import type { ProductionConfig } from '../../domain/production';
import type { ProductionEditAction } from '../../domain/productionSupplyCodec';
import type { SupplyFieldErrors } from '../../domain/productionSupplyTypes';

interface FieldErrorTarget {
  key: string;
  fieldId: string;
  errorId: string;
}

function viewportBounds() {
  const topbar = document.querySelector<HTMLElement>('header.topbar');
  const topLimit = (topbar?.getBoundingClientRect().bottom ?? 0) + 4;
  const dock = document.querySelector<HTMLElement>('header.tool-head .tool-head-actions');
  const visibleBottom = dock && getComputedStyle(dock).position === 'fixed' ? Math.min(window.innerHeight, dock.getBoundingClientRect().top) : window.innerHeight;
  return { topLimit, visibleBottom };
}

function captureVisibleFieldIds(fieldIds: readonly string[]): Set<string> {
  const { topLimit, visibleBottom } = viewportBounds();
  const visible = new Set<string>();
  for (const id of fieldIds) {
    const rect = document.getElementById(id)?.getBoundingClientRect();
    if (rect && rect.bottom > topLimit && rect.top < visibleBottom) visible.add(id);
  }
  return visible;
}

function revealVisibleFieldErrors(targets: readonly FieldErrorTarget[], visibleBefore: ReadonlySet<string>) {
  if (!targets.length || !visibleBefore.size) return;
  const { topLimit, visibleBottom } = viewportBounds();
  const bottomLimit = visibleBottom - 8;
  let needed = 0;
  let maxScroll = Number.POSITIVE_INFINITY;
  for (const target of targets) {
    if (!visibleBefore.has(target.fieldId)) continue;
    const fieldRect = document.getElementById(target.fieldId)?.getBoundingClientRect();
    const errRect = document.getElementById(target.errorId)?.getBoundingClientRect();
    if (fieldRect && errRect && errRect.bottom > bottomLimit) {
      maxScroll = Math.min(maxScroll, Math.max(0, Math.floor(fieldRect.top - topLimit)));
      needed = Math.max(needed, Math.ceil(errRect.bottom - bottomLimit));
    }
  }
  const delta = Math.min(needed, maxScroll);
  if (delta > 0 && Number.isFinite(delta)) window.scrollBy(0, delta);
}

const SUPPLY_FIELD_TARGETS: readonly [keyof SupplyFieldErrors, string][] = [
  ['relics', 'production-supply-relics'],
  ['ships', 'production-supply-ships'],
  ['feitoria', 'production-supply-feitoria'],
  ['millSheep', 'production-supply-mill-sheep'],
  ['millCows', 'production-supply-mill-cows'],
  ['tuntianSoldiers', 'production-supply-tuntian-soldiers'],
];

export function useProductionFieldReveal(
  config: ProductionConfig,
  rowStates: readonly { index: number; unitInvalid: boolean; buildingInvalid: boolean; countInvalid: boolean }[],
  supplyFieldErrors: SupplyFieldErrors,
  update: (next: ProductionConfig, action?: ProductionEditAction) => void,
) {
  const prevInvalidRef = useRef<Set<string> | null>(null);
  const pendingInteractionRef = useRef<{ visibleBefore: Set<string>; forceKey?: string } | null>(null);

  const applyUpdate = (next: ProductionConfig, forceKey?: string, action?: ProductionEditAction) => {
    const fieldIds = [
      ...config.rows.flatMap((_, i) => [`production-unit-${i}`, `production-building-${i}`, `production-count-${i}`]),
      ...SUPPLY_FIELD_TARGETS.map(([, fieldId]) => fieldId),
    ];
    pendingInteractionRef.current = { visibleBefore: captureVisibleFieldIds(fieldIds), forceKey };
    update(next, action);
  };

  useLayoutEffect(() => {
    const currentTargets: FieldErrorTarget[] = [];
    for (const s of rowStates) {
      if (s.unitInvalid) currentTargets.push({ key: `unit:${s.index}`, fieldId: `production-unit-${s.index}`, errorId: `production-unit-error-${s.index}` });
      if (s.buildingInvalid)
        currentTargets.push({ key: `building:${s.index}`, fieldId: `production-building-${s.index}`, errorId: `production-building-error-${s.index}` });
      if (s.countInvalid)
        currentTargets.push({ key: `count:${s.index}`, fieldId: `production-count-${s.index}`, errorId: `production-count-error-${s.index}` });
    }
    for (const [key, fieldId] of SUPPLY_FIELD_TARGETS) {
      if (supplyFieldErrors[key]) currentTargets.push({ key: `supply:${key}`, fieldId, errorId: `${fieldId}-error` });
    }
    const prev = prevInvalidRef.current;
    const interaction = pendingInteractionRef.current;
    pendingInteractionRef.current = null;
    prevInvalidRef.current = new Set(currentTargets.map((t) => t.key));
    if (!prev || !interaction) return;
    revealVisibleFieldErrors(
      currentTargets.filter((t) => !prev.has(t.key) || interaction.forceKey === t.key),
      interaction.visibleBefore,
    );
  }, [config, rowStates, supplyFieldErrors]);

  useLayoutEffect(() => {
    pendingInteractionRef.current = null;
  });

  return applyUpdate;
}
