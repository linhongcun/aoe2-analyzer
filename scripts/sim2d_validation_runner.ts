import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { civByEn, loadCore, loadTrees, type Core } from '../src/data/index';
import { militaryTechAge } from '../src/domain/availabilityAge';
import { groupFight, oneVOneFight } from '../src/domain/duel';
import {
  canonDuelEnv, canonDuelFriendlyFire, canonDuelKite, canonDuelParams, canonDuelRelics, canonDuelSeed,
  decodeDuelEnv, decodeDuelFriendlyFire, decodeDuelKite, decodeDuelParams, decodeDuelRelics, decodeDuelSeed,
} from '../src/domain/duelParams';
import { fmtSide, parseUpgradeSide, type SideSpec } from '../src/domain/duelState';
import {
  decodeMixedDuel, encodeMixedDuel, mixedDataVersion,
  type MixedBuildingInput, type MixedDuelInput, type MixedSideInput,
} from '../src/domain/mixedDuelParams';
import { MIXED_RULE, mixedFight } from '../src/domain/mixedFight';
import type { SimContext } from '../src/domain/simulator';
import { computeBuildingInitialGap } from '../src/domain/sim2d/buildingPlacement';
import type { FormationEnvOptions } from '../src/domain/sim2d/formation';
import {
  runSim2d, runSim2dBatch, SIM2D_DEFAULT_SEED, SIM2D_SPECIAL_MECH_ORDER,
  type Sim2dBuildingSlotInput, type Sim2dBuildingSummary, type Sim2dGarrisonSummary, type Sim2dHook,
  type Sim2dOptions, type Sim2dRowInput, type Sim2dRowSummary, type Sim2dSideSummary, type Sim2dSummary,
} from '../src/domain/sim2d/index';
import type { Trees } from '../src/domain/types';
import { buildDuelBattleEnvView, buildMixedBattleEnvView, buildSim2dEnvOptions } from '../src/features/duel/logic/duelEnvView';
import { isUnavail, resolve, selectedTechsOf } from '../src/features/duel/logic/duelSide';
import { isPresetSelectableMixedTech, resolveMixedSide, type MixedSideView } from '../src/features/duel/logic/mixedDuel';
import { buildSim2dSpecialBundle, type Sim2dSpecialBundle } from '../src/features/duel/logic/sim2dSpecialAdapter';
import type { ScenarioBaseline, ScenarioSideConfig, Sim2dValidationScenario, ValidationProblem } from './sim2d_validation_types';

export interface DataSourcesPinFile {
  patch?: { build: number };
  sources?: Record<string, { commit: string; sha256?: string }>;
}

export interface ValidationContext {
  core: Core; trees: Trees; simCtx: SimContext; dataSources: DataSourcesPinFile; mixedData: string;
}

export interface CompiledScenario {
  scenario: Sim2dValidationScenario;
  rowsA: Sim2dRowInput[];
  rowsB: Sim2dRowInput[];
  buildings?: { a: Sim2dBuildingSlotInput[]; b: Sim2dBuildingSlotInput[] };
  simOpts: Sim2dOptions;
  referenceUrl: string;
  initialGapTiles: number;
  activeSpecialMechs: string[];
  analyticReference: ScenarioBaseline['analyticReference'];
  bundle: Sim2dSpecialBundle;
}

export interface ScenarioExecution {
  compiled: CompiledScenario; model: Omit<ScenarioBaseline, 'comparison'>; hookZeroPerturb: boolean;
}

