import type { Core } from '../../../data';
import type { MixedSideInput } from '../../../domain/mixedDuelParams';
import type { Unit } from '../../../domain/types';
import { resolveUnitOrForm } from '../../../domain/unitForm';
import type { MixedFieldError, MixedSideView } from './mixedDuel';

export type HeroExcludeTarget =
  | { readonly kind: 'field'; readonly rowIndex: number }
  | { readonly kind: 'ram'; readonly rowIndex: number }
  | { readonly kind: 'bldg'; readonly slotIndex: number; readonly garIndex: number };

export function getMixedHeroTrainLimit(unit: Pick<Unit, 'trainLimit'> | null | undefined): number | null {
  const lim = unit?.trainLimit;
  return typeof lim === 'number' && Number.isFinite(lim) && lim > 0 ? Math.trunc(lim) : null;
}

const posInt = (raw: string | undefined): number | null =>
  raw && /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;

function resolveCanonicalUnit(core: Core, rawUid: string | undefined): Unit | null {
  const uid = posInt(rawUid);
  if (uid === null) return null;
  return resolveUnitOrForm(core.units, core.unitById, uid)?.unit ?? null;
}

export function computeSideHeroUsage(
  core: Core,
  sideInput: MixedSideInput,
  targetUnitId: number,
  exclude?: HeroExcludeTarget,
): number {
  let used = 0;
  sideInput.rows.forEach((row, i) => {
    if (!(exclude?.kind === 'field' && exclude.rowIndex === i)) {
      const fu = resolveCanonicalUnit(core, row.uid);
      if (fu?.id === targetUnitId) {
        const qty = posInt(row.qty);
        if (qty !== null) used += qty;
      }
    }
    if (row.garrison && !(exclude?.kind === 'ram' && exclude.rowIndex === i)) {
      const gu = resolveCanonicalUnit(core, row.garrison.uid);
      if (gu?.id === targetUnitId) {
        const ramQty = posInt(row.qty);
        const perRam = posInt(row.garrison.qty);
        if (ramQty !== null && perRam !== null) used += ramQty * perRam;
      }
    }
  });
  (sideInput.buildings ?? []).forEach((slot, sIdx) => {
    (slot.garrison ?? []).forEach((gar, gIdx) => {
      if (exclude?.kind === 'bldg' && exclude.slotIndex === sIdx && exclude.garIndex === gIdx) return;
      const bu = resolveCanonicalUnit(core, gar.uid);
      if (bu?.id === targetUnitId) {
        const qty = posInt(gar.qty);
        if (qty !== null) used += qty;
      }
    });
  });
  return used;
}

export function remainingMixedHeroQuota(
  core: Core,
  sideInput: MixedSideInput,
  unit: Pick<Unit, 'id' | 'trainLimit'> | null | undefined,
  exclude?: HeroExcludeTarget,
): number | null {
  const lim = getMixedHeroTrainLimit(unit);
  if (!unit || lim === null) return null;
  return Math.max(0, lim - computeSideHeroUsage(core, sideInput, unit.id, exclude));
}

export function isHeroExhaustedElsewhere(
  core: Core,
  sideInput: MixedSideInput,
  unit: Pick<Unit, 'id' | 'trainLimit'> | null | undefined,
  exclude?: HeroExcludeTarget,
): boolean {
  const rem = remainingMixedHeroQuota(core, sideInput, unit, exclude);
  return rem !== null && rem <= 0;
}

export function clampSingleHeroEnterQty(unit: Pick<Unit, 'trainLimit'> | null | undefined, rawQty: number): number {
  const lim = getMixedHeroTrainLimit(unit);
  if (lim !== null) return Math.min(lim, Math.max(1, Math.floor(rawQty) || 1));
  return Math.max(1, Math.floor(rawQty) || 1);
}

interface HeroChannelEntry {
  readonly channel: 'field' | 'ram' | 'bldg';
  readonly field: string;
  readonly rowIndex?: number;
  readonly slotIndex?: number;
  readonly garIndex?: number;
  readonly ramQty?: number;
  readonly perRam?: number;
  readonly total: number;
  readonly bldgName?: string;
}

export interface MixedHeroBannerItem {
  readonly heroKey: string;
  readonly field: string;
  readonly message: string;
}

export function buildMixedHeroBannerErrors(fields: readonly MixedFieldError[]): {
  nonHeroErrors: MixedFieldError[];
  heroBanners: MixedHeroBannerItem[];
} {
  const heroBanners: MixedHeroBannerItem[] = [];
  const seenKeys = new Set<string>();
  const nonHeroErrors: MixedFieldError[] = [];
  for (const err of fields) {
    if (err.heroKey) {
      if (!seenKeys.has(err.heroKey)) {
        seenKeys.add(err.heroKey);
        const side = err.field.startsWith('mix-b-') ? 'B' : 'A';
        const heroName = err.heroName ?? '英雄';
        heroBanners.push({ heroKey: err.heroKey, field: err.field, message: `修正 ${side} 方${heroName}数量` });
      }
    } else {
      nonHeroErrors.push(err);
    }
  }
  return { nonHeroErrors, heroBanners };
}

