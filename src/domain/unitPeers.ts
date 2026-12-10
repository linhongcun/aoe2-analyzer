/** Issue 1811 单位同类对照解析与单位 PK 带入规格。纯领域函数，目录数据全部由调用方传入。 */
import { displayUnitAge, SPEARMAN_UNIT_ID } from './availabilityAge';
import { buildFamilies, type Families } from './family';
import { replaceDuelUnitId } from './duelBudget';
import { unitHasNormalAttack } from './duelFighter';
import { DUEL_NUMERIC_BOUNDS } from './duelParams';
import { fmtSide, type Mode, type TechSpec } from './duelState';
import type { Unit, UnitForm } from './types';
import { resolveUnitOrForm } from './unitForm';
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

function unitIndex(allUnits: readonly Unit[]): Record<number, Unit> {
  const byId: Record<number, Unit> = {};
  allUnits.forEach((unit) => {
    byId[unit.id] = unit;
  });
  return byId;
}

function seriesRootId(unitId: number, byId: Readonly<Record<number, Unit>>, fam: Families): number {
  const initial = byId[canonicalId(unitId)] ?? byId[unitId];
  if (!initial) return unitId;
  let current: Unit = initial;
  for (let step = 0; step < 10; step++) {
    let nextId: number | null = null;
    if (current.from_ !== null && byId[current.from_]) nextId = canonicalId(current.from_);
    else if (fam.baseOf[current.id]) nextId = canonicalId(fam.baseOf[current.id]!.id);
    if (nextId === null || nextId === current.id) break;
    const nextUnit: Unit | undefined = byId[nextId];
    if (!nextUnit) break;
    current = nextUnit;
  }
  return current.id;
}

function canonicalEliteMap(fam: Families): Readonly<Record<number, number>> {
  const out: Record<number, number> = {};
  for (const [baseIdText, elite] of Object.entries(fam.eliteOf)) {
    const baseId = canonicalId(Number(baseIdText));
    const eliteId = canonicalId(elite.id);
    out[baseId] ??= eliteId;
  }
  return out;
}

function archetypeOfOwner(owner: Unit, byId: Readonly<Record<number, Unit>>, fam: Families): UnitPeerArchetype | null {
  const rootId = seriesRootId(owner.id, byId, fam);
  return SERIES_BASE_ARCHETYPE[rootId] ?? null;
}

export function isExcludedPeerUnit(id: number): boolean {
  return EXCLUDED_PEER_UNIT_IDS.has(id);
}

export function unitPeerArchetypeOf(unit: Unit, allUnits: readonly Unit[], options?: ResolveUnitPeersOptions): UnitPeerArchetype | null {
  const byId = options?.unitById ?? unitIndex(allUnits);
  const fam = options?.fam ?? buildFamilies(allUnits, byId);
  const resolved = resolveUnitOrForm(allUnits, byId, unit.id);
  if (!resolved || EXCLUDED_PEER_UNIT_IDS.has(resolved.owner.id)) return null;
  const canonUnitId = canonicalId(resolved.unit.id);
  return MULTIFORM_PEERS[canonUnitId]?.archetype ?? archetypeOfOwner(resolved.owner, byId, fam);
}

function roleLabel(role: PeerColumnRole, crossAge: boolean, current: boolean, isSubform: boolean): string {
  if (current) return isSubform ? '当前形态' : '当前单位';
  if (role === 'form') return '另一形态';
  if (role === 'anchor') return crossAge ? '跨代标杆' : '同龄标杆';
  if (role === 'next') return '下一阶';
  if (role === 'elite') return '精锐升级';
  if (role === 'replace') return '直接替换';
  return '同类竞品';
}

function resolveReferenceSelection(
  canonUnitId: number,
  canonOwnerId: number,
  archetype: UnitPeerArchetype,
  byId: Readonly<Record<number, Unit>>,
  fam: Families,
): readonly (readonly [number, PeerColumnRole])[] {
  const multiform = MULTIFORM_PEERS[canonUnitId];
  if (multiform) {
    return [
      [multiform.siblingFormId, 'form'],
      [multiform.anchorId, 'anchor'],
      [multiform.peerId, 'peer'],
    ] as const;
  }
  const explicit = EXPLICIT_PEERS[canonOwnerId];
  if (explicit) return explicit;
  const pool = ARCHETYPE_POOLS[archetype];
  const owner = byId[canonOwnerId];
  if (!pool || !owner) return [];
  const isImp = owner.age >= 4;
  const refs: [number, PeerColumnRole][] = [[isImp ? pool.anchor4 : pool.anchor3, 'anchor']];
  const eliteId = canonicalEliteMap(fam)[canonOwnerId];
  if (!isImp && eliteId) refs.push([eliteId, 'elite']);
  for (const candidate of isImp ? pool.pool4 : pool.pool3) {
    if (refs.length >= 3) break;
    if (candidate === canonOwnerId || refs.some(([id]) => id === candidate)) continue;
    refs.push([candidate, 'peer']);
  }
  return refs;
}

