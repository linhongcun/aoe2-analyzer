import { clampBonusDamageResistance, formatBdrPercent, formatBdrSigned, hasIgnoreArmor } from '../../../domain/damageCore';
import { formatHp } from '../../../domain/hpFormat';
import { AGE_ZH } from '../../../domain/ratings';
import { ARMY_RES, roundArmyCost } from '../../../domain/researchCostMath';
import type { SimEffectiveCostView } from '../../../domain/simEffectiveCost';
import type { SimResearchSummary } from '../../../domain/simResearchCost';
import type { Cost, NumStat, StatSet, Tech, Unit } from '../../../domain/types';
import type { UnitPortraitDpsView } from '../../../domain/unitPortrait';
import { BONUS_EPS, fmtBonusNum } from '../../../shared/utils/simFormat';

export type SimStepAction = { kind: 'toggle'; techId: number } | { kind: 'preset'; scope: 'all' | 'clear' | number };

export interface SimComparableSnapshot {
  unit: Unit;
  civ: string;
  age: number;
  sel: ReadonlySet<number>;
  base: StatSet;
  cur: StatSet;
  dps: UnitPortraitDpsView;
  effectiveCost: SimEffectiveCostView | undefined;
  researchSummary: SimResearchSummary;
}

export interface SimStatChangeItem {
  id: string;
  label: string;
  summaryText: string;
  jumpTargetId: string;
}

export interface SimStepDiffView {
  actionLabel: string;
  ageTransitionLabel: string | null;
  headline: string;
  primaryJumpId: string;
  primaryJumpLabel: '查看变动项' | '核对账单';
  extraCount: number;
  items: readonly SimStatChangeItem[];
  costDiffText: string;
  timeDiffText: string;
  addedNames: readonly string[];
  removedNames: readonly string[];
  hasChanges: boolean;
  announceText: string;
}

const EPS = 1e-9;
const MINUS = '\u2212';
const RES_SHORT: Record<string, string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };

function fmtTrim(v: number): string {
  const rounded = Math.round(v * 100) / 100;
  if (Math.abs(rounded) < EPS || Object.is(rounded, -0)) return '0';
  return rounded.toFixed(2).replace(/\.?0+$/, '');
}

function fmtSigned(delta: number, formatter: (abs: number) => string): string {
  if (Math.abs(delta) <= EPS) return '0';
  return `${delta > 0 ? '+' : MINUS}${formatter(Math.abs(delta))}`;
}

function fmtPlainCost(cost: Cost): string {
  const parts = ARMY_RES.filter((r) => (cost[r] ?? 0) > EPS).map((r) => `${fmtTrim(cost[r] ?? 0)} ${RES_SHORT[r] ?? r}`);
  return parts.length ? parts.join(' · ') : '0 资源';
}

function fmtSignedStat(stat: NumStat, value: number): string {
  if (stat === 'hp') return formatHp(value);
  if (stat === 'spd' || stat === 'rof') return value.toFixed(2);
  if (stat === 'acc') return `${Math.round(value)}`;
  return fmtTrim(value);
}

interface StatMeta {
  key: NumStat;
  label: string;
  unit: string;
  deltaUnit?: string;
}

const DIFF_STAT_ORDER: readonly StatMeta[] = [
  { key: 'atk', label: '攻击', unit: ' 点' },
  { key: 'hp', label: '生命', unit: ' 点' },
  { key: 'ma', label: '近战护甲', unit: '' },
  { key: 'pa', label: '穿刺护甲', unit: '' },
  { key: 'rng', label: '射程', unit: ' 格' },
  { key: 'spd', label: '移速', unit: ' 格/秒' },
  { key: 'los', label: '视野', unit: ' 格' },
  { key: 'rof', label: '攻击间隔', unit: ' 秒' },
  { key: 'acc', label: '准确度', unit: '%', deltaUnit: ' 百分点' },
];

function formatStatChange(meta: StatMeta, prev: StatSet, cur: StatSet, base: StatSet): SimStatChangeItem | null {
  const before = prev[meta.key];
  const after = cur[meta.key];
  const stepDelta = after - before;
  if (Math.abs(stepDelta) <= EPS) return null;

  const baseDelta = after - base[meta.key];
  const fmtAbs = (abs: number) => fmtSignedStat(meta.key, abs);
  const beforeStr = meta.key === 'acc' ? `${Math.round(before)}%` : fmtSignedStat(meta.key, before);
  const afterStr = meta.key === 'acc' ? `${Math.round(after)}%` : fmtSignedStat(meta.key, after);
  const unitSuffix = meta.key === 'acc' ? '' : meta.unit;
  const deltaSuffix = meta.deltaUnit ?? '';
  const stepStr = `${fmtSigned(stepDelta, fmtAbs)}${deltaSuffix}`;
  const baseStr = Math.abs(baseDelta) <= EPS ? '0' : `${fmtSigned(baseDelta, fmtAbs)}${deltaSuffix}`;

  return {
    id: `stat-${meta.key}`,
    label: meta.label,
    summaryText: `${meta.label} ${beforeStr} 至 ${afterStr}${unitSuffix}（本次 ${stepStr}，较基础 ${baseStr}）`,
    jumpTargetId: `sim-row-${meta.key}`,
  };
}

