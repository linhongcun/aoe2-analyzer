import { AGE_ZH } from '../../domain/ratings';
import { isSiegeCalculableUnit, minSiegeAttackerAge, siegeUnitEntryVerified } from '../../domain/siege';
import type { Building, Civ, Unit } from '../../domain/types';

export interface UnitSiegeEntry {
  readonly href: string;
  readonly note: string;
}

/** 资料页只承诺工具能原样接受、且缺省结果已核实的 211 标准可算单位链接；合法可训上下文透传 civ 与 aage。 */
export function buildUnitSiegeEntry(
  unit: Unit,
  castle: Building | undefined,
  options?: { context?: Civ; canTrain?: boolean; routeAge?: number; displayAge?: number },
): UnitSiegeEntry | null {
  if (!isSiegeCalculableUnit(unit) || !siegeUnitEntryVerified(unit, castle)) return null;
  const context = options?.context;
  const canTrain = Boolean(options?.canTrain);
  if (context && canTrain && unit.civs.includes(context.en)) {
    const minAge = minSiegeAttackerAge(unit, context.en);
    const rawAge = options?.routeAge ?? options?.displayAge ?? minAge;
    const resolvedAge = Math.max(minAge, Math.min(4, Math.floor(rawAge)));
    const params = new URLSearchParams({ unit: String(unit.id), civ: context.en, aage: String(resolvedAge) });
    return {
      href: `/siege?${params.toString()}`,
      note: `带入${unit.zh} · ${context.zh} · ${AGE_ZH[resolvedAge] ?? `第 ${resolvedAge} 时代`}`,
    };
  }
  return {
    href: `/siege?unit=${unit.id}`,
    note: `仅带入${unit.zh}，进入后可选攻方文明。`,
  };
}

export function unitSiegeHref(unit: Unit, castle: Building | undefined): string | null {
  return buildUnitSiegeEntry(unit, castle)?.href ?? null;
}
