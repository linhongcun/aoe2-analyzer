/** 竞技场圣物与拍堡双专题 56/56 纯自身 3 栏矩阵与逐国真实依据（issue 2665）。 */
import { civs, type Core } from '../data';
import { availableUnitAge, buildingAge, hasLitTreeNode, militaryTechAge, treeNodeEarliestAge } from './availabilityAge';
import { calculateConstruction } from './construction';
import { calculateBreachLedger } from './mapAnalysisCombat';
import { createMapAnalysisContext } from './mapTravelCore';
import type { RelicIncomeData } from './relicIncome';
import type { StrategyAge } from './strategyRoute';
import type { Trees, Unit } from './types';
import { unitCost } from './unitCost';

/** P2-5: 内联默认攻城单位选择，避免矩阵块静态拉入拍堡主逻辑导致共享块膨胀。 */
function matrixDefaultSiegeUnit(core: Core, trees: Trees, civ: string, age: StrategyAge): number {
  if (unitUsable(core, trees, civ, 1258, age)) return 1258;
  if (unitUsable(core, trees, civ, 1744, age)) return 1744;
  return civ === 'Bengalis' || civ === 'Dravidians' || civ === 'Gurjaras' || civ === 'Hindustanis' ? 1744 : 1258;
}

export const RELIC_B_EXACT_CIVS = Object.freeze([
  'Aztecs', 'Burgundians', 'Lithuanians', 'Hindustanis', 'Armenians', 'Huns',
] as const);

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
    readonly hasArmoredElephant: boolean;
    readonly hasFervor: boolean;
    readonly hasHeresy: boolean;
  };
  readonly conversionNote: string;
}

export interface ArenaFallbackEvidence {
  readonly id: string;
  readonly subject: string;
  readonly condition: string;
  readonly dataBasis: string;
  readonly version: string;
  readonly sourceLabel: string;
  readonly participates: 'calculated';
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
  Aztecs: '团队圣物金 +33%（39.9 金/分/件）',
  Burgundians: '团队每件 +20 食/分（独立于黄金）',
  Lithuanians: '每件 +1 攻（封顶 +4，排除波兰翼骑）',
  Hindustanis: '大干道后圣物金 +10%（33 金/分/件）',
  Armenians: '首座强化教堂免费赠 1 件圣物',
  Huns: '只读参考：帝王无神论使敌方/中立金食减半',
};