function buildActionHeader(
  prev: SimComparableSnapshot,
  next: SimComparableSnapshot,
  action: SimStepAction,
  techById: Record<number, Tech>,
): { actionLabel: string; ageTransitionLabel: string | null; addedNames: string[]; removedNames: string[] } {
  const addedIds = [...next.sel].filter((id) => !prev.sel.has(id));
  const removedIds = [...prev.sel].filter((id) => !next.sel.has(id));
  const addedNames = addedIds.map((id) => techById[id]?.zh ?? String(id));
  const removedNames = removedIds.map((id) => techById[id]?.zh ?? String(id));

  let actionLabel: string;
  if (action.kind === 'toggle') {
    const clickedName = techById[action.techId]?.zh ?? String(action.techId);
    const turnedOn = next.sel.has(action.techId) && !prev.sel.has(action.techId);
    if (turnedOn) {
      const extraAdded = addedIds.filter((id) => id !== action.techId).map((id) => techById[id]?.zh ?? String(id));
      actionLabel = extraAdded.length > 0 ? `勾选${clickedName}，同选${extraAdded.join('、')}` : `勾选${clickedName}`;
    } else {
      const extraRemoved = removedIds.filter((id) => id !== action.techId).map((id) => techById[id]?.zh ?? String(id));
      actionLabel = extraRemoved.length > 0 ? `撤掉${clickedName}，联撤${extraRemoved.join('、')}` : `撤掉${clickedName}`;
    }
  } else if (action.scope === 'clear') {
    actionLabel = '清空';
  } else if (action.scope === 'all' || action.scope === 4) {
    actionLabel = '帝王满科技';
  } else {
    actionLabel = `${AGE_ZH[action.scope]?.slice(0, 2) ?? ''}预设`;
  }

  const ageTransitionLabel = next.age !== prev.age ? `${AGE_ZH[prev.age]?.slice(0, 2) ?? ''} 至 ${AGE_ZH[next.age]?.slice(0, 2) ?? ''}，整套重算` : null;

  return { actionLabel, ageTransitionLabel, addedNames, removedNames };
}

function formatCostDiff(prevSummary: SimResearchSummary, nextSummary: SimResearchSummary): string {
  if (prevSummary.unverifiedCount > 0 || nextSummary.unverifiedCount > 0) {
    return '费用未核全，不比较总额';
  }
  const parts: string[] = [];
  for (const r of ARMY_RES) {
    const before = prevSummary.cost[r] ?? 0;
    const after = nextSummary.cost[r] ?? 0;
    const delta = roundArmyCost(after - before);
    if (Math.abs(delta) <= EPS) continue;
    parts.push(`${delta > 0 ? '+' : MINUS}${fmtTrim(Math.abs(delta))} ${RES_SHORT[r] ?? r}`);
  }
  if (!parts.length) return '实付不变';
  return `实付 ${parts.join(' · ')}`;
}

function formatTimeDiff(prevTime: number, nextTime: number): string {
  const delta = nextTime - prevTime;
  if (delta === 0) return '目录时长不变';
  return `目录时长 ${delta > 0 ? '+' : MINUS}${Math.abs(delta)} 秒`;
}

