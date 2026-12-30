/**
 * 阿拉伯边路步弓 56 国互斥五档矩阵与 5 组预校验 2D 实景复跑卡（issue 2673）。
 * 严禁导入 sim2d 执行引擎或 React；仅复用 strategyMixLink 纯编解码。
 */
import dataSources from '../../data/sources/data_sources.json';
import { civs, type Core } from '../data';
import { MIXED_RULE } from './mixedFight';
import { calculateProduction, freeProductionTechs } from './production';
import { makeSimContext, simulate } from './simulator';
import { FLANK_ARBALEST_ID, FLANK_ARCHER_ID, FLANK_RANGE_BUILDING_ID, FLANK_XBOW_ID, sumCost } from './strategyArabiaFlank';
import { techUsableInAge, unitUsableInAge } from './strategyMatrixHelpers';
import { buildStrategyMixedDuelHref } from './strategyMixLink';
import type { Trees } from './types';
import { unitCost } from './unitCost';

export type FlankTierCode = 'A1' | 'A2' | 'A3' | 'A4' | 'A5';

export interface ArabiaFlankMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly tier: FlankTierCode;
  readonly cols: readonly [string, string, string];
  readonly feudalCostTotal: number;
  readonly feudalWood: number;
  readonly feudalGold: number;
  readonly feudalTrainSec: number;
  readonly feudalRof: number;
  readonly feudalMa: number;
  readonly feudalPa: number;
  readonly castleRange: number;
  readonly castleRof: number;
  readonly castleMa: number;
  readonly castlePa: number;
  readonly woodVillagers2Ranges: number;
  readonly goldVillagers2Ranges: number;
  readonly missingPaddedArmor: boolean;
  readonly hasXbow: boolean;
  readonly hasThumbRing: boolean;
  readonly hasArbalester: boolean;
  readonly hasBracer: boolean;
  readonly hasRingArmor: boolean;
}

export interface FlankFallbackEvidence {
  readonly id: string;
  readonly subject: string;
  readonly condition: string;
  readonly dataBasis: string;
  readonly version: string;
  readonly sourceLabel: string;
  readonly participates: 'calculated';
}

export interface ArabiaFlankDuelCase {
  readonly index: 1 | 2 | 3 | 4 | 5;
  readonly key: string;
  readonly title: string;
  readonly matchup: string;
  readonly costNote: string;
  readonly singleResult: string;
  readonly batch10Result: string;
  readonly extraNote: string;
  readonly href: () => string | null;
}

export function classifyFlankTier(core: Core, trees: Trees, civ: string): FlankTierCode {
  const hasXbow = unitUsableInAge(core, trees, civ, FLANK_XBOW_ID, 3);
  if (!hasXbow) return 'A5';
  const hasThumb = techUsableInAge(core, trees, civ, 437, 3);
  const hasArb = unitUsableInAge(core, trees, civ, FLANK_ARBALEST_ID, 4);
  if (hasThumb && hasArb) return 'A1';
  if (hasArb) return 'A2';
  if (hasThumb) return 'A3';
  return 'A4';
}

const TIER_LABEL: Readonly<Record<FlankTierCode, string>> = {
  A1: 'A1 三项全齐',
  A2: 'A2 缺扳指',
  A3: 'A3 无劲弩',
  A4: 'A4 仅白板弩',
  A5: 'A5 无弩断线',
};

const fmt1 = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const fmt2 = (n: number) => n.toFixed(2);

