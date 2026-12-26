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
  farm: '农田单程距离',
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

export function parseDistanceInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0 || n > 10) return null;
  return Object.is(n, -0) ? 0 : n;
}

/**
 * issue 2614：将非负有限数字文本标准化为纯十进制串（支持 -0 与完整 IEEE-754 科学计数法，无有效位数截断）。
 * 与 parseDistanceInput 共用同一数值范围语义，避免 -0 或 1e-101 通过校验但步进不动。
 */
function normalizeNonNegativeDecimal(raw: string): string | null {
  const parsed = parseDistanceInput(raw);
  if (parsed === null) return null;
  if (parsed === 0) return '0';
  const s = raw.trim();
  const m = /^\+?(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(s) ?? /^\+?()\.(\d+)(?:[eE]([+-]?\d+))?$/.exec(s);
  if (!m) return null;
  const intPart = m[1] || '0';
  const fracPart = m[2] || '';
  const exp = m[3] ? Number(m[3]) : 0;
  if (!Number.isSafeInteger(exp) || Math.abs(exp) > 324) return '0';
  const digits = intPart + fracPart;
  const point = intPart.length + exp;
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${digits}${'0'.repeat(point - digits.length)}`;
  return `${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** 基于 BigInt 的精确非吸附十进制 ±0.5 步进器（范围 [0, 10]，无 6 位或 12 位截断）。 */
export function stepDistance(raw: string, delta: 0.5 | -0.5): string {
  const parsed = parseDistanceInput(raw);
  if (parsed === null) return raw;
  const decimal = normalizeNonNegativeDecimal(raw);
  if (!decimal) return raw;
  const [intPart = '0', fracPart = ''] = decimal.split('.');
  const scale = Math.max(1, fracPart.length);
  const unit = 10n ** BigInt(scale);
  const maxVal = 10n * unit;
  const step = 5n * 10n ** BigInt(scale - 1);
  const scaled = BigInt(intPart) * unit + BigInt(fracPart.padEnd(scale, '0'));
  const next = delta > 0 ? scaled + step : scaled - step;
  const clamped = next < 0n ? 0n : next > maxVal ? maxVal : next;
  const outInt = clamped / unit;
  const outFrac = (clamped % unit).toString().padStart(scale, '0').replace(/0+$/, '');
  return outFrac ? `${outInt}.${outFrac}` : `${outInt}`;
}

export type PayoffWindowVerdict =
  | 'ahead'
  | 'even'
  | 'behind'
  | 'incomplete-research'
  | 'zero-workers'
  | 'no-gain'
  | 'already'
  | 'free'
  | 'blocked';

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
  if (result.precision === 'blocked') {
    return {
      verdict: 'blocked',
      statusLabel: '暂不估算',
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
  const zeroFarmersOnly = Boolean(result.farmReseed?.zeroFarmers);
  const noExtraGain = !zeroWorkers && !zeroFarmersOnly && result.balance === null;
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
  if (zeroWorkers || zeroFarmersOnly) {
    verdict = 'zero-workers';
    statusLabel = zeroFarmersOnly && !zeroWorkers ? '没有农夫' : '无人采集';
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

/** 移动底栏摘要行文案（与结果卡同源，绝不另推一套）。 */
export function buildEcoDockSummary(result: EcoPayoffResult): string | null {
  if (result.state === 'invalid') return null;
  if (result.state === 'free') return '自动免费 · 无新增投入';
  if (result.state === 'already') return '已研究 · 无新增投入';
  if (result.precision === 'blocked') return '暂不估算 · 仅看分项';
  const prefix = result.precision === 'estimated' ? '估算' : '精确';
  if (result.balance === null) return `${prefix} · 无有限平衡时间`;
  const clock = fmtClock(result.balance);
  return result.targetCategory === 'farm' ? `${prefix} · 稳态约 ${clock}` : `${prefix} · 约 ${clock}`;
}

/** 递归收集所有缺失且当前可研的前置科技（按前置顺序排列，如 target=12 返回 [14, 13]）。 */
export function findMissingPrereqTechs(ctx: ProductionContext, config: EcoPayoffConfig, available: Tech[], known: Set<number>): Tech[] {
  const allowed = new Set(available.map((t) => t.id));
  const missingIds = new Set<number>();
  const walk = (id: number, visited: Set<number>) => {
    const pre = ctx.core.techById[id]?.pre;
    if (!pre || visited.has(pre)) return;
    visited.add(pre);
    if (!known.has(pre) && allowed.has(pre)) {
      walk(pre, visited);
      missingIds.add(pre);
    }
  };
  for (const id of known) if (allowed.has(id)) walk(id, new Set([id]));
  if (allowed.has(config.target) && !known.has(config.target)) walk(config.target, new Set([config.target]));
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
    if (!r.reliable) continue;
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
