/** 阵容推荐同兵量与生产队列的 URL 编解码模块（零循环依赖、零 CORE 依赖）。 */
import {
  FORMATION_BATCH_MAX_TOTAL,
  FORMATION_PRODUCTION_BUILDING_MAX, FORMATION_PRODUCTION_ROW_LIMIT,
} from './formationBatchAlloc';

export const BATCH_QUERY_KEYS = ['n', 'unlock', 'ctech', 'queue'] as const;
const BATCH_CORE_KEYS = ['n', 'unlock', 'ctech'] as const;
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const NON_NEG_INT_RE = /^(?:0|[1-9]\d*)$/;
const POSITIVE_INT_LIST_RE = /^[1-9]\d*(?:\.[1-9]\d*)*$/;

export interface FormationQueueRowSpec { readonly unit: number; readonly building: number; readonly count: number; }
export interface FormationBatchQueryValues {
  readonly total?: number; readonly hasExplicitTotal: boolean; readonly unlockTechIds?: readonly number[]; readonly costTechIds?: readonly number[];
}
/** 帝王次级单批试算人口参数（issue 2621）；与主区科技参数彻底隔离。 */
export type FormationTrialPopQuery =
  | { readonly kind: 'absent' }
  | { readonly kind: 'valid'; readonly total: number }
  | {
      readonly kind: 'invalid';
      readonly raw: string;
      readonly reason: 'blank' | 'duplicate' | 'invalid-format' | 'out-of-range';
    };
export type FormationBatchQuery = { readonly kind: 'valid'; readonly values: FormationBatchQueryValues } | { readonly kind: 'invalid'; readonly reason: string };
export type FormationQueueQuery = { readonly kind: 'default' } | { readonly kind: 'explicit'; readonly rows: readonly FormationQueueRowSpec[] } | { readonly kind: 'invalid'; readonly reason: string };
export interface FormationBatchSearchParams { readonly n?: number | string; readonly unlock?: string; readonly ctech?: string; readonly queue?: string; }

const parseStrictInt = (raw: string, re: RegExp, min: number, max: number): number | null => {
  if (!re.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num >= min && num <= max ? num : null;
};

function parseDotIds(raw: string): number[] | null {
  if (!POSITIVE_INT_LIST_RE.test(raw)) return null;
  const ids = raw.split('.').map(Number);
  return ids.every((id) => Number.isSafeInteger(id) && id > 0) && new Set(ids).size === ids.length ? ids : null;
}

export function parseBatchParams(params: URLSearchParams): FormationBatchQuery {
  for (const key of BATCH_CORE_KEYS) if (params.getAll(key).length > 1) return { kind: 'invalid', reason: `链接参数 ${key} 重复。` };

  let total: number | undefined, hasExplicitTotal = false;
  if (params.has('n')) {
    const parsed = parseStrictInt(params.get('n')!, POSITIVE_INT_RE, 1, FORMATION_BATCH_MAX_TOTAL);
    if (parsed === null) return { kind: 'invalid', reason: '链接中的人口预算格式或范围无效。' };
    total = parsed; hasExplicitTotal = true;
  }
  let unlockTechIds: number[] | undefined;
  if (params.has('unlock')) {
    const ids = parseDotIds(params.get('unlock')!);
    if (!ids) return { kind: 'invalid', reason: '链接中的训练解锁参数格式无效。' };
    unlockTechIds = ids;
  }
  let costTechIds: number[] | undefined;
  if (params.has('ctech')) {
    const ids = parseDotIds(params.get('ctech')!);
    if (!ids) return { kind: 'invalid', reason: '链接中的费用科技参数格式无效。' };
    costTechIds = ids;
  }
  return { kind: 'valid', values: { ...(total !== undefined ? { total } : {}), hasExplicitTotal, ...(unlockTechIds ? { unlockTechIds } : {}), ...(costTechIds ? { costTechIds } : {}) } };
}

/** 解析帝王单批试算人口 n（严格 1..200；空值、重复、非正整数、越界均显式保留供展开报错）。 */
export function parseTrialPopParam(params: URLSearchParams): FormationTrialPopQuery {
  const all = params.getAll('n');
  if (all.length === 0) return { kind: 'absent' };
  if (all.length > 1) return { kind: 'invalid', raw: all.join(','), reason: 'duplicate' };
  const raw = all[0]!;
  if (raw.trim() === '') return { kind: 'invalid', raw, reason: 'blank' };
  if (!POSITIVE_INT_RE.test(raw)) return { kind: 'invalid', raw, reason: 'invalid-format' };
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < 1 || num > FORMATION_BATCH_MAX_TOTAL) {
    return { kind: 'invalid', raw, reason: 'out-of-range' };
  }
  return { kind: 'valid', total: num };
}

