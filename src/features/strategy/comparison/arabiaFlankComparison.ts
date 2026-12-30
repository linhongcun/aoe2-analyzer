/**
 * 阿拉伯边路步弓 56 国定量比较表组装器（issue 2682）。
 * 固定封建双靶场（仅算供兵）+ 城堡满可用科技弩手；双时代依据恒以 age = 2 起算。
 * 保/西 A5 保持有效 category（绝不作 na）；双靶场配农强制项级中性；撒克逊显式披露 0 座基准。
 */
import { civByEn, type Core } from '../../../data';
import { calculateProduction } from '../../../domain/production';
import { makeSimContext } from '../../../domain/simulator';
import {
  FLANK_ARCHER_ID,
  FLANK_RANGE_BUILDING_ID,
  FLANK_XBOW_ID,
  sumCost,
} from '../../../domain/strategyArabiaFlank';
import {
  buildArabiaFlankMatrix56,
  buildArabiaFlankRowEvidence,
  type FlankTierCode,
} from '../../../domain/strategyArabiaFlankMatrix';
import type { Trees } from '../../../domain/types';
import { unitCost } from '../../../domain/unitCost';
import type {
  StrategyCivComparisonBadge,
  StrategyCivComparisonBaseline,
  StrategyCivComparisonCell,
  StrategyCivComparisonColumn,
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
  StrategyEvidenceDisclosureItem,
} from '../strategyWorkbenchContract';
import { computeVanillaUnitStats } from './arabiaVanillaStats';

const fmtExact = (n: number): string => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(1))));
const fmt2 = (n: number): string => n.toFixed(2);
const NEUTRAL_VILS_REASON = '训练越快，双靶场满产通常需要更多人，不作优劣比较。';

const TIER_LABEL: Readonly<Record<FlankTierCode, string>> = {
  A1: 'A1 三项全齐',
  A2: 'A2 缺扳指',
  A3: 'A3 无劲弩',
  A4: 'A4 仅白板弩',
  A5: 'A5 断线（城堡无弩手）',
};

const TIER_RANK: Readonly<Record<FlankTierCode, number>> = {
  A1: 1,
  A2: 2,
  A3: 3,
  A4: 4,
  A5: 5,
};

const TIER_TONE: Readonly<Record<FlankTierCode, 'good' | 'accent' | 'neutral' | 'muted'>> = {
  A1: 'good',
  A2: 'accent',
  A3: 'neutral',
  A4: 'neutral',
  A5: 'muted',
};

const FEATURED_CIVS: ReadonlySet<string> = new Set([
  'Britons', 'Ethiopians', 'Mayans', 'Aztecs', 'Koreans', 'Portuguese',
  'Italians', 'Vietnamese', 'Muisca', 'Burmese', 'Bulgarians', 'Spanish',
  'Saxons', 'Khitans', 'Shu',
]);

