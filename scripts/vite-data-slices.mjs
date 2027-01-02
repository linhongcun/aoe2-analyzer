/**
 * 构建期虚拟数据切片插件（issue 2624）：
 * - virtual:build-order-scopes：8 份开局动作骨架（零正文）
 * - virtual:map-models-index：< 2.5 KiB 紧凑静态标量索引（含 5 值 EnclosedKind 与 40 路由字典）
 * - virtual:map-model/<mapId>/<size>：16 档单模型按需懒包
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build as esbuild } from 'esbuild';

const MULTI_SEED_MIN_MATCHES = 30;
const DEFAULT_DATA_BUILD = 188329;
const ROLE_BITS = { solo: 1, flank: 2, pocket: 4 };
const LB_BITS = { rm_1v1: 1, rm_team: 2, unranked: 4 };
const CORE_BF_SITE_KEYS = [
  'siteWoodFromTcTiles',
  'secondWoodFromTcTiles',
  'siteBerriesFromTcTiles',
  'siteBoarFromTcTiles',
  'siteGoldFromTcTiles',
  'secondaryGoldFromTcTiles',
  'mainGoldToSecondaryGoldTiles',
  'siteStoneFromTcTiles',
];
const ROLE_LIST = ['solo', 'flank', 'pocket'];
const MATCH_SIZES = ['1v1', '2v2', '3v3', '4v4'];
const ENCLOSED_KINDS = ['open', 'mixed_wall_forest', 'full_wall', 'forest_choke', 'water_separated'];
const CAL_CODES = { rms_only: 0, small_sample: 1, calibrated: 2 };

const V_BUILD_ORDER_SCOPES = 'virtual:build-order-scopes';
const V_BONUS_SIM_SLICE = 'virtual:bonus-sim-slice';
const V_CONSTRUCTION_TC_SICILIANS = 'virtual:construction-tc-sicilians';
const V_MAP_CATALOG_LITE = 'virtual:map-catalog-lite';
const V_MAP_MODELS_INDEX = 'virtual:map-models-index';
const V_MAP_MODEL_PREFIX = 'virtual:map-model/';

const TC_BUILDING_ID = 109;
const SICILIAN_TC_FORMS = [621, 617, 484, 597];
const SICILIAN_TIME_TARGETS = new Set([
  'unit:82',
  ...SICILIAN_TC_FORMS.map((id) => `unit:${id}`),
  'class:27',
  'class:39',
  'class:52',
]);
const sameIdList = (actual, expected) =>
  Array.isArray(actual) && actual.length === expected.length && actual.every((id, index) => id === expected[index]);

function isPositiveFinite(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

function isValidPondRatio(pond) {
  return Boolean(
    pond &&
      Number.isInteger(pond.count) &&
      Number.isInteger(pond.total) &&
      pond.total >= 1 &&
      pond.count >= 0 &&
      pond.count <= pond.total &&
      (typeof pond.ratio !== 'number' || Math.abs(pond.ratio - pond.count / pond.total) <= 0.005),
  );
}

function hasVerifiedBfWalkableMedian(model) {
  for (const route of model.spatialRoutes ?? []) {
    if (route.routeId === 'solo_to_enemy_choke' && route.metric?.status === 'known' && isPositiveFinite(route.metric.walkableCompanion?.range?.typical)) {
      return true;
    }
  }
  const distances = model.distances ?? {};
  for (const key of CORE_BF_SITE_KEYS) {
    const metric = distances[key];
    if (metric?.status === 'known' && isPositiveFinite(metric.walkableCompanion?.range?.typical)) return true;
  }
  return false;
}

function computeLeaderboardMask(manifestSummary) {
  const sources = manifestSummary?.leaderboardSources;
  if (!Array.isArray(sources) || sources.length === 0) return 0;
  let mask = 0;
  for (const src of sources) {
    const bit = LB_BITS[src];
    if (!bit) return 0;
    mask |= bit;
  }
  return mask;
}

function summarizeModelCalibration(model) {
  const stats = [];
  let manifestBuild = null;
  let manifestSummary = null;
  let hasWalkable = false;

  const ingestMetric = (metric) => {
    if (!metric || metric.status !== 'known') return;
    if (metric.walkableCompanion) hasWalkable = true;
    const s = metric.samples;
    if (!s) return;
    const matchCount = s.sampleMatchCount ?? s.matchIds.length;
    stats.push({ matchCount, calibrated: s.isMultiSeedCalibrated === true && matchCount >= MULTI_SEED_MIN_MATCHES });
    if (manifestSummary === null && s.manifestSummary) manifestSummary = s.manifestSummary;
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
  const effectiveWalkable = model.mapId === 'black-forest' && model.matchSize === '1v1' ? hasVerifiedBfWalkableMedian(model) : hasWalkable;
  return {
    state,
    sampleMatchCount,
    dataBuild: manifestBuild ?? DEFAULT_DATA_BUILD,
    scriptFile: base || `${model.en}.rms`,
    hasWalkable: effectiveWalkable,
    manifestSummary,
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
    const reveal = model.chokepointProfile?.revealMapBreakdown;
    const grid = model.nomadProfile?.actualGridDimensionTiles;
    const flags = cal.hasWalkable ? 1 : 0;
    const lbMask = computeLeaderboardMask(cal.manifestSummary);
    const defaultLbMask = model.matchSize === '1v1' ? LB_BITS.rm_1v1 : LB_BITS.rm_team;
    const extra = {};
    if (isValidPondRatio(pond)) extra.p = [pond.count, pond.total];
    if (typeof grid === 'number') extra.g = grid;
    if (cal.dataBuild !== DEFAULT_DATA_BUILD) extra.b = cal.dataBuild;
    if (flags) extra.w = 1;
    if (lbMask !== defaultLbMask) extra.l = lbMask;
    if (
      reveal &&
      Number.isInteger(reveal.normalMatchCount) &&
      reveal.normalMatchCount >= 0 &&
      Number.isInteger(reveal.exploredMatchCount) &&
      reveal.exploredMatchCount >= 0
    ) {
      extra.v = [reveal.normalMatchCount, reveal.exploredMatchCount];
    }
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

export function buildMapCatalogLite(root = process.cwd()) {
  const data = JSON.parse(readFileSync(join(root, 'data/game/mapCatalog.json'), 'utf8'));
  return data.maps.map((m) =>
    m.preview.image === `img/maps/${m.id}.webp`
      ? [m.id, m.name, m.en]
      : [m.id, m.name, m.en, m.preview.image],
  );
}

export function buildConstructionTcSicilians(root = process.cwd()) {
  const data = JSON.parse(readFileSync(join(root, 'data/game/construction.json'), 'utf8'));
  const tc = data.buildings?.[String(TC_BUILDING_ID)];
  const forms = Array.isArray(tc?.forms) ? tc.forms : [];
  const allTimes = new Set();
  for (const civ of Object.values(data.civs ?? {})) {
    const units = data.unitSets?.[civ.units];
    if (!units) continue;
    for (const form of forms) {
      const value = units[String(form)]?.time;
      if (typeof value === 'number' && Number.isFinite(value)) allTimes.add(value);
    }
  }
  const tcTime = allTimes.size === 1 ? [...allTimes][0] : null;
  const tcOk = Boolean(tc?.supported && sameIdList(forms, SICILIAN_TC_FORMS));
  const sCiv = data.civs?.Sicilians;
  const sUnits = sCiv ? data.unitSets?.[sCiv.units] : undefined;
  const sAuto = sCiv ? data.automaticSets?.[sCiv.automatic] : undefined;
  const rules = Array.isArray(sAuto) ? sAuto.filter((r) => r.id === 770) : [];
  const formTimes = forms.map((id) => sUnits?.[String(id)]?.time);
  const validForms =
    tcOk &&
    !!sUnits &&
    SICILIAN_TC_FORMS.every((id) => {
      const unit = sUnits[String(id)];
      return (
        unit?.class === 3 &&
        typeof unit.time === 'number' &&
        Number.isFinite(unit.time) &&
        unit.time > 0 &&
        sameIdList(unit.at, [118]) &&
        [118, 212].every((b) => sUnits[String(b)]?.class === 4 && sUnits[String(b)]?.rate === 1)
      );
    });
  const validRule =
    rules.length === 1 &&
    sameIdList(rules[0].requires, [307]) &&
    rules[0].count === 1 &&
    Array.isArray(rules[0].commands) &&
    rules[0].commands.length === SICILIAN_TIME_TARGETS.size &&
    new Set(rules[0].commands.map((c) => (c.A >= 0 ? `unit:${c.A}` : `class:${c.B}`))).size === SICILIAN_TIME_TARGETS.size &&
    rules[0].commands.every(
      (c) => c.Type === 5 && c.C === 101 && Number.isFinite(c.D) && c.D > 0 && SICILIAN_TIME_TARGETS.has(c.A >= 0 ? `unit:${c.A}` : `class:${c.B}`),
    );
  const sOk = Boolean(sCiv && sUnits && validForms && validRule);
  const ecoPath = join(root, 'data/game/eco.json');
  const buildingIds = existsSync(ecoPath)
    ? Object.keys(JSON.parse(readFileSync(ecoPath, 'utf8')).buildings ?? {}).map(Number).filter(Number.isInteger).sort((a, b) => a - b)
    : Object.keys(sUnits ?? {}).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
  const cls = {};
  if (sUnits) {
    for (const id of buildingIds) {
      const physical = id === TC_BUILDING_ID ? sUnits[String(forms[0])] : sUnits[String(id)];
      if (physical && Number.isInteger(physical.class) && physical.class >= 0) (cls[String(physical.class)] ??= []).push(id);
    }
  }
  const times = formTimes.every((t) => typeof t === 'number' && Number.isFinite(t) && t > 0) ? formTimes : [];
  return { tcTime, tcOk, forms, times, sOk, cls };
}

async function buildBonusSimSliceJson(root = process.cwd()) {
  const scopeSource = `export default ${buildOrderScopesJson(root)};`;
  const tcSiciliansSource = `export default ${JSON.stringify(buildConstructionTcSicilians(root))};`;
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
        b.onResolve({ filter: /^virtual:construction-tc-sicilians$/ }, () => ({ path: 'tc-sicilians', namespace: 'v-tc-sicilians' }));
        b.onLoad({ filter: /.*/, namespace: 'v-tc-sicilians' }, () => ({ contents: tcSiciliansSource, loader: 'js' }));
      },
    }],
  });
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', result.outputFiles[0].text);
  fn(mod, mod.exports, () => { throw new Error('unexpected require in bonusSimEval'); });
  return JSON.stringify(mod.exports.evalBonusSimSlice());
}

