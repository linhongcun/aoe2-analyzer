/**
 * Issue 2074：防御建筑与驻军编译适配层（复用 buildingSim.ts + garrison/calculate.ts + datEffects.ts）。
 * 显式接收 ctx: GeneralGarrisonContext，严禁静态 import src/data/core.ts（守住 Issue 412 懒加载分包门禁）。
 */
import type { Building, StatSet, Tech, Unit } from './types';
import { militaryTechAge } from './availabilityAge';
import { BALLISTICS_TECH_ID, ballisticsAffectsBuilding } from './ballistics';
import { simulateBuilding } from './buildingSim';
import { DAT } from './datEffects';
import { defenseBuildingUnitCost } from './defenseBuildingCost';
import type { Fighter } from './duelFighter';
import { DETINETS_TECH_ID } from './frontlineRoute';
import { explainGeneralGarrison } from './garrison/calculate';
import { computeGarrisonTechs } from './garrison/techFilter';
import { GENERAL_GARRISON_DATA, type GeneralGarrisonContext, type GeneralGarrisonData } from './garrison/types';
import type { GeneralGarrisonConfig } from './garrisonUrl';
import { civStatus, type SimContext } from './simulator';
import type {
  Sim2dBuildingPlacement,
  Sim2dBuildingSecondaryConfig,
  Sim2dBuildingSlotInput,
  Sim2dGarrisonGroupInput,
  Sim2dRowSpecialConfig,
} from './sim2d/types';

export interface Sim2dBuildingGarrisonSpec {
  readonly unitId: number;
  readonly count: number;
  readonly entry: 'enter' | 'created' | 'deposit';
  /** 调用方已按该侧文明/时代/单位科技编译好的可战斗驻军 Fighter（entry==='deposit' 圣物时省略） */
  readonly fighter?: Fighter;
  readonly pic?: Unit['pic'];
  readonly datClass?: number;
  /** issue 2580：可战斗驻军弹出后生效的纯数据特色机制配置 */
  readonly special?: Sim2dRowSpecialConfig;
}

export interface Sim2dBuildingCompileSpec {
  readonly civ: string;
  readonly age: number;
  readonly buildingId: number;
  readonly placement: Sim2dBuildingPlacement;
  /** 该侧已勾选科技 ID 集合（含建筑科技与驻军相关科技，自动过滤合法子集） */
  readonly selectedTechIds: readonly number[];
  readonly garrison?: readonly Sim2dBuildingGarrisonSpec[];
  /** 是否把该侧团队加成计入（默认按 buildingSim 既有口径自动计入本方团队加成） */
  readonly teamIndices?: ReadonlySet<number>;
}

export interface Sim2dBuildingCompilePreview {
  readonly capacity: number;
  readonly usedSlots: number;
  readonly combatGarrisonCount: number;
  readonly relicCount: number;
  readonly baseProjectiles: number;
  readonly extraProjectiles: number;
  readonly totalProjectiles: number;
  readonly maxProjectiles: number;
  readonly nextAt: number | null;
  readonly maxAtCapacity: number | null;
  readonly singleUnitId: number | null;
  readonly garrisonPower: number | null;
  readonly projectileDataUnknown: boolean;
  readonly primaryShots: number;
  readonly secondaryShots: number;
  readonly minRange: number;
  readonly range: number;
  readonly murderHolesActive: boolean;
  readonly ballisticsActive: boolean;
  readonly arquebusActive: boolean;
  readonly svanTowersActive: boolean;
  readonly greekFireActive: boolean;
  readonly poisonActive: boolean;
}

