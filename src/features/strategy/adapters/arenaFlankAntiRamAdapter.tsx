/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」懒加载纯单方适配器（issue 2725）。
 * 严禁导入 sim2d-runtime；在 footerExtra 内按 UX 顺序渲染 8 组战例与证据/工具脚部，坏参/非就绪态原子撤链。
 */
import { useMemo } from 'react';
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { makeSimContext } from '../../../domain/simulator';
import {
  buildAntiRamWarnings,
  buildTargetFighter,
  computeMapDefenseMetrics,
  createDefaultFlankAntiRamState,
  encodeFlankAntiRamQuery,
  evaluateAntiRamCombat,
  FLANK_ANTI_RAM_OWN_QUERY_KEYS,
  normalizeFlankAntiRamAge,
  parseFlankAntiRamQuery,
  patchFlankAntiRamAge,
  resolveCivAntiRamRole,
  resolveTargetSpec,
  type FlankAntiRamState,
} from '../../../domain/strategyArenaFlankAntiRam';
import { buildFlankAntiRamComparisonModel } from '../../../domain/strategyArenaFlankAntiRamComparison';
import {
  computeAntiRamProductionLedger,
  computeFirstCastleStoneLedger,
  computeImperialResearchLedger,
} from '../../../domain/strategyArenaFlankAntiRamEco';
import {
  buildStrategyDuelLink,
  buildStrategyFormationsLink,
  buildStrategyMapsLink,
  buildStrategyProductionMultiLink,
  buildStrategySiegeLink,
} from '../../../domain/strategyDeepLinks';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { fmt1, fmt2, groupEvidenceByCiv } from '../strategyFormatHelpers';
import { formatStrategySourceSummaryLine } from '../strategyPageHelpers';
import { StrategyCivComparisonTable } from '../components/StrategyCivComparisonTable';
import { StrategyEvidenceFooter } from '../components/StrategyEvidenceFooter';
import { StrategyFlankAntiRamControls } from '../components/StrategyFlankAntiRamControls';
import { StrategyFlankAntiRamDuelCases } from '../components/StrategyFlankAntiRamDuelCases';
import { StrategyFlankAntiRamResults } from '../components/StrategyFlankAntiRamResults';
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
import '../strategy-arena-flank-anti-ram.css';

function computeSnapshot(
  state: FlankAntiRamState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
) {
  const { core, trees, model } = deps;
  const age = normalizeFlankAntiRamAge(shared.age);
  const simCtx = makeSimContext(core.techs, trees);
  const role = resolveCivAntiRamRole(core, trees, shared.civ, age);
  const targetSpec = resolveTargetSpec(state.tgt, age);
  const targetFighter = buildTargetFighter(simCtx, core, targetSpec);
  const combat = evaluateAntiRamCombat(simCtx, core, shared.civ, age, role.combatUnitId, role.trainUnitId, targetFighter);
  const prod = computeAntiRamProductionLedger(core, trees, shared.civ, age, role.trainUnitId, role.buildingId, state.bld);
  const stone = computeFirstCastleStoneLedger(core, trees, shared.civ, role.buildingId);
  const research = computeImperialResearchLedger(core, trees, shared.civ);
  const defense = computeMapDefenseMetrics(core, trees, model, shared.size, state.dtier, age);
  const warnings = buildAntiRamWarnings({ core, ctx: simCtx, civ: shared.civ, age, role, combat, targetSpec, targetFighter });
  return { age, role, targetSpec, targetFighter, combat, prod, stone, research, defense, warnings };
}

