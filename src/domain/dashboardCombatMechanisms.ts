import { MOUNTED_REDUCTION_CLASS } from './affects';
import { DAT } from './datEffects';
import { damageByClass, damagePerHit } from './duel';
import { evaluateCombatSide, buildDuelHref, formatCombatNumber } from './dashboardCombatBreakpoints';
import { buildReverseCounterCatalogMeta } from './reverseCounters';
import { hasIgnoreArmor, hasResistIgnoreArmor, hitCount, totalDamage } from './damageCore';
import { CIV_INSIGHTS, UNIT_INSIGHTS, type InsightItem, type InsightPart } from './insights';
import { detectUnitUnmodeled, type UnmodeledMechanism } from './duelUnmodeled';
import { civBonuses } from './civBonus';
import { upgradeLine } from './units';
import type { Civ, Tech, Unit } from './types';
import type { SimContext } from './simulator';

export interface SpecialMechanismsInput {
  readonly ctx: SimContext;
  readonly units: readonly Unit[];
  readonly unitById: Readonly<Record<number, Unit>>;
  readonly techs: readonly Tech[];
  readonly civNames: Readonly<Record<string, string>>;
  readonly civs: readonly Civ[];
}

export interface BonusReductionMechanism {
  readonly civEn: string;
  readonly civZh: string;
  readonly techId: number;
  readonly reduction: number;
  readonly reductionLabel: string;
  readonly targetCount: number;
  readonly scopeLabel: string;
  readonly duelHref: string;
  readonly civHref: string;
  readonly bonusHref?: string;
}

export interface IgnoreArmorLine {
  readonly rootId: number;
  readonly lineName: string;
  readonly units: readonly Unit[];
  readonly civEns: readonly string[];
  readonly ignoreBit: 1 | 3;
  readonly alsoResistsIgnoreArmor: boolean;
  readonly unitHref: string;
  readonly duelHref?: string;
}

export interface IgnoreArmorTech {
  readonly techId: number;
  readonly techZh: string;
  readonly civEn: string;
  readonly civZh: string;
  readonly affectedUnitCount: number;
  readonly duelHref?: string;
}

export interface ChuKoNuBoundary {
  readonly attackerUnitId: number;
  readonly defenderUnitId: number;
  readonly mainArrowDamage: number;
  readonly totalRowsDamage: number;
  readonly defenderArmor: number;
  readonly mechanisms: readonly UnmodeledMechanism[];
  readonly duelHref: string;
  readonly attackerHref: string;
  readonly defenderHref: string;
}

export interface InsightLink {
  readonly href: string;
  readonly label: string;
}

export interface InsightGroup {
  readonly key: string;
  readonly anchorKind: 'unit' | 'civ';
  readonly title: string;
  readonly items: readonly InsightItem[];
  readonly links: readonly InsightLink[];
}

export interface RoyalHeirsClass39Mechanism {
  readonly techId: number;
  readonly techZh: string;
  readonly armorClassName: string;
  readonly armorDelta: number;
  readonly affectedUnitIds: readonly number[];
  readonly sampleUnitNames: readonly string[];
  readonly techHref: string;
  readonly duelHref: string;
}

export interface TractionTrebRamArmorMechanism {
  readonly tractionUnitId: number;
  readonly tractionUnitZh: string;
  readonly tractionHp: number;
  readonly ramArmorValue: number;
  readonly ordinaryUnitId: number;
  readonly ordinaryUnitZh: string;
  readonly ordinaryHp: number;
  readonly sappersVsTractionDamage: number;
  readonly sappersVsTractionHits: number;
  readonly sappersVsOrdinaryDamage: number;
  readonly sappersVsOrdinaryHits: number;
  readonly efficiencyRatio: number;
  readonly duelTractionHref: string;
  readonly duelOrdinaryHref: string;
  readonly unitHref: string;
}

export interface SpecialMechanismCatalog {
  readonly royalHeirsClass39: RoyalHeirsClass39Mechanism;
  readonly tractionTrebRamArmor: TractionTrebRamArmorMechanism;
  readonly bonusDamageReductions: readonly BonusReductionMechanism[];
  readonly ignoreArmorLines: readonly IgnoreArmorLine[];
  readonly ignoreArmorTechs: readonly IgnoreArmorTech[];
  readonly resistIgnoreArmorCount: number;
  readonly resistCanonicalUnitIds: readonly number[];
  readonly chuKoNuBoundary: ChuKoNuBoundary;
  readonly insightGroups: readonly InsightGroup[];
  readonly insightUniqueCount: number;
}

