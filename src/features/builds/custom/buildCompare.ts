/** 双方案 7 组指标对照引擎（issue 1846）：统一 B − A 中文方向，第 7 组分民跨口径绝不硬减。 */
import { civByEn } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { ECO } from '../../../data/eco';
import { getMapPhysicalModel } from '../../../data/mapModels';
import { formatMapEnvLabel } from '../../../domain/buildMapEnv';
import { evaluateBuildMineDepletion, type BuildMineDepletionReport, type MineResourceEvaluation } from '../../../domain/buildMineDepletion';
import { MODEL_VERSION, simulateBuild, type BuildTimeline, type Res, type Stock, type UpgradeData } from '../../../domain/buildSim';
import {
  planCustomBuild,
  type CustomBuildPlanResult,
  type MarketStrategy,
  type NormalizedCustomBuildGoal,
  type PopSnapshot,
} from '../../../domain/customBuildPlanner';
import { mmss } from '../timelineModel';
import type { PlannerContext } from './plannerAdapter';
import { currentDataPatchLabel, isSavedBuildVersionMismatch, type SavedCustomBuild } from './savedBuildsStore';

export type CompareSlotSource = { kind: 'current' } | { kind: 'saved'; id: string } | { kind: 'template'; boId: string; civ: string };

export interface ComparableConditions {
  civ: string;
  civZh: string;
  mapId: string | null;
  mapLabel: string;
  walkTiles: number;
  naturalFood: string;
  autoHouses: boolean;
  marketStrategy: string;
}

export interface CompareSlotSnapshot {
  source: CompareSlotSource;
  kind: 'current' | 'saved' | 'template';
  label: string;
  targetAge: 2 | 3 | 4;
  feasible: boolean;
  versionMismatch: boolean;
  savedDataPatch?: string;
  conditions: ComparableConditions;
  mineReport: BuildMineDepletionReport | null;
  ages: { feudal: number | null; castle: number | null; imperial: number | null };
  clickPops: { feudal: PopSnapshot | null; castle: PopSnapshot | null; imperial: PopSnapshot | null };
  milestones: { buildingStartAt: number | null; buildingDoneAt: number | null; feudalLastUnitDoneAt: number | null; imperialFirstUnitDoneAt: number | null };
  tcIdleSec: number;
  bottleneckCount: number;
  market: { enabled: boolean; executedLots: number; fee: number | null; netDelta: Stock };
  stockAtTarget: { stepNumber: number; pointLabel: string; values: Stock } | null;
  villagers: { basis: 'steady' | 'template-step'; basisLabel: string; split: Record<Res, number> };
}

export type CompareTone = 'good' | 'warn' | 'neutral';

export interface CompareMetricRow {
  id: string;
  label: string;
  valueA: string;
  valueB: string;
  diff: string;
  tone: CompareTone;
  note?: string;
}

export interface CompareMetricGroup {
  id: 'mineCap' | 'ages' | 'clickPop' | 'milestones' | 'idle' | 'market' | 'stock' | 'villagers';
  title: string;
  summaryDiff: string;
  summaryTone: CompareTone;
  basisMismatch?: boolean;
  basisNote?: string;
  rows: CompareMetricRow[];
}

export interface BuildComparisonReport {
  slotA: CompareSlotSnapshot;
  slotB: CompareSlotSnapshot;
  hasConditionDiff: boolean;
  conditionDiffs: string[];
  groups: CompareMetricGroup[];
}

const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const RES_ZH: Record<Res, string> = { food: '食', wood: '木', gold: '金', stone: '石' };
const MARKET_STRATEGY_ZH: Record<MarketStrategy, string> = {
  none: '不使用市场',
  'buy-stone-castle': '用金买石拍堡',
  'sell-stone-fast-castle': '卖初始石抢升城',
  custom: '自定义买卖批次',
};
const AGE_LABEL: Record<2 | 3 | 4, string> = { 2: '封建', 3: '城堡', 4: '帝王' };
const AGE_KEY = { 2: 'feudal', 3: 'castle', 4: 'imperial' } as const;

