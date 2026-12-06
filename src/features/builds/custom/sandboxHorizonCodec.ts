/**
 * 沙盘纵深观察终点（hz / b_hz）纯编解码、边界校验与时刻格式化（issue 1955）。
 * 零 React、零 CORE / eco 运行时依赖，可供编解码器、差分器与控件共同安全导入。
 */
import type { CustomTargetAge } from './customBuildCodec';

export const HORIZON_MIN_MIN = 12;
export const HORIZON_PRESETS_MIN = [16, 20, 25] as const;

export function horizonMaxMinForAge(age: CustomTargetAge): number {
  return age === 4 ? 35 : 30;
}

export function horizonErrorText(targetAge?: CustomTargetAge): string {
  return targetAge === 4 ? '观察终点须在 12–35 分钟内（封建/城堡目标为 12–30 分钟）' : '观察终点须在 12–30 分钟内（帝王目标可至 35 分钟）';
}

export function decodeHorizonParam(raw: string | null, targetAge: CustomTargetAge): { horizonMin: number | null; notice: string | null } {
  if (raw === null) return { horizonMin: null, notice: null };
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '0' || trimmed.toLowerCase() === 'none') {
    return { horizonMin: null, notice: null };
  }
  if (!/^\d+$/.test(trimmed)) {
    return {
      horizonMin: null,
      notice: `观察终点参数「${trimmed}」无效，已回落为常规稳态。`,
    };
  }
  const n = Number(trimmed);
  const maxMin = horizonMaxMinForAge(targetAge);
  if (!Number.isSafeInteger(n) || n < HORIZON_MIN_MIN || n > maxMin) {
    const clamped = Math.max(HORIZON_MIN_MIN, Math.min(maxMin, n));
    return {
      horizonMin: clamped,
      notice: `观察终点「${trimmed}」分钟超出范围（12–${maxMin} 分钟），已按 ${clamped} 分钟计算。`,
    };
  }
  return { horizonMin: n, notice: null };
}

export function encodeHorizonParam(horizonMin: number | null): string | null {
  if (horizonMin === null || !Number.isInteger(horizonMin) || horizonMin < HORIZON_MIN_MIN) return null;
  return String(horizonMin);
}

export function formatHorizonLabel(horizonMin: number | null): string {
  return horizonMin === null ? '常规稳态' : `纵深至 ${horizonMin}:00`;
}

export function validateHorizonDraftInput(raw: string, targetAge: CustomTargetAge): { ok: true; value: number } | { ok: false; messageZh: string } {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, messageZh: horizonErrorText(targetAge) };
  }
  const n = Number(trimmed);
  const maxMin = horizonMaxMinForAge(targetAge);
  if (!Number.isSafeInteger(n) || n < HORIZON_MIN_MIN || n > maxMin) {
    return { ok: false, messageZh: horizonErrorText(targetAge) };
  }
  return { ok: true, value: n };
}

/** 格式化秒数为 MM:SS（取整至最近秒，与 timelineModel.mmss 保持一致）。 */
export function formatClockSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/** 格式化精确到 0.1 秒的时刻（整数秒展示 MM:SS，带十分位展示 MM:SS.d）。 */
export function formatExactClockSec(sec: number): string {
  const safe = Math.max(0, Math.round(sec * 10) / 10);
  const whole = Math.floor(safe);
  const tenth = Math.round((safe - whole) * 10);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  const base = `${m}:${String(s).padStart(2, '0')}`;
  return tenth > 0 ? `${base}.${tenth}` : base;
}

/** 解析用户输入的 MM:SS 或纯秒数为有限非负秒数；格式无效返回 null。 */
export function parseClockSec(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const mmssMatch = /^(\d{1,3}):([0-5]\d)(?:\.(\d))?$/.exec(trimmed);
  if (mmssMatch) {
    const m = Number(mmssMatch[1]);
    const s = Number(mmssMatch[2]);
    const d = mmssMatch[3] ? Number(mmssMatch[3]) / 10 : 0;
    return Math.round((m * 60 + s + d) * 10) / 10;
  }
  const secMatch = /^(\d+(?:\.\d)?)$/.exec(trimmed);
  if (secMatch) {
    const val = Number(secMatch[1]);
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 10) / 10 : null;
  }
  return null;
}
