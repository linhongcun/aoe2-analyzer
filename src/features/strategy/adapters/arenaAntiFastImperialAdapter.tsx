/** 竞技场第 4 专题「反直帝：塔爆与破墙奇袭」懒加载单文明适配器（issue 2662 / issue 2681）。 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  ANTI_FI_OWN_QUERY_KEYS,
  buildAntiFiConstructionConfig,
  buildAntiFiSiegeConfig,
  computeBreachLedger,
  computeRaidLedger,
  computeTrushLedger,
  createDefaultAntiFiState,
  encodeAntiFiQuery,
  getAntiFiRouteSnapshot,
  getCivStartStone,
  parseAntiFiQuery,
  patchAntiFiCiv,
  patchAntiFiSize,
  resolveAntiFiEffectiveAge,
  type AntiFiState,
} from '../../../domain/strategyArenaAntiFastImperial';
import { buildAntiFiComparisonModel } from '../../../domain/strategyArenaAntiFastImperialComparison';
import {
  buildStrategyConstructionLink,
  buildStrategyMapsLink,
  buildStrategySandboxHref,
  buildStrategySiegeLink,
} from '../../../domain/strategyDeepLinks';
import { buildStrategyHref } from '../../../domain/strategyRoute';
import { fmt0, fmt1, fmt2, groupEvidenceByCiv } from '../strategyFormatHelpers';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyAntiFastImperialControls } from '../components/StrategyAntiFastImperialControls';
import { StrategyAntiFastImperialDuelCases } from '../components/StrategyAntiFastImperialDuelCases';
import { StrategyAntiFastImperialResults } from '../components/StrategyAntiFastImperialResults';
import { StrategyCivComparisonTable } from '../components/StrategyCivComparisonTable';
import type {
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
  StrategyTopicCivComparisonSlotProps,
  StrategyTopicDataDeps,
  StrategyTopicRenderModel,
  StrategyTopicSharedContext,
  StrategyTopicSlotProps,
  StrategyToolLinkItem,
} from '../strategyWorkbenchContract';

function computeAll(
  state: AntiFiState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
  invalidParams: ReadonlySet<string>,
) {
  const { core, trees, model } = deps;
  const { size, civ } = shared;
  const routeInvalid = invalidParams.has('dtier') || invalidParams.has('drole');
  const route = getAntiFiRouteSnapshot(model, size, state.drole, state.dtier, routeInvalid);
  const trush = state.plan === 'trush' ? computeTrushLedger(core, trees, state, civ, route, model) : null;
  const raid = state.plan === 'raid' ? computeRaidLedger(core, trees, state, civ, route.selectedTiles) : null;
  const breach = state.plan === 'breach' ? computeBreachLedger(core, trees, state, civ, route.selectedTiles) : null;
  return { route, trush, raid, breach };
}

function buildRenderModel(
  state: AntiFiState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ } = shared;
  const rt = getStrategyAdapterRuntimeCtx();
  const topicContent = getTopicContent('arena', 'anti-fast-imperial')!;
  const invalidParams = new Set((rt.invalidFields ?? []).map((f) => f.param));
  const calc = computeAll(state, shared, deps, invalidParams);

  const ges = model?.goldExposureStats;
  const fwdPct = ges && ges.totalSpawns > 0 ? (ges.sectorCounts.forward / ges.totalSpawns) * 100 : null;
  const wallExtP50 = model?.enclosureProfile?.frontMainGoldNearestWallExt?.p50 ?? null;
  const w8 = model?.enclosureProfile?.frontGoldWithin8Ratio;
  const insideStone = model?.zones.inside.stone.clusters.reduce((s, c) => s + c.tiles * model.zones.inside.stone.perTileAmount, 0) ?? null;
  const startStone = getCivStartStone(civ);
  const r = calc.route.range;

  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    { id: 'afi-wall', label: '封建石墙', valueText: '1,080 / 1,800', rangeOrCountText: '封建 1,080 HP · 城堡 1,800 HP' },
    {
      id: 'afi-gold-exp',
      label: '主金朝前',
      valueText: fwdPct !== null ? `${fmt1(fwdPct)}%` : '—',
      rangeOrCountText: ges
        ? `${ges.sectorCounts.forward}/${ges.totalSpawns}${wallExtP50 !== null ? ` · 外墙中位 ${fmt2(wallExtP50)} 格` : ''}${w8 && w8.total > 0 ? ` · 8 格内 ${w8.count}/${w8.total}` : ''}`
        : '读取中',
    },
    {
      id: 'afi-route',
      label: calc.route.label,
      valueText: r && calc.route.selectedTiles !== null ? `${fmt2(calc.route.selectedTiles)} 格` : '—',
      rangeOrCountText: r ? `P10–P90：${fmt2(r.min)}–${fmt2(r.max)} 格` : '先侦察再落塔。',
      metricTag: r ? '可通行' : undefined,
    },
    {
      id: 'afi-stone',
      label: '墙内主石与起始石',
      valueText: insideStone !== null ? `${fmt0(insideStone)} + ${startStone}` : '—',
      rangeOrCountText: `当前文明起始 ${startStone} 石 · 主石 ${insideStone !== null ? fmt0(insideStone) : '—'}`,
    },
  ];

  const mapsLink = buildStrategyMapsLink('arena', size, 'anti-fast-imperial', calc.route.routeId);
  const sisterHref = buildStrategyHref({ map: 'arena', topic: 'fast-imperial', size, civ });
  const cCfg = buildAntiFiConstructionConfig(state, civ);
  const cLink = buildStrategyConstructionLink(cCfg.config);
  const sCfg = buildAntiFiSiegeConfig(state, civ, core, trees);
  const sLink = sCfg.config
    ? buildStrategySiegeLink(sCfg.config, true)
    : { href: null, disabledReason: sCfg.disabledReason };
  const selfZh = civByEn(civ)?.zh ?? civ;
  const sbLink = buildStrategySandboxHref({
    mapId: 'arena', civ, size,
    noteOverride: '沙盘仅带入地图与文明，按 1v1 打开，默认不计团队加成。',
  });

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（竞技场）', ...mapsLink },
    { key: 'sister', tool: 'strategy', label: '直帝火药推进（姊妹专题）', href: sisterHref, note: '切换至同图单文明直帝推进对照。' },
    { key: 'construction', tool: 'construction', label: cCfg.label, href: cLink.href, note: cCfg.note, disabledReason: cLink.disabledReason },
    { key: 'siege', tool: 'siege', label: '攻城复算（通用建筑）', href: sLink.href, note: sCfg.note, disabledReason: sLink.disabledReason },
    { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${selfZh}）` : `沙盘（${selfZh} · 改用 1v1）`, ...sbLink },
  ];

  const planZh = state.plan === 'trush' ? '封建塔爆' : state.plan === 'raid' ? '破墙劫掠' : '快速破墙';
  const conditionSummary = `${selfZh} · ${planZh}`;

  const duelNotReady = deps.modelStatus !== 'ready';
  const duelReason = invalidParams.size > 0
    ? '修正条件后可用。'
    : duelNotReady
      ? (deps.modelStatus === 'error' ? '地图资料加载失败，请在上方重试。' : '正在读取地图资料…')
      : undefined;

  return {
    physicalCards,
    sampleMetaLine: model ? `${size === '1v1' ? '单挑' : size} · 32 局排位实测 · 外墙距含 1 格墙厚` : '正在读取地图样本…',
    sampleLimitsLines: [
      '外墙距已含 1 格石墙厚（中位比内缘净距多 1 格）；隔墙射程评估不重复加厚。',
      '前向主金概率不等于每局必然暴露，未侦察前不可预设封矿。',
      '团战距离按边家与内家可通行路线分列，不混用平均池。',
    ],
    matrixRows56: [],
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
    conditionSummary,
    footerExtra: <StrategyAntiFastImperialDuelCases disabled={invalidParams.size > 0 || duelNotReady} disabledReason={duelReason} />,
    firstErrorFieldId: null,
    statusAnnouncement: '',
    copyDisabled: false,
  };
}

function ControlsSlot({ shared, state, deps, invalidFields, onChangeShared }: StrategyTopicSlotProps<AntiFiState>) {
  return (
    <StrategyAntiFastImperialControls
      core={deps.core}
      trees={deps.trees}
      size={shared.size}
      civ={shared.civ}
      state={state}
      invalidFields={invalidFields}
      onChangeShared={onChangeShared}
    />
  );
}

function ResultsSlot({ shared, state, deps, invalidFields }: StrategyTopicSlotProps<AntiFiState>) {
  const invalidParams = new Set(invalidFields.map((f) => f.param));
  const calc = computeAll(state, shared, deps, invalidParams);
  return (
    <StrategyAntiFastImperialResults
      state={state}
      route={calc.route}
      trush={calc.trush}
      raid={calc.raid}
      breach={calc.breach}
      invalidParams={invalidParams}
    />
  );
}

function AntiFiComparisonSlot({
  shared, state, deps, invalidFields, onAssignCiv, onBackToWorkbench,
}: StrategyTopicCivComparisonSlotProps<AntiFiState>) {
  const [searchParams] = useSearchParams();
  const ruExplicit = searchParams.has('ru');
  const bnExplicit = searchParams.has('bn');
  const invalidKey = invalidFields.map((f) => f.param).sort().join(',');
  const effAge = resolveAntiFiEffectiveAge(state, shared.civ);

  const evidenceByCiv = useMemo(() => {
    const topicContent = getTopicContent('arena', 'anti-fast-imperial')!;
    return groupEvidenceByCiv(topicContent.highlights, deps.core, deps.trees, effAge);
  }, [deps.core, deps.trees, effAge]);

  const model = useMemo(
    () =>
      buildAntiFiComparisonModel({
        state,
        currentCiv: shared.civ,
        core: deps.core,
        trees: deps.trees,
        ruExplicit,
        bnExplicit,
        invalidFields,
        evidenceByCiv,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      deps.core, deps.trees, shared.civ, evidenceByCiv, invalidKey,
      state.plan, state.tb, state.sv, state.sm,
      state.rn, state.bs, state.tca, state.ru, ruExplicit,
      state.btool, state.bn, state.bg, state.bage, bnExplicit,
    ],
  );

  return (
    <StrategyCivComparisonTable
      key={state.plan}
      model={model}
      selfCiv={shared.civ}
      onAssignCiv={onAssignCiv}
      onBackToWorkbench={onBackToWorkbench}
    />
  );
}

export const arenaAntiFastImperialAdapter: StrategyTopicAdapter<AntiFiState> = {
  mapId: 'arena',
  topicSlug: 'anti-fast-imperial',
  requiresRelicData: false,
  supportedAges: [2, 3],
  defaultAge: 3,
  defaultCiv: 'Huns',
  ownQueryKeys: ANTI_FI_OWN_QUERY_KEYS,
  createDefaultState() {
    const rt = getStrategyAdapterRuntimeCtx();
    return createDefaultAntiFiState(rt.core ?? undefined, rt.trees ?? undefined, 'Huns');
  },
  parseQuery(sp: URLSearchParams, size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) {
      return { state: createDefaultAntiFiState(), invalidFields: [], droppedNotices: [] };
    }
    return parseAntiFiQuery(sp, size, rt.core, rt.trees, shared.civ);
  },
  encodeQuery(state: AntiFiState, size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    return encodeAntiFiQuery(state, size, shared.civ);
  },
  onSizeChange(prev: AntiFiState, nextSize: MapMatchSize) {
    return nextSize === '3v3' || nextSize === '4v4' ? prev : { ...prev, drole: 'flank' };
  },
  onCivOrAgeChange(prev: AntiFiState, nextShared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps) {
    const fakeSp = new URLSearchParams();
    fakeSp.set('civ', nextShared.civ);
    for (const [k, v] of Object.entries(encodeAntiFiQuery(prev, nextShared.size, nextShared.civ))) {
      if (v !== undefined) fakeSp.set(k, v);
    }
    const { nextSp, removedLabels } = patchAntiFiCiv(fakeSp, nextShared.civ, deps.core, deps.trees);
    const parsed = parseAntiFiQuery(nextSp, nextShared.size, deps.core, deps.trees, nextShared.civ);
    return { state: parsed.state, removedLabels };
  },
  patchSharedUrl(currentSp: URLSearchParams, patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'age'>>, deps: StrategyTopicDataDeps) {
    if (patch.civ !== undefined) return patchAntiFiCiv(currentSp, patch.civ, deps.core, deps.trees);
    return { nextSp: new URLSearchParams(currentSp), removedLabels: [] };
  },
  patchSizeUrl(currentSp: URLSearchParams, nextSize: MapMatchSize) {
    return patchAntiFiSize(currentSp, nextSize);
  },
  compute: buildRenderModel,
  renderControls: (props) => <ControlsSlot {...props} />,
  renderResults: (props) => <ResultsSlot {...props} />,
  renderCivComparison: (props) => <AntiFiComparisonSlot {...props} />,
};
