/**
 * 文明机制覆盖判定所需的轻量化元信息（零 SOURCE_PINS / 零 CONSTRUCTION_DATA / 零运行期仿真钩子，issue 2624）。
 * 供 buildSimCoverage 与 bonusUsage 静态引用，切断对 buildSim / buildSimMechanisms / buildSimPhysics 的依赖链。
 */
import type { BuildOrder } from './buildOrder';
import type { EcoData, EffectRow } from './buildSim';
import { armenianBuildOrder, armenianContext } from './armenianEconomy';
import { bengaliRewardFamily } from './bengaliEconomy';
import { chineseContext } from './chineseEconomy';
import { georgianBuildOrder, georgianContext } from './georgianEconomy';
import { gurjaraContext } from './gurjaraEconomy';
import { jurchenContext } from './jurchenEconomy';
import { khmerContext } from './khmerEconomy';
import { mapucheBuildOrder, mapucheContext, SETTLEMENT_CIV_SET, settlementBuildOrder, type MapucheContext } from './mapucheEconomy';
import { polishBuildOrder, polishContext } from './polishEconomy';
import { romanContext } from './romanEconomy';
import { slavicContext } from './slavicEconomy';
import { weiRewardFamily } from './weiEconomy';

export interface MechanismContext {
  romans?: ReturnType<typeof romanContext>;
  poles?: ReturnType<typeof polishContext>;
  gurjaras?: ReturnType<typeof gurjaraContext>;
  mapuche?: MapucheContext;
  chinese?: ReturnType<typeof chineseContext>;
  jurchens?: ReturnType<typeof jurchenContext>;
  sicilianRows?: EffectRow[];
  sicilianBuildings?: EcoData['buildings'];
  slavs?: ReturnType<typeof slavicContext>;
  khmer?: ReturnType<typeof khmerContext>;
  weiRewards: ReturnType<typeof weiRewardFamily>;
  bengaliRewards?: ReturnType<typeof bengaliRewardFamily>;
  armenians?: ReturnType<typeof armenianContext>;
  georgians?: ReturnType<typeof georgianContext>;
}

/** 与 buildSimMechanisms.ts CIV_MECHANISMS 严格同序的机制键列表。 */
export const CIV_MECHANISM_KEYS = Object.freeze([
  'Romans',
  'Poles',
  'Gurjaras',
  'Mapuche',
  'Incas',
  'Muisca',
  'Tupi',
  'Chinese',
  'Jurchens',
  'Portuguese',
  'Shu',
  'Malians',
  'Varangians',
  'Tatars',
  'Mayans',
  'Franks',
  'Sicilians',
  'Wei',
  'Bengalis',
  'Armenians',
  'Georgians',
  'Slavs',
  'Khmer',
]);

const CONTEXT_BUILDERS: Readonly<Record<string, (eco: EcoData) => Partial<MechanismContext>>> = {
  Romans: (eco) => ({ romans: romanContext(eco) }),
  Poles: (eco) => ({ poles: polishContext(eco) }),
  Gurjaras: (eco) => ({ gurjaras: gurjaraContext(eco) }),
  Mapuche: (eco) => ({ mapuche: mapucheContext(eco) }),
  Chinese: (eco) => ({ chinese: chineseContext(eco) }),
  Jurchens: (eco) => ({ jurchens: jurchenContext(eco) }),
  Sicilians: (eco) => ({ sicilianRows: eco.civEco.Sicilians ?? [], sicilianBuildings: eco.buildings }),
  Wei: (eco) => ({ weiRewards: weiRewardFamily(eco.civEco.Wei) }),
  Bengalis: (eco) => ({ bengaliRewards: bengaliRewardFamily(eco.civEco.Bengalis) }),
  Armenians: (eco) => ({ armenians: armenianContext(eco) }),
  Georgians: (eco) => ({ georgians: georgianContext(eco) }),
  Slavs: (eco) => ({ slavs: slavicContext(eco) }),
  Khmer: (eco) => ({ khmer: khmerContext(eco) }),
};

export const mechanismContext = (eco: EcoData, civ?: string): MechanismContext => ({
  weiRewards: null,
  ...(civ && Object.hasOwn(CONTEXT_BUILDERS, civ) ? CONTEXT_BUILDERS[civ]?.(eco) : undefined),
});

export function prepareMechanismBuildOrder(order: BuildOrder, civ: string, eco: EcoData): BuildOrder {
  if (civ === 'Poles') return polishBuildOrder(order, civ, eco);
  if (civ === 'Mapuche') return mapucheBuildOrder(order, civ, eco);
  if (SETTLEMENT_CIV_SET.has(civ)) return settlementBuildOrder(order, civ, eco);
  if (civ === 'Armenians') return armenianBuildOrder(order, civ, eco);
  if (civ === 'Georgians') return georgianBuildOrder(order, civ, eco);
  return order;
}

export function mechanismStartingBuildings(civ: string | undefined, context: MechanismContext): readonly number[] {
  return civ === 'Georgians' && context.georgians?.start ? [1808] : [];
}
