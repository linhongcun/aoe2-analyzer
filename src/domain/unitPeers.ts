/** 单位同类对照解析与单位 PK 带入规格。纯领域函数，目录数据全部由调用方传入。 */
import { displayUnitAge, SPEARMAN_UNIT_ID } from './availabilityAge';
import { replaceDuelUnitId } from './duelBudget';
import { unitHasNormalAttack } from './duelFighter';
import { DUEL_NUMERIC_BOUNDS } from './duelParams';
import { fmtSide, type Mode, type TechSpec } from './duelState';
import { buildFamilies, type Families } from './family';
import type { Unit, UnitForm } from './types';
import { resolveUnitOrForm, type ResolvedUnitOrForm } from './unitForm';
import {
  ARCHETYPE_POOLS,
  DUPLICATE_TO_CANONICAL,
  EXCLUDED_PEER_UNIT_IDS,
  EXPLICIT_PEERS,
  MULTIFORM_PEERS,
  PEER_CONFUSABLE_IDS,
  PEER_CONFUSABLE_REASON,
  SERIES_BASE_ARCHETYPE,
  UNIT_PEER_ARCHETYPE_META,
  type PeerColumnRole,
  type UnitPeerArchetype,
} from './unitPeersCatalog';
import { buildPeerMetricRows, resolvePeerMetricTemplate, safeAtks, type PeerMetricRow, type PeerMetricTemplate } from './unitPeersMetrics';

export type { PeerColumnRole, UnitPeerArchetype } from './unitPeersCatalog';
export type { PeerMetricRow, PeerMetricTemplate } from './unitPeersMetrics';

export interface PeerColumn {
  readonly id: number;
  readonly unit: Unit;
  readonly owner: Unit;
  readonly isSubform: boolean;
  readonly formKind?: UnitForm['kind'];
  readonly role: PeerColumnRole;
  readonly roleLabel: string;
  readonly displayAge: number;
  readonly crossAgeWarning: boolean;
}
export interface PeerConfusableNotice {
  readonly otherId: number;
  readonly otherZh: string;
  readonly otherEn: string;
  readonly title: string;
  readonly reason: string;
  readonly ctaLabel: string;
}
export interface PeerComparisonResult {
  readonly archetype: UnitPeerArchetype;
  readonly archetypeZh: string;
  readonly template: PeerMetricTemplate;
  readonly isMultiform: boolean;
  readonly isDismountSubform: boolean;
  readonly columns: readonly PeerColumn[];
  readonly rows: readonly PeerMetricRow[];
  readonly confusableNotice: PeerConfusableNotice | null;
  readonly trebuchetFootnote: boolean;
  readonly freeSummonUnitId: number | null;
}
export interface ResolveUnitPeersOptions {
  readonly unitById?: Readonly<Record<number, Unit>>;
  readonly fam?: Families;
}
export interface PeerDuelSpec {
  readonly href: string;
  readonly civA: string;
  readonly civB: string;
  readonly age: number;
  readonly techs: TechSpec;
  readonly mode: Mode;
  readonly budget: number | null;
  readonly replacedFreeSummon: boolean;
}

const canonicalId = (id: number) => DUPLICATE_TO_CANONICAL[id] ?? id;
const unitIndex = (allUnits: readonly Unit[]): Record<number, Unit> => Object.fromEntries(allUnits.map((u) => [u.id, u]));
const ROLE_LABELS: Partial<Record<PeerColumnRole, string>> = { form: '另一形态', next: '下一阶', elite: '精锐升级', replace: '直接替换' };

function seriesRootId(unitId: number, byId: Readonly<Record<number, Unit>>, fam: Families): number {
  let current = byId[canonicalId(unitId)] ?? byId[unitId];
  if (!current) return unitId;
  for (let step = 0; step < 10; step++) {
    const nextId: number | null =
      current.from_ !== null && byId[current.from_] ? canonicalId(current.from_) : fam.baseOf[current.id] ? canonicalId(fam.baseOf[current.id]!.id) : null;
    if (nextId === null || nextId === current.id || !byId[nextId]) break;
    current = byId[nextId]!;
  }
  return current.id;
}

const archetypeOfOwner = (owner: Unit, byId: Readonly<Record<number, Unit>>, fam: Families): UnitPeerArchetype | null =>
  SERIES_BASE_ARCHETYPE[seriesRootId(owner.id, byId, fam)] ?? null;

export const isExcludedPeerUnit = (id: number): boolean => EXCLUDED_PEER_UNIT_IDS.has(id);