/** Compare two comparable snapshots of the same unit form and civ from raw values before formatting. */
export function buildSimStepDiff(
  prev: SimComparableSnapshot,
  next: SimComparableSnapshot,
  action: SimStepAction,
  techById: Record<number, Tech>,
): SimStepDiffView | null {
  if (prev.civ !== next.civ || prev.unit.id !== next.unit.id) return null;

  const { actionLabel, ageTransitionLabel, addedNames, removedNames } = buildActionHeader(prev, next, action, techById);
  const items: SimStatChangeItem[] = [];

  for (const meta of DIFF_STAT_ORDER) {
    const item = formatStatChange(meta, prev.cur, next.cur, next.base);
    if (item) items.push(item);
  }

  const prevIgnore = hasIgnoreArmor(prev.cur.ca);
  const nextIgnore = hasIgnoreArmor(next.cur.ca);
  if (prevIgnore !== nextIgnore) {
    items.push({
      id: 'stat-ignore-armor',
      label: '无视护甲',
      summaryText: `无视护甲 ${prevIgnore ? '是' : '否'} 至 ${nextIgnore ? '是' : '否'}`,
      jumpTargetId: 'sim-row-ignore-armor',
    });
  }

  const prevBdr = clampBonusDamageResistance(prev.cur.bdr);
  const nextBdr = clampBonusDamageResistance(next.cur.bdr);
  if (Math.abs(nextBdr - prevBdr) > EPS) {
    const diff = nextBdr - prevBdr;
    items.push({
      id: 'stat-bdr',
      label: '额外伤害减免',
      summaryText: `额外伤害减免 ${formatBdrSigned(prevBdr)} 至 ${formatBdrSigned(nextBdr)}（本次 ${diff > 0 ? MINUS : '+'}${formatBdrPercent(Math.abs(diff))}）`,
      jumpTargetId: 'sim-row-bdr',
    });
  }

  const prevRegen = prev.cur.regenPerMin ?? 0;
  const nextRegen = next.cur.regenPerMin ?? 0;
  if (Math.abs(nextRegen - prevRegen) > EPS) {
    const diff = nextRegen - prevRegen;
    const baseDiff = nextRegen - (next.base.regenPerMin ?? 0);
    items.push({
      id: 'stat-regen',
      label: '生命回复',
      summaryText: `生命回复 ${fmtTrim(prevRegen)} 至 ${fmtTrim(nextRegen)} HP/分（本次 ${fmtSigned(diff, fmtTrim)}，较基础 ${fmtSigned(baseDiff, fmtTrim)}）`,
      jumpTargetId: 'sim-row-regen',
    });
  }

  if (prev.effectiveCost && next.effectiveCost) {
    const costChanged = ARMY_RES.some((r) => Math.abs((next.effectiveCost!.cost[r] ?? 0) - (prev.effectiveCost!.cost[r] ?? 0)) > EPS);
    if (costChanged) {
      const label = (next.effectiveCost.trainCount ?? 1) > 1 ? '每对训练价' : '单兵训练价';
      items.push({
        id: 'effective-cost',
        label,
        summaryText: `${label} ${fmtPlainCost(prev.effectiveCost.cost)} 至 ${fmtPlainCost(next.effectiveCost.cost)}`,
        jumpTargetId: 'sim-effective-cost',
      });
    }
  }

  const bonusKeys = [...new Set([...Object.keys(prev.cur.bonus), ...Object.keys(next.cur.bonus)])];
  for (const key of bonusKeys) {
    const before = prev.cur.bonus[key] ?? 0;
    const after = next.cur.bonus[key] ?? 0;
    if (Math.abs(after - before) <= BONUS_EPS) continue;
    const baseVal = next.base.bonus[key] ?? 0;
    items.push({
      id: `bonus-${key}`,
      label: `对 ${key}`,
      summaryText: `对 ${key} 攻击加成 ${fmtBonusNum(before)} 至 ${fmtBonusNum(after)}（本次 ${fmtSigned(after - before, fmtBonusNum)}，较基础 ${fmtSigned(after - baseVal, fmtBonusNum)}）`,
      jumpTargetId: 'sim-bonus-section',
    });
  }

  const armcKeys = [...new Set([...Object.keys(prev.cur.armc), ...Object.keys(next.cur.armc)])].filter((k) => !/^类别\d+$/.test(k));
  for (const key of armcKeys) {
    const before = prev.cur.armc[key] ?? 0;
    const after = next.cur.armc[key] ?? 0;
    if (Math.abs(after - before) <= BONUS_EPS) continue;
    items.push({
      id: `armc-${key}`,
      label: `${key}护甲`,
      summaryText: `${key}护甲类 ${fmtBonusNum(before)} 至 ${fmtBonusNum(after)}（本次 ${fmtSigned(after - before, fmtBonusNum)}）`,
      jumpTargetId: 'sim-armor-section',
    });
  }

  if (prev.dps.applicable && next.dps.applicable && prev.dps.value !== null && next.dps.value !== null) {
    const dpsDelta = next.dps.value - prev.dps.value;
    if (Math.abs(dpsDelta) > 0.005) {
      items.push({
        id: 'stat-dps',
        label: '裸 DPS',
        summaryText: `裸 DPS ${prev.dps.valueText} 至 ${next.dps.valueText}`,
        jumpTargetId: 'sim-row-dps',
      });
    }
  }

  const costDiffText = formatCostDiff(prev.researchSummary, next.researchSummary);
  const timeDiffText = formatTimeDiff(prev.researchSummary.time, next.researchSummary.time);

  const hasUndecoded = Boolean(next.effectiveCost?.undecodedTechNames.length);
  const hasChanges = items.length > 0;
  const headline = hasChanges ? items[0]!.summaryText : hasUndecoded ? '含未解码效果，已模拟部分未变' : '已模拟属性与训练价未变';
  const primaryJumpId = hasChanges ? items[0]!.jumpTargetId : 'sim-research-bill';
  const primaryJumpLabel: '查看变动项' | '核对账单' = hasChanges ? '查看变动项' : '核对账单';
  const extraCount = Math.max(0, items.length - 1);

  const announceParts = [
    `本次差额：${actionLabel}`,
    ageTransitionLabel,
    headline,
    extraCount > 0 ? `另有 ${extraCount} 项变化` : null,
    costDiffText,
    timeDiffText,
  ].filter(Boolean);

  return {
    actionLabel,
    ageTransitionLabel,
    headline,
    primaryJumpId,
    primaryJumpLabel,
    extraCount,
    items,
    costDiffText,
    timeDiffText,
    addedNames,
    removedNames,
    hasChanges,
    announceText: `${announceParts.join('，')}。`,
  };
}
