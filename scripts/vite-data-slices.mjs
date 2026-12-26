/**
 * 构建期虚拟数据切片插件（issue 2624）：
 * - virtual:build-order-scopes：8 份开局动作骨架（零正文）
 * - virtual:map-models-index：< 2.5 KiB 紧凑静态标量索引（含 5 值 EnclosedKind 与 40 路由字典）
 * - virtual:map-model/<mapId>/<size>：16 档单模型按需懒包
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build as esbuild } from 'esbuild';

const MULTI_SEED_MIN_MATCHES = 30;
const DEFAULT_DATA_BUILD = 188329;
const ROLE_BITS = { solo: 1, flank: 2, pocket: 4 };
const ROLE_LIST = ['solo', 'flank', 'pocket'];
const MATCH_SIZES = ['1v1', '2v2', '3v3', '4v4'];
const ENCLOSED_KINDS = ['open', 'mixed_wall_forest', 'full_wall', 'forest_choke', 'water_separated'];
const CAL_CODES = { rms_only: 0, small_sample: 1, calibrated: 2 };

const V_BUILD_ORDER_SCOPES = 'virtual:build-order-scopes';
const V_BONUS_SIM_SLICE = 'virtual:bonus-sim-slice';
const V_MAP_MODELS_INDEX = 'virtual:map-models-index';
const V_MAP_MODEL_PREFIX = 'virtual:map-model/';

function summarizeModelCalibration(model) {
  const stats = [];
  let manifestBuild = null;
  let hasWalkable = false;

  const ingestMetric = (metric) => {
    if (!metric || metric.status !== 'known') return;
    if (metric.walkableCompanion) hasWalkable = true;
    const s = metric.samples;
    if (!s) return;
    const matchCount = s.sampleMatchCount ?? s.matchIds.length;
    stats.push({ matchCount, calibrated: s.isMultiSeedCalibrated === true && matchCount >= MULTI_SEED_MIN_MATCHES });
    if (manifestBuild === null && s.manifestSummary?.build) manifestBuild = s.manifestSummary.build;
  };

  for (const route of model.spatialRoutes ?? []) ingestMetric(route.metric);
  for (const metric of Object.values(model.distances ?? {})) ingestMetric(metric);
  for (const slice of Object.values(model.roleSiteDistances ?? {})) {
    for (const metric of Object.values(slice ?? {})) {
      if (metric?.status === 'known' && metric.walkableCompanion) hasWalkable = true;
    }
  }
  for (const prof of [
    model.goldExposureStats,
    model.elevationProfile,
    model.enclosureProfile,
    model.opennessProfile,
    model.chokepointProfile,
    model.nomadProfile,
  ]) {
    if (prof) {
      stats.push({
        matchCount: prof.sampleMatchCount,
        calibrated: prof.isMultiSeedCalibrated === true && prof.sampleMatchCount >= MULTI_SEED_MIN_MATCHES,
      });
    }
  }

  let sampleMatchCount = 0;
  let hasAnyCalibrated = false;
  for (const st of stats) {
    if (st.matchCount > sampleMatchCount) sampleMatchCount = st.matchCount;
    if (st.calibrated) hasAnyCalibrated = true;
  }
  const isCal = sampleMatchCount >= MULTI_SEED_MIN_MATCHES && hasAnyCalibrated;
  const state = isCal ? 'calibrated' : sampleMatchCount > 0 ? 'small_sample' : 'rms_only';
  const base = model.rmsAnchor.scriptFile.split('/').pop()?.trim();
  return {
    state,
    sampleMatchCount,
    dataBuild: manifestBuild ?? DEFAULT_DATA_BUILD,
    scriptFile: base || `${model.en}.rms`,
    hasWalkable,
  };
}

const CLOSED_SECONDARY = new Set([
  'flank_to_direct_enemy_gate',
  'flank_to_ally_flank_gate',
  'flank_to_cross_enemy_gate',
  'flank_to_ally_pocket_gate',
  'flank_to_relic_farthest',
  'pocket_to_ally_same_flank_gate',
  'pocket_to_ally_opposite_flank_gate',
  'pocket_to_ally_pocket_gate',
  'pocket_to_direct_enemy_pocket_gate',
  'pocket_to_same_enemy_flank_gate',
  'pocket_to_opposite_enemy_flank_gate',
  'pocket_to_relic_farthest',
]);
const OPEN_OR_FOREST_SECONDARY = new Set(['solo_to_relic_farthest', 'flank_to_relic_farthest', 'pocket_to_relic_farthest']);

function isPrimaryRoute(enclosedKind, routeId) {
  const sec = enclosedKind === 'open' || enclosedKind === 'forest_choke' ? OPEN_OR_FOREST_SECONDARY : CLOSED_SECONDARY;
  return !sec.has(routeId);
}

export function buildCompactMapModelsIndex(root = process.cwd()) {
  const data = JSON.parse(readFileSync(join(root, 'data/game/mapModels.json'), 'utf8'));
  const routeSet = new Set();
  for (const model of data.maps) {
    for (const route of model.spatialRoutes ?? []) {
      if (isPrimaryRoute(model.topology.enclosedKind, route.routeId)) routeSet.add(route.routeId);
    }
  }
  const r = [...routeSet].sort();
  const rIdx = new Map(r.map((id, i) => [id, i]));
  const m = {};

  for (const model of data.maps) {
    const cal = summarizeModelCalibration(model);
    if (!m[model.mapId]) {
      const ekIdx = ENCLOSED_KINDS.indexOf(model.topology.enclosedKind);
      if (ekIdx < 0) throw new Error(`未知 enclosedKind: ${model.topology.enclosedKind}`);
      m[model.mapId] = [
        ekIdx,
        (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad' ? 1 : 0,
        model.topology.hasWater ? 1 : 0,
        (model.zones.inside.naturalFood.herdPresets?.length ?? 0) > 1 ? 1 : 0,
        model.startingAssets.townCenterCount,
        cal.scriptFile,
        [],
      ];
    }
    const rolesMask = model.teamLayout.availableRoles.reduce((mask, role) => mask | (ROLE_BITS[role] ?? 0), 0);
    const defRoleIdx = ROLE_LIST.indexOf(model.teamLayout.defaultRole);
    const routesByRole = {};
    for (const route of model.spatialRoutes ?? []) {
      if (!isPrimaryRoute(model.topology.enclosedKind, route.routeId)) continue;
      const ri = ROLE_LIST.indexOf(route.fromRole);
      const list = (routesByRole[ri] ??= []);
      list.push(rIdx.get(route.routeId));
    }
    const sec = model.distances.secondaryGoldFromTcTiles;
    const secRange = sec?.status === 'known' ? [sec.range.min, sec.range.typical, sec.range.max] : 0;
    const pond = model.chokepointProfile?.homePondPresenceRatio;
    const grid = model.nomadProfile?.actualGridDimensionTiles;
    const flags = cal.hasWalkable ? 1 : 0;
    const extra = {};
    if (pond) extra.p = [pond.count, pond.total];
    if (typeof grid === 'number') extra.g = grid;
    if (cal.dataBuild !== DEFAULT_DATA_BUILD) extra.b = cal.dataBuild;
    if (flags) extra.w = 1;
    const tuple = [CAL_CODES[cal.state], cal.sampleMatchCount, rolesMask, defRoleIdx, routesByRole, secRange];
    if (Object.keys(extra).length > 0) tuple.push(extra);
    else if (secRange === 0) tuple.pop();
    const sizeIdx = MATCH_SIZES.indexOf(model.matchSize);
    if (sizeIdx < 0) throw new Error(`未知 matchSize: ${model.matchSize}`);
    m[model.mapId][6][sizeIdx] = tuple;
  }

  return { b: DEFAULT_DATA_BUILD, r, m };
}

function buildOrderScopesJson(root = process.cwd()) {
  const dir = join(root, 'data/game/build-orders');
  const orders = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
    .sort((a, b) => a.target.age - b.target.age || a.target.vils - b.target.vils || a.id.localeCompare(b.id));
  return JSON.stringify(
    orders.map((bo) => ({
      id: bo.id,
      target: bo.target,
      steps: bo.steps.map((s) => ({
        ...(s.phase ? { phase: s.phase } : {}),
        actions: s.actions,
      })),
    })),
  );
}

async function buildBonusSimSliceJson(root = process.cwd()) {
  const scopeSource = `export default ${buildOrderScopesJson(root)};`;
  const result = await esbuild({
    entryPoints: [join(root, 'src/domain/bonusSimEval.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    target: 'node20',
    define: {
      'import.meta.env': JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('VITE_')))),
    },
    plugins: [{
      name: 'virtual-scopes-for-bonus',
      setup(b) {
        b.onResolve({ filter: /^virtual:build-order-scopes$/ }, () => ({ path: 'scopes', namespace: 'v-scopes' }));
        b.onLoad({ filter: /.*/, namespace: 'v-scopes' }, () => ({ contents: scopeSource, loader: 'js' }));
      },
    }],
  });
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', result.outputFiles[0].text);
  fn(mod, mod.exports, () => { throw new Error('unexpected require in bonusSimEval'); });
  return JSON.stringify(mod.exports.evalBonusSimSlice());
}