export const round4 = (n: number): number => Number(n.toFixed(4));
export const round6 = (n: number): number => Number(n.toFixed(6));

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(obj[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function computeConfigDigest(config: unknown): string {
  return createHash('sha256').update(stableJson(config)).digest('hex');
}

export async function loadValidationContext(root: string): Promise<ValidationContext> {
  const dataSources = JSON.parse(readFileSync(join(root, 'data/sources/data_sources.json'), 'utf8')) as DataSourcesPinFile;
  const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  const techByEn = Object.fromEntries(core.techs.map((tech) => [tech.en, tech]));
  return { core, trees, simCtx: { techs: core.techs, trees, techByEn }, dataSources, mixedData: mixedDataVersion(dataSources) };
}

function makeObserver() {
  let enemyEliminatedAt: number | null = null;
  let enemyEliminatedSide: 'a' | 'b' | 'both' | null = null;
  let firstRangedHitAtA: number | null = null;
  let firstRangedHitAtB: number | null = null;
  let firstHitAtA: number | null = null;
  let firstHitAtB: number | null = null;
  const buildingDestroyedAt = new Map<string, number>();
  const hook: Sim2dHook = {
    id: 'validation-passive-observer',
    onHit(ctx, attacker, target, hit) {
      if (attacker.side === target.side) return;
      const at = round6(ctx.time);
      if (attacker.side === 'a') {
        firstHitAtA ??= at;
        if (!hit.isMelee) firstRangedHitAtA ??= at;
      } else {
        firstHitAtB ??= at;
        if (!hit.isMelee) firstRangedHitAtB ??= at;
      }
    },
    onDeath(ctx, victim) {
      // 建筑倒塌时刻统一采用 onDeath 当前 tick 起点 ctx.time，与引擎事件记录同刻，不再追加 dt。
      if (victim.entityKind === 'building' && victim.buildingIndex !== undefined) {
        buildingDestroyedAt.set(`${victim.side}:${victim.buildingIndex}`, round6(ctx.time));
      }
    },
    onAfterDamageCommit(ctx) {
      if (enemyEliminatedAt !== null) return;
      let aAlive = 0;
      let bAlive = 0;
      for (const unit of ctx.units) {
        if (!unit.alive) continue;
        if (unit.side === 'a') aAlive += 1;
        else bAlive += 1;
      }
      // 敌全灭时刻与伤害提交后的下一 tick 边界一致，因此这里明确追加 dt。
      if (aAlive === 0 || bAlive === 0) {
        enemyEliminatedAt = round6(ctx.time + ctx.dt);
        enemyEliminatedSide = aAlive === 0 && bAlive === 0 ? 'both' : aAlive === 0 ? 'a' : 'b';
      }
    },
  };
  return {
    hook,
    read: () => ({ enemyEliminatedAt, enemyEliminatedSide, firstRangedHitAtA, firstRangedHitAtB, firstHitAtA, firstHitAtB, buildingDestroyedAt }),
  };
}

function compileMixSide(ctx: ValidationContext, side: ScenarioSideConfig, key: 'a' | 'b'): { input: MixedSideInput; view: MixedSideView } {
  const buildings: MixedBuildingInput[] | undefined = side.buildings?.map((building) => ({
    bid: String(building.bid),
    pos: building.pos,
    ...(building.garrison?.length ? { garrison: building.garrison.map((g) => ({ uid: String(g.uid), qty: String(g.qty), ...(g.entry ? { entry: g.entry } : {}) })) } : {}),
  }));
  const base: MixedSideInput = {
    civ: side.civ,
    age: String(side.age),
    techs: Array.isArray(side.techs) ? side.techs.map(String) : [],
    rows: side.rows.map((row) => ({ uid: String(row.uid), qty: String(row.qty) })),
    ...(buildings?.length ? { buildings } : {}),
    ...(side.relics ? { relics: String(side.relics) } : {}),
  };
  const first = resolveMixedSide(ctx.simCtx, ctx.core, base, key);
  if (side.techs !== 'c') return { input: base, view: first };
  const fullTechs = first.techs
    .filter((tech) => isPresetSelectableMixedTech(tech) && militaryTechAge(side.civ, tech.t.id, tech.t.age) <= side.age)
    .map((tech) => String(tech.t.id));
  const input: MixedSideInput = { ...base, techs: fullTechs };
  return { input, view: resolveMixedSide(ctx.simCtx, ctx.core, input, key) };
}

function analyticUnavailable(mode: ScenarioBaseline['analyticReference']['mode']): ScenarioBaseline['analyticReference'] {
  return { available: false, mode, winner: null, duration: null, aAlive: null, bAlive: null, aHp: null, bHp: null, disclaimerZh: '仅供模型间分歧参照，非 DE 188329 实机真值' };
}

function compileMixedScenario(ctx: ValidationContext, scenario: Sim2dValidationScenario): Omit<CompiledScenario, 'scenario'> {
  const cfg = scenario.config;
  const ca = compileMixSide(ctx, cfg.a, 'a');
  const cb = compileMixSide(ctx, cfg.b, 'b');
  const errors = [...ca.view.errors, ...cb.view.errors].map((item) => `${item.field}: ${item.message}`);
  if (errors.length || !ca.view.army || !cb.view.army) throw new Error(`${scenario.id} 混编配置无效：${errors.join('；') || '单位行未解析'}`);
  const input: MixedDuelInput = {
    rule: MIXED_RULE,
    data: ctx.mixedData,
    a: ca.input,
    b: cb.input,
    ...(cfg.friendlyFireOnAllies ? {} : { friendlyFire: false as const }),
    ...(cfg.elevation === 'flat' ? {} : { elevation: cfg.elevation }),
    ...(cfg.terrainFormation === 'open' ? {} : { terrainFormation: cfg.terrainFormation }),
  };
  const encoded = encodeMixedDuel(input);
  const decoded = decodeMixedDuel(encoded);
  if (decoded.errors.length || !isDeepStrictEqual(decoded.input, input)) throw new Error(`${scenario.id} 混编 URL 往返不一致`);
  const bundle = buildSim2dSpecialBundle(
    ctx.simCtx,
    ca.view.rows.map((row, index) => ({ resolved: row.resolved!, count: cfg.a.rows[index]!.qty })),
    cb.view.rows.map((row, index) => ({ resolved: row.resolved!, count: cfg.b.rows[index]!.qty })),
  );
  const bldA = (ca.view.buildings ?? []).map((building) => building.slot!).filter(Boolean);
  const bldB = (cb.view.buildings ?? []).map((building) => building.slot!).filter(Boolean);
  const buildings = bldA.length || bldB.length ? { a: bldA, b: bldB } : undefined;
  const envView = buildMixedBattleEnvView(input, { a: ca.view, b: cb.view });
  const simOpts: Sim2dOptions = {
    ...buildSim2dEnvOptions(envView),
    seed: SIM2D_DEFAULT_SEED,
    kite: cfg.kite,
    friendlyFireOnAllies: cfg.friendlyFireOnAllies,
    recordReplay: false,
    enabledHookIds: bundle.enabledHookIds,
  };
  const initialGapTiles = computeBuildingInitialGap(bundle.a, bundle.b, buildings, simOpts as FormationEnvOptions);
  let analyticReference = analyticUnavailable('unsupported-buildings');
  if (!buildings) {
    const result = mixedFight(ca.view.army, cb.view.army);
    analyticReference =
      result.status === 'error'
        ? analyticUnavailable('mixed')
        : {
            available: true,
            mode: 'mixed',
            winner: result.status === 'win' ? result.winner : result.status === 'draw' ? 'draw' : null,
            duration: round6(result.duration),
            aAlive: result.a.total.alive,
            bAlive: result.b.total.alive,
            aHp: round4(result.a.total.hp),
            bHp: round4(result.b.total.hp),
            disclaimerZh: '仅供模型间分歧参照，非 DE 188329 实机真值',
          };
  }
  return {
    rowsA: bundle.a,
    rowsB: bundle.b,
    ...(buildings ? { buildings } : {}),
    simOpts,
    referenceUrl: `https://linhongcun.github.io/aoe2-analyzer/#/duel?${encoded.toString()}`,
    initialGapTiles,
    activeSpecialMechs: SIM2D_SPECIAL_MECH_ORDER.filter((id) => bundle.activeMechs.has(id)),
    analyticReference,
    bundle,
  };
}

function compileSingleScenario(ctx: ValidationContext, scenario: Sim2dValidationScenario): Omit<CompiledScenario, 'scenario'> {
  const cfg = scenario.config;
  if (cfg.mode === 'mix') throw new Error(`${scenario.id} 混编场景不得走单兵种编译路径`);
  if (cfg.a.rows.length !== 1 || cfg.b.rows.length !== 1) throw new Error(`${scenario.id} 单兵种模式必须每方恰好一行`);
  const mode: '1' | 'n' = cfg.mode;
  const specA: SideSpec = { uid: cfg.a.rows[0]!.uid, civ: cfg.a.civ, age: cfg.a.age, ageSet: true, techs: cfg.a.techs };
  const specB: SideSpec = { uid: cfg.b.rows[0]!.uid, civ: cfg.b.civ, age: cfg.b.age, ageSet: true, techs: cfg.b.techs };
  const resA = resolve(ctx.simCtx, ctx.core.unitById, specA, specA.uid, cfg.a.relics ?? 0);
  const resB = resolve(ctx.simCtx, ctx.core.unitById, specB, specB.uid, cfg.b.relics ?? 0);
  if (isUnavail(resA) || isUnavail(resB)) throw new Error(`${scenario.id} 文明或单位组合不可用`);
  let query = new URLSearchParams({ a: fmtSide(specA), b: fmtSide(specB), m: mode });
  query = canonDuelParams(query, { mode, na: cfg.a.rows[0]!.qty, nb: cfg.b.rows[0]!.qty, bud: 3000, vils: 10, mins: 10 });
  query = canonDuelKite(query, cfg.kite);
  query = canonDuelRelics(query, { a: cfg.a.relics ?? 0, b: cfg.b.relics ?? 0 });
  query = canonDuelSeed(query, SIM2D_DEFAULT_SEED);
  query = canonDuelFriendlyFire(query, cfg.friendlyFireOnAllies);
  const env = { elevation: cfg.elevation, terrainFormation: cfg.terrainFormation } as const;
  query = canonDuelEnv(query, env, mode !== '1');
  const roundTripOk =
    isDeepStrictEqual(parseUpgradeSide(query.get('a')), specA) &&
    isDeepStrictEqual(parseUpgradeSide(query.get('b')), specB) &&
    decodeDuelParams(query).mode === mode &&
    (mode === '1' || (decodeDuelParams(query).na === cfg.a.rows[0]!.qty && decodeDuelParams(query).nb === cfg.b.rows[0]!.qty)) &&
    isDeepStrictEqual(decodeDuelEnv(query), env) &&
    decodeDuelFriendlyFire(query) === cfg.friendlyFireOnAllies &&
    isDeepStrictEqual(decodeDuelKite(query), cfg.kite) &&
    decodeDuelRelics(query).a === (cfg.a.relics ?? 0) &&
    decodeDuelRelics(query).b === (cfg.b.relics ?? 0) &&
    decodeDuelSeed(query) === SIM2D_DEFAULT_SEED;
  if (!roundTripOk) throw new Error(`${scenario.id} 单兵种 URL 往返不一致`);
  const bundle = buildSim2dSpecialBundle(
    ctx.simCtx,
    [{ resolved: resA, count: cfg.a.rows[0]!.qty }],
    [{ resolved: resB, count: cfg.b.rows[0]!.qty }],
  );
  const envView = buildDuelBattleEnvView({
    env,
    isOneVOne: mode === '1',
    sideA: { civ: resA.civ, age: resA.age, techs: selectedTechsOf(resA) },
    sideB: { civ: resB.civ, age: resB.age, techs: selectedTechsOf(resB) },
  });
  const simOpts: Sim2dOptions = {
    ...buildSim2dEnvOptions(envView),
    seed: SIM2D_DEFAULT_SEED,
    kite: cfg.kite,
    friendlyFireOnAllies: cfg.friendlyFireOnAllies,
    recordReplay: false,
    enabledHookIds: bundle.enabledHookIds,
  };
  const initialGapTiles = computeBuildingInitialGap(bundle.a, bundle.b, undefined, simOpts as FormationEnvOptions);
  let analyticReference = analyticUnavailable(mode === '1' ? 'one-v-one' : 'group');
  if (mode === '1') {
    const result = oneVOneFight(resA.F, resB.F);
    const winner = result.winner ?? null;
    analyticReference = {
      available: true,
      mode: 'one-v-one',
      winner,
      duration: round6(result.duration),
      aAlive: winner === 'a' ? 1 : winner === 'b' ? 0 : null,
      bAlive: winner === 'b' ? 1 : winner === 'a' ? 0 : null,
      aHp: 'aHp' in result ? round4(result.aHp) : winner === 'a' ? round4(result.remaining) : 0,
      bHp: 'bHp' in result ? round4(result.bHp) : winner === 'b' ? round4(result.remaining) : 0,
      disclaimerZh: '仅供模型间分歧参照，非 DE 188329 实机真值',
    };
  } else {
    const result = groupFight(resA.F, cfg.a.rows[0]!.qty, resB.F, cfg.b.rows[0]!.qty);
    if (result.status !== 'error') {
      analyticReference = {
        available: true,
        mode: 'group',
        winner: result.winner,
        duration: round6(result.duration),
        aAlive: result.aAlive,
        bAlive: result.bAlive,
        aHp: result.winner === 'a' ? round4(result.hpLeft) : result.winner === 'b' ? 0 : null,
        bHp: result.winner === 'b' ? round4(result.hpLeft) : result.winner === 'a' ? 0 : null,
        disclaimerZh: '仅供模型间分歧参照，非 DE 188329 实机真值',
      };
    }
  }
  return {
    rowsA: bundle.a,
    rowsB: bundle.b,
    simOpts,
    referenceUrl: `https://linhongcun.github.io/aoe2-analyzer/#/duel?${query.toString()}`,
    initialGapTiles,
    activeSpecialMechs: SIM2D_SPECIAL_MECH_ORDER.filter((id) => bundle.activeMechs.has(id)),
    analyticReference,
    bundle,
  };
}

export function compileScenario(ctx: ValidationContext, scenario: Sim2dValidationScenario): CompiledScenario {
  if (!civByEn(scenario.config.a.civ) || !civByEn(scenario.config.b.civ)) throw new Error(`${scenario.id} 文明英文名无效`);
  const compiled = scenario.config.mode === 'mix' ? compileMixedScenario(ctx, scenario) : compileSingleScenario(ctx, scenario);
  return { scenario, ...compiled };
}

function mapRow(row: Sim2dRowSummary) {
  return {
    uid: row.uid, name: row.name, initial: row.initial, alive: row.alive, lost: row.lost, hp: round4(row.hp),
    lostCostTotal: round4(row.lostCost.total), damageDealt: round4(row.damageDealt), friendlyFireDamage: round4(row.friendlyFireDamage),
    friendlyFireKills: row.friendlyFireKills, shotsFired: row.shotsFired, shotsHit: row.shotsHit, strayHits: row.strayHits,
  };
}

function mapBuilding(building: Sim2dBuildingSummary, destroyedAt: number | null) {
  return {
    buildingIndex: building.buildingIndex, bid: building.bid, name: building.name, placement: building.placement, alive: building.alive,
    hp: round4(building.hp), maxHp: round4(building.maxHp), lostCostTotal: round4(building.lostCost.total), damageDealt: round4(building.damageDealt),
    friendlyFireDamage: round4(building.friendlyFireDamage), friendlyFireKills: building.friendlyFireKills, shotsFired: building.shotsFired,
    shotsHit: building.shotsHit, strayHits: building.strayHits, garrisonInitial: building.garrisonInitial,
    garrisonEjected: building.garrisonEjected, relicCount: building.relicCount, destroyedAt,
  };
}

function mapGarrison(row: Sim2dGarrisonSummary) {
  return {
    buildingIndex: row.buildingIndex, bid: row.bid, uid: row.uid, name: row.name, initial: row.initial,
    shelteredAlive: row.shelteredAlive, ejected: row.ejected, ejectedAlive: row.ejectedAlive, lost: row.lost, alive: row.alive,
    hp: round4(row.hp), lostCostTotal: round4(row.lostCost.total), damageDealt: round4(row.damageDealt),
    friendlyFireDamage: round4(row.friendlyFireDamage), friendlyFireKills: row.friendlyFireKills,
    shotsFired: row.shotsFired, shotsHit: row.shotsHit, strayHits: row.strayHits,
  };
}

function mapSide(side: Sim2dSideSummary, key: 'a' | 'b', destroyed: ReadonlyMap<string, number>) {
  return {
    initial: side.total.initial, alive: side.total.alive, lost: side.total.lost, hp: round4(side.total.hp),
    maxHpTotal: round4(side.total.maxHpTotal), lostCostTotal: round4(side.total.lostCost.total), damageDealt: round4(side.total.damageDealt),
    friendlyFireDamage: round4(side.total.friendlyFireDamage), friendlyFireKills: side.total.friendlyFireKills,
    rows: side.rows.map(mapRow),
    ...(side.buildings?.length ? { buildings: side.buildings.map((building) => mapBuilding(building, destroyed.get(`${key}:${building.buildingIndex}`) ?? null)) } : {}),
    ...(side.garrison?.length ? { garrison: side.garrison.map(mapGarrison) } : {}),
  };
}

function compactTelemetry(summary: Sim2dSummary, activeSpecialMechs: readonly string[]) {
  if (!activeSpecialMechs.length || !summary.specialTelemetry) return undefined;
  const compact = (side: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(side).filter(([key, value]) => key !== 'rows' && typeof value === 'number' && value !== 0)) as Record<string, number>;
  const a = compact(summary.specialTelemetry.a as unknown as Record<string, unknown>);
  const b = compact(summary.specialTelemetry.b as unknown as Record<string, unknown>);
  return Object.keys(a).length || Object.keys(b).length ? { a, b } : undefined;
}

function roundOpening(opening: Sim2dSummary['opening']): Sim2dSummary['opening'] {
  if (!opening) return null;
  return {
    ...opening,
    startAt: round6(opening.startAt),
    endAt: round6(opening.endAt),
    duration: round6(opening.duration),
    volleyTimes: opening.volleyTimes.map(round6),
  };
}

export function runScenario(ctx: ValidationContext, scenario: Sim2dValidationScenario): ScenarioExecution {
  const compiled = compileScenario(ctx, scenario);
  const input = {
    a: compiled.rowsA,
    b: compiled.rowsB,
    ...(compiled.buildings ? { buildings: compiled.buildings } : {}),
    options: compiled.simOpts,
  };
  const raw = runSim2d(input);
  const observer = makeObserver();
  const withObserver = runSim2d(input, { hooks: [observer.hook] });
  if (raw.status !== 'ok' || withObserver.status !== 'ok') throw new Error(`${scenario.id} 2D 仿真回落，无法建立基线`);
  const stripMs = (summary: Sim2dSummary) => ({ ...summary, computeMs: 0 });
  const hookZeroPerturb = isDeepStrictEqual(stripMs(raw.summary), stripMs(withObserver.summary));
  const batchOutcome = runSim2dBatch({
    a: compiled.rowsA,
    b: compiled.rowsB,
    ...(compiled.buildings ? { buildings: compiled.buildings } : {}),
    baseSeed: SIM2D_DEFAULT_SEED,
    runs: 10,
    options: compiled.simOpts,
  });
  if (batchOutcome.status !== 'ok') throw new Error(`${scenario.id} 2D 批跑回落，无法建立基线`);
  const summary = withObserver.summary;
  const batch = batchOutcome.batch;
  const observed = observer.read();
  const deterministic = summary.stochasticRolls === 0;
  const telemetry = compactTelemetry(summary, compiled.activeSpecialMechs);
  const model: Omit<ScenarioBaseline, 'comparison'> = {
    id: scenario.id,
    category: scenario.category,
    role: scenario.role,
    phaseSensitivity: scenario.phaseSensitivity,
    titleZh: scenario.titleZh,
    configDigest: computeConfigDigest(scenario.config),
    initialGapTiles: round6(compiled.initialGapTiles),
    activeSpecialMechs: [...compiled.activeSpecialMechs],
    singleRun: {
      seed: summary.seed,
      status: summary.status,
      winner: summary.winner,
      duration: round6(summary.duration),
      enemyEliminatedAt: observed.enemyEliminatedAt,
      enemyEliminatedSide: observed.enemyEliminatedSide,
      stochasticRolls: summary.stochasticRolls,
      deterministic,
      keyTimes: {
        ...summary.keyTimes,
        firstRangedHitAtA: observed.firstRangedHitAtA,
        firstRangedHitAtB: observed.firstRangedHitAtB,
        firstHitAtA: observed.firstHitAtA,
        firstHitAtB: observed.firstHitAtB,
      },
      opening: roundOpening(summary.opening),
      a: mapSide(summary.a, 'a', observed.buildingDestroyedAt),
      b: mapSide(summary.b, 'b', observed.buildingDestroyedAt),
      ...(telemetry ? { specialTelemetry: telemetry } : {}),
    },
    batch: {
      baseSeed: batch.baseSeed, requestedRuns: batch.requestedRuns, runs: batch.runs, deterministic: batch.deterministic,
      aWins: batch.aWins, bWins: batch.bWins, draws: batch.draws, incomplete: batch.incomplete,
      aWinRate: round4(batch.aWinRate), bWinRate: round4(batch.bWinRate),
      duration: { mean: round6(batch.duration.mean), median: round6(batch.duration.median), min: round6(batch.duration.min), max: round6(batch.duration.max) },
      aAlive: { mean: round4(batch.aAlive.mean), min: round4(batch.aAlive.min), max: round4(batch.aAlive.max) },
      bAlive: { mean: round4(batch.bAlive.mean), min: round4(batch.bAlive.min), max: round4(batch.bAlive.max) },
      aHpMean: round4(batch.aHpMean), bHpMean: round4(batch.bHpMean),
      aLostTotalMean: round4(batch.aLostTotalMean), bLostTotalMean: round4(batch.bLostTotalMean),
      ...(typeof batch.aBuildingsAliveMean === 'number' ? { aBuildingsAliveMean: round4(batch.aBuildingsAliveMean) } : {}),
      ...(typeof batch.bBuildingsAliveMean === 'number' ? { bBuildingsAliveMean: round4(batch.bBuildingsAliveMean) } : {}),
      ...(typeof batch.aGarrisonAliveMean === 'number' ? { aGarrisonAliveMean: round4(batch.aGarrisonAliveMean) } : {}),
      ...(typeof batch.bGarrisonAliveMean === 'number' ? { bGarrisonAliveMean: round4(batch.bGarrisonAliveMean) } : {}),
    },
    analyticReference: compiled.analyticReference,
  };
  return { compiled, model, hookZeroPerturb };
}

export function executionProblems(executions: readonly ScenarioExecution[]): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  for (const execution of executions) {
    const { scenario, referenceUrl, initialGapTiles, activeSpecialMechs } = execution.compiled;
    const base = `/scenarios/${scenario.id}`;
    if (scenario.referenceUrl !== referenceUrl) problems.push({ path: `${base}/referenceUrl`, message: '规范 URL 与场景配置或往返编码不一致' });
    if (Math.abs(scenario.clientProtocol.initialGapTiles - initialGapTiles) > 1e-9) {
      problems.push({ path: `${base}/clientProtocol/initialGapTiles`, message: `初始间距 ${scenario.clientProtocol.initialGapTiles} 与引擎计算 ${initialGapTiles} 不一致` });
    }
    if (!isDeepStrictEqual([...scenario.config.expectedSpecialMechs].sort(), [...activeSpecialMechs].sort())) {
      problems.push({ path: `${base}/config/expectedSpecialMechs`, message: '预期特色机制与运行时激活机制不一致' });
    }
    if (!execution.hookZeroPerturb) problems.push({ path: `${base}/observer`, message: '被动观察者改变了仿真摘要' });
    const single = execution.model.singleRun;
    const batch = execution.model.batch;
    if ((single.stochasticRolls > 0) !== scenario.config.expectedStochastic) {
      problems.push({ path: `${base}/config/expectedStochastic`, message: '预期随机性与 stochasticRolls 不一致' });
    }
    if (single.deterministic !== batch.deterministic || (single.stochasticRolls === 0) !== batch.deterministic) {
      problems.push({ path: `${base}/deterministic`, message: '单局与批跑确定性标记不一致' });
    }
    if (batch.deterministic ? batch.runs !== 1 : batch.runs !== 10) {
      problems.push({ path: `${base}/batch/runs`, message: '批跑局数不符合确定性短路契约' });
    }
    if (batch.requestedRuns !== 10) problems.push({ path: `${base}/batch/requestedRuns`, message: '批跑请求局数必须为 10' });
  }
  return problems;
}
