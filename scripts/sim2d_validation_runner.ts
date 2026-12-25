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
import { decodeMixedDuel, encodeMixedDuel, mixedDataVersion, type MixedBuildingInput, type MixedDuelInput, type MixedSideInput } from '../src/domain/mixedDuelParams';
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
import type { ScenarioBaseline, ScenarioConfig, ScenarioSideConfig, Sim2dValidationScenario, ValidationProblem } from './sim2d_validation_types';

export interface DataSourcesPinFile {
  patch?: { build: number };
  sources?: Record<string, { commit: string; sha256?: string }>;
}
export interface ValidationContext { core: Core; trees: Trees; simCtx: SimContext; dataSources: DataSourcesPinFile; mixedData: string }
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
export interface ScenarioExecution { compiled: CompiledScenario; model: Omit<ScenarioBaseline, 'comparison'>; hookZeroPerturb: boolean }

const DISCLAIMER_ZH = '仅供模型间分歧参照，非 DE 188329 实机真值';
const DUEL_URL_BASE = 'https://linhongcun.github.io/aoe2-analyzer/#/duel?';

export const round4 = (n: number): number => Number(n.toFixed(4));
export const round6 = (n: number): number => Number(n.toFixed(6));

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map((key) => `${JSON.stringify(key)}:${stableJson(obj[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export const computeConfigDigest = (config: unknown): string => createHash('sha256').update(stableJson(config)).digest('hex');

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
      if (aAlive === 0 || bAlive === 0) {
        enemyEliminatedAt = round6(ctx.time + ctx.dt);
        enemyEliminatedSide = aAlive === 0 && bAlive === 0 ? 'both' : aAlive === 0 ? 'a' : 'b';
      }
    },
  };
  return { hook, read: () => ({ enemyEliminatedAt, enemyEliminatedSide, firstRangedHitAtA, firstRangedHitAtB, firstHitAtA, firstHitAtB, buildingDestroyedAt }) };
}

function compileMixSide(ctx: ValidationContext, side: ScenarioSideConfig, key: 'a' | 'b'): { input: MixedSideInput; view: MixedSideView } {
  const buildings: MixedBuildingInput[] | undefined = side.buildings?.map((b) => ({
    bid: String(b.bid),
    pos: b.pos,
    ...(b.garrison?.length ? { garrison: b.garrison.map((g) => ({ uid: String(g.uid), qty: String(g.qty), ...(g.entry ? { entry: g.entry } : {}) })) } : {}),
  }));
  const base: MixedSideInput = {
    civ: side.civ, age: String(side.age), techs: Array.isArray(side.techs) ? side.techs.map(String) : [],
    rows: side.rows.map((r) => ({ uid: String(r.uid), qty: String(r.qty) })),
    ...(buildings?.length ? { buildings } : {}), ...(side.relics ? { relics: String(side.relics) } : {}),
  };
  const first = resolveMixedSide(ctx.simCtx, ctx.core, base, key);
  if (side.techs !== 'c') return { input: base, view: first };
  const fullTechs = first.techs
    .filter((t) => isPresetSelectableMixedTech(t) && militaryTechAge(side.civ, t.t.id, t.t.age) <= side.age)
    .map((t) => String(t.t.id));
  const input: MixedSideInput = { ...base, techs: fullTechs };
  return { input, view: resolveMixedSide(ctx.simCtx, ctx.core, input, key) };
}

function analyticRef(
  mode: ScenarioBaseline['analyticReference']['mode'],
  values?: Omit<ScenarioBaseline['analyticReference'], 'available' | 'mode' | 'disclaimerZh'>,
): ScenarioBaseline['analyticReference'] {
  return values
    ? { available: true, mode, ...values, disclaimerZh: DISCLAIMER_ZH }
    : { available: false, mode, winner: null, duration: null, aAlive: null, bAlive: null, aHp: null, bHp: null, disclaimerZh: DISCLAIMER_ZH };
}

function finalizeCompiled(
  bundle: Sim2dSpecialBundle,
  cfg: ScenarioConfig,
  envOpts: ReturnType<typeof buildSim2dEnvOptions>,
  queryString: string,
  analyticReference: ScenarioBaseline['analyticReference'],
  buildings?: { a: Sim2dBuildingSlotInput[]; b: Sim2dBuildingSlotInput[] },
): Omit<CompiledScenario, 'scenario'> {
  const simOpts: Sim2dOptions = {
    ...envOpts, seed: SIM2D_DEFAULT_SEED, kite: cfg.kite,
    friendlyFireOnAllies: cfg.friendlyFireOnAllies, recordReplay: false, enabledHookIds: bundle.enabledHookIds,
  };
  return {
    rowsA: bundle.a, rowsB: bundle.b, ...(buildings ? { buildings } : {}), simOpts,
    referenceUrl: `${DUEL_URL_BASE}${queryString}`,
    initialGapTiles: computeBuildingInitialGap(bundle.a, bundle.b, buildings, simOpts as FormationEnvOptions),
    activeSpecialMechs: SIM2D_SPECIAL_MECH_ORDER.filter((id) => bundle.activeMechs.has(id)),
    analyticReference, bundle,
  };
}

function compileMixedScenario(ctx: ValidationContext, scenario: Sim2dValidationScenario): Omit<CompiledScenario, 'scenario'> {
  const cfg = scenario.config;
  const ca = compileMixSide(ctx, cfg.a, 'a');
  const cb = compileMixSide(ctx, cfg.b, 'b');
  const errors = [...ca.view.errors, ...cb.view.errors].map((item) => `${item.field}: ${item.message}`);
  if (errors.length || !ca.view.army || !cb.view.army) throw new Error(`${scenario.id} 混编配置无效：${errors.join('；') || '单位行未解析'}`);
  const input: MixedDuelInput = {
    rule: MIXED_RULE, data: ctx.mixedData, a: ca.input, b: cb.input,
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
  const bldA = (ca.view.buildings ?? []).map((b) => b.slot!).filter(Boolean);
  const bldB = (cb.view.buildings ?? []).map((b) => b.slot!).filter(Boolean);
  const buildings = bldA.length || bldB.length ? { a: bldA, b: bldB } : undefined;
  let analytic = analyticRef('unsupported-buildings');
  if (!buildings) {
    const r = mixedFight(ca.view.army, cb.view.army);
    analytic = r.status === 'error'
      ? analyticRef('mixed')
      : analyticRef('mixed', {
          winner: r.status === 'win' ? r.winner : r.status === 'draw' ? 'draw' : null,
          duration: round6(r.duration), aAlive: r.a.total.alive, bAlive: r.b.total.alive, aHp: round4(r.a.total.hp), bHp: round4(r.b.total.hp),
        });
  }
  return finalizeCompiled(bundle, cfg, buildSim2dEnvOptions(buildMixedBattleEnvView(input, { a: ca.view, b: cb.view })), encoded.toString(), analytic, buildings);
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
  const env = {
    elevation: cfg.elevation,
    terrain: cfg.terrainFormation === 'chokepoint' ? 'chokepoint' : 'open',
    staggered: cfg.terrainFormation === 'staggered' ? 'ab' : 'none',
  } as const;
  let q = new URLSearchParams({ a: fmtSide(specA), b: fmtSide(specB), m: mode });
  q = canonDuelParams(q, { mode, na: cfg.a.rows[0]!.qty, nb: cfg.b.rows[0]!.qty, bud: 3000, vils: 10, mins: 10 });
  q = canonDuelEnv(canonDuelFriendlyFire(canonDuelSeed(canonDuelRelics(canonDuelKite(q, cfg.kite), { a: cfg.a.relics ?? 0, b: cfg.b.relics ?? 0 }), SIM2D_DEFAULT_SEED), cfg.friendlyFireOnAllies), env, mode !== '1');
  const roundTripOk =
    isDeepStrictEqual(parseUpgradeSide(q.get('a')), specA) && isDeepStrictEqual(parseUpgradeSide(q.get('b')), specB) &&
    decodeDuelParams(q).mode === mode && (mode === '1' || (decodeDuelParams(q).na === cfg.a.rows[0]!.qty && decodeDuelParams(q).nb === cfg.b.rows[0]!.qty)) &&
    isDeepStrictEqual(decodeDuelEnv(q), env) && decodeDuelFriendlyFire(q) === cfg.friendlyFireOnAllies &&
    isDeepStrictEqual(decodeDuelKite(q), cfg.kite) && decodeDuelRelics(q).a === (cfg.a.relics ?? 0) &&
    decodeDuelRelics(q).b === (cfg.b.relics ?? 0) && decodeDuelSeed(q) === SIM2D_DEFAULT_SEED;
  if (!roundTripOk) throw new Error(`${scenario.id} 单兵种 URL 往返不一致`);
  const bundle = buildSim2dSpecialBundle(ctx.simCtx, [{ resolved: resA, count: cfg.a.rows[0]!.qty }], [{ resolved: resB, count: cfg.b.rows[0]!.qty }]);
  const envView = buildDuelBattleEnvView({
    env, isOneVOne: mode === '1',
    sideA: { civ: resA.civ, age: resA.age, techs: selectedTechsOf(resA) },
    sideB: { civ: resB.civ, age: resB.age, techs: selectedTechsOf(resB) },
  });
  let analytic = analyticRef(mode === '1' ? 'one-v-one' : 'group');
  if (mode === '1') {
    const r = oneVOneFight(resA.F, resB.F);
    const w = r.winner ?? null;
    analytic = analyticRef('one-v-one', {
      winner: w, duration: round6(r.duration),
      aAlive: w === 'a' ? 1 : w === 'b' ? 0 : null, bAlive: w === 'b' ? 1 : w === 'a' ? 0 : null,
      aHp: 'aHp' in r ? round4(r.aHp) : w === 'a' ? round4(r.remaining) : 0,
      bHp: 'bHp' in r ? round4(r.bHp) : w === 'b' ? round4(r.remaining) : 0,
    });
  } else {
    const r = groupFight(resA.F, cfg.a.rows[0]!.qty, resB.F, cfg.b.rows[0]!.qty);
    if (r.status !== 'error') {
      analytic = analyticRef('group', {
        winner: r.winner, duration: round6(r.duration), aAlive: r.aAlive, bAlive: r.bAlive,
        aHp: r.winner === 'a' ? round4(r.hpLeft) : r.winner === 'b' ? 0 : null,
        bHp: r.winner === 'b' ? round4(r.hpLeft) : r.winner === 'a' ? 0 : null,
      });
    }
  }
  return finalizeCompiled(bundle, cfg, buildSim2dEnvOptions(envView), q.toString(), analytic);
}

export function compileScenario(ctx: ValidationContext, scenario: Sim2dValidationScenario): CompiledScenario {
  if (!civByEn(scenario.config.a.civ) || !civByEn(scenario.config.b.civ)) throw new Error(`${scenario.id} 文明英文名无效`);
  return { scenario, ...(scenario.config.mode === 'mix' ? compileMixedScenario(ctx, scenario) : compileSingleScenario(ctx, scenario)) };
}

const mapCombat = (x: { hp: number; lostCost: { total: number }; damageDealt: number; friendlyFireDamage: number; friendlyFireKills: number }) => ({
  hp: round4(x.hp), lostCostTotal: round4(x.lostCost.total), damageDealt: round4(x.damageDealt),
  friendlyFireDamage: round4(x.friendlyFireDamage), friendlyFireKills: x.friendlyFireKills,
});
const mapShots = (x: Sim2dRowSummary | Sim2dBuildingSummary | Sim2dGarrisonSummary) => ({
  ...mapCombat(x), shotsFired: x.shotsFired, shotsHit: x.shotsHit, strayHits: x.strayHits,
});
const mapRow = (r: Sim2dRowSummary) => ({ uid: r.uid, name: r.name, initial: r.initial, alive: r.alive, lost: r.lost, ...mapShots(r) });
const mapBuilding = (b: Sim2dBuildingSummary, destroyedAt: number | null) => ({
  buildingIndex: b.buildingIndex, bid: b.bid, name: b.name, placement: b.placement, alive: b.alive, maxHp: round4(b.maxHp),
  ...mapShots(b), garrisonInitial: b.garrisonInitial, garrisonEjected: b.garrisonEjected, relicCount: b.relicCount, destroyedAt,
});
const mapGarrison = (g: Sim2dGarrisonSummary) => ({
  buildingIndex: g.buildingIndex, bid: g.bid, uid: g.uid, name: g.name, initial: g.initial,
  shelteredAlive: g.shelteredAlive, ejected: g.ejected, ejectedAlive: g.ejectedAlive, lost: g.lost, alive: g.alive, ...mapShots(g),
});

function mapSide(side: Sim2dSideSummary, key: 'a' | 'b', destroyed: ReadonlyMap<string, number>) {
  return {
    initial: side.total.initial, alive: side.total.alive, lost: side.total.lost, maxHpTotal: round4(side.total.maxHpTotal),
    ...mapCombat(side.total), rows: side.rows.map(mapRow),
    ...(side.buildings?.length ? { buildings: side.buildings.map((b) => mapBuilding(b, destroyed.get(`${key}:${b.buildingIndex}`) ?? null)) } : {}),
    ...(side.garrison?.length ? { garrison: side.garrison.map(mapGarrison) } : {}),
  };
}

function compactTelemetry(summary: Sim2dSummary, activeSpecialMechs: readonly string[]) {
  if (!activeSpecialMechs.length || !summary.specialTelemetry) return undefined;
  const compact = (side: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(side).filter(([k, v]) => k !== 'rows' && typeof v === 'number' && v !== 0)) as Record<string, number>;
  const [a, b] = [compact(summary.specialTelemetry.a as unknown as Record<string, unknown>), compact(summary.specialTelemetry.b as unknown as Record<string, unknown>)];
  return Object.keys(a).length || Object.keys(b).length ? { a, b } : undefined;
}

export function runScenario(ctx: ValidationContext, scenario: Sim2dValidationScenario): ScenarioExecution {
  const compiled = compileScenario(ctx, scenario);
  const input = { a: compiled.rowsA, b: compiled.rowsB, ...(compiled.buildings ? { buildings: compiled.buildings } : {}), options: compiled.simOpts };
  const raw = runSim2d(input);
  const observer = makeObserver();
  const withObserver = runSim2d(input, { hooks: [observer.hook] });
  if (raw.status !== 'ok' || withObserver.status !== 'ok') throw new Error(`${scenario.id} 2D 仿真回落，无法建立基线`);
  const hookZeroPerturb = isDeepStrictEqual({ ...raw.summary, computeMs: 0 }, { ...withObserver.summary, computeMs: 0 });
  const batchOutcome = runSim2dBatch({ ...input, baseSeed: SIM2D_DEFAULT_SEED, runs: 10 });
  if (batchOutcome.status !== 'ok') throw new Error(`${scenario.id} 2D 批跑回落，无法建立基线`);
  const { summary } = withObserver;
  const { batch } = batchOutcome;
  const observed = observer.read();
  const telemetry = compactTelemetry(summary, compiled.activeSpecialMechs);
  const opening = summary.opening
    ? { ...summary.opening, startAt: round6(summary.opening.startAt), endAt: round6(summary.opening.endAt), duration: round6(summary.opening.duration), volleyTimes: summary.opening.volleyTimes.map(round6) }
    : null;
  const model: Omit<ScenarioBaseline, 'comparison'> = {
    id: scenario.id, category: scenario.category, role: scenario.role, phaseSensitivity: scenario.phaseSensitivity, titleZh: scenario.titleZh,
    configDigest: computeConfigDigest(scenario.config), initialGapTiles: round6(compiled.initialGapTiles), activeSpecialMechs: [...compiled.activeSpecialMechs],
    singleRun: {
      seed: summary.seed, status: summary.status, winner: summary.winner, duration: round6(summary.duration),
      enemyEliminatedAt: observed.enemyEliminatedAt, enemyEliminatedSide: observed.enemyEliminatedSide,
      stochasticRolls: summary.stochasticRolls, deterministic: summary.stochasticRolls === 0,
      keyTimes: { ...summary.keyTimes, firstRangedHitAtA: observed.firstRangedHitAtA, firstRangedHitAtB: observed.firstRangedHitAtB, firstHitAtA: observed.firstHitAtA, firstHitAtB: observed.firstHitAtB },
      opening, a: mapSide(summary.a, 'a', observed.buildingDestroyedAt), b: mapSide(summary.b, 'b', observed.buildingDestroyedAt),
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
    const single = execution.model.singleRun;
    const batch = execution.model.batch;
    const check = (cond: boolean, suffix: string, message: string) => { if (cond) problems.push({ path: `${base}/${suffix}`, message }); };
    check(scenario.referenceUrl !== referenceUrl, 'referenceUrl', '规范 URL 与场景配置或往返编码不一致');
    check(Math.abs(scenario.clientProtocol.initialGapTiles - initialGapTiles) > 1e-9, 'clientProtocol/initialGapTiles', `初始间距 ${scenario.clientProtocol.initialGapTiles} 与引擎计算 ${initialGapTiles} 不一致`);
    check(!isDeepStrictEqual([...scenario.config.expectedSpecialMechs].sort(), [...activeSpecialMechs].sort()), 'config/expectedSpecialMechs', '预期特色机制与运行时激活机制不一致');
    check(!execution.hookZeroPerturb, 'observer', '被动观察者改变了仿真摘要');
    check((single.stochasticRolls > 0) !== scenario.config.expectedStochastic, 'config/expectedStochastic', '预期随机性与 stochasticRolls 不一致');
    check(single.deterministic !== batch.deterministic || (single.stochasticRolls === 0) !== batch.deterministic, 'deterministic', '单局与批跑确定性标记不一致');
    check(batch.deterministic ? batch.runs !== 1 : batch.runs !== 10, 'batch/runs', '批跑局数不符合确定性短路契约');
    check(batch.requestedRuns !== 10, 'batch/requestedRuns', '批跑请求局数必须为 10');
  }
  return problems;
}
