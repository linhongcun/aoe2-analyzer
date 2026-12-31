/**
 * 战略模块 7 大站内工具无损 Deep-Link 构造器（issue 2644 / issue 2645）。
 * 严禁导入 src/features/*、零静态导入 civFormations、严禁生成旧圣物页链接。
 * 生产链接经 formationRoute 转出导入，避免入口预加载清单泄漏 formationBatchRoute。
 */
import type { Core } from '../data';
import { availableUnitAge, hasLitTreeNode, treeNodeEarliestAge } from './availabilityAge';
import { encodeConstruction, type ConstructionConfig } from './construction';
import { verifyDuelSideLosslessExport } from './duelSideContract';
import { fmtSide, type SideSpec } from './duelState';
import { buildFormationsSearch, buildProductionTargetHref } from './formationRoute';
import { buildDomainMapSandboxHref, serializeCanonicalMapDetailParams } from './mapDetailHref';
import type { MapMatchSize, MapSpatialRouteId } from './mapModelTypes';
import { encodeSiege, type SiegeConfig } from './siege';
import { makeSimContext } from './simulator';
import type { StrategyAge, StrategyTopicSlug } from './strategyRoute';
import type { Trees } from './types';

export interface StrategyLinkResult {
  readonly href: string | null;
  readonly note?: string;
  readonly disabledReason?: string;
}

const LITHUANIAN_RELIC_ELIGIBLE = new Set([38, 283, 569, 1234, 1236]);

/** 1. 地图百科（黑森林与游牧 1v1 出站显式带唯一 size=1v1，不改地图页自身规范化）。 */
export function buildStrategyMapsLink(
  mapId: string,
  size: MapMatchSize,
  topic: StrategyTopicSlug,
  explicitRoute?: MapSpatialRouteId | null,
): StrategyLinkResult {
  const defaultRoute: MapSpatialRouteId | null = explicitRoute !== undefined
    ? explicitRoute
    : topic === 'relics'
      ? (size === '1v1' ? 'solo_to_relic_nearest' : 'flank_to_relic_nearest')
      : null;
  const sp = serializeCanonicalMapDetailParams({ mapId, size, route: defaultRoute });
  if (!sp) return { href: null, disabledReason: '当前地图暂无对应百科详情。' };
  if ((mapId === 'black-forest' || mapId === 'nomad') && size === '1v1') {
    sp.set('size', '1v1');
  }
  const note = mapId === 'arena' && size === '1v1' && topic === 'relics'
    ? '地图页不保留单挑路线。进入竞技场后，在「地形与距离」中选择「圣物」。'
    : undefined;
  return { href: `/maps?${sp.toString()}`, note };
}

/** 2. 沙盘（团战复用 buildDomainMapSandboxHref 保留 src_map/src_size，支持可选 age/prod 目标，绝不导入 features/builds）。 */
export function buildStrategySandboxHref(opts: {
  readonly mapId: string; readonly civ: string; readonly size: MapMatchSize;
  readonly buildingId?: number; readonly buildingCount?: number;
  readonly age?: StrategyAge; readonly prod?: string; readonly noteOverride?: string;
}): StrategyLinkResult {
  let href: string;
  if (opts.buildingId && opts.buildingCount && opts.buildingCount > 0) {
    const sp = new URLSearchParams();
    sp.set('v', '1');
    sp.set('civ', opts.civ);
    sp.set('map', opts.mapId);
    if (opts.mapId === 'black-forest' || opts.mapId === 'nomad') sp.set('size', '1v1');
    sp.set('bld', `${opts.buildingId}:${opts.buildingCount}`);
    sp.set('loom', '0');
    sp.set('deer', '3');
    if (opts.size !== '1v1') {
      sp.set('src_map', opts.mapId);
      sp.set('src_size', opts.size);
    }
    href = `/sandbox?${sp.toString()}`;
  } else if (opts.age !== undefined || opts.prod !== undefined) {
    const sp = new URLSearchParams();
    sp.set('v', '1');
    sp.set('civ', opts.civ);
    sp.set('map', opts.mapId);
    if (opts.mapId === 'black-forest' || opts.mapId === 'nomad') sp.set('size', '1v1');
    if (opts.age !== undefined) sp.set('age', String(opts.age));
    if (opts.prod) sp.set('prod', opts.prod);
    if (opts.size !== '1v1') {
      sp.set('src_map', opts.mapId);
      sp.set('src_size', opts.size);
    }
    href = `/sandbox?${sp.toString()}`;
  } else {
    const baseHref = buildDomainMapSandboxHref(
      opts.mapId,
      { size: opts.size, seed: 'typical' },
      opts.size === '1v1' ? 'same_size' : 'convert_to_1v1',
    );
    const qIdx = baseHref.indexOf('?');
    const sp = new URLSearchParams(qIdx >= 0 ? baseHref.slice(qIdx + 1) : '');
    sp.set('civ', opts.civ);
    href = `/sandbox?${sp.toString()}`;
  }
  const note = opts.noteOverride ?? (opts.size !== '1v1'
    ? '沙盘仅支持单挑推演，团战人数不带入。'
    : opts.buildingId === 1806
      ? '强化教堂只作建造目标，沙盘未计其圣物经济。'
      : undefined);
  return { href, note };
}

