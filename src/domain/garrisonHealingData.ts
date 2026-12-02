/** 驻军回血轻量数据与建筑治疗资格规则（零 trees / garrisonGeneral 依赖，供详情页冷载隔离使用；issue 1760）。 */
import raw from '../../data/game/garrison_healing.json';
import validateHealing from '../content/schema/compiled/garrison-healing.mjs';
import { readValidatedJson } from '../data/validatedJson';

interface HealingObject {
  hp: number;
  class: number;
  type: number;
  healRate: number | null;
  repairRate: number | null;
  eligibility: 'organic' | 'ineligible' | 'unverified';
}

export interface GarrisonHealingData {
  meta: { patch: string; sha256: string; engineVerifiedInPinnedBuild: boolean };
  units: Record<string, HealingObject>;
  rateTechs: Record<string, { requires: number[]; count: number; effects: { units: number[]; op: 'set' | 'add' | 'mul'; value: number }[] }>;
  hostIds: number[];
}

export const GARRISON_HEALING_DATA: GarrisonHealingData = readValidatedJson(raw, validateHealing, '驻军回血');

const HEALING_HOST_SET: ReadonlySet<number> = new Set(
  GARRISON_HEALING_DATA.hostIds.filter((id) => {
    const base = GARRISON_HEALING_DATA.units[String(id)];
    return typeof base?.healRate === 'number' && base.healRate > 0;
  }),
);

/** 按 .dat 驻军回血事实判断建筑是否具备正治疗速率（零手写建筑 ID 白名单）。 */
export function hasGarrisonHealing(buildingId: number): boolean {
  return HEALING_HOST_SET.has(buildingId);
}
