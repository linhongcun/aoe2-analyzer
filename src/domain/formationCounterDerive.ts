import { CUMAN_MERCENARY_KIPCHAK_ID } from './gameIds';
import type { CivFormationRoute, FormationCatalog } from './civFormations';
import {
  BOMBARD_CANNON_UNIT_ID,
  ENEMY_THREAT_KINDS,
  ENEMY_THREAT_LABELS,
  TREBUCHET_UNIT_ID,
  type EnemyIntel,
  type EnemyThreatKind,
} from './formationEnemyCatalog';
import type {
  CivFormationCountersData,
  CounterMatchResult,
  OptionalFieldDropSpec,
  ResolvedCounterProposal,
  SingleThreatOverride,
} from './formationCounters';
import type { Unit } from './types';
import { unitAvailable } from './unitAvailability';
import { hasCls, isCA, isCamel, isFootArcher, isGun, isInf, isSkirm } from './unitClass';

export interface EnemyUnitClassification {
  readonly unitId: number;
  readonly rawKind: EnemyThreatKind | null;
  readonly effectiveGenericKind: EnemyThreatKind | null;
  readonly specialTags: readonly string[];
  readonly blockedGenericKinds: readonly EnemyThreatKind[];
  readonly explain?: string;
}

const unique = (ids: readonly number[]) => [...new Set(ids)];

export function sameIdList(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((id, idx) => id === b[idx]);
}

function makeDropSpec(unitId: number): OptionalFieldDropSpec {
  if (unitId === TREBUCHET_UNIT_ID) {
    return {
      unitId,
      toggleLabel: '另行停补巨型投石机',
      restoreLabel: '恢复巨型投石机',
      note: '暂不拆防时可单独停补巨型投石机；不会自动从当前组合中删去。',
      requireAdopted: false,
    };
  }
  return {
    unitId,
    toggleLabel: '另行停补手推炮',
    restoreLabel: '恢复手推炮',
    note: '暂不拆防或不对炮时可单独停补手推炮；不会自动从当前组合中删去。',
    requireAdopted: false,
  };
}

export function classifyEnemyUnit(unit: Unit, data: CivFormationCountersData): EnemyUnitClassification {
  const specialTags: string[] = [];
  const blocked = new Set<EnemyThreatKind>();
  let explain: string | undefined;

  for (const tag of data.specialUnitTags) {
    if (!tag.unitIds.includes(unit.id)) continue;
    specialTags.push(tag.tag);
    for (const kind of tag.blockGenericKind ?? []) blocked.add(kind);
    if (!explain && tag.blockGenericKind?.length) explain = tag.explain;
  }

  if (unit.id === TREBUCHET_UNIT_ID) {
    if (!specialTags.includes('trebuchet')) specialTags.push('trebuchet');
    blocked.add('siege');
  }
  if (isGun(unit)) {
    if (!specialTags.includes('gunpowder')) specialTags.push('gunpowder');
    blocked.add('archer');
    blocked.add('infantry');
  }
  if (isCA(unit)) {
    if (!specialTags.includes('cav-archer')) specialTags.push('cav-archer');
    blocked.add('archer');
    blocked.add('rush');
  }
  if (isCamel(unit)) {
    if (!specialTags.includes('camel')) specialTags.push('camel');
    blocked.add('rush');
  }
  if (hasCls(unit, 5)) {
    if (!specialTags.includes('elephant')) specialTags.push('elephant');
    blocked.add('rush');
  }

  let rawKind: EnemyThreatKind | null = null;
  if (hasCls(unit, 20)) rawKind = 'siege';
  else if (isSkirm(unit)) rawKind = 'skirm';
  else if (hasCls(unit, 27)) rawKind = 'spear';
  else if (isFootArcher(unit) && !isSkirm(unit)) rawKind = 'archer';
  else if (hasCls(unit, 8) && !isCA(unit) && !isGun(unit)) rawKind = 'rush';
  else if (isInf(unit) && !hasCls(unit, 27) && unit.rng <= 1) rawKind = 'infantry';

  const effectiveGenericKind = rawKind && !blocked.has(rawKind) ? rawKind : null;
  return {
    unitId: unit.id,
    rawKind,
    effectiveGenericKind,
    specialTags,
    blockedGenericKinds: [...blocked],
    ...(explain ? { explain } : {}),
  };
}