const civZhOf = (en: string) => (en === 'Generic' ? '通用文明' : (civByEn(en)?.zh ?? en));
const fmtTime = (sec: number | null, empty = '未达到') => (sec === null ? empty : `约 ${mmss(sec)}`);
const fmtPop = (p: PopSnapshot | null) => (p === null ? '未达到' : `${p.villagers} 民 / ${p.totalPop} 人口`);
const fmtSplit = (s: Record<Res, number>) => RES4.map((r) => `${s[r]}${RES_ZH[r]}`).join(' / ');
const fmtStock = (s: Stock) => RES4.map((r) => `${Math.round(s[r])}${RES_ZH[r]}`).join(' · ');

export function formatTimeDiff(a: number | null, b: number | null): { text: string; tone: CompareTone } {
  if (a === null || b === null) return { text: '—', tone: 'neutral' };
  const d = Math.round(b - a);
  if (d === 0) return { text: '持平', tone: 'neutral' };
  return d < 0 ? { text: `B 早 ${mmss(Math.abs(d))}`, tone: 'good' } : { text: `B 晚 ${mmss(d)}`, tone: 'warn' };
}

export function formatIdleDiff(a: number, b: number): { text: string; tone: CompareTone } {
  const d = Math.round(b - a);
  if (d === 0) return { text: '持平', tone: 'neutral' };
  return d < 0 ? { text: `B 少 ${mmss(Math.abs(d))}`, tone: 'good' } : { text: `B 多 ${mmss(d)}`, tone: 'warn' };
}

export function formatCountDiff(a: number | null, b: number | null, unit: string, lowerIsBetter = false): { text: string; tone: CompareTone } {
  if (a === null || b === null) return { text: '—', tone: 'neutral' };
  const d = Math.round(b - a);
  if (d === 0) return { text: '持平', tone: 'neutral' };
  if (lowerIsBetter) {
    return d < 0 ? { text: `B 少 ${Math.abs(d)} ${unit}`, tone: 'good' } : { text: `B 多 ${d} ${unit}`, tone: 'warn' };
  }
  return { text: `B ${d > 0 ? `+${d}` : d} ${unit}`, tone: 'neutral' };
}

function stockAtAge(tl: BuildTimeline, targetAge: 2 | 3 | 4): { stepIndex: number; at: number; stock: Stock; villagers: Record<Res, number> } | null {
  const key = AGE_KEY[targetAge];
  const ageRow = tl.ageUps.find((x) => x.age === key);
  if (!ageRow) return null;
  let idx = tl.steps.findIndex((s) => s.startAt >= ageRow.reachAt - 1e-6);
  if (idx < 0) idx = tl.steps.length - 1;
  const st = tl.steps[idx];
  if (!st) return null;
  return {
    stepIndex: idx,
    at: ageRow.reachAt,
    stock: { ...st.stock },
    villagers: { food: st.villagers.food, wood: st.villagers.wood, gold: st.villagers.gold, stone: st.villagers.stone },
  };
}

