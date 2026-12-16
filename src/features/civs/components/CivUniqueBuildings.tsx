import { uniqueBuildings } from '../../../domain/civBuildings';
import type { Building } from '../../../domain/types';
import { KitBuildings } from './CivKitBuildings';

export function CivUniqueBuildings({ civ, buildings }: { civ: string; buildings: readonly Building[] }) {
  return <KitBuildings civ={civ} list={uniqueBuildings(civ, buildings)} label="独特建筑" hint="本文明专属" toneClass="is-unique" testId="civ-unique-buildings" />;
}
