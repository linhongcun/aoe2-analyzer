/* issue 1790：实体到装饰氛围图的纯展示映射；不读核心数据、不进入共享 Hero 静态闭包。 */
import { buildingType } from '../../domain/buildings';
import { unitRoles } from '../../domain/unitRoles';
import type { Building, Unit } from '../../domain/types';

export interface AtmosphereArt {
  file: string;
  width: 1280;
  height: 720;
}

const art = (file: string): AtmosphereArt => ({ file, width: 1280, height: 720 });

export const UNIT_ATMOSPHERE_PRIORITY = ['ship', 'siege', 'cavalry', 'archer', 'infantry'] as const;

const UNIT_ATMOSPHERE_FILE: Record<(typeof UNIT_ATMOSPHERE_PRIORITY)[number], string> = {
  ship: 'unit-naval.webp',
  siege: 'unit-siege.webp',
  cavalry: 'unit-cavalry.webp',
  archer: 'unit-archer.webp',
  infantry: 'unit-infantry.webp',
};

export function unitAtmosphereArt(u: Unit): AtmosphereArt {
  const roles = unitRoles(u);
  for (const role of UNIT_ATMOSPHERE_PRIORITY) {
    if (roles.includes(role)) return art(UNIT_ATMOSPHERE_FILE[role]);
  }
  if (roles.includes('monk')) return art('tech-research.webp');
  return art('building-economy.webp');
}

export function buildingAtmosphereArt(b: Pick<Building, 'en'>): AtmosphereArt {
  const type = buildingType(b.en);
  return type === 'military' || type === 'defense' || b.en === 'Fortified Church' ? art('building-fortress.webp') : art('building-economy.webp');
}

export function techAtmosphereArt(): AtmosphereArt {
  return art('tech-research.webp');
}
