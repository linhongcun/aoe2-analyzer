/**
 * issue 2015：确定性 2D 逐单位物理战斗主引擎（runSim2d / runSim2dBatch）。
 * 五阶段 Jacobi 同步循环 + 离手在途弹道尾流收敛 + 末帧严格 === 同源不变量。
 */
import { clampChokeY, createElevationContext, resolveSideFormations, SIM2D_BATTLE_ENV_PHYSICS } from './battleEnv';
import { createBuildingRuntimeState, entityStatsOf, handleBuildingCollapse } from './buildingCombat';
import { buildSideSummaryWithBuildings } from './buildingSummary';
import {
  estimateRangedExpectedDamage,
  inferProjectileKind,
  runPhase2WindupAndFire,
  runPhase4CommitDamage,
  type BaseDamageCache,
  type CombatContext,
  type OverrideFighterCache,
  type PendingDamage,
} from './combat';
import { checkSim2dEligibility, effectiveCollisionRadius } from './eligibility';
import { buildFormations, createRuntimeUnit, toUnitMeta } from './formation';
import { Sim2dOpeningTracker } from './openingTracker';
import { hasTailRelevantProjectile, projectileBaseDamage, runPhase3Projectiles } from './projectiles';
import { handleRamDestroyed } from './ramGarrisonRuntime';
import { Sim2dRecorder } from './recorder';
import { batchRunSeed, normalizeSeed } from './rng';
import { SpatialGrid } from './spatialGrid';
import { resolveSpecialMechHooks } from './specialMechs';
import { createSteeringScratch, runPhase1Steering, runPhase5MoveAndSeparate, type KiteSideState } from './steering';
import { aggregateBatchSamples, buildSideSummary, createEmptyRowCombatStats, sampleFromSummary, type RowCombatStats } from './summary';
import {
  SIM2D_DEFAULT_BATCH_RUNS,
  SIM2D_ENGINE_VERSION,
  SIM2D_MAX_BATCH_RUNS,
  SIM2D_MAX_TIME,
  SIM2D_MAX_TIME_LIMIT,
  SIM2D_PHYSICS,
  SIM2D_PROJ_KIND,
  SIM2D_SNAPSHOT_FPS,
  SIM2D_TICK_DT,
  type Sim2dBatchInput,
  type Sim2dBatchOutcome,
  type Sim2dBatchSample,
  type Sim2dDotDamageRequest,
  type Sim2dDynamicProjectileRequest,
  type Sim2dDynamicSpawnRequest,
  type Sim2dHookContext,
  type Sim2dInput,
  type Sim2dOutcome,
  type Sim2dReflectionDamageRequest,
  type Sim2dRuntimeOptions,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dStatus,
  type Sim2dSummary,
} from './types';

const EPS = 1e-9;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