function snapshotFromCustom(
  source: CompareSlotSource,
  kind: 'current' | 'saved',
  label: string,
  res: CustomBuildPlanResult,
  versionMismatch = false,
  savedDataPatch?: string,
): CompareSlotSnapshot {
  const goal = res.goal as NormalizedCustomBuildGoal;
  const tl = res.timeline;
  const m = res.milestones;
  const targetAge = (goal.targetAge ?? 3) as 2 | 3 | 4;
  const targetSnap = tl ? stockAtAge(tl, targetAge) : null;
  const bottlenecks = tl ? tl.anomalies.filter((a) => (a.waitSec ?? a.to - a.from) >= 2).length : res.blockers.length;
  const mkt = m?.marketSummary;
  const landing = m?.landingVillagers ?? res.steadyState?.landingVillagers ?? { food: 0, wood: 0, gold: 0, stone: 0 };
  const marketStrategy = goal.market?.strategy ?? 'none';
  const mapId = goal.mapContext?.mapId ?? null;
  const mapLabel = formatMapEnvLabel(mapId, goal.mapContext?.tier ?? 'typical');
  const mapModel = mapId ? getMapPhysicalModel(mapId) : null;
  const mineReport =
    mapModel && tl?.mineralExtraction
      ? evaluateBuildMineDepletion({
          mapId: mapModel.mapId,
          mapName: mapModel.name,
          extraction: tl.mineralExtraction,
          allowExtrapolation: true,
          observationEndAt: res.trace?.observationEndAt ?? tl.steps.at(-1)?.doneAt ?? 0,
          landingMiners: landing,
          grossDrainPerVilPerMin: res.steadyState?.mineGrossDrainPerVilPerMin,
        })
      : null;

  return {
    source,
    kind,
    label,
    targetAge,
    feasible: res.status === 'feasible',
    versionMismatch,
    savedDataPatch,
    conditions: {
      civ: goal.civ,
      civZh: civZhOf(goal.civ),
      mapId,
      mapLabel,
      walkTiles: goal.simParams?.walkTiles ?? 4,
      naturalFood: `${goal.mapFood?.sheep ?? 8}羊 ${goal.mapFood?.boar ?? 2}猪 ${goal.mapFood?.berries ?? 6}浆果 + ${goal.mapFood?.deerCount ?? 0}鹿`,
      autoHouses: goal.simParams?.autoHouses ?? true,
      marketStrategy: MARKET_STRATEGY_ZH[marketStrategy],
    },
    mineReport,
    ages: { feudal: m?.feudalReach?.at ?? null, castle: m?.castleReach?.at ?? null, imperial: m?.imperialReach?.at ?? null },
    clickPops: { feudal: m?.feudalClick?.pop ?? null, castle: m?.castleClick?.pop ?? null, imperial: m?.imperialClick?.pop ?? null },
    milestones: {
      buildingStartAt: m?.milestonesStartedAt ?? null,
      buildingDoneAt: m?.milestonesCompletedAt ?? null,
      feudalLastUnitDoneAt: m?.feudalTransition?.lastUnitDoneAt ?? null,
      imperialFirstUnitDoneAt: targetAge === 4 ? (m?.fastImperial?.firstUnitDoneAt ?? null) : null,
    },
    tcIdleSec: tl?.tcIdleTotal ?? 0,
    bottleneckCount: bottlenecks,
    market: {
      enabled: marketStrategy !== 'none' || (mkt?.executedLots ?? 0) > 0,
      executedLots: mkt?.executedLots ?? 0,
      fee: mkt?.fee ?? null,
      netDelta: mkt?.netDelta ?? { food: 0, wood: 0, gold: 0, stone: 0 },
    },
    stockAtTarget: targetSnap
      ? { stepNumber: targetSnap.stepIndex + 1, pointLabel: `到${AGE_LABEL[targetAge]}约 ${mmss(targetSnap.at)}`, values: targetSnap.stock }
      : null,
    villagers: { basis: 'steady', basisLabel: '自定义稳态目标分民', split: { ...landing } },
  };
}

