/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」纯领域核心计算引擎（issue 2725）。
 * 严禁导入 sim2d-runtime 或 React；多弹丸静态计算统一消费 issue 2726 的 resolveSecondaryVolley 单源接口。
 */
import { civByEn, type Core } from '../data';
import { hasLitTreeNode } from './availabilityAge';
import { evaluateIgnoreArmor, totalDamage, type DamageRow } from './damageCore';
import { damageByClass, damagePerHit, expectedHit, fighterCanAttack, fighterCycleRof, fighterFrom, oneWay, type Fighter } from './duel';
import { resolveDuelSelection } from './duelSideContract';
import { applicableTrainingTechs } from './duelTrainingCost';
import { TECH_EFFECTS } from './effects';
import type { MapMatchSize, MapPhysicalModel, MapSpatialRouteId, TileRange } from './mapModelTypes';
import { resolveSecondaryVolley } from './secondaryProjectileModel';
import { calculateSiege } from './siege';
import { applyEffects, makeSimContext, simTechs, simulate, type SimContext } from './simulator';
import {
  type FlankAntiRamDistTier,
  type FlankAntiRamTarget,
} from './strategyArenaFlankAntiRamCodec';
import { findSpatialRouteMetric, readKnownWalkableMetric, unitUsableInAge } from './strategyMatrixHelpers';
import type { StatSet, Trees, Unit } from './types';
import { resolveUnitOrFormFromMap } from './unitForm';

export * from './strategyArenaFlankAntiRamCodec';

export interface AntiRamBreakdown {
  readonly canAttack: boolean;
  readonly rows: readonly DamageRow[];
  readonly perProjectile: number;
  readonly ignoreArmor: ReturnType<typeof evaluateIgnoreArmor>;
}
export type AntiRamColumnKey = 'A' | 'B' | 'C';

export interface AntiRamCivRoleSpec {
  readonly civEn: string;
  readonly column: AntiRamColumnKey;
  readonly featured: boolean;
  readonly combatUnitId: number;
  readonly trainUnitId: number;
  readonly buildingId: 82 | 87;
  readonly mechShort: string;
  readonly isCastleUnique: boolean;
  readonly shuCastlePending?: boolean;
}

export interface AntiRamTargetSpec {
  readonly tgt: FlankAntiRamTarget;
  readonly uid: 1258 | 548 | 1744 | 1746;
  readonly civ: 'Spanish' | 'Hindustanis';
  readonly age: 3 | 4;
  readonly label: string;
  readonly shortLabel: string;
  readonly isElephant: boolean;
}

export interface AntiRamCombatEval {
  readonly unit: Unit;
  readonly ownerUnit: Unit;
  readonly displayUnitId: number;
  readonly trainUnitId: number;
  readonly techIds: ReadonlySet<number>;
  readonly fighter: Fighter;
  readonly targetFighter: Fighter;
  readonly breakdown: AntiRamBreakdown;
  readonly oneWayRes: ReturnType<typeof oneWay>;
  readonly cycleRof: number;
  readonly perVolleyFull: number;
  readonly perVolleyExpected: number;
  readonly ignoreArmorResisted: boolean;
  readonly selfHasSiegeArmor: boolean;
  readonly targetSiegeBonusAgainstSelf: number;
  readonly isTheoreticalOnly: boolean;
}

export interface AntiRamWarningItem {
  readonly id: string;
  readonly tone: 'danger' | 'warn';
  readonly text: string;
}

export interface AntiRamDefenseMetrics {
  readonly size: MapMatchSize;
  readonly enemyWallRouteId: MapSpatialRouteId;
  readonly enemyWallRange: TileRange | null;
  readonly enemyWallTiles: number | null;
  readonly tcToOwnGateP50: number | null;
  readonly reinforceRouteId: MapSpatialRouteId | null;
  readonly reinforceRouteTiles: number | null;
  readonly reinforceTotalTiles: number | null;
  readonly reinforceFastSec: number | null;
  readonly reinforceSlowSec: number | null;
  readonly reinforceGateFastSec: number | null;
  readonly reinforceGateSlowSec: number | null;
  readonly soloEmptyRamSec: number | null;
  readonly soloFullRamSec: number | null;
  readonly soloXbowSec: number | null;
  readonly breachEmptySec: number;
  readonly breachFullSec: number;
  readonly impStoneWallSec: number;
  readonly impFortWallSec: number;
  readonly impCastleSec: number;
  readonly windowStatus: 'breach-faster' | 'empty-only' | 'reinforce-faster' | 'solo' | 'unknown';
  readonly windowVerdict: string;
}

