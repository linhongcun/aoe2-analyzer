/** 竞技场拍堡专题 56 国两阶段定量比较表构建器（issue 2681，零反直帝导入，逐行对齐 mapForwardDrop）。 */
import { civs, type Core } from '../data';
import { availableUnitAge, buildingAge, hasLitTreeNode, treeNodeEarliestAge } from './availabilityAge';
import { calculateConstruction, constructionTechs, effectiveConstructionTechs, freeConstructionTechs, type ConstructionConfig } from './construction';
import type { DistanceMetric, MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import { calculateSiege } from './siege';
import { makeSimContext, simulate, type SimContext } from './simulator';
import { taskParamToConstructionTask, type ArenaCastleDropState, type CastleDropTaskParam } from './strategyArenaCastleDrop';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';
import { unitCost } from './unitCost';
import type {
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
  StrategyEvidenceDisclosureItem,
} from './strategyComparisonTypes';

const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtStone = (n: number) => (Number.isInteger(n) ? `${Math.round(n)}` : fmt1(n));

const FEATURED_SET: ReadonlySet<string> = new Set([
  'Spanish', 'Sicilians', 'Vikings', 'Franks', 'Berbers', 'Romans', 'Celts', 'Gurjaras', 'Bengalis', 'Dravidians', 'Hindustanis', 'Turks',
]);

const SPECIAL_MECH: Readonly<Record<string, string>> = {
  Spanish: '建筑工施工 +30%，典型最快拍堡梯队',
  Sicilians: '起始多 +100 石（共 300 石），城堡施工加速',
  Vikings: '免费手推车与独轮车，长距离跑图更快',
  Franks: '城堡造价折扣，石料压力显著更低',
  Berbers: '村民移速更快，跑图阶段明显缩短',
  Romans: '村民施工与采集均获加成',
  Celts: '攻城锤攻速更快，单台破墙仅 52.0 秒',
  Gurjaras: '装甲战象对建筑伤害加成，破墙仅 51.0 秒',
  Bengalis: '南亚装甲战象体系（无冲车）',
  Dravidians: '南亚装甲战象体系（无冲车）',
  Hindustanis: '南亚装甲战象体系（无冲车）',
};

function unitUsable(core: Core, trees: Trees, civ: string, unitId: number, age: StrategyAge): boolean {
  const u = core.unitById[unitId];
  if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', unitId)) return false;
  return availableUnitAge(civ, unitId, u.age, treeNodeEarliestAge(trees, civ, 'u', unitId)) <= age;
}

function buildingUsable(core: Core, trees: Trees, civ: string, buildingId: number, age: StrategyAge): boolean {
  const b = core.buildingById[buildingId];
  if (!b || !b.civs.includes(civ)) return false;
  return buildingAge(b, civ, trees) <= age;
}

export interface CastleDropStage1Entry {
  readonly civEn: string;
  readonly civZh: string;
  readonly py: string;
  readonly pyi: string;
  readonly hasCastle: boolean;
  readonly stoneCost: number;
  readonly siegeUnitId: 1258 | 1744 | null;
  readonly siegeUnitZh: string;
  readonly breachWallSec: number | null;
}

export interface CastleDropStage1Cache {
  readonly age: StrategyAge;
  readonly ramBaseSec: number;
  readonly elephantBaseSec: number;
  readonly entries: readonly CastleDropStage1Entry[];
}

function singleUnitBreachWall117(
  core: Core,
  trees: Trees,
  civ: string,
  unitId: 1258 | 1744,
  age: StrategyAge,
): number | null {
  const u = core.unitById[unitId];
  const b = core.buildingById[117];
  if (!u || !b) return null;
  const res = calculateSiege(u, b, 1, civ, [], [], { techs: core.techs, trees }, age, age, '');
  return res.verified ? res.gameSeconds : null;
}

/** 阶段一缓存：仅随 (core, trees, age) 变更，预算 56 国石费与单台默认破石墙秒数（零引反直帝）。 */
export function buildCastleDropStage1(core: Core, trees: Trees, age: StrategyAge): CastleDropStage1Cache {
  const castle = core.buildingById[82]!;
  const ramBaseSec = singleUnitBreachWall117(core, trees, '', 1258, age) ?? 65;
  const elephantBaseSec = singleUnitBreachWall117(core, trees, '', 1744, age) ?? 72;

  const entries: CastleDropStage1Entry[] = civs.map((c) => {
    const hasCastle = buildingUsable(core, trees, c.en, 82, age);
    const stoneCost = hasCastle ? (unitCost(castle, c.en, age, []).cost.Stone ?? 650) : 650;
    const hasRam = unitUsable(core, trees, c.en, 1258, age);
    const hasEle = unitUsable(core, trees, c.en, 1744, age);
    const siegeUnitId: 1258 | 1744 | null = hasRam ? 1258 : hasEle ? 1744 : null;
    const siegeUnitZh = siegeUnitId === 1258 ? '攻城锤' : siegeUnitId === 1744 ? '装甲战象' : '无默认攻城';
    const breachWallSec = siegeUnitId !== null
      ? singleUnitBreachWall117(core, trees, c.en, siegeUnitId, age)
      : null;

    return {
      civEn: c.en,
      civZh: c.zh,
      py: c.py ?? '',
      pyi: c.pyi ?? '',
      hasCastle,
      stoneCost,
      siegeUnitId,
      siegeUnitZh,
      breachWallSec,
    };
  });

  return { age, ramBaseSec, elephantBaseSec, entries };
}

/** 与 mapForwardDrop.ts:78-85 逐行同逻辑解析有效施工科技（含维京免费 213/249 与 task=none 保留移速）。 */
function computeEffectiveTotalSec(
  core: Core,
  trees: Trees,
  simCtx: SimContext,
  civ: string,
  age: StrategyAge,
  builders: number,
  rawCt: readonly number[],
  task: CastleDropTaskParam,
  travelDistTiles: number | null,
): { readonly totalSec: number | null; readonly buildSec: number | null; readonly travelSec: number | null } {
  const cCtx = { core, trees };
  const origTask = taskParamToConstructionTask(task);
  const probeConfig: ConstructionConfig = {
    buildingId: 82,
    civ,
    age,
    techs: [],
    builders: String(builders),
    baseline: '1',
    hasTownCenter: true,
    task: origTask,
    walk: '3',
    farm: '0',
  };
  const validIds = new Set(constructionTechs(cCtx, { ...probeConfig, techs: [...rawCt] }).map((t) => t.id));
  const freeMoveIds = origTask === ''
    ? [...freeConstructionTechs(cCtx, { ...probeConfig, task: 'wood' })].filter((id) => id === 213 || id === 249)
    : [];
  const rawFiltered = [...new Set([
    ...rawCt.filter((id) => validIds.has(id) || id === 213 || id === 249),
    ...freeMoveIds,
  ])].sort((a, b) => a - b);
  const effTechSet = effectiveConstructionTechs(cCtx, { ...probeConfig, techs: rawFiltered });
  const effTechs = [...effTechSet].sort((a, b) => a - b);

  const cons = calculateConstruction(cCtx, { ...probeConfig, techs: effTechs });
  const buildSec = cons.target?.seconds ?? null;
  if (travelDistTiles === null || buildSec === null) {
    return { totalSec: buildSec, buildSec, travelSec: null };
  }
  const vil = core.unitById[83]!;
  const vilSpd = simulate(simCtx, vil, civ, age, effTechSet, new Set()).spd;
  const travelSec = vilSpd > 0 ? travelDistTiles / vilSpd : null;
  return {
    totalSec: travelSec !== null ? travelSec + buildSec : buildSec,
    buildSec,
    travelSec,
  };
}

export function readCastleDropTravelDistTiles(
  model: MapPhysicalModel | null,
  from: ArenaCastleDropState['from'],
  tier: ArenaCastleDropState['tier'],
): number | null {
  if (!model) return null;
  const raw: DistanceMetric = from === 'tc' ? model.distances.ownTcToEnemyWallTiles : model.distances.ownGateToEnemyGateTiles;
  if (raw.status !== 'known') return null;
  const r = raw.walkableCompanion?.range ?? raw.range;
  return r[tier];
}

/** 阶段二构建 56 国定量比较表模型（联动 builders / ct / task / travelDistTiles）。 */
export function buildCastleDropComparisonModel(opts: {
  readonly stage1: CastleDropStage1Cache;
  readonly core: Core;
  readonly trees: Trees;
  readonly size: MapMatchSize;
  readonly age: StrategyAge;
  readonly from: ArenaCastleDropState['from'];
  readonly tier: ArenaCastleDropState['tier'];
  readonly builders: number;
  readonly ct: readonly number[];
  readonly task: CastleDropTaskParam;
  readonly travelDistTiles: number | null;
  readonly invalidFields?: readonly StrategyInvalidField[];
  readonly evidenceByCiv: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
}): StrategyCivComparisonModel {
  const { stage1, core, trees, size, age, from, tier, builders, ct, task, travelDistTiles, invalidFields = [], evidenceByCiv } = opts;
  const invalidParams = new Set(invalidFields.map((f) => f.param));
  const buildBad = invalidParams.has('b') || invalidParams.has('from') || invalidParams.has('tier') || invalidParams.has('ct') || invalidParams.has('task') || invalidParams.has('age');
  const breachBad = invalidParams.has('age');
  const buildBadReason = invalidParams.has('b') ? '施工村民待修正'
    : invalidParams.has('age') ? '时代待修正'
      : '施工参数待修正';
  const simCtx = makeSimContext(core.techs, trees);
  const tierZh = tier === 'min' ? '偏近 P10' : tier === 'max' ? '偏远 P90' : '典型 P50';
  const fromZh = from === 'tc' ? '城镇中心' : '己门';

  // 白板对照：同规模、人数、距离与可用施工科技，无文明加成（中国在该工期与石费下无文明加成）。
  const vanilla = !buildBad ? computeEffectiveTotalSec(core, trees, simCtx, 'Chinese', age, builders, ct, task, travelDistTiles) : { totalSec: null, buildSec: null, travelSec: null };
  const baseTotal = buildBad ? null : vanilla.totalSec;
  const baseStone = 650;

  const activeConditionLine = `当前条件：${size} · ${age === 4 ? '帝王' : '城堡'} · ${invalidParams.has('b') ? '村民待修正' : `${builders} 民`} · 从${fromZh}出发（${tierZh}${travelDistTiles !== null ? ` ${fmt2(travelDistTiles)} 格` : ' 缺样本'}）`;
  const axisOrScopeLine = '左列联动施工人数、距离与科技；右列为单台默认攻城器首击破石墙（独立口径，当前方案破墙见上方攻城账）。';

  const baselines = [
    {
      id: 'cd-vanilla',
      label: '白板施工基准',
      conditionSummary: buildBad ? `${buildBadReason} · 城堡石费 ${baseStone} 石` : `${builders} 民 · ${baseStone} 石${baseTotal !== null ? ` · ${fmt2(baseTotal)} 秒` : ''}`,
      valuesByMetric: { buildTotal: baseTotal, stoneCost: baseStone },
      formattedByMetric: { buildTotal: buildBad ? buildBadReason : baseTotal !== null ? `${fmt2(baseTotal)} 秒` : '—', stoneCost: `${baseStone} 石` },
    },
    {
      id: 'cd-ram',
      label: '攻城锤基准（52 国）',
      conditionSummary: `单台首击破石墙 ${fmt1(stage1.ramBaseSec)} 秒`,
      valuesByMetric: { breach: stage1.ramBaseSec },
      formattedByMetric: { breach: `${fmt1(stage1.ramBaseSec)} 秒` },
    },
    {
      id: 'cd-elephant',
      label: '装甲战象基准（4 南亚）',
      conditionSummary: `单台首击破石墙 ${fmt1(stage1.elephantBaseSec)} 秒`,
      valuesByMetric: { breach: stage1.elephantBaseSec },
      formattedByMetric: { breach: `${fmt1(stage1.elephantBaseSec)} 秒` },
    },
  ] as const;

  const rows: StrategyCivComparisonRow[] = stage1.entries.map((entry) => {
    const res = !buildBad && entry.hasCastle
      ? computeEffectiveTotalSec(core, trees, simCtx, entry.civEn, age, builders, ct, task, travelDistTiles)
      : { totalSec: null, buildSec: null, travelSec: null };

    const isEle = entry.siegeUnitId === 1744;
    const isRam = entry.siegeUnitId === 1258;
    const mech = SPECIAL_MECH[entry.civEn] ?? (isEle ? '装甲战象破墙体系' : '标准拍堡与攻城锤');
    const featured = FEATURED_SET.has(entry.civEn);
    const groupKeys: string[] = [];
    if (isEle) groupKeys.push('elephant');
    else if (isRam) groupKeys.push('ram');
    if (entry.stoneCost < 650 || entry.civEn === 'Sicilians') groupKeys.push('stone-edge');

    const buildCell = buildBad
      ? {
          kind: 'na' as const,
          notApplicableReason: buildBadReason,
          ...(entry.hasCastle ? { subNote: `石费 ${fmtStone(entry.stoneCost)} 石` } : {}),
        }
      : entry.hasCastle && res.totalSec !== null
      ? {
          kind: 'numeric' as const,
          primary: {
            key: 'buildTotal',
            rawValue: res.totalSec,
            formattedValue: `${fmt2(res.totalSec)} 秒`,
            unit: '秒',
            decimals: 2 as const,
            direction: 'lower-better' as const,
            baselineId: 'cd-vanilla',
            deltaRaw: baseTotal !== null ? res.totalSec - baseTotal : null,
          },
          secondary: [
            {
              key: 'stoneCost',
              label: '石费',
              rawValue: entry.stoneCost,
              formattedValue: `${fmtStone(entry.stoneCost)} 石`,
              unit: '石',
              decimals: entry.stoneCost % 1 === 0 ? 0 as const : 1 as const,
              direction: 'lower-better' as const,
              baselineId: 'cd-vanilla',
              deltaRaw: entry.stoneCost - baseStone,
            },
          ],
          subNote: res.travelSec !== null && res.buildSec !== null
            ? `跑图 ${fmt2(res.travelSec)} 秒 + 施工 ${fmt2(res.buildSec)} 秒`
            : '仅计施工（缺路程样本）',
        }
      : { kind: 'na' as const, notApplicableReason: '不可建造城堡' };

    const breachBase = isEle ? stage1.elephantBaseSec : stage1.ramBaseSec;
    const breachCell = breachBad
      ? { kind: 'na' as const, notApplicableReason: '时代待修正' }
      : entry.siegeUnitId !== null && entry.breachWallSec !== null
      ? {
          kind: 'numeric' as const,
          primary: {
            key: 'breach',
            rawValue: entry.breachWallSec,
            formattedValue: `${fmt1(entry.breachWallSec)} 秒`,
            unit: '秒',
            decimals: 1 as const,
            direction: 'lower-better' as const,
            baselineId: isEle ? 'cd-elephant' : 'cd-ram',
            deltaRaw: entry.breachWallSec - breachBase,
          },
          subNote: isEle ? '装甲战象体系（独立基准）' : '攻城锤体系',
        }
      : { kind: 'na' as const, notApplicableReason: '无默认破墙攻城单位' };

    const hl = evidenceByCiv.get(entry.civEn) ?? [];
    const fallbackEv: StrategyEvidenceDisclosureItem = {
      id: `cd-cmp:${entry.civEn}`,
      subject: `${entry.civZh}前置拍堡`,
      condition: `${age === 4 ? '帝王' : '城堡'} · ${builders} 民 · ${entry.siegeUnitZh}`,
      dataBasis: `${res.totalSec !== null ? `总耗时 ${fmt2(res.totalSec)} 秒` : '不可建堡'}；城堡石费 ${fmtStone(entry.stoneCost)} 石；单台${entry.siegeUnitZh}破石墙 ${entry.breachWallSec !== null ? `${fmt1(entry.breachWallSec)} 秒` : '不适用'}。`,
      version: 'DE Update 188329',
      sourceLabel: 'DE 188329 施工与攻城数据派生',
      participates: 'calculated',
    };

    const relevanceScore = entry.civEn === 'Spanish' ? 98
      : entry.civEn === 'Vikings' ? 96
      : entry.civEn === 'Sicilians' ? 95
      : entry.civEn === 'Franks' ? 94
      : entry.civEn === 'Gurjaras' ? 92
      : entry.civEn === 'Celts' ? 91
      : featured ? 80 : 10;

    return {
      civEn: entry.civEn,
      civZh: entry.civZh,
      py: entry.py,
      pyi: entry.pyi,
      mechanism: mech,
      featured,
      groupKeys,
      relevanceScore,
      cells: { buildTotal: buildCell, breach: breachCell },
      ...(isEle ? { sideBadges: [{ label: '装甲战象', kind: 'system' as const }] } : {}),
      evidenceItems: hl.length > 0 ? hl : [fallbackEv],
    };
  });

  return {
    title: '换个文明会怎样',
    subtitle: '选行只换己方文明。',
    activeConditionLine,
    axisOrScopeLine,
    baselines,
    columns: [
      { key: 'buildTotal', label: invalidParams.has('b') ? '施工总耗时' : `${builders} 民总耗时`, hint: '用时越短越好 · 跑图 + 施工', primaryKind: 'numeric', direction: 'lower-better', unit: '秒', decimals: 2 },
      { key: 'breach', label: '单台破石墙', hint: '独立口径 · 冲车/战象分基准', primaryKind: 'numeric', direction: 'lower-better', unit: '秒', decimals: 1 },
    ],
    groupFilters: [
      { key: 'stone-edge', label: '石料优势' },
      { key: 'elephant', label: '装甲战象' },
      { key: 'ram', label: '攻城锤' },
    ],
    rows,
    initialVisibleCount: 7,
    ...(buildBad || breachBad
      ? { scopeBanner: { message: '部分条件待修正，受影响比较列已暂停；单台破石墙与石费依据仍保留。', status: 'ready' as const } }
      : {}),
  };
}
