/* issue 1790：实体到装饰氛围图的纯展示映射；不读核心数据、不进入共享 Hero 静态闭包。 */
import { buildingType } from '../../domain/buildings';
import { unitRoles } from '../../domain/unitRoles';
import type { Building, Unit } from '../../domain/types';

export interface AtmosphereArt {
  file: string;
  width: 1280;
  height: 720;
  objectPosition: string;
  mobileObjectPosition: string;
}

const art = (file: string, objectPosition: string, mobileObjectPosition: string): AtmosphereArt => ({
  file,
  width: 1280,
  height: 720,
  objectPosition,
  mobileObjectPosition,
});

export const UNIT_ATMOSPHERE_PRIORITY = ['ship', 'siege', 'cavalry', 'archer', 'infantry'] as const;

const UNIT_ATMOSPHERE_ART: Record<(typeof UNIT_ATMOSPHERE_PRIORITY)[number], AtmosphereArt> = {
  ship: art('unit-naval.webp', '74% 38%', '74% 36%'),
  siege: art('unit-siege.webp', '70% 56%', '70% 52%'),
  cavalry: art('unit-cavalry.webp', '74% 28%', '76% 24%'),
  archer: art('unit-archer.webp', '68% 16%', '68% 18%'),
  infantry: art('unit-infantry.webp', '66% 72%', '66% 78%'),
};

export const UNIT_SPECIFIC_ATMOSPHERE: Readonly<Record<number, AtmosphereArt>> = {
  // 77: 长剑士 Long Swordsman
  77: art('unit-77.webp', '56% 10%', '56% 12%'),
};

export function unitAtmosphereArt(u: Unit): AtmosphereArt {
  const specific = UNIT_SPECIFIC_ATMOSPHERE[u.id];
  if (specific) return specific;
  const roles = unitRoles(u);
  for (const role of UNIT_ATMOSPHERE_PRIORITY) {
    if (roles.includes(role)) return UNIT_ATMOSPHERE_ART[role];
  }
  if (roles.includes('monk')) return art('tech-research.webp', '68% 72%', '68% 70%');
  return art('building-economy.webp', '66% 78%', '66% 80%');
}

export function buildingAtmosphereArt(b: Pick<Building, 'en'>): AtmosphereArt {
  const type = buildingType(b.en);
  return type === 'military' || type === 'defense' || b.en === 'Fortified Church'
    ? art('building-fortress.webp', '70% 10%', '68% 12%')
    : art('building-economy.webp', '66% 78%', '66% 80%');
}

export function techAtmosphereArt(): AtmosphereArt {
  return art('tech-research.webp', '68% 72%', '68% 70%');
}
