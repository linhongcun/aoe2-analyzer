import { isPlainRecord } from '../shared/utils/queryCodec';

export interface TreeSummaryMemory { version: 1; civ: string; source: string; open: true; focus?: string; }

const rec = (v: unknown): Record<string, unknown> | null => (isPlainRecord(v) ? v : null);

export const treeSummaryMemory = (civ: string, focus?: string): TreeSummaryMemory =>
  ({ version: 1, civ, source: `/civ/${civ}#techtree`, open: true, focus });

export function readTreeSummaryMemory(state: unknown, civ: string): TreeSummaryMemory | null {
  const saved = rec(rec(state)?.treeSummary);
  if (saved?.version !== 1 || saved.civ !== civ || saved.source !== `/civ/${civ}#techtree` || saved.open !== true) return null;
  return treeSummaryMemory(civ, typeof saved.focus === 'string' && /^[1-9]\d*:[ut][1-9]\d*$/.test(saved.focus) ? saved.focus : undefined);
}

export function consumeTreeSummaryHistory(state: unknown, civ: string, close = false): unknown {
  const history = rec(state), usr = rec(history?.usr);
  if (!history || !usr || !readTreeSummaryMemory(usr, civ)) return state;
  const next = { ...usr };
  if (close) delete next.treeSummary;
  else { const saved = { ...rec(usr.treeSummary) }; delete saved.focus; next.treeSummary = saved; }
  return { ...history, usr: next };
}

export const treeSummaryDetail = (civ: string, building: number, kind: 'u' | 't', id: number) =>
  ({ treeSummaryDetail: { version: 1, civ, source: `/civ/${civ}#techtree`, kind, id, focus: `${building}:${kind}${id}` } });

export function treeSummaryReturn(state: unknown, civ: string | undefined, kind: 'u' | 't', id: number, pathname: string): TreeSummaryMemory | null {
  const s = rec(rec(state)?.treeSummaryDetail);
  if (
    !civ || s?.version !== 1 || s.civ !== civ || s.kind !== kind || s.id !== id ||
    s.source !== `/civ/${civ}#techtree` || pathname !== `/${kind === 'u' ? 'unit' : 'tech'}/${id}` ||
    typeof s.focus !== 'string' || !new RegExp(`^[1-9]\\d*:${kind}${id}$`).test(s.focus)
  ) return null;
  return treeSummaryMemory(civ, s.focus);
}
