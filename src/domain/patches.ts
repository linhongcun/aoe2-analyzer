export type PatchKind = 'new' | 'buff' | 'nerf' | 'adjust' | 'fix';
export interface HistoryTarget {
  targetType: 'unit' | 'tech' | 'building' | 'civ';
  targetId: number | string;
  targetNameZh?: string;
  relation?: string;
}
export interface PatchEntry {
  id: string;
  kind: PatchKind;
  targetType: string;
  targetId: number | string;
  targetNameZh: string;
  civIds: string[];
  summaryZh: string;
  before?: string;
  after?: string;
  source: string;
  provenance: string;
  originalText?: string;
  verification?: 'official' | 'conflict' | 'unverified';
  changeType?: 'stats' | 'upgrade' | 'tree' | 'bonus' | 'mechanic' | 'fix';
  relatedTargets?: HistoryTarget[];
  affectedCivIds?: string[];
  scopeNote?: string;
  sourceBullet?: string;
}
export const PATCH_KINDS: Record<PatchKind, string> = { new: '新内容', buff: '加强', nerf: '削弱', adjust: '调整', fix: '数据修正' };
const OBJECT_TYPES = ['unit', 'building', 'tech', 'civ'] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

export function statedCivIds(entry: Pick<PatchEntry, 'civIds' | 'affectedCivIds'>): string[] {
  return [...new Set([...entry.civIds, ...(entry.affectedCivIds ?? [])])];
}

export function parseObjectParam(raw: string | null): { type: ObjectType; id: string } | null {
  if (!raw) return null;
  const sep = raw.indexOf(':');
  if (sep <= 0) return null;
  const type = raw.slice(0, sep);
  let id = raw.slice(sep + 1).trim();
  try {
    id = decodeURIComponent(id).trim();
  } catch {
    return null;
  }
  if (!id || !(OBJECT_TYPES as readonly string[]).includes(type)) return null;
  return { type: type as ObjectType, id };
}

export interface LegacyHistoryBookmark {
  readonly type: ObjectType;
  readonly id: string;
  readonly retired: boolean;
}

const POSITIVE_INT_RE = /^[1-9]\d*$/;
const RETIRED_SUFFIX = '@retired';

/** 解析旧历史页书签（?obj=type:id 或 ?histEntity=type/id）；多值、双参冲突或无效格式返回 null。 */
export function parseLegacyHistoryBookmark(params: URLSearchParams): LegacyHistoryBookmark | null {
  const objAll = params.getAll('obj');
  const histAll = params.getAll('histEntity');
  if (objAll.length > 1 || histAll.length > 1 || (objAll.length > 0 && histAll.length > 0)) return null;
  let parsed: { type: ObjectType; id: string } | null = null;
  if (objAll.length === 1) {
    parsed = parseObjectParam(objAll[0] ?? null);
  } else if (histAll.length === 1) {
    const raw = histAll[0] ?? '';
    const sep = raw.indexOf('/');
    if (sep <= 0) return null;
    const type = raw.slice(0, sep);
    let id = raw.slice(sep + 1).trim();
    try {
      id = decodeURIComponent(id).trim();
    } catch {
      return null;
    }
    if (!id || !(OBJECT_TYPES as readonly string[]).includes(type)) return null;
    parsed = { type: type as ObjectType, id };
  }
  if (!parsed) return null;
  if (parsed.type === 'civ') return { type: 'civ', id: parsed.id, retired: false };
  if (parsed.type === 'tech' && parsed.id.endsWith(RETIRED_SUFFIX)) {
    const catalogId = parsed.id.slice(0, -RETIRED_SUFFIX.length).trim();
    if (!catalogId) return null;
    return { type: 'tech', id: catalogId, retired: true };
  }
  if (!POSITIVE_INT_RE.test(parsed.id)) return null;
  return { type: parsed.type, id: parsed.id, retired: false };
}

export function patchTarget(e: Pick<PatchEntry, 'targetType' | 'targetId'>) {
  return `/${e.targetType}/${encodeURIComponent(String(e.targetId))}`;
}