function confusableNoticeFor(unit: Unit, allUnits: readonly Unit[], byId: Readonly<Record<number, Unit>>): PeerConfusableNotice | null {
  if (!(PEER_CONFUSABLE_IDS as readonly number[]).includes(unit.id)) return null;
  const otherId = unit.id === 441 ? 1707 : 441;
  const resolved = resolveUnitOrForm(allUnits, byId, otherId);
  const other = resolved?.unit;
  if (!other) return null;
  return {
    otherId,
    otherZh: other.zh,
    otherEn: other.en,
    title: `别和 ${other.zh}（${other.en}）混淆`,
    reason: PEER_CONFUSABLE_REASON,
    ctaLabel: `查看${other.zh}详情`,
  };
}

/** 解析当前单位的同类对照表。返回 null 表示该单位属于六个显式排除项或资料无法安全闭合。 */
export function resolveUnitPeers(unit: Unit, allUnits: readonly Unit[], options?: ResolveUnitPeersOptions): PeerComparisonResult | null {
  const byId = options?.unitById ?? unitIndex(allUnits);
  const fam = options?.fam ?? buildFamilies(allUnits, byId);
  const resolved = resolveUnitOrForm(allUnits, byId, unit.id);
  if (!resolved || EXCLUDED_PEER_UNIT_IDS.has(resolved.owner.id)) return null;
  const { owner, isSubform } = resolved;
  const canonUnitId = canonicalId(resolved.unit.id);
  const canonOwnerId = canonicalId(owner.id);
  const multiform = MULTIFORM_PEERS[canonUnitId];
  const archetype = multiform?.archetype ?? archetypeOfOwner(owner, byId, fam);
  if (!archetype) return null;
  const referenceIds = resolveReferenceSelection(canonUnitId, canonOwnerId, archetype, byId, fam);
  if (referenceIds.length < 2) return null;

  const currentDisplayAge = displayUnitAge(unit.id, unit.age);
  const columns: PeerColumn[] = [
    {
      id: unit.id,
      unit,
      owner,
      isSubform,
      ...(resolved.alternate ? { formKind: resolved.alternate.kind } : {}),
      role: 'current',
      roleLabel: roleLabel('current', false, true, isSubform),
      displayAge: currentDisplayAge,
      crossAgeWarning: false,
    },
  ];
  const seenIds = new Set<number>([unit.id]);
  const seenEn = new Set<string>([unit.en]);
  for (const [referenceId, role] of referenceIds) {
    const reference = resolveUnitOrForm(allUnits, byId, referenceId);
    if (!reference || seenIds.has(reference.unit.id) || seenEn.has(reference.unit.en)) continue;
    seenIds.add(reference.unit.id);
    seenEn.add(reference.unit.en);
    const refDisplayAge = displayUnitAge(reference.unit.id, reference.unit.age);
    const crossAgeWarning = role !== 'next' && role !== 'elite' && refDisplayAge > currentDisplayAge;
    columns.push({
      id: reference.unit.id,
      unit: reference.unit,
      owner: reference.owner,
      isSubform: reference.isSubform,
      ...(reference.alternate ? { formKind: reference.alternate.kind } : {}),
      role,
      roleLabel: roleLabel(role, crossAgeWarning, false, reference.isSubform),
      displayAge: refDisplayAge,
      crossAgeWarning,
    });
  }
  if (columns.length < 3 || columns.length > 4) return null;

  const template = resolvePeerMetricTemplate(canonUnitId, archetype);
  const isMultiform = Boolean(multiform);
  const rows = buildPeerMetricRows(archetype, template, columns, isMultiform);
  return {
    archetype,
    archetypeZh: UNIT_PEER_ARCHETYPE_META[archetype].zh,
    template,
    isMultiform,
    isDismountSubform: isSubform && resolved.alternate?.kind === 'dismount',
    columns,
    rows,
    confusableNotice: confusableNoticeFor(unit, allUnits, byId),
    trebuchetFootnote: columns.some((column) => column.unit.id === 331),
    freeSummonUnitId: unit.id === 1260 ? 1260 : null,
  };
}

function duelMinAge(owner: Pick<Unit, 'id' | 'age'>, civ: string): number {
  return owner.id === SPEARMAN_UNIT_ID && civ !== 'Armenians' ? Math.max(owner.age, 2) : owner.age;
}

/** 解析一键 PK 栏默认参照对手：多形态优先选中同龄标杆（其次任意非姊妹形态），非多形态保持首项零回归。 */
export function resolveDefaultPeerPkCandidate(candidates: readonly PeerColumn[], isMultiform: boolean): PeerColumn | undefined {
  if (!isMultiform) return candidates[0];
  return candidates.find((column) => column.role === 'anchor') ?? candidates.find((column) => column.role !== 'form') ?? candidates[0];
}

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
  const suicide = colA.unit.rof <= 0 || colB.unit.rof <= 0;
  const uniqueHero = colA.unit.cls.includes(36) || colB.unit.cls.includes(36);
  const single = suicide || uniqueHero;
  const mode: Mode = single ? '1' : 'r';
  const params = new URLSearchParams({
    a: fmtSide({ uid: effUidA, civ: civA, age, ageSet: true, techs }),
    b: fmtSide({ uid: effUidB, civ: civB, age, ageSet: true, techs }),
    m: mode,
    ...(single ? {} : { bud: String(DUEL_NUMERIC_BOUNDS.bud.def) }),
  });
  return {
    href: `/duel?${params.toString()}`,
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
  const techs: TechSpec = age === 4 ? 'f' : 'c';
  const params = new URLSearchParams({ a: fmtSide({ uid: colA.id, civ: civA, age, ageSet: true, techs }) });
  return `/duel?${params.toString()}`;
}