export const FLANK_ANTI_RAM_QUICK_CIVS = [
  'Bengalis', 'Mongols', 'Chinese',
  'Bohemians', 'Cumans', 'Varangians',
  'Britons', 'Shu', 'Armenians',
] as const;

export const COL_A_CIVS: readonly string[] = [
  'Bengalis', 'Malians', 'Varangians', 'Saracens', 'Franks', 'Gurjaras',
];
export const COL_B_CIVS: readonly string[] = [
  'Mongols', 'Chinese', 'Cumans', 'Bohemians', 'Shu',
];

const COL_A_SET = new Set(COL_A_CIVS);
const COL_B_SET = new Set(COL_B_CIVS);

const SPECIAL_ROLE_MAP: Readonly<Record<string, {
  readonly col: 'A' | 'B';
  readonly c3: number; readonly c4: number;
  readonly t3: number; readonly t4: number;
  readonly bld: 82 | 87;
  readonly mech3: string; readonly mech4: string;
}>> = {
  Bengalis: { col: 'A', c3: 1738, c4: 1740, t3: 1759, t4: 1761, bld: 82, mech3: '双形态切近战', mech4: '双形态切近战' },
  Malians: { col: 'A', c3: 1013, c4: 1015, t3: 1013, t4: 1015, bld: 82, mech3: '远程近战伤', mech4: '远程近战伤' },
  Varangians: { col: 'A', c3: 2708, c4: 2709, t3: 2708, t4: 2709, bld: 82, mech3: '远程近战 · 免掷矛', mech4: '远程近战 · 免掷矛' },
  Saracens: { col: 'A', c3: 282, c4: 556, t3: 282, t4: 556, bld: 82, mech3: '远程近战伤', mech4: '远程近战伤' },
  Franks: { col: 'A', c3: 281, c4: 531, t3: 281, t4: 531, bld: 82, mech3: '远程近战伤', mech4: '远程近战伤' },
  Gurjaras: { col: 'A', c3: 1741, c4: 1743, t3: 1741, t4: 1743, bld: 82, mech3: '远程近战穿透', mech4: '远程近战穿透' },
  Mongols: { col: 'B', c3: 11, c4: 561, t3: 11, t4: 561, bld: 82, mech3: '攻城武器 +3', mech4: '攻城武器 +5' },
  Chinese: { col: 'B', c3: 73, c4: 559, t3: 73, t4: 559, bld: 82, mech3: '多箭咬负近甲', mech4: '多箭咬负近甲' },
  Cumans: { col: 'B', c3: 1231, c4: 1233, t3: 1231, t4: 1233, bld: 82, mech3: '多箭咬负近甲', mech4: '多箭咬负近甲' },
  Bohemians: { col: 'B', c3: 1704, c4: 1706, t3: 1704, t4: 1706, bld: 82, mech3: '多发火药副弹', mech4: '多发火药副弹' },
  Shu: { col: 'B', c3: 24, c4: 492, t3: 24, t4: 492, bld: 87, mech3: '帝王解锁弩箭匣', mech4: '弩箭匣双近战副箭' },
};

const C_FALLBACK_AGE3 = [24, 39, 4] as const;
const C_FALLBACK_AGE4 = [492, 474, 5, 2701, 24] as const;

export function classifyAntiRamColumn(civ: string): AntiRamColumnKey {
  if (COL_A_SET.has(civ)) return 'A';
  if (COL_B_SET.has(civ)) return 'B';
  return 'C';
}