export function unitPeerArchetypeOf(unit: Unit, allUnits: readonly Unit[], options?: ResolveUnitPeersOptions): UnitPeerArchetype | null {
  const byId = options?.unitById ?? unitIndex(allUnits);
  const fam = options?.fam ?? buildFamilies(allUnits, byId);
  const resolved = resolveUnitOrForm(allUnits, byId, unit.id);
  if (!resolved || EXCLUDED_PEER_UNIT_IDS.has(resolved.owner.id)) return null;
  return MULTIFORM_PEERS[canonicalId(resolved.unit.id)]?.archetype ?? archetypeOfOwner(resolved.owner, byId, fam);
}

const roleLabel = (role: PeerColumnRole, crossAge: boolean, current: boolean, isSubform: boolean) =>
  current ? (isSubform ? '当前形态' : '当前单位') : role === 'anchor' ? (crossAge ? '跨代标杆' : '同龄标杆') : (ROLE_LABELS[role] ?? '同类竞品');

function resolveReferenceSelection(
  canonUnitId: number,
  canonOwnerId: number,
  archetype: UnitPeerArchetype,
  byId: Readonly<Record<number, Unit>>,
  fam: Families,
): readonly (readonly [number, PeerColumnRole])[] {
  const multiform = MULTIFORM_PEERS[canonUnitId];
  if (multiform)
    return [
      [multiform.siblingFormId, 'form'],
      [multiform.anchorId, 'anchor'],
      [multiform.peerId, 'peer'],
    ];
  if (EXPLICIT_PEERS[canonOwnerId]) return EXPLICIT_PEERS[canonOwnerId]!;
  const pool = ARCHETYPE_POOLS[archetype];
  const owner = byId[canonOwnerId];
  if (!pool || !owner) return [];
  const isImp = owner.age >= 4;
  const refs: [number, PeerColumnRole][] = [[isImp ? pool.anchor4 : pool.anchor3, 'anchor']];
  const eliteMap: Record<number, number> = {};
  for (const [baseIdText, elite] of Object.entries(fam.eliteOf)) eliteMap[canonicalId(Number(baseIdText))] ??= canonicalId(elite.id);
  if (!isImp && eliteMap[canonOwnerId]) refs.push([eliteMap[canonOwnerId]!, 'elite']);
  for (const candidate of isImp ? pool.pool4 : pool.pool3) {
    if (refs.length >= 3) break;
    if (candidate !== canonOwnerId && !refs.some(([id]) => id === candidate)) refs.push([candidate, 'peer']);
  }
  return refs;
}

function makeColumn(res: ResolvedUnitOrForm, role: PeerColumnRole, currentAge?: number): PeerColumn {
  const displayAge = displayUnitAge(res.unit.id, res.unit.age);
  const current = currentAge === undefined;
  const crossAgeWarning = !current && role !== 'next' && role !== 'elite' && displayAge > currentAge;
  return {
    id: res.unit.id,
    unit: res.unit,
    owner: res.owner,
    isSubform: res.isSubform,
    ...(res.alternate ? { formKind: res.alternate.kind } : {}),
    role,
    roleLabel: roleLabel(role, crossAgeWarning, current, res.isSubform),
    displayAge,
    crossAgeWarning,
  };
}

function confusableNoticeFor(unit: Unit, allUnits: readonly Unit[], byId: Readonly<Record<number, Unit>>): PeerConfusableNotice | null {
  if (!(PEER_CONFUSABLE_IDS as readonly number[]).includes(unit.id)) return null;
  const otherId = unit.id === 441 ? 1707 : 441;
  const other = resolveUnitOrForm(allUnits, byId, otherId)?.unit;
  return other
    ? {
        otherId,
        otherZh: other.zh,
        otherEn: other.en,
        title: `别和 ${other.zh}（${other.en}）混淆`,
        reason: PEER_CONFUSABLE_REASON,
        ctaLabel: `查看${other.zh}详情`,
      }
    : null;
}

