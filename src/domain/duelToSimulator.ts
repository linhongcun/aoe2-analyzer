/**
 * 单位 PK → 科技模拟器（0-HTK 体检 Tab）纯域防错映射（issue 2619）。
 * 严禁静态导入 sim2d/*、armyResearch、core.ts 或 React。
 */
import { civByEn } from '../data';
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import { unitRelicBonus } from './effects';
import { isDuelExcludedUnit } from './gameIds';
import { prereqChain } from './prereq';
import { resolveAuditOpponentAllowedTechs } from './simTechAuditAllowed';
import type { SimContext } from './simulator';
import { hasInvalidUnitCombatData, pruneTechsForTarget } from './simWorkbench';
import { encodeSimWorkbenchQuery } from './simWorkbenchCodec';
import type { Tech, Unit } from './types';
import { resolveUnitOrFormFromMap } from './unitForm';

export interface DuelAuditSideInput {
  readonly uid: number;
  readonly civ: string;
  readonly age: number;
  readonly techIds: readonly number[];
  readonly relics?: number;
}

export interface DuelAuditEnvInput {
  readonly isMixed?: boolean;
  readonly hasBuildings?: boolean;
  readonly mode?: '1' | 'n' | 'r' | 'w' | 't' | 'mix';
  readonly elevation?: 'flat' | 'a' | 'b';
  readonly effectiveTerrain?: 'open' | 'chokepoint';
  readonly effectiveStaggered?: 'none' | 'a' | 'b' | 'ab';
  readonly kiteA?: boolean;
  readonly kiteB?: boolean;
  readonly friendlyFireOff?: boolean;
}

export interface DuelToSimulatorDirection {
  readonly supported: boolean;
  readonly href: string | null;
  readonly reason: string | null;
  readonly selfSkippedTechIds: readonly number[];
  readonly oppSkippedTechIds: readonly number[];
  readonly oppRelicsDropped: number;
  readonly auditEntryNotice: string | null;
}

export interface DuelToSimulatorResult {
  readonly aToB: DuelToSimulatorDirection;
  readonly bToA: DuelToSimulatorDirection;
  readonly sharedSummary: string | null;
  readonly aOnlyNote: string | null;
  readonly bOnlyNote: string | null;
}

const sameIdSets = (a: ReadonlySet<number>, b: ReadonlySet<number>): boolean => {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
};

const formatOppTechPart = (ids: ReadonlySet<number>, fullSet: ReadonlySet<number>, age: number): string => {
  if (ids.size > 0 && sameIdSets(ids, fullSet)) return age === 4 ? 'f' : 'c';
  return [...ids].sort((x, y) => x - y).join('-');
};

const formatTechNames = (ids: readonly number[], techById: Readonly<Record<number, Tech>>): string => {
  const names = ids.map((id) => techById[id]?.zh ?? String(id));
  return names.length <= 3 ? names.join('、') : `${names.slice(0, 3).join('、')} 等 ${names.length} 项`;
};

function filterOppTechIds(
  rawIds: readonly number[],
  allowedExplicit: ReadonlySet<number>,
  civ: string,
  age: number,
  techById: Readonly<Record<number, Tech>>,
): { kept: Set<number>; skipped: number[] } {
  const unique = [...new Set(rawIds)].filter((id) => Number.isSafeInteger(id) && id > 0);
  const kept = new Set<number>(
    unique.filter((id) => {
      const t = techById[id];
      return Boolean(t && allowedExplicit.has(id) && militaryTechAge(civ, id, t.age) <= age);
    }),
  );
  for (let changed = true; changed; ) {
    changed = false;
    for (const id of [...kept]) {
      const t = techById[id];
      if (!t || prereqChain(t, techById).some((p) => allowedExplicit.has(p.id) && !kept.has(p.id))) {
        kept.delete(id);
        changed = true;
      }
    }
  }
  return { kept, skipped: unique.filter((id) => !kept.has(id)).sort((a, b) => a - b) };
}