export function resolveCivAntiRamRole(core: Core, trees: Trees, civ: string, age: 3 | 4): AntiRamCivRoleSpec {
  const sp = SPECIAL_ROLE_MAP[civ];
  if (sp) {
    const isImp = age === 4;
    return {
      civEn: civ,
      column: sp.col,
      featured: true,
      combatUnitId: isImp ? sp.c4 : sp.c3,
      trainUnitId: isImp ? sp.t4 : sp.t3,
      buildingId: sp.bld,
      mechShort: isImp ? sp.mech4 : sp.mech3,
      isCastleUnique: sp.bld === 82,
      ...(civ === 'Shu' && age === 3 ? { shuCastlePending: true } : {}),
    };
  }
  const order = age === 4 ? C_FALLBACK_AGE4 : C_FALLBACK_AGE3;
  let picked: number = order[order.length - 1]!;
  for (const uid of order) {
    if (unitUsableInAge(core, trees, civ, uid, age)) {
      picked = uid;
      break;
    }
  }
  const mechShort =
    picked === 5 ? '帝王火枪回落'
    : picked === 474 || picked === 39 ? '常规骑射对照'
    : picked === 2701 ? '常规骑弩对照'
    : '纯穿刺常规远程';
  return {
    civEn: civ,
    column: 'C',
    featured: false,
    combatUnitId: picked,
    trainUnitId: picked,
    buildingId: 87,
    mechShort,
    isCastleUnique: false,
  };
}

export function resolveTargetSpec(tgt: FlankAntiRamTarget, age: 3 | 4): AntiRamTargetSpec {
  if (tgt === 'ram-castle') {
    return { tgt, uid: 1258, civ: 'Spanish', age: 3, label: '城堡轻型冲车', shortLabel: '轻冲', isElephant: false };
  }
  if (tgt === 'ram-imp') {
    return { tgt, uid: 548, civ: 'Spanish', age: 4, label: '帝王重型冲车', shortLabel: '重冲', isElephant: false };
  }
  if (age === 4) {
    return { tgt, uid: 1746, civ: 'Hindustanis', age: 4, label: '帝王攻城战象', shortLabel: '攻城象', isElephant: true };
  }
  return { tgt, uid: 1744, civ: 'Hindustanis', age: 3, label: '城堡装甲战象', shortLabel: '装甲象', isElephant: true };
}

export function buildTargetFighter(ctx: SimContext, core: Core, spec: AntiRamTargetSpec): Fighter {
  const unit = core.unitById[spec.uid];
  if (!unit) throw new Error(`未找到攻城目标单位：${spec.uid}`);
  const st = simulate(ctx, unit, spec.civ, spec.age, new Set(), new Set());
  return fighterFrom(unit, st);
}

/** 按冻结 TRD R3：子形态传空费用科技列表，常规单位经 applicableTrainingTechs(ctx, owner, civ, age) 闭合满科。 */
export function resolveFullCombatTechIds(
  ctx: SimContext,
  civ: string,
  age: 3 | 4,
  unit: Unit,
  owner: Unit = unit,
): Set<number> {
  const avail = simTechs(ctx, unit, civ);
  const costs = unit.formOrigin ? [] : applicableTrainingTechs(ctx, owner, civ, age);
  return resolveDuelSelection('f', avail, age, costs, civ, unit);
}

export function evaluateAntiRamCombat(
  ctx: SimContext,
  core: Core,
  civ: string,
  age: 3 | 4,
  combatUnitId: number,
  trainUnitId: number,
  targetFighter: Fighter,
  explicitTechIds?: ReadonlySet<number>,
): AntiRamCombatEval {
  const resolved = resolveUnitOrFormFromMap(core.unitById, combatUnitId);
  if (!resolved) throw new Error(`未找到单位或形态：${combatUnitId}`);
  const { owner, unit: u } = resolved;
  const techIds = explicitTechIds ?? resolveFullCombatTechIds(ctx, civ, age, u, owner);
  const S = simulate(ctx, u, civ, age, techIds, new Set());
  const selectedTechs = ctx.techs.filter((t) => techIds.has(t.id));
  const secondaryVolley = resolveSecondaryVolley(u, S, { civ, age, selectedTechs });
  const fighter = fighterFrom(u, S, secondaryVolley ? { secondaryVolley } : undefined);
  const canAttack = fighterCanAttack(fighter);
  const rows = canAttack ? damageByClass(fighter, targetFighter) : [];
  const iaCheck = evaluateIgnoreArmor(fighter, targetFighter);
  const breakdown: AntiRamBreakdown = {
    canAttack,
    rows,
    perProjectile: canAttack ? totalDamage(rows) : 0,
    ignoreArmor: iaCheck,
  };
  const oneWayRes = oneWay(fighter, targetFighter);
  const ignoreArmorResisted = canAttack && iaCheck.active && iaCheck.resisted;
  const selfHasSiegeArmor = Object.prototype.hasOwnProperty.call(fighter.armor, '攻城武器');
  const targetSiegeBonusAgainstSelf = selfHasSiegeArmor ? Math.max(0, targetFighter.attack['攻城武器'] ?? 0) : 0;
  return {
    unit: u,
    ownerUnit: owner,
    displayUnitId: combatUnitId,
    trainUnitId,
    techIds,
    fighter,
    targetFighter,
    breakdown,
    oneWayRes,
    cycleRof: fighterCycleRof(fighter),
    perVolleyFull: damagePerHit(fighter, targetFighter),
    perVolleyExpected: expectedHit(fighter, targetFighter),
    ignoreArmorResisted,
    selfHasSiegeArmor,
    targetSiegeBonusAgainstSelf,
    isTheoreticalOnly: selfHasSiegeArmor && targetSiegeBonusAgainstSelf > 0,
  };
}