export function buildArabiaFlankMatrix56(core: Core, trees: Trees): readonly ArabiaFlankMatrixRow[] {
  const simCtx = makeSimContext(core.techs, trees);
  const archer = core.unitById[FLANK_ARCHER_ID]!;
  const xbow = core.unitById[FLANK_XBOW_ID]!;

  return civs.map((c) => {
    const civ = c.en;
    const tier = classifyFlankTier(core, trees, civ);
    const hasXbow = tier !== 'A5';
    const hasThumbRing = techUsableInAge(core, trees, civ, 437, 3);
    const hasArbalester = unitUsableInAge(core, trees, civ, FLANK_ARBALEST_ID, 4);
    const hasBracer = techUsableInAge(core, trees, civ, 201, 4);
    const hasRingArmor = techUsableInAge(core, trees, civ, 219, 4);
    const missingPaddedArmor = !techUsableInAge(core, trees, civ, 212, 3);

    const feudalTechs = [199, 211].filter((id) => techUsableInAge(core, trees, civ, id, 2));
    const castleTechs = [199, 211, 200, 212, 93, 437].filter((id) => techUsableInAge(core, trees, civ, id, 3));
    const fSim = simulate(simCtx, archer, civ, 2, new Set(feudalTechs), new Set());
    const cUnit = hasXbow ? xbow : archer;
    const cSim = simulate(simCtx, cUnit, civ, 3, new Set(castleTechs), new Set());

    const fFreeEco = [...freeProductionTechs({ core, trees }, { civ, age: 2 })];
    const fEco = [...new Set([202, ...fFreeEco].filter((id) => techUsableInAge(core, trees, civ, id, 2)))];
    const fProd = calculateProduction({ core, trees }, {
      civ,
      age: 2,
      walk: 3,
      farm: 1,
      techs: fEco,
      rows: [{ unit: FLANK_ARCHER_ID, building: FLANK_RANGE_BUILDING_ID, count: '2' }],
    });
    const fLine = fProd.lines[0];
    const fCost = fLine?.cost ?? unitCost(archer, civ, 2, []).cost;
    const feudalWood = fCost.Wood ?? 0;
    const feudalGold = fCost.Gold ?? 0;
    const feudalCostTotal = sumCost(fCost);
    const feudalTrainSec = fLine?.seconds ?? archer.tt;
    const woodVillagers2Ranges = fProd.resources.find((r) => r.key === 'Wood')?.rounded ?? 0;
    const goldVillagers2Ranges = fProd.resources.find((r) => r.key === 'Gold')?.rounded ?? 0;

    const colA = `${fmt1(feudalWood)}木${fmt1(feudalGold)}金 · ${fmt2(feudalTrainSec)}s · 甲 ${fSim.ma}/${fSim.pa}`;
    const bNotes: string[] = [];
    if (tier === 'A1' && !hasBracer) bNotes.push('缺护腕');
    if (tier === 'A1' && !hasRingArmor) bNotes.push('缺锁甲');
    if (missingPaddedArmor) bNotes.push('缺皮甲');
    const colB = `${TIER_LABEL[tier]}${bNotes.length ? `（${bNotes.join('/')}）` : ''} · 城甲 ${cSim.ma}/${cSim.pa}`;
    const colC = `2场 ${woodVillagers2Ranges}木${goldVillagers2Ranges}金${civ === 'Saxons' ? '（0座基准）' : ''}${civ === 'Khitans' ? ' · 牧场未闭环' : ''}`;

    return {
      civEn: civ,
      civZh: c.zh,
      tier,
      cols: [colA, colB, colC],
      feudalCostTotal,
      feudalWood,
      feudalGold,
      feudalTrainSec,
      feudalRof: fSim.rof,
      feudalMa: fSim.ma,
      feudalPa: fSim.pa,
      castleRange: cSim.rng,
      castleRof: cSim.rof,
      castleMa: cSim.ma,
      castlePa: cSim.pa,
      woodVillagers2Ranges,
      goldVillagers2Ranges,
      missingPaddedArmor,
      hasXbow,
      hasThumbRing,
      hasArbalester,
      hasBracer,
      hasRingArmor,
    };
  });
}

