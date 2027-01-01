import { MOUNTED_REDUCTION_CLASS } from './affects';
import { civBonuses } from './civBonus';
import { hasIgnoreArmor, hasResistIgnoreArmor, hitCount, totalDamage } from './damageCore';
import { buildDuelHref, evaluateCombatSide } from './dashboardCombatBreakpoints';
import { DAT } from './datEffects';
import { damageByClass, damagePerHit, fighterCycleRof } from './duel';
import { CIV_INSIGHTS, UNIT_INSIGHTS, type InsightItem, type InsightPart } from './insights';
import { buildReverseCounterCatalogMeta } from './reverseCounters';
import { secondarySingleDamage } from './secondaryProjectileModel';
import type { SimContext } from './simulator';
import type { Civ, Tech, Unit } from './types';
import { upgradeLine } from './units';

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
  readonly secondaryCount: number;
  readonly secondarySingleDamage: number;
  readonly totalRowsDamage: number;
  readonly defenderMeleeArmor: number;
  readonly defenderHp: number;
  readonly effectiveCycleRof: number;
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

function computeBdr(input: SpecialMechanismsInput): BonusReductionMechanism[] {
  const showcaseByCiv: Record<string, { scopeLabel: string; href: string }> = {
    Sicilians: { scopeLabel: '陆地单位', href: buildDuelHref(side(359, 'Japanese'), side(283, 'Sicilians'), '1') },
    Bengalis: { scopeLabel: '战象类单位', href: buildDuelHref(side(359, 'Japanese'), side(1134, 'Bengalis'), '1') },
  };
  const out: BonusReductionMechanism[] = [];
  for (const [civEn, civDat] of Object.entries(DAT.civs)) {
    for (const entry of civDat.bonus) {
      const hits = entry.eco.filter((e) => e.a === 24 && e.op === 'set' && e.v > 0);
      if (!hits.length) continue;
      const targetIds = new Set(hits.flatMap((h) => h.t ?? []).filter((id) => Boolean(input.unitById[id])));
      if (!targetIds.size) continue;
      const showcase = showcaseByCiv[civEn];
      const civ = input.civs.find((item) => item.en === civEn);
      const bonusIdx = civ ? civBonuses(civ).find((b) => b.dat.some((d) => d.tech === entry.tech && d.eco.some((e) => e.a === 24)))?.idx : undefined;
      out.push({
        civEn,
        civZh: input.civNames[civEn] ?? civEn,
        techId: entry.tech,
        reduction: hits[0]!.v,
        reductionLabel: `${Math.round(hits[0]!.v * 1000) / 10}%`,
        targetCount: targetIds.size,
        scopeLabel: showcase?.scopeLabel ?? '适用单位',
        duelHref: showcase?.href ?? '',
        civHref: `/civ/${civEn}`,
        ...(bonusIdx !== undefined ? { bonusHref: `/civ/${civEn}/bonus/${bonusIdx}` } : {}),
      });
    }
  }
  return out.sort((a, b) => b.reduction - a.reduction || a.civEn.localeCompare(b.civEn));
}

function computeIgnoreLines(input: SpecialMechanismsInput, meta: ReturnType<typeof buildReverseCounterCatalogMeta>): IgnoreArmorLine[] {
  const groups = new Map<number, Unit[]>();
  for (const unit of meta.canonicalUnits) {
    if (!hasIgnoreArmor(unit.combatAbility)) continue;
    const root = upgradeLine(unit, input.units as Unit[], input.unitById as Record<number, Unit>)[0] ?? unit;
    const canonicalRoot = meta.canonicalIdByUnitId.get(root.id) ?? root.id;
    (groups.get(canonicalRoot) ?? (groups.set(canonicalRoot, []), groups.get(canonicalRoot)!)).push(unit);
  }
  const duelByRoot: Readonly<Record<number, string>> = {
    1234: buildDuelHref(side(1236, 'Lithuanians'), side(569, 'Teutons'), '1'),
    1800: buildDuelHref(side(1802, 'Armenians'), side(283, 'Sicilians'), '1'),
  };
  return [...groups.entries()]
    .map(([rootId, members]): IgnoreArmorLine => {
      members.sort((a, b) => a.id - b.id);
      return {
        rootId,
        lineName: (input.unitById[rootId] ?? members[0]!).zh,
        units: members,
        civEns: [...new Set(members.flatMap((u) => u.civs))].sort(),
        ignoreBit: 1,
        alsoResistsIgnoreArmor: members.every((u) => hasResistIgnoreArmor(u.combatAbility)),
        unitHref: `/unit/${rootId}`,
        duelHref: duelByRoot[rootId],
      };
    })
    .sort((a, b) => a.rootId - b.rootId);
}