const VANILLA_CASTLE_TECHS = [199, 200, 211, 212, 437] as const;
const VANILLA_IMP_TECHS = [47, 199, 200, 201, 211, 212, 219, 437] as const;

/** 构造纯无文明加成满科白板弩手/劲弩手，确保同条件白板与自身 deltaRaw === 0（静态首发零时刻）。 */
export function evaluateVanillaBaseline(
  ctx: SimContext,
  core: Core,
  age: 3 | 4,
  targetFighter: Fighter,
): { readonly unitZh: string; readonly oneWayRes: ReturnType<typeof oneWay>; readonly cycleRof: number; readonly timeSec: number } {
  const uid = age === 4 ? 492 : 24;
  const u = core.unitById[uid]!;
  const st: StatSet = simulate(ctx, u, '', age, new Set(), new Set());
  const stdTechs = age === 4 ? VANILLA_IMP_TECHS : VANILLA_CASTLE_TECHS;
  for (const tid of stdTechs) {
    const t = core.techById[tid];
    if (!t || t.type === 'UniqueTech') continue;
    const rules = TECH_EFFECTS[t.en];
    if (!rules) continue;
    for (const [pred, fx] of rules) {
      if (pred(u)) applyEffects(st, fx);
    }
  }
  if (st.rofx !== 1 && st.rofx > 0) {
    st.rof = st.rof / st.rofx;
    st.rofx = 1;
  }
  const f = fighterFrom(u, st);
  const oneWayRes = oneWay(f, targetFighter);
  return {
    unitZh: u.zh,
    oneWayRes,
    cycleRof: fighterCycleRof(f),
    timeSec: oneWayRes.time ?? 0,
  };
}

/** 扫描 DE 188329 带「攻城武器」护甲类陆军单位总数（实证 25 项）。 */
export function countLandSiegeArmorUnits(core: Core): number {
  let count = 0;
  for (const u of core.units) {
    const hasSiege = u.armc.some(([name]) => name === '攻城武器');
    const isShip = u.armc.some(([name]) => name === '船只');
    if (hasSiege && !isShip) count += 1;
  }
  return count;
}

const fmtTrim = (n: number): string => String(Number(n.toFixed(3)));
const fmt1 = (n: number): string => n.toFixed(1);

