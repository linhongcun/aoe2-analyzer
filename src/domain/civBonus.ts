/**
 * 文明加成 / 团队加成作为一等实体（与科技同等对待）。
 * 数值效果与模拟器同源：effects.ts 合成的 CIV_BONUSES / BUILDING_CIV_BONUSES / TEAM_BONUSES。
 */
import { effectKey, effectParts, unitGroup } from './affects';
import { buildingBase, type BCivBonus, type BPred } from './buildingSim';
import { BUILDING_TYPE_ZH } from './buildings';
import {
  bonusUnavailableTechs,
  buildTechByEn,
  buildTechFxAffects,
  buildTechFxExample,
  datEntryUnavailableTechs,
  type BonusAffectGroup,
  type BonusAffectRow,
  type TechExampleBlock,
  type TechExampleKind,
  type TechTriggerMeta,
} from './civBonusTechFx';
import type { DatConditionalEntry, DatEco, DatEntry } from './datEffects';
import {
  activeRelicBonus,
  BONUS_DAT,
  BONUS_SRC,
  BUILDING_CIV_BONUSES,
  CIV_BONUSES,
  CIV_RELIC_BONUSES,
  CIV_TECH_EXTRAS,
  DAT_FRESH,
  TEAM_BLD,
  TEAM_BONUSES,
  TEAM_ECO,
  type BonusSrc,
  type CivBonus,
  type CivRelicBonus,
  type TeamBonus,
  type TechExtra,
} from './effects';
import { formatHp } from './hpFormat';
import { round2 } from './shared/formatNumbers';
import { applyEffects, baseStats } from './simulator';
import type { Building, Civ, Effect, NumStat, StatSet, Tech, Unit } from './types';

export { bonusUnavailableTechs, buildTechByEn, datEntryUnavailableTechs, type BonusAffectGroup, type TechExampleBlock, type TechTriggerMeta };

export type BonusCat = '经济' | '军事' | '建筑' | '科技' | '费用' | '海军' | '僧侣' | '其他';
export const BONUS_CATS: BonusCat[] = ['经济', '军事', '建筑', '科技', '费用', '海军', '僧侣', '其他'];

export interface CivBonusEnt {
  id: string;
  civ: string;
  idx: number | 'team';
  team: boolean;
  zh: string;
  en: string;
  ages: number[] | null;
  cats: BonusCat[];
  unitFx: CivBonus[];
  bldFx: BCivBonus[];
  teamFx: TeamBonus[];
  teamBld: [BPred, Effect[]][];
  techFx: [string, TechExtra][];
  relicFx?: CivRelicBonus;
  src: BonusSrc;
  dat: (DatEntry | DatConditionalEntry)[];
  eco: DatEco[];
  fresh: boolean | null;
  encoded: boolean;
}
export interface RelicExampleRow {
  relics: number;
  stat: NumStat;
  before: number;
  after: number;
}
export interface Example {
  name: string;
  kind: 'unit' | 'building';
  id: number;
  rows: [number[], NumStat, number, number][];
  relicRows?: RelicExampleRow[];
  techBlocks?: TechExampleBlock[];
  techMode?: TechExampleKind;
  unavailableTechs?: Tech[];
}

const AGE_EN: Record<string, number> = { Dark: 1, Feudal: 2, Castle: 3, Imperial: 4 };
export function parseAges(en: string): number[] | null {
  const st = en.match(/starting in (Dark|Feudal|Castle|Imperial) Age/);
  if (st) return [1, 2, 3, 4].filter((a) => a >= AGE_EN[st[1]!]!);
  const m = en.match(/in ((?:(?:Dark|Feudal|Castle|Imperial)\/?)+) Age/);
  return m
    ? m[1]!
        .split('/')
        .map((x) => AGE_EN[x]!)
        .filter(Boolean)
    : null;
}

const AGE_PHRASE_RE = /(?:Dark|Feudal|Castle|Imperial)(?:(?:\/|,\s*(?:and\s+)?|\s+and\s+)(?:Dark|Feudal|Castle|Imperial))*\s+Ages?/gi;

const CAT_PATTERNS: readonly [BonusCat, RegExp][] = [
  ['海军', /Ship|Galley|Dromon|Longship|Galleon|Warship|Dock|Caravel|Lou Chuan|Fish Trap|Careening|Dry Dock|Turtle/i],
  ['僧侣', /\bMonks?\b|Monaster|Relic|Fortified Church|Fervor|Sanctity|faith|healing/i],
  ['费用', /\bcosts?\b|\bfree\b|discount|cheaper/i],
  ['科技', /technolog|upgrade|Loom|Bloodlines|Chemistry|Parthian Tactics|Siege Engineers|Wheelbarrow|Hand Cart|\bAdvancing to\b/i],
  [
    '经济',
    /Villager|\bwork\b|gather|Farm|Fish|Lumber|Miner|Forag|Hunt|Shepherd|Trade|Market|resource|drop off|carry|Mill|Camp|Livestock|food|gold|wood|stone|Pasture|Folwark|population|Start with|Mule Cart|\bCaravans?\b|Wheelbarrow|Hand Cart/i,
  ],
  ['建筑', /Town Center|Building|Castle|Tower|Wall|House|Fortif|Krepost|Donjon|Settlement|Caravanserai|Feitoria|repair/i],
  [
    '军事',
    /HP|attack|armor|range|line of sight|move|Infantry|Cavalry|Archer|Mounted|Units?\b|Soldiers|Spearman|Militia|Knight|Scout|Elephant|Camel|Siege|Gunpowder|Skirmisher|Scorpion|Trebuchet|Condottier[io]|Dromon|Cannon Galleon|Hand Cannoneer|Cavalier|Parthian Tactics/i,
  ],
];