function buildSharedNotices(env: DuelAuditEnvInput): string[] {
  const notes: string[] = [];
  if (env.isMixed || env.hasBuildings) notes.push('混编多兵种与防御建筑仅带入所选单兵种对位');
  if (env.mode && env.mode !== '1') notes.push('不带入人数、预算或时间，体检内可另调基准兵力 N');
  const envDrops: string[] = [];
  if (env.elevation && env.elevation !== 'flat') envDrops.push('高地');
  if (env.effectiveTerrain === 'chokepoint') envDrops.push('窄口地形');
  if (env.effectiveStaggered && env.effectiveStaggered !== 'none') envDrops.push('分散阵型');
  if (env.kiteA || env.kiteB) envDrops.push('拉扯');
  if (env.friendlyFireOff) envDrops.push('关闭友伤');
  if (envDrops.length > 0) notes.push(`静态单挑不含${envDrops.join('、')}`);
  return notes;
}

function buildDirectionNotes(
  selfSkipped: readonly number[],
  oppSkipped: readonly number[],
  oppRelicsDropped: number,
  techById: Readonly<Record<number, Tech>>,
): string[] {
  const notes: string[] = [];
  if (selfSkipped.length > 0) notes.push(`我方已跳过 ${selfSkipped.length} 项模拟器不支持科技（${formatTechNames(selfSkipped, techById)}）`);
  if (oppSkipped.length > 0) notes.push(`对手已跳过 ${oppSkipped.length} 项不支持科技（${formatTechNames(oppSkipped, techById)}）`);
  if (oppRelicsDropped > 0) notes.push(`对手 ${oppRelicsDropped} 件圣物未带入，按 0 件计`);
  return notes;
}

