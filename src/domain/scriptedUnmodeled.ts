/**
 * issue 1656：脚本驱动 / 无标准位掩码的未建模战斗机制元数据边界（纯函数，无 core.ts 静态依赖）。
 * 所有单位与科技 ID 均来自经预编译 JSON Schema 校验的 data/game/scripted_unmodeled_mechanisms.json。
 */
import raw from '../../data/game/scripted_unmodeled_mechanisms.json';
import validate from '../content/schema/compiled/scripted-unmodeled-mechanisms.mjs';
import { readValidatedJson } from '../data/validatedJson';
import type { Tech, Unit } from './types';

export type ScriptedUnmodeledKind = 'kill-scaling' | 'aura' | 'on-hit' | 'damaged-bonus' | 'regen' | 'death-explosion';

export interface ScriptedUnitMechanismEntry {
  id: string;
  kind: ScriptedUnmodeledKind;
  civs: readonly string[];
  units: readonly number[];
  requiresAllies?: boolean;
  requiresRangedOpponent?: boolean;
  pill: string;
  detail: string;
}

export interface ScriptedTechMechanismEntry {
  techEn: string;
  techId: number;
  kind: ScriptedUnmodeledKind;
  units?: readonly number[];
  armorClasses?: readonly number[];
  shipTargetOnly?: boolean;
  label: string;
  detail: string;
}

export interface ScriptedUnmodeledData {
  meta: {
    patch: string;
    verifiedDate: string;
    source: string;
  };
  units: readonly ScriptedUnitMechanismEntry[];
  techs: readonly ScriptedTechMechanismEntry[];
}

export interface ScriptedDetectedMechanism {
  kind: ScriptedUnmodeledKind;
  pill: string;
  detail: string;
  techId?: number;
  techEn?: string;
}

const SHIP_ARMOR_CLASS = 16;

export const SCRIPTED_UNMODELED_DATA: ScriptedUnmodeledData = readValidatedJson(raw, validate, '脚本驱动未建模机制清单');

const TECH_BY_EN = new Map<string, ScriptedTechMechanismEntry>(SCRIPTED_UNMODELED_DATA.techs.map((entry) => [entry.techEn, entry]));

export function scriptedTechMechanism(techEn: string): ScriptedTechMechanismEntry | undefined {
  return TECH_BY_EN.get(techEn);
}

export function isScriptedUnmodeledTech(techEn: string): boolean {
  return TECH_BY_EN.has(techEn);
}

export function matchesScriptedTechUnit(entry: ScriptedTechMechanismEntry, unitId: number, unitCls?: readonly number[]): boolean {
  if (entry.units?.includes(unitId)) return true;
  if (entry.armorClasses?.length && unitCls?.length) {
    return entry.armorClasses.some((cls) => unitCls.includes(cls));
  }
  return false;
}

export function hasScriptedUnmodeledTechForUnit(techEn: string, unitId: number, unitCls?: readonly number[]): boolean {
  const entry = TECH_BY_EN.get(techEn);
  return entry ? matchesScriptedTechUnit(entry, unitId, unitCls) : false;
}

function allowsShipOnlyTarget(unit: Pick<Unit, 'cls'>, opponents?: readonly Unit[]): boolean {
  if (opponents && opponents.length > 0) return opponents.some((o) => o.cls.includes(SHIP_ARMOR_CLASS));
  return unit.cls.includes(SHIP_ARMOR_CLASS);
}

export function detectScriptedUnmodeled(input: {
  unit: Pick<Unit, 'id' | 'cls'>;
  civ: string;
  selectedTechs: readonly Tech[];
  allies?: readonly Unit[];
  opponents?: readonly Unit[];
}): ScriptedDetectedMechanism[] {
  const { unit, civ, selectedTechs, allies, opponents } = input;
  const out: ScriptedDetectedMechanism[] = [];

  for (const entry of SCRIPTED_UNMODELED_DATA.units) {
    if (!entry.civs.includes(civ) || !entry.units.includes(unit.id)) continue;
    if (entry.requiresAllies && (!allies || allies.length === 0)) continue;
    if (entry.requiresRangedOpponent && (!opponents || !opponents.some((o) => o.rng > 1))) continue;
    out.push({ kind: entry.kind, pill: entry.pill, detail: entry.detail });
  }

  for (const tech of selectedTechs) {
    const entry = TECH_BY_EN.get(tech.en);
    if (!entry || !tech.civs.includes(civ)) continue;
    if (!matchesScriptedTechUnit(entry, unit.id, unit.cls)) continue;
    if (entry.shipTargetOnly && !allowsShipOnlyTarget(unit, opponents)) continue;
    out.push({
      kind: entry.kind,
      pill: `${entry.label} · ${tech.zh}`,
      detail: entry.detail,
      techId: tech.id,
      techEn: tech.en,
    });
  }

  return out;
}