/** 帝王主区只校验 unlock 与 ctech（忽略 n，固定 hasExplicitTotal: false）。 */
export function parseBatchTechOnlyParams(params: URLSearchParams): FormationBatchQuery {
  for (const key of ['unlock', 'ctech'] as const) {
    if (params.getAll(key).length > 1) return { kind: 'invalid', reason: `链接参数 ${key} 重复。` };
  }
  let unlockTechIds: number[] | undefined;
  if (params.has('unlock')) {
    const ids = parseDotIds(params.get('unlock')!);
    if (!ids) return { kind: 'invalid', reason: '链接中的训练解锁参数格式无效。' };
    unlockTechIds = ids;
  }
  let costTechIds: number[] | undefined;
  if (params.has('ctech')) {
    const ids = parseDotIds(params.get('ctech')!);
    if (!ids) return { kind: 'invalid', reason: '链接中的费用科技参数格式无效。' };
    costTechIds = ids;
  }
  return {
    kind: 'valid',
    values: {
      hasExplicitTotal: false,
      ...(unlockTechIds ? { unlockTechIds } : {}),
      ...(costTechIds ? { costTechIds } : {}),
    },
  };
}

/** 试算缓存键序列化：严格区分 absent、valid 与不同 invalid 输入，防止 abc 与 201 撞键。 */
export function serializeTrialPopKey(query: FormationTrialPopQuery | undefined): string {
  if (!query || query.kind === 'absent') return 'trial:absent';
  if (query.kind === 'valid') return `trial:valid:${query.total}`;
  return `trial:invalid:${query.reason}:${encodeURIComponent(query.raw)}`;
}

export function parseQueueParam(params: URLSearchParams): FormationQueueQuery {
  const all = params.getAll('queue');
  if (all.length === 0) return { kind: 'default' };
  if (all.length > 1) return { kind: 'invalid', reason: '生产建筑队列参数重复。' };
  const raw = all[0]!;
  if (!raw) return { kind: 'invalid', reason: '生产建筑队列参数为空。' };
  const items = raw.split(',');
  if (items.length > FORMATION_PRODUCTION_ROW_LIMIT) return { kind: 'invalid', reason: `生产建筑队列超过 ${FORMATION_PRODUCTION_ROW_LIMIT} 行上限。` };
  const seenUnits = new Set<number>(), rows: FormationQueueRowSpec[] = [];
  for (const item of items) {
    const parts = item.split(':');
    if (parts.length !== 3) return { kind: 'invalid', reason: '生产建筑队列参数格式无效。' };
    const unit = parseStrictInt(parts[0]!, POSITIVE_INT_RE, 1, Number.MAX_SAFE_INTEGER);
    const building = parseStrictInt(parts[1]!, POSITIVE_INT_RE, 1, Number.MAX_SAFE_INTEGER);
    const count = parseStrictInt(parts[2]!, NON_NEG_INT_RE, 0, FORMATION_PRODUCTION_BUILDING_MAX);
    if (unit === null || building === null || count === null || seenUnits.has(unit)) {
      return { kind: 'invalid', reason: '生产建筑队列包含无效建筑、座数或重复兵种。' };
    }
    seenUnits.add(unit);
    rows.push({ unit, building, count });
  }
  if (!rows.length || rows.every((r) => r.count === 0)) return { kind: 'invalid', reason: '生产建筑队列全部暂停，至少需保留一行在产。' };
  return { kind: 'explicit', rows };
}

export const formatQueueParam = (rows: readonly FormationQueueRowSpec[]): string =>
  rows.map((r) => `${r.unit}:${r.building}:${r.count}`).join(',');

/** 构造与 encodeProduction 完全一致的持续生产目标路由，零 CORE 依赖。 */
export function buildProductionTargetHref(civ: string, age: number, techIds: readonly number[], rows: readonly FormationQueueRowSpec[]): string {
  const params = new URLSearchParams({
    civ, age: String(age), walk: '3', farm: '1',
    techs: [...new Set(techIds)].sort((a, b) => a - b).join(','),
    rows: formatQueueParam(rows),
  });
  return `/production?${params.toString()}`;
}

export function appendBatchSearchParams(query: URLSearchParams, params: FormationBatchSearchParams): void {
  if (params.n !== undefined) query.set('n', String(params.n));
  if (params.unlock !== undefined) query.set('unlock', params.unlock);
  if (params.ctech !== undefined) query.set('ctech', params.ctech);
  if (params.queue !== undefined) query.set('queue', params.queue);
}
