import { CORE } from '../../../src/data/core';
import { fighterFrom, type Fighter } from '../../../src/domain/duelFighter';
import type { SideSpec } from '../../../src/domain/duelState';
import type { GeneralGarrisonContext } from '../../../src/domain/garrison/types';
import {
  runSim2d,
  SIM2D_DEFAULT_SEED,
  SIM2D_UNIT_FRAME_STRIDE,
  type Sim2dBuildingPlacement,
  type Sim2dBuildingSlotInput,
  type Sim2dHook,
  type Sim2dInput,
  type Sim2dOutcome,
  type Sim2dReplay,
  type Sim2dRowInput,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
} from '../../../src/domain/sim2d';
import { createRuntimeUnit } from '../../../src/domain/sim2d/formation';
import { compileSim2dBuildingSlot } from '../../../src/domain/sim2dBuildingAdapter';
import { simulate } from '../../../src/domain/simulator';
import { isUnavail, resolve, type Resolved } from '../../../src/features/duel/logic/duelSide';
import { buildSim2dRowInput } from '../../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../../src/features/duel/logic/sim2dSpecialAdapter';
import { CORE_CATALOG, SIM_CTX, TREES } from './coreContext';

export { CORE_CATALOG, SIM_CTX, TREES };
export const gCtx: GeneralGarrisonContext = CORE_CATALOG;
export const simCtx = SIM_CTX;
export const byId = CORE.unitById;

export type Sim2dOk = Extract<Sim2dOutcome, { status: 'ok' }>;
export type Sim2dGarrisonEntry = { unitId: number; count: number; entry: 'enter' | 'created' | 'deposit'; fighter?: Fighter };

export function makeUnitFighter(uid: number, civ: string, age = 4, techIds: readonly number[] = []): Fighter {
  const u = CORE.unitById[uid]!;
  return fighterFrom(u, simulate(SIM_CTX, u, civ, age, new Set(techIds), new Set()));
}

export function makeBuilding(
  bid: number,
  civ: string,
  age = 4,
  placement: Sim2dBuildingPlacement = 'front',
  techIds: readonly number[] = [],
  garrison?: Sim2dGarrisonEntry[],
): Sim2dBuildingSlotInput {
  const res = compileSim2dBuildingSlot(gCtx, { civ, age, buildingId: bid, placement, selectedTechIds: techIds, garrison });
  if (!res.ok || !res.slot) throw new Error(`compile building ${bid} failed: ${res.errors.join(';')}`);
  return res.slot;
}

export function mustOk(out: Sim2dOutcome): Sim2dOk {
  if (out.status !== 'ok') throw new Error(`sim2d fallback: ${out.reason} ${out.message}`);
  return out;
}

export function mustRes(spec: SideSpec): Resolved {
  const r = resolve(SIM_CTX, CORE.unitById, spec, spec.uid);
  if (isUnavail(r)) throw new Error(`unavailable ${spec.uid}/${spec.civ}`);
  return r;
}

export function getRes(
  uid: number,
  civ: string,
  techs: 'f' | 'c' | number[] = 'f',
  age = 4,
  excludeTechs?: readonly number[],
): Resolved {
  const base = mustRes({ uid, civ, age, techs });
  if (!excludeTechs?.length) return base;
  const filtered = [...base.sel].filter((id) => !excludeTechs.includes(id));
  return mustRes({ uid, civ, age, techs: filtered });
}

export function resRow(
  uid: number,
  civ: string,
  count: number,
  techs: 'f' | 'c' | number[] = 'f',
  age = 4,
  excludeTechs?: readonly number[],
): Sim2dRowInput {
  return buildSim2dRowInput(getRes(uid, civ, techs, age, excludeTechs), count);
}

export function synthFighter(overrides: Partial<Fighter> = {}): Fighter {
  return {
    name: 'Synth',
    hp: 100,
    attack: { 近战: 10 },
    armor: { 近战: 0, 穿刺: 0 },
    rof: 2,
    acc: 1,
    ranged: false,
    rng: 0,
    cost: { Food: 50 },
    contact: {
      radiusX: 0.2,
      radiusY: 0.2,
      outlineRadiusX: 0.2,
      outlineRadiusY: 0.2,
      speed: 1.0,
      minRange: 0,
      firstHitDelay: 0,
      attackDelaySeconds: 0,
      repeatableAttack: true,
    },
    ...overrides,
  };
}

export function makeRtUnit(
  overrides: Partial<Fighter> = {},
  side: Sim2dSide = 'a',
  opts: { id?: number; uid?: number; rowIndex?: number; x?: number; y?: number; slotInRow?: number; battleSeed?: number } = {},
): Sim2dRuntimeUnit {
  return createRuntimeUnit({
    id: opts.id ?? (side === 'a' ? 0 : 1),
    side,
    rowIndex: opts.rowIndex ?? 0,
    slotInRow: opts.slotInRow ?? 0,
    uid: opts.uid ?? 1,
    fighter: synthFighter(overrides),
    x: opts.x ?? (side === 'a' ? -4 : 4),
    y: opts.y ?? 0,
    facing: side === 'a' ? 0 : Math.PI,
    battleSeed: opts.battleSeed ?? 1,
    isDynamicSpawn: false,
  });
}

export function frameBase(rp: Sim2dReplay, frame: number, unitIdx: number): number {
  return (frame * rp.unitCount + unitIdx) * SIM2D_UNIT_FRAME_STRIDE;
}

export function xy(rp: Sim2dReplay, frame: number, unitIdx: number): readonly [number, number, number] {
  const base = frameBase(rp, frame, unitIdx);
  return [rp.unitFrames[base]!, rp.unitFrames[base + 1]!, rp.unitFrames[base + 4]!];
}

export function runSpecialItems(
  aItems: readonly { resolved: Resolved; count: number }[],
  bItems: readonly { resolved: Resolved; count: number }[],
  opts: { seed?: number; withHooks?: boolean; recordReplay?: boolean; options?: Sim2dInput['options']; runtimeHooks?: readonly Sim2dHook[] } = {},
) {
  const bundle = buildSim2dSpecialBundle(SIM_CTX, aItems, bItems);
  const enabledHookIds = opts.withHooks === false ? undefined : bundle.enabledHookIds.length ? bundle.enabledHookIds : undefined;
  const res = runSim2d(
    {
      a: bundle.a,
      b: bundle.b,
      options: {
        seed: opts.seed ?? SIM2D_DEFAULT_SEED,
        recordReplay: opts.recordReplay ?? true,
        ...(enabledHookIds ? { enabledHookIds } : {}),
        ...opts.options,
      },
    },
    opts.runtimeHooks?.length ? { hooks: opts.runtimeHooks } : undefined,
  );
  return { bundle, res };
}