function computeIgnoreTechs(input: SpecialMechanismsInput): IgnoreArmorTech[] {
  const out: IgnoreArmorTech[] = [];
  for (const [techEn, datTech] of Object.entries(DAT.techs)) {
    const grants = datTech.eco.filter((e) => e.a === 63 && e.op === 'add' && e.v === 1);
    const tech = grants.length ? input.techs.find((item) => item.en === techEn) : undefined;
    if (!tech) continue;
    const targetIds = new Set(grants.flatMap((g) => g.t ?? []).filter((id) => Boolean(input.unitById[id])));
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
  const attackerSpec = side(559, 'Chinese'),
    defenderSpec = side(548, 'Celts');
  const attacker = evaluateCombatSide(input.ctx, input.unitById, attackerSpec, 0);
  const defender = evaluateCombatSide(input.ctx, input.unitById, defenderSpec, 0);
  const secondaryVolley = attacker.fighter.secondaryVolley;
  return {
    attackerUnitId: attacker.unit.id,
    defenderUnitId: defender.unit.id,
    mainArrowDamage: totalDamage(damageByClass(attacker.fighter, defender.fighter)),
    secondaryCount: secondaryVolley?.count ?? 0,
    secondarySingleDamage: secondarySingleDamage(attacker.fighter, defender.fighter),
    totalRowsDamage: damagePerHit(attacker.fighter, defender.fighter),
    defenderMeleeArmor: defender.fighter.armor['近战'] ?? 0,
    defenderHp: defender.fighter.hp,
    effectiveCycleRof: fighterCycleRof(attacker.fighter),
    duelHref: buildDuelHref(attackerSpec, defenderSpec, '1'),
    attackerHref: `/unit/${attacker.unit.id}`,
    defenderHref: `/unit/${defender.unit.id}`,
  };
}

/** issue 2726：诸葛弩/精锐诸葛弩（73/559）独立副弹丸伤害已由单挑工具完整计入并列于左栏首卡，右栏「工具尚未完全模拟」不再重复收录。 */
const MODELED_DASHBOARD_INSIGHT_UNIT_IDS = new Set([73, 559]);

function computeInsightGroups(input: SpecialMechanismsInput): { groups: InsightGroup[]; uniqueCount: number } {
  const unitIds = new Map<readonly InsightItem[], number[]>();
  for (const [idText, items] of Object.entries(UNIT_INSIGHTS)) {
    const id = Number(idText);
    if (MODELED_DASHBOARD_INSIGHT_UNIT_IDS.has(id)) continue;
    (unitIds.get(items) ?? (unitIds.set(items, []), unitIds.get(items)!)).push(id);
  }
  const groups: InsightGroup[] = [
    ...[...unitIds.entries()].map(([items, ids]): InsightGroup => {
      ids.sort((a, b) => a - b);
      const names = ids.map((id) => input.unitById[id]?.zh ?? String(id));
      return {
        key: `unit:${ids.join('-')}`,
        anchorKind: 'unit',
        title: names.join(' / '),
        items,
        links: ids.map((id, i) => ({ href: `/unit/${id}`, label: names[i] ?? String(id) })),
      };
    }),
    ...Object.entries(CIV_INSIGHTS).map(([civEn, items]): InsightGroup => ({
      key: `civ:${civEn}`,
      anchorKind: 'civ',
      title: input.civNames[civEn] ?? civEn,
      items,
      links: [{ href: `/civ/${civEn}`, label: input.civNames[civEn] ?? civEn }],
    })),
  ];
  return { groups, uniqueCount: new Set(groups.flatMap((g) => g.items.map((i) => i.id))).size };
}

function computeRoyalHeirsClass39(input: SpecialMechanismsInput): RoyalHeirsClass39Mechanism {
  const datEntry = DAT.techs['Royal Heirs'];
  const techId = datEntry?.id ?? 574;
  const armcFx = datEntry?.rules.flatMap((r) => r.fx).find((fx) => fx.s === 'armc');
  const armorClassName = armcFx?.vs ?? MOUNTED_REDUCTION_CLASS;
  return {
    techId,
    techZh: input.techs.find((i) => i.id === techId || i.en === 'Royal Heirs')?.zh ?? '龙脉',
    armorClassName,
    armorDelta: armcFx?.v ?? 3,
    affectedUnitIds: input.units
      .filter((u) => u.armc.some(([name]) => name === armorClassName))
      .map((u) => u.id)
      .sort((a, b) => a - b),
    sampleUnitNames: [330, 1018, 282, 1007].map((id) => input.unitById[id]?.zh).filter((n): n is string => Boolean(n)),
    techHref: `/tech/${techId}`,
    duelHref: buildDuelHref(side(1236, 'Lithuanians'), side(330, 'Ethiopians'), '1', 2, 0),
  };
}

function computeTractionTrebRamArmor(input: SpecialMechanismsInput): TractionTrebRamArmorMechanism {
  const tractionUnitId = 1942,
    ordinaryUnitId = 331;
  const traction = input.unitById[tractionUnitId],
    ordinary = input.unitById[ordinaryUnitId];
  const villagerSpec = { uid: 83, civ: 'Britons', age: 4, ageSet: true, techs: [22, 321] as number[] };
  const tractionSpec = side(tractionUnitId, 'Wei'),
    ordinarySpec = side(ordinaryUnitId, 'Franks');
  const villager = evaluateCombatSide(input.ctx, input.unitById, villagerSpec, 0);
  const tractionEval = evaluateCombatSide(input.ctx, input.unitById, tractionSpec, 0);
  const ordinaryEval = evaluateCombatSide(input.ctx, input.unitById, ordinarySpec, 0);
  const sappersVsTractionDamage = damagePerHit(villager.fighter, tractionEval.fighter);
  const sappersVsTractionHits = hitCount(tractionEval.fighter.hp, sappersVsTractionDamage);
  const sappersVsOrdinaryDamage = damagePerHit(villager.fighter, ordinaryEval.fighter);
  const sappersVsOrdinaryHits = hitCount(ordinaryEval.fighter.hp, sappersVsOrdinaryDamage);
  return {
    tractionUnitId,
    tractionUnitZh: traction?.zh ?? '牵引抛石机',
    tractionHp: tractionEval.fighter.hp,
    ramArmorValue: traction?.armc.find(([name]) => name === '冲车')?.[1] ?? 0,
    ordinaryUnitId,
    ordinaryUnitZh: ordinary?.zh ?? '巨型投石机',
    ordinaryHp: ordinaryEval.fighter.hp,
    sappersVsTractionDamage,
    sappersVsTractionHits,
    sappersVsOrdinaryDamage,
    sappersVsOrdinaryHits,
    efficiencyRatio: sappersVsTractionHits > 0 ? sappersVsOrdinaryHits / sappersVsTractionHits : 1,
    duelTractionHref: buildDuelHref(villagerSpec, tractionSpec, '1'),
    duelOrdinaryHref: buildDuelHref(villagerSpec, ordinarySpec, '1'),
    unitHref: `/unit/${tractionUnitId}`,
  };
}

export function computeSpecialMechanisms(input: SpecialMechanismsInput): SpecialMechanismCatalog {
  const meta = buildReverseCounterCatalogMeta(input.units, input.unitById);
  const resist = meta.canonicalUnits
    .filter((u) => hasResistIgnoreArmor(u.combatAbility))
    .map((u) => u.id)
    .sort((a, b) => a - b);
  const insights = computeInsightGroups(input);
  return {
    royalHeirsClass39: computeRoyalHeirsClass39(input),
    tractionTrebRamArmor: computeTractionTrebRamArmor(input),
    bonusDamageReductions: computeBdr(input),
    ignoreArmorLines: computeIgnoreLines(input, meta),
    ignoreArmorTechs: computeIgnoreTechs(input),
    resistIgnoreArmorCount: resist.length,
    resistCanonicalUnitIds: resist,
    chuKoNuBoundary: computeChuBoundary(input),
    insightGroups: insights.groups,
    insightUniqueCount: insights.uniqueCount,
  };
}

export const renderInsightPlain = (parts: readonly InsightPart[]): string =>
  parts.map((part) => (typeof part === 'string' ? part : 'num' in part ? part.num : renderInsightPlain(part.nw))).join('');
