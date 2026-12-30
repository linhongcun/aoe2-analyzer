/**
 * 阿拉伯中路斥候与骑兵支援 56 国纯自身三栏矩阵与 P1–P5 预校验 2D 实景复跑卡（issue 2674）。
 * 严禁导入 sim2d 执行引擎或 React；仅复用 strategyMixLink 纯编解码。
 */
import dataSources from '../../data/sources/data_sources.json';
import { civs, type Core } from '../data';
import type { MapPhysicalModel } from './mapModelTypes';
import { MIXED_RULE } from './mixedFight';
import { calculateProduction } from './production';
import { makeSimContext, simulate } from './simulator';
import {
  availablePocketMilitaryTechs,
  defaultPocketUnitId,
  effectivePocketMilitaryTechs,
  getPocketBuildingId,
  isBarracksPocketCiv,
  POCKET_CHAMPI_RUNNER_ID,
  POCKET_KNIGHT_ID,
  POCKET_TECH_BLOODLINES,
  POCKET_TECH_CHAIN_BARDING,
  POCKET_TECH_HUSBANDRY,
} from './strategyArabiaPocketCodec';
import { quoteUnitUpgradeCost, resolvePocketEcoTechs } from './strategyArabiaPocket';
import { findSpatialRouteMetric, readKnownWalkableMetric, techUsableInAge, unitUsableInAge } from './strategyMatrixHelpers';
import { buildStrategyMixedDuelHref } from './strategyMixLink';
import type { Cost, Trees } from './types';

export type PocketTierCode = 'B1' | 'B2' | 'B3' | 'B4' | 'B5';

export interface ArabiaPocketMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly tier: PocketTierCode;
  readonly cols: readonly [string, string, string];
  readonly feudalUnitId: number;
  readonly feudalUnitZh: string;
  readonly feudalHp: number;
  readonly feudalAtk: number;
  readonly feudalSpd: number;
  readonly feudalTrainSec: number;
  readonly feudalAid4v4Sec: number | null;
  readonly feudalUpgradeCost: Cost | null;
  readonly feudalUpgradeTimeSec: number | null;
  readonly castleUnitId: number;
  readonly castleUnitZh: string;
  readonly castleHp: number;
  readonly castleAtk: number;
  readonly castleMa: number;
  readonly castlePa: number;
  readonly castleSpd: number;
  readonly castleAid4v4Sec: number | null;
  readonly missingTags: readonly string[];
}

export interface PocketFallbackEvidence {
  readonly id: string;
  readonly subject: string;
  readonly condition: string;
  readonly dataBasis: string;
  readonly version: string;
  readonly sourceLabel: string;
  readonly participates: 'calculated';
}

export interface ArabiaPocketDuelCase {
  readonly index: 1 | 2 | 3 | 4 | 5;
  readonly key: string;
  readonly title: string;
  readonly matchup: string;
  readonly budgetNote: string;
  readonly conditionTag: string;
  readonly deterministic: boolean;
  readonly singleResult: string;
  readonly batch10Result: string | null;
  readonly extraNote: string;
  readonly href: () => string | null;
}

const TIER_ZH: Readonly<Record<PocketTierCode, string>> = {
  B1: '完整骑士线',
  B2: '缺畜牧骑士',
  B3: '无血统骑士',
  B4: '区域替代线',
  B5: '美洲兵营线',
};

export function classifyPocketTier(core: Core, trees: Trees, civ: string): PocketTierCode {
  if (isBarracksPocketCiv(civ)) return 'B5';
  const hasKnight = unitUsableInAge(core, trees, civ, POCKET_KNIGHT_ID, 3);
  if (!hasKnight) return 'B4';
  const hasBl = techUsableInAge(core, trees, civ, POCKET_TECH_BLOODLINES, 3);
  if (!hasBl) return 'B3';
  const hasChain = techUsableInAge(core, trees, civ, POCKET_TECH_CHAIN_BARDING, 3);
  const hasHusb = techUsableInAge(core, trees, civ, POCKET_TECH_HUSBANDRY, 3);
  if (hasChain && hasHusb) return 'B1';
  return 'B2';
}

