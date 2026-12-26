/** 竞技场双专题 56 国全数据驱动机制矩阵（issue 2644，零主观评级）。 */
import { civs, type Core } from '../data';
import { availableUnitAge, buildingAge, hasLitTreeNode, militaryTechAge, treeNodeEarliestAge } from './availabilityAge';
import { calculateConstruction } from './construction';
import type { RelicIncomeData } from './relicIncome';
import { quoteSimTechPrice } from './simResearchCost';
import type { StrategyAge } from './strategyRoute';
import type { Trees, Unit } from './types';
import { unitCost } from './unitCost';

export const RELIC_B_EXACT_CIVS = Object.freeze(['Aztecs', 'Burgundians', 'Lithuanians', 'Hindustanis', 'Armenians', 'Huns'] as const);

export interface ConversionResistanceSpec {
  readonly chanceMod: number;
  readonly minTimeMod: number;
  readonly maxTimeMod: number;
}

export function readConversionResistance(unit: Unit | undefined): ConversionResistanceSpec {
  const cr = unit?.conversionResistance;
  return {
    chanceMod: cr?.chanceMod ?? 0,
    minTimeMod: cr?.minTimeMod ?? 0,
    maxTimeMod: cr?.maxTimeMod ?? 0,
  };
}

export interface StrategyMatrixEntry {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly flags: {
    readonly hasMonk: boolean;
    readonly hasMissionary: boolean;
    readonly hasWarriorPriest: boolean;
    readonly hasLightCav: boolean;
    readonly hasCastle: boolean;
    readonly hasBatteringRam: boolean;
    readonly hasRedemption: boolean;
  };
  readonly conversionNote: string;
}

function unitUsable(core: Core, trees: Trees, civ: string, unitId: number, age: StrategyAge): boolean {
  const u = core.unitById[unitId];
  if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', unitId)) return false;
  return availableUnitAge(civ, unitId, u.age, treeNodeEarliestAge(trees, civ, 'u', unitId)) <= age;
}

function techUsable(core: Core, trees: Trees, civ: string, techId: number, age: StrategyAge): boolean {
  const t = core.techById[techId];
  if (!t || !t.civs.includes(civ) || !hasLitTreeNode(trees, civ, 't', techId)) return false;
  return militaryTechAge(civ, techId, t.age) <= age;
}

function buildingUsable(core: Core, trees: Trees, civ: string, buildingId: number, age: StrategyAge): boolean {
  const b = core.buildingById[buildingId];
  if (!b || !b.civs.includes(civ)) return false;
  return buildingAge(b, civ, trees) <= age;
}

const RELIC_B_SUMMARIES: Readonly<Record<string, string>> = {
  Aztecs: '团队圣物金 +33%',
  Burgundians: '团队每件 +20 食/分',
  Lithuanians: '每件 +1 攻（封顶 +4，排除波兰翼骑）',
  Hindustanis: '大干道后圣物金 +10%',
  Armenians: '首座强化教堂赠 1 件圣物',
  Huns: '无神论使敌方/中立金食减半',
};

export function buildArenaRelicsMatrix56(
  core: Core, trees: Trees, age: StrategyAge, relicData: RelicIncomeData | null,
): readonly StrategyMatrixEntry[] {
  const monkBaseCarry = relicData?.carriers?.monk.carryingSpeed ?? 0.7;
  const missBaseCarry = relicData?.carriers?.missionary.carryingSpeed ?? 0.9;
  const wpBaseCarry = relicData?.carriers?.warriorPriest.carryingSpeed ?? 0.85;
  return civs.map((c) => {
    const hasMonk = unitUsable(core, trees, c.en, 125, age);
    const hasMiss = unitUsable(core, trees, c.en, 775, age);
    const hasWp = unitUsable(core, trees, c.en, 1811, age);
    const hasLc = unitUsable(core, trees, c.en, 546, age);
    const hasEagle = unitUsable(core, trees, c.en, 753, age);
    const hasChampi = unitUsable(core, trees, c.en, 2552, age);
    const siteZh = buildingUsable(core, trees, c.en, 1806, age) ? '强化教堂' : '修道院';

    const colA = hasMiss
      ? `传教士 · 可训练（基础携带 ${missBaseCarry.toFixed(2)} 格/秒，${siteZh}）`
      : hasWp
        ? `牧师战士 · 可训练（基础携带 ${wpBaseCarry.toFixed(2)} 格/秒，${siteZh}）`
        : hasMonk
          ? `僧侣 · 可训练（基础携带 ${monkBaseCarry.toFixed(2)} 格/秒，${siteZh}）`
          : '僧侣 · 不可训练';
    const colB = RELIC_B_SUMMARIES[c.en] ?? '按基础收益';
    let colC: string;
    let conversionNote = '';
    if (hasLc) {
      const cr = readConversionResistance(core.unitById[546]);
      colC = `轻型骑兵 · 可训练（抗招降 ${cr.chanceMod}/${cr.minTimeMod}/${cr.maxTimeMod}）`;
      conversionNote = `${cr.chanceMod}/${cr.minTimeMod}/${cr.maxTimeMod}`;
    } else if (hasEagle) {
      const cr = readConversionResistance(core.unitById[753]);
      colC = `无轻骑，可训练鹰勇士（对僧侣 +8，抗招降 ${cr.chanceMod}/${cr.minTimeMod}/${cr.maxTimeMod}）`;
      conversionNote = `${cr.chanceMod}/${cr.minTimeMod}/${cr.maxTimeMod}`;
    } else if (hasChampi) {
      const cr = readConversionResistance(core.unitById[2552]);
      colC = `无轻骑，可训练蔷琵系（抗招降 ${cr.chanceMod}/${cr.minTimeMod}/${cr.maxTimeMod}，无对僧侣加成）`;
      conversionNote = `${cr.chanceMod}/${cr.minTimeMod}/${cr.maxTimeMod}`;
    } else {
      colC = '轻型骑兵 · 不可训练';
    }
    return {
      civEn: c.en,
      civZh: c.zh,
      cols: [colA, colB, colC],
      flags: { hasMonk, hasMissionary: hasMiss, hasWarriorPriest: hasWp, hasLightCav: hasLc, hasCastle: buildingUsable(core, trees, c.en, 82, age), hasBatteringRam: unitUsable(core, trees, c.en, 1258, age), hasRedemption: techUsable(core, trees, c.en, 316, age) },
      conversionNote,
    };
  });
}

