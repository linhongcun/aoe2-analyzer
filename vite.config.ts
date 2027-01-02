/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { visualizer } from 'rollup-plugin-visualizer';
import { buildFamilies, unitCount } from './src/domain/family';
import type { Unit } from './src/domain/types';
// @ts-expect-error 纯 JS Vite 插件，没有类型声明
import { dataSlicesPlugin } from './scripts/vite-data-slices.mjs';

const sha = (() => {
  try {
    // Git's automatic abbreviation grows with repository object count; the footer contract is seven digits.
    return execSync('git rev-parse HEAD').toString().trim().slice(0, 7);
  } catch {
    return 'dev';
  }
})();
const dat = (
  JSON.parse(readFileSync('data/game/effects.json', 'utf8')) as { meta: { sources: { id: string; commit: string; patch: string }[] } }
).meta.sources.find((s) => s.id === 'DAT');

const appVersion = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
const pins = JSON.parse(readFileSync('data/sources/data_sources.json', 'utf8')) as { patch: { build: number } };
const notes = readdirSync('data/patch-notes')
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''))
  .sort((a, b) => +b - +a);

// issue 14：首页单位数在构建时从数据算出（首页不加载 units.json），口径与列表页同一个函数
const units = JSON.parse(readFileSync('data/game/units.json', 'utf8')) as Unit[];
const UNIT_COUNT = unitCount(units, buildFamilies(units, Object.fromEntries(units.map((u) => [u.id, u]))));
const civRows = JSON.parse(readFileSync('data/game/civs.json', 'utf8')) as { bon?: unknown[]; tb?: unknown }[];
const CATALOG_COUNTS = {
  civs: civRows.length,
  units: UNIT_COUNT,
  techs: (JSON.parse(readFileSync('data/game/techs.json', 'utf8')) as unknown[]).length,
  buildings: (JSON.parse(readFileSync('data/game/buildings.json', 'utf8')) as unknown[]).length,
  builds: readdirSync('data/game/build-orders').filter((f) => f.endsWith('.json')).length,
  maps: (JSON.parse(readFileSync('data/game/mapCatalog.json', 'utf8')) as { maps: unknown[] }).maps.length,
  // issue 1778：加成目录计数与运行时 allCivBonuses 同口径，团队加成存在时计 1 条。
  bonuses: civRows.reduce((total, civ) => total + (civ.bon?.length ?? 0) + (civ.tb ? 1 : 0), 0),
};

const CIVS_DATA_FILES = new Set([
  'src/data/index.ts',
  'src/data/hooks.ts',
  'src/data/raw/civs.ts',
  'data/game/civs.json',
  'src/shared/utils/queryCodec.ts',
  'src/domain/shared/formatNumbers.ts',
  'src/domain/chunkRecovery.ts',
  'src/domain/civRoute.ts',
  'src/domain/dlc.ts',
  'src/domain/linker.ts',
  'src/domain/platform.ts',
  'src/domain/portalNavigation.ts',
  'src/domain/routeScroll.ts',
  'src/domain/shareUrl.ts',
  'src/domain/simLandingTab.ts',
  'src/domain/simRoute.ts',
  'src/domain/treeSummaryNavigation.ts',
  'src/domain/unitRankQueryParam.ts',
  'src/shared/nav/pageRegistry.ts',
  'src/shared/nav/sections.ts',
  'src/shared/search/globalSearch.ts',
  'src/shared/ui/ErrorRecovery.tsx',
  'src/shared/ui/FeedbackLink.tsx',
  'src/shared/ui/Icon.tsx',
  'src/shared/ui/SiteInfo.tsx',
  'src/shared/ui/focusTrap.ts',
  'src/shared/ui/widgets.tsx',
  'src/shared/utils/bodyScrollLock.ts',
  'src/shared/utils/chunkRecoveryBrowser.ts',
  'src/shared/utils/civBackgrounds.ts',
  'src/shared/utils/dataInfo.ts',
  'src/shared/utils/deepFreeze.ts',
  'src/shared/utils/entityCatalogReturnCheck.ts',
  'src/shared/utils/feedback.ts',
  'src/shared/utils/navigationEntry.tsx',
  'src/shared/utils/routeScrollOwner.tsx',
  'src/shared/utils/safePath.ts',
  'src/shared/utils/unitCountLabel.ts',
  'src/shared/utils/useMediaQuery.ts',
]);

