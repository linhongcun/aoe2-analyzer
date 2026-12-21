/**
 * 统一单位人口空间解析（毫人口定点整数）。
 * 轻量领域模块：不静态引入 Core、经济或圣物数据，供阵容、核价与单位 PK 共享。
 */
import { militaryTechAge } from './availabilityAge';
import { civStatus } from './civStatus';
import { DAT, type DatEco, type DatFile } from './datEffects';
import type { Tech, Trees, Unit } from './types';

export const POP_SPACE_SCALE = 1000;
export const POPULATION_SPACE_ATTR = 110;

export interface UnitPopSpaceContext {
  readonly unitById: Readonly<Record<number, Pick<Unit, 'id' | 'populationSpace' | 'civs'> | undefined>>;
  readonly techById: Readonly<Record<number, Pick<Tech, 'id' | 'en' | 'civs' | 'age'> | undefined>>;
  readonly trees?: Trees;
  readonly age?: 1 | 2 | 3 | 4;
  readonly dat?: Pick<DatFile, 'techs'>;
}

export interface PopSpaceTechOption {
  readonly tech: Tech;
  readonly basePopSpace: number;
  readonly effectivePopSpace: number;
}

export function normalizePopMilli(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const scaled = value * POP_SPACE_SCALE;
  const rounded = Math.round(scaled);
  return rounded > 0 && Math.abs(scaled - rounded) <= 1e-6 ? rounded : null;
}

export function unitBasePopSpace(unit: Pick<Unit, 'populationSpace'> | null | undefined): number {
  const raw = unit?.populationSpace;
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1;
}

export function validPopulationEffectsOf(datEco: readonly DatEco[]): DatEco[] {
  return datEco.filter(
    (e) => e.a === POPULATION_SPACE_ATTR && e.op === 'set' && typeof e.v === 'number' && Number.isFinite(e.v) && e.v < 0 && (e.t?.length ?? 0) > 0,
  );
}

function normalizedEnabledTechIds(enabledTechIds: readonly number[] | ReadonlySet<number>): number[] {
  return [...new Set([...enabledTechIds].filter((id) => Number.isSafeInteger(id) && id > 0))].sort((a, b) => a - b);
}

/** 解析单位在指定文明与显式启用科技下的有效人口空间，返回毫人口整数。 */
export function resolveEffectiveUnitPopSpaceMilli(
  unitId: number,
  civ: string,
  enabledTechIds: readonly number[] | ReadonlySet<number>,
  ctx: UnitPopSpaceContext,
): number {
  const unit = ctx.unitById[unitId];
  let curMilli = normalizePopMilli(unitBasePopSpace(unit)) ?? POP_SPACE_SCALE;
  if (!unit) return curMilli;
  const dat = ctx.dat ?? DAT;
  const lit = ctx.trees ? civStatus(ctx.trees, civ) : null;
  for (const techId of normalizedEnabledTechIds(enabledTechIds)) {
    const tech = ctx.techById[techId];
    if (!tech || !tech.civs.includes(civ)) continue;
    if (ctx.age !== undefined && militaryTechAge(civ, tech.id, tech.age) > ctx.age) continue;
    if (lit && !lit['t' + tech.id]) continue;
    const eco = dat.techs[tech.en]?.eco ?? [];
    for (const effect of validPopulationEffectsOf(eco)) {
      if (!effect.t?.includes(unitId)) continue;
      curMilli = normalizePopMilli(Math.abs(effect.v)) ?? curMilli;
    }
  }
  return curMilli;
}

/** 解析单位在指定文明与显式启用科技下的有效人口空间（1 人口 = 1.0）。 */
export function resolveEffectiveUnitPopSpace(
  unitId: number,
  civ: string,
  enabledTechIds: readonly number[] | ReadonlySet<number>,
  ctx: UnitPopSpaceContext,
): number {
  return resolveEffectiveUnitPopSpaceMilli(unitId, civ, enabledTechIds, ctx) / POP_SPACE_SCALE;
}

/** 当前文明、时代与单位下可选的人口空间科技。 */
export function applicablePopSpaceTechs(
  ctx: { readonly techs: readonly Tech[]; readonly trees: Trees },
  unit: Pick<Unit, 'id' | 'populationSpace'>,
  civ: string,
  age: number,
): PopSpaceTechOption[] {
  const lit = civStatus(ctx.trees, civ);
  const basePopSpace = unitBasePopSpace(unit);
  const out: PopSpaceTechOption[] = [];
  const techs = [...ctx.techs].sort((a, b) => a.id - b.id);
  for (const tech of techs) {
    if (!lit['t' + tech.id] || !tech.civs.includes(civ) || militaryTechAge(civ, tech.id, tech.age) > age) continue;
    const effects = validPopulationEffectsOf(DAT.techs[tech.en]?.eco ?? []).filter((effect) => effect.t?.includes(unit.id));
    if (!effects.length) continue;
    let effectiveMilli = normalizePopMilli(basePopSpace) ?? POP_SPACE_SCALE;
    for (const effect of effects) effectiveMilli = normalizePopMilli(Math.abs(effect.v)) ?? effectiveMilli;
    out.push({ tech, basePopSpace, effectivePopSpace: effectiveMilli / POP_SPACE_SCALE });
  }
  return out;
}