function buildRenderModel(
  state: FlankAntiRamState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ } = shared;
  const rt = getStrategyAdapterRuntimeCtx();
  const topicContent = getTopicContent('arena', 'flank-anti-ram')!;
  const invalidFields = rt.invalidFields ?? [];
  const hasInvalid = invalidFields.length > 0;
  const modelNotReady = deps.modelStatus !== 'ready';
  const linksBlocked = hasInvalid || modelNotReady;
  const snap = computeSnapshot(state, shared, deps);
  const selfZh = civByEn(civ)?.zh ?? civ;

  const rWall = snap.defense.enemyWallRange;
  const card1: StrategyPhysicalCardItem = {
    id: 'far-wall-dist',
    label: size === '1v1' ? '己门至敌墙' : '敌我边墙距离',
    valueText: snap.defense.enemyWallTiles !== null ? `${fmt2(snap.defense.enemyWallTiles)} 格` : '—',
    rangeOrCountText: rWall ? `P10–P90：${fmt2(rWall.min)}–${fmt2(rWall.max)} 格` : '读取中',
    metricTag: rWall ? '可通行' : undefined,
  };

  const card2: StrategyPhysicalCardItem = size === '1v1'
    ? {
        id: 'far-solo-push',
        label: '单挑推进参考',
        valueText: snap.defense.soloFullRamSec !== null ? `${fmt2(snap.defense.soloFullRamSec)} 秒` : '—',
        rangeOrCountText: snap.defense.soloEmptyRamSec !== null && snap.defense.soloXbowSec !== null
          ? `空轻冲 ${fmt2(snap.defense.soloEmptyRamSec)} 秒 · 弩手 ${fmt2(snap.defense.soloXbowSec)} 秒`
          : '读取中',
      }
    : {
        id: 'far-reinforce',
        label: '中路骑兵驰援',
        valueText: snap.defense.reinforceFastSec !== null && snap.defense.reinforceSlowSec !== null
          ? `${fmt2(snap.defense.reinforceFastSec)}–${fmt2(snap.defense.reinforceSlowSec)} 秒`
          : '—',
        rangeOrCountText: snap.defense.tcToOwnGateP50 !== null && snap.defense.reinforceRouteTiles !== null
          ? `出门中位 ${fmt2(snap.defense.tcToOwnGateP50)} 格 + 路线 ${fmt2(snap.defense.reinforceRouteTiles)} 格`
          : '地图样本未就绪',
        metricTag: snap.defense.reinforceTotalTiles !== null ? '纯行军' : undefined,
      };

  const card3: StrategyPhysicalCardItem = {
    id: 'far-breach',
    label: '3 车破防窗口',
    valueText: snap.age === 4 ? `${fmt1(snap.defense.impStoneWallSec)} 秒` : `${fmt1(snap.defense.breachFullSec)}–${fmt1(snap.defense.breachEmptySec)} 秒`,
    rangeOrCountText: snap.age === 4
      ? '石墙 10.0 · 垛墙 15.0 · 城堡 25.0 秒'
      : '满驻 15.0 秒 · 空车 20.0 秒',
  };

  const stoneNeedLabel = snap.stone.needStone > 0
    ? `6 农补 ${snap.stone.needStone} 石`
    : '开局石料已够拍堡';
  const stoneEqual = Math.abs(snap.stone.noneSec - snap.stone.stoneMiningSec) < 0.05;
  const stoneRange = stoneEqual ? fmt1(snap.stone.noneSec) : `${fmt1(snap.stone.stoneMiningSec)}–${fmt1(snap.stone.noneSec)}`;
  const card4: StrategyPhysicalCardItem = {
    id: 'far-stone-xbow',
    label: '首堡启动与纯弓缺口',
    valueText: snap.stone.needStone > 0 ? `${stoneRange} 秒` : '0.0 秒',
    rangeOrCountText: `${stoneNeedLabel} · 17 弩拆 3 轻冲 53.55 秒`,
  };

  // 5 条跨工具深链
  const mapsLink = buildStrategyMapsLink('arena', size, 'flank-anti-ram', snap.defense.enemyWallRouteId);
  const siegeLink = buildStrategySiegeLink(
    {
      unit: snap.age === 4 ? 548 : 1258,
      n: 3,
      bldg: 117,
      civ: 'Spanish',
      armor: [],
      techs: snap.age === 4 ? [377] : [],
      bage: snap.age,
      aage: snap.age,
      gar: 6,
    },
    true,
  );
  const prodLink = snap.prod.available
    ? buildStrategyProductionMultiLink(
        core,
        trees,
        civ,
        snap.age,
        [{ unit: snap.role.trainUnitId, building: snap.role.buildingId, count: state.bld }],
        snap.prod.techIds,
        {
          note: `带入 ${state.bld} 座${snap.prod.buildingZh}持续生产 ${core.unitById[snap.role.trainUnitId]?.zh ?? ''}。`,
          ...(civ === 'Saxons' ? { saxonTcCastles: 1 } : {}),
        },
      )
    : { href: null, disabledReason: snap.prod.unavailableReason ?? '当前条件下该单位产线暂不可用。' };
  const duelLink = buildStrategyDuelLink(core, trees, {
    a: { civ, age: snap.age, uid: snap.role.combatUnitId, techs: 'f' },
    b: { civ: snap.targetSpec.civ, age: snap.targetSpec.age, uid: snap.targetSpec.uid, techs: [] },
    note: `单兵静态对照：${snap.combat.unit.zh} 满科对白板${snap.targetSpec.shortLabel}。`,
  });
  const formLink = buildStrategyFormationsLink(civ, snap.age, 0, undefined, rt.formationRoutes);

  const rawToolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料', ...mapsLink },
    { key: 'siege', tool: 'siege', label: '攻城拆建筑', ...siegeLink },
    { key: 'production', tool: 'production', label: '生产与费用', ...prodLink },
    { key: 'duel', tool: 'duel', label: '单位 PK', ...duelLink },
    { key: 'formations', tool: 'formations', label: '阵容推荐', ...formLink },
  ];

  const blockReason = hasInvalid
    ? '请先修正或重置无效条件。'
    : deps.modelStatus === 'error'
      ? '竞技场的地图数据加载失败。已保留当前条件，请重试。'
      : '正在读取地图资料…';

  const gatedToolLinks: readonly StrategyToolLinkItem[] = linksBlocked
    ? rawToolLinks.map((l) => ({ ...l, href: null, disabledReason: blockReason }))
    : rawToolLinks;

  const duelDisabledReason = hasInvalid
    ? '当前条件无法复跑。'
    : deps.modelStatus === 'error'
      ? '竞技场的地图数据加载失败。已保留当前条件，请重试。'
      : modelNotReady
        ? '正在读取地图资料…'
        : undefined;

  const sourceSummaryLine = formatStrategySourceSummaryLine(model);
  const ageZh = snap.age === 4 ? '帝王' : '城堡';
  const conditionSummary = `${selfZh} · ${ageZh} · ${snap.targetSpec.shortLabel} · ${state.bld} 座${snap.prod.buildingZh}`;

  return {
    physicalCards: [card1, card2, card3, card4],
    physicalSectionTitle: size === '1v1' ? '单挑从己门推进要多久？' : '墙有多远，援军要走多久？',
    sampleMetaLine: model ? `${size === '1v1' ? '单挑' : size} · 32 局排位实测 · 可通行分位` : '正在读取地图资料…',
    sampleLimitsLines: [
      '每档 32 局排位录像可通行 BFS 分位；P10 至 P90 为分位区间，不作极值。',
      '中路驰援时间含出门段动态中位数与可通行边路距离，仅计纯行军，未计侦察、反应与集合时间。',
      '3 车破石墙按首击从零齐撞估算，不含行军与维修；17 满科中国弩手拆 3 空轻冲 53.55 秒为独立 2D 样本。',
    ],
    matrixRows56: [],
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks: gatedToolLinks,
    conditionSummary,
    suppressDefaultEvidenceFooter: true,
    footerExtra: (
      <>
        <StrategyFlankAntiRamDuelCases disabled={linksBlocked} disabledReason={duelDisabledReason} />
        <StrategyEvidenceFooter
          sourceSummaryLine={sourceSummaryLine}
          methodologyNotes={topicContent.methodologyNotes ?? []}
          boundaries={topicContent.boundaries}
          toolLinks={gatedToolLinks}
        />
      </>
    ),
    firstErrorFieldId: invalidFields.find((f) => f.fieldId)?.fieldId ?? null,
    statusAnnouncement: '',
    copyDisabled: linksBlocked,
  };
}