function conflictMessage(
  heroName: string,
  lim: number,
  entry: HeroChannelEntry,
  all: readonly HeroChannelEntry[],
): string {
  if (all.length === 1) {
    if (entry.channel === 'ram') {
      const rq = entry.ramQty ?? 1;
      if (rq >= 2) return `${rq} 台共 ${entry.total} 名${heroName}，请减至 ${lim} 台 或空车。`;
      return `每车请改为 ${lim} 名${heroName}。`;
    }
    return `本方${heroName}限 ${lim} 名，请减少数量。`;
  }
  if (all.length === 2) {
    const other = all.find((x) => x !== entry)!;
    if (entry.channel === 'bldg' && other.channel === 'bldg') return `${heroName}驻两处，请移除一处。`;
    if (other.channel === 'field') return `野战已有${heroName}，请移除一处。`;
    if (other.channel === 'ram') return `冲车已载${heroName}，请移除一处。`;
    return `${other.bldgName || '城堡'}已驻${heroName}，请移除一处。`;
  }
  return `本方${heroName}限 ${lim} 名，请移除多余驻军。`;
}

export function applyMixedSideHeroLimits(
  core: Core,
  input: MixedSideInput,
  side: 'a' | 'b',
  view: MixedSideView,
): MixedSideView {
  const byHero = new Map<number, { unit: Unit; lim: number; entries: HeroChannelEntry[] }>();
  const record = (unit: Unit | null, entry: HeroChannelEntry) => {
    const lim = getMixedHeroTrainLimit(unit);
    if (!unit || lim === null || entry.total <= 0) return;
    let bucket = byHero.get(unit.id);
    if (!bucket) {
      bucket = { unit, lim, entries: [] };
      byHero.set(unit.id, bucket);
    }
    bucket.entries.push(entry);
  };

  input.rows.forEach((row, i) => {
    const fu = resolveCanonicalUnit(core, row.uid);
    const fQty = posInt(row.qty);
    if (fu && fQty !== null) {
      record(fu, { channel: 'field', field: `mix-${side}-qty-${i}`, rowIndex: i, total: fQty });
    }
    if (row.garrison) {
      const gu = resolveCanonicalUnit(core, row.garrison.uid);
      const perRam = posInt(row.garrison.qty);
      if (gu && fQty !== null && perRam !== null) {
        record(gu, {
          channel: 'ram',
          field: `mix-${side}-gar-qty-${i}`,
          rowIndex: i,
          ramQty: fQty,
          perRam,
          total: fQty * perRam,
        });
      }
    }
  });

  (input.buildings ?? []).forEach((slot, sIdx) => {
    const bid = posInt(slot.bid);
    const bldgName = bid !== null ? (core.buildingById[bid]?.zh ?? '城堡') : '城堡';
    (slot.garrison ?? []).forEach((gar, gIdx) => {
      const bu = resolveCanonicalUnit(core, gar.uid);
      const bQty = posInt(gar.qty);
      if (bu && bQty !== null) {
        record(bu, {
          channel: 'bldg',
          field: `mix-${side}-bldg-${sIdx}-gar-${gIdx}-qty`,
          slotIndex: sIdx,
          garIndex: gIdx,
          total: bQty,
          bldgName,
        });
      }
    });
  });

  const addedErrors: MixedFieldError[] = [];
  const bldgErrorMap = new Map<number, MixedFieldError[]>();
  const brokenSlots = new Set<number>();

  for (const { unit, lim, entries } of byHero.values()) {
    const total = entries.reduce((sum, e) => sum + e.total, 0);
    if (total <= lim) continue;
    const heroKey = `${side}:${unit.id}`;
    for (const entry of entries) {
      const err: MixedFieldError = {
        field: entry.field,
        message: conflictMessage(unit.zh, lim, entry, entries),
        heroKey,
        heroName: unit.zh,
      };
      addedErrors.push(err);
      if (entry.channel === 'bldg' && entry.slotIndex !== undefined) {
        brokenSlots.add(entry.slotIndex);
        const list = bldgErrorMap.get(entry.slotIndex) ?? [];
        list.push(err);
        bldgErrorMap.set(entry.slotIndex, list);
      }
    }
  }

  if (addedErrors.length === 0) return view;

  const buildings = view.buildings?.map((slot, idx) => {
    const extra = bldgErrorMap.get(idx);
    if (!extra || !brokenSlots.has(idx)) return slot;
    return {
      ...slot,
      slot: undefined,
      preview: undefined,
      compileResult: undefined,
      errors: [...slot.errors, ...extra],
    };
  });

  return {
    ...view,
    errors: [...view.errors, ...addedErrors],
    army: null,
    ...(buildings ? { buildings } : {}),
  };
}