export function classify(en: string): BonusCat[] {
  const bldgText = en.replace(AGE_PHRASE_RE, '');
  const matched = new Set<BonusCat>(CAT_PATTERNS.filter(([cat, re]) => re.test(cat === '建筑' ? bldgText : en)).map(([cat]) => cat));
  return matched.size ? BONUS_CATS.filter((x) => matched.has(x)) : ['其他'];
}

export function civBonuses(c: Civ): CivBonusEnt[] {
  const U = CIV_BONUSES[c.en] ?? [],
    B = BUILDING_CIV_BONUSES[c.en] ?? [];
  const list: CivBonusEnt[] = c.bon.map((zh, i) => {
    const en = c.bonEn[i] ?? '',
      unitFx = U.filter((x) => x[3] === i),
      bldFx = B.filter((x) => x[3] === i);
    const src = BONUS_SRC[c.en]?.[String(i)] ?? 'text';
    const techFx: [string, TechExtra][] =
      src === 'dat'
        ? Object.entries(CIV_TECH_EXTRAS[c.en] ?? {}).flatMap(([t, l]) => l.filter((x) => x.idx === i).map((x) => [t, x] as [string, TechExtra]))
        : [];
    const civRelic = CIV_RELIC_BONUSES[c.en],
      relicFx = civRelic && civRelic.idx === i ? civRelic : undefined;
    return {
      id: `${c.en}-${i}`,
      civ: c.en,
      idx: i,
      team: false,
      zh,
      en,
      ages: parseAges(en),
      cats: classify(en),
      unitFx,
      bldFx,
      teamFx: [],
      teamBld: [],
      techFx,
      ...(relicFx ? { relicFx } : {}),
      src,
      dat: BONUS_DAT[c.en]?.[String(i)] ?? [],
      eco: [],
      fresh: DAT_FRESH(c.en, String(i)),
      encoded: unitFx.length + bldFx.length + techFx.length > 0 || Boolean(relicFx),
    };
  });
  const teamFx = TEAM_BONUSES.filter((t) => t[0] === c.en),
    teamBld = TEAM_BLD[c.en] ?? [];
  list.push({
    id: `${c.en}-team`,
    civ: c.en,
    idx: 'team',
    team: true,
    zh: c.tb,
    en: c.tbEn,
    ages: parseAges(c.tbEn),
    cats: classify(c.tbEn),
    unitFx: [],
    bldFx: [],
    teamFx,
    teamBld,
    techFx: [],
    src: BONUS_SRC[c.en]?.team ?? 'text',
    dat: [],
    eco: TEAM_ECO[c.en] ?? [],
    fresh: DAT_FRESH(c.en, 'team'),
    encoded: teamFx.length + teamBld.length > 0,
  });
  return list;
}

export const allCivBonuses = (civs: readonly Civ[]) => civs.flatMap(civBonuses);
export const unitEffects = (b: CivBonusEnt, u: Unit, age: number): Effect[] => [
  ...b.unitFx.filter(([f]) => f(u)).flatMap(([, g]) => g(age)),
  ...b.teamFx.filter(([, , f]) => f(u)).flatMap((t) => t[3](u)),
];
export const bldEffects = (b: CivBonusEnt, x: Building, age: number): Effect[] => [
  ...b.bldFx.filter(([f]) => f(x)).flatMap(([, g]) => g(age)),
  ...b.teamBld.filter(([f]) => f(x)).flatMap(([, fx]) => fx),
];