/** 2D 确定性单局仿真（线协议 input 与进程内 runtime 严格解耦，回应 P1-3） */
export function runSim2d(input: Sim2dInput, runtime?: Sim2dRuntimeOptions): Sim2dOutcome {
  const t0 = nowMs();
  const fallback = checkSim2dEligibility(input);
  if (fallback) return fallback;

  const opts = input.options;
  const seed = normalizeSeed(opts?.seed);
  const maxTime =
    typeof opts?.maxTime === 'number' && Number.isFinite(opts.maxTime) && opts.maxTime > 0 ? Math.min(SIM2D_MAX_TIME_LIMIT, opts.maxTime) : SIM2D_MAX_TIME;
  const dt = SIM2D_TICK_DT;
  const recordReplay = opts?.recordReplay !== false;
  const snapshotFps = opts?.snapshotFps ?? SIM2D_SNAPSHOT_FPS;
  const friendlyFireOnAllies = opts?.friendlyFireOnAllies !== false;
  const elevationCtx = createElevationContext(opts);
  const sideForms = resolveSideFormations(opts);
  const terrainMode = opts?.terrain === 'chokepoint' ? 'chokepoint' : 'open';
  const chokeHalfWidth = terrainMode === 'chokepoint' ? SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH : undefined;
  const resolvedSpecial = resolveSpecialMechHooks(input);
  const hooks = [...resolvedSpecial.hooks];
  if (runtime?.hooks?.length) {
    const seen = new Set(hooks.map((h) => h.id));
    for (const h of runtime.hooks) {
      if (!seen.has(h.id)) { seen.add(h.id); hooks.push(h); }
    }
  }

  const { units, metas, formationRowMap } = buildFormations(
    input.a,
    input.b,
    seed,
    { formationA: sideForms.a, formationB: sideForms.b, terrain: terrainMode },
    input.buildings,
  );
  const buildingState = createBuildingRuntimeState(input.buildings, input.a, input.b);
  const unitsA: Sim2dRuntimeUnit[] = [];
  const unitsB: Sim2dRuntimeUnit[] = [];
  let maxCombatR = 0.25;
  let maxOutlineR = 0.25;
  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (u.side === 'a') unitsA.push(u);
    else unitsB.push(u);
    if (u.combatRadius > maxCombatR) maxCombatR = u.combatRadius;
    if (u.outlineRadius > maxOutlineR) maxOutlineR = u.outlineRadius;
  }

  const statsA: RowCombatStats[] = input.a.map(createEmptyRowCombatStats);
  const statsB: RowCombatStats[] = input.b.map(createEmptyRowCombatStats);
  const kiteA: KiteSideState = { enabled: Boolean(opts?.kite?.a), triggered: false, retreated: 0, capHit: false, capHitAt: null, activeRetreatThisTick: false };
  const kiteB: KiteSideState = { enabled: Boolean(opts?.kite?.b), triggered: false, retreated: 0, capHit: false, capHitAt: null, activeRetreatThisTick: false };

  const grid = new SpatialGrid(SIM2D_PHYSICS.SPATIAL_CELL_SIZE, Math.max(160, units.length * 2));
  const scratch = createSteeringScratch(Math.max(160, units.length * 2));
  const baseDamageCache: BaseDamageCache = new Map();
  const overrideFighterCache: OverrideFighterCache = new Map();
  const estimateRangedDamage = (u: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit) => estimateRangedExpectedDamage(u, target, 1, baseDamageCache);
  const projectiles: Sim2dRuntimeProjectile[] = [];
  const pending: PendingDamage[] = [];
  const pendingReflections: Sim2dReflectionDamageRequest[] = [];
  const pendingDots: Sim2dDotDamageRequest[] = [];
  const firstRangedCharge = { a: false, b: false };
  const recorder = new Sim2dRecorder(recordReplay, input.a.length, input.b.length, snapshotFps, resolvedSpecial.hasSpecial, chokeHalfWidth);

  let projIdSeq = 1;
  let dynamicSlotSeq = 1000;
  let time = 0;
  let ticks = 0;
  let forceCaptureThisTick = false;
  const openingTracker = new Sim2dOpeningTracker();
  let noProgressTimer = 0;
  let bothKitingTimer = 0;
  let tailProjTicks = 0;
  let stochasticRolls = 0;
  const maxTailProjTicks = Math.round(SIM2D_PHYSICS.TAIL_PROJ_MAX_SEC / dt);

  const hookCtx: Sim2dHookContext = {
    get time() {
      return time;
    },
    dt,
    units,
    spawnUnit(req: Sim2dDynamicSpawnRequest): Sim2dRuntimeUnit | null {
      const isGarrisonSpawn = req.entityKind === 'garrison';
      const sideRows = req.side === 'a' ? input.a : input.b;
      if (isGarrisonSpawn) {
        if (req.rowIndex !== -1) return null;
        const gIdx = req.garrisonGroupIndex;
        const gStatsLen = req.side === 'a' ? buildingState.garrisonStatsA.length : buildingState.garrisonStatsB.length;
        if (gIdx === undefined || gIdx < 0 || gIdx >= gStatsLen) return null;
      } else if (req.rowIndex < 0 || req.rowIndex >= sideRows.length) {
        return null;
      }
      const spawnRColl = req.collisionRadius ?? effectiveCollisionRadius(req.fighter);
      const spawnY = chokeHalfWidth !== undefined ? clampChokeY(req.y, spawnRColl, chokeHalfWidth) : req.y;
      const u = createRuntimeUnit({
        id: units.length,
        side: req.side,
        rowIndex: req.rowIndex,
        formationRowIndex: isGarrisonSpawn
          ? -1
          : (req.formationRowIndex ?? (req.side === 'a' ? formationRowMap.a[req.rowIndex] : formationRowMap.b[req.rowIndex]) ?? req.rowIndex),
        slotInRow: req.slotInRow ?? dynamicSlotSeq++,
        uid: req.uid,
        fighter: req.fighter,
        pic: req.pic,
        ...(req.datClass !== undefined ? { datClass: req.datClass } : {}),
        x: req.x,
        y: spawnY,
        facing: req.facing ?? (req.side === 'a' ? 0 : Math.PI),
        battleSeed: seed,
        isDynamicSpawn: true,
        spawnKind: req.spawnKind ?? 'extra',
        ...(isGarrisonSpawn ? { entityKind: 'garrison' as const, buildingIndex: req.buildingIndex, garrisonGroupIndex: req.garrisonGroupIndex } : {}),
        ...(req.collisionRadius !== undefined ? { collisionRadius: req.collisionRadius } : {}),
        ...(req.outlineRadius !== undefined ? { outlineRadius: req.outlineRadius } : {}),
        ...(req.nextAttackDelay !== undefined ? { nextAttackStartAt: time + req.nextAttackDelay } : {}),
      });
      units.push(u);
      metas.push(toUnitMeta(u));
      if (u.side === 'a') unitsA.push(u);
      else unitsB.push(u);
      if (u.combatRadius > maxCombatR) maxCombatR = u.combatRadius;
      if (u.outlineRadius > maxOutlineR) maxOutlineR = u.outlineRadius;
      for (let h = 0; h < hooks.length; h++) hooks[h]!.onSpawn?.(hookCtx, u);
      return u;
    },
    spawnProjectile(req: Sim2dDynamicProjectileRequest): void {
      const attacker = req.attackerId >= 0 && req.attackerId < units.length ? units[req.attackerId] : undefined;
      if (!attacker) return;
      const sx = req.startX ?? attacker.x;
      const sy = req.startY ?? attacker.y;
      const dx = req.targetX - sx;
      const dy = req.targetY - sy;
      const flightDist = Math.max(1e-6, Math.hypot(dx, dy));
      const rs = entityStatsOf(combatCtx, attacker.id, attacker.side, attacker.rowIndex);
      if (rs) {
        rs.shotsFired++;
        if ((req.isSecondary ?? true) && !req.rangedChargeRole) rs.combatBreakdown.secondaryFired += 1;
      }
      projectiles.push({
        id: projIdSeq++,
        attackerId: attacker.id,
        attackerSide: attacker.side,
        attackerRowIndex: attacker.rowIndex,
        attackerFighter: attacker.fighter,
        attackerBlastLevel: attacker.blastAttackLevel,
        primaryTargetId: req.primaryTargetId ?? -1,
        startX: sx,
        startY: sy,
        landX: req.targetX,
        landY: req.targetY,
        dirX: dx / flightDist,
        dirY: dy / flightDist,
        flightDist,
        maxTravelDist: req.maxTravelDist ?? flightDist,
        speed: req.speed ?? attacker.projectileSpeed,
        kind: req.kind ?? SIM2D_PROJ_KIND.Secondary ?? inferProjectileKind(attacker.fighter),
        tier: req.tier ?? 'single',
        isAccurate: req.isAccurate ?? true,
        isSecondary: req.isSecondary ?? true,
        ...(req.exemptFromElevation ? { exemptFromElevation: true } : {}),
        ...(req.attackOverride ? { attackOverride: req.attackOverride } : {}),
        ...(req.fullStrayDamage ? { fullStrayDamage: true } : {}),
        ...(req.flatDamage !== undefined ? { flatDamageOverride: req.flatDamage } : {}),
        ...(req.ignoreOrganicArmor ? { ignoreOrganicArmor: true } : {}),
        ...(req.appliesSlowOnHit ? { appliesSlowOnHit: req.appliesSlowOnHit } : {}),
        ...(req.rangedChargeRole ? { rangedChargeRole: req.rangedChargeRole } : {}),
        ...(req.passThroughRatioOverride !== undefined ? { passThroughRatioOverride: req.passThroughRatioOverride } : {}),
        damageMultiplier: req.damageMultiplier ?? 1,
        x: sx,
        y: sy,
        traveled: 0,
        active: true,
        hitCount: 0,
        hitUnitIds: new Set<number>(),
      });
    },
    emitEffect(e) {
      recorder.emitEffect(e, time);
    },
    recordEvent(ev) {
      recorder.recordEvent(ev);
    },
    recordStochasticRoll() {
      stochasticRolls++;
    },
    requestForceCapture() {
      forceCaptureThisTick = true;
    },
    queueReflectionDamage(req) {
      pendingReflections.push(req);
    },
    queueDotDamage(req) {
      pendingDots.push(req);
    },
    notifyUnitHealed(u) {
      for (let h = 0; h < hooks.length; h++) hooks[h]!.onUnitHealed?.(hookCtx, u);
    },
  };

  if (hooks.length) {
    for (let i = 0; i < units.length; i++) {
      for (let h = 0; h < hooks.length; h++) hooks[h]!.onSpawn?.(hookCtx, units[i]!);
    }
    grid.rebuild(units);
    for (let h = 0; h < hooks.length; h++) hooks[h]!.onBeforeTick?.(hookCtx, 0);
  }

  const combatCtx: CombatContext = {
    units,
    projectiles,
    pending,
    pendingReflections,
    pendingDots,
    specialLookup: resolvedSpecial.lookup,
    specialTelemetry: resolvedSpecial.telemetry,
    firstRangedCharge,
    grid,
    neighbors: scratch.neighbors,
    statsA,
    statsB,
    buildingState,
    hooks,
    hookCtx,
    elevation: elevationCtx,
    baseDamageCache,
    overrideFighterCache,
    friendlyFireOnAllies,
    maxOutlineR,
    maxCombatR,
    time: 0,
    dt,
    nextProjId: () => projIdSeq++,
    emitEffect: (e) => recorder.emitEffect(e, time),
    onRangedRelease: (_side, u) => openingTracker.recordRangedRelease(u, time),
    onMeleeContact: (u) => openingTracker.recordMeleeContact(u, time),
    onRowDepleted: (side, rowIndex, uid) => recorder.recordEvent({ kind: 'row_depleted', t: time, side, rowIndex, uid }),
    onBuildingCollapse: (victim) =>
      handleBuildingCollapse({
        ctx: combatCtx, victim, battleSeed: seed, chokeHalfWidth, unitsA, unitsB, metas,
        onRadiusExpand: (cR, oR) => { if (cR > maxCombatR) maxCombatR = cR; if (oR > maxOutlineR) maxOutlineR = oR; },
      }),
    onRamDestroyed: (victim) =>
      handleRamDestroyed({
        ctx: combatCtx, victim, battleSeed: seed, chokeHalfWidth, unitsA, unitsB, metas,
        onRadiusExpand: (cR, oR) => { if (cR > maxCombatR) maxCombatR = cR; if (oR > maxOutlineR) maxOutlineR = oR; },
      }),
    onDamageOccurred: () => {
      noProgressTimer = 0;
    },
    recordStochasticRoll: () => {
      stochasticRolls++;
    },
    ...(recordReplay ? { onProjectileEnd: (id: number, endX: number, endY: number) => recorder.recordProjectileEnd(id, endX, endY) } : {}),
  };

  recorder.capture(0, units, projectiles, true, resolvedSpecial.telemetry);

  let status: Sim2dStatus = 'timeout';
  let winner: Sim2dSide | 'draw' | null = null;
  const maxTicks = Math.ceil(maxTime / dt);

  for (let step = 0; step < maxTicks; step++) {
    let aliveA = 0;
    let aliveB = 0;
    let hasMeleeA = false;
    let hasMeleeB = false;
    for (let i = 0; i < units.length; i++) {
      const u = units[i]!;
      if (!u.alive) continue;
      if (u.side === 'a') {
        aliveA++;
        if (!u.fighter.ranged && u.entityKind !== 'building') hasMeleeA = true;
      } else {
        aliveB++;
        if (!u.fighter.ranged && u.entityKind !== 'building') hasMeleeB = true;
      }
    }

    const bothAlive = aliveA > 0 && aliveB > 0;
    if (!bothAlive) {
      if (aliveA === 0 && aliveB === 0) break;
      const survivingSide: Sim2dSide = aliveA > 0 ? 'a' : 'b';
      const deadSide: Sim2dSide = aliveA > 0 ? 'b' : 'a';
      const hasRelevantProj = tailProjTicks < maxTailProjTicks && hasTailRelevantProjectile(projectiles, units, survivingSide, deadSide, friendlyFireOnAllies);
      const hasRelevantDot = units.some(
        (u) => u.alive && u.special.dotInstances.some((inst) => inst.expiresAt > time + EPS && inst.attackerSide === deadSide),
      );
      if (!hasRelevantProj && !hasRelevantDot) break;
      tailProjTicks++;
    }

    grid.rebuild(units);
    if (bothAlive) {
      scratch.incomingDmg.fill(0, 0, units.length);
      for (let pIdx = 0; pIdx < projectiles.length; pIdx++) {
        const p = projectiles[pIdx]!;
        if (!p.active || !p.isAccurate || p.primaryTargetId < 0 || p.primaryTargetId >= units.length) continue;
        const target = units[p.primaryTargetId]!;
        if (!target.alive) continue;
        const atk = p.attackerId >= 0 && p.attackerId < units.length ? units[p.attackerId] : undefined;
        const eleMult = p.exemptFromElevation ? 1 : elevationCtx.mult(p.attackerSide, target.side);
        scratch.incomingDmg[target.id]! += projectileBaseDamage(p, target, atk, eleMult, baseDamageCache, overrideFighterCache);
      }
    }

    if (hooks.length) {
      for (let h = 0; h < hooks.length; h++) hooks[h]!.onBeforeTick?.(hookCtx, dt);
      for (let i = 0; i < units.length; i++) {
        const u = units[i]!;
        if (!u.alive) continue;
        for (let h = 0; h < hooks.length; h++) hooks[h]!.onTick?.(hookCtx, u, dt);
      }
    }

    combatCtx.time = time;
    combatCtx.maxOutlineR = maxOutlineR;
    combatCtx.maxCombatR = maxCombatR;

    if (bothAlive) {
      runPhase1Steering({
        units,
        enemiesA: unitsA,
        enemiesB: unitsB,
        grid,
        scratch,
        kiteA,
        kiteB,
        hasMeleeA,
        hasMeleeB,
        maxCombatR,
        ...(chokeHalfWidth !== undefined ? { chokeHalfWidth } : {}),
        specialLookup: resolvedSpecial.lookup,
        time,
        dt,
        estimateRangedDamage: elevationCtx.isFlat
          ? estimateRangedDamage
          : (u, target) => estimateRangedExpectedDamage(u, target, elevationCtx.mult(u.side, target.side), baseDamageCache),
        onKiteStart: (side) => recorder.recordEvent({ kind: 'kite_start', t: time, side }),
      });
      runPhase2WindupAndFire(combatCtx, true);
      openingTracker.finishPhase2Tick(
        time,
        units,
        (ev) => recorder.recordEvent(ev),
        (eventTime) => {
          if (!recorder.markLastFrameForced(eventTime)) forceCaptureThisTick = true;
        },
      );
    }

    runPhase3Projectiles(combatCtx);
    runPhase4CommitDamage(combatCtx);

    ticks++;
    time = Number((ticks * dt).toFixed(6));

    if (bothAlive) {
      let postAliveA = 0, postAliveB = 0;
      for (let i = 0; i < units.length; i++) {
        const u = units[i]!;
        if (!u.alive) continue;
        if (u.side === 'a') postAliveA++; else postAliveB++;
      }
      if (postAliveA === 0 || postAliveB === 0) openingTracker.markCombatEnded(time);
      runPhase5MoveAndSeparate(
        units,
        grid,
        scratch,
        kiteA,
        kiteB,
        maxCombatR,
        dt,
        time,
        (side) => recorder.recordEvent({ kind: 'retreat_cap', t: time, side }),
        chokeHalfWidth,
      );
      noProgressTimer += dt;
      bothKitingTimer = kiteA.activeRetreatThisTick && kiteB.activeRetreatThisTick ? bothKitingTimer + dt : 0;
    }

    recorder.capture(time, units, projectiles, forceCaptureThisTick, resolvedSpecial.telemetry);
    forceCaptureThisTick = false;

    if (bothAlive) {
      if (bothKitingTimer >= SIM2D_PHYSICS.DISENGAGE_SEC - EPS) {
        status = 'disengaged';
        winner = null;
        openingTracker.markDisengaged(time);
        recorder.recordEvent({ kind: 'disengaged', t: time, side: 'both' });
        break;
      }
      const hasActiveDot = units.some((u) => u.alive && u.special.dotInstances.some((inst) => inst.expiresAt > time + EPS));
      if (noProgressTimer >= SIM2D_PHYSICS.NO_PROGRESS_SEC - EPS && projectiles.length === 0 && !hasActiveDot) {
        if ((kiteA.triggered || kiteB.triggered) && (kiteA.enabled || kiteB.enabled)) {
          status = 'disengaged';
          openingTracker.markDisengaged(time);
          recorder.recordEvent({ kind: 'disengaged', t: time, side: 'both' });
        } else {
          status = 'timeout';
        }
        winner = null;
        break;
      }
    }
  }

  let finalAliveA = 0;
  let finalAliveB = 0;
  for (let i = 0; i < units.length; i++) {
    if (!units[i]!.alive) continue;
    if (units[i]!.side === 'a') finalAliveA++;
    else finalAliveB++;
  }
  if (finalAliveA === 0 && finalAliveB === 0) { status = 'draw'; winner = 'draw'; }
  else if (finalAliveA > 0 && finalAliveB === 0) { status = 'win'; winner = 'a'; }
  else if (finalAliveB > 0 && finalAliveA === 0) { status = 'win'; winner = 'b'; }

  recorder.recordEvent({ kind: 'battle_end', t: time, ...(winner ? { side: winner === 'draw' ? 'both' : winner } : {}) });
  recorder.capture(time, units, projectiles, true, resolvedSpecial.telemetry);

  const openingResult = openingTracker.finalize(time);
  const summary: Sim2dSummary = {
    engine: SIM2D_ENGINE_VERSION,
    seed,
    dt,
    ticks,
    status,
    winner,
    duration: time,
    a: buildingState.hasBuildingsA || buildingState.hasRamGarrisonA
      ? buildSideSummaryWithBuildings('a', input.a, units, statsA, kiteA, buildingState)
      : buildSideSummary('a', input.a, units, statsA, kiteA),
    b: buildingState.hasBuildingsB || buildingState.hasRamGarrisonB
      ? buildSideSummaryWithBuildings('b', input.b, units, statsB, kiteB, buildingState)
      : buildSideSummary('b', input.b, units, statsB, kiteB),
    keyTimes: openingResult.keyTimes,
    stochasticRolls,
    opening: openingResult.opening,
    ...(resolvedSpecial.hasSpecial && resolvedSpecial.telemetry ? { specialTelemetry: resolvedSpecial.telemetry } : {}),
    computeMs: Math.max(0, nowMs() - t0),
  };

  if (recordReplay) {
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i]!;
      if (p.active) recorder.recordProjectileEnd(p.id, p.x, p.y);
    }
  }
  const replay = recorder.finalize(metas);
  return replay ? { status: 'ok', summary, replay } : { status: 'ok', summary };
}