export function stripEffectsAuditFields(raw) {
  if (!raw || typeof raw !== 'object' || !raw.civs || typeof raw.civs !== 'object') return raw;
  const stripEntry = (entry) => {
    if (!entry || typeof entry !== 'object' || !('linked' in entry)) return entry;
    const { linked: _linked, ...rest } = entry;
    return rest;
  };
  const civs = {};
  for (const [civEn, civRec] of Object.entries(raw.civs)) {
    if (!civRec || typeof civRec !== 'object') {
      civs[civEn] = civRec;
      continue;
    }
    const nextCiv = { ...civRec };
    if (Array.isArray(civRec.bonus)) nextCiv.bonus = civRec.bonus.map(stripEntry);
    if (Array.isArray(civRec.conditional)) nextCiv.conditional = civRec.conditional.map(stripEntry);
    if (civRec.fresh && typeof civRec.fresh === 'object') {
      const fresh = {};
      for (const [k, fr] of Object.entries(civRec.fresh)) {
        fresh[k] = fr && typeof fr === 'object' ? { ok: fr.ok } : fr;
      }
      nextCiv.fresh = fresh;
    }
    civs[civEn] = nextCiv;
  }
  return { ...raw, civs };
}

const ECO_KEEP_NULL_LABEL_TECHS = Object.freeze({
  Georgians: new Set([925, 926, 934]),
  Armenians: new Set([949, 957]),
});