/** 3. 单位 PK（经 fmtSide + verifyDuelSideLosslessExport；支持高地 el=a|b；ra/rb 严格 1..4 且排除 1707）。 */
export function buildStrategyDuelLink(
  core: Core, trees: Trees,
  input: {
    readonly a: SideSpec; readonly b: SideSpec; readonly na?: number; readonly nb?: number;
    readonly ra?: number; readonly rb?: number; readonly elevation?: 'flat' | 'a' | 'b';
    readonly note?: string;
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
  if (input.elevation === 'a' || input.elevation === 'b') sp.set('el', input.elevation);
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

/**
 * 4. 阵容推荐（纯同步，接收 React 懒加载边界解析出的 formationRoutes）。
 * 仅帝王时代且 relics > 0 时附带圣物数（上限 20）；无已解析路线时降级为纯文明+时代链接。
 */
export function buildStrategyFormationsLink(
  civ: string,
  age: StrategyAge,
  relics = 0,
  preferredRoute?: string,
  formationRoutes?: readonly { readonly id: string }[] | null,
): StrategyLinkResult {
  if (age < 2) return { href: `/formations?civ=${encodeURIComponent(civ)}`, note: '请在阵容推荐中选择搭配。' };
  const routes = formationRoutes ?? null;
  if (!routes || routes.length === 0) {
    return { href: `/formations?civ=${encodeURIComponent(civ)}&age=${age}`, note: '请在阵容推荐中选择搭配。' };
  }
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

/** 7. 生产与费用（固定单座有效训练建筑，经 formationRoute 转出）。 */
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

/** 8. 多行生产与费用（issue 2659，经 formationRoute 转出的 buildProductionTargetHref 生成多行队列）。 */
export function buildStrategyProductionMultiLink(
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
  rows: readonly { readonly unit: number; readonly building: number; readonly count: number }[],
  techIds: readonly number[] = [],
  opts?: { readonly note?: string; readonly disabledReason?: string; readonly saxonTcCastles?: number },
): StrategyLinkResult {
  const validRows = rows.filter((r) => {
    const u = core.unitById[r.unit];
    if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', r.unit)) return false;
    if (availableUnitAge(civ, r.unit, u.age, treeNodeEarliestAge(trees, civ, 'u', r.unit)) > age) return false;
    return Number.isSafeInteger(r.count) && r.count >= 1;
  });
  if (validRows.length === 0) {
    return { href: null, disabledReason: opts?.disabledReason ?? '没有可带入的火药队列。' };
  }
  const rawHref = buildProductionTargetHref(civ, age, techIds, validRows);
  const stc =
    civ === 'Saxons' && opts?.saxonTcCastles !== undefined && Number.isFinite(opts.saxonTcCastles) && opts.saxonTcCastles > 0
      ? Math.min(4, Math.max(1, Math.floor(opts.saxonTcCastles)))
      : 0;
  return {
    href: stc > 0 ? `${rawHref}&stc=${stc}` : rawHref,
    note: opts?.note ?? '按满载循环估算供给，不含升级费，不能当作抵帝现兵。',
  };
}
