/** Rule 4 最终冻结契约：零硬编码快照查表构造器（零 React / CORE / datEffects 静态运行时导入）。 */
import type { SandboxSnapshotLookup } from './sandboxSnapshot';
import type { Tech, Unit } from './types';

export interface DatCivBonusLike { readonly eco?: readonly { readonly tid?: number; readonly tech?: string; readonly what?: string; readonly op?: string; readonly v?: number }[]; }
export interface DatCivLike { readonly bonus?: readonly DatCivBonusLike[]; }

type CoreLike = { readonly units: readonly Unit[]; readonly techById: Readonly<Record<number, Tech>> };
type DatCivMapLike = Readonly<Record<string, DatCivLike>>;

const lookupCache = new WeakMap<CoreLike, WeakMap<object, SandboxSnapshotLookup>>();
const NO_DAT_KEY = {};

export function buildSnapshotDataLookup(core: CoreLike, datCivs?: DatCivMapLike): SandboxSnapshotLookup {
  const datKey: object = datCivs ?? NO_DAT_KEY;
  let inner = lookupCache.get(core);
  if (!inner) { inner = new WeakMap(); lookupCache.set(core, inner); }
  const hit = inner.get(datKey);
  if (hit) return hit;

  const unitFromMap: Record<number, number> = {};
  for (const u of core.units) if (typeof u.from_ === 'number') unitFromMap[u.id] = u.from_;

  const freeTechsByCiv = new Map<string, { readonly techId: number; readonly age: number; readonly pre: number | null }[]>();
  const freeUpgradesByCiv = new Map<string, { readonly unitId: number; readonly age: number }[]>();

  for (const [civ, civData] of Object.entries(datCivs ?? {})) {
    const techs: { techId: number; age: number; pre: number | null }[] = [], seenTech = new Set<number>();
    const upgrades: { unitId: number; age: number }[] = [], seenUpgrade = new Set<number>();
    for (const bonus of civData.bonus ?? []) {
      for (const e of bonus.eco ?? []) {
        if (e.what !== '研究时间' || e.op !== 'set' || e.v !== 0 || e.tid === undefined) continue;
        const tech = core.techById[e.tid];
        if (tech) {
          if (!seenTech.has(e.tid)) { seenTech.add(e.tid); techs.push({ techId: e.tid, age: tech.age, pre: tech.pre ?? null }); }
        } else if (e.tech) {
          const targetEn = e.tech.toLowerCase();
          for (const u of core.units) {
            if (typeof u.from_ === 'number' && u.en.toLowerCase() === targetEn && u.civs.includes(civ) && !seenUpgrade.has(u.id)) {
              seenUpgrade.add(u.id); upgrades.push({ unitId: u.id, age: u.age });
            }
          }
        }
      }
    }
    if (techs.length) freeTechsByCiv.set(civ, techs);
    if (upgrades.length) freeUpgradesByCiv.set(civ, upgrades);
  }

  const lookup: SandboxSnapshotLookup = {
    unitFromMap,
    freeCivTechIdsAtAge(civ, reachedAge, explicitDoneTechIds) {
      const list = freeTechsByCiv.get(civ);
      if (!list?.length) return [];
      const done = new Set<number>(explicitDoneTechIds), granted: number[] = [];
      for (let changed = true; changed; ) {
        changed = false;
        for (const ft of list) {
          if (!done.has(ft.techId) && ft.age <= reachedAge && (ft.pre === null || done.has(ft.pre))) {
            done.add(ft.techId); granted.push(ft.techId); changed = true;
          }
        }
      }
      return granted.sort((a, b) => a - b);
    },
    freeCivUnitUpgradesAtAge(civ, reachedAge) {
      return (freeUpgradesByCiv.get(civ) ?? []).filter((u) => u.age <= reachedAge).map((u) => u.unitId).sort((a, b) => a - b);
    },
  };
  inner.set(datKey, lookup);
  return lookup;
}
