import { useLayoutEffect, useRef } from 'react';
import type { ProductionConfig } from '../../domain/production';
import type { SupplyFieldErrors } from '../../domain/productionSupplyTypes';
import { captureVisibleFieldIds, revealVisibleFieldErrors, type FieldErrorTarget } from './revealFieldError';

const SUPPLY_FIELD_TARGETS: readonly [keyof SupplyFieldErrors, string, string][] = [
  ['relics', 'production-supply-relics', 'production-supply-relics-error'],
  ['ships', 'production-supply-ships', 'production-supply-ships-error'],
  ['feitoria', 'production-supply-feitoria', 'production-supply-feitoria-error'],
  ['millSheep', 'production-supply-mill-sheep', 'production-supply-mill-sheep-error'],
  ['millCows', 'production-supply-mill-cows', 'production-supply-mill-cows-error'],
  ['tuntianSoldiers', 'production-supply-tuntian-soldiers', 'production-supply-tuntian-soldiers-error'],
];

export function useProductionFieldReveal(
  config: ProductionConfig,
  rowStates: readonly { index: number; unitInvalid: boolean; buildingInvalid: boolean; countInvalid: boolean }[],
  supplyFieldErrors: SupplyFieldErrors,
  update: (next: ProductionConfig) => void,
) {
  const prevInvalidRef = useRef<Set<string> | null>(null);
  const pendingInteractionRef = useRef<{ visibleBefore: Set<string>; forceKey?: string } | null>(null);

  const applyUpdate = (next: ProductionConfig, forceKey?: string) => {
    const fieldIds = [
      ...config.rows.flatMap((_, i) => [`production-unit-${i}`, `production-building-${i}`, `production-count-${i}`]),
      ...SUPPLY_FIELD_TARGETS.map(([, fieldId]) => fieldId),
    ];
    pendingInteractionRef.current = { visibleBefore: captureVisibleFieldIds(fieldIds), forceKey };
    update(next);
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
    for (const [key, fieldId, errorId] of SUPPLY_FIELD_TARGETS) {
      if (supplyFieldErrors[key]) currentTargets.push({ key: `supply:${key}`, fieldId, errorId });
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