function buildUpgrades(ctx: PlannerContext): UpgradeData {
  return Object.fromEntries(ctx.core.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
}

function snapshotFromTemplate(ctx: PlannerContext, boId: string, civ: string): CompareSlotSnapshot | null {
  const bo = buildOrders.find((x) => x.id === boId);
  if (!bo) return null;
  const targetAge = (bo.target.age === 2 ? 2 : bo.target.age === 4 ? 4 : 3) as 2 | 3 | 4;
  const tl = simulateBuild(bo, civ, ctx.eco ?? ECO, buildUpgrades(ctx), { walkTiles: 4, autoHouses: true }, { includeAgeClickPop: true });
  const ageOf = (k: 'feudal' | 'castle' | 'imperial') => tl.ageUps.find((x) => x.age === k);
  const popOf = (k: 'feudal' | 'castle' | 'imperial'): PopSnapshot | null => {
    const row = ageOf(k);
    if (!row || row.clickVils === undefined || row.clickPop === undefined) return null;
    return { villagers: row.clickVils, military: Math.max(0, row.clickPop - row.clickVils), totalPop: row.clickPop };
  };
  const snap = stockAtAge(tl, targetAge);
  const fallbackStep = tl.steps.at(-1);
  const stepNum = (snap?.stepIndex ?? Math.max(0, tl.steps.length - 1)) + 1;
  const stepAt = snap?.at ?? fallbackStep?.doneAt ?? 0;
  const split = snap?.villagers ?? fallbackStep?.villagers ?? { food: 0, wood: 0, gold: 0, stone: 0 };
  const bottlenecks = tl.anomalies.filter((a) => (a.waitSec ?? a.to - a.from) >= 2).length;

  return {
    source: { kind: 'template', boId, civ },
    kind: 'template',
    label: `${bo.name.zh}（${civZhOf(civ)}）`,
    targetAge,
    feasible: !tl.anomalies.some((a) => a.type === 'timeout'),
    versionMismatch: false,
    conditions: {
      civ,
      civZh: civZhOf(civ),
      mapId: null,
      mapLabel: '通用标准陆图',
      walkTiles: 4,
      naturalFood: '社区模板默认流程',
      autoHouses: true,
      marketStrategy: '不使用市场',
    },
    mineReport: null,
    ages: { feudal: ageOf('feudal')?.reachAt ?? null, castle: ageOf('castle')?.reachAt ?? null, imperial: ageOf('imperial')?.reachAt ?? null },
    clickPops: { feudal: popOf('feudal'), castle: popOf('castle'), imperial: popOf('imperial') },
    milestones: { buildingStartAt: null, buildingDoneAt: null, feudalLastUnitDoneAt: null, imperialFirstUnitDoneAt: null },
    tcIdleSec: tl.tcIdleTotal,
    bottleneckCount: bottlenecks,
    market: { enabled: false, executedLots: 0, fee: null, netDelta: { food: 0, wood: 0, gold: 0, stone: 0 } },
    stockAtTarget: snap ? { stepNumber: stepNum, pointLabel: `第 ${stepNum} 步约 ${mmss(stepAt)}`, values: snap.stock } : null,
    villagers: {
      basis: 'template-step',
      basisLabel: `社区模板第 ${stepNum} 步（约 ${mmss(stepAt)}）实际分民`,
      split: { food: split.food, wood: split.wood, gold: split.gold, stone: split.stone },
    },
  };
}

export function resolveCompareSlot(input: {
  ctx: PlannerContext;
  source: CompareSlotSource;
  currentResult: CustomBuildPlanResult | null;
  currentLabel?: string;
  savedItems: readonly SavedCustomBuild[];
}): CompareSlotSnapshot | null {
  const { ctx, source, currentResult, currentLabel = '当前编辑方案', savedItems } = input;
  if (source.kind === 'current') {
    if (!currentResult) return null;
    return snapshotFromCustom(source, 'current', currentLabel, currentResult, false);
  }
  if (source.kind === 'saved') {
    const item = savedItems.find((x) => x.id === source.id);
    if (!item) return null;
    const goal =
      !item.goal.mapContext && item.mapEnv
        ? { ...item.goal, mapContext: { mapId: item.mapEnv.mapId, tier: item.mapEnv.tier } }
        : item.goal;
    const result = planCustomBuild({ core: ctx.core, trees: ctx.trees, eco: ctx.eco ?? ECO }, goal);
    const mismatch = isSavedBuildVersionMismatch(item, MODEL_VERSION, currentDataPatchLabel());
    return snapshotFromCustom(source, 'saved', item.name, result, mismatch, item.savedDataPatch);
  }
  return snapshotFromTemplate(ctx, source.boId, source.civ);
}

function marketSummaryText(m: CompareSlotSnapshot['market']): string {
  if (!m.enabled && m.executedLots === 0) return '未交易';
  const feeText = m.fee !== null ? `费率 ${Math.round(m.fee * 100)}%` : '';
  const deltas = RES4.filter((r) => m.netDelta[r] !== 0)
    .map((r) => `${m.netDelta[r] > 0 ? `+${m.netDelta[r]}` : m.netDelta[r]} ${RES_ZH[r]}`)
    .join(' / ');
  return [`${m.executedLots} 手`, feeText, deltas].filter(Boolean).join(' · ');
}

const fmtMineCell = (ev: MineResourceEvaluation | undefined, unit: '金' | '石'): string => {
  if (!ev) return '不适用（无墙内上限）';
  if (ev.status === 'insufficient_evidence' || ev.cap === null || ev.ratio === null) return '证据不足';
  return `${Math.round(ev.minedGross).toLocaleString('en-US')} / ${Math.round(ev.cap).toLocaleString('en-US')} ${unit}（${(ev.ratio * 100).toFixed(1)}%）`;
};
const fmtMineInflection = (report: BuildMineDepletionReport | null): string => {
  if (!report) return '不适用（无墙内上限）';
  const parts: string[] = [];
  for (const [label, ev] of [['金', report.gold], ['石', report.stone]] as const) {
    if (ev.status === 'depleted') parts.push(`${label}矿${ev.depletedAt !== null ? `约 ${mmss(ev.depletedAt)} ` : ''}触顶`);
    else if (ev.extrapolation?.kind === 'depletes_within_60m') parts.push(`${label}矿约 ${mmss(ev.extrapolation.estimatedDepletedAt)} 外推耗尽`);
    else if (ev.status === 'approaching') parts.push(`${label}矿接近上限`);
  }
  return parts.length ? parts.join(' · ') : '60 分钟内未触顶';
};

export function compareBuilds(slotA: CompareSlotSnapshot, slotB: CompareSlotSnapshot): BuildComparisonReport {
  const conditionDiffs: string[] = [];
  if (slotA.conditions.mapLabel !== slotB.conditions.mapLabel)
    conditionDiffs.push(`地图环境（${slotA.conditions.mapLabel} vs ${slotB.conditions.mapLabel}）`);
  if (slotA.conditions.civ !== slotB.conditions.civ) conditionDiffs.push(`文明不同（${slotA.conditions.civZh} / ${slotB.conditions.civZh}）`);
  if (slotA.conditions.walkTiles !== slotB.conditions.walkTiles)
    conditionDiffs.push(`走距不同（${slotA.conditions.walkTiles} 格 / ${slotB.conditions.walkTiles} 格）`);
  if (slotA.conditions.naturalFood !== slotB.conditions.naturalFood) conditionDiffs.push('自然食物/模板口径不同');
  if (slotA.conditions.autoHouses !== slotB.conditions.autoHouses) conditionDiffs.push('自动补房设置不同');
  if (slotA.conditions.marketStrategy !== slotB.conditions.marketStrategy)
    conditionDiffs.push(`市场策略不同（${slotA.conditions.marketStrategy} / ${slotB.conditions.marketStrategy}）`);

  const fDiff = formatTimeDiff(slotA.ages.feudal, slotB.ages.feudal);
  const cDiff = formatTimeDiff(slotA.ages.castle, slotB.ages.castle);
  const iDiff = formatTimeDiff(slotA.ages.imperial, slotB.ages.imperial);
  const primaryAgeDiff = iDiff.text !== '—' ? iDiff : cDiff.text !== '—' ? cDiff : fDiff;

  const fPopDiff = formatCountDiff(slotA.clickPops.feudal?.villagers ?? null, slotB.clickPops.feudal?.villagers ?? null, '民');
  const cPopDiff = formatCountDiff(slotA.clickPops.castle?.villagers ?? null, slotB.clickPops.castle?.villagers ?? null, '民');
  const iPopDiff = formatCountDiff(slotA.clickPops.imperial?.villagers ?? null, slotB.clickPops.imperial?.villagers ?? null, '民');
  const primaryPopDiff = iPopDiff.text !== '—' ? iPopDiff : cPopDiff.text !== '—' ? cPopDiff : fPopDiff;

  const bStartDiff = formatTimeDiff(slotA.milestones.buildingStartAt, slotB.milestones.buildingStartAt);
  const bDoneDiff = formatTimeDiff(slotA.milestones.buildingDoneAt, slotB.milestones.buildingDoneAt);
  const ftDiff = formatTimeDiff(slotA.milestones.feudalLastUnitDoneAt, slotB.milestones.feudalLastUnitDoneAt);
  const impUnitDiff = formatTimeDiff(slotA.milestones.imperialFirstUnitDoneAt, slotB.milestones.imperialFirstUnitDoneAt);
  const primaryMileDiff = impUnitDiff.text !== '—' ? impUnitDiff : bDoneDiff.text !== '—' ? bDoneDiff : ftDiff;

  const idleDiff = formatIdleDiff(slotA.tcIdleSec, slotB.tcIdleSec);
  const bottleneckDiff = formatCountDiff(slotA.bottleneckCount, slotB.bottleneckCount, '处', true);

  const mktLotsDiff =
    slotA.market.executedLots === 0 && slotB.market.executedLots === 0
      ? { text: '均未交易', tone: 'neutral' as const }
      : formatCountDiff(slotA.market.executedLots, slotB.market.executedLots, '手');
  const mktGoldDiff =
    slotA.market.executedLots === 0 && slotB.market.executedLots === 0
      ? '—'
      : `B ${slotB.market.netDelta.gold - slotA.market.netDelta.gold >= 0 ? '+' : ''}${slotB.market.netDelta.gold - slotA.market.netDelta.gold} 金`;

  const stockRows: CompareMetricRow[] = RES4.map((r) => {
    const aVal = slotA.stockAtTarget?.values[r] ?? null;
    const bVal = slotB.stockAtTarget?.values[r] ?? null;
    const d = aVal !== null && bVal !== null ? Math.round(bVal - aVal) : null;
    return {
      id: `stock-${r}`,
      label: `${RES_ZH[r]}库存`,
      valueA: aVal === null ? '未达到' : `${Math.round(aVal)} ${RES_ZH[r]}`,
      valueB: bVal === null ? '未达到' : `${Math.round(bVal)} ${RES_ZH[r]}`,
      diff: d === null ? '—' : d === 0 ? '持平' : `B ${d > 0 ? `+${d}` : d} ${RES_ZH[r]}`,
      tone: 'neutral',
    };
  });
  const stockPointNote = `A 取值：${slotA.stockAtTarget?.pointLabel ?? '未达到'}；B 取值：${slotB.stockAtTarget?.pointLabel ?? '未达到'}`;

  const basisMismatch = slotA.villagers.basis !== slotB.villagers.basis;
  const bothTemplates = slotA.villagers.basis === 'template-step' && slotB.villagers.basis === 'template-step';
  const vilRows: CompareMetricRow[] = basisMismatch
    ? [
        {
          id: 'vil-basis-a',
          label: `方案 A · ${slotA.villagers.basisLabel}`,
          valueA: fmtSplit(slotA.villagers.split),
          valueB: '不适用',
          diff: '口径不同不硬减',
          tone: 'neutral',
        },
        {
          id: 'vil-basis-b',
          label: `方案 B · ${slotB.villagers.basisLabel}`,
          valueA: '不适用',
          valueB: fmtSplit(slotB.villagers.split),
          diff: '口径不同不硬减',
          tone: 'neutral',
        },
      ]
    : RES4.map((r) => {
        const d = slotB.villagers.split[r] - slotA.villagers.split[r];
        return {
          id: `vil-${r}`,
          label: `${RES_ZH[r]}${bothTemplates ? '实际分民' : '稳态分民'}`,
          valueA: `${slotA.villagers.split[r]} 人`,
          valueB: `${slotB.villagers.split[r]} 人`,
          diff: d === 0 ? '持平' : `B ${d > 0 ? `+${d}` : d} 人`,
          tone: 'neutral',
        };
      });

  const mkRow = (id: string, label: string, valueA: string, valueB: string, d: { text: string; tone: CompareTone }): CompareMetricRow => ({
    id,
    label,
    valueA,
    valueB,
    diff: d.text,
    tone: d.tone,
  });

  const mineCapGroup: CompareMetricGroup | null =
    slotA.conditions.mapId !== null || slotB.conditions.mapId !== null
      ? {
          id: 'mineCap',
          title: '墙内安全矿上限核对',
          summaryDiff: slotA.mineReport && slotB.mineReport ? '双侧均含墙内上限' : '单侧无墙内上限',
          summaryTone:
            slotA.mineReport?.gold.status === 'depleted' ||
            slotA.mineReport?.stone.status === 'depleted' ||
            slotB.mineReport?.gold.status === 'depleted' ||
            slotB.mineReport?.stone.status === 'depleted'
              ? 'warn'
              : 'neutral',
          basisNote: '按 RMS 名义毛量估算，仅统计村民矿源毛实采，不含初始库存/市场/副产金/赠资。',
          rows: [
            mkRow('mine-gold', '墙内黄金实采', fmtMineCell(slotA.mineReport?.gold, '金'), fmtMineCell(slotB.mineReport?.gold, '金'),
              slotA.mineReport && slotB.mineReport ? formatCountDiff(slotA.mineReport.gold.minedGross, slotB.mineReport.gold.minedGross, '金') : { text: '单侧无上限', tone: 'neutral' }),
            mkRow('mine-stone', '墙内石料实采', fmtMineCell(slotA.mineReport?.stone, '石'), fmtMineCell(slotB.mineReport?.stone, '石'),
              slotA.mineReport && slotB.mineReport ? formatCountDiff(slotA.mineReport.stone.minedGross, slotB.mineReport.stone.minedGross, '石') : { text: '单侧无上限', tone: 'neutral' }),
            mkRow('mine-turn', '触顶与外推拐点', fmtMineInflection(slotA.mineReport), fmtMineInflection(slotB.mineReport), { text: '按各图上限独立判定', tone: 'neutral' }),
          ],
        }
      : null;

  const groups: CompareMetricGroup[] = [
    ...(mineCapGroup ? [mineCapGroup] : []),
    {
      id: 'ages',
      title: '1. 各时代到达时间',
      summaryDiff: primaryAgeDiff.text,
      summaryTone: primaryAgeDiff.tone,
      rows: [
        mkRow('age-2', '到达封建', fmtTime(slotA.ages.feudal), fmtTime(slotB.ages.feudal), fDiff),
        mkRow('age-3', '到达城堡', fmtTime(slotA.ages.castle), fmtTime(slotB.ages.castle), cDiff),
        mkRow('age-4', '到达帝王', fmtTime(slotA.ages.imperial), fmtTime(slotB.ages.imperial), iDiff),
      ],
    },
    {
      id: 'clickPop',
      title: '2. 点时代人口',
      summaryDiff: primaryPopDiff.text,
      summaryTone: 'neutral',
      rows: [
        mkRow('pop-2', '点封建人口', fmtPop(slotA.clickPops.feudal), fmtPop(slotB.clickPops.feudal), { text: fPopDiff.text, tone: 'neutral' }),
        mkRow('pop-3', '点城堡人口', fmtPop(slotA.clickPops.castle), fmtPop(slotB.clickPops.castle), { text: cPopDiff.text, tone: 'neutral' }),
        mkRow('pop-4', '点帝王人口', fmtPop(slotA.clickPops.imperial), fmtPop(slotB.clickPops.imperial), { text: iPopDiff.text, tone: 'neutral' }),
      ],
    },
    {
      id: 'milestones',
      title: '3. 落地与军事里程碑',
      summaryDiff: primaryMileDiff.text,
      summaryTone: primaryMileDiff.tone,
      rows: [
        mkRow('m-start', '目标建筑开工', fmtTime(slotA.milestones.buildingStartAt, '不适用'), fmtTime(slotB.milestones.buildingStartAt, '不适用'), bStartDiff),
        mkRow('m-done', '目标建筑完工', fmtTime(slotA.milestones.buildingDoneAt, '不适用'), fmtTime(slotB.milestones.buildingDoneAt, '不适用'), bDoneDiff),
        mkRow(
          'm-ft',
          '封建末兵出营',
          fmtTime(slotA.milestones.feudalLastUnitDoneAt, '不适用'),
          fmtTime(slotB.milestones.feudalLastUnitDoneAt, '不适用'),
          ftDiff,
        ),
        mkRow(
          'm-imp',
          '直帝首兵出营',
          fmtTime(slotA.milestones.imperialFirstUnitDoneAt, '不适用'),
          fmtTime(slotB.milestones.imperialFirstUnitDoneAt, '不适用'),
          impUnitDiff,
        ),
      ],
    },
    {
      id: 'idle',
      title: '4. TC 闲置与卡点',
      summaryDiff: idleDiff.text,
      summaryTone: idleDiff.tone,
      rows: [
        mkRow('idle-sec', '城镇中心总闲置', `约 ${mmss(slotA.tcIdleSec)}`, `约 ${mmss(slotB.tcIdleSec)}`, idleDiff),
        mkRow('idle-cnt', '流程卡点数', `${slotA.bottleneckCount} 处`, `${slotB.bottleneckCount} 处`, bottleneckDiff),
      ],
    },
    {
      id: 'market',
      title: '5. 市场交易摘要',
      summaryDiff: mktLotsDiff.text,
      summaryTone: 'neutral',
      rows: [mkRow('mkt-sum', '已成交与净变动', marketSummaryText(slotA.market), marketSummaryText(slotB.market), { text: mktGoldDiff, tone: 'neutral' })],
    },
    {
      id: 'stock',
      title: '6. 到达目标时代四资源库存',
      summaryDiff: slotA.stockAtTarget && slotB.stockAtTarget ? '已按节点取值' : '—',
      summaryTone: 'neutral',
      basisNote: stockPointNote,
      rows: [
        mkRow(
          'stock-summary',
          '总览',
          slotA.stockAtTarget ? `${slotA.stockAtTarget.pointLabel} · ${fmtStock(slotA.stockAtTarget.values)}` : '未达到',
          slotB.stockAtTarget ? `${slotB.stockAtTarget.pointLabel} · ${fmtStock(slotB.stockAtTarget.values)}` : '未达到',
          { text: '客观数值差见下', tone: 'neutral' },
        ),
        ...stockRows,
      ],
    },
    {
      id: 'villagers',
      title: '7. 落地分民配比',
      summaryDiff: basisMismatch ? '口径不同不硬减' : bothTemplates ? '双模板实际分民' : '同口径稳态对比',
      summaryTone: 'neutral',
      basisMismatch,
      basisNote: basisMismatch
        ? '自定义方案展示稳态目标分民，社区模板展示到达目标时代对应步骤的实际分民，两口径独立分列不硬减。'
        : bothTemplates
          ? `A 取值：${slotA.villagers.basisLabel}；B 取值：${slotB.villagers.basisLabel}（食/木/金/石）。`
          : `两套方案均为${slotA.villagers.basisLabel}（食/木/金/石）。`,
      rows: vilRows,
    },
  ];

  return {
    slotA,
    slotB,
    hasConditionDiff: conditionDiffs.length > 0,
    conditionDiffs,
    groups,
  };
}