const side = (uid: number, civ: string) => ({ uid, civ, age: 4, ageSet: true, techs: 'f' as const });
const percent = (value: number) => `${Math.round(value * 1000) / 10}%`;

function bdrShowcase(civEn: string): { scopeLabel: string; href?: string } {
  if (civEn === 'Sicilians') return { scopeLabel: '陆地单位', href: buildDuelHref(side(359, 'Japanese'), side(283, 'Sicilians'), '1') };
  if (civEn === 'Bengalis') return { scopeLabel: '战象类单位', href: buildDuelHref(side(359, 'Japanese'), side(1134, 'Bengalis'), '1') };
  return { scopeLabel: '适用单位' };
}

function computeBdr(input: SpecialMechanismsInput): BonusReductionMechanism[] {
  const out: BonusReductionMechanism[] = [];
  for (const [civEn, civDat] of Object.entries(DAT.civs)) {
    for (const entry of civDat.bonus) {
      const hits = entry.eco.filter((eco) => eco.a === 24 && eco.op === 'set' && eco.v > 0);
      if (!hits.length) continue;
      const targetIds = new Set<number>();
      for (const hit of hits) for (const id of hit.t ?? []) if (input.unitById[id]) targetIds.add(id);
      if (!targetIds.size) continue;
      const showcase = bdrShowcase(civEn);
      const civ = input.civs.find((item) => item.en === civEn);
      const bonusIdx = civ
        ? civBonuses(civ).find((bonus) => bonus.dat.some((dat) => dat.tech === entry.tech && dat.eco.some((eco) => eco.a === 24)))?.idx
        : undefined;
      out.push({
        civEn,
        civZh: input.civNames[civEn] ?? civEn,
        techId: entry.tech,
        reduction: hits[0]!.v,
        reductionLabel: percent(hits[0]!.v),
        targetCount: targetIds.size,
        scopeLabel: showcase.scopeLabel,
        duelHref: showcase.href ?? '',
        civHref: `/civ/${civEn}`,
        ...(bonusIdx !== undefined ? { bonusHref: `/civ/${civEn}/bonus/${bonusIdx}` } : {}),
      });
    }
  }
  out.sort((a, b) => b.reduction - a.reduction || a.civEn.localeCompare(b.civEn));
  return out;
}

function computeIgnoreLines(input: SpecialMechanismsInput): IgnoreArmorLine[] {
  const meta = buildReverseCounterCatalogMeta(input.units, input.unitById);
  const groups = new Map<number, Unit[]>();
  for (const unit of meta.canonicalUnits) {
    if (!hasIgnoreArmor(unit.combatAbility)) continue;
    const line = upgradeLine(unit, input.units as Unit[], input.unitById as Record<number, Unit>);
    const root = line[0] ?? unit;
    const canonicalRoot = meta.canonicalIdByUnitId.get(root.id) ?? root.id;
    const list = groups.get(canonicalRoot) ?? [];
    list.push(unit);
    groups.set(canonicalRoot, list);
  }
  const duelByRoot: Readonly<Record<number, string>> = Object.freeze({
    1234: buildDuelHref(side(1236, 'Lithuanians'), side(569, 'Teutons'), '1'),
    1800: buildDuelHref(side(1802, 'Armenians'), side(283, 'Sicilians'), '1'),
  });
  return [...groups.entries()]
    .map(([rootId, members]) => {
      members.sort((a, b) => a.id - b.id);
      const root = input.unitById[rootId] ?? members[0]!;
      const civEns = [...new Set(members.flatMap((unit) => unit.civs))].sort();
      const bit = 1;
      return {
        rootId,
        lineName: root.zh,
        units: members,
        civEns,
        ignoreBit: bit as 1 | 3,
        alsoResistsIgnoreArmor: members.every((unit) => hasResistIgnoreArmor(unit.combatAbility)),
        unitHref: `/unit/${rootId}`,
        duelHref: duelByRoot[rootId],
      } satisfies IgnoreArmorLine;
    })
    .sort((a, b) => a.rootId - b.rootId);
}

