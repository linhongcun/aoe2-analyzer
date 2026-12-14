/** Scanned game/content JSON and the explicit reference contract have one format each. */
export const SCHEMA_CATALOG = {
  'data/content/civ-formations.json': 'content-civ-formations.json',
  'data/content/civ-formation-playbooks.json': 'content-civ-formation-playbooks.json',
  'data/content/civ-formation-counters.json': 'content-civ-formation-counters.json',
  'data/content/timelines/civs.json': 'content-entity-timelines.json',
  'data/content/timelines/units.json': 'content-entity-timelines.json',
  'data/content/timelines/buildings.json': 'content-entity-timelines.json',
  'data/content/timelines/versions.json': 'content-timeline-versions.json',
  ...Object.fromEntries(
    [
      ['civs', 'civs'],
      ['units', 'units'],
      ['techs', 'techs'],
      ['buildings', 'buildings'],
      ['trees', 'trees'],
      ['effects', 'effects'],
      ['siege', 'siege'],
      ['eco', 'eco'],
      ['army_research', 'army-research'],
      ['army_cost_usage', 'army-cost-usage'],
      ['sim_research_prices', 'sim-research-prices'],
      ['civ_evaluation', 'civ-evaluation'],
      ['civ_evaluation_a4_none', 'civ-evaluation'],
      ['civ_evaluation_a3_full', 'civ-evaluation'],
      ['civ_evaluation_a3_none', 'civ-evaluation'],
      ['civ_evaluation_a2_full', 'civ-evaluation'],
      ['civ_evaluation_a2_none', 'civ-evaluation'],
      ['civ_evaluation_naval_a4', 'civ-evaluation-naval'],
      ['civ_evaluation_naval_a3', 'civ-evaluation-naval'],
      ['civ_evaluation_naval_a2', 'civ-evaluation-naval'],
      ['construction', 'construction'],
      ['garrison', 'garrison'],
      ['garrison_general', 'garrison-general'],
      ['garrison_healing', 'garrison-healing'],
      ['garrison_techs', 'garrison-techs'],
      ['garrison_hosts', 'garrison-hosts'],
      ['market', 'market'],
      ['relic_income', 'relic-income'],
      ['charge_attack', 'charge-attack'],
      ['generate_resource', 'generate-resource'],
      ['catalog-introductions', 'catalog-introductions'],
      ['mapCatalog', 'map-catalog'],
      ['mapModels', 'map-models'],
      ['mapPreviews', 'map-previews'],
      ['search-py', 'search-py'],
      ['page-metadata', 'page-metadata'],
      ['scripted_unmodeled_mechanisms', 'scripted-unmodeled-mechanisms'],
    ].map(([file, schema]) => [`data/game/${file}.json`, `data-${schema}.json`]),
  ),
};

export function schemaFileFor(file) {
  if (Object.hasOwn(SCHEMA_CATALOG, file)) return SCHEMA_CATALOG[file];
  if (/^data\/game\/build-orders\/[a-z0-9-]+\.json$/u.test(file)) return 'data-build-order.json';
  if (/^data\/game\/map-replay-manifests\/[a-z0-9-]+\.json$/u.test(file)) return 'data-map-replay-manifest.json';
  return null;
}
