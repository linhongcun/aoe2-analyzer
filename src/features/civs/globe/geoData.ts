import rawGeography from '../../../../data/content/civ-geography.json';
import type { Civ } from '../../../domain/types';
import { latLngToUnitVec3 } from './math';
import type { CameraPose, CivGeographyData, GeoRegion, GlobeCivItem } from './types';

export const CIV_GEOGRAPHY: CivGeographyData = rawGeography as CivGeographyData;

export const GLOBE_REGIONS: readonly GeoRegion[] = CIV_GEOGRAPHY.regions;

export const DEFAULT_GLOBE_POSE: CameraPose = {
  lat: 30,
  lng: 35,
  altitude: 2.25,
};

export function buildGlobeCivItems(civList: readonly Civ[]): GlobeCivItem[] {
  const items: GlobeCivItem[] = [];
  for (const civ of civList) {
    const geo = CIV_GEOGRAPHY.civs[civ.en];
    if (!geo) continue;
    items.push({
      civ,
      geo,
      unitVec: latLngToUnitVec3(geo.lat, geo.lng),
    });
  }
  return items;
}

export function regionCivCount(regionId: string): number {
  let count = 0;
  for (const entry of Object.values(CIV_GEOGRAPHY.civs)) {
    if (entry.region === regionId) count++;
  }
  return count;
}