// Tier 2 pure leaf domain (strictly ZERO edges to datEffects/realCost/construction/duel/buildSim/mapCatalog)
const SHARED_DOMAIN_KIT_FILES = new Set([
  'src/domain/mapSearchMeta.ts',
  'src/domain/productionModeLabels.ts',
  'src/domain/civFormationLegacyRedirect.ts',
  'src/domain/searchText.ts',
  'src/domain/roundHalfPrice.ts',
  'src/domain/unhandledRes.ts',
  'src/domain/gameIds.ts',
  'src/domain/ratings.ts',
  'src/domain/farmPhysicsConstants.ts',
  'src/domain/mechanismExclusions.ts',
  'src/domain/hpFormat.ts',
]);

const CIV_DOMAIN_KIT_FILES = new Set([
  'src/domain/availabilityAge.ts',
  'src/domain/unitForm.ts',
  'src/domain/trainBatch.ts',
  'src/domain/dupNames.ts',
  'src/domain/civArchitecture.ts',
  'src/domain/civBuildings.ts',
  'src/domain/insights.ts',
  'src/domain/civPickerModel.ts',
  'src/domain/numericEffects.ts',
  'src/domain/trainingCycle.ts',
  'src/domain/civUnits.ts',
  'src/domain/unitAvailability.ts',
  'src/domain/shared/rankViewHelpers.ts',
]);

const CIV_PICKER_FILES = new Set([
  'src/shared/ui/CivPicker.tsx',
  'src/shared/ui/CivFilter.tsx',
  'src/shared/ui/AgePicker.tsx',
  'src/shared/ui/PickerShell.tsx',
  'src/shared/ui/useFixedPopover.ts',
]);

const UNIT_PICKER_FILES = new Set([
  'src/shared/ui/UnitPicker.tsx',
  'src/shared/ui/UnitOptionPicker.tsx',
]);

const ENTITY_DETAIL_KIT_FILES = new Set([
  'src/shared/ui/BonusTechAffects.tsx',
  'src/shared/ui/BonusConditionBlocks.tsx',
  'src/shared/ui/DetailShell.tsx',
  'src/shared/ui/DetailHero.tsx',
  'src/shared/ui/NotFound.tsx',
  'src/shared/ui/BonusText.tsx',
]);

const CATALOG_UI_KIT_FILES = new Set([
  'src/shared/hooks/useEntityCatalog.ts',
  'src/shared/hooks/useEntityCatalogController.ts',
  'src/shared/ui/CatalogMobileBar.tsx',
  'src/shared/ui/CatalogShell.tsx',
  'src/shared/ui/EntityCatalogPage.tsx',
  'src/shared/ui/EntityCatalogParts.tsx',
  'src/shared/utils/entityCatalogDom.ts',
]);

const SHARED_UI_KIT_FILES = new Set([
  'src/shared/ui/art.tsx',
  'src/shared/ui/layout.tsx',
  'src/shared/ui/ToolShell.tsx',
  'src/shared/ui/ToolPageHeader.tsx',
  'src/shared/ui/DetailBlocks.tsx',
  'src/shared/ui/DetailChapterNav.tsx',
  'src/shared/ui/EvidenceDisclosure.tsx',
  'src/shared/ui/radioKeyboard.ts',
  'src/shared/ui/LazyBoundary.tsx',
  'src/shared/utils/sticky.ts',
  'src/shared/utils/catalogSelection.ts',
  'src/shared/utils/returnHistoryEntry.ts',
  'src/shared/utils/entityCatalogReturn.ts',
  'src/shared/utils/entityPreviewShared.ts',
  'src/shared/ui/DataDisplay.tsx',
  'src/shared/utils/useCoreTrees.ts',
  'src/shared/ui/useShareLink.ts',
]);

const MAP_WORKBENCH_ONLY_RE = /^src\/features\/maps\/map(?:Multi|OpenTeam|ForestChoke)?TopologyLayout\.ts$|^src\/features\/maps\/map(?:Nomad)?ProvenanceRows\.ts$|^src\/features\/maps\/mapWorkbench(?:Format|Capabilities)\.ts$/;

