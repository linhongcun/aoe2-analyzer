/**
 * 「复制为文字」纯序列化：整份已求解方案的确定性中文清单。
 * 输出只依赖传入实算事实，不读阅读页签、筛选器或当前暂停时刻。
 */
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';

export interface OpeningTextFacts {
  readonly civZh: string;
  readonly targetZh: string;
  readonly openingTitle: string;
  readonly mapLabel: string;
  readonly resultStatus?: 'feasible' | 'infeasible' | 'no_legal_action' | 'invalid_goal';
  readonly clickAgeAtSec: number | null;
  readonly reachAgeAtSec: number | null;
  readonly firstUnitAtSec: number | null;
  readonly firstUnitZh: string | null;
  readonly hasMilitaryLine?: boolean;
  readonly effectiveEndSec: number;
  readonly endAllocation: readonly [number, number, number, number] | null;
  readonly endVillagers: number | null;
  readonly endNonGatherers?: number;
  readonly combatArmyDone: number;
  readonly lastUnitAtSec: number | null;
  readonly bottleneck: {
    readonly label: string;
    readonly type?: string;
    readonly fromSec?: number | null;
    readonly totalSec: number | null;
    readonly stepNo: number | null;
  } | null;
  readonly isHunsNoHouse: boolean;
  readonly hasHorizonExtension: boolean;
  readonly patchBuild: string | number;
  readonly timePrecisionByStep?: Readonly<Record<number, 'exact' | 'approx' | undefined>>;
  readonly steps: readonly SandboxOrderedStepItem[];
}

const AGE_HEADING: Readonly<Record<number, string>> = { 1: '黑暗时代', 2: '封建时代', 3: '城堡时代', 4: '帝王时代' };
const fmt = formatSandboxClock;

function bottleneckText(b: OpeningTextFacts['bottleneck'], resultStatus: OpeningTextFacts['resultStatus']): string {
  const isInfeasible = resultStatus !== undefined && resultStatus !== 'feasible';
  if (!b) return isInfeasible ? '未通过门槛，仅供排查' : '全程无等待卡点';
  const parts = [`${isInfeasible ? '排查' : '主卡点'} · ${b.label}`];
  if (b.type === 'pop_block' && b.fromSec !== undefined && b.fromSec !== null && Number.isFinite(b.fromSec)) {
    parts.push(`等待起点约 ${formatMinutesSeconds(b.fromSec)} 起`);
  } else if (b.type === 'timeout' && b.fromSec !== undefined && b.fromSec !== null && Number.isFinite(b.fromSec)) {
    parts.push(`超时起点约 ${formatMinutesSeconds(b.fromSec)} 起`);
  } else if (b.totalSec !== null && Number.isFinite(b.totalSec) && b.totalSec > 0) {
    parts.push(`全程累计约 ${formatMinutesSeconds(b.totalSec)}`);
  }
  if (b.stepNo !== null) parts.push(`首次 · 第 ${b.stepNo} 步`);
  return parts.join(' · ');
}

function formatMinutesSeconds(sec: number): string {
  const whole = Math.max(0, Math.floor(sec + 1e-6));
  const minutes = Math.floor(whole / 60);
  const seconds = whole % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function allocationText(values: readonly number[]): string {
  return values.map((n) => String(Math.max(0, Math.round(n)))).join('/');
}

function stepLine(item: SandboxOrderedStepItem, facts: OpeningTextFacts): string {
  const precision = item.timePrecision ?? (facts.timePrecisionByStep?.[item.stepIndex] === 'approx' ? 'approx' : 'exact_0_1s');
  const approx = precision === 'approx' ? '约 ' : '';
  const outOfWindow = item.startAtSec > facts.effectiveEndSec + 1e-6 ? '（观察期外）' : '';
  return `${item.displayStepNo}. [${approx}${fmt(item.startAtSec)}] ${item.noteZh}（${allocationText([
    item.stepVillagers.food,
    item.stepVillagers.wood,
    item.stepVillagers.gold,
    item.stepVillagers.stone,
  ])}）${outOfWindow}`;
}

export function serializeOpeningPlan(facts: OpeningTextFacts): string {
  const lines: string[] = [];
  lines.push(`${facts.civZh} · ${facts.targetZh} · ${facts.openingTitle} · ${facts.mapLabel}`);
  const nonGatherers = Math.max(0, Math.round(facts.endNonGatherers ?? 0));
  const thirdMetric =
    facts.hasMilitaryLine === false
      ? facts.endVillagers === null
        ? '方案末村民 未取得'
        : `方案末村民 ${Math.round(facts.endVillagers)} 人${nonGatherers > 0 ? `（${nonGatherers} 人未采集）` : ''}`
      : facts.firstUnitAtSec === null
        ? '首批出兵 未成可战兵'
        : `首批出兵 ${fmt(facts.firstUnitAtSec)}${facts.firstUnitZh ? ` ${facts.firstUnitZh}` : ''}`;
  lines.push(
    [
      `点击${facts.targetZh} ${facts.clickAgeAtSec === null ? '未点击' : fmt(facts.clickAgeAtSec)}`,
      `到达${facts.targetZh} ${facts.reachAgeAtSec === null ? '观察期未到达' : fmt(facts.reachAgeAtSec)}`,
      thirdMetric,
      `终点 ${fmt(facts.effectiveEndSec)}`,
      facts.endAllocation === null ? '末期分配 未取得' : `末期分配 ${allocationText(facts.endAllocation)}`,
      bottleneckText(facts.bottleneck, facts.resultStatus),
    ].join(' · '),
  );
  lines.push('分民顺序为食物 / 木材 / 黄金 / 石料。');
  if (facts.isHunsNoHouse) lines.push('匈奴无需造房。');
  lines.push('');

  let lastAge: number | null = null;
  for (const item of facts.steps) {
    if (item.startAge !== lastAge) {
      if (lastAge !== null) lines.push('');
      lines.push(AGE_HEADING[item.startAge] ?? '黑暗时代');
      lastAge = item.startAge;
    }
    lines.push(stepLine(item, facts));
  }

  if (facts.hasHorizonExtension) {
    lines.push('');
    const extension = [
      `延展至 ${fmt(facts.effectiveEndSec)}`,
      facts.endVillagers === null ? '村民 未取得' : `村民 ${Math.round(facts.endVillagers)} 人`,
      `已成军 ${Math.round(facts.combatArmyDone)}`,
    ];
    if (facts.lastUnitAtSec !== null) extension.push(`末兵 ${fmt(facts.lastUnitAtSec)}`);
    lines.push(extension.join(' · '));
  }

  lines.push('');
  lines.push(`AoE2 DE ${facts.patchBuild} · 确定性经济模拟，仅供方案分析与比较。`);
  return lines.join('\n');
}