/** 数据驱动就近预警：严禁按分组写死固定伤害或对重冲误报 +40。 */
export function buildAntiRamWarnings(opts: {
  readonly core: Core;
  readonly ctx: SimContext;
  readonly civ: string;
  readonly age: 3 | 4;
  readonly role: AntiRamCivRoleSpec;
  readonly combat: AntiRamCombatEval;
  readonly targetSpec: AntiRamTargetSpec;
  readonly targetFighter: Fighter;
}): readonly AntiRamWarningItem[] {
  const { core, ctx, civ, age, role, combat, targetSpec, targetFighter } = opts;
  const out: AntiRamWarningItem[] = [];

  if (civ === 'Bengalis') {
    out.push({ id: 'warn-bengalis', tone: 'warn', text: '近战对付冲车和掷矛兵，遇长戟兵切远程拉扯。战车不享受象兵减伤，提防重装骆驼。' });
    return out;
  }
  if (civ === 'Mongols') {
    const landSiegeCount = countLandSiegeArmorUnits(core);
    out.push({ id: 'warn-mongols', tone: 'warn', text: `对全部 ${landSiegeCount} 项陆上攻城单位都有加成。缺射手锁甲，打混编要拉扯，忌站桩。` });
    return out;
  }
  if (civ === 'Chinese') {
    out.push({ id: 'warn-chinese', tone: 'warn', text: '火箭术对诸葛弩没有加成。重冲近甲升至 −1，副箭伤害降低。小心投石车。' });
    return out;
  }
  if (civ === 'Bohemians') {
    const bonus = combat.targetSiegeBonusAgainstSelf;
    if (targetSpec.isElephant) {
      out.push({
        id: 'warn-bohemians',
        tone: 'warn',
        text: `胡斯派战车也算攻城武器，${targetSpec.shortLabel}对攻城武器有 +${bonus} 伤害（轻冲/重冲分别有 +40/+65 伤害）。忌 1v1 贴脸站桩，须集群或拉扯，帝王可转榴弹炮和火枪手。`,
      });
    } else {
      out.push({
        id: 'warn-bohemians',
        tone: 'warn',
        text: `胡斯派战车也算攻城武器，${targetSpec.shortLabel}打它有 +${bonus} 伤害。忌 1v1 贴脸站桩，须集群或拉扯，帝王可转榴弹炮和火枪手。`,
      });
    }
    return out;
  }
  if (civ === 'Cumans') {
    out.push({ id: 'warn-cumans', tone: 'warn', text: '钦察缺护腕，帝王射程止于 6 格。重冲近甲提高，副箭伤害降低。' });
    return out;
  }
  if (civ === 'Varangians') {
    out.push({ id: 'warn-varangians', tone: 'warn', text: '首领没有弓手护甲类，掷矛兵对弓手的加成无效。注意射程和食物开销。' });
    return out;
  }
  if (civ === 'Shu') {
    out.push({ id: 'warn-shu', tone: 'warn', text: '城堡时代按弩手计算。帝王研究弩箭匣后，劲弩多射 2 支近战副箭，靶场出兵，无需城堡。' });
    return out;
  }

  // 亚美尼亚：另行投影复合弓箭手 1800/1802 校验抵抗无视护甲
  if (civ === 'Armenians') {
    const compUid = age === 4 ? 1802 : 1800;
    const compEval = evaluateAntiRamCombat(ctx, core, 'Armenians', age, compUid, compUid, targetFighter);
    if (compEval.ignoreArmorResisted) {
      out.push({ id: 'warn-armenians', tone: 'danger', text: '冲车和冲象能抵抗无视护甲。复合弓箭手每箭也只有 1 伤。' });
    }
  }

  if (role.column === 'C') {
    if (combat.perVolleyFull > 1) {
      const tSec = combat.oneWayRes.time !== null ? fmt1(combat.oneWayRes.time) : '—';
      out.push({
        id: 'warn-c-hand-cannoneer',
        tone: 'danger',
        text: `${combat.unit.zh}对当前目标全中 ${fmtTrim(combat.perVolleyFull)} 伤（按 75% 命中期望 ${fmtTrim(combat.perVolleyExpected)} 伤），1v1 拆车仍需 ${tSec} 秒，单兵仍难以独自挡住 3 车破墙，须补近战、僧侣或队友支援。`,
      });
    } else if (combat.displayUnitId === 5 && combat.perVolleyExpected < 1) {
      out.push({
        id: 'warn-c-generic',
        tone: 'danger',
        text: `单兵每击仅 1 伤（期望 ${fmtTrim(combat.perVolleyExpected)} 伤），无法独自守墙。补近战、僧侣或城堡，或提早请队友支援。`,
      });
    } else {
      out.push({
        id: 'warn-c-generic',
        tone: 'danger',
        text: '单兵每击仅 1 伤，无法独自守墙。补近战、僧侣或城堡，或提早请队友支援。',
      });
    }
    if (civ === 'Saxons') {
      out.push({
        id: 'warn-saxons-stc',
        tone: 'warn',
        text: '撒克逊徒步士兵折价默认按开局保底 1 座 TC（-5%）计入；控 0–4 座 TC/城堡时单靶场需 10–8 民（城堡）/ 13–10 民（帝王），可点页尾「生产与费用」按实控座数精调。',
      });
    }
  } else if (role.column === 'A') {
    const zh = civByEn(civ)?.zh ?? civ;
    out.push({
      id: `warn-a-${civ.toLowerCase()}`,
      tone: 'warn',
      text: `${zh}${combat.unit.zh}远程造成近战伤，可直接硬拆${targetSpec.shortLabel}；但射程与机动偏紧凑，仍须留意对方弓兵集火与食物开销。`,
    });
  }

  return out;
}

