import raw from '../../data/game/construction.json';
import { constructionReferenceProblems } from '../content/schema/policy.mjs';

interface Command {
  Type: number;
  A: number;
  B: number;
  C: number;
  D: number;
  index: number;
}
interface Rule {
  id: number;
  name: string;
  effect: number;
  requires: number[];
  count: number;
  commands: Command[];
}
interface ObjectData {
  class: number;
  time: number;
  at: number[];
  rate: number;
}
export interface ConstructionData {
  meta: { patch: string; sha256: string; source: string; engineVerifiedInPinnedBuild: boolean };
  buildings: Record<string, { forms: number[]; supported: boolean; reason: string }>;
  research: Record<string, Rule>;
  civs: Record<string, { units: Record<string, ObjectData>; tree: Command[]; team: Command[]; automatic: Rule[] }>;
}

export interface CompactConstructionData extends Omit<ConstructionData, 'civs'> {
  unitSets: Record<string, ObjectData>[];
  automaticSets: Rule[][];
  civs: Record<string, { units: number; automatic: number; tree: Command[]; team: Command[] }>;
}

function isCompactConstructionData(value: unknown): value is CompactConstructionData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    !!v.meta &&
    typeof v.meta === 'object' &&
    !!v.buildings &&
    typeof v.buildings === 'object' &&
    !!v.research &&
    typeof v.research === 'object' &&
    Array.isArray(v.unitSets) &&
    Array.isArray(v.automaticSets) &&
    !!v.civs &&
    typeof v.civs === 'object' &&
    !Array.isArray(v.civs)
  );
}

export function parseConstructionData(value: unknown): ConstructionData {
  if (!isCompactConstructionData(value)) throw new Error('数据校验失败（多人施工）：顶层结构无效');
  const data = value;
  const invalidReference = constructionReferenceProblems(data)[0];
  if (invalidReference) throw new Error(`数据校验失败（多人施工）：${invalidReference.path} ${invalidReference.message}`);
  return {
    meta: data.meta,
    buildings: data.buildings,
    research: data.research,
    civs: Object.fromEntries(
      Object.entries(data.civs).map(([name, civ]): [string, ConstructionData['civs'][string]] => {
        const units = data.unitSets[civ.units],
          automatic = data.automaticSets[civ.automatic];
        if (!units || !automatic) throw new Error(`数据校验失败（多人施工）：${name} 共享字典索引不存在`);
        return [name, { ...civ, units, automatic }];
      }),
    ),
  };
}
export const CONSTRUCTION_DATA = parseConstructionData(raw);