export function buildArabiaFlankComparisonModel(opts: {
  readonly core: Core;
  readonly trees: Trees;
  readonly evidenceByCiv: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
}): StrategyCivComparisonModel {
  const { core, trees, evidenceByCiv } = opts;
  const rawRows = buildArabiaFlankMatrix56(core, trees);
  const simCtx = makeSimContext(core.techs, trees);
  const archer = core.unitById[FLANK_ARCHER_ID]!;

  const fVanilla = computeVanillaUnitStats(core, simCtx, FLANK_ARCHER_ID, 2, [199, 211]);
  const cVanilla = computeVanillaUnitStats(core, simCtx, FLANK_XBOW_ID, 3, [199, 211, 200, 212, 93, 437]);
  const fVanillaCost = sumCost(unitCost(archer, '', 2, []).cost);
  const fVanillaTrainSec = archer.tt;
  const fVanillaRof = fVanilla.rof;

  // 双靶场白板配农：使用 civ='' 求值（若引擎缺省兜底则取标准双刃斧 5 木 + 9 金 = 14 人）
  let fVanillaWoodVils = 5;
  let fVanillaGoldVils = 9;
  try {
    const vp = calculateProduction({ core, trees }, {
      civ: '',
      age: 2,
      walk: 3,
      farm: 1,
      techs: [202],
      rows: [{ unit: FLANK_ARCHER_ID, building: FLANK_RANGE_BUILDING_ID, count: '2' }],
    });
    const wv = vp.resources.find((r) => r.key === 'Wood')?.rounded;
    const gv = vp.resources.find((r) => r.key === 'Gold')?.rounded;
    if (wv !== undefined && gv !== undefined && wv + gv > 0) {
      fVanillaWoodVils = wv;
      fVanillaGoldVils = gv;
    }
  } catch {
    // 若生产模型不接受空文明，回落至标准双刃斧白板 5 木 + 9 金
  }
  const fVanillaTotalVils = fVanillaWoodVils + fVanillaGoldVils;

  const baselines: StrategyCivComparisonBaseline[] = [
    {
      id: 'flank-feudal',
      label: '白板封建步弓（双场）',
      conditionSummary: `训练 ${fmt2(fVanillaTrainSec)} 秒 · 单价 ${fmtExact(fVanillaCost)} 资 · 间隔 ${fmt2(fVanillaRof)} 秒 · 配农 ${fVanillaTotalVils} 人（${fVanillaWoodVils} 木 + ${fVanillaGoldVils} 金）`,
      valuesByMetric: {
        feudalTrainSec: fVanillaTrainSec,
        feudalCostTotal: fVanillaCost,
        feudalRof: fVanillaRof,
        vils2Ranges: fVanillaTotalVils,
      },
      formattedByMetric: {
        feudalTrainSec: `${fmt2(fVanillaTrainSec)} 秒`,
        feudalCostTotal: `${fmtExact(fVanillaCost)} 资`,
        feudalRof: `${fmt2(fVanillaRof)} 秒`,
        vils2Ranges: `${fVanillaTotalVils} 人`,
      },
    },
    {
      id: 'flank-castle',
      label: '白板城堡弩手（满科）',
      conditionSummary: `射程 ${cVanilla.rng} 格 · 近甲/远甲 ${cVanilla.ma}/${cVanilla.pa}`,
      valuesByMetric: {
        castleRange: cVanilla.rng,
      },
      formattedByMetric: {
        castleRange: `${cVanilla.rng} 格`,
      },
    },
  ];

  const trainCol: StrategyCivComparisonColumn = {
    key: 'train',
    label: '训练与供兵',
    hint: '固定封建双靶场，仅算供兵。训练越快，满产通常需要更多人。',
    primaryKind: 'numeric',
    primaryMetricKey: 'feudalTrainSec',
    unit: '秒',
    decimals: 2,
    direction: 'lower-better',
    sortable: true,
  };

  const xbowCol: StrategyCivComparisonColumn = {
    key: 'xbow',
    label: '弩手延续',
    hint: 'A1–A5 互斥分档；保加利亚与西班牙 A5 为有效类别，不派生弩手属性。',
    primaryKind: 'category',
    sortable: true,
  };

  const rows: StrategyCivComparisonRow[] = rawRows.map((r) => {
    const civObj = civByEn(r.civEn);
    const totalVils = r.woodVillagers2Ranges + r.goldVillagers2Ranges;
    const isReseedLimited = r.civEn === 'Khitans' || r.civEn === 'Mayans';
    const groupKeys: string[] = [r.tier];
    if (isReseedLimited) groupKeys.push('reseed-limited');

    const sideBadges: StrategyCivComparisonBadge[] = [];
    if (r.missingPaddedArmor) sideBadges.push({ label: '缺射手皮甲', kind: 'neutral' });
    if (r.civEn === 'Khitans') sideBadges.push({ label: '牧场代田', detail: '稳态补种木耗未闭环', kind: 'side-yield' });
    if (r.civEn === 'Mayans') sideBadges.push({ label: '补种待核', detail: '资源持续更久，耗尽前实收待核', kind: 'neutral' });
    if (r.civEn === 'Saxons') sideBadges.push({ label: '0 座基准', detail: 'URL 默认 stc=1 为 67 资 / 4 木 9 金', kind: 'neutral' });

    const mechParts: string[] = [];
    if (r.civEn === 'Britons') mechParts.push('靶场训练更快，城堡弩手射程 +1');
    else if (r.civEn === 'Aztecs') mechParts.push('军事单位训练更快');
    else if (r.civEn === 'Ethiopians') mechParts.push('步弓系攻速更快');
    else if (r.civEn === 'Saxons') mechParts.push('0 座基准（URL 默认 stc=1 为 67 资 / 4 木 9 金）');
    else if (r.civEn === 'Koreans') mechParts.push('步弓木材费用降低');
    else if (r.civEn === 'Mayans') mechParts.push('步弓造价折扣；补种实收待核');
    else if (r.civEn === 'Portuguese') mechParts.push('黄金费用降低');
    else if (r.civEn === 'Burmese') mechParts.push('缺失射手皮甲，城堡满科技上限 1/1');
    else if (!r.hasXbow) mechParts.push('城堡无弩手升级，需提前转兵');
    else mechParts.push(TIER_LABEL[r.tier]);

    const trainCell: StrategyCivComparisonCell = {
      kind: 'numeric',
      primary: {
        key: 'feudalTrainSec',
        rawValue: r.feudalTrainSec,
        formattedValue: `${fmt2(r.feudalTrainSec)} 秒`,
        unit: '秒',
        decimals: 2,
        direction: 'lower-better',
        baselineId: 'flank-feudal',
        deltaRaw: r.feudalTrainSec - fVanillaTrainSec,
      },
      secondary: [
        {
          key: 'feudalCostTotal',
          label: '单价',
          rawValue: r.feudalCostTotal,
          formattedValue: `${fmtExact(r.feudalCostTotal)} 资`,
          unit: '资',
          decimals: 1,
          direction: 'lower-better',
          baselineId: 'flank-feudal',
          deltaRaw: r.feudalCostTotal - fVanillaCost,
        },
        {
          key: 'feudalRof',
          label: '攻速',
          rawValue: r.feudalRof,
          formattedValue: `${fmt2(r.feudalRof)} 秒`,
          unit: '秒',
          decimals: 2,
          direction: 'lower-better',
          baselineId: 'flank-feudal',
          deltaRaw: r.feudalRof - fVanillaRof,
        },
        {
          key: 'vils2Ranges',
          label: '配农',
          rawValue: totalVils,
          formattedValue: `${totalVils} 人（${r.woodVillagers2Ranges} 木 + ${r.goldVillagers2Ranges} 金）`,
          unit: '人',
          decimals: 0,
          direction: 'neutral',
          baselineId: null,
          deltaRaw: null,
          neutral: true,
          neutralReason: NEUTRAL_VILS_REASON,
        },
      ],
      ...(r.civEn === 'Saxons' ? { subNote: '固定表按 0 座基准；点入默认 1 座（67 资 / 4 木 9 金）' } : {}),
    };

    const xbowCell: StrategyCivComparisonCell = r.hasXbow
      ? {
          kind: 'category',
          categoryLabel: TIER_LABEL[r.tier],
          categoryTone: TIER_TONE[r.tier],
          sortRank: TIER_RANK[r.tier],
          secondary: [
            {
              key: 'castleRange',
              label: '射程',
              rawValue: r.castleRange,
              formattedValue: `${r.castleRange} 格`,
              unit: '格',
              decimals: 0,
              direction: 'higher-better',
              baselineId: 'flank-castle',
              deltaRaw: r.castleRange - cVanilla.rng,
            },
            {
              key: 'castleArmor',
              label: '近/远甲',
              rawValue: r.castleMa + r.castlePa,
              formattedValue: `${r.castleMa}/${r.castlePa}`,
              unit: '',
              decimals: 0,
              direction: 'neutral',
              baselineId: null,
              deltaRaw: null,
              neutral: true,
              neutralReason: `白板城堡弩手为 ${cVanilla.ma}/${cVanilla.pa}。`,
            },
          ],
        }
      : {
          kind: 'category',
          categoryLabel: TIER_LABEL.A5,
          categoryTone: 'muted',
          sortRank: TIER_RANK.A5,
          subNote: '城堡无弩手，不派生弩手属性',
        };

    const hlEv = evidenceByCiv.get(r.civEn) ?? [];
    const baseEv = buildArabiaFlankRowEvidence(r);
    const hasAdvantage = r.feudalTrainSec < fVanillaTrainSec - 0.01
      || r.feudalCostTotal < fVanillaCost - 0.1
      || r.feudalRof < fVanillaRof - 0.01
      || r.castleRange > cVanilla.rng;
    const relevanceScore = (hasAdvantage ? 80 : 0)
      + (FEATURED_CIVS.has(r.civEn) ? 40 : 0)
      + (6 - TIER_RANK[r.tier]) * 5;

    return {
      civEn: r.civEn,
      civZh: r.civZh,
      py: civObj?.py,
      pyi: civObj?.pyi,
      mechanism: mechParts.join('；'),
      featured: hasAdvantage || FEATURED_CIVS.has(r.civEn),
      groupKeys,
      relevanceScore,
      cells: { train: trainCell, xbow: xbowCell },
      sideBadges,
      evidenceItems: hlEv.length > 0 ? [...hlEv, baseEv] : [baseEv],
    };
  });

  return {
    title: '换个文明会怎样',
    subtitle: '选行只换己方文明。',
    activeConditionLine: '固定封建双靶场（双刃斧，不含 TC）+ 城堡满可用科技弩手 · 撒克逊按 0 座基准',
    axisOrScopeLine: 'A1–A5 依次为 20 / 10 / 12 / 12 / 2 国；双靶场配农仅作中性参考，不标优劣。',
    baselines,
    columns: [trainCol, xbowCol],
    groupFilters: [
      { key: 'A1', label: 'A1' },
      { key: 'A2', label: 'A2' },
      { key: 'A3', label: 'A3' },
      { key: 'A4', label: 'A4' },
      { key: 'A5', label: 'A5' },
      { key: 'reseed-limited', label: '补种受限' },
    ],
    rows,
    initialVisibleCount: 7,
  };
}