export function stripEcoAuditFields(raw) {
  if (!raw || typeof raw !== 'object' || !raw.civEco || typeof raw.civEco !== 'object') return raw;
  const civEco = {};
  for (const [civEn, rows] of Object.entries(raw.civEco)) {
    const keepNullTechs = Object.hasOwn(ECO_KEEP_NULL_LABEL_TECHS, civEn) ? ECO_KEEP_NULL_LABEL_TECHS[civEn] : null;
    civEco[civEn] = Array.isArray(rows)
      ? rows.map((row) => {
          if (!row || typeof row !== 'object' || !Array.isArray(row.effects)) return row;
          const keepNullLabel = Boolean(keepNullTechs && row.source === 'bonus' && keepNullTechs.has(row.tech));
          let changed = false;
          const effects = row.effects.map((eff) => {
            if (!eff || typeof eff !== 'object') return eff;
            const dropLabel = Object.hasOwn(eff, 'label') && !(keepNullLabel && eff.label === null);
            const dropTechName = eff.kind !== 'freeTech' && Object.hasOwn(eff, 'techName');
            if (!dropLabel && !dropTechName) return eff;
            changed = true;
            const next = { ...eff };
            if (dropLabel) delete next.label;
            if (dropTechName) delete next.techName;
            return next;
          });
          return changed ? { ...row, effects } : row;
        })
      : rows;
  }
  return { ...raw, civEco };
}