export function bonusAffects(
  b: CivBonusEnt,
  units: readonly Unit[],
  buildings: readonly Building[],
  civOnly = true,
  techs?: readonly Tech[],
): BonusAffectGroup[] {
  const G = new Map<string, Map<string, BonusAffectRow>>();
  const ensure = (g: string, k: string, parts: BonusAffectRow['parts']) => {
    const m = G.get(g) ?? (G.set(g, new Map()), G.get(g)!);
    return m.get(k) ?? (m.set(k, { effect: k, parts, units: [], buildings: [] }), m.get(k)!);
  };
  const own = (civs: string[]) => !civOnly || b.team || civs.includes(b.civ);
  for (const u of units) {
    if (!own(u.civs)) continue;
    const ef = unitEffects(b, u, 4);
    if (ef.length) ensure(unitGroup(u), effectKey(ef), effectParts(ef)).units.push(u);
    if (b.relicFx?.unitIds.has(u.id)) {
      const label = `每件圣物 攻击 +${b.relicFx.perRelicAtk}（最多 +${b.relicFx.maxAtk}）`;
      ensure(unitGroup(u), label, [{ icon: 'atk', text: label }]).units.push(u);
    }
  }
  for (const x of buildings) {
    if (!own(x.civs)) continue;
    const ef = bldEffects(b, x, 4);
    if (ef.length) ensure(BUILDING_TYPE_ZH[x.type] + '建筑', effectKey(ef), effectParts(ef)).buildings.push(x);
  }
  const baseGroups: BonusAffectGroup[] = [...G.entries()].map(([group, m]) => ({ group, rows: [...m.values()] }));
  if (!b.techFx.length || !techs?.length) return baseGroups;
  const techGroups = buildTechFxAffects(b, units, techs, civOnly);
  if (!baseGroups.length) return techGroups;
  const merged = new Map<string, BonusAffectRow[]>(baseGroups.map((g) => [g.group, [...g.rows]]));
  for (const tg of techGroups) (merged.get(tg.group) ?? (merged.set(tg.group, []), merged.get(tg.group)!)).push(...tg.rows);
  return [...merged.entries()].map(([group, rows]) => ({ group, rows }));
}

const STATS: NumStat[] = ['hp', 'atk', 'ma', 'pa', 'rng', 'spd', 'los', 'rof', 'gar', 'bt', 'minr'];
function diffRows(base: StatSet, f: (age: number) => Effect[], ages: number[]): Example['rows'] {
  const out: Example['rows'] = [],
    last = new Map<NumStat, Example['rows'][number]>();
  for (const a of ages) {
    const S: StatSet = { ...base, bonus: { ...base.bonus }, armc: { ...base.armc } };
    applyEffects(S, f(a));
    S.rof = S.rof / S.rofx;
    for (const k of STATS) {
      if (Math.abs(S[k] - base[k]) < 1e-9) continue;
      const v = k === 'hp' ? S.hp : round2(S[k]);
      const shown = k === 'hp' ? formatHp(v) : String(v);
      const p = last.get(k);
      if (p && (k === 'hp' ? formatHp(p[3]) === shown : p[3] === v) && p[0].at(-1) === a - 1) p[0].push(a);
      else {
        const r: Example['rows'][number] = [[a], k, base[k], v];
        out.push(r);
        last.set(k, r);
      }
    }
  }
  return out;
}

export function bonusExample(b: CivBonusEnt, units: readonly Unit[], buildings: readonly Building[], prefer?: string, techs?: readonly Tech[]): Example | null {
  if (b.relicFx) {
    const us = units.filter((u) => u.civs.length && b.relicFx!.unitIds.has(u.id) && u.civs.includes(b.civ));
    const pick = us.find((u) => u.en === prefer) ?? [...us].sort((x, y) => y.age - x.age || y.hp - x.hp)[0];
    if (pick) {
      const base = baseStats(pick),
        relicRows: RelicExampleRow[] = [];
      for (let count = 0; count <= b.relicFx.maxRelics; count++) {
        const S: StatSet = { ...base, bonus: { ...base.bonus }, armc: { ...base.armc } };
        const active = activeRelicBonus(b.civ, pick, Math.max(4, b.relicFx.minAge), count);
        if (active) applyEffects(S, active.fx);
        relicRows.push({ relics: count, stat: 'atk', before: base.atk, after: round2(S.atk) });
      }
      return { name: pick.zh, kind: 'unit', id: pick.id, rows: [], relicRows };
    }
  }
  const ages = b.team ? [4] : [1, 2, 3, 4];
  const us = units.filter((u) => u.civs.length && unitEffects(b, u, 4).length && (b.team || u.civs.includes(b.civ)));
  const pick = us.find((u) => u.en === prefer) ?? [...us].sort((x, y) => y.age - x.age || y.hp - x.hp)[0];
  if (pick) {
    const rows = diffRows(baseStats(pick), (a) => unitEffects(b, pick, a), ages);
    if (rows.length) return { name: pick.zh, kind: 'unit', id: pick.id, rows: b.team ? rows.map((r) => [[], r[1], r[2], r[3]]) : rows };
  }
  const bs = buildings.filter((x) => bldEffects(b, x, 4).length && x.civs.includes(b.civ));
  const bx = bs.find((x) => x.en === prefer) ?? bs.find((x) => x.en === 'Town Center') ?? bs[0];
  if (bx) {
    const rows = diffRows(buildingBase(bx), (a) => bldEffects(b, bx, a), ages);
    if (rows.length) return { name: bx.zh, kind: 'building', id: bx.id, rows };
  }
  return b.techFx.length && techs?.length ? buildTechFxExample(b, units, techs, prefer) : null;
}
