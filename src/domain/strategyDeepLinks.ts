/**
 * 战略模块 7 大站内工具无损 Deep-Link 构造器（issue 2644）。
 * 严禁导入 src/features/*（零跨 feature 引用），严禁生成旧圣物页链接。
 */
import type { Core } from '../data';
import { availableUnitAge, hasLitTreeNode, treeNodeEarliestAge } from './availabilityAge';
import { formationRoutesForAge } from './civFormations';
import { encodeConstruction, type ConstructionConfig } from './construction';
import { verifyDuelSideLosslessExport } from './duelSideContract';
import { fmtSide, type SideSpec } from './duelState';
import { buildProductionTargetHref } from './formationBatchRoute';
import { buildFormationsSearch } from './formationRoute';
import { serializeCanonicalMapDetailParams } from './mapDetailHref';
import type { MapMatchSize } from './mapModelTypes';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from './mixedDuelParams';
import { encodeSiege, type SiegeConfig } from './siege';
import { makeSimContext } from './simulator';
import type { StrategyAge } from './strategyRoute';
import type { Trees } from './types';

export interface StrategyLinkResult {
  readonly href: string | null;
  readonly note?: string;
  readonly disabledReason?: string;
}

const LITHUANIAN_RELIC_ELIGIBLE = new Set([38, 283, 569, 1234, 1236]);

/** 1. 地图百科（绝不拼 #/maps/arena；竞技场 1v1 遵循默认规范化保留图 26 手选圣物提示）。 */
export function buildStrategyMapsLink(mapId: string, size: MapMatchSize, topic: 'relics' | 'castle-drop'): StrategyLinkResult {
  const sp = serializeCanonicalMapDetailParams({
    mapId,
    size,
    route: topic === 'relics' ? (size === '1v1' ? 'solo_to_relic_nearest' : 'flank_to_relic_nearest') : null,
  });
  if (!sp) return { href: null, disabledReason: '当前地图暂无对应百科详情。' };
  const note = mapId === 'arena' && size === '1v1' && topic === 'relics'
    ? '地图页不保留单挑路线。进入竞技场后，在「地形与距离」中选择「圣物」。'
    : undefined;
  return { href: `/maps?${sp.toString()}`, note };
}

/** 2. 沙盘（纯领域编码，绝不导入 features/builds）。 */
export function buildStrategySandboxHref(opts: {
  readonly mapId: string; readonly civ: string; readonly size: MapMatchSize;
  readonly buildingId?: number; readonly buildingCount?: number;
}): StrategyLinkResult {
  const sp = new URLSearchParams();
  if (opts.buildingId && opts.buildingCount && opts.buildingCount > 0) {
    sp.set('v', '1');
    sp.set('civ', opts.civ);
    sp.set('map', opts.mapId);
    if (opts.mapId === 'black-forest' || opts.mapId === 'nomad') sp.set('size', '1v1');
    sp.set('bld', `${opts.buildingId}:${opts.buildingCount}`);
    sp.set('loom', '0');
    sp.set('deer', '3');
  } else {
    sp.set('map', opts.mapId);
    if (opts.mapId === 'black-forest' || opts.mapId === 'nomad') sp.set('size', '1v1');
    sp.set('civ', opts.civ);
  }
  const note = opts.size !== '1v1' ? '沙盘仅支持单挑推演，团战人数不带入。' : opts.buildingId === 1806 ? '强化教堂只作建造目标，沙盘未计其圣物经济。' : undefined;
  return { href: `/sandbox?${sp.toString()}`, note };
}

