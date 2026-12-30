/** 竞技场圣物专题 56 国定量比较表构建器（issue 2681，共用 projectRelicsStateForCiv 投影）。 */
import { civs, type Core } from '../data';
import type { MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import type { RelicIncomeData } from './relicIncome';
import {
  basePoolForSize,
  computeArenaRelicsLedger,
  projectRelicsStateForCiv,
  readRelicDistanceTiles,
  type ArenaRelicsState,
  type RelicDistSlot,
  type RelicMetricMode,
} from './strategyArenaRelics';
import { RELIC_B_EXACT_CIVS } from './strategyArenaMatrix';
import type { StrategyAge } from './strategyRoute';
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

function buildVanillaBaselineState(base: ArenaRelicsState, metric: RelicMetricMode): ArenaRelicsState {
  // 白板对照统一使用无文明加成的普通僧侣 125，同规模/人数/件数/时长/距离/护送条件。
  return {
    ...base,
    metric,
    cu: 125,
    t: base.t.filter((id) => id === 252 || id === 231 || id === 230 || id === 492),
    gtr: false,
  };
}

export function buildArenaRelicsComparisonModel(opts: {
  readonly state: ArenaRelicsState;
  readonly sharedCiv: string;
  readonly size: MapMatchSize;
  readonly age: StrategyAge;
  readonly model: MapPhysicalModel | null;
  readonly core: Core;
  readonly trees: Trees;
  readonly relicData: RelicIncomeData | null;
  readonly evidenceByCiv: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
  readonly onFocusDistanceField?: () => void;
}): StrategyCivComparisonModel {
  const { state, sharedCiv, size, age, model, core, trees, relicData, evidenceByCiv, onFocusDistanceField } = opts;
  const metric: RelicMetricMode = size === '1v1' ? state.metric : 'walk';
  const pool = basePoolForSize(size, model);
  const clampedOwn = Math.max(0, Math.min(pool, state.own));
  const distInfo = readRelicDistanceTiles(model, metric, state.dist, state.tier);
  const distText = distInfo.tiles !== null ? `${fmt2(distInfo.tiles)} 格` : '缺样本';
  const metricLabel = metric === 'walk' ? '可通行' : '直线下界';

  const activeConditionLine = `当前条件：${size} · ${age === 4 ? '帝王' : '城堡'} · ${state.c} 人 · 墙外 ${clampedOwn} 件 · 出发 ${state.durationText} 分 · ${DIST_LABEL[state.dist]}（${metricLabel} ${distText}）`;
  const axisOrScopeLine = '以己门出发为零点，按每件实际交存时刻分批累计。白板对照为同条件无文明加成普通僧侣（30 金/分/件）。';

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

  // 同条件无加成白板基线（取固定无加成普通僧侣样本，仅计算僧侣 125 自身无加成速度/造价）
  const vanillaState = buildVanillaBaselineState(state, metric);
  const vanillaLedger = computeArenaRelicsLedger(vanillaState, size, 'Chinese', age, model, core, trees, relicData);
  const baseGold = vanillaLedger.totalGoldAtSelected;
  const basePaybackMin = vanillaLedger.self.payback.paybackMin;

  const baselines = [
    {
      id: 'relic-vanilla',
      label: '白板基准',
      conditionSummary: `${size} · ${clampedOwn} 件 · ${state.c} 名普通僧侣 · 出发 ${state.durationText} 分 · ${distText}${baseGold !== null ? ` · ${fmt2(baseGold)} 金` : ''}${basePaybackMin !== null ? ` / 回本 ${fmt2(basePaybackMin)} 分` : ''}`,
      valuesByMetric: { goldAtObs: baseGold, payback: basePaybackMin },
      formattedByMetric: {
        goldAtObs: baseGold !== null ? `${fmt2(baseGold)} 金` : '缺样本',
        payback: basePaybackMin !== null ? `${fmt2(basePaybackMin)} 分` : '不适用',
      },
    },
  ] as const;

  const rows: StrategyCivComparisonRow[] = civs.map((c) => {
    const projected = projectRelicsStateForCiv({ ...state, metric }, sharedCiv, c.en, age, core, trees);
    const ledger = computeArenaRelicsLedger(projected, size, c.en, age, model, core, trees, relicData);
    const gVal = ledger.totalGoldAtSelected;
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
    if (state.e && !projected.e) condNotes.push('护送兵种不可用已移');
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

    const goldCell = gVal !== null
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
          subNote: `稳态 ${ledger.self.goldPerMin !== null ? fmt2(ledger.self.goldPerMin) : '—'} 金/分`,
        }
      : {
          kind: 'na' as const,
          notApplicableReason: '缺少路程样本',
          subNote: `稳态 ${ledger.self.goldPerMin !== null ? fmt2(ledger.self.goldPerMin) : '—'} 金/分`,
        };

    const paybackCell = pb.paybackMin !== null
      ? {
          kind: 'numeric' as const,
          primary: {
            key: 'payback',
            rawValue: pb.paybackMin,
            formattedValue: `${fmt2(pb.paybackMin)} 分`,
            unit: '分',
            decimals: 2 as const,
            direction: 'lower-better' as const,
            baselineId: 'relic-vanilla',
            deltaRaw: basePaybackMin !== null ? pb.paybackMin - basePaybackMin : null,
          },
          subNote: pb.status === 'pending' ? '观察期内未回本' : `金费 ${Math.round(pb.investGold)} 金`,
        }
      : {
          kind: 'na' as const,
          notApplicableReason: pb.status === 'no-relics'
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
      { key: 'goldAtObs', label: `出发 ${state.durationText} 分产金`, hint: '累计越多越好 · 己门出发起算', primaryKind: 'numeric', direction: 'higher-better', unit: '金', decimals: 2 },
      { key: 'payback', label: '黄金回本', hint: '用时越短越好 · 仅扣黄金投入', primaryKind: 'numeric', direction: 'lower-better', unit: '分', decimals: 2 },
    ],
    groupFilters: [
      { key: 'income', label: '产金/赠件' },
      { key: 'speed', label: '载体/移速' },
    ],
    rows,
    initialVisibleCount: 7,
    ...(distInfo.tiles === null && clampedOwn > 0 && onFocusDistanceField
      ? { scopeBanner: { message: '缺少路程样本，表中仅保留各文明稳态速率与机制依据。', status: 'ready' as const } }
      : {}),
  };
}
