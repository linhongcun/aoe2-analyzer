import { civByEn } from '../data';
import {
  addPlanPlayer,
  removePlanPlayer,
  TASK_KINDS,
  teamPlanShape,
  type PlanAge,
  type PlayerId,
  type PlayerPhase,
  type TaskKind,
  type TeamPlan,
} from './teamPlan';

export interface TeamPlanImportSlot {
  slot: number;
  playerId: PlayerId;
  name: string;
  fromCiv: string;
  toCiv: string;
  kind: 'unchanged' | 'changed' | 'added';
}
export interface TeamPlanImportBlockedOwner {
  age: PlanAge;
  kind: TaskKind;
  owner: PlayerId;
}
export interface TeamPlanImportRemovedPlayer {
  id: PlayerId;
  name: string;
  civ: string;
}
export interface TeamPlanImportAffectedTask {
  age: PlanAge;
  kind: TaskKind;
  removedOwners: PlayerId[];
  note: string;
}
export interface TeamPlanImportPreview {
  merged: TeamPlan | null;
  slots: TeamPlanImportSlot[];
  removedPlayers: TeamPlanImportRemovedPlayer[];
  affectedTasks: TeamPlanImportAffectedTask[];
  blocked: TeamPlanImportBlockedOwner[];
  exampleCleared: boolean;
}

const clearPlayerPhase = (row: PlayerPhase): PlayerPhase => ({
  ...row,
  main: null,
  secondary: null,
  completedBuildings: [],
  completedUnlockTechIds: [],
  completedForms: [],
  supply: 'unchecked',
  supplyNote: '',
});

function danglingOwners(plan: TeamPlan): TeamPlanImportBlockedOwner[] {
  const out: TeamPlanImportBlockedOwner[] = [];
  for (const phase of plan.phases)
    for (const task of phase.tasks)
      for (const owner of task.owners)
        if (!plan.players.some((player) => player.id === owner) && !out.some((row) => row.age === phase.age && row.kind === task.kind && row.owner === owner))
          out.push({ age: phase.age, kind: task.kind, owner });
  return out;
}

function mergeImport(plan: TeamPlan, roster: string[]): { plan: TeamPlan | null; slots: TeamPlanImportSlot[]; blocked: TeamPlanImportBlockedOwner[] } {
  if (roster.length < 2 || roster.length > 4 || roster.some((c) => !civByEn(c))) return { plan: null, slots: [], blocked: [] };
  const slots: TeamPlanImportSlot[] = [];
  let next: TeamPlan = plan;
  const shared = Math.min(next.players.length, roster.length);
  for (let index = 0; index < shared; index += 1) {
    const player = next.players[index]!;
    const civ = roster[index]!;
    slots.push({
      slot: index + 1,
      playerId: player.id,
      name: player.name,
      fromCiv: player.civ,
      toCiv: civ,
      kind: player.civ === civ ? 'unchanged' : 'changed',
    });
    next = {
      ...next,
      players: next.players.map((candidate, at) => (at === index ? { ...candidate, civ } : candidate)),
      phases: next.phases.map((phase) => ({
        ...phase,
        players: phase.players.map((row) => (row.playerId === player.id && player.civ !== civ ? clearPlayerPhase(row) : row)),
      })),
    };
  }
  while (next.players.length > roster.length) {
    const removed = next.players[next.players.length - 1]!;
    next = removePlanPlayer(next, removed.id);
  }
  const blocked: TeamPlanImportBlockedOwner[] = [];
  while (next.players.length < roster.length) {
    const before = next;
    next = addPlanPlayer(next);
    if (next === before) {
      blocked.push(...danglingOwners(plan));
      return { plan: null, slots, blocked };
    }
    const index = next.players.length - 1;
    const player = next.players[index]!;
    const civ = roster[index]!;
    slots.push({ slot: index + 1, playerId: player.id, name: player.name, fromCiv: '', toCiv: civ, kind: 'added' });
    next = {
      ...next,
      players: next.players.map((candidate, at) => (at === index ? { ...candidate, civ } : candidate)),
    };
  }
  next = { ...next, example: null };
  return { plan: teamPlanShape(next) ? next : null, slots, blocked };
}

export function previewTeamPlanRosterImport(plan: TeamPlan, roster: string[]): TeamPlanImportPreview {
  const merged = mergeImport(plan, roster);
  const removedPlayers = plan.players.slice(roster.length).map((player) => ({ id: player.id, name: player.name, civ: player.civ }));
  const removedIds = new Set(removedPlayers.map((player) => player.id));
  const affectedTasks: TeamPlanImportAffectedTask[] = [];
  for (const phase of plan.phases)
    for (const task of phase.tasks) {
      const removedOwners = task.owners.filter((owner) => removedIds.has(owner));
      if (removedOwners.length) affectedTasks.push({ age: phase.age, kind: task.kind, removedOwners, note: task.note });
    }
  return {
    merged: merged.plan,
    slots: merged.slots,
    removedPlayers,
    affectedTasks,
    blocked: merged.blocked,
    exampleCleared: plan.example !== null,
  };
}

export function applyTeamPlanRosterImport(plan: TeamPlan, roster: string[]): TeamPlan | null {
  const preview = previewTeamPlanRosterImport(plan, roster);
  return preview.blocked.length ? null : preview.merged;
}

export function taskKindIsValid(value: unknown): value is TaskKind {
  return typeof value === 'string' && (TASK_KINDS as readonly string[]).includes(value);
}