/** 3. 单位 PK（经 fmtSide + verifyDuelSideLosslessExport；ra/rb 严格 1..4 且排除 1707）。 */
export function buildStrategyDuelLink(
  core: Core, trees: Trees,
  input: {
    readonly a: SideSpec; readonly b: SideSpec; readonly na?: number; readonly nb?: number;
    readonly ra?: number; readonly rb?: number; readonly note?: string;
  },
): StrategyLinkResult {
  const simCtx = makeSimContext(core.techs, trees);
  const chkA = verifyDuelSideLosslessExport(simCtx, core.unitById, core.techById, input.a);
  if (!chkA.ok) return { href: null, disabledReason: chkA.reason ?? '当前己方单位无法导出至单位 PK。' };
  const chkB = verifyDuelSideLosslessExport(simCtx, core.unitById, core.techById, input.b);
  if (!chkB.ok) return { href: null, disabledReason: chkB.reason ?? '当前对手单位无法导出至单位 PK。' };
  const sp = new URLSearchParams();
  sp.set('a', fmtSide(input.a));
  sp.set('b', fmtSide(input.b));
  const na = input.na ?? 1, nb = input.nb ?? 1;
  if (na > 1 || nb > 1) { sp.set('m', 'n'); sp.set('na', String(na)); sp.set('nb', String(nb)); }
  else sp.set('m', '1');
  const notes: string[] = [];
  if (input.note) notes.push(input.note);
  if (input.ra && input.a.civ === 'Lithuanians' && LITHUANIAN_RELIC_ELIGIBLE.has(input.a.uid) && input.a.uid !== 1707) {
    sp.set('ra', String(Math.min(4, Math.max(1, input.ra))));
    if (input.ra > 4) notes.push('攻击加成最多按 4 件计算。');
  }
  if (input.rb && input.b.civ === 'Lithuanians' && LITHUANIAN_RELIC_ELIGIBLE.has(input.b.uid) && input.b.uid !== 1707) {
    sp.set('rb', String(Math.min(4, Math.max(1, input.rb))));
    if (input.rb > 4) notes.push('攻击加成最多按 4 件计算。');
  }
  return { href: `/duel?${sp.toString()}`, note: notes.length ? notes.join(' ') : undefined };
}

/** 二期混编 PK 安全构造器（供 issue 2645 复用动态 mixedDataVersion + encodeMixedDuel）。 */
export function buildStrategyMixedDuelHref(
  input: Omit<MixedDuelInput, 'data'>,
  sources: Parameters<typeof mixedDataVersion>[0],
): string {
  const version = mixedDataVersion(sources);
  const sp = encodeMixedDuel({ ...input, data: version });
  return `/duel?${sp.toString()}`;
}

/** 4. 阵容推荐（仅帝王时代附带圣物数，上限 20）。 */
export function buildStrategyFormationsLink(civ: string, age: StrategyAge, relics = 0, preferredRoute?: string): StrategyLinkResult {
  if (age < 2) return { href: `/formations?civ=${encodeURIComponent(civ)}`, note: '请在阵容推荐中选择搭配。' };
  const routes = formationRoutesForAge(civ, age as 2 | 3 | 4);
  if (routes.length === 0) return { href: `/formations?civ=${encodeURIComponent(civ)}&age=${age}`, note: '请在阵容推荐中选择搭配。' };
  const chosen = (preferredRoute ? routes.find((r) => r.id === preferredRoute) : undefined) ?? routes[0]!;
  const safeRelics = age === 4 && relics > 0 ? Math.min(20, Math.floor(relics)) : undefined;
  const search = buildFormationsSearch({ civ, age, route: chosen.id, ...(safeRelics !== undefined ? { relics: safeRelics } : {}) });
  return { href: `/formations${search}`, note: age === 4 && safeRelics !== undefined ? `帝王时代带入 ${safeRelics} 件圣物。` : undefined };
}

/** 5. 多人施工。 */
export function buildStrategyConstructionLink(config: ConstructionConfig | null): StrategyLinkResult {
  if (!config) return { href: null, disabledReason: '当前条件无法带入多人施工。' };
  return { href: `/construction?${encodeConstruction(config)}`, note: '施工只带入场后的条件，不含跑图。' };
}

/** 6. 攻城拆建筑（仅 supported 输出）。 */
export function buildStrategySiegeLink(config: SiegeConfig | null, supported: boolean): StrategyLinkResult {
  if (!supported || !config) return { href: null, disabledReason: '当前攻城单位破墙规则未核实，不出复算链接。' };
  return { href: `/siege?${encodeSiege(config)}`, note: '只复算攻击，不含行军、守方加成与维修。' };
}

/** 7. 生产与费用（固定单座有效训练建筑，绝不把 1811 指成 104）。 */
export function buildStrategyProductionLink(
  core: Core, trees: Trees, civ: string, age: StrategyAge, unitId: number, buildingId: number, techIds: readonly number[] = [],
): StrategyLinkResult {
  const u = core.unitById[unitId];
  if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', unitId)) {
    return { href: null, disabledReason: '当前文明或时代无法训练该单位。' };
  }
  if (availableUnitAge(civ, unitId, u.age, treeNodeEarliestAge(trees, civ, 'u', unitId)) > age) {
    return { href: null, disabledReason: '当前时代尚未解锁该单位。' };
  }
  return {
    href: buildProductionTargetHref(civ, age, techIds, [{ unit: unitId, building: buildingId, count: 1 }]),
    note: `按 1 座${core.buildingById[buildingId]?.zh ?? '建筑'}持续生产。`,
  };
}