/** 窗口判定纯函数（支持合成输入测试边界区间）。 */
export function judgeDefenseWindow(
  breachFullSec: number,
  breachEmptySec: number,
  fastestReinforceSec: number | null,
  size: MapMatchSize,
): { readonly status: AntiRamDefenseMetrics['windowStatus']; readonly verdict: string } {
  if (size === '1v1') {
    return { status: 'solo', verdict: '单挑无队友驰援，须提前备好拆车兵力。' };
  }
  if (fastestReinforceSec === null || !Number.isFinite(fastestReinforceSec)) {
    return { status: 'unknown', verdict: '地图样本未就绪，暂不比较破墙与驰援窗口。' };
  }
  if (fastestReinforceSec > breachEmptySec) {
    return { status: 'breach-faster', verdict: '破墙快于驰援。未计反应时间。' };
  }
  if (fastestReinforceSec >= breachFullSec) {
    return { status: 'empty-only', verdict: '最快驰援仅可能赶上空车，不能承诺守住满驻冲车。未计反应时间。' };
  }
  return { status: 'reinforce-faster', verdict: '纯行军快于破墙，仍须计入侦察、反应与集合时间。' };
}

function pickTier(range: TileRange, tier: FlankAntiRamDistTier): number {
  return tier === 'p10' ? range.min : tier === 'p90' ? range.max : range.typical;
}

