/** 生产与施工共享的科技可用时代判定（零依赖 production / simulator / datEffects，守住施工页冷载预算；issue 1760）。 */
import { ECO } from '../data/eco';
import { earlyEcoGatherTechAge, militaryTechAge } from './availabilityAge';
import { hasGatherAttrEffect } from './realCost';
import type { Tech } from './types';

/** 勃艮第采集科技的提前时代只属于生产口径，军事科技提前（含波希米亚化学）共享 EARLY_MILITARY_TECH_AGES，均须在 techAvailability.ts 点名。 */
export function productionTechAge(t: Tech, civ: string): number {
  const ecoTech = ECO.ecoTechs[t.id];
  if (ecoTech && hasGatherAttrEffect(ecoTech.effects)) return earlyEcoGatherTechAge(t, civ, true);
  return militaryTechAge(civ, t.id, t.age);
}