const MAP_SHARED_FILES = new Set([
  'src/data/mapCatalogLite.ts',
  'src/data/mapModelsIndex.ts',
  'src/data/mapModelsLoader.ts',
  'src/domain/mapCalibrationSummary.ts',
  'src/domain/mapDetailHref.ts',
  'src/domain/mapHerdPresets.ts',
  'src/domain/mapMatchSizeSpecs.ts',
  'src/domain/mapMetricFormat.ts',
  'src/domain/mapSpatial.ts',
  'src/domain/mapZoneSummary.ts',
  'src/domain/sandboxMapCapability.ts',
  'src/domain/naturalFoodConstants.ts',
  'src/domain/mapModelTypes.ts',
  'src/domain/mapSpatialTypes.ts',
  'src/domain/buildMapEnv.ts',
]);

const CIV_EFFECTS_FILES = new Set([
  'src/domain/armenianEconomy.ts',
  'src/domain/bengaliEconomy.ts',
  'src/domain/chineseEconomy.ts',
  'src/domain/georgianEconomy.ts',
  'src/domain/gurjaraEconomy.ts',
  'src/domain/jurchenEconomy.ts',
  'src/domain/khitanPasture.ts',
  'src/domain/khmerEconomy.ts',
  'src/domain/khmerPrerequisiteSource.ts',
  'src/domain/khmerSource.ts',
  'src/domain/mapucheEconomy.ts',
  'src/domain/polishEconomy.ts',
  'src/domain/romanEconomy.ts',
  'src/domain/slavicEconomy.ts',
  'src/domain/weiEconomy.ts',
  'src/domain/civEcoSourceHelpers.ts',
  'src/domain/specialIncome.ts',
  'src/domain/buildSimCivRules.ts',
]);

const BUILD_SIM_COVERAGE_FILES = new Set([
  'src/data/buildOrderScopes.ts',
  'src/domain/buildSimCoverage.ts',
  'src/domain/buildSimMechanismMeta.ts',
  'src/domain/buildSimEffects.ts',
  'src/domain/buildOrder.ts',
  'src/domain/buildSimWoodline.ts',
  'src/domain/simSupport.ts',
]);

const DOMAIN_EFFECTS_FILES = new Set([
  'src/domain/affects.ts',
  'src/domain/ballistics.ts',
  'src/domain/buildings.ts',
  'src/domain/buildingSim.ts',
  'src/domain/civBonus.ts',
  'src/domain/civBonusTechFx.ts',
  'src/domain/civKit.ts',
  'src/domain/costDiscount.ts',
  'src/domain/costPolicy.ts',
  'src/domain/damageCore.ts',
  'src/domain/effects.ts',
  'src/domain/family.ts',
  'src/domain/simulator.ts',
  'src/domain/unitCost.ts',
  'src/domain/unitCostAttrs.ts',
  'src/domain/unitFilters.ts',
  'src/domain/unitOrder.ts',
  'src/domain/units.ts',
  'src/domain/duelUnmodeledEco.ts',
  'src/domain/scriptedUnmodeled.ts',
  'src/domain/prereq.ts',
  'src/domain/civStatus.ts',
  'src/domain/unitPopulation.ts',
  'src/domain/unitOptionLabel.ts',
  'src/domain/unitRoles.ts',
  'src/data/aliases.ts',
]);

const DUEL_CORE_FILES = new Set([
  'src/domain/duel.ts',
  'src/domain/duelFighter.ts',
  'src/domain/duelState.ts',
  'src/domain/contactFight.ts',
  'src/domain/contactReplayTrace.ts',
  'src/domain/contactReplayUtils.ts',
  'src/domain/contactKite.ts',
  'src/domain/contactPerimeter.ts',
  'src/domain/contactEligibility.ts',
  'src/domain/contactValidate.ts',
  'src/domain/rangedAoeGeom.ts',
  'src/domain/sim2d/types.ts',
  'src/domain/sim2d/specialTypes.ts',
  'src/domain/sim2d/buildingTypes.ts',
  'src/domain/sim2d/battleEnv.ts',
  'src/domain/sim2d/runtimeTypes.ts',
  'src/domain/mixedDuelParams.ts',
  'src/domain/mixedFight.ts',
]);

const DUEL_SHARED_FILES = new Set([
  'src/domain/duelBudget.ts',
  'src/domain/duelTrainingCost.ts',
  'src/domain/duelUnmodeled.ts',
  'src/domain/duelUnmodeledMeta.ts',
  'src/domain/weightedCost.ts',
  'src/domain/meleeTrample.ts',
  'src/domain/rangedAoe.ts',
  'src/domain/duelSideContract.ts',
]);