function firstAvailable(catalog: FormationCatalog, civ: string, age: 2 | 3 | 4, candidates: readonly number[]): number | null {
  for (const uid of candidates) {
    if (uid === CUMAN_MERCENARY_KIPCHAK_ID) continue;
    if (catalog.core.unitById[uid] && unitAvailable(catalog, civ, uid, age)) return uid;
  }
  return null;
}

function findMatchingOverride(
  data: CivFormationCountersData,
  civ: string,
  age: 2 | 3 | 4,
  route: CivFormationRoute,
  baseUnits: readonly number[],
  kind: EnemyThreatKind,
): SingleThreatOverride | null {
  let best: SingleThreatOverride | null = null;
  let bestScore = -1;
  for (const ov of data.singleThreatOverrides) {
    if (ov.civ !== civ || ov.age !== age || ov.kind !== kind) continue;
    if (ov.routeId && ov.routeId !== route.id) continue;
    if (ov.ourMustInclude && !ov.ourMustInclude.every((id) => baseUnits.includes(id))) continue;
    const score = (ov.routeId ? 10 : 0) + (ov.ourMustInclude ? 5 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = ov;
    }
  }
  return best;
}

function unitZh(catalog: FormationCatalog, uid: number): string {
  return catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`;
}

function isAntiCav(unit: Unit): boolean {
  return hasCls(unit, 27) || isCamel(unit) || unit.id === 868 || unit.id === 879 || unit.id === 2586 || unit.id === 2587;
}

function isAntiArcher(unit: Unit): boolean {
  return isSkirm(unit) || unit.id === 1749 || unit.id === 1747 || unit.id === 761 || unit.id === 759 || unit.id === 555 || unit.id === 41 || unit.id === 1131 || unit.id === 1130 || unit.id === 1751 || unit.id === 1012;
}

function isAntiSkirm(unit: Unit): boolean {
  if (unit.rng > 1) return false;
  if (hasCls(unit, 27)) return false;
  return hasCls(unit, 8) || hasCls(unit, 5) || isCamel(unit) || hasCls(unit, 1);
}

function isAntiSpear(unit: Unit): boolean {
  if (unit.id === TREBUCHET_UNIT_ID || unit.id === BOMBARD_CANNON_UNIT_ID) return false;
  return unit.rng >= 3 || (isInf(unit) && !hasCls(unit, 27) && unit.rng <= 1 && [75, 77, 567, 473, 560, 726, 2701, 2704].includes(unit.id));
}

function isAntiInfantry(unit: Unit): boolean {
  if (unit.id === TREBUCHET_UNIT_ID) return false;
  if (isFootArcher(unit) && !isSkirm(unit)) return true;
  if (isCA(unit) || (isGun(unit) && unit.id !== BOMBARD_CANNON_UNIT_ID)) return true;
  return [279, 542, 280, 588, 553, 40, 726, 531, 567, 771, 1761, 1911, 2581, 829, 1907, 1904, 1952].includes(unit.id);
}

function isAntiSiege(unit: Unit, age: 2 | 3 | 4): boolean {
  if (unit.id === BOMBARD_CANNON_UNIT_ID) return true;
  if (age === 2) return unit.rng <= 1 && (hasCls(unit, 8) || hasCls(unit, 1));
  if (unit.rng <= 1 && (hasCls(unit, 8) || hasCls(unit, 29) || [2552, 2554, 1749, 1751].includes(unit.id))) return true;
  return false;
}

function computeGenericSingleProposal(
  civ: string,
  age: 2 | 3 | 4,
  baseUnits: readonly number[],
  kind: EnemyThreatKind,
  catalog: FormationCatalog,
): { readonly action: 'keep' | 'add' | 'replace'; readonly focusId: number; readonly proposedUnits: number[]; readonly addedIds: number[]; readonly pausedIds: number[] } {
  const units = baseUnits.map((id) => catalog.core.unitById[id]).filter((u): u is Unit => Boolean(u));

  const keepWith = (focusId: number) => ({
    action: 'keep' as const,
    focusId,
    proposedUnits: [...baseUnits],
    addedIds: [] as number[],
    pausedIds: [] as number[],
  });

  if (kind === 'rush') {
    const existing = units.find(isAntiCav);
    if (existing) return keepWith(existing.id);
    const pool = age === 2 ? [358, 93, 1755] : age === 3 ? [359, 358, 329, 93] : [359, 358, 207, 330, 329];
    const picked = firstAvailable(catalog, civ, age, pool);
    if (!picked) return keepWith(baseUnits[0]!);
    if (civ === 'Turks' && age === 4 && baseUnits.includes(441)) {
      return {
        action: 'replace',
        focusId: picked,
        proposedUnits: baseUnits.map((id) => (id === 441 ? picked : id)),
        addedIds: [picked],
        pausedIds: [441],
      };
    }
    return { action: 'add', focusId: picked, proposedUnits: unique([...baseUnits, picked]), addedIds: [picked], pausedIds: [] };
  }

  if (kind === 'archer') {
    const existing = units.find(isAntiArcher);
    if (existing) return keepWith(existing.id);
    if (civ === 'Turks' && age >= 3) {
      const raider = units.find((u) => u.id === 441 || u.id === 546);
      if (raider) return keepWith(raider.id);
    }
    const pool = age === 2 ? [7] : age === 3 ? [6, 1751, 7] : [1155, 6, 1749, 1751];
    const picked = firstAvailable(catalog, civ, age, pool);
    if (!picked) return keepWith(baseUnits[0]!);
    const pureArcher = units.find((u) => (isFootArcher(u) && !isSkirm(u)) || isCA(u));
    if (pureArcher && (baseUnits.length === 1 || (baseUnits.length === 2 && units.some(isAntiCav)))) {
      return {
        action: 'replace',
        focusId: picked,
        proposedUnits: baseUnits.map((id) => (id === pureArcher.id ? picked : id)),
        addedIds: [picked],
        pausedIds: [pureArcher.id],
      };
    }
    return { action: 'add', focusId: picked, proposedUnits: unique([...baseUnits, picked]), addedIds: [picked], pausedIds: [] };
  }

  if (kind === 'skirm') {
    const existing = units.find(isAntiSkirm);
    if (existing) return keepWith(existing.id);
    const pool = age === 2 ? [448, 751, 2588, 75] : age === 3 ? [546, 448, 753, 2552, 77] : [441, 546, 752, 2554, 567];
    const picked = firstAvailable(catalog, civ, age, pool);
    if (!picked) return keepWith(baseUnits[0]!);
    return { action: 'add', focusId: picked, proposedUnits: unique([...baseUnits, picked]), addedIds: [picked], pausedIds: [] };
  }

  if (kind === 'spear') {
    const existing = units.find(isAntiSpear);
    if (existing) return keepWith(existing.id);
    const pool = age === 2 ? [4, 7] : age === 3 ? [24, 6, 4] : [492, 5, 474, 24, 6];
    const picked = firstAvailable(catalog, civ, age, pool);
    if (!picked) return keepWith(baseUnits[0]!);
    return { action: 'add', focusId: picked, proposedUnits: unique([...baseUnits, picked]), addedIds: [picked], pausedIds: [] };
  }

  if (kind === 'infantry') {
    const existing = units.find(isAntiInfantry);
    if (existing) return keepWith(existing.id);
    const pool = age === 2 ? [4, 7] : age === 3 ? [24, 5, 39, 771, 6] : [492, 5, 474, 531, 771, 24, 6];
    const picked = firstAvailable(catalog, civ, age, pool);
    if (!picked) return keepWith(baseUnits[0]!);
    return { action: 'add', focusId: picked, proposedUnits: unique([...baseUnits, picked]), addedIds: [picked], pausedIds: [] };
  }

  // siege
  const existing = units.find((u) => isAntiSiege(u, age));
  if (existing) return keepWith(existing.id);
  const pool = age === 2 ? [448, 751, 2588, 75] : age === 3 ? [546, 448, 753, 2552, 38] : [36, 441, 546, 752, 2554, 567];
  const picked = firstAvailable(catalog, civ, age, pool);
  if (!picked) return keepWith(baseUnits[0]!);
  return { action: 'add', focusId: picked, proposedUnits: unique([...baseUnits, picked]), addedIds: [picked], pausedIds: [] };
}

export function deriveSingleThreatCounter({
  ourCiv,
  ourAge,
  route,
  baseUnits,
  kind,
  enemy,
  data,
  catalog,
  basis = 'by-category',
}: {
  ourCiv: string;
  ourAge: 2 | 3 | 4;
  route: CivFormationRoute;
  baseUnits: readonly number[];
  kind: EnemyThreatKind;
  enemy: EnemyIntel;
  data: CivFormationCountersData;
  catalog: FormationCatalog;
  basis?: CounterMatchResult['basis'];
}): CounterMatchResult {
  const tpl = data.threatTemplates[kind];

  if (enemy.mode === 'kind' && enemy.wing !== undefined) {
    const wingLabel = ENEMY_THREAT_LABELS[enemy.wing];
    return {
      basis: 'partial',
      basisLabel: '部分覆盖 · 策略建议',
      coverage: 'partial',
      ruleId: `dual-kind:${kind}+${enemy.wing}`,
      headline: `先分清${tpl.label}与${wingLabel}的前后排分工`,
      reason: `只报两个大类时敌方文明、时代与具体兵阶未知。先按「${tpl.label}」处理主要威胁：${tpl.actionGuide}`,
      invalidWhen: `确认对方具体兵种与时代后再重判；${tpl.pivotWhen}`,
      proposal: null,
      reviewIssue: 2178,
      evidenceNote: '大类双类仅提示待确认的分工和限制，不套具体文明、不生成示例对手。',
    };
  }

  if (kind === 'siege' && ourAge === 2 && enemy.mode === 'kind' && !enemy.exampleActive) {
    return {
      basis: 'insufficient',
      basisLabel: '条件不足 · 策略建议',
      coverage: 'insufficient',
      ruleId: 'feudal-siege-unconfirmed',
      headline: '先确认攻城器型号和护卫',
      reason: '封建时代常规文明无法制造投石车，仅库曼可造攻城锤。型号与护卫未确认前，不提供具体换兵动作。',
      invalidWhen: '若已侦察到库曼攻城锤，可手动选用右侧示例或填入具体敌情再看拆锤方案。',
      proposal: null,
      reviewIssue: 2178,
      evidenceNote: '封建攻城限定核验：禁止将库曼封建攻城锤外推到其他文明。',
    };
  }

  const override = findMatchingOverride(data, ourCiv, ourAge, route, baseUnits, kind);
  let action: 'keep' | 'add' | 'replace';
  let focusId: number;
  let proposedUnits = [...baseUnits];
  let addedIds: number[] = [];
  let pausedIds: number[] = [];
  let overrideNote: string | undefined;
  let explicitPauseId: number | undefined;

  if (override) {
    overrideNote = override.note;
    if (override.pauseUnitIds?.length) {
      explicitPauseId = override.pauseUnitIds.find((id) => (id === 36 || id === 331) && baseUnits.includes(id));
    }
    const targetOk =
      override.targetUnitId !== undefined &&
      override.targetUnitId !== CUMAN_MERCENARY_KIPCHAK_ID &&
      Boolean(catalog.core.unitById[override.targetUnitId]) &&
      unitAvailable(catalog, ourCiv, override.targetUnitId, ourAge);

    if (override.action === 'replace' && targetOk && override.targetUnitId !== undefined) {
      const rep = override.replaceUnitId;
      if (rep !== undefined && baseUnits.includes(rep)) {
        proposedUnits = unique(baseUnits.map((id) => (id === rep ? override.targetUnitId! : id)));
        pausedIds = [rep];
      } else {
        proposedUnits = unique([...baseUnits, override.targetUnitId]);
      }
      addedIds = proposedUnits.includes(override.targetUnitId) && !baseUnits.includes(override.targetUnitId) ? [override.targetUnitId] : [];
      focusId = override.targetUnitId;
      action = pausedIds.length ? 'replace' : addedIds.length ? 'add' : 'keep';
    } else if (override.action === 'add' && targetOk && override.targetUnitId !== undefined) {
      if (!baseUnits.includes(override.targetUnitId)) {
        proposedUnits = unique([...baseUnits, override.targetUnitId]);
        addedIds = [override.targetUnitId];
        action = 'add';
      } else {
        action = 'keep';
      }
      focusId = override.targetUnitId;
    } else {
      action = 'keep';
      focusId = override.targetUnitId && baseUnits.includes(override.targetUnitId) ? override.targetUnitId : baseUnits[0]!;
    }
  } else {
    const generic = computeGenericSingleProposal(ourCiv, ourAge, baseUnits, kind, catalog);
    action = generic.action;
    focusId = generic.focusId;
    proposedUnits = generic.proposedUnits;
    addedIds = generic.addedIds;
    pausedIds = generic.pausedIds;
  }

  // Secondary safety gate: every unit must be available at (ourCiv, ourAge) and never 1260
  const legalProposed = proposedUnits.filter((uid) => uid !== CUMAN_MERCENARY_KIPCHAK_ID && catalog.core.unitById[uid] && unitAvailable(catalog, ourCiv, uid, ourAge));
  if (legalProposed.length) proposedUnits = legalProposed;
  else proposedUnits = [...baseUnits];

  const unchanged = sameIdList(proposedUnits, baseUnits);
  const dropUnitId =
    explicitPauseId ??
    (proposedUnits.length > 1
      ? proposedUnits.includes(TREBUCHET_UNIT_ID)
        ? TREBUCHET_UNIT_ID
        : kind !== 'siege' && proposedUnits.includes(BOMBARD_CANNON_UNIT_ID)
          ? BOMBARD_CANNON_UNIT_ID
          : undefined
      : undefined);

  const focusName = unitZh(catalog, focusId);
  const headline = unchanged
    ? `继续用${focusName}`
    : action === 'replace'
      ? `换用${focusName}，停补${pausedIds.map((id) => unitZh(catalog, id)).join('、')}`
      : `补入${focusName}`;

  const reason = overrideNote ? `${overrideNote}${tpl.actionGuide}` : tpl.actionGuide;
  const basisLabel =
    basis === 'by-unit'
      ? '按所选兵种 · 策略建议'
      : basis === 'partial'
        ? '部分覆盖 · 策略建议'
        : basis === 'insufficient'
          ? '条件不足 · 策略建议'
          : '按大类推演 · 策略建议';

  const proposal: ResolvedCounterProposal = {
    proposedUnits,
    unchanged,
    addedIds: unchanged ? [] : addedIds,
    pausedIds: unchanged ? [] : pausedIds,
    ...(dropUnitId !== undefined ? { optionalFieldDrop: makeDropSpec(dropUnitId) } : {}),
  };

  return {
    basis,
    basisLabel,
    coverage: basis === 'partial' ? 'partial' : basis === 'insufficient' ? 'insufficient' : 'full',
    ruleId: override ? `override:${ourCiv}:${ourAge}:${route.id}:${kind}` : `single:${ourCiv}:${ourAge}:${kind}`,
    headline,
    reason,
    invalidWhen: tpl.pivotWhen,
    proposal,
    reviewIssue: 2178,
    evidenceNote: overrideNote
      ? '文明专项规则，按当前版本数据核验可用性与费用。'
      : '单项通用规则按当前文明和时代实时核验；具体成对对位优先于大类推演。',
  };
}

/** 枚举某条路线所有已核实合法有序组合（用于 hold 白名单校验，防伪造行序或任意兵种）。 */
export function routeVerifiedCombinations(
  civ: string,
  age: 2 | 3 | 4,
  route: CivFormationRoute,
  data: CivFormationCountersData,
  catalog: FormationCatalog,
): number[][] {
  const seen = new Set<string>();
  const out: number[][] = [];
  const push = (ids: readonly number[]) => {
    if (!ids.length) return;
    if (!ids.every((uid) => uid !== CUMAN_MERCENARY_KIPCHAK_ID && catalog.core.unitById[uid] && unitAvailable(catalog, civ, uid, age))) return;
    const key = ids.join('.');
    if (seen.has(key)) return;
    seen.add(key);
    out.push([...ids]);
  };

  // 1. All route legal choice groups
  const groups = route.units.choices?.length ? route.units.choices : [[]];
  for (const g of groups) {
    push(unique([...route.units.core, ...g]));
  }

  // 2. All specific matchup proposals for this route
  const dropCandidates = new Map<string, Set<number>>();
  const recordDrop = (ids: readonly number[], dropUid: number) => {
    const key = ids.join('.');
    let set = dropCandidates.get(key);
    if (!set) {
      set = new Set<number>();
      dropCandidates.set(key, set);
    }
    set.add(dropUid);
  };
  const routeSpecificRules = data.specificMatchups.filter(
    (rule) => rule.ourCiv === civ && rule.ourAge === age && !rule.excluded && (!rule.ourRouteIds || rule.ourRouteIds.includes(route.id)),
  );

  for (const rule of routeSpecificRules) {
    if (rule.proposal?.proposedUnits.length) {
      push(rule.proposal.proposedUnits);
      if (rule.proposal.optionalFieldDrop) {
        recordDrop(rule.proposal.proposedUnits, rule.proposal.optionalFieldDrop.unitId);
      }
    }
  }

  // 3. Deterministic closure across single-threat derivations & optionalFieldDrop (covers multi-hop hold + adopt)
  const MAX_VERIFIED_COMBOS = 128;
  for (let idx = 0; idx < out.length && out.length < MAX_VERIFIED_COMBOS; idx += 1) {
    const combo = out[idx]!;
    const drops = dropCandidates.get(combo.join('.'));
    if (drops) {
      for (const dropUid of drops) {
        if (combo.includes(dropUid) && combo.length > 1) push(combo.filter((id) => id !== dropUid));
      }
    }
    for (const rule of routeSpecificRules) {
      const drop = rule.proposal?.optionalFieldDrop;
      if (!drop || drop.requireAdopted) continue;
      if (rule.ourMustInclude && !rule.ourMustInclude.every((id) => combo.includes(id))) continue;
      if (combo.includes(drop.unitId) && combo.length > 1) push(combo.filter((id) => id !== drop.unitId));
    }
    for (const kind of ENEMY_THREAT_KINDS) {
      const res = deriveSingleThreatCounter({
        ourCiv: civ,
        ourAge: age,
        route,
        baseUnits: combo,
        kind,
        enemy: { mode: 'kind', kind, exampleActive: kind === 'siege' && age === 2 },
        data,
        catalog,
      });
      if (res.proposal?.proposedUnits.length) {
        push(res.proposal.proposedUnits);
        const drop = res.proposal.optionalFieldDrop;
        if (drop) {
          recordDrop(res.proposal.proposedUnits, drop.unitId);
          if (res.proposal.proposedUnits.includes(drop.unitId) && res.proposal.proposedUnits.length > 1) {
            push(res.proposal.proposedUnits.filter((id) => id !== drop.unitId));
          }
          if (!drop.requireAdopted && combo.includes(drop.unitId) && combo.length > 1) {
            push(combo.filter((id) => id !== drop.unitId));
          }
        }
      }
    }
  }

  return out;
}