/** 解析当前单位的同类对照表。返回 null 表示该单位属于六个显式排除项或资料无法安全闭合。 */
export function resolveUnitPeers(unit: Unit, allUnits: readonly Unit[], options?: ResolveUnitPeersOptions): PeerComparisonResult | null {
  const byId = options?.unitById ?? unitIndex(allUnits);
  const fam = options?.fam ?? buildFamilies(allUnits, byId);
  const resolved = resolveUnitOrForm(allUnits, byId, unit.id);
  if (!resolved || EXCLUDED_PEER_UNIT_IDS.has(resolved.owner.id)) return null;
  const canonUnitId = canonicalId(resolved.unit.id);
  const multiform = MULTIFORM_PEERS[canonUnitId];
  const archetype = multiform?.archetype ?? archetypeOfOwner(resolved.owner, byId, fam);
  if (!archetype) return null;
  const referenceIds = resolveReferenceSelection(canonUnitId, canonicalId(resolved.owner.id), archetype, byId, fam);
  if (referenceIds.length < 2) return null;

  const first = makeColumn({ ...resolved, unit }, 'current');
  const columns: PeerColumn[] = [first];
  const seenIds = new Set<number>([unit.id]);
  const seenEn = new Set<string>([unit.en]);
  for (const [referenceId, role] of referenceIds) {
    const ref = resolveUnitOrForm(allUnits, byId, referenceId);
    if (!ref || seenIds.has(ref.unit.id) || seenEn.has(ref.unit.en)) continue;
    seenIds.add(ref.unit.id);
    seenEn.add(ref.unit.en);
    columns.push(makeColumn(ref, role, first.displayAge));
  }
  if (columns.length < 3 || columns.length > 4) return null;

  const template = resolvePeerMetricTemplate(canonUnitId, archetype);
  const isMultiform = Boolean(multiform);
  return {
    archetype,
    archetypeZh: UNIT_PEER_ARCHETYPE_META[archetype].zh,
    template,
    isMultiform,
    isDismountSubform: resolved.isSubform && resolved.alternate?.kind === 'dismount',
    columns,
    rows: buildPeerMetricRows(archetype, template, columns, isMultiform),
    confusableNotice: confusableNoticeFor(unit, allUnits, byId),
    trebuchetFootnote: columns.some((c) => c.unit.id === 331),
    freeSummonUnitId: unit.id === 1260 ? 1260 : null,
  };
}

const duelMinAge = (owner: Pick<Unit, 'id' | 'age'>, civ: string) =>
  owner.id === SPEARMAN_UNIT_ID && civ !== 'Armenians' ? Math.max(owner.age, 2) : owner.age;

export const resolveDefaultPeerPkCandidate = (candidates: readonly PeerColumn[], isMultiform: boolean): PeerColumn | undefined =>
  isMultiform ? (candidates.find((c) => c.role === 'anchor') ?? candidates.find((c) => c.role !== 'form') ?? candidates[0]) : candidates[0];

/** 构造同类对照一键带入单位 PK 的规范 URL 与摘要参数。 */
export function buildPeerDuelSpec(colA: PeerColumn, colB: PeerColumn, unitById: Readonly<Record<number, Unit>>, contextCiv?: string): PeerDuelSpec | null {
  if (!unitHasNormalAttack({ atks: safeAtks(colA.unit) }) || !unitHasNormalAttack({ atks: safeAtks(colB.unit) })) return null;
  const effUidA = replaceDuelUnitId(colA.id);
  const effUidB = replaceDuelUnitId(colB.id);
  const effOwnerA = unitById[replaceDuelUnitId(colA.owner.id)] ?? colA.owner;
  const effOwnerB = unitById[replaceDuelUnitId(colB.owner.id)] ?? colB.owner;
  const civA = contextCiv && effOwnerA.civs.includes(contextCiv) ? contextCiv : effOwnerA.civs[0]!;
  const civB = effOwnerB.civs.includes(civA) ? civA : contextCiv && effOwnerB.civs.includes(contextCiv) ? contextCiv : effOwnerB.civs[0]!;
  const age = Math.max(1, Math.min(4, Math.max(duelMinAge(effOwnerA, civA), duelMinAge(effOwnerB, civB))));
  const techs: TechSpec = age === 4 ? 'f' : 'c';
  const isLim = (u: Unit) => typeof u.trainLimit === 'number' && Number.isFinite(u.trainLimit) && u.trainLimit > 0;
  const single = colA.unit.rof <= 0 || colB.unit.rof <= 0 || isLim(colA.unit) || isLim(colB.unit);
  const mode: Mode = single ? '1' : 'r';
  const params = new URLSearchParams({
    a: fmtSide({ uid: effUidA, civ: civA, age, ageSet: true, techs }),
    b: fmtSide({ uid: effUidB, civ: civB, age, ageSet: true, techs }),
    m: mode,
    ...(single ? {} : { bud: String(DUEL_NUMERIC_BOUNDS.bud.def) }),
  });
  return {
    href: `/duel?${params}`,
    civA,
    civB,
    age,
    techs,
    mode,
    budget: single ? null : DUEL_NUMERIC_BOUNDS.bud.def,
    replacedFreeSummon: colA.id !== effUidA || colB.id !== effUidB,
  };
}

/** 牧师战士手动选对手次级入口：只预填 A 方，B 方由单位 PK 页按默认回落。 */
export function buildPeerManualDuelHref(colA: PeerColumn, contextCiv?: string): string | null {
  if (!unitHasNormalAttack({ atks: safeAtks(colA.unit) })) return null;
  const civA = contextCiv && colA.owner.civs.includes(contextCiv) ? contextCiv : colA.owner.civs[0]!;
  const age = Math.max(1, Math.min(4, duelMinAge(colA.owner, civA)));
  return `/duel?${new URLSearchParams({ a: fmtSide({ uid: colA.id, civ: civA, age, ageSet: true, techs: age === 4 ? 'f' : 'c' }) })}`;
}