export function dataSlicesPlugin() {
  const root = resolve(process.cwd());
  const collectTargets = (rel) => {
    const abs = resolve(root, rel);
    const targets = new Set([abs]);
    try {
      targets.add(realpathSync(abs));
    } catch {
      // 合成根目录下可能不存在对应数据文件
    }
    return targets;
  };
  const effectsTargets = collectTargets('data/game/effects.json');
  const ecoTargets = collectTargets('data/game/eco.json');
  const matchesTargets = (resolvedId, realId, targets) => targets.has(resolvedId) || (realId !== null && targets.has(realId));
  let isBuild = false;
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
    configResolved(cfg) {
      isBuild = cfg.command === 'build';
    },
    buildStart() {
      modelMapCache = null;
      bonusSimSliceCache = null;
    },
    resolveId(id) {
      if (
        id === V_BUILD_ORDER_SCOPES ||
        id === V_BONUS_SIM_SLICE ||
        id === V_CONSTRUCTION_TC_SICILIANS ||
        id === V_MAP_CATALOG_LITE ||
        id === V_MAP_MODELS_INDEX ||
        id.startsWith(V_MAP_MODEL_PREFIX)
      ) {
        return `\0${id}`;
      }
      return null;
    },
    async load(id) {
      if (isBuild && typeof id === 'string' && !id.startsWith('\0')) {
        const cleanId = id.split('?', 1)[0];
        if (cleanId) {
          const resolvedId = resolve(cleanId);
          let realId = null;
          if (!effectsTargets.has(resolvedId) && !ecoTargets.has(resolvedId)) {
            try {
              realId = realpathSync(resolvedId);
            } catch {
              realId = null;
            }
          }
          if (matchesTargets(resolvedId, realId, effectsTargets)) {
            return JSON.stringify(stripEffectsAuditFields(JSON.parse(readFileSync(cleanId, 'utf8'))));
          }
          if (matchesTargets(resolvedId, realId, ecoTargets)) {
            return JSON.stringify(stripEcoAuditFields(JSON.parse(readFileSync(cleanId, 'utf8'))));
          }
        }
      }
      if (id === `\0${V_BUILD_ORDER_SCOPES}`) {
        return `export default ${buildOrderScopesJson(root)};`;
      }
      if (id === `\0${V_BONUS_SIM_SLICE}`) {
        bonusSimSliceCache ??= await buildBonusSimSliceJson(root);
        return `export default ${bonusSimSliceCache};`;
      }
      if (id === `\0${V_CONSTRUCTION_TC_SICILIANS}`) {
        return `export default ${JSON.stringify(buildConstructionTcSicilians(root))};`;
      }
      if (id === `\0${V_MAP_CATALOG_LITE}`) {
        return `export default ${JSON.stringify(buildMapCatalogLite(root))};`;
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
