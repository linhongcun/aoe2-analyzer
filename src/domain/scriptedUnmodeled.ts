/** 脚本驱动 / 无标准位掩码的未建模战斗机制元数据边界（纯函数，无 core.ts 静态依赖）。 */
import raw from '../../data/game/scripted_unmodeled_mechanisms.json';
import type { Tech, Unit } from './types';

export type ScriptedUnmodeledKind = 'kill-scaling' | 'aura' | 'on-hit' | 'damaged-bonus' | 'regen' | 'death-explosion';
export type ScriptedUnmodeledTarget = 'ship' | 'building';

export interface ScriptedUnitMechanismEntry {
  id: string; kind: ScriptedUnmodeledKind; civs: readonly string[]; units: readonly number[];
  requiresAllies?: boolean; requiresRangedOpponent?: boolean; pill: string; detail: string;
}
export interface ScriptedTechMechanismEntry {
  techEn: string; techId: number; kind: ScriptedUnmodeledKind; units?: readonly number[];
  armorClasses?: readonly number[]; targets?: readonly ScriptedUnmodeledTarget[]; label: string; detail: string;
}
export interface ScriptedUnmodeledData {
  meta: { patch: string; verifiedDate: string; source: string };
  units: readonly ScriptedUnitMechanismEntry[]; techs: readonly ScriptedTechMechanismEntry[];
}
export interface ScriptedDetectedMechanism {
  readonly scriptedId?: string; kind: ScriptedUnmodeledKind; pill: string; detail: string; techId?: number; techEn?: string;
}

const SHIP_ARMOR_CLASS = 16;
export const SCRIPTED_UNMODELED_DATA: ScriptedUnmodeledData = raw as unknown as ScriptedUnmodeledData;
const TECH_BY_EN = new Map<string, ScriptedTechMechanismEntry>(SCRIPTED_UNMODELED_DATA.techs.map((e) => [e.techEn, e]));

export const scriptedTechMechanism = (techEn: string): ScriptedTechMechanismEntry | undefined => TECH_BY_EN.get(techEn);
export const isScriptedUnmodeledTech = (techEn: string): boolean => TECH_BY_EN.has(techEn);

export const matchesScriptedTechUnit = (entry: ScriptedTechMechanismEntry, unitId: number, unitCls?: readonly number[]): boolean =>
  Boolean(entry.units?.includes(unitId) || (entry.armorClasses?.length && unitCls?.length && entry.armorClasses.some((c) => unitCls.includes(c))));

export function hasScriptedUnmodeledTechForUnit(techEn: string, unitId: number, unitCls?: readonly number[]): boolean {
  const entry = TECH_BY_EN.get(techEn);
  return entry ? matchesScriptedTechUnit(entry, unitId, unitCls) : false;
}

export const matchesShipOrBuildingTarget = (
  ship: boolean,
  bldg: boolean,
  hasCtx: boolean,
  unit: Pick<Unit, 'cls'>,
  opponents?: readonly Unit[],
  opponentHasBuildings?: boolean,
): boolean =>
  hasCtx
    ? (bldg && opponentHasBuildings === true) || (ship && Boolean(opponents?.some((o) => o.cls.includes(SHIP_ARMOR_CLASS))))
    : ship && unit.cls.includes(SHIP_ARMOR_CLASS);

export function detectScriptedUnmodeled(input: {
  unit: Pick<Unit, 'id' | 'cls'>; civ: string; selectedTechs: readonly Tech[]; allies?: readonly Unit[]; opponents?: readonly Unit[]; opponentHasBuildings?: boolean;
}): ScriptedDetectedMechanism[] {
  const { unit, civ, selectedTechs, allies, opponents, opponentHasBuildings } = input;
  const out: ScriptedDetectedMechanism[] = [];
  for (const e of SCRIPTED_UNMODELED_DATA.units) {
    if (!e.civs.includes(civ) || !e.units.includes(unit.id)) continue;
    if (e.requiresAllies && !allies?.length) continue;
    if (e.requiresRangedOpponent && !opponents?.some((o) => o.rng > 1)) continue;
    out.push({ scriptedId: e.id, kind: e.kind, pill: e.pill, detail: e.detail });
  }
  for (const tech of selectedTechs) {
    const e = TECH_BY_EN.get(tech.en);
    if (!e || !tech.civs.includes(civ) || !matchesScriptedTechUnit(e, unit.id, unit.cls)) continue;
    if (
      e.targets?.length &&
      !matchesShipOrBuildingTarget(
        e.targets.includes('ship'),
        e.targets.includes('building'),
        Boolean(opponents?.length) || opponentHasBuildings !== undefined,
        unit,
        opponents,
        opponentHasBuildings,
      )
    ) continue;
    out.push({ kind: e.kind, pill: `${e.label} · ${tech.zh}`, detail: e.detail, techId: tech.id, techEn: tech.en });
  }
  return out;
}