export function buildArabiaFlankRowEvidence(row: ArabiaFlankMatrixRow): FlankFallbackEvidence {
  const bTail = row.hasXbow
    ? `城堡弩手 ${row.castleMa}/${row.castlePa} 甲、射程 ${row.castleRange} 格、攻速 ${row.castleRof.toFixed(row.castleRof % 0.01 ? 3 : 2)} 秒`
    : '城堡无弩手升级，回落步弓手';
  const warn = row.missingPaddedArmor ? '；缺失射手皮甲' : '';
  return {
    id: `flank-row:${row.civEn}`,
    subject: `${row.civZh} · ${TIER_LABEL[row.tier]}`,
    condition: '封建满科技步弓、双靶场开环供给（双刃斧，无额外 TC），城堡档按满可用科技核验',
    dataBasis: `封建步弓 ${fmt1(row.feudalWood)} 木 ${fmt1(row.feudalGold)} 金（共 ${fmt1(row.feudalCostTotal)}），训练 ${fmt2(row.feudalTrainSec)} 秒，护甲 ${row.feudalMa}/${row.feudalPa}；${bTail}${warn}；双靶场占 ${row.woodVillagers2Ranges} 伐木 ${row.goldVillagers2Ranges} 采金`,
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

export const ARABIA_FLANK_DUEL_CASES: readonly ArabiaFlankDuelCase[] = [
  {
    index: 1,
    key: 'archer-vs-maa-full',
    title: '满科步弓拉扯 vs 满科武士',
    matchup: '15 名中国满科步弓（拉扯）vs 15 名中国满科武士',
    costNote: '纯兵价 1,050 对 1,050 资（中性标靶中国）',
    singleResult: 'A 胜 · 50.30 秒 · 剩 13/15（390 HP）· 374 次掷骰',
    batch10Result: 'A 胜 10/10 · 均时 44.07 秒（38.30–57.70 秒）· 均剩 14.6/15 · 战损比 37.50:1',
    extraNote: '固定样本对照，不随上方文明改变；不含研究费。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Chinese', age: '2', techs: ['199', '211'], rows: [{ uid: '4', qty: '15' }], kite: true },
      b: { civ: 'Chinese', age: '2', techs: ['67', '74'], rows: [{ uid: '75', qty: '15' }] },
    }),
  },
  {
    index: 2,
    key: 'archer-vs-maa-10v10',
    title: '箭羽步弓拉扯 vs 零铁匠武士（等兵价）',
    matchup: '10 名中国箭羽步弓（拉扯）vs 10 名中国 0 铁匠武士',
    costNote: '纯兵价 700 对 700 资；另注一次性费箭羽 150 对升武士 140（共 850 对 840）',
    singleResult: 'A 胜 · 33.45 秒 · 剩 10/10（294 HP，零损）· 168 次掷骰',
    batch10Result: 'A 胜 10/10 · 均时 34.36 秒（30.70–44.05 秒）· 均剩 10.0/10 · 零损',
    extraNote: '若关闭拉扯改为站撸，默认局武士 22.70 秒反胜并剩 6/10（10 局 B 胜 10/10，均时 23.16 秒）。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Chinese', age: '2', techs: ['199'], rows: [{ uid: '4', qty: '10' }], kite: true },
      b: { civ: 'Chinese', age: '2', techs: [], rows: [{ uid: '75', qty: '10' }] },
    }),
  },
  {
    index: 3,
    key: 'archer-vs-spear',
    title: '满科步弓站桩 vs 满科长矛',
    matchup: '12 名中国满科步弓 vs 14 名中国满科长矛（站桩）',
    costNote: '纯兵价 840 对 840 资',
    singleResult: 'A 胜 · 21.70 秒 · 剩 11/12（282 HP）· 128 次掷骰',
    batch10Result: 'A 胜 10/10 · 均时 21.93 秒（19.45–23.80 秒）· 均剩 11.3/12 · 战损比 17.14:1',
    extraNote: '验证纯粹兵种克制与等兵价输出效率。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Chinese', age: '2', techs: ['199', '211'], rows: [{ uid: '4', qty: '12' }] },
      b: { civ: 'Chinese', age: '2', techs: ['67', '74'], rows: [{ uid: '93', qty: '14' }] },
    }),
  },
  {
    index: 4,
    key: 'ethiopians-vs-chinese',
    title: '埃塞俄比亚射速优势内战',
    matchup: '15 名埃塞俄比亚满科步弓 vs 15 名中国满科步弓（站桩）',
    costNote: '纯兵价 1,050 对 1,050 资',
    singleResult: 'A 胜 · 33.90 秒 · 剩 5/15（80 HP）· 285 次掷骰',
    batch10Result: 'A 胜 10/10 · 均时 33.95 秒（29.75–37.75 秒）· 均剩 4.4/15 · 战损比 1.42:1',
    extraNote: '对照高射速文明在封建同兵价步弓对射中的胜差。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Ethiopians', age: '2', techs: ['199', '211'], rows: [{ uid: '4', qty: '15' }] },
      b: { civ: 'Chinese', age: '2', techs: ['199', '211'], rows: [{ uid: '4', qty: '15' }] },
    }),
  },
  {
    index: 5,
    key: 'mayans-vs-chinese',
    title: '玛雅九折人数压制内战',
    matchup: '17 名玛雅满科步弓 vs 15 名中国满科步弓（站桩）',
    costNote: '纯兵价 1,071 对 1,050 资（九折整兵差 21 资）',
    singleResult: 'A 胜 · 25.25 秒 · 剩 9/17（216 HP）· 243 次掷骰',
    batch10Result: 'A 胜 10/10 · 均时 27.95 秒（26.85–29.35 秒）· 均剩 8.2/17 · 战损比 1.89:1',
    extraNote: '对照玛雅封建折扣带来的兵力数量差。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Mayans', age: '2', techs: ['199', '211'], rows: [{ uid: '4', qty: '17' }] },
      b: { civ: 'Chinese', age: '2', techs: ['199', '211'], rows: [{ uid: '4', qty: '15' }] },
    }),
  },
];