function ControlsSlot({ shared, state, deps, invalidFields, onChangeShared, onPatchQuery, onChangeState }: StrategyTopicSlotProps<FlankAntiRamState>) {
  const age = normalizeFlankAntiRamAge(shared.age);
  const role = resolveCivAntiRamRole(deps.core, deps.trees, shared.civ, age);
  return (
    <StrategyFlankAntiRamControls
      civ={shared.civ}
      age={age}
      buildingId={role.buildingId}
      state={state}
      invalidFields={invalidFields}
      onChangeShared={onChangeShared}
      onPatchQuery={onPatchQuery}
      onChangeState={onChangeState}
    />
  );
}

function ResultsSlot({ shared, state, deps, invalidFields }: StrategyTopicSlotProps<FlankAntiRamState>) {
  const invalidParams = new Set(invalidFields.map((f) => f.param));
  const snap = computeSnapshot(state, shared, deps);
  const civZh = civByEn(shared.civ)?.zh ?? shared.civ;
  return (
    <StrategyFlankAntiRamResults
      civ={shared.civ}
      civZh={civZh}
      age={snap.age}
      role={snap.role}
      targetSpec={snap.targetSpec}
      combat={snap.combat}
      prod={snap.prod}
      stone={snap.stone}
      research={snap.research}
      defense={snap.defense}
      warnings={snap.warnings}
      invalidParams={invalidParams}
    />
  );
}