/** 多局蒙特卡洛批跑（默认 5 局、recordReplay: false） */
export function runSim2dBatch(input: Sim2dBatchInput, runtime?: Sim2dRuntimeOptions): Sim2dBatchOutcome {
  const t0 = nowMs();
  const fallback = checkSim2dEligibility(input);
  if (fallback) return fallback;

  const baseSeed = normalizeSeed(input.baseSeed);
  const rawRuns = input.runs ?? SIM2D_DEFAULT_BATCH_RUNS;
  const runs = Math.max(1, Math.min(SIM2D_MAX_BATCH_RUNS, Math.trunc(Number.isFinite(rawRuns) ? rawRuns : SIM2D_DEFAULT_BATCH_RUNS)));

  const samples: Sim2dBatchSample[] = [];
  let deterministic = false;
  for (let k = 0; k < runs; k++) {
    const seed = batchRunSeed(baseSeed, k);
    const res = runSim2d(
      { a: input.a, b: input.b, ...(input.buildings ? { buildings: input.buildings } : {}), options: { ...input.options, seed, recordReplay: false } },
      runtime,
    );
    if (res.status === 'fallback') return res;
    samples.push(sampleFromSummary(seed, res.summary));
    if (k === 0 && res.summary.stochasticRolls === 0) {
      deterministic = true;
      break;
    }
  }
  return { status: 'ok', batch: aggregateBatchSamples(baseSeed, samples, Math.max(0, nowMs() - t0), { deterministic, requestedRuns: runs }) };
}