function buildDirection(
  ctx: SimContext,
  unitById: Record<number, Unit>,
  techById: Record<number, Tech>,
  self: DuelAuditSideInput,
  opp: DuelAuditSideInput,
  sharedNotes: readonly string[],
): DuelToSimulatorDirection {
  const selfResolved = resolveUnitOrFormFromMap(unitById, self.uid);
  const oppResolved = resolveUnitOrFormFromMap(unitById, opp.uid);
  if (!selfResolved || !oppResolved) {
    return { supported: false, href: null, reason: '单位资料缺失，无法发起科技体检。', selfSkippedTechIds: [], oppSkippedTechIds: [], oppRelicsDropped: 0, auditEntryNotice: null };
  }
  if (hasInvalidUnitCombatData(selfResolved.unit) || hasInvalidUnitCombatData(oppResolved.unit)) {
    return { supported: false, href: null, reason: '单位战斗数据异常，无法发起科技体检。', selfSkippedTechIds: [], oppSkippedTechIds: [], oppRelicsDropped: 0, auditEntryNotice: null };
  }
  if (isDuelExcludedUnit(selfResolved.unit.id) || isDuelExcludedUnit(selfResolved.owner.id) || isDuelExcludedUnit(oppResolved.unit.id) || isDuelExcludedUnit(oppResolved.owner.id)) {
    return { supported: false, href: null, reason: '免费召唤单位不支持带入科技体检。', selfSkippedTechIds: [], oppSkippedTechIds: [], oppRelicsDropped: 0, auditEntryNotice: null };
  }
  if (!civByEn(self.civ) || !selfResolved.owner.civs.includes(self.civ) || !civByEn(opp.civ) || !oppResolved.owner.civs.includes(opp.civ)) {
    return { supported: false, href: null, reason: '当前文明无法训练该单位，无法发起科技体检。', selfSkippedTechIds: [], oppSkippedTechIds: [], oppRelicsDropped: 0, auditEntryNotice: null };
  }
  const selfMinAge = trainingUnitAge(self.civ, selfResolved.owner.id, selfResolved.owner.age);
  const oppMinAge = trainingUnitAge(opp.civ, oppResolved.owner.id, oppResolved.owner.age);
  const selfAge = Math.max(selfMinAge, Math.min(4, Math.floor(self.age))) as 1 | 2 | 3 | 4;
  const oppAge = Math.max(oppMinAge, Math.min(4, Math.floor(opp.age))) as 1 | 2 | 3 | 4;

  const prunedSelf = pruneTechsForTarget(ctx, selfResolved.unit, self.civ, selfAge, self.techIds, techById);
  const oppAllowed = resolveAuditOpponentAllowedTechs(ctx, unitById, techById, oppResolved.unit, oppResolved.owner, opp.civ, oppAge);
  const prunedOpp = filterOppTechIds(opp.techIds, oppAllowed.allowedExplicit, opp.civ, oppAge, techById);
  const oppToken = `${oppResolved.unit.id}.${opp.civ}.${oppAge}.${formatOppTechPart(prunedOpp.kept, oppAllowed.fullSet, oppAge)}`;

  const selfRelicBonus = unitRelicBonus(self.civ, selfResolved.unit);
  const selfRelics = selfRelicBonus && self.relics && self.relics > 0 ? Math.min(selfRelicBonus.maxRelics, Math.floor(self.relics)) : 0;
  const oppRelicBonus = unitRelicBonus(opp.civ, oppResolved.unit);
  const oppRelicsDropped = oppRelicBonus && opp.relics && opp.relics > 0 ? Math.min(oppRelicBonus.maxRelics, Math.floor(opp.relics)) : 0;

  const href = `/simulator${encodeSimWorkbenchQuery({
    unitId: selfResolved.unit.id,
    civ: self.civ,
    age: selfAge,
    techIds: prunedSelf.kept,
    relics: selfRelics,
    hasRelicBonus: Boolean(selfRelicBonus),
    opp: oppToken,
    tab: 'audit',
  })}`;

  const dirNotes = buildDirectionNotes(prunedSelf.removedTechIds, prunedOpp.skipped, oppRelicsDropped, techById);
  const allNotes = [...sharedNotes, ...dirNotes];
  return {
    supported: true,
    href,
    reason: null,
    selfSkippedTechIds: prunedSelf.removedTechIds,
    oppSkippedTechIds: prunedOpp.skipped,
    oppRelicsDropped,
    auditEntryNotice: allNotes.length > 0 ? `来自单位 PK。${allNotes.join('；')}。` : '来自单位 PK。已带入双方配置，可直接比较未点科技。',
  };
}

/** 生成 PK 双侧互查科技体检链接、共用说明与方向差异提示。 */
export function buildDuelToSimulatorHandoffs(input: {
  ctx: SimContext;
  unitById: Record<number, Unit>;
  techById: Record<number, Tech>;
  a: DuelAuditSideInput;
  b: DuelAuditSideInput;
  env?: DuelAuditEnvInput;
}): DuelToSimulatorResult {
  const sharedNotes = buildSharedNotices(input.env ?? {});
  const aToB = buildDirection(input.ctx, input.unitById, input.techById, input.a, input.b, sharedNotes);
  const bToA = buildDirection(input.ctx, input.unitById, input.techById, input.b, input.a, sharedNotes);
  const aDirNotes = buildDirectionNotes(aToB.selfSkippedTechIds, aToB.oppSkippedTechIds, aToB.oppRelicsDropped, input.techById);
  const bDirNotes = buildDirectionNotes(bToA.selfSkippedTechIds, bToA.oppSkippedTechIds, bToA.oppRelicsDropped, input.techById);
  return {
    aToB,
    bToA,
    sharedSummary: sharedNotes.length > 0 ? `${sharedNotes.join('；')}。` : null,
    aOnlyNote: aDirNotes.length > 0 ? `体检 A 方时：${aDirNotes.join('；')}。` : null,
    bOnlyNote: bDirNotes.length > 0 ? `体检 B 方时：${bDirNotes.join('；')}。` : null,
  };
}