function computeIgnoreTechs(input: SpecialMechanismsInput): IgnoreArmorTech[] {
  const out: IgnoreArmorTech[] = [];
  for (const [techEn, datTech] of Object.entries(DAT.techs)) {
    const grants = datTech.eco.filter((eco) => eco.a === 63 && eco.op === 'add' && eco.v === 1);
    if (!grants.length) continue;
    const tech = input.techs.find((item) => item.en === techEn);
    if (!tech) continue;
    const targetIds = new Set<number>();
    for (const grant of grants) for (const id of grant.t ?? []) if (input.unitById[id]) targetIds.add(id);
    const civEn = tech.civs[0] ?? '';
    out.push({
      techId: tech.id,
      techZh: tech.zh,
      civEn,
      civZh: input.civNames[civEn] ?? civEn,
      affectedUnitCount: targetIds.size,
      duelHref: tech.id === 832 ? buildDuelHref(side(567, 'Dravidians'), side(569, 'Teutons'), '1') : undefined,
    });
  }
  return out.sort((a, b) => a.techId - b.techId);
}

function computeChuBoundary(input: SpecialMechanismsInput): ChuKoNuBoundary {
  const attackerSpec = side(559, 'Chinese');
  const defenderSpec = side(548, 'Celts');
  const attacker = evaluateCombatSide(input.ctx, input.unitById, attackerSpec, 0);
  const defender = evaluateCombatSide(input.ctx, input.unitById, defenderSpec, 0);
  const selectedTechs = input.ctx.techs.filter((tech) => attacker.sel.has(tech.id));
  const mechanisms = detectUnitUnmodeled({ unit: attacker.unit, civ: attackerSpec.civ, age: attackerSpec.age, selectedTechs, opponents: [defender.unit] });
  return {
    attackerUnitId: attacker.unit.id,
    defenderUnitId: defender.unit.id,
    mainArrowDamage: totalDamage(damageByClass(attacker.fighter, defender.fighter)),
    totalRowsDamage: damagePerHit(attacker.fighter, defender.fighter),
    defenderArmor: defender.fighter.armor['穿刺'] ?? 0,
    mechanisms,
    duelHref: buildDuelHref(attackerSpec, defenderSpec, '1'),
    attackerHref: `/unit/${attacker.unit.id}`,
    defenderHref: `/unit/${defender.unit.id}`,
  };
}

function computeInsightGroups(input: SpecialMechanismsInput): { groups: InsightGroup[]; uniqueCount: number } {
  const groups: InsightGroup[] = [];
  const unitIds = new Map<readonly InsightItem[], number[]>();
  for (const [idText, items] of Object.entries(UNIT_INSIGHTS)) {
    const id = Number(idText);
    const list = unitIds.get(items) ?? [];
    list.push(id);
    unitIds.set(items, list);
  }
  for (const [items, ids] of unitIds.entries()) {
    ids.sort((a, b) => a - b);
    const names = ids.map((id) => input.unitById[id]?.zh ?? String(id));
    groups.push({
      key: `unit:${ids.join('-')}`,
      anchorKind: 'unit',
      title: names.join(' / '),
      items,
      links: ids.map((id, index) => ({ href: `/unit/${id}`, label: names[index] ?? String(id) })),
    });
  }
  for (const [civEn, civItems] of Object.entries(CIV_INSIGHTS)) {
    groups.push({
      key: `civ:${civEn}`,
      anchorKind: 'civ',
      title: input.civNames[civEn] ?? civEn,
      items: civItems,
      links: [{ href: `/civ/${civEn}`, label: input.civNames[civEn] ?? civEn }],
    });
  }
  const uniqueIds = new Set<string>();
  for (const group of groups) for (const item of group.items) uniqueIds.add(item.id);
  return { groups, uniqueCount: uniqueIds.size };
}

const ROYAL_HEIRS_SAMPLE_IDS = [330, 1018, 282, 1007] as const;

