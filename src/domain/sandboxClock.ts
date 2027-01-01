/** 零依赖沙盘时钟格式化与输入解析（纯函数，避免引入单位 PK 或模拟器闭包）。 */
const EPS = 1e-6;
const r1 = (sec: number): number => Math.round(sec * 10) / 10;

/** 整数十分之一秒时钟格式化（整秒 MM:SS，非整秒 MM:SS.d，结构上杜绝 :60 进位错）。 */
export function formatSandboxClock(sec: number): string {
  const safe = Number.isFinite(sec) ? Math.max(0, sec) : 0;
  const tenths = Math.round(safe * 10);
  const wholeSec = Math.floor(tenths / 10);
  const frac = tenths % 10;
  const mins = Math.floor(wholeSec / 60);
  const remSec = wholeSec % 60;
  const base = `${mins}:${String(remSec).padStart(2, '0')}`;
  return frac === 0 ? base : `${base}.${frac}`;
}

/** 时刻草稿解析（兼容 MM:SS、MM:SS.d、秒数与 1 位小数秒；与 formatSandboxClock 无损往返）。 */
export function parseSandboxTimeInput(raw: string, maxSec: number): { readonly ok: true; readonly sec: number } | { readonly ok: false } {
  const s = raw.trim();
  if (!s || !Number.isFinite(maxSec) || maxSec < 0) return { ok: false };
  let sec: number;
  const mmssMatch = /^(\d+):([0-5]\d(?:\.\d)?)$/.exec(s);
  if (mmssMatch) {
    sec = Number(mmssMatch[1]) * 60 + Number(mmssMatch[2]);
  } else if (/^\d+(?:\.\d)?$/.test(s)) {
    sec = Number(s);
  } else {
    return { ok: false };
  }
  const rounded = r1(sec);
  const maxR1 = r1(maxSec);
  if (!Number.isFinite(rounded) || rounded < 0 || rounded > maxR1 + EPS) return { ok: false };
  return { ok: true, sec: Math.min(rounded, maxSec) };
}