const fmtSpd = (v: number): string => String(Number(v.toFixed(4)));

export function buildArabiaPocketMatrix56(
  core: Core,
  trees: Trees,
  baseline4v4Model: MapPhysicalModel | null,
): readonly ArabiaPocketMatrixRow[] {
  const simCtx = makeSimContext(core.techs, trees);
  const ally4v4Tiles = baseline4v4Model
    ? (readKnownWalkableMetric(findSpatialRouteMetric(baseline4v4Model, 'pocket_to_ally_same_flank_tc'))?.range.typical ?? null)
    : null;

  return civs.map((c) => {
    const civ = c.en;
    const tier = classifyPocketTier(core, trees, civ);
    const fUid = defaultPocketUnitId(core, trees, civ, 2);
    const cUid = defaultPocketUnitId(core, trees, civ, 3);
    const bId = getPocketBuildingId(civ);
    const fUnit = core.unitById[fUid]!;
    const cUnit = core.unitById[cUid]!;

    const fTechs = effectivePocketMilitaryTechs(core, trees, civ, 2, []);
    const cAvail = availablePocketMilitaryTechs(core, trees, civ, 3);
    const fSim = simulate(simCtx, fUnit, civ, 2, new Set(fTechs), new Set());
    const cSim = simulate(simCtx, cUnit, civ, 3, new Set(cAvail), new Set());

    const { ecoTechs: fEco } = resolvePocketEcoTechs(core, trees, civ, 2);
    const fProd = calculateProduction({ core, trees }, {
      civ,
      age: 2,
      walk: 3,
      farm: 1,
      techs: fEco,
      rows: [{ unit: fUid, building: bId, count: '1' }],
    });
    const fTrainSec = fProd.lines[0]?.seconds ?? fUnit.tt;
    const feudalAid4v4Sec = ally4v4Tiles !== null && fSim.spd > 0 ? ally4v4Tiles / fSim.spd : null;
    const castleAid4v4Sec = ally4v4Tiles !== null && cSim.spd > 0 ? ally4v4Tiles / cSim.spd : null;
    const upgradeQuote = fUid === POCKET_CHAMPI_RUNNER_ID ? quoteUnitUpgradeCost(core, civ, POCKET_CHAMPI_RUNNER_ID) : null;

    const missingTags: string[] = [];
    if (isBarracksPocketCiv(civ)) {
      missingTags.push('无马厩');
      if (civ === 'Mayans') missingTags.push('补种待核');
      if (civ === 'Mapuche') missingTags.push('缺护卫');
    } else {
      if (!techUsableInAge(core, trees, civ, POCKET_TECH_BLOODLINES, 3)) missingTags.push('缺血统');
      if (!techUsableInAge(core, trees, civ, POCKET_TECH_HUSBANDRY, 3)) missingTags.push('缺畜牧');
      if (!techUsableInAge(core, trees, civ, POCKET_TECH_CHAIN_BARDING, 3)) missingTags.push('缺锁甲');
      if (!techUsableInAge(core, trees, civ, 68, 3)) missingTags.push('缺铸铁');
      if (civ === 'Khitans') missingTags.push('牧场代田');
    }

    const fAidText = feudalAid4v4Sec !== null ? `${feudalAid4v4Sec.toFixed(2)} 秒` : '4v4 驰援用时待定';
    const cAidText = castleAid4v4Sec !== null ? `${castleAid4v4Sec.toFixed(2)} 秒` : '4v4 驰援用时待定';
    const colA = `${fUnit.zh} · ${fSim.hp} 血 ${fSim.atk} 攻 · ${fTrainSec.toFixed(2)} 秒 · 4v4 ${fAidText}`;
    const colB = `${cUnit.zh} · ${cSim.hp} 血 ${cSim.atk} 攻 · 甲 ${cSim.ma}/${cSim.pa} · 4v4 ${cAidText}`;
    const colC = missingTags.length > 0 ? `${TIER_ZH[tier]} · ${missingTags.join(' / ')}` : `${TIER_ZH[tier]} · 关键科技齐全`;

    return {
      civEn: civ,
      civZh: c.zh,
      tier,
      cols: [colA, colB, colC],
      feudalUnitId: fUid,
      feudalUnitZh: fUnit.zh,
      feudalHp: fSim.hp,
      feudalAtk: fSim.atk,
      feudalSpd: fSim.spd,
      feudalTrainSec: fTrainSec,
      feudalAid4v4Sec,
      feudalUpgradeCost: upgradeQuote?.cost ?? null,
      feudalUpgradeTimeSec: upgradeQuote?.timeSec ?? null,
      castleUnitId: cUid,
      castleUnitZh: cUnit.zh,
      castleHp: cSim.hp,
      castleAtk: cSim.atk,
      castleMa: cSim.ma,
      castlePa: cSim.pa,
      castleSpd: cSim.spd,
      castleAid4v4Sec,
      missingTags,
    };
  });
}

