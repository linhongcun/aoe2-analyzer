import { CONDITIONAL_TRAINING_FAMILIES } from './trainingUnlocks';
import type { Unit } from './types';

export const SETTLEMENT = 2556;
export const MAPUCHE_CIV = 'Mapuche';
/** DE 188329 马普切文明树聚落（2556）格下列出的 5 个可训练单位及常规主训练建筑（不含 1155）。 */
export const MAPUCHE_SETTLEMENT_UNITS = ([7, 6, 93, 358, 359] as const).map((id) => ({ id, primary: id < 10 ? 87 : 12 }));

const CHURCH_CIVS: readonly string[] = ['Armenians', 'Georgians'];
interface Site { building: number; civ?: string }
type TrainingSites =
  | { kind: 'unavailable' }
  | { kind: 'available'; primary: Site; exceptions?: Site[]; conditional?: Site & { tech: number }; additional?: { building: number; civ: string }[] };

function extraSite(id: number): [number, number, string] | undefined {
  for (const u of MAPUCHE_SETTLEMENT_UNITS) if (u.id === id) return [u.primary, SETTLEMENT, MAPUCHE_CIV];
  return id === 440 ? [82, 1251, 'Bulgarians'] : id === 2586 || id === 2587 ? [12, 104, 'Muisca'] : undefined;
}

function variantOf(id: number) {
  for (const f of CONDITIONAL_TRAINING_FAMILIES)
    for (const p of f.pairs) if (p[0] === id || p[1] === id) return [p[0], p[1], f.civ, f.building, f.tech] as const;
  return undefined;
}

export const catalogueTrainingUnit = (id: number): number => variantOf(id)?.[0] ?? id;

/** 只补充已经按固定文明树核对的训练地点。 */
export function trainingSites(unit: Pick<Unit, 'id' | 'civs'>, civ?: string): TrainingSites | null {
  const { id, civs } = unit;
  const ex = extraSite(id);
  const v = ex ? undefined : variantOf(id);
  if (!ex && !v && id !== 125 && id !== 1811) return null;
  if (civ && !civs.includes(civ)) return { kind: 'unavailable' };
  if (ex) return civ && civ !== ex[2] ? null : { kind: 'available', primary: civ ? { building: ex[0], civ } : { building: ex[0] }, additional: civs.includes(ex[2]) ? [{ building: ex[1], civ: ex[2] }] : [] };
  if (v) return { kind: 'available', primary: { building: 82, civ: v[2] }, conditional: { building: v[3], civ: v[2], tech: v[4] } };
  if (id === 1811) return { kind: 'available', primary: { building: 1806, civ: 'Armenians' } };
  if (civ) return { kind: 'available', primary: { building: CHURCH_CIVS.includes(civ) ? 1806 : 104, civ } };
  return { kind: 'available', primary: { building: 104 }, exceptions: CHURCH_CIVS.filter((o) => civs.includes(o)).map((o) => ({ building: 1806, civ: o })) };
}

export function trainingAtBuilding(unit: Pick<Unit, 'id' | 'civs'>, building: number): { civs: string[]; tech?: number; onlyInOwner?: true } | null {
  const { id, civs } = unit;
  const ex = extraSite(id);
  if (ex) return building === ex[1] ? { civs: civs.includes(ex[2]) ? [ex[2]] : [] } : null;
  const v = variantOf(id);
  if (!v && id !== 125 && id !== 1811) return null;
  const tech = v?.[1] === id ? v[4] : undefined;
  const out = civs.filter((c) => (v ? (tech ? v[3] : 82) : id === 1811 || CHURCH_CIVS.includes(c) ? 1806 : 104) === building);
  return { civs: out, ...(tech ? { tech } : {}), ...(id === 1811 ? { onlyInOwner: true } : {}) };
}
