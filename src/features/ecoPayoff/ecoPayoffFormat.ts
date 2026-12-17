import type { EcoPayoffConfig, EcoPayoffResult, PayoffResource } from '../../domain/ecoPayoff';
import type { ProductionContext } from '../../domain/production';
import { fmtClock } from '../../domain/realCost';
import type { Tech } from '../../domain/types';

const ZERO_EPS = 1e-9;
const SMALL_EPS = 0.005;

const PARAM_LABEL_ZH: Record<string, string> = {
  civ: '文明',
  age: '时代',
  target: '待研究科技',
  known: '已有科技',
  distance: '木金石单程距离',
  minutes: '观察时长',
  food: '食物村民数',
  wood: '木材村民数',
  gold: '黄金村民数',
  stone: '石料村民数',
};

export function fmtFixed2(n: number): string {
  const clean = Math.abs(n) <= ZERO_EPS ? 0 : n;
  return clean.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtCompact(n: number): string {
  const clean = Math.abs(n) <= ZERO_EPS ? 0 : n;
  return clean.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

export function fmtExactSeconds(n: number): string {
  const clean = Math.abs(n) <= ZERO_EPS ? 0 : n;
  return Number(clean.toFixed(6)).toString();
}

export function formatEcoParseError(message: string): string {
  const dup = /^链接参数 ([a-z]+) 重复，请重置后重新配置。$/.exec(message);
  if (dup) return `链接参数「${PARAM_LABEL_ZH[dup[1]!] ?? dup[1]!}」重复。`;
  const nonInt = /^链接参数 ([a-z]+) 不是有效整数。$/.exec(message);
  if (nonInt) return `链接参数「${PARAM_LABEL_ZH[nonInt[1]!] ?? nonInt[1]!}」不是有效整数。`;
  return message;
}

export type PayoffWindowVerdict = 'ahead' | 'even' | 'behind' | 'incomplete-research' | 'zero-workers' | 'no-gain' | 'already' | 'free' | 'partial';

export interface PayoffWindowAnalysis {
  verdict: PayoffWindowVerdict;
  statusLabel: string;
  tone: 'good' | 'warn' | 'bad' | 'neutral';
  windowSeconds: number;
  netLabour: number;
  netText: string;
  netUnitless: boolean;
  researchIncomplete: boolean;
  zeroWorkers: boolean;
  noExtraGain: boolean;
  sameClockNote: string | null;
  exactBalanceNote: string | null;
}

export function analyzePayoffWindow(result: EcoPayoffResult, minutesRaw: string): PayoffWindowAnalysis {
  const parsedMin = Number(minutesRaw);
  const windowSeconds = Number.isFinite(parsedMin) && parsedMin > 0 ? parsedMin * 60 : 0;
  const totalWorkers = result.resources.reduce((sum, r) => sum + r.workers, 0);
  const netLabour = result.windowLabourGain - result.investment;

  if (result.state === 'free') {
    return {
      verdict: 'free',
      statusLabel: '自动免费',
      tone: 'good',
      windowSeconds,
      netLabour: 0,
      netText: '0.00 村民秒',
      netUnitless: false,
      researchIncomplete: false,
      zeroWorkers: totalWorkers === 0,
      noExtraGain: false,
      sameClockNote: null,
      exactBalanceNote: null,
    };
  }
  if (result.state === 'already') {
    return {
      verdict: 'already',
      statusLabel: '已研究',
      tone: 'good',
      windowSeconds,
      netLabour: 0,
      netText: '0.00 村民秒',
      netUnitless: false,
      researchIncomplete: false,
      zeroWorkers: totalWorkers === 0,
      noExtraGain: false,
      sameClockNote: null,
      exactBalanceNote: null,
    };
  }
  if (!result.complete) {
    return {
      verdict: 'partial',
      statusLabel: '仅部分计入',
      tone: 'warn',
      windowSeconds,
      netLabour: 0,
      netText: '',
      netUnitless: true,
      researchIncomplete: false,
      zeroWorkers: totalWorkers === 0,
      noExtraGain: false,
      sameClockNote: null,
      exactBalanceNote: null,
    };
  }

  const zeroWorkers = totalWorkers === 0;
  const noExtraGain = !zeroWorkers && result.balance === null;
  const researchIncomplete = result.time > 0 && windowSeconds < result.time;

  let netText: string;
  let netUnitless = false;
  let baseVerdict: 'ahead' | 'even' | 'behind';
  let statusLabel: string;
  let tone: 'good' | 'warn' | 'bad' | 'neutral';

  if (Math.abs(netLabour) <= ZERO_EPS) {
    baseVerdict = 'even';
    statusLabel = '恰好抵平';
    tone = 'good';
    netText = '0.00 村民秒';
  } else if (netLabour < 0) {
    baseVerdict = 'behind';
    statusLabel = '尚未抵平';
    tone = 'warn';
    if (Math.abs(netLabour) < SMALL_EPS) {
      netText = '还差不足 0.01 村民秒';
      netUnitless = true;
    } else {
      netText = `\u2212${fmtFixed2(Math.abs(netLabour))} 村民秒`;
    }
  } else {
    baseVerdict = 'ahead';
    statusLabel = '已超过投入';
    tone = 'good';
    if (netLabour < SMALL_EPS) {
      netText = '多出不足 0.01 村民秒';
      netUnitless = true;
    } else {
      netText = `+${fmtFixed2(netLabour)} 村民秒`;
    }
  }

  let verdict: PayoffWindowVerdict = baseVerdict;
  if (zeroWorkers) {
    verdict = 'zero-workers';
    statusLabel = '无人采集';
    tone = 'neutral';
  } else if (noExtraGain) {
    verdict = 'no-gain';
    statusLabel = '无额外增益';
    tone = 'neutral';
  } else if (researchIncomplete) {
    verdict = 'incomplete-research';
    statusLabel = '研究尚未完成';
    tone = 'warn';
  }

  const isSameClock =
    !researchIncomplete &&
    result.balance !== null &&
    (Math.abs(windowSeconds - result.balance) < 1 || fmtClock(windowSeconds) === fmtClock(result.balance));

  const sameClockNote =
    isSameClock && result.balance !== null
      ? `时钟显示到整秒，本次观察 ${fmtExactSeconds(windowSeconds)} 秒，平衡约需 ${result.balance.toFixed(6)} 秒。按未取整数值判断。`
      : null;

  const exactBalanceNote =
    result.balance !== null ? `本次从开始研究算起约 ${result.balance.toFixed(6)} 秒达到平衡。` : null;

  return {
    verdict,
    statusLabel,
    tone,
    windowSeconds,
    netLabour,
    netText,
    netUnitless,
    researchIncomplete,
    zeroWorkers,
    noExtraGain,
    sameClockNote,
    exactBalanceNote,
  };
}

export function findMissingPrereqTechs(ctx: ProductionContext, config: EcoPayoffConfig, available: Tech[], known: Set<number>): Tech[] {
  const allowed = new Set(available.map((t) => t.id));
  const missingIds = new Set<number>();
  const check = (id: number) => {
    const pre = ctx.core.techById[id]?.pre;
    if (pre && !known.has(pre) && allowed.has(pre)) missingIds.add(pre);
  };
  for (const id of known) if (allowed.has(id)) check(id);
  if (allowed.has(config.target) && !known.has(config.target)) check(config.target);
  return [...missingIds].map((id) => ctx.core.techById[id]).filter((t): t is Tech => Boolean(t));
}

export function parseWorkerCount(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 && n <= 200 ? n : null;
}

export interface PartitionedPayoffResources {
  visible: PayoffResource[];
  idle: PayoffResource[];
}

export function partitionPayoffResources(resources: readonly PayoffResource[]): PartitionedPayoffResources {
  const gained: PayoffResource[] = [];
  const activeZero: PayoffResource[] = [];
  const idle: PayoffResource[] = [];
  for (const r of resources) {
    if (r.gain > 0 || r.gainPerMinute > 0) {
      gained.push(r);
    } else if (r.workers > 0 || r.beforeIncome > 0 || r.afterIncome > 0) {
      activeZero.push(r);
    } else {
      idle.push(r);
    }
  }
  return { visible: [...gained, ...activeZero], idle };
}

export function hasPositiveResourceGain(resource: Pick<PayoffResource, 'gain'>): boolean {
  return resource.gain > ZERO_EPS;
}

export function hasSingleRateChange(resource: Pick<PayoffResource, 'beforeRate' | 'afterRate'>): boolean {
  return Math.abs(resource.afterRate - resource.beforeRate) > ZERO_EPS;
}
