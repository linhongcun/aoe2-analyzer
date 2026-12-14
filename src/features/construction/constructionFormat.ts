import { CONSTRUCTION_LIMIT, type ConstructionConfig } from '../../domain/construction';

const ZERO_EPS = 1e-9;
const SMALL_EPS = 0.005;

export function fmtMax2(n: number): string {
  const clean = Math.abs(n) <= ZERO_EPS ? 0 : n;
  return clean.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

export function fmtRate(n: number): string {
  const clean = Math.abs(n) <= ZERO_EPS ? 0 : n;
  return clean.toLocaleString('zh-CN', { maximumFractionDigits: 4 });
}

export function parseBuilderCount(raw: string): number | null {
  if (!/^[1-9]\d{0,2}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 && n <= CONSTRUCTION_LIMIT ? n : null;
}

export interface SignedDiffDisplay {
  text: string;
  direction: 'better' | 'worse' | 'even';
}

export function formatSavedTimeDiff(saved: number): SignedDiffDisplay {
  if (Math.abs(saved) <= ZERO_EPS) return { text: '持平', direction: 'even' };
  const abs = Math.abs(saved);
  if (saved > 0) {
    return {
      text: abs < SMALL_EPS ? '早不足 0.01 秒' : `早 ${fmtMax2(abs)} 秒`,
      direction: 'better',
    };
  }
  return {
    text: abs < SMALL_EPS ? '晚不足 0.01 秒' : `晚 ${fmtMax2(abs)} 秒`,
    direction: 'worse',
  };
}

export function formatWorkDiff(workDelta: number): SignedDiffDisplay {
  if (Math.abs(workDelta) <= ZERO_EPS) return { text: '持平', direction: 'even' };
  const abs = Math.abs(workDelta);
  if (workDelta > 0) {
    return {
      text: abs < SMALL_EPS ? '多占不足 0.01 村民秒' : `多占 ${fmtMax2(abs)} 村民秒`,
      direction: 'worse',
    };
  }
  return {
    text: abs < SMALL_EPS ? '少占不足 0.01 村民秒' : `少占 ${fmtMax2(abs)} 村民秒`,
    direction: 'better',
  };
}

export function formatMarginalTime(marginalSeconds: number): string {
  if (Math.abs(marginalSeconds) <= ZERO_EPS) return '省 0 秒';
  const abs = Math.abs(marginalSeconds);
  return abs < SMALL_EPS ? '省不足 0.01 秒' : `省 ${fmtMax2(abs)} 秒`;
}

export function formatMarginalWork(marginalVillagerSeconds: number): string {
  if (Math.abs(marginalVillagerSeconds) <= ZERO_EPS) return '多占 0 村民秒';
  const abs = Math.abs(marginalVillagerSeconds);
  return abs < SMALL_EPS ? '多占不足 0.01 村民秒' : `多占 ${fmtMax2(abs)} 村民秒`;
}

export function formatForgoneDiff(extraForgone: number, resourceLabel: string): SignedDiffDisplay {
  if (Math.abs(extraForgone) <= ZERO_EPS) return { text: '持平', direction: 'even' };
  const abs = Math.abs(extraForgone);
  if (extraForgone > 0) {
    return {
      text: abs < SMALL_EPS ? `多停采不足 0.01 ${resourceLabel}` : `多停采 ${fmtMax2(abs)} ${resourceLabel}`,
      direction: 'worse',
    };
  }
  return {
    text: abs < SMALL_EPS ? `少停采不足 0.01 ${resourceLabel}` : `少停采 ${fmtMax2(abs)} ${resourceLabel}`,
    direction: 'better',
  };
}

export function normalizeConstructionError(message: string, config: Pick<ConstructionConfig, 'buildingId' | 'hasTownCenter' | 'age' | 'civ'>): string {
  if (config.buildingId === 199 && (message.includes('渔栅') || message.includes('渔船'))) {
    return '养鱼场由渔船建造，无法计算村民工时。';
  }
  if (message.includes('起始城镇中心')) {
    return '起始城镇中心仅支持黑暗时代，请改选时代或确认首座已建成。';
  }
  if (message.includes('额外城镇中心')) {
    return '额外城镇中心从城堡时代起可建，库曼还可在封建时代建造。重建条件尚未核实。';
  }
  return message;
}

export function durationBarPercent(seconds: number, singleSeconds: number): number {
  if (!Number.isFinite(seconds) || !Number.isFinite(singleSeconds) || singleSeconds <= 0) return 100;
  return Math.min(100, Math.max(2, (seconds / singleSeconds) * 100));
}