export function buildArenaRelicsMatrix56(
  core: Core, trees: Trees, age: StrategyAge, relicData: RelicIncomeData | null,
): readonly StrategyMatrixEntry[] {
  const monkBase = relicData?.carriers?.monk;
  const missBase = relicData?.carriers?.missionary;
  const wpBase = relicData?.carriers?.warriorPriest;
  return civs.map((c) => {
    const hasMonk = unitUsable(core, trees, c.en, 125, age);
    const hasMiss = unitUsable(core, trees, c.en, 775, age);
    const hasWp = unitUsable(core, trees, c.en, 1811, age);
    const hasLc = unitUsable(core, trees, c.en, 546, age);
    const hasEagle = unitUsable(core, trees, c.en, 753, age);
    const hasChampi = unitUsable(core, trees, c.en, 2552, age);
    const hasFervor = techUsable(core, trees, c.en, 252, age);
    const hasHeresy = techUsable(core, trees, c.en, 439, age);
    const siteZh = buildingUsable(core, trees, c.en, 1806, age) ? '强化教堂' : '修道院';

    let colA: string;
    if (c.en === 'Slavs' && hasMonk) {
      colA = `僧侣 · 空手/携带均 0.84 格/秒（${siteZh}，无法研究狂热）`;
    } else if (hasMiss) {
      colA = `传教士 · 基础 ${missBase?.emptySpeed.toFixed(2) ?? '1.10'}/${missBase?.carryingSpeed.toFixed(2) ?? '0.90'} 格/秒（${siteZh}，${hasFervor ? '有狂热' : '无狂热'}）`;
    } else if (hasWp) {
      colA = `牧师战士 · 基础 ${wpBase?.emptySpeed.toFixed(2) ?? '0.85'}/${wpBase?.carryingSpeed.toFixed(2) ?? '0.85'} 格/秒（${siteZh}，${hasFervor ? '有狂热' : '无狂热'}）`;
    } else if (hasMonk) {
      colA = `僧侣 · 基础 ${monkBase?.emptySpeed.toFixed(2) ?? '0.70'}/${monkBase?.carryingSpeed.toFixed(2) ?? '0.70'} 格/秒（${siteZh}，${hasFervor ? '有狂热' : '无狂热'}）`;
    } else {
      colA = '僧侣 · 不可训练';
    }

    const colB = RELIC_B_SUMMARIES[c.en] ?? '按基础 30 金/分/件';
    const heresyZh = hasHeresy ? '有异教' : '无异教';
    let colC: string;
    let conversionNote = '';
    if (hasLc) {
      const cr = readConversionResistance(core.unitById[546]);
      conversionNote = `${cr.chanceMod}/${cr.minTimeMod}/${cr.maxTimeMod}`;
      colC = `轻型骑兵 · 抗招降 ${conversionNote} · ${heresyZh}`;
    } else if (hasEagle) {
      const cr = readConversionResistance(core.unitById[753]);
      conversionNote = `${cr.chanceMod}/${cr.minTimeMod}/${cr.maxTimeMod}`;
      colC = `鹰勇士（对僧侣 +8）· 抗招降 ${conversionNote} · ${heresyZh}`;
    } else if (hasChampi) {
      const cr = readConversionResistance(core.unitById[2552]);
      conversionNote = `${cr.chanceMod}/${cr.minTimeMod}/${cr.maxTimeMod}`;
      colC = `蔷琵系（无对僧侣加成）· 抗招降 ${conversionNote} · ${heresyZh}`;
    } else {
      colC = `无常规护送主力 · ${heresyZh}`;
    }

    return {
      civEn: c.en,
      civZh: c.zh,
      cols: [colA, colB, colC],
      flags: {
        hasMonk,
        hasMissionary: hasMiss,
        hasWarriorPriest: hasWp,
        hasLightCav: hasLc,
        hasCastle: buildingUsable(core, trees, c.en, 82, age),
        hasBatteringRam: unitUsable(core, trees, c.en, 1258, age),
        hasArmoredElephant: unitUsable(core, trees, c.en, 1744, age),
        hasFervor,
        hasHeresy,
      },
      conversionNote,
    };
  });
}

export function buildArenaRelicsRowEvidence(row: StrategyMatrixEntry, age: StrategyAge): ArenaFallbackEvidence {
  return {
    id: `relics-base:${row.civEn}`,
    subject: `${row.civZh}圣物争夺基线`,
    condition: age === 4 ? '帝王时代科技树与载体准入' : '城堡时代科技树与载体准入',
    dataBasis: `${row.cols[0]}；${row.cols[1]}；${row.cols[2]}。`,
    version: 'DE Update 188329',
    sourceLabel: 'DE 188329 科技树与圣物数据派生',
    participates: 'calculated',
  };
}

function getCastleUniqueUnitName(core: Core, trees: Trees, civ: string, age: StrategyAge): string | null {
  for (const u of core.units) {
    if (u.bz === '城堡' && u.civs.includes(civ) && !u.en.startsWith('Elite ') && hasLitTreeNode(trees, civ, 'u', u.id)) {
      if (availableUnitAge(civ, u.id, u.age, treeNodeEarliestAge(trees, civ, 'u', u.id)) <= age) {
        return u.zh;
      }
    }
  }
  return null;
}

const CASTLE_RANGE_BONUS_NOTES: Readonly<Record<string, string>> = {
  Turks: '射程科技完备，火炮与苏丹亲兵压制',
  Saxons: '城堡可衔接独特科技强化推进',
  Spanish: '建筑工更快，独兵征服者高机动压制',
  Burgundians: '可衔接经济提速与火枪/重骑推进',
};