export function computeMapDefenseMetrics(
  core: Core,
  trees: Trees,
  model: MapPhysicalModel | null,
  size: MapMatchSize,
  dtier: FlankAntiRamDistTier,
  age: 3 | 4,
): AntiRamDefenseMetrics {
  const simCtx = makeSimContext(core.techs, trees);
  const techCtx = { techs: core.techs, trees };
  const wall117 = core.buildingById[117]!;
  const fortWall155 = core.buildingById[155]!;
  const castle82 = core.buildingById[82]!;
  const ram1258 = core.unitById[1258]!;
  const siegeRam548 = core.unitById[548]!;

  const cEmpty = calculateSiege(ram1258, wall117, 3, 'Spanish', [], [], techCtx, 3, 3, '', 0);
  const cFull = calculateSiege(ram1258, wall117, 3, 'Spanish', [], [], techCtx, 3, 3, '', 6);
  const iWall = calculateSiege(siegeRam548, wall117, 3, 'Spanish', [], [377], techCtx, 4, 4, '', 6);
  const iFort = calculateSiege(siegeRam548, fortWall155, 3, 'Spanish', [], [377], techCtx, 4, 4, '', 6);
  const iCastle = calculateSiege(siegeRam548, castle82, 3, 'Spanish', [], [377], techCtx, 4, 4, '', 6);

  const breachEmptySec = cEmpty.verified ? cEmpty.gameSeconds : 20.0;
  const breachFullSec = cFull.verified ? cFull.gameSeconds : 15.0;
  const impStoneWallSec = iWall.verified ? iWall.gameSeconds : 10.0;
  const impFortWallSec = iFort.verified ? iFort.gameSeconds : 15.0;
  const impCastleSec = iCastle.verified ? iCastle.gameSeconds : 25.0;

  const knight = core.unitById[38]!;
  const knightSlowSpd = simulate(simCtx, knight, 'Spanish', 3, new Set(), new Set()).spd;
  const knightFastSpd = simulate(simCtx, knight, 'Spanish', 3, new Set([39]), new Set()).spd;

  const enemyWallRouteId: MapSpatialRouteId = size === '1v1' ? 'solo_to_enemy_wall' : 'flank_to_direct_enemy_wall';
  const enemyWallHit = model ? readKnownWalkableMetric(findSpatialRouteMetric(model, enemyWallRouteId)) : null;
  const enemyWallRange = enemyWallHit?.range ?? null;
  const enemyWallTiles = enemyWallRange ? pickTier(enemyWallRange, dtier) : null;

  // 严格先判 status === 'known'，缺值返回 null，绝不填 0
  const gateMetric = model?.distances.tcToOwnGateTiles;
  const tcToOwnGateP50 = gateMetric?.status === 'known' ? (gateMetric.samples?.quantiles?.p50 ?? null) : null;

  const reinforceRouteId: MapSpatialRouteId | null = size === '1v1'
    ? null
    : size === '2v2'
      ? 'flank_to_ally_flank_wall'
      : 'pocket_to_ally_same_flank_wall';
  const reinforceHit = model && reinforceRouteId ? readKnownWalkableMetric(findSpatialRouteMetric(model, reinforceRouteId)) : null;
  const reinforceRouteTiles = reinforceHit ? pickTier(reinforceHit.range, dtier) : null;
  const reinforceTotalTiles = tcToOwnGateP50 !== null && reinforceRouteTiles !== null
    ? tcToOwnGateP50 + reinforceRouteTiles
    : null;

  const reinforceFastSec = reinforceTotalTiles !== null && knightFastSpd > 0 ? reinforceTotalTiles / knightFastSpd : null;
  const reinforceSlowSec = reinforceTotalTiles !== null && knightSlowSpd > 0 ? reinforceTotalTiles / knightSlowSpd : null;

  let reinforceGateFastSec: number | null = null;
  let reinforceGateSlowSec: number | null = null;
  if (size === '4v4' && model && tcToOwnGateP50 !== null) {
    const gateHit = readKnownWalkableMetric(findSpatialRouteMetric(model, 'pocket_to_ally_same_flank_gate'));
    if (gateHit) {
      const gateTotal = tcToOwnGateP50 + pickTier(gateHit.range, dtier);
      reinforceGateFastSec = gateTotal / knightFastSpd;
      reinforceGateSlowSec = gateTotal / knightSlowSpd;
    }
  }

  let soloEmptyRamSec: number | null = null;
  let soloFullRamSec: number | null = null;
  let soloXbowSec: number | null = null;
  if (size === '1v1' && enemyWallTiles !== null) {
    const emptyRamSpd = core.unitById[1258]?.spd ?? 0.6;
    const fullRamSpd = emptyRamSpd + 0.05 * 6;
    const xbowSpd = core.unitById[24]?.spd ?? 0.96;
    soloEmptyRamSec = enemyWallTiles / emptyRamSpd;
    soloFullRamSec = enemyWallTiles / fullRamSpd;
    soloXbowSec = enemyWallTiles / xbowSpd;
  }

  const activeFullBreach = age === 4 ? impStoneWallSec : breachFullSec;
  const activeEmptyBreach = age === 4 ? impFortWallSec : breachEmptySec;
  const winJudge = judgeDefenseWindow(activeFullBreach, activeEmptyBreach, reinforceFastSec, size);

  return {
    size,
    enemyWallRouteId,
    enemyWallRange,
    enemyWallTiles,
    tcToOwnGateP50,
    reinforceRouteId,
    reinforceRouteTiles,
    reinforceTotalTiles,
    reinforceFastSec,
    reinforceSlowSec,
    reinforceGateFastSec,
    reinforceGateSlowSec,
    soloEmptyRamSec,
    soloFullRamSec,
    soloXbowSec,
    breachEmptySec,
    breachFullSec,
    impStoneWallSec,
    impFortWallSec,
    impCastleSec,
    windowStatus: winJudge.status,
    windowVerdict: winJudge.verdict,
  };
}

/** 核对 56 国是否全部拥有采石术 278、以及指定文明是否拥有竖井采石术 279。 */
export function hasStoneMining278(trees: Trees, civ: string): boolean {
  return hasLitTreeNode(trees, civ, 't', 278);
}

export function hasShaftMining279(trees: Trees, civ: string): boolean {
  return hasLitTreeNode(trees, civ, 't', 279);
}