export function buildArabiaPocketRowEvidence(row: ArabiaPocketMatrixRow): PocketFallbackEvidence {
  const fAid = row.feudalAid4v4Sec !== null ? `4v4 驰援 ${row.feudalAid4v4Sec.toFixed(2)} 秒` : '4v4 驰援用时待定';
  const cAid = row.castleAid4v4Sec !== null ? `4v4 驰援 ${row.castleAid4v4Sec.toFixed(2)} 秒` : '4v4 驰援用时待定';
  const miss = row.missingTags.length > 0 ? `；缺项：${row.missingTags.join('、')}` : '；核心科技齐全';
  return {
    id: `pocket-row:${row.civEn}`,
    subject: `${row.civZh} · ${TIER_ZH[row.tier]}`,
    condition: '封建主力（仅免费科技）与城堡主力（满可用科技），固定按阿拉伯 4v4 中位驰援路线估算',
    dataBasis: `封建${row.feudalUnitZh} ${row.feudalHp} 血 ${row.feudalAtk} 攻，移速 ${fmtSpd(row.feudalSpd)} 格/秒，训练 ${row.feudalTrainSec.toFixed(2)} 秒，${fAid}；城堡${row.castleUnitZh} ${row.castleHp} 血 ${row.castleAtk} 攻，护甲 ${row.castleMa}/${row.castlePa}，移速 ${fmtSpd(row.castleSpd)} 格/秒，${cAid}${miss}`,
    version: 'DE Update 188329',
    sourceLabel: '游戏数据实算',
    participates: 'calculated',
  };
}

function safeMixHref(input: Parameters<typeof buildStrategyMixedDuelHref>[0]): string | null {
  try {
    return buildStrategyMixedDuelHref(input, dataSources);
  } catch {
    return null;
  }
}

