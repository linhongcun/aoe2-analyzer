/** 零重依赖趣味阵地野战缩放与草稿解析纯 helper（供 FormationsPage 静态安全引入，issue 2635）。 */
import type { FunFieldRowSpec, FunFormationCategory } from './civFormations';

export const FUN_CATEGORY_META: Readonly<Record<FunFormationCategory, { readonly label: string }>> = {
  'tower-push': { label: '塔防推进' },
  'fort-tc-push': { label: '堡垒与 TC 前推' },
  'mobile-quirk': { label: '移动堡垒与奇兵' },
};

export const FUN_MAX_FIELD_INPUT = 200;
export const FUN_SIM2D_CAP = 120;

export interface ScaledFunFieldRow {
  readonly uid: number;
  readonly baseQty: number;
  readonly qty: number;
  readonly baseRatioPct: number;
}

/** 最大余数法等比缩放野战各行：保证总和严格等于 clamped targetTotal 且每行至少 1 人。 */
export function scaleFunFieldRows(baseRows: readonly FunFieldRowSpec[], targetTotal: number): ScaledFunFieldRow[] {
  if (!baseRows.length) return [];
  const minTotal = baseRows.length;
  const clamped = Math.max(minTotal, Math.min(FUN_MAX_FIELD_INPUT, Math.round(targetTotal)));
  const baseSum = baseRows.reduce((s, r) => s + r.qty, 0);
  if (baseSum <= 0) return baseRows.map((r) => ({ uid: r.uid, baseQty: r.qty, qty: 1, baseRatioPct: 0 }));

  const exacts = baseRows.map((r, idx) => {
    const exact = (clamped * r.qty) / baseSum;
    const floor = Math.floor(exact);
    return { idx, exact, rem: exact - floor, qty: Math.max(1, floor) };
  });

  let sum = exacts.reduce((s, x) => s + x.qty, 0);
  if (sum < clamped) {
    const order = [...exacts].sort((a, b) => b.rem - a.rem || a.idx - b.idx);
    let p = 0;
    while (sum < clamped) {
      order[p % order.length]!.qty += 1;
      sum += 1;
      p += 1;
    }
  } else if (sum > clamped) {
    const order = [...exacts].sort((a, b) => a.rem - b.rem || b.idx - a.idx);
    let safety = 0;
    while (sum > clamped && safety < 2000) {
      let changed = false;
      for (const item of order) {
        if (sum <= clamped) break;
        if (item.qty > 1) {
          item.qty -= 1;
          sum -= 1;
          changed = true;
        }
      }
      if (!changed) break;
      safety += 1;
    }
  }

  return baseRows.map((r, i) => ({
    uid: r.uid,
    baseQty: r.qty,
    qty: exacts[i]!.qty,
    baseRatioPct: Math.round((r.qty / baseSum) * 1000) / 10,
  }));
}

/** 解析趣味视图 URL 中 n= 草稿参数（合法整数范围为行数..200）。 */
export function parseFunFieldCountDraft(raw: string | null | undefined, minField: number): { readonly valid: boolean; readonly value: number | null; readonly overMax: boolean } {
  if (raw == null || raw === '') return { valid: true, value: null, overMax: false };
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return { valid: false, value: null, overMax: false };
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n)) return { valid: false, value: null, overMax: false };
  if (n > FUN_MAX_FIELD_INPUT) return { valid: false, value: n, overMax: true };
  if (n < minField) return { valid: false, value: n, overMax: false };
  return { valid: true, value: n, overMax: false };
}