const SIM2D_CLIENT_FILES = new Set([
  'src/domain/duelCapCompare.ts',
  'src/domain/sim2d/client.ts',
  'src/domain/sim2d/eligibility.ts',
  'src/domain/sim2d/workerClient.ts',
  'src/domain/sim2d/formation.ts',
  'src/domain/sim2d/buildingPlacement.ts',
  'src/domain/sim2d/rng.ts',
  'src/domain/sim2d/targeting.ts',
]);

const ROOT_PREFIX = `${process.cwd().replace(/\\/g, '/')}/`;
const relOf = (id: string) => {
  const norm = id.replace(/\\/g, '/').split('?')[0]!;
  return norm.startsWith(ROOT_PREFIX) ? norm.slice(ROOT_PREFIX.length) : norm;
};

function manualChunks(id: string): string | undefined {
  const norm = id.replace(/\\/g, '/');
  if (/\0?vite\/preload-helper\.js$/.test(norm)) return 'civs-data';
  if (norm === '\0virtual:map-models-index' || norm === '\0virtual:map-catalog-lite') return 'map-shared';
  if (norm === '\0virtual:construction-tc-sicilians') return 'production-core';
  if (norm === '\0virtual:build-order-scopes') return 'build-sim-coverage';
  if (norm === '\0virtual:bonus-sim-slice') return 'bonusUsage';
  const mapModelMatch = /^\0virtual:map-model\/([^/]+)\/([^/]+)$/.exec(norm);
  if (mapModelMatch) return `mapModel-${mapModelMatch[1]}-${mapModelMatch[2]}`;
  // 按需引入的 Radix Dialog 及其专属传递依赖不得落入首页共享 vendor 包，交由懒加载业务分块自然归属（issue 2720）
  if (/\/node_modules\/(?:@radix-ui\/|react-remove-scroll(?:-bar)?\/|react-style-singleton\/|use-callback-ref\/|use-sidecar\/|get-nonce\/|detect-node-es\/|tslib\/)/.test(norm)) {
    return undefined;
  }
  // 按需动态加载的 Floating UI 引擎独立分块，不得落入 vendor / civ-picker / civs-data / 首页主包（issue 2721）
  if (/\/node_modules\/@floating-ui\//.test(norm) || relOf(norm) === 'src/shared/ui/floatingPopoverEngine.ts') return 'floating-ui';
  if (norm.includes('/node_modules/')) return 'vendor';

  const rel = relOf(norm);
  if (rel === 'src/domain/bonusUsage.ts' || rel === 'src/data/bonusSimSlice.ts') return 'bonusUsage';
  if (rel === 'src/data/core.ts' || rel === 'src/data/raw/units.ts' || rel === 'src/data/raw/techs.ts' || rel === 'src/data/raw/buildings.ts' || rel === 'data/game/units.json' || rel === 'data/game/techs.json' || rel === 'data/game/buildings.json') return 'core';
  if (rel === 'src/data/mapCatalog.ts' || rel === 'data/game/mapCatalog.json') return 'mapCatalog';
  if (rel === 'src/data/relicIncome.ts' || rel === 'data/game/relic_income.json') return undefined;
  if (rel === 'src/domain/relicIncome.ts') return 'relic-logic';
  if (CIVS_DATA_FILES.has(rel)) return 'civs-data';
  if (rel === 'src/domain/search.ts') return 'search';
  if (rel === 'src/domain/datEffects.ts' || rel === 'src/domain/techEligibility.ts' || rel === 'data/game/effects.json') return 'datEffects';
  if (rel === 'src/domain/realCost.ts' || rel === 'src/data/eco.ts' || rel === 'src/data/raw/eco.ts' || rel === 'data/game/eco.json') return 'realCost';
  if (rel === 'src/data/construction.ts' || rel === 'data/game/construction.json') return 'construction';
  if (MAP_SHARED_FILES.has(rel)) return 'map-shared';
  if (rel.startsWith('src/features/maps/map') && !rel.includes('Workbench') && !MAP_WORKBENCH_ONLY_RE.test(rel)) return 'maps-feature-kit';
  if (SHARED_DOMAIN_KIT_FILES.has(rel)) return 'shared-domain-kit';
  if (CIV_DOMAIN_KIT_FILES.has(rel)) return 'civ-domain-kit';
  if (CIV_EFFECTS_FILES.has(rel)) return 'civ-effects';
  if (BUILD_SIM_COVERAGE_FILES.has(rel)) return 'build-sim-coverage';
  if (DOMAIN_EFFECTS_FILES.has(rel)) return 'domain-effects';
  if (rel === 'src/data/armyCostUsage.ts' || rel === 'data/game/army_cost_usage.json') return 'bonusUsage';
  if (rel === 'src/data/armyResearch.ts' || rel === 'data/game/army_research.json') return 'armyResearch';
  if (rel === 'src/data/simResearchPrices.ts' || rel === 'data/game/sim_research_prices.json') return 'datEffects';
  if (DUEL_CORE_FILES.has(rel)) return 'duel-core';
  if (DUEL_SHARED_FILES.has(rel)) return 'duel-shared';
  if (SIM2D_CLIENT_FILES.has(rel)) return 'sim2d-client';
  if (rel === 'src/domain/sim2d/camera.ts' || rel === 'src/domain/sim2d/interpolation.ts') return 'duel-helpers';
  if (rel.startsWith('src/domain/sim2d/')) return 'sim2d-runtime';
  if (rel === 'src/domain/duelToSimulator.ts' || rel === 'src/domain/civUnitFallback.ts') return 'duel-helpers';
  if (rel.startsWith('src/domain/duel') || rel === 'src/domain/relicParams.ts' || rel === 'src/domain/secondaryProjectileModel.ts') return 'duel-engine';
  if (rel.startsWith('src/features/duel/logic/') && !rel.includes('mixed')) return 'duel-helpers';
  if (rel.startsWith('src/shared/ui/sim/') || rel === 'src/shared/hooks/useSimState.ts' || rel === 'src/domain/upgradeComparison.ts' || rel === 'src/shared/utils/productionTransferState.ts' || rel === 'src/shared/ui/RealCost.tsx' || rel === 'src/shared/ui/RangeB.tsx' || rel === 'src/shared/ui/ProductionTransferBanner.tsx') return 'sim-ui-kit';
  if (CIV_PICKER_FILES.has(rel)) return 'civ-picker';
  if (rel === 'src/shared/ui/EntityOptionPicker.tsx' || rel === 'src/shared/ui/entityOptionPickerModel.ts') return 'entity-option-picker';
  if (UNIT_PICKER_FILES.has(rel)) return 'unit-picker';
  if (ENTITY_DETAIL_KIT_FILES.has(rel)) return 'entity-detail-kit';
  if (CATALOG_UI_KIT_FILES.has(rel)) return 'catalog-ui-kit';
  if (SHARED_UI_KIT_FILES.has(rel)) return 'shared-ui-kit';
  if (rel === 'src/domain/siege.ts' || rel === 'src/domain/siegeUrl.ts' || rel === 'src/domain/ramGarrison.ts') return 'siege';
  if (rel === 'src/data/constructionTcSicilians.ts' || rel === 'src/domain/productionCatalog.ts' || rel === 'src/domain/frontlineRoute.ts' || rel === 'src/domain/productionSupplyTypes.ts' || rel === 'src/domain/productionTechAge.ts' || rel === 'src/domain/unitTrainingSites.ts' || rel === 'src/domain/buildTimeFacts.ts' || rel === 'src/domain/foodAmountFacts.ts' || rel === 'src/domain/market.ts') return 'production-core';
  return undefined;
}

const isAnalyze = process.env.ANALYZE === '1';

// base './'：GitHub Pages 子路径 /aoe2-analyzer/ 与本地预览都可用（配合 HashRouter）
export default defineConfig({
  base: './',
  plugins: [
    react(),
    dataSlicesPlugin(),
    ...(isAnalyze
      ? [
          visualizer({
            filename: 'dist-analyze/stats.html',
            template: 'treemap',
            gzipSize: true,
            brotliSize: false,
            open: false,
          }),
        ]
      : []),
  ],
  define: {
    __UNIT_COUNT__: JSON.stringify(UNIT_COUNT),
    __CATALOG_COUNTS__: JSON.stringify(CATALOG_COUNTS),
    __APP_VERSION__: JSON.stringify(appVersion),
    __BUILD__: JSON.stringify(sha),
    __DATA_BUILD__: JSON.stringify(pins.patch.build),
    __DATA_SOURCES__: JSON.stringify(pins),
    __PATCH_NOTES__: JSON.stringify(notes),
    __DATA_VERSION__: JSON.stringify(dat ? `${dat.patch}；.dat auto-mods@${dat.commit}` : 'unknown'),
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node', setupFiles: ['tests/setup/yieldEventLoop.ts'] },
});
