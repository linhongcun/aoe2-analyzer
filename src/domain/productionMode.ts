import { inspectRawQueryForLegacyFm } from './formationProductionOrigin';

export const PRODUCTION_MODE_LABELS = {
  legacy: '持续生产',
  total: '训练总价',
  compare: '跨文明训练对照',
  army: '阵容新增费用',
} as const;

export const TRAIN_COMPARE_ENTRY = '/production?mode=train-compare&v=1&unit=38&age=3&n=10';

/** Dispatch before the permissive legacy decoder; its URL contract stays unchanged. */
export function productionMode(search: string): {
  kind: 'legacy' | 'compare' | 'total' | 'army' | 'supply' | 'error';
  errors: string[];
  subject?: 'total' | 'compare' | 'army';
} {
  // The strict army codec owns malformed links too, so they cannot fall through to legacy defaults.
  const inspected = inspectRawQueryForLegacyFm(search);
  const targetSearch = inspected.isLegacyCandidate ? inspected.nonFmSearch : search;
  const armyParams = new URLSearchParams(targetSearch);
  if (armyParams.getAll('mode').some((mode) => mode.startsWith('army-supply')) || ['asv', 'asSource', 'asPlan'].some((key) => armyParams.has(key)))
    return { kind: 'supply', errors: [] };
  if (armyParams.getAll('mode').some((mode) => mode.startsWith('army-cost')) || [...armyParams.keys()].some((key) => key.startsWith('ac')))
    return { kind: 'army', errors: [] };
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(targetSearch);
    decodeURIComponent(targetSearch.replace(/\+/g, ' '));
  } catch {
    const subject = targetSearch.includes('train-total') ? 'total' : 'compare';
    return { kind: 'error', errors: [subject === 'total' ? '训练总价链接编码损坏。' : '对照链接编码损坏。'], subject };
  }
  const modes = params.getAll('mode');
  if (modes.includes('train-total')) {
    const errors: string[] = [];
    if (modes.length !== 1) errors.push('训练总价模式重复或不支持。');
    return errors.length ? { kind: 'error', errors, subject: 'total' } : { kind: 'total', errors: [] };
  }
  const reserved = ['v', 'unit', 'n', 'civs'];
  if (!modes.length && !reserved.some((key) => params.has(key))) return { kind: 'legacy', errors: [] };
  const errors: string[] = [];
  if (modes.length !== 1 || modes[0] !== 'train-compare') errors.push('对照模式缺失、重复或不支持。');
  if (errors.length) return { kind: 'error', errors, subject: 'compare' };
  return { kind: 'compare', errors: [] };
}

export function selectedProductionMode(mode: ReturnType<typeof productionMode>): keyof typeof PRODUCTION_MODE_LABELS {
  if (mode.kind === 'supply') return 'legacy';
  return mode.kind === 'error' ? (mode.subject ?? 'compare') : mode.kind;
}
