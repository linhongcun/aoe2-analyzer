import { regionalBuildings } from '../../../domain/civBuildings';
import type { Building } from '../../../domain/types';
import { KitBuildings } from './CivKitBuildings';

export function CivRegionalBuildings({ civ, buildings }: { civ: string; buildings: readonly Building[] }) {
  return <KitBuildings civ={civ} list={regionalBuildings(civ, buildings)} label="区域建筑" hint="与其他文明共享" toneClass="is-shared" testId="civ-regional-buildings" />;
}