function ComparisonSlot({
  shared, state, deps, invalidFields, onAssignCiv, onBackToWorkbench,
}: StrategyTopicCivComparisonSlotProps<FlankAntiRamState>) {
  const age = normalizeFlankAntiRamAge(shared.age);
  const invalidKey = invalidFields.map((f) => f.param).sort().join(',');

  const evidenceByCiv = useMemo(() => {
    const topicContent = getTopicContent('arena', 'flank-anti-ram')!;
    return groupEvidenceByCiv(topicContent.highlights, deps.core, deps.trees, age);
  }, [deps.core, deps.trees, age]);

  const model = useMemo(
    () =>
      buildFlankAntiRamComparisonModel({
        state,
        age,
        core: deps.core,
        trees: deps.trees,
        invalidFields,
        evidenceByCiv,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deps.core, deps.trees, age, state.tgt, invalidKey, evidenceByCiv],
  );

  return (
    <div className="st-far-cmp-wrap">
      <StrategyCivComparisonTable
        model={model}
        selfCiv={shared.civ}
        onAssignCiv={onAssignCiv}
        onBackToWorkbench={onBackToWorkbench}
      />
    </div>
  );
}

export const arenaFlankAntiRamAdapter: StrategyTopicAdapter<FlankAntiRamState> = {
  mapId: 'arena',
  topicSlug: 'flank-anti-ram',
  requiresRelicData: false,
  supportedAges: [3, 4],
  defaultAge: 3,
  defaultCiv: 'Bengalis',
  ownQueryKeys: FLANK_ANTI_RAM_OWN_QUERY_KEYS,
  createDefaultState(_size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    return createDefaultFlankAntiRamState(normalizeFlankAntiRamAge(shared.age));
  },
  parseQuery(sp: URLSearchParams, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    return parseFlankAntiRamQuery(sp, normalizeFlankAntiRamAge(shared.age));
  },
  encodeQuery(state: FlankAntiRamState, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    return encodeFlankAntiRamQuery(state, normalizeFlankAntiRamAge(shared.age));
  },
  onSizeChange(prev: FlankAntiRamState) {
    return prev;
  },
  onCivOrAgeChange(prev: FlankAntiRamState, nextShared: StrategyTopicSharedContext) {
    const nextAge = normalizeFlankAntiRamAge(nextShared.age);
    const rt = getStrategyAdapterRuntimeCtx();
    const prevAge = rt.prevShared ? normalizeFlankAntiRamAge(rt.prevShared.age) : nextAge;
    if (prevAge !== nextAge && prev.tgt !== 'elephant') {
      const prevDef = prevAge === 4 ? 'ram-imp' : 'ram-castle';
      if (prev.tgt === prevDef) {
        return { state: { ...prev, tgt: nextAge === 4 ? 'ram-imp' : 'ram-castle' }, removedLabels: [] };
      }
    }
    return { state: prev, removedLabels: [] };
  },
  patchSharedUrl(currentSp: URLSearchParams, patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'age'>>) {
    let nextSp = new URLSearchParams(currentSp);
    if (patch.civ !== undefined) {
      nextSp.delete('civ');
      nextSp.set('civ', patch.civ);
    }
    if (patch.age !== undefined) {
      const nextAge = normalizeFlankAntiRamAge(patch.age);
      nextSp.delete('age');
      if (nextAge !== 3) nextSp.set('age', String(nextAge));
      nextSp = patchFlankAntiRamAge(nextSp, nextAge).nextSp;
    }
    return { nextSp, removedLabels: [] };
  },
  compute: buildRenderModel,
  renderControls: (props) => <ControlsSlot {...props} />,
  renderResults: (props) => <ResultsSlot {...props} />,
  renderCivComparison: (props) => <ComparisonSlot {...props} />,
};