export const ARABIA_POCKET_DUEL_CASES: readonly ArabiaPocketDuelCase[] = [
  {
    index: 1,
    key: 'scouts-vs-skirms',
    title: '白板斥候 vs 箭羽掷矛',
    matchup: '12 名中国 0 科斥候骑兵 vs 16 名中国箭羽掷矛手',
    budgetNote: '预算 960 对 960 资 · 双方站桩',
    conditionTag: '随机交战',
    deterministic: false,
    singleResult: 'A 胜 · 28.60 秒 · 存 12/12（零损）',
    batch10Result: 'A 10/10 · 均 28.60 秒 · 均存 12.0 / 0.0 · 零损',
    extraNote: '固定样本对照，不随上方己方文明改变；中国在涉及兵种封建战斗与训练价零加成。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Chinese', age: '2', techs: [], rows: [{ uid: '448', qty: '12' }] },
      b: { civ: 'Chinese', age: '2', techs: ['199'], rows: [{ uid: '7', qty: '16' }] },
    }),
  },
  {
    index: 2,
    key: 'scout-archer-vs-maa-skirm',
    title: '满科弓骑 vs 武士掷矛（站桩）',
    matchup: '8 斥候 + 12 步弓（双方满科）vs 10 武士 + 13 掷矛',
    budgetNote: '预算 1,480 对 1,480 资 · 中性标靶中国 · 站桩',
    conditionTag: '随机交战',
    deterministic: false,
    singleResult: 'A 胜 · 55.05 秒 · 存 13/20（2.69×）',
    batch10Result: 'A 10/10 · 均 58.06 秒 · 均存 12.3 / 0.0 · 战损比 2.47×',
    extraNote: '不含研究费；页底「回查科技体检」只针对单兵入口，不影响混编实算。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Chinese', age: '2', techs: ['199', '211', '435', '67', '81'], rows: [{ uid: '448', qty: '8' }, { uid: '4', qty: '12' }] },
      b: { civ: 'Chinese', age: '2', techs: ['199', '211', '67', '74'], rows: [{ uid: '75', qty: '10' }, { uid: '7', qty: '13' }] },
    }),
  },
  {
    index: 3,
    key: 'scout-archer-kite-vs-spear-skirm',
    title: '满科弓骑拉扯 vs 长矛掷矛',
    matchup: '8 斥候 + 12 步弓 vs 11 长矛 + 14 掷矛',
    budgetNote: '预算 1,480 对 1,500 资 · 双方满科，A 方斥候清空后步弓拉扯',
    conditionTag: 'A 方拉扯',
    deterministic: false,
    singleResult: 'A 胜 · 124.65 秒 · 存 4/20（1.25×）',
    batch10Result: 'A 8/10（B 2/10）· 均 114.77 秒 · 均存 4.3 / 0.7 · 战损比 1.24×',
    extraNote: '含 A 方拉扯条件；页底「回查科技体检」只针对单兵入口，不影响混编实算。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Chinese', age: '2', techs: ['199', '211', '435', '67', '81'], rows: [{ uid: '448', qty: '8' }, { uid: '4', qty: '12' }], kite: true },
      b: { civ: 'Chinese', age: '2', techs: ['199', '211', '67', '74'], rows: [{ uid: '93', qty: '11' }, { uid: '7', qty: '14' }] },
    }),
  },
  {
    index: 4,
    key: 'franks-vs-chinese-scouts',
    title: '法兰克 0 科斥候内战',
    matchup: '12 法兰克 0 科斥候（54 血）vs 12 中国 0 科斥候（45 血）',
    budgetNote: '预算 960 对 960 资 · 纯近战站桩',
    conditionTag: '确定性单局',
    deterministic: true,
    singleResult: 'A 胜 · 21.90 秒 · 存 12/12（零损）',
    batch10Result: null,
    extraNote: '纯近战，结果确定。无需重复运行。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Franks', age: '2', techs: [], rows: [{ uid: '448', qty: '12' }] },
      b: { civ: 'Chinese', age: '2', techs: [], rows: [{ uid: '448', qty: '12' }] },
    }),
  },
  {
    index: 5,
    key: 'magyars-vs-chinese-scouts',
    title: '马扎尔斥候折扣加免费锻造',
    matchup: '14 马扎尔斥候（68 食、免费锻造）vs 12 中国 0 科斥候',
    budgetNote: '预算 952 对 960 资 · 纯近战站桩',
    conditionTag: '确定性单局',
    deterministic: true,
    singleResult: 'A 胜 · 17.00 秒 · 存 13/14 · 战损比 14.12×',
    batch10Result: null,
    extraNote: '纯近战，结果确定。无需重复运行。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Magyars', age: '2', techs: ['67'], rows: [{ uid: '448', qty: '14' }] },
      b: { civ: 'Chinese', age: '2', techs: [], rows: [{ uid: '448', qty: '12' }] },
    }),
  },
];