export interface Sim2dBuildingCompileResult {
  readonly ok: boolean;
  readonly slot?: Sim2dBuildingSlotInput;
  readonly preview?: Sim2dBuildingCompilePreview;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

const techByEnCache = new WeakMap<readonly Tech[], Record<string, Tech>>();

function getTechByEn(techs: readonly Tech[]): Record<string, Tech> {
  let map = techByEnCache.get(techs);
  if (!map) {
    map = {};
    for (const t of techs) map[t.en] = t;
    techByEnCache.set(techs, map);
  }
  return map;
}

interface BuildingSpecialFlags {
  readonly murderHolesActive: boolean;
  readonly ballisticsActive: boolean;
  readonly arquebusActive: boolean;
  readonly arquebusSpeedDelta: number;
  readonly svanTowersActive: boolean;
  readonly svanRatio: number;
  readonly greekFireActive: boolean;
  readonly greekFireRadius: number;
  readonly poisonActive: boolean;
}

function resolveSpecialFlags(
  techByEn: Readonly<Record<string, Tech>>,
  b: Building,
  S: StatSet,
  validTechSet: ReadonlySet<number>,
): BuildingSpecialFlags {
  const hasTechEn = (en: string): boolean => {
    const t = techByEn[en];
    return Boolean(t && validTechSet.has(t.id));
  };
  const canShoot = S.rng > 0;
  const murderHolesActive = b.minr > 0 && S.minr === 0;
  const ballisticsActive = canShoot && ballisticsAffectsBuilding(b.id) && validTechSet.has(BALLISTICS_TECH_ID);

  const arqScope = DAT.projectileGuidance?.['Arquebus'];
  const arquebusActive = Boolean(canShoot && arqScope?.buildings.includes(b.id) && hasTechEn('Arquebus'));
  const arquebusSpeedDelta = arquebusActive ? (arqScope?.buildingSpeedDeltas?.[String(b.id)] ?? 0) : 0;

  const svanScope = DAT.projectilePassThrough?.['Svan Towers'];
  const svanTowersActive = Boolean(canShoot && svanScope?.buildings.includes(b.id) && hasTechEn('Svan Towers'));
  const svanRatio = svanTowersActive && svanScope ? svanScope.ratio : 0;

  const gfEco = DAT.techs?.['Greek Fire']?.eco?.find((e) => e.a === 22 && e.t?.includes(b.id));
  const greekFireActive = Boolean(canShoot && gfEco && hasTechEn('Greek Fire'));
  const greekFireRadius = greekFireActive && gfEco ? gfEco.v : 0;

  const poisonActive =
    canShoot &&
    Object.entries(DAT.projectilePoison ?? {}).some(([en, sc]) => sc.buildings.includes(b.id) && hasTechEn(en));

  return {
    murderHolesActive,
    ballisticsActive,
    arquebusActive,
    arquebusSpeedDelta,
    svanTowersActive,
    svanRatio,
    greekFireActive,
    greekFireRadius,
    poisonActive,
  };
}

function buildBuildingFighter(
  b: Building,
  S: StatSet,
  primaryShots: number,
  secondary: Sim2dBuildingSecondaryConfig | undefined,
  flags: BuildingSpecialFlags,
  cost: Building['cost'],
): Fighter {
  const armor: Record<string, number> = {};
  for (const row of b.armours ?? []) {
    const label = row.label?.trim();
    if (label) armor[label] = row.amount;
  }
  armor['近战'] = S.ma;
  armor['穿刺'] = S.pa;
  armor['所有建筑'] = S.barm;

  const attack: Record<string, number> = {};
  if (primaryShots > 0 && S.atk > 0) {
    attack['穿刺'] = S.atk;
    for (const [k, v] of Object.entries(S.bonus)) attack[k] = v;
  } else if (secondary) {
    for (const [k, v] of Object.entries(secondary.attacks)) attack[k] = v;
  }

  const totalShots = primaryShots + (secondary?.count ?? 0);
  const baseProjSpeed = b.projectileSpeed !== undefined ? b.projectileSpeed + flags.arquebusSpeedDelta : (b.secondaryProjectile?.speed ?? 7);
  const projectileSpeed = Number(baseProjSpeed.toFixed(6));

  return {
    name: b.zh,
    hp: S.hp,
    attack,
    armor,
    rof: S.rof,
    acc: (b.acc ?? 100) / 100,
    canAttack: totalShots > 0,
    ...(S.bdr > 0 ? { bonusDamageResistance: S.bdr } : {}),
    ...(flags.greekFireActive && flags.greekFireRadius > 0
      ? { rangedSplash: { radius: flags.greekFireRadius, damage: b.blastDamage ?? 0.25 } }
      : {}),
    ...(flags.svanTowersActive && flags.svanRatio > 0 ? { passThrough: { ratio: flags.svanRatio } } : {}),
    ranged: true,
    rng: S.rng,
    cost: { ...cost },
    contact: {
      ...(b.collisionRadiusX !== undefined ? { radiusX: b.collisionRadiusX } : {}),
      ...(b.collisionRadiusY !== undefined ? { radiusY: b.collisionRadiusY } : {}),
      ...(b.outlineRadiusX !== undefined ? { outlineRadiusX: b.outlineRadiusX } : {}),
      ...(b.outlineRadiusY !== undefined ? { outlineRadiusY: b.outlineRadiusY } : {}),
      speed: 0,
      minRange: S.minr,
      firstHitDelay: b.attackDelaySeconds ?? 0,
      attackDelaySeconds: b.attackDelaySeconds ?? 0,
      projectileSpeed,
      accuracyDispersion: b.accuracyDispersion ?? 0,
      blastAttackLevel: b.blastAttackLevel ?? 0,
      ballistics: flags.ballisticsActive,
      projectileGuidance: flags.arquebusActive,
      repeatableAttack: totalShots > 0,
    },
  };
}

export function compileSim2dBuildingSlot(
  ctx: GeneralGarrisonContext,
  spec: Sim2dBuildingCompileSpec,
  garrisonData: GeneralGarrisonData = GENERAL_GARRISON_DATA,
): Sim2dBuildingCompileResult {
  const b = ctx.core.buildingById[spec.buildingId];
  if (!b) return { ok: false, errors: [`未知建筑 ID：${spec.buildingId}`], warnings: [] };
  if (!b.civs.includes(spec.civ)) return { ok: false, errors: [`所选文明 ${spec.civ} 不可使用建筑「${b.zh}」。`], warnings: [] };
  if (!Number.isSafeInteger(spec.age) || spec.age < 1 || spec.age > 4) {
    return { ok: false, errors: ['时代参数无效（须为 1–4）。'], warnings: [] };
  }

  const st = civStatus(ctx.trees, spec.civ);
  const validBuildingTechSet = new Set<number>();
  for (const tid of spec.selectedTechIds) {
    const t = ctx.core.techById[tid];
    if (!t || !st['t' + tid]) continue;
    if (t.type === 'UniqueTech' && !t.civs.includes(spec.civ)) continue;
    // issue 2749：按文明提前解锁军事科技时代过滤（对齐 mixedBuildings.ts:267，覆盖波希米亚城堡化学 47）
    if (militaryTechAge(spec.civ, tid, t.age) > spec.age) continue;
    validBuildingTechSet.add(tid);
  }

  const techByEn = getTechByEn(ctx.core.techs);
  const simCtx: SimContext = { techs: ctx.core.techs, techByEn, trees: ctx.trees };
  const S = simulateBuilding(simCtx, b, spec.civ, spec.age, validBuildingTechSet, spec.teamIndices);

  const rawGarrison = spec.garrison ?? [];
  const garAvailable = new Set(
    computeGarrisonTechs(ctx, b, { civ: spec.civ, age: spec.age, techs: [], rows: [] }, garrisonData, st).map((t) => t.id),
  );
  const garrisonTechIds = [...validBuildingTechSet].filter((tid) => garAvailable.has(tid));
  const garrisonConfig: GeneralGarrisonConfig = {
    civ: spec.civ,
    age: spec.age,
    techs: garrisonTechIds,
    rows: rawGarrison.map((g) => ({ unitId: g.unitId, entry: g.entry, count: String(g.count) })),
  };
  const explanation = explainGeneralGarrison(ctx, b, garrisonConfig, garrisonData);
  if (explanation.errors.length > 0) {
    return { ok: false, errors: explanation.errors, warnings: explanation.warnings };
  }
  if (S.rng > 0 && (explanation.totalProjectiles === null || explanation.extraProjectiles === null)) {
    return {
      ok: false,
      errors: ['驻军弹丸火力数据未核实，暂不支持带入 2D 仿真'],
      warnings: explanation.warnings,
    };
  }

  const combatGarrison: Sim2dGarrisonGroupInput[] = [];
  let combatGarrisonCount = 0;
  let relicCount = 0;
  for (const g of rawGarrison) {
    if (g.count <= 0) continue;
    if (g.entry === 'deposit') {
      relicCount += g.count;
      continue;
    }
    if (!g.fighter) {
      return { ok: false, errors: [`可战斗驻军单位 ${g.unitId} 缺少已编译 Fighter。`], warnings: explanation.warnings };
    }
    combatGarrisonCount += g.count;
    combatGarrison.push({
      uid: g.unitId,
      count: g.count,
      fighter: g.fighter,
      ...(g.pic !== undefined ? { pic: g.pic } : {}),
      ...(g.datClass !== undefined ? { datClass: g.datClass } : {}),
      ...(g.special ? { special: g.special } : {}),
    });
  }

  const totalShots = S.rng <= 0 ? 0 : (explanation.totalProjectiles ?? 0);
  const hasPrimary = b.projectileId !== undefined;
  const hasSecondary = b.secondaryProjectile !== undefined;
  const primaryShots = hasPrimary ? (totalShots > 0 ? (hasSecondary ? 1 : totalShots) : 0) : 0;
  const secondaryShots = hasPrimary ? (hasSecondary ? Math.max(0, totalShots - 1) : 0) : totalShots;

  const flags = resolveSpecialFlags(techByEn, b, S, validBuildingTechSet);

  let secondary: Sim2dBuildingSecondaryConfig | undefined;
  if (secondaryShots > 0 && b.secondaryProjectile) {
    const secAttacks: Record<string, number> = {};
    for (const row of b.secondaryProjectile.atks) {
      const label = row.label?.trim();
      if (label) secAttacks[label] = row.amount;
    }
    if (explanation.buildingThreshold?.source === 'secondary') {
      secAttacks['穿刺'] = explanation.buildingThreshold.attack;
    }
    secondary = {
      count: secondaryShots,
      speed: b.secondaryProjectile.speed,
      attacks: secAttacks,
      ...(flags.svanTowersActive && flags.svanRatio > 0 ? { passThroughRatio: flags.svanRatio } : {}),
    };
  }

  const discounted = defenseBuildingUnitCost(
    b,
    spec.civ,
    spec.age,
    validBuildingTechSet.has(DETINETS_TECH_ID),
    ctx.core.techById,
  );
  const fighter = buildBuildingFighter(b, S, primaryShots, secondary, flags, discounted);
  const slot: Sim2dBuildingSlotInput = {
    bid: b.id,
    placement: spec.placement,
    fighter,
    pic: b.pic,
    capacity: explanation.capacity,
    primaryShots,
    ...(secondary ? { secondary } : {}),
    ...(combatGarrison.length ? { garrison: combatGarrison } : {}),
    ...(relicCount > 0 ? { relicCount } : {}),
    ...(flags.poisonActive ? { onHitDot: { kind: 'poison', dps: 5 / 15, duration: 15, totalPerHit: 5 } } : {}),
  };

  const preview: Sim2dBuildingCompilePreview = {
    capacity: explanation.capacity,
    usedSlots: explanation.usedSlots,
    combatGarrisonCount,
    relicCount,
    baseProjectiles: S.rng <= 0 ? 0 : explanation.baseProjectiles,
    extraProjectiles: S.rng <= 0 ? 0 : (explanation.extraProjectiles ?? 0),
    totalProjectiles: totalShots,
    maxProjectiles: S.rng <= 0 ? 0 : explanation.maxProjectiles,
    nextAt: explanation.nextAt ?? null,
    maxAtCapacity: explanation.maxAtCapacity ?? null,
    singleUnitId: explanation.singleUnitId ?? null,
    garrisonPower: explanation.garrisonPower ?? null,
    projectileDataUnknown: S.rng > 0 && (explanation.totalProjectiles === null || explanation.extraProjectiles === null),
    primaryShots,
    secondaryShots,
    minRange: S.minr,
    range: S.rng,
    murderHolesActive: flags.murderHolesActive,
    ballisticsActive: flags.ballisticsActive,
    arquebusActive: flags.arquebusActive,
    svanTowersActive: flags.svanTowersActive,
    greekFireActive: flags.greekFireActive,
    poisonActive: flags.poisonActive,
  };

  return { ok: true, slot, preview, errors: [], warnings: explanation.warnings };
}