function computeRoyalHeirsClass39(input: SpecialMechanismsInput): RoyalHeirsClass39Mechanism {
  const datEntry = DAT.techs['Royal Heirs'];
  const techId = datEntry?.id ?? 574;
  const tech = input.techs.find((item) => item.id === techId || item.en === 'Royal Heirs');
  const armcFx = datEntry?.rules.flatMap((rule) => rule.fx).find((fx) => fx.s === 'armc');
  const armorClassName = armcFx?.vs ?? MOUNTED_REDUCTION_CLASS;
  const armorDelta = armcFx?.v ?? 3;
  const affectedUnitIds = input.units
    .filter((unit) => unit.armc.some(([name]) => name === armorClassName))
    .map((unit) => unit.id)
    .sort((a, b) => a - b);
  const sampleUnitNames = ROYAL_HEIRS_SAMPLE_IDS.map((id) => input.unitById[id]?.zh).filter((name): name is string => Boolean(name));
  return {
    techId,
    techZh: tech?.zh ?? '龙脉',
    armorClassName,
    armorDelta,
    affectedUnitIds,
    sampleUnitNames,
    techHref: `/tech/${techId}`,
    duelHref: buildDuelHref(side(1236, 'Lithuanians'), side(330, 'Ethiopians'), '1', 2, 0),
  };
}

function computeTractionTrebRamArmor(input: SpecialMechanismsInput): TractionTrebRamArmorMechanism {
  const tractionUnitId = 1942;
  const ordinaryUnitId = 331;
  const traction = input.unitById[tractionUnitId];
  const ordinary = input.unitById[ordinaryUnitId];
  const ramArmorValue = traction?.armc.find(([name]) => name === '冲车')?.[1] ?? 0;
  const villagerSpec = { uid: 83, civ: 'Franks', age: 4, ageSet: true, techs: [22, 321] as number[] };
  const tractionSpec = side(tractionUnitId, 'Wei');
  const ordinarySpec = side(ordinaryUnitId, 'Franks');
  const villager = evaluateCombatSide(input.ctx, input.unitById, villagerSpec, 0);
  const tractionEval = evaluateCombatSide(input.ctx, input.unitById, tractionSpec, 0);
  const ordinaryEval = evaluateCombatSide(input.ctx, input.unitById, ordinarySpec, 0);
  const sappersVsTractionDamage = damagePerHit(villager.fighter, tractionEval.fighter);
  const sappersVsTractionHits = hitCount(tractionEval.fighter.hp, sappersVsTractionDamage);
  const sappersVsOrdinaryDamage = damagePerHit(villager.fighter, ordinaryEval.fighter);
  const sappersVsOrdinaryHits = hitCount(ordinaryEval.fighter.hp, sappersVsOrdinaryDamage);
  const efficiencyRatio = sappersVsTractionHits > 0 ? sappersVsOrdinaryHits / sappersVsTractionHits : 1;
  return {
    tractionUnitId,
    tractionUnitZh: traction?.zh ?? '牵引抛石机',
    tractionHp: tractionEval.fighter.hp,
    ramArmorValue,
    ordinaryUnitId,
    ordinaryUnitZh: ordinary?.zh ?? '巨型投石机',
    ordinaryHp: ordinaryEval.fighter.hp,
    sappersVsTractionDamage,
    sappersVsTractionHits,
    sappersVsOrdinaryDamage,
    sappersVsOrdinaryHits,
    efficiencyRatio,
    duelTractionHref: buildDuelHref(villagerSpec, tractionSpec, '1'),
    duelOrdinaryHref: buildDuelHref(villagerSpec, ordinarySpec, '1'),
    unitHref: `/unit/${tractionUnitId}`,
  };
}

export function computeSpecialMechanisms(input: SpecialMechanismsInput): SpecialMechanismCatalog {
  const meta = buildReverseCounterCatalogMeta(input.units, input.unitById);
  const resist = meta.canonicalUnits.filter((unit) => hasResistIgnoreArmor(unit.combatAbility)).map((unit) => unit.id).sort((a, b) => a - b);
  const insights = computeInsightGroups(input);
  return {
    royalHeirsClass39: computeRoyalHeirsClass39(input),
    tractionTrebRamArmor: computeTractionTrebRamArmor(input),
    bonusDamageReductions: computeBdr(input),
    ignoreArmorLines: computeIgnoreLines(input),
    ignoreArmorTechs: computeIgnoreTechs(input),
    resistIgnoreArmorCount: resist.length,
    resistCanonicalUnitIds: resist,
    chuKoNuBoundary: computeChuBoundary(input),
    insightGroups: insights.groups,
    insightUniqueCount: insights.uniqueCount,
  };
}

export function renderInsightPlain(parts: readonly InsightPart[]): string {
  return parts.map((part) => (typeof part === 'string' ? part : 'num' in part ? part.num : renderInsightPlain(part.nw))).join('');
}

export function formatMechanismNumber(value: number): string {
  return formatCombatNumber(value);
}
