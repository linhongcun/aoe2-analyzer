/**
 * Rule 4 最终冻结契约：零硬编码快照查表构造器（issue 1955）。
 * 零 React 导入、零静态 CORE / datEffects 运行时导入；所有数据由上层异步加载后按参注入并带 WeakMap 缓存。
 */
import type { SandboxSnapshotLookup } from './sandboxSnapshot';
import type { Tech, Unit } from './types';

export interface DatCivBonusLike {
  readonly eco?: readonly {
    readonly tid?: number;
    readonly tech?: string;
    readonly what?: string;
    readonly op?: string;
    readonly v?: number;
  }[];
}

export interface DatCivLike {
  readonly bonus?: readonly DatCivBonusLike[];
}

interface FreeTechRecord {
  readonly techId: number;
  readonly age: number;
  readonly pre: number | null;
}

interface FreeUpgradeRecord {
  readonly unitId: number;
  readonly age: number;
}

type CoreLike = { readonly units: readonly Unit[]; readonly techById: Readonly<Record<number, Tech>> };
type DatCivMapLike = Readonly<Record<string, DatCivLike>>;

const lookupCache = new WeakMap<CoreLike, WeakMap<object, SandboxSnapshotLookup>>();
const NO_DAT_KEY = {};

/**
 * 从已加载的 CORE 与可选 DAT.civs 构建零硬编码的升级链与免费文明科技/单位升级查找器（DE 188329 实核零假阳性）。
 * 仅采纳 `what === '研究时间' && op === 'set' && v === 0` 条目，剔除仅免单项资源（如西班牙免金 / 越南免木）的假阳性。
 */
export function buildSnapshotDataLookup(core: CoreLike, datCivs?: DatCivMapLike): SandboxSnapshotLookup {
  const datKey: object = datCivs ?? NO_DAT_KEY;
  let inner = lookupCache.get(core);
  if (!inner) {
    inner = new WeakMap();
    lookupCache.set(core, inner);
  }
  const hit = inner.get(datKey);
  if (hit) return hit;

  const unitFromMap: Record<number, number> = {};
  for (let i = 0; i < core.units.length; i++) {
    const u = core.units[i]!;
    if (typeof u.from_ === 'number') unitFromMap[u.id] = u.from_;
  }

  const freeTechsByCiv = new Map<string, FreeTechRecord[]>();
  const freeUpgradesByCiv = new Map<string, FreeUpgradeRecord[]>();

  if (datCivs) {
    for (const [civ, civData] of Object.entries(datCivs)) {
      const techs: FreeTechRecord[] = [];
      const seenTech = new Set<number>();
      const upgrades: FreeUpgradeRecord[] = [];
      const seenUpgrade = new Set<number>();

      for (const bonus of civData.bonus ?? []) {
        for (const e of bonus.eco ?? []) {
          if (e.what !== '研究时间' || e.op !== 'set' || e.v !== 0 || e.tid === undefined) continue;
          const tech = core.techById[e.tid];
          if (tech) {
            if (!seenTech.has(e.tid)) {
              seenTech.add(e.tid);
              techs.push({ techId: e.tid, age: tech.age, pre: tech.pre ?? null });
            }
          } else if (e.tech) {
            const targetEn = e.tech.toLowerCase();
            for (let i = 0; i < core.units.length; i++) {
              const u = core.units[i]!;
              if (typeof u.from_ === 'number' && u.en.toLowerCase() === targetEn && u.civs.includes(civ)) {
                if (!seenUpgrade.has(u.id)) {
                  seenUpgrade.add(u.id);
                  upgrades.push({ unitId: u.id, age: u.age });
                }
              }
            }
          }
        }
      }

      if (techs.length > 0) freeTechsByCiv.set(civ, techs);
      if (upgrades.length > 0) freeUpgradesByCiv.set(civ, upgrades);
    }
  }

  const lookup: SandboxSnapshotLookup = {
    unitFromMap,
    freeCivTechIdsAtAge(civ, reachedAge, explicitDoneTechIds) {
      const civFreeTechs = freeTechsByCiv.get(civ);
      if (!civFreeTechs || civFreeTechs.length === 0) return [];
      const done = new Set<number>(explicitDoneTechIds);
      const granted: number[] = [];
      let changed = true;
      while (changed) {
        changed = false;
        for (let i = 0; i < civFreeTechs.length; i++) {
          const ft = civFreeTechs[i]!;
          if (done.has(ft.techId) || ft.age > reachedAge) continue;
          if (ft.pre === null || done.has(ft.pre)) {
            done.add(ft.techId);
            granted.push(ft.techId);
            changed = true;
          }
        }
      }
      granted.sort((a, b) => a - b);
      return granted;
    },
    freeCivUnitUpgradesAtAge(civ, reachedAge) {
      const civUpgrades = freeUpgradesByCiv.get(civ);
      if (!civUpgrades || civUpgrades.length === 0) return [];
      const out: number[] = [];
      for (let i = 0; i < civUpgrades.length; i++) {
        const up = civUpgrades[i]!;
        if (up.age <= reachedAge) out.push(up.unitId);
      }
      out.sort((a, b) => a - b);
      return out;
    },
  };

  inner.set(datKey, lookup);
  return lookup;
}