export function dataSlicesPlugin() {
  const root = resolve(process.cwd());
  let modelMapCache = null;
  let bonusSimSliceCache = null;
  const getModelsByKey = () => {
    if (!modelMapCache) {
      const data = JSON.parse(readFileSync(join(root, 'data/game/mapModels.json'), 'utf8'));
      modelMapCache = new Map(data.maps.map((m) => [`${m.mapId}/${m.matchSize}`, m]));
    }
    return modelMapCache;
  };

  return {
    name: 'aoe2-data-slices',
    buildStart() {
      modelMapCache = null;
      bonusSimSliceCache = null;
    },
    resolveId(id) {
      if (id === V_BUILD_ORDER_SCOPES || id === V_BONUS_SIM_SLICE || id === V_MAP_MODELS_INDEX || id.startsWith(V_MAP_MODEL_PREFIX)) {
        return `\0${id}`;
      }
      return null;
    },
    async load(id) {
      if (id === `\0${V_BUILD_ORDER_SCOPES}`) {
        return `export default ${buildOrderScopesJson(root)};`;
      }
      if (id === `\0${V_BONUS_SIM_SLICE}`) {
        bonusSimSliceCache ??= await buildBonusSimSliceJson(root);
        return `export default ${bonusSimSliceCache};`;
      }
      if (id === `\0${V_MAP_MODELS_INDEX}`) {
        return `export default ${JSON.stringify(buildCompactMapModelsIndex(root))};`;
      }
      if (id.startsWith(`\0${V_MAP_MODEL_PREFIX}`)) {
        const key = id.slice(`\0${V_MAP_MODEL_PREFIX}`.length);
        const model = getModelsByKey().get(key);
        if (!model) throw new Error(`未找到地图模型切片：${key}`);
        return `export default ${JSON.stringify(model)};`;
      }
      return null;
    },
  };
}
