import { useMemo } from 'react';
import type { ArmyCostConfig } from '../../domain/armyCostConfig';
import { armySupplyResearch, projectArmySupply, syncedArmySupplyTechs, type ArmySupplySettings } from '../../domain/armySupply';
import type { ProductionConfig, ProductionContext } from '../../domain/production';
import { readCivSupplyData } from '../../domain/productionCivSupply';
import { cleanCivSpecific } from '../../domain/productionCivSupplyCodec';
import { normalizeProductionSupplyForContext } from '../../domain/productionSupplyCodec';
import { normalizedFishTechs } from '../../domain/productionSupplyGather';
import type { ProductionSupplyConfig } from '../../domain/productionSupplyTypes';

export function mergeSyncedSupply(supply: ProductionSupplyConfig, auto: readonly number[]): ProductionSupplyConfig {
  const cs = readCivSupplyData();
  const nextCs = { ...supply.civSpecific };
  if (cs) {
    if (auto.includes(cs.vineyards.tech)) nextCs.vineyards = true;
    if (auto.includes(cs.paperMoney.tech)) nextCs.paperMoney = true;
    if (auto.includes(cs.tuntian.tech)) nextCs.tuntian = true;
  }
  const cleanedCs = cleanCivSpecific(nextCs);
  const out: ProductionSupplyConfig = {
    ...supply,
    fishTechs: normalizedFishTechs([...supply.fishTechs, ...auto]),
    mahayana: supply.mahayana || auto.includes(834),
    ...(supply.grandTrunkRoad === true || auto.includes(506) ? { grandTrunkRoad: true } : {}),
  };
  if (cleanedCs) out.civSpecific = cleanedCs;
  else delete out.civSpecific;
  return out;
}

export function useArmySupplyCivSync({
  context,
  source,
  settings,
  research,
  onUpdate,
}: {
  context: ProductionContext;
  source: ArmyCostConfig;
  settings: ArmySupplySettings;
  research: ReturnType<typeof armySupplyResearch>;
  onUpdate: (next: ArmySupplySettings) => void;
}) {
  const rawSupplyContext = useMemo<ProductionConfig>(
    () => ({
      civ: source.civ,
      age: Number(source.age),
      techs: [],
      walk: settings.walk,
      farm: settings.farm,
      rows: [],
      ...(settings.supply ? { supply: settings.supply } : {}),
    }),
    [source.civ, source.age, settings.walk, settings.farm, settings.supply],
  );
  const normalizedSupply = useMemo(() => normalizeProductionSupplyForContext(context, rawSupplyContext), [context, rawSupplyContext]);
  const normalizedSettings = useMemo(
    () => (normalizedSupply.config.supply === settings.supply ? settings : { ...settings, supply: normalizedSupply.config.supply }),
    [settings, normalizedSupply.config.supply],
  );
  const synced = syncedArmySupplyTechs(context, source, normalizedSettings, research);
  const syncedSet = new Set(synced.automatic);

  const updateSupply = (supply: ProductionConfig['supply'] | undefined) => {
    if (!supply?.enabled) {
      const next = { ...normalizedSettings };
      delete next.supply;
      onUpdate(next);
      return;
    }
    const firstEnable = normalizedSettings.supply?.enabled !== true;
    onUpdate({ ...normalizedSettings, supply: firstEnable ? mergeSyncedSupply(supply, synced.automatic) : supply });
  };

  const editResearch = (stance: ArmySupplySettings['stance'], planned = normalizedSettings.planned) => {
    const next = { ...normalizedSettings, stance, planned };
    if (next.supply?.enabled) next.supply = mergeSyncedSupply(next.supply, syncedArmySupplyTechs(context, source, next, research).automatic);
    const checked = projectArmySupply(context, source, next, research);
    onUpdate({
      ...next,
      rows: next.rows.map((row, index) => {
        const { buildings, availableBuilding } = checked.rows[index]!;
        return !buildings.length || (row.building > 0 && !availableBuilding) ? { building: 0, count: '', confirmed: false } : row;
      }),
    });
  };

  return {
    supplyContext: normalizedSupply.config,
    supplyNotices: normalizedSupply.supplyNotices,
    normalizedSettings,
    syncedSet,
    updateSupply,
    editResearch,
  };
}
