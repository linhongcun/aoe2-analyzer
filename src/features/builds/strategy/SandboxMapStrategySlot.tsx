/**
 * 沙盘地图策略 Tier 1 懒加载宿主（issue 1989）。
 * 严守三层隔离：折叠态仅深层导入 mapAnalysisTravel/mapModel/buildHarassment，零 trees.json、
 * 零 mapAnalysis barrel、零 relicIncome 与零竞技场/阿拉伯重分包；展开态通过 useLazyResource 门控
 * trees 就绪后按 enclosedKind 二选一挂载 Tier 2 懒包面板。
 */
import { lazy, Suspense, useId, useMemo, useState } from 'react';
import { loadTrees, treesCache, type Core } from '../../../data';
import { extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import type { HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import { BUILD_MAP_TIER_LABELS, isSandboxFullPlanMapModel } from '../../../domain/buildMapEnv';
import { calculateScoutWallReachTime, calculateTravelTime, createMapAnalysisContext } from '../../../domain/mapAnalysisTravel';
import { resolveStartingScoutUnitId } from '../../../domain/mapModel';
import type { DistanceTier, MapHerdPresetId, MapPhysicalModel } from '../../../domain/mapModelTypes';
import type { Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { useLazyResource } from '../../../shared/utils/useCoreTrees';
import './sandboxMapStrategy.css';

const LazyArabiaPanel = lazy(() => import('./SandboxArabiaStrategyPanel'));
const LazyArenaPanel = lazy(() => import('./SandboxArenaStrategyPanel'));

/** 仅限折叠摘要实算初始侦察移速，严禁传入任何展开态面板。 */
const EMPTY_TREES: Trees = { b: {}, t: {} };

const fmtSec = (val: number | null | undefined) => (val == null ? '—' : val.toLocaleString('zh-CN', { maximumFractionDigits: 1 }));
const fmtTiles = (val: number | null | undefined) => (val == null ? '—' : val.toLocaleString('zh-CN', { maximumFractionDigits: 2 }));

interface SandboxMapStrategySlotProps {
  readonly model: MapPhysicalModel;
  readonly core: Core;
  readonly trees?: Trees | null;
  readonly civ: string;
  readonly tier: DistanceTier;
  readonly herd?: MapHerdPresetId;
  readonly planTargetAge: 2 | 3 | 4;
  readonly startingScoutCount?: number;
  readonly suppressAlert?: boolean;
  readonly hasInvalidHarassment?: boolean;
  readonly harassmentEvents?: readonly HarassmentEvent[];
  readonly onAddGoldRelocate?: () => void;
  readonly onRevealHarassment?: () => void;
}

export default function SandboxMapStrategySlot({
  model,
  core,
  trees = null,
  civ,
  tier,
  herd = 'sheep',
  planTargetAge,
  startingScoutCount,
  suppressAlert = false,
  hasInvalidHarassment = false,
  harassmentEvents = [],
  onAddGoldRelocate,
  onRevealHarassment,
}: SandboxMapStrategySlotProps) {
  const uid = useId().replace(/:/g, '');
  const headingId = `sbx-ms-head-${uid}`;
  const panelId = `sbx-ms-panel-${uid}`;
  const [expanded, setExpanded] = useState(false);
  const [ageState, setAgeState] = useState<{ plan: 2 | 3 | 4; override: 2 | 3 | 4 | null }>({
    plan: planTargetAge,
    override: null,
  });
  if (ageState.plan !== planTargetAge) {
    setAgeState({ plan: planTargetAge, override: null });
  }
  const activeAge = ageState.override ?? planTargetAge;
  const isAgeOverridden = ageState.override !== null;
  const isOpen = model.topology.enclosedKind === 'open';
  const isGeneric = civ === 'Generic' || civ === '';
  const tierLabel = BUILD_MAP_TIER_LABELS[tier];

  const treesRes = useLazyResource(treesCache, loadTrees, expanded && !trees);
  const resolvedTrees: Trees | null = trees ?? treesRes.data;

  const isSupported = isSandboxFullPlanMapModel(model);
  const summary = useMemo(() => {
    if (!isSupported) return null;
    const analysisCtx = createMapAnalysisContext(core, EMPTY_TREES);
    const scoutId = resolveStartingScoutUnitId(civ, core) ?? 448;
    const scoutName = core.unitById[scoutId]?.zh ?? '斥候骑兵';
    if (isOpen) {
      const tcMetric = model.distances.ownTcToEnemyTcTiles;
      const tcTiles = tcMetric?.status === 'known' ? tcMetric.range[tier] : null;
      const scoutTravel =
        tcMetric && tcMetric.status === 'known'
          ? calculateTravelTime(analysisCtx, { mode: 'one_way', outbound: { unitId: scoutId, civ, age: activeAge, distance: tcMetric } })
          : null;
      const goldDefaults = extractMapGoldRelocateDefaults(model, tier);
      const relocMetric = model.distances.mainGoldToSecondaryGoldTiles;
      const relocTiles = goldDefaults?.relocateWalkTiles ?? (relocMetric?.status === 'known' ? relocMetric.range[tier] : null);
      return {
        kind: 'arabia' as const,
        tcTiles,
        scoutName,
        scoutSec: scoutTravel?.gameSeconds?.[tier] ?? null,
        relocTiles,
      };
    }
    const wallMetric = model.distances.ownGateToEnemyGateTiles;
    const wallTiles = wallMetric.status === 'known' ? wallMetric.range[tier] : null;
    const scoutWall = calculateScoutWallReachTime(analysisCtx, model, { civ, age: activeAge });
    return {
      kind: 'arena' as const,
      wallTiles,
      scoutName,
      scoutWallSec: scoutWall.travel.gameSeconds?.[tier] ?? null,
    };
  }, [core, civ, isOpen, isSupported, model, tier, activeAge]);

  if (!isSupported || !summary) return null;

  return (
    <section
      className={`ds-card sbx-ms-shell${expanded ? ' is-open' : ''}`}
      data-testid="sandbox-map-strategy"
      data-map-strategy-kind={isOpen ? 'arabia' : 'arena'}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className="sr-only">
        {isOpen ? `${model.name} 1v1 行军窗口与转矿策略参照` : `${model.name} 1v1 隔墙射程与攻防推演`}
      </h2>

      <button
        type="button"
        className="sbx-ms-toggle"
        data-testid="sbx-ms-toggle"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span className="sbx-ms-toggle-main">
          <Icon name={isOpen ? 'footprints' : 'compass'} className="ic sbx-ms-toggle-ico" />
          <span className="sbx-ms-toggle-title">{isOpen ? '阿拉伯半岛 1v1 策略参照' : '竞技场 1v1 攻防与策略推演'}</span>
          <span className="sbx-ms-pill nw">
            <span className="num nw">1v1</span> · {tierLabel}档
          </span>
          {isGeneric && <span className="sbx-ms-pill is-neutral nw">通用基线</span>}
        </span>

        <span className="sbx-ms-toggle-metrics" data-testid="sbx-ms-summary">
          {summary.kind === 'arabia' ? (
            <>
              <span>
                双 TC <strong className="num nw">{fmtTiles(summary.tcTiles)} 格</strong>
              </span>
              <span aria-hidden="true"> · </span>
              <span>
                {summary.scoutName}直驱 <strong className="num nw">{fmtSec(summary.scoutSec)} 秒</strong>
              </span>
              <span aria-hidden="true"> · </span>
              <span className="sbx-ms-inline-arrow">
                主金
                <Icon name="arrow-right" className="ic sbx-ms-mini-ic" />
                备金 <strong className="num nw">{fmtTiles(summary.relocTiles)} 格</strong>
              </span>
            </>
          ) : (
            <>
              <span>
                侦察摸墙 <strong className="num nw">{fmtSec(summary.scoutWallSec)} 秒</strong>（<span className="num nw">{fmtTiles(summary.wallTiles)} 格</span>
                ）
              </span>
              <span aria-hidden="true"> · </span>
              <span>隔墙射程 · 拍堡 / 破墙 / 圣物 / 切树</span>
            </>
          )}
        </span>

        <span className="sbx-ms-toggle-cta nw">
          <span>{expanded ? '收起' : '展开推演'}</span>
          <Icon name={expanded ? 'chevron-up' : 'chevron-down'} />
        </span>
      </button>

      {startingScoutCount === 0 && (
        <p className="sbx-ms-scout-caveat note" data-testid="sbx-ms-zero-scout-note">
          侦察移速参照不代表本次开局实际持有该单位。
        </p>
      )}
      {expanded && (
        <div id={panelId} className="sbx-ms-body">
          {resolvedTrees === null && !treesRes.error && (
            <p className="sbx-ms-status" role="status" data-testid="sbx-ms-trees-loading">
              <Icon name="clock" />
              <span>正在加载科技树与{model.name}策略模型…</span>
            </p>
          )}
          {resolvedTrees === null && treesRes.error && (
            <div className="sbx-ms-error" role={suppressAlert ? 'status' : 'alert'} data-testid="sbx-ms-trees-error">
              <Icon name="triangle-alert" />
              <span>科技树数据加载失败，暂无法展开{model.name}策略推演。</span>
              <button type="button" className="sbx-ms-btn" onClick={treesRes.retry}>
                <Icon name="refresh-cw" />
                <span>重试加载</span>
              </button>
            </div>
          )}
          {resolvedTrees !== null && (
            <Suspense
              fallback={
                <p className="sbx-ms-status" role="status">
                  <Icon name="clock" />
                  <span>正在加载{model.name}策略面板…</span>
                </p>
              }
            >
              {isOpen ? (
                <LazyArabiaPanel
                  model={model}
                  core={core}
                  trees={resolvedTrees}
                  civ={civ}
                  tier={tier}
                  age={activeAge}
                  planTargetAge={planTargetAge}
                  isAgeOverridden={isAgeOverridden}
                  hasInvalidHarassment={hasInvalidHarassment}
                  harassmentEvents={harassmentEvents}
                  onAgeChange={(next) => setAgeState({ plan: planTargetAge, override: next === planTargetAge ? null : next })}
                  onResetAge={() => setAgeState({ plan: planTargetAge, override: null })}
                  onAddGoldRelocate={onAddGoldRelocate}
                  onRevealHarassment={onRevealHarassment}
                />
              ) : (
                <LazyArenaPanel
                  model={model}
                  core={core}
                  trees={resolvedTrees}
                  civ={civ}
                  tier={tier}
                  herd={herd}
                  age={activeAge}
                  planTargetAge={planTargetAge}
                  isAgeOverridden={isAgeOverridden}
                  suppressAlert={suppressAlert}
                  onAgeChange={(next) => setAgeState({ plan: planTargetAge, override: next === planTargetAge ? null : next })}
                  onResetAge={() => setAgeState({ plan: planTargetAge, override: null })}
                />
              )}
            </Suspense>
          )}
        </div>
      )}
    </section>
  );
}
