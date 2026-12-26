/**
 * 前线拍防御建筑纯 URL 参数与轻契约叶子（issue 2636）。
 * 归入 vite.config.ts production-core 分组；严禁静态导入 CORE / unitCost / production / construction / sim2d。
 */
import type { GatherRes } from './realCost';

/** 与 SIM2D_DEFENSE_BUILDING_IDS 严格一致（由单测强断言）。 */
export const FRONTLINE_DEFENSE_BUILDING_IDS = [79, 234, 235, 82, 109, 236, 1665, 1251, 1806] as const;
export const FRONTLINE_DEFENSE_BUILDING_ID_SET: ReadonlySet<number> = new Set<number>(FRONTLINE_DEFENSE_BUILDING_IDS);
export const FRONTLINE_MAX_ROWS = 3;
export const FRONTLINE_PERIOD_MIN = 0.25;
export const FRONTLINE_PERIOD_MAX = 15;
export const FRONTLINE_PERIOD_STEP = 0.5;
export const FRONTLINE_QUICK_PERIODS = [1, 1.5, 2, 3] as const;
export const DETINETS_TECH_ID = 455;
export const DETINETS_BUILDING_ID_SET: ReadonlySet<number> = new Set<number>([79, 234, 82]);
export const SAXON_STC_MIN = 0;
export const SAXON_STC_MAX = 4;

export interface FrontlineBuildingRow {
  readonly buildingId: number;
  readonly periodMin: number;
}

export interface FrontlineSpendQuote {
  readonly spendTotals: Readonly<Record<GatherRes, number>>;
  readonly valid: boolean;
  readonly errors?: readonly string[];
}

export function defaultFrontlinePeriod(bid: number): number {
  if (bid === 109) return 2;
  if (bid === 1251 || bid === 82) return 3;
  return 1.5;
}

export function clampSaxonControlled(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) return 0;
  return Math.min(SAXON_STC_MAX, Math.max(SAXON_STC_MIN, Math.floor(raw)));
}

export function parseSaxonControlledParam(raw: string | null): { value: number; error?: string; rawInvalid?: string } {
  if (raw === null) return { value: 0 };
  if (/^[1-4]$/.test(raw)) return { value: Number(raw) };
  if (raw === '0') return { value: 0 };
  return { value: 0, error: '已控数量请选择 0 至 4 座。', rawInvalid: raw };
}

const PERIOD_RE = /^\d+(?:\.\d{1,2})?$/;

export function isValidFrontlinePeriod(periodMin: number): boolean {
  return Number.isFinite(periodMin) && periodMin >= FRONTLINE_PERIOD_MIN && periodMin <= FRONTLINE_PERIOD_MAX;
}

export function parseFrontlinePeriodText(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !PERIOD_RE.test(trimmed)) return null;
  const n = Number(trimmed);
  return isValidFrontlinePeriod(n) ? n : null;
}

export function formatFrontlinePeriod(periodMin: number): string {
  const rounded = Math.round(periodMin * 100) / 100;
  return String(rounded);
}

export function formatFrontlineParam(rows: readonly FrontlineBuildingRow[]): string {
  return rows.map((r) => `${r.buildingId}:${formatFrontlinePeriod(r.periodMin)}`).join(',');
}

export function parseFrontlineParams(params: URLSearchParams): {
  readonly rows: readonly FrontlineBuildingRow[];
  readonly detinets: boolean;
  readonly rawInvalidFb?: string;
  readonly rawInvalidFb455?: string;
  readonly rawInvalidPeriods?: Readonly<Record<number, string>>;
  readonly errors: readonly string[];
} {
  const errors: string[] = [];
  const rows: FrontlineBuildingRow[] = [];
  const rawInvalidPeriods: Record<number, string> = {};
  let rawInvalidFb: string | undefined;
  let rawInvalidFb455: string | undefined;
  let detinets = false;

  const fbValues = params.getAll('fb');
  if (fbValues.length > 1) {
    rawInvalidFb = fbValues.join(',');
    errors.push('链接中的前线拍建筑参数重复。');
  } else if (fbValues.length === 1) {
    const raw = fbValues[0]!;
    if (raw === '') {
      rawInvalidFb = raw;
      errors.push('链接中的前线拍建筑参数为空。');
    } else {
      const items = raw.split(',');
      if (items.length > FRONTLINE_MAX_ROWS) {
        rawInvalidFb = raw;
        errors.push(`前线拍建筑最多添加 ${FRONTLINE_MAX_ROWS} 行。`);
      } else {
        let badPeriod = false;
        let badSyntax = false;
        for (const item of items) {
          const m = /^(\d+):([^:,]+)$/.exec(item);
          if (!m) {
            badSyntax = true;
            continue;
          }
          const buildingId = Number(m[1]);
          if (!Number.isSafeInteger(buildingId) || buildingId <= 0) {
            badSyntax = true;
            continue;
          }
          const rawPeriod = m[2]!;
          const periodMin = parseFrontlinePeriodText(rawPeriod);
          if (periodMin === null) {
            badPeriod = true;
            const idx = rows.length;
            rawInvalidPeriods[idx] = rawPeriod;
            const numeric = Number(rawPeriod.trim());
            rows.push({ buildingId, periodMin: Number.isFinite(numeric) ? numeric : Number.NaN });
            continue;
          }
          rows.push({ buildingId, periodMin });
        }
        if (badPeriod || badSyntax) {
          rawInvalidFb = raw;
          errors.push('每座用时请填 0.25–15 分钟。');
        }
      }
    }
  }

  const fb455Values = params.getAll('fb455');
  if (fb455Values.length > 1) {
    rawInvalidFb455 = fb455Values.join(',');
    errors.push('链接中的罗斯堡垒参数重复。');
  } else if (fb455Values.length === 1) {
    const raw = fb455Values[0]!;
    if (raw === '1') detinets = true;
    else {
      rawInvalidFb455 = raw;
      errors.push('链接中的罗斯堡垒参数格式无效。');
    }
  }

  return {
    rows,
    detinets,
    ...(rawInvalidFb !== undefined ? { rawInvalidFb } : {}),
    ...(rawInvalidFb455 !== undefined ? { rawInvalidFb455 } : {}),
    ...(Object.keys(rawInvalidPeriods).length > 0 ? { rawInvalidPeriods } : {}),
    errors,
  };
}

export function serializeFrontlineKey(rows: readonly FrontlineBuildingRow[] | undefined, detinets: boolean | undefined): string {
  const fb = rows?.length ? formatFrontlineParam(rows) : '';
  return `${fb}|${detinets ? '1' : '0'}`;
}

export function hasDetinetsEligibleRow(rows: readonly FrontlineBuildingRow[] | undefined): boolean {
  return Boolean(rows?.some((r) => DETINETS_BUILDING_ID_SET.has(r.buildingId)));
}
