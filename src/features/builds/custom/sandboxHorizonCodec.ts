/** 沙盘纵深观察终点（hz / b_hz）纯编解码、边界校验与时刻格式化（issue 1955，CORE-free）。 */
import { clampNum, parseIntInRange } from '../../../shared/utils/queryCodec';
import type { CustomTargetAge } from './customBuildCodec';

export const HORIZON_MIN_MIN = 12;
export const HORIZON_PRESETS_MIN = [16, 20, 25] as const;

export const horizonMaxMinForAge = (age: CustomTargetAge): number => (age === 4 ? 35 : 30);
export const horizonErrorText = (targetAge?: CustomTargetAge): string =>
  targetAge === 4 ? '观察终点须在 12–35 分钟内（封建/城堡目标为 12–30 分钟）' : '观察终点须在 12–30 分钟内（帝王目标可至 35 分钟）';

export function decodeHorizonParam(raw: string | null, targetAge: CustomTargetAge): { horizonMin: number | null; notice: string | null } {
  if (raw === null) return { horizonMin: null, notice: null };
  const t = raw.trim();
  if (!t || t === '0' || t.toLowerCase() === 'none') return { horizonMin: null, notice: null };
  if (!/^\d+$/.test(t)) return { horizonMin: null, notice: `观察终点参数「${t}」无效，已回落为常规稳态。` };
  const n = Number(t), maxMin = horizonMaxMinForAge(targetAge);
  if (!Number.isSafeInteger(n) || n < HORIZON_MIN_MIN || n > maxMin) {
    const clamped = clampNum(n, HORIZON_MIN_MIN, maxMin);
    return { horizonMin: clamped, notice: `观察终点「${t}」分钟超出范围（12–${maxMin} 分钟），已按 ${clamped} 分钟计算。` };
  }
  return { horizonMin: n, notice: null };
}

export const encodeHorizonParam = (horizonMin: number | null): string | null =>
  horizonMin !== null && Number.isInteger(horizonMin) && horizonMin >= HORIZON_MIN_MIN ? String(horizonMin) : null;

export const formatHorizonLabel = (horizonMin: number | null): string => (horizonMin === null ? '常规稳态' : `纵深至 ${horizonMin}:00`);

export function validateHorizonDraftInput(raw: string, targetAge: CustomTargetAge): { ok: true; value: number } | { ok: false; messageZh: string } {
  const n = /^\d+$/.test(raw.trim()) ? parseIntInRange(raw, HORIZON_MIN_MIN, horizonMaxMinForAge(targetAge)) : null;
  return n !== null ? { ok: true, value: n } : { ok: false, messageZh: horizonErrorText(targetAge) };
}

export function formatClockSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function formatExactClockSec(sec: number): string {
  const safe = Math.max(0, Math.round(sec * 10) / 10), whole = Math.floor(safe), tenth = Math.round((safe - whole) * 10);
  const base = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  return tenth > 0 ? `${base}.${tenth}` : base;
}

export function parseClockSec(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const m = /^(\d{1,3}):([0-5]\d)(?:\.(\d))?$/.exec(t);
  if (m) return Math.round((Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(m[3]) / 10 : 0)) * 10) / 10;
  if (/^\d+(?:\.\d)?$/.test(t)) {
    const v = Number(t);
    return Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : null;
  }
  return null;
}
