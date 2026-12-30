/** 竞技场圣物专题 56 国定量比较表构建器（issue 2681，共用 projectRelicsStateForCiv 投影）。 */
import { civs, type Core } from '../data';
import type { MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import type { RelicIncomeData } from './relicIncome';
import {
  basePoolForSize,
  batchAccumulatedResource,
  buildRelicPaybackResult,
  computeArenaRelicsLedger,
  projectRelicsStateForCiv,
  readRelicDistanceTiles,
  type ArenaRelicsState,
  type RelicDistSlot,
  type RelicMetricMode,
  type RelicPaybackResult,
} from './strategyArenaRelics';
import type { Cost } from './types';
import { RELIC_B_EXACT_CIVS } from './strategyArenaMatrix';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';
import type {
  StrategyCivComparisonBadge,
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
  StrategyEvidenceDisclosureItem,
} from './strategyComparisonTypes';

const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DIST_LABEL: Readonly<Record<RelicDistSlot, string>> = { nearest: '最近', median: '中位', farthest: '最远' };
const CARRIER_ZH: Readonly<Record<number, string>> = { 125: '僧侣', 775: '传教士', 1811: '牧师战士' };
const FEATURED_SET: ReadonlySet<string> = new Set([
  'Spanish', 'Slavs', 'Aztecs', 'Armenians', 'Hindustanis', 'Burgundians', 'Lithuanians', 'Huns', 'Georgians', 'Bengalis', 'Teutons', 'Burmese',
]);

const SPECIAL_MECHANISM: Readonly<Record<string, string>> = {
  Spanish: '可训传教士（移速更快，携带受畜牧与狂热加成）',
  Slavs: '僧侣天生移速 +20%（无狂热）',
  Aztecs: '团队圣物产金 +33%（39.90 金/分/件）',
  Armenians: '首座强化教堂赠 1 件，并可训牧师战士',
  Hindustanis: '大干道研究后圣物产金 +10%（33.00 金/分/件）',
  Burgundians: '团队每件另产 20 食/分（同轴分批累计，不折金）',
  Lithuanians: '每件骑士/烈堤司攻击 +1（封顶 +4，不折金）',
  Huns: '帝王无神论可使敌方与中立圣物减半（只读参考）',
  Georgians: '修道院替换为强化教堂（200 木）',
  Bengalis: '僧侣护甲更高，抗护送冲突能力更强（衍生参考）',
  Teutons: '抗招降强化，利好护送与防守（衍生参考）',
  Burmese: '开局显露地图圣物位置（战略视野，不折金）',
};

const UNIVERSAL_MONK_TECH_IDS: ReadonlySet<number> = new Set([231, 252, 230, 492]);

function addGoldOf(cost: Cost | null | undefined, qty = 1): number {
  return cost && typeof cost.Gold === 'number' && Number.isFinite(cost.Gold) && cost.Gold > 0 ? cost.Gold * qty : 0;
}

/**
 * 无文明加成的纯白板普通僧侣基准（issue 2681 R1 P1-2）：
 * 直接读取原价（绝不借用 Chinese 折扣），仅计入通用僧侣科技与所选护送兵种原价，
 * 避免同速同科技假差，并明确披露独有护送原价。
 */
export function computeVanillaRelicBaseline(
  state: ArenaRelicsState,
  size: MapMatchSize,
  model: MapPhysicalModel | null,
  core: Core,
  relicData: RelicIncomeData,
): { readonly goldAtObs: number | null; readonly payback: RelicPaybackResult; readonly investGold: number; readonly escortGold: number; readonly escortIsUnique: boolean } {
  const pool = basePoolForSize(size, model);
  const clampedOwn = Math.max(0, Math.min(pool, state.own));
  const { tiles } = readRelicDistanceTiles(model, state.metric, state.dist, state.tier);
  const monkSpec = relicData.carriers?.monk;
  const universalTechs = [...new Set(state.t)].filter((id) => UNIVERSAL_MONK_TECH_IDS.has(id)).sort((a, b) => a - b);
  const fervorMul = universalTechs.includes(252)
    ? (monkSpec?.carryingSpeedEffects.find((e) => e.techId === 252)?.multiplier ?? 1.15)
    : 1;
  const emptySpeed = (monkSpec?.emptySpeed ?? 0.7) * fervorMul;
  const carryingSpeed = (monkSpec?.carryingSpeed ?? 0.7) * fervorMul;
  const roundTripSec = tiles !== null ? tiles / emptySpeed + tiles / carryingSpeed : null;
  const obsSec = state.minutes * 60;

  let investGold = addGoldOf(core.buildingById[104]?.cost, 1) + addGoldOf(core.unitById[125]?.cost, state.c);
  for (const tid of universalTechs) investGold += addGoldOf(core.techById[tid]?.cost, 1);
  let escortGold = 0;
  let escortIsUnique = false;
  if (state.e) {
    const eu = core.unitById[state.e.unitId];
    if (eu) {
      escortGold = addGoldOf(eu.cost, state.e.qty);
      investGold += escortGold;
      escortIsUnique = eu.type === 'UniqueUnit' || eu.civs.length < 20;
    }
  }
  const payback = buildRelicPaybackResult({
    obsSec, wallRelics: clampedOwn, giftRelics: 0, carriers: state.c, roundTripSec, perRelicGoldPerMin: 30, investGold,
  });
  const noDist = clampedOwn > 0 && tiles === null;
  const goldAtObs = noDist
    ? null
    : clampedOwn <= 0
      ? 0
      : batchAccumulatedResource(obsSec, clampedOwn, 0, state.c, roundTripSec ?? 0, 30);
  return { goldAtObs, payback, investGold, escortGold, escortIsUnique };
}

export function buildArenaRelicsComparisonModel(opts: {
  readonly state: ArenaRelicsState;
  readonly sharedCiv: string;
  readonly cuExplicit?: boolean;
  readonly size: MapMatchSize;
  readonly age: StrategyAge;
  readonly model: MapPhysicalModel | null;
  readonly modelStatus?: 'idle' | 'loading' | 'ready' | 'error';
  readonly core: Core;
  readonly trees: Trees;
  readonly relicData: RelicIncomeData | null;
  readonly invalidFields?: readonly StrategyInvalidField[];
  readonly evidenceByCiv: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
  readonly onFocusDistanceField?: () => void;
}): StrategyCivComparisonModel {
  const {
    state, sharedCiv, cuExplicit = false, size, age, model, modelStatus,
    core, trees, relicData, invalidFields = [], evidenceByCiv, onFocusDistanceField,
  } = opts;
  const invalidParams = new Set(invalidFields.map((f) => f.param));
  const durBad = invalidParams.has('dur') || invalidParams.has('min');
  const distBad = invalidParams.has('dist') || invalidParams.has('tier') || invalidParams.has('metric');
  const ownBad = invalidParams.has('own');
  const carrierBad = invalidParams.has('c') || invalidParams.has('cu') || invalidParams.has('t') || invalidParams.has('e') || invalidParams.has('gtr');
  const sharedBad = invalidParams.has('size') || invalidParams.has('civ') || invalidParams.has('age');
  const goldBlocked = durBad || distBad || ownBad || carrierBad || sharedBad;
  const paybackBlocked = distBad || ownBad || carrierBad || sharedBad;
  const modelLoading = !model && modelStatus !== 'error';

  const metric: RelicMetricMode = size === '1v1' ? state.metric : 'walk';
  const pool = basePoolForSize(size, model);
  const clampedOwn = Math.max(0, Math.min(pool, state.own));
  const distInfo = readRelicDistanceTiles(model, metric, state.dist, state.tier);
  const distText = distBad ? '待修正' : modelLoading ? '读取中' : distInfo.tiles !== null ? `${fmt2(distInfo.tiles)} 格` : '缺样本';
  const metricLabel = metric === 'walk' ? '可通行' : '直线下界';
  const durTextLabel = durBad ? '待修正' : `${state.durationText} 分`;
  const ownTextLabel = ownBad ? '待修正' : `${clampedOwn} 件`;

  const activeConditionLine = `当前条件：${size} · ${age === 4 ? '帝王' : '城堡'} · ${invalidParams.has('c') ? '人数待修正' : `${state.c} 人`} · 墙外 ${ownTextLabel} · 出发 ${durTextLabel} · ${DIST_LABEL[state.dist]}（${metricLabel} ${distText}）`;
  const hasCarrierOnlyTech = state.t.some((id) => id === 39 || id === 215 || id === 435 || id === 81 || id === 82 || id === 80);
  const axisOrScopeLine = `以己门出发为零点，按每件实际交存时刻分批累计。白板对照为无文明加成普通僧侣原价（30 金/分/件${hasCarrierOnlyTech ? '，不含载体专属科技' : ''}）。`;

  if (!relicData) {
    return {
      title: '换个文明会怎样',
      subtitle: '选行只换己方文明。',
      activeConditionLine,
      axisOrScopeLine,
      baselines: [],
      columns: [
        { key: 'goldAtObs', label: `出发 ${state.durationText} 分产金`, hint: '累计越多越好', primaryKind: 'numeric', direction: 'higher-better', unit: '金', decimals: 2 },
        { key: 'payback', label: '黄金回本', hint: '用时越短越好', primaryKind: 'numeric', direction: 'lower-better', unit: '分', decimals: 2 },
      ],
      groupFilters: [
        { key: 'income', label: '产金/赠件' },
        { key: 'speed', label: '载体/移速' },
      ],
      rows: [],
      unavailableReason: '圣物数据尚未就绪，暂时无法比较 56 国收益。',
    };
  }

  // 无文明加成纯原价普通僧侣基准（绝不借用 Chinese 折扣；计入通用科技与所选护送原价）
  const vanilla = computeVanillaRelicBaseline({ ...state, metric }, size, model, core, relicData);
  const baseGold = goldBlocked || modelLoading ? null : vanilla.goldAtObs;
  const basePaybackMin = paybackBlocked || modelLoading ? null : vanilla.payback.paybackMin;
  const escortNote = vanilla.escortGold > 0
    ? ` · 含护送原价 ${Math.round(vanilla.escortGold)} 金${vanilla.escortIsUnique ? '（独有兵种按原价计）' : ''}`
    : '';
  const goldBlockedReason = durBad ? '观察时长待修正'
    : distBad ? '距离参数待修正'
      : ownBad ? '圣物件数待修正'
        : carrierBad ? '载体或科技参数待修正'
          : sharedBad ? '规模或时代待修正'
            : modelLoading ? '正在读取地图样本'
              : '缺少路程样本';
  const paybackBlockedReason = distBad ? '距离参数待修正'
    : ownBad ? '圣物件数待修正'
      : carrierBad ? '载体或科技参数待修正'
        : sharedBad ? '规模或时代待修正'
          : modelLoading ? '正在读取地图样本'
            : '缺少路程样本';

  const baselines = [
    {
      id: 'relic-vanilla',
      label: '白板基准',
      conditionSummary: `${size} · ${ownTextLabel} · ${invalidParams.has('c') ? '人数待修正' : `${state.c} 名普通僧侣`} · 出发 ${durTextLabel} · ${distText}${escortNote}${baseGold !== null ? ` · ${fmt2(baseGold)} 金` : goldBlocked ? ' · 待修正' : ''}${basePaybackMin !== null ? ` / 回本 ${fmt2(basePaybackMin)} 分` : ''}`,
      valuesByMetric: { goldAtObs: baseGold, payback: basePaybackMin },
      formattedByMetric: {
        goldAtObs: baseGold !== null ? `${fmt2(baseGold)} 金` : goldBlockedReason,
        payback: basePaybackMin !== null ? `${fmt2(basePaybackMin)} 分` : paybackBlocked ? paybackBlockedReason : '不适用',
      },
    },
  ] as const;

  const rows: StrategyCivComparisonRow[] = civs.map((c) => {
    const projected = projectRelicsStateForCiv({ ...state, metric }, sharedCiv, c.en, age, core, trees, cuExplicit);
    const ledger = computeArenaRelicsLedger(projected, size, c.en, age, model, core, trees, relicData);
    const gVal = goldBlocked || modelLoading ? null : ledger.totalGoldAtSelected;
    const pb = ledger.self.payback;
    const carrierName = CARRIER_ZH[projected.cu] ?? '僧侣';
    const hasIncomeBoost = (RELIC_B_EXACT_CIVS as readonly string[]).includes(c.en);
    const hasSpeedBoost = c.en === 'Spanish' || c.en === 'Slavs' || c.en === 'Armenians';
    const featured = FEATURED_SET.has(c.en);
    const groupKeys: string[] = [];
    if (hasIncomeBoost) groupKeys.push('income');
    if (hasSpeedBoost) groupKeys.push('speed');

    const mechBase = SPECIAL_MECHANISM[c.en] ?? `${carrierName}标准运送（30 金/分/件）`;
    const condNotes: string[] = [];
    if (projected.cu !== state.cu) condNotes.push(`切为${carrierName}`);
    if (state.gtr && c.en !== 'Hindustanis') condNotes.push('不含大干道');
    if (state.t.includes(252) && !projected.t.includes(252)) condNotes.push('无狂热');
    if (state.t.includes(39) && !projected.t.includes(39)) condNotes.push('无畜牧');
    const escortDropped = Boolean(state.e && !projected.e);
    if (escortDropped) condNotes.push('护送兵种不可用已移');
    const conditionNote = condNotes.length > 0 ? condNotes.join(' · ') : undefined;

    const sideBadges: StrategyCivComparisonBadge[] = [];
    if (ledger.self.burgundianBonus) {
      sideBadges.push({ label: `附产 ${fmt2(ledger.self.burgundianBonus.foodPerMin)} 食/分`, kind: 'side-yield' });
    }
    if (ledger.self.lithuanianBonus) {
      sideBadges.push({ label: `骑兵 +${ledger.self.lithuanianBonus.bonus} 攻`, kind: 'neutral' });
    }
    if (c.en === 'Armenians') {
      sideBadges.push({ label: '赠 1 件', kind: 'unlock' });
    }
    if (c.en === 'Huns' && age === 4) {
      sideBadges.push({ label: '无神论参考', kind: 'neutral' });
    }

    const steadySub = `稳态 ${ledger.self.goldPerMin !== null ? fmt2(ledger.self.goldPerMin) : '—'} 金/分`;
    const goldCell = !goldBlocked && gVal !== null
      ? {
          kind: 'numeric' as const,
          primary: {
            key: 'goldAtObs',
            rawValue: gVal,
            formattedValue: `${fmt2(gVal)} 金`,
            unit: '金',
            decimals: 2 as const,
            direction: 'higher-better' as const,
            baselineId: 'relic-vanilla',
            deltaRaw: baseGold !== null ? gVal - baseGold : null,
          },
          subNote: steadySub,
        }
      : {
          kind: 'na' as const,
          notApplicableReason: goldBlockedReason,
          ...(!ownBad && !carrierBad && !sharedBad ? { subNote: steadySub } : {}),
        };

    const standalonePayback = escortDropped && vanilla.escortGold > 0;
    const paybackCell = !paybackBlocked && !modelLoading && pb.paybackMin !== null
      ? {
          kind: 'numeric' as const,
          primary: {
            key: 'payback',
            rawValue: pb.paybackMin,
            formattedValue: `${fmt2(pb.paybackMin)} 分`,
            unit: '分',
            decimals: 2 as const,
            direction: 'lower-better' as const,
            baselineId: standalonePayback ? null : 'relic-vanilla',
            deltaRaw: !standalonePayback && basePaybackMin !== null ? pb.paybackMin - basePaybackMin : null,
            ...(standalonePayback ? { standaloneReason: '护送兵种不可用，不与含护送基准标差' } : {}),
          },
          subNote: !durBad && pb.status === 'pending' ? '观察期内未回本' : `金费 ${Math.round(pb.investGold)} 金`,
        }
      : {
          kind: 'na' as const,
          notApplicableReason: paybackBlocked || modelLoading
            ? paybackBlockedReason
            : pb.status === 'no-relics'
              ? '无圣物收益'
              : pb.status === 'zero-gold-cost'
                ? '无黄金投入'
                : '缺少路程样本',
        };

    const hl = evidenceByCiv.get(c.en) ?? [];
    const fallbackEv: StrategyEvidenceDisclosureItem = {
      id: `relics-cmp:${c.en}`,
      subject: `${c.zh}圣物争夺`,
      condition: `${age === 4 ? '帝王' : '城堡'} · ${carrierName} · 墙外 ${clampedOwn} 件`,
      dataBasis: `${mechBase}；空手/携带 ${fmt2(ledger.self.emptySpeed)}/${fmt2(ledger.self.carryingSpeed)} 格/秒；${gVal !== null ? `出发 ${state.durationText} 分累计 ${fmt2(gVal)} 金` : '缺距离样本'}。`,
      version: 'DE Update 188329',
      sourceLabel: 'DE 188329 科技树与圣物数据派生',
      participates: 'calculated',
    };

    const relevanceScore = c.en === 'Aztecs' ? 98
      : c.en === 'Armenians' ? 97
      : c.en === 'Hindustanis' ? 96
      : c.en === 'Spanish' ? 95
      : c.en === 'Burgundians' ? 94
      : c.en === 'Slavs' ? 93
      : c.en === 'Lithuanians' ? 90
      : c.en === 'Huns' ? 88
      : featured ? 80 : 10;

    return {
      civEn: c.en,
      civZh: c.zh,
      py: c.py,
      pyi: c.pyi,
      mechanism: mechBase,
      ...(conditionNote ? { conditionNote } : {}),
      featured,
      groupKeys,
      relevanceScore,
      cells: { goldAtObs: goldCell, payback: paybackCell },
      ...(sideBadges.length > 0 ? { sideBadges } : {}),
      evidenceItems: hl.length > 0 ? hl : [fallbackEv],
    };
  });

  return {
    title: '换个文明会怎样',
    subtitle: '选行只换己方文明。',
    activeConditionLine,
    axisOrScopeLine,
    baselines,
    columns: [
      { key: 'goldAtObs', label: `出发 ${durTextLabel}产金`, hint: '累计越多越好 · 己门出发起算', primaryKind: 'numeric', direction: 'higher-better', unit: '金', decimals: 2 },
      { key: 'payback', label: '黄金回本', hint: '用时越短越好 · 仅扣黄金投入', primaryKind: 'numeric', direction: 'lower-better', unit: '分', decimals: 2 },
    ],
    groupFilters: [
      { key: 'income', label: '产金/赠件' },
      { key: 'speed', label: '载体/移速' },
    ],
    rows,
    initialVisibleCount: 7,
    ...(invalidFields.length > 0 && (goldBlocked || paybackBlocked)
      ? { scopeBanner: { message: '部分条件待修正，受影响比较列已暂停；不受影响的列与机制依据已保留。', status: 'ready' as const } }
      : modelLoading
        ? { scopeBanner: { message: '正在读取地图样本，累计产金与回本时间加载完成后自动更新。', status: 'loading' as const } }
        : distInfo.tiles === null && clampedOwn > 0 && onFocusDistanceField
          ? { scopeBanner: { message: '缺少路程样本，表中仅保留各文明稳态速率与机制依据。', status: 'ready' as const } }
          : {}),
  };
}