export function buildArenaCastleDropMatrix56(
  core: Core, trees: Trees, age: StrategyAge, builders = 8,
): readonly StrategyMatrixEntry[] {
  const cCtx = { core, trees };
  const aCtx = createMapAnalysisContext(core, trees);
  const unknownDist = {
    status: 'unknown' as const,
    range: null,
    unit: 'tiles' as const,
    reason: '矩阵仅列单台破墙纯攻击秒数。',
    provenance: { kind: 'unknown' as const, version: 'DE Update 188329', sourceRef: 'matrix', unit: 'tiles' as const, conditions: '', summary: '矩阵基线。' },
  };
  return civs.map((c) => {
    const hasCastle = buildingUsable(core, trees, c.en, 82, age);
    const hasRam = unitUsable(core, trees, c.en, 1258, age);
    const hasEle = unitUsable(core, trees, c.en, 1744, age);
    const defaultSu = matrixDefaultSiegeUnit(core, trees, c.en, age);

    let colA = '城堡 · 不可建造';
    if (hasCastle) {
      const cons = calculateConstruction(cCtx, {
        buildingId: 82, civ: c.en, age, techs: [], builders: String(builders), baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0',
      });
      const sec = cons.target?.seconds;
      const stone = unitCost(core.buildingById[82]!, c.en, age, []).cost.Stone ?? 650;
      const extraStone = c.en === 'Sicilians' ? ' · 起始 +100 石' : '';
      colA = sec !== undefined && sec !== null
        ? `城堡 · ${builders} 民约 ${sec.toFixed(2)} 秒（${stone} 石${extraStone}）`
        : `城堡 · 可建造（${stone} 石${extraStone}）`;
    }

    let colB = '无默认破墙攻城单位';
    if (hasRam || hasEle) {
      const suName = core.unitById[defaultSu]?.zh ?? (hasEle ? '装甲战象' : '攻城锤');
      const bw = calculateBreachLedger(aCtx, {
        attackerCiv: c.en, attackerAge: age, defenderCiv: '', defenderAge: age,
        targetBuildingId: 117, unitId: defaultSu, count: 1, travelDistance: unknownDist, attackerTechIds: [],
      });
      const secTxt = bw.breachStatus === 'supported' && bw.breachSeconds !== null
        ? `单台破石墙 ${bw.breachSeconds.toFixed(1)} 秒`
        : '破墙时间待核实';
      colB = `${suName} · ${secTxt}`;
    }

    const castleBaseRng = core.buildingById[82]?.rng ?? 8;
    const bonusRng = (techUsable(core, trees, c.en, 199, age) ? 1 : 0) + (techUsable(core, trees, c.en, 200, age) ? 1 : 0);
    const maxRng = castleBaseRng + bonusRng;
    const uuName = getCastleUniqueUnitName(core, trees, c.en, age);
    const noteSuffix = CASTLE_RANGE_BONUS_NOTES[c.en];
    const colC = hasCastle
      ? `城堡射程 ${maxRng} 格${uuName ? ` · 独兵 ${uuName}` : ''}${noteSuffix ? `（${noteSuffix}）` : ''}`
      : '无城堡推进选项';

    return {
      civEn: c.en,
      civZh: c.zh,
      cols: [colA, colB, colC],
      flags: {
        hasMonk: unitUsable(core, trees, c.en, 125, age),
        hasMissionary: unitUsable(core, trees, c.en, 775, age),
        hasWarriorPriest: unitUsable(core, trees, c.en, 1811, age),
        hasLightCav: unitUsable(core, trees, c.en, 546, age),
        hasCastle,
        hasBatteringRam: hasRam,
        hasArmoredElephant: hasEle,
        hasFervor: techUsable(core, trees, c.en, 252, age),
        hasHeresy: techUsable(core, trees, c.en, 439, age),
      },
      conversionNote: '',
    };
  });
}

export function buildArenaCastleDropRowEvidence(row: StrategyMatrixEntry, age: StrategyAge): ArenaFallbackEvidence {
  return {
    id: `castle-drop-base:${row.civEn}`,
    subject: `${row.civZh}前置拍堡基线`,
    condition: age === 4 ? '帝王时代施工、破墙与城堡压制' : '城堡时代施工、破墙与城堡压制',
    dataBasis: `${row.cols[0]}；${row.cols[1]}；${row.cols[2]}。`,
    version: 'DE Update 188329',
    sourceLabel: 'DE 188329 施工与攻城数据派生',
    participates: 'calculated',
  };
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