export function buildArenaCastleDropMatrix56(
  core: Core, trees: Trees, age: StrategyAge, builders = 8,
): readonly StrategyMatrixEntry[] {
  const cCtx = { core, trees };
  return civs.map((c) => {
    const hasCastle = buildingUsable(core, trees, c.en, 82, age);
    const hasRam = unitUsable(core, trees, c.en, 1258, age);
    const hasEleRam = unitUsable(core, trees, c.en, 1746, age) || unitUsable(core, trees, c.en, 1744, age);
    const hasRedemption = techUsable(core, trees, c.en, 316, age);

    let colA = '城堡 · 不可建造';
    if (hasCastle) {
      const cons = calculateConstruction(cCtx, {
        buildingId: 82, civ: c.en, age, techs: [], builders: String(builders), baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0',
      });
      const sec = cons.target?.seconds;
      const stone = unitCost(core.buildingById[82]!, c.en, age, []).cost.Stone ?? 650;
      colA = sec !== undefined && sec !== null ? `城堡 · ${builders} 人约 ${sec.toFixed(2)} 秒（${stone} 石）` : `城堡 · 可建造（${stone} 石）`;
    }
    const colB = hasRam
      ? '攻城锤 · 可训练（可复算破墙/拆门）'
      : hasEleRam
        ? '攻城象 · 可训练（可复算破墙/拆门）'
        : '攻城锤 · 不可训练';
    const redTech = core.techById[316];
    let colC = '救赎 · 不可研究';
    if (hasRedemption && redTech) {
      const q = quoteSimTechPrice(redTech, c.en, age);
      const gold = q.cost?.Gold;
      if (gold !== undefined) {
        const goldText = Number.isInteger(gold) ? String(gold) : gold.toFixed(1);
        const baseGold = redTech.cost.Gold ?? 475;
        colC = q.discounted && gold !== baseGold
          ? `救赎 · 可研究（${goldText} 金，原价 ${baseGold} 金）`
          : `救赎 · 可研究（${goldText} 金）`;
      } else {
        colC = '救赎 · 可研究（费用待核实）';
      }
    }
    return {
      civEn: c.en,
      civZh: c.zh,
      cols: [colA, colB, colC],
      flags: { hasMonk: unitUsable(core, trees, c.en, 125, age), hasMissionary: unitUsable(core, trees, c.en, 775, age), hasWarriorPriest: unitUsable(core, trees, c.en, 1811, age), hasLightCav: unitUsable(core, trees, c.en, 546, age), hasCastle, hasBatteringRam: hasRam, hasRedemption },
      conversionNote: '',
    };
  });
}

export function verifyRelicsBColumnExactSet(civNames: readonly string[]): { ok: boolean; missing: string[]; extra: string[] } {
  const expected = new Set<string>(RELIC_B_EXACT_CIVS);
  const actual = new Set(civNames);
  return {
    ok: expected.size === actual.size && [...expected].every((x) => actual.has(x)),
    missing: [...expected].filter((x) => !actual.has(x)),
    extra: [...actual].filter((x) => !expected.has(x)),
  };
}
