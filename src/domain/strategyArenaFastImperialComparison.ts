/** 竞技场直帝专题 56 国定量比较表构建器（issue 2681，固定 post=5 独立求值 + 项级中性耗金）。 */
import { civs, type Core } from '../data';
import type { MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import {
  buildingAdjustedCost,
  computeAgeUpLedger,
  computeChemAndGoldLedger,
  computePrereqWoodLedger,
  computeTimelineAndProduction,
  getArenaGoldSources,
  getArenaRouteSnapshot,
  getFastImperialAccess,
  type FastImperialState,
} from './strategyArenaFastImperial';
import { computeWallGoldLedger } from './strategyArenaFastImperialEco';
import type { StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';
import type {
  StrategyCivComparisonBadge,
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
  StrategyEvidenceDisclosureItem,
} from './strategyComparisonTypes';

const fmt0 = (n: number) => Math.round(n).toLocaleString('zh-CN');
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const FEATURED_SET: ReadonlySet<string> = new Set([
  'Turks', 'Bohemians', 'Malians', 'Portuguese', 'Italians', 'Burgundians', 'Spanish', 'Hindustanis', 'Khmer', 'Ethiopians', 'Dravidians', 'Persians',
]);

export function buildFastImperialComparisonModel(opts: {
  readonly state: FastImperialState;
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly size: MapMatchSize;
  /** 波希米亚有效预攒（当前为波希米亚取 state.pre，其他文明按切入默认 true 评估）。 */
  readonly effectiveBohemiansPre: boolean;
  readonly invalidFields?: readonly StrategyInvalidField[];
  readonly evidenceByCiv: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
}): StrategyCivComparisonModel {
  const { state, core, trees, model, size, effectiveBohemiansPre, invalidFields = [], evidenceByCiv } = opts;
  const invalidParams = new Set(invalidFields.map((f) => f.param));
  const routeBad = invalidParams.has('dtier') || invalidParams.has('drole') || invalidParams.has('size');
  const spent5Bad = invalidParams.has('ar') || invalidParams.has('sw') || invalidParams.has('pre');
  const spent5Reason = invalidParams.has('ar') ? '靶场数待修正'
    : invalidParams.has('sw') ? '攻城厂数待修正'
      : '预攒参数待修正';
  const goldSources = getArenaGoldSources(model);
  const bbcSpeed = core.unitById[36]?.spd ?? 0.7;
  const route = getArenaRouteSnapshot(model, size, state.drole, state.dtier, bbcSpeed, routeBad);

  // 固定 post=5 独立求值「前 5 分耗金」（不随用户改 post 重算，但随 effectiveBohemiansPre 实时同步）
  const makeEvalState = (civEn: string): FastImperialState => ({
    ...state,
    post: 5,
    pre: civEn === 'Bohemians' ? effectiveBohemiansPre : false,
  });

  // 通用无火药特惠白板对照：标准 3,300 资 / 1,275 木 / 化学 100s / 首炮到墙秒数。
  const vanillaPrereqWood = 1275;
  const vanillaAgeTotal = 3300;
  const vanillaBbcCycle = core.unitById[36]?.tt ?? 56;
  const vanillaChemWait = 100;
  const vanillaArriveDelta = route.marchSec !== null ? vanillaChemWait + vanillaBbcCycle + route.marchSec : null;

  const activeConditionLine = `当前条件：${size} · 帝王 · ${invalidParams.has('ar') ? '靶场待修正' : `${state.ar} 靶场`} / ${invalidParams.has('sw') ? '攻城厂待修正' : `${state.sw} 攻城厂`} · ${route.label}${routeBad ? '（待修正）' : route.selectedTiles !== null ? `（${fmt2(route.selectedTiles)} 格）` : ''}`;
  const axisOrScopeLine = '左列为抵帝至首炮到墙耗时（31 国无手推炮标不适用）；右列为升代总资、前置木税及固定前 5 分耗金（中性，不标红）。';

  const baselines = [
    {
      id: 'fi-vanilla',
      label: '白板基准',
      conditionSummary: `升代 ${fmt0(vanillaAgeTotal)} 资 · 前置 ${fmt0(vanillaPrereqWood)} 木${vanillaArriveDelta !== null ? ` · 首炮抵帝后 ${fmt2(vanillaArriveDelta)} 秒` : ''}`,
      valuesByMetric: { arriveDelta: vanillaArriveDelta, ageUpTotal: vanillaAgeTotal, prereqWood: vanillaPrereqWood },
      formattedByMetric: {
        arriveDelta: vanillaArriveDelta !== null ? `${fmt2(vanillaArriveDelta)} 秒` : '缺样本',
        ageUpTotal: `${fmt0(vanillaAgeTotal)} 资`,
        prereqWood: `${fmt0(vanillaPrereqWood)} 木`,
      },
    },
  ] as const;

  let bbcCount = 0;
  let hcOnlyCount = 0;
  let dualNoneCount = 0;

  const rows: StrategyCivComparisonRow[] = civs.map((c) => {
    const evalState = makeEvalState(c.en);
    const access = getFastImperialAccess(core, trees, c.en);
    const ageUp = computeAgeUpLedger(c.en);
    const prereq = computePrereqWoodLedger(c.en, core, trees);
    const chem = computeChemAndGoldLedger(c.en, core, trees, ageUp);
    const timeline = computeTimelineAndProduction(evalState, c.en, core, trees, ageUp, chem, route, access, {
      timeValid: true, arValid: true, swValid: true, postValid: true, preValid: true, seValid: true, gartValid: true,
    });
    const wallGold = computeWallGoldLedger(c.en, core, evalState, ageUp, chem, timeline, access, goldSources, {
      armyValid: true, arValid: true, swValid: true,
    });

    if (access.hasBbc) bbcCount += 1;
    else if (access.hasHc) hcOnlyCount += 1;
    else dualNoneCount += 1;

    const ageUpTotal = ageUp.totalFood + ageUp.totalGold;
    const arriveDelta = access.hasBbc ? timeline.totalPrepAndMarchSec : null;
    const spent5 = wallGold.totalUsedGold;

    const groupKeys: string[] = [];
    if (access.hasHc && access.hasBbc) groupKeys.push('both');
    else if (access.hasBbc) groupKeys.push('bbc-only');
    else if (access.hasHc) groupKeys.push('hc-only');
    else groupKeys.push('none');

    const sideBadges: StrategyCivComparisonBadge[] = [];
    if (!access.hasHc) {
      sideBadges.push({ label: '不适用（无火枪手）', kind: 'neutral' });
    }
    if (c.en === 'Turks') sideBadges.push({ label: '火炮术 +2 格', kind: 'unlock' });
    if (c.en === 'Bohemians') sideBadges.push({ label: effectiveBohemiansPre ? '含预攒火枪' : '关闭预攒', kind: 'neutral' });

    const mechParts: string[] = [];
    if (access.hasHc && access.hasBbc) mechParts.push('双火药完备');
    else if (access.hasBbc) mechParts.push('仅手推炮');
    else if (access.hasHc) mechParts.push('仅火枪手');
    else mechParts.push('无火枪与手推炮');
    if (access.hasHc || access.hasBbc) {
      mechParts.push(chem.isFree ? '免化学 0 秒' : chem.unlockAge <= 3 ? '城堡可先研化学' : `等化学 ${Math.round(chem.waitAfterImpSec)} 秒`);
    }
    if (c.en === 'Turks') mechParts.push('若补修道院前置 1,250 木');
    if (c.en === 'Khmer') mechParts.push('免建筑前置');
    if (prereq.buildingIds.includes(1734)) mechParts.push('大庄园代磨坊');
    else if (prereq.buildingIds.includes(1808)) {
      const mFood = Math.round(buildingAdjustedCost(c.en, 1808, 'Food'));
      mechParts.push(`骡车替伐木场省 ${fmt0(prereq.savedWood)} 木${mFood > 0 ? `（另耗 ${fmt0(mFood)} 食）` : ''}`);
    } else if (prereq.disclosure?.startsWith('开局免费骡车')) {
      mechParts.push(`开局免费骡车折抵前置省 ${fmt0(prereq.savedWood)} 木`);
    }
    const mech = mechParts.join(' · ');

    const arriveCell = routeBad
      ? { kind: 'na' as const, notApplicableReason: '距离或位置待修正' }
      : access.hasBbc && arriveDelta !== null
      ? {
          kind: 'numeric' as const,
          primary: {
            key: 'arriveDelta',
            rawValue: arriveDelta,
            formattedValue: `${fmt2(arriveDelta)} 秒`,
            unit: '秒',
            decimals: 2 as const,
            direction: 'lower-better' as const,
            baselineId: 'fi-vanilla',
            deltaRaw: vanillaArriveDelta !== null ? arriveDelta - vanillaArriveDelta : null,
          },
          subNote: `训练 ${timeline.bbcCycleSec?.toFixed(1) ?? '—'} 秒 + 行军 ${route.marchSec?.toFixed(1) ?? '—'} 秒`,
        }
      : {
          kind: 'na' as const,
          notApplicableReason: !access.hasBbc ? '无手推炮' : route.status === 'loading' ? '正在读取地图样本' : '缺少路程样本',
        };

    const econSecondary = [
      {
        key: 'prereqWood',
        label: '前置木税',
        rawValue: prereq.effectiveWood,
        formattedValue: `${fmt0(prereq.effectiveWood)} 木`,
        unit: '木',
        decimals: 0 as const,
        direction: 'lower-better' as const,
        baselineId: 'fi-vanilla',
        deltaRaw: prereq.effectiveWood - vanillaPrereqWood,
      },
      ...(!spent5Bad && spent5 !== null
        ? [{
            key: 'spent5Min',
            label: '前 5 分耗金',
            rawValue: spent5,
            formattedValue: `${fmt0(spent5)} 金`,
            unit: '金',
            decimals: 0 as const,
            direction: 'neutral' as const,
            baselineId: null,
            deltaRaw: null,
            neutral: true,
            neutralReason: '出兵越早，前期用金越多。',
          }]
        : []),
    ];

    const econSubParts: string[] = [];
    if (c.en === 'Khmer') econSubParts.push('靶场 87 + 大学 209（最小前置）');
    if (spent5Bad) econSubParts.push(`前 5 分耗金：${spent5Reason}`);

    const econCell = {
      kind: 'numeric' as const,
      primary: {
        key: 'ageUpTotal',
        rawValue: ageUpTotal,
        formattedValue: `${fmt0(ageUpTotal)} 资`,
        unit: '资',
        decimals: 0 as const,
        direction: 'lower-better' as const,
        baselineId: 'fi-vanilla',
        deltaRaw: ageUpTotal - vanillaAgeTotal,
      },
      secondary: econSecondary,
      ...(econSubParts.length > 0 ? { subNote: econSubParts.join(' · ') } : {}),
    };

    const hl = evidenceByCiv.get(c.en) ?? [];
    const fallbackEv: StrategyEvidenceDisclosureItem = {
      id: `fi-cmp:${c.en}`,
      subject: `${c.zh}直帝推进`,
      condition: `帝王 · ${access.hasHc ? '有火枪' : '无火枪'} / ${access.hasBbc ? '有手推炮' : '无手推炮'}`,
      dataBasis: `升代总资 ${fmt0(ageUpTotal)}；前置木税 ${fmt0(prereq.effectiveWood)} 木；${arriveDelta !== null ? `抵帝至首炮到墙 ${fmt2(arriveDelta)} 秒` : '无手推炮到墙时刻'}；前 5 分用金 ${spent5 !== null ? `${fmt0(spent5)} 金` : '—'}。`,
      version: 'DE Update 188329',
      sourceLabel: 'DE 188329 科技树与升代数据派生',
      participates: access.hasBbc ? 'calculated' : 'reference-only',
      ...(!access.hasBbc ? { uncalculatedReason: '无手推炮，不推算到墙时刻。' } : {}),
    };

    const relevanceScore = c.en === 'Turks' ? 99
      : c.en === 'Bohemians' ? 98
      : c.en === 'Malians' ? 95
      : c.en === 'Portuguese' ? 94
      : c.en === 'Italians' ? 93
      : c.en === 'Khmer' ? 92
      : FEATURED_SET.has(c.en) ? 80
      : access.hasBbc ? 40 : access.hasHc ? 20 : 5;

    return {
      civEn: c.en,
      civZh: c.zh,
      py: c.py,
      pyi: c.pyi,
      mechanism: mech,
      featured: FEATURED_SET.has(c.en),
      groupKeys,
      relevanceScore,
      cells: { arriveDelta: arriveCell, econ: econCell },
      ...(sideBadges.length > 0 ? { sideBadges } : {}),
      evidenceItems: hl.length > 0 ? hl : [fallbackEv],
    };
  });

  return {
    title: '换个文明会怎样',
    subtitle: '选行只换己方文明。',
    activeConditionLine,
    axisOrScopeLine: `${axisOrScopeLine}（有炮 ${bbcCount} 国 · 仅火枪 ${hcOnlyCount} 国 · 双无 ${dualNoneCount} 国）`,
    baselines,
    columns: [
      { key: 'arriveDelta', label: '抵帝至首炮到墙', hint: '用时越短越好 · 31 国无炮', primaryKind: 'numeric', direction: 'lower-better', unit: '秒', decimals: 2 },
      { key: 'econ', label: '升代总资 / 木税', hint: '投入越少越好 · 耗金中性', primaryKind: 'numeric', direction: 'lower-better', unit: '资', decimals: 0 },
    ],
    groupFilters: [
      { key: 'both', label: '双火药' },
      { key: 'bbc-only', label: '仅手推炮' },
      { key: 'hc-only', label: '仅火枪' },
      { key: 'none', label: '无火药' },
    ],
    rows,
    initialVisibleCount: 7,
    ...(routeBad || spent5Bad
      ? { scopeBanner: { message: '部分条件待修正，受影响比较项已暂停；升代总资与前置木税仍保留。', status: 'ready' as const } }
      : {}),
  };
}
