import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { civByEn, civs } from '../../data';
import { buildOrders } from '../../data/buildOrders';
import { isWaterDependentBuildOrder, resolveBuildMapEnv, type ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import type { BuildOrder } from '../../domain/buildOrder';
import type { DistanceTier } from '../../domain/mapModelTypes';
import { Breadcrumbs } from '../../shared/ui/layout';
import { CivPicker } from '../../shared/ui/CivPicker';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { Icon } from '../../shared/ui/Icon';
import TimelineLoader from './TimelineLoader';
import { BuildMapEnvBar, type BuildMapNotice } from './BuildMapEnvBar';
import { BuildModeBar, type BuildMode } from './BuildModeBar';
import CustomBuildLoader from './custom/CustomBuildLoader';
import { customCivSummary } from './custom/customCivSummary';
import { countSavedBuilds } from './custom/savedBuildsStore';
import { BuildContext } from './BuildContext';
import { BuildOrderCard } from './BuildOrderCard';
import { readBuildsFocus } from './buildsFocus';
import type { ListMeta } from './listMeta';
import './catalog.css';

type ListMetaModule = typeof import('./listMeta');
type MetaState = { civ: string; envKey: string; map: Record<string, ListMeta> };
const CUSTOM_PARAM_KEYS = ['v', 'age', 'bld', 'tech', 'loom', 'prod', 'ft', 'mkt', 'maint', 'deer', 'ov', 'dist', 'house', 'step'];

let cachedListMetaMod: ListMetaModule | null = null;
let pendingListMetaMod: Promise<ListMetaModule> | null = null;

function loadListMeta(): Promise<ListMetaModule> {
  if (cachedListMetaMod) return Promise.resolve(cachedListMetaMod);
  pendingListMetaMod ??= import('./listMeta')
    .then((mod) => {
      cachedListMetaMod = mod;
      return mod;
    })
    .catch((error: unknown) => {
      pendingListMetaMod = null;
      throw error;
    });
  return pendingListMetaMod;
}

function CountText({ n, suffix }: { n: number; suffix: string }) {
  return (
    <span className="num nw">
      {n} {suffix}
    </span>
  );
}

function BuildCatalog({
  sp,
  setSp,
  mapEnv,
  cleanedMapNotice,
  invalidBo,
  focusId,
  currentInvalid,
  isCustomMode,
}: {
  sp: URLSearchParams;
  setSp: ReturnType<typeof useSearchParams>[1];
  mapEnv: ResolvedBuildMapEnv;
  cleanedMapNotice: string | null;
  invalidBo: boolean;
  focusId: string | null;
  currentInvalid: boolean;
  isCustomMode: boolean;
}) {
  const activeCiv = civByEn(sp.get('civ') ?? '');
  const targetCiv = activeCiv?.en ?? 'Generic';
  const envKey = `${mapEnv.mapId ?? 'generic'}:${mapEnv.tier}`;
  const [compareOpen, setCompareOpen] = useState(false);
  const [savedCount, setSavedCount] = useState(() => countSavedBuilds());
  const activeMode: BuildMode = compareOpen ? 'compare' : isCustomMode ? 'custom' : 'templates';
  const isPlannerWorkspace = activeMode !== 'templates';
  const [listMetaMod, setListMetaMod] = useState<ListMetaModule | null>(cachedListMetaMod);
  const [listMetaError, setListMetaError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [metaState, setMetaState] = useState<MetaState | null>(null);
  const [expandedInfeasibleCiv, setExpandedInfeasibleCiv] = useState<string | null>(null);
  const [latchedUnmodeledNotice, setLatchedUnmodeledNotice] = useState<BuildMapNotice | null>(() =>
    mapEnv.kind === 'unmodeled_known' && mapEnv.notice ? { text: mapEnv.notice, catalogMap: mapEnv.unmodeledCatalogMap } : null,
  );
  const [prevUnmodeledId, setPrevUnmodeledId] = useState<string | null>(() =>
    mapEnv.kind === 'unmodeled_known' ? (mapEnv.unmodeledCatalogMap?.id ?? null) : null,
  );
  const currentUnmodeledId = mapEnv.kind === 'unmodeled_known' ? (mapEnv.unmodeledCatalogMap?.id ?? null) : null;
  if (currentUnmodeledId && currentUnmodeledId !== prevUnmodeledId) {
    setPrevUnmodeledId(currentUnmodeledId);
    if (mapEnv.notice) setLatchedUnmodeledNotice({ text: mapEnv.notice, catalogMap: mapEnv.unmodeledCatalogMap });
  } else if (latchedUnmodeledNotice && (mapEnv.kind === 'modeled' || mapEnv.kind === 'unknown' || Boolean(cleanedMapNotice))) {
    setLatchedUnmodeledNotice(null);
    setPrevUnmodeledId(null);
  }

  useEffect(() => {
    if (listMetaMod || isPlannerWorkspace) return;
    let live = true;
    loadListMeta()
      .then((mod) => {
        if (live) setListMetaMod(mod);
      })
      .catch(() => {
        if (live) setListMetaError(true);
      });
    return () => {
      live = false;
    };
  }, [attempt, listMetaMod, isPlannerWorkspace]);

  const groups = useMemo(
    () => (!isPlannerWorkspace && activeCiv && listMetaMod ? listMetaMod.classifyCatalogForCiv(activeCiv, buildOrders) : null),
    [activeCiv, listMetaMod, isPlannerWorkspace],
  );

  useEffect(() => {
    if (!listMetaMod || listMetaError || isPlannerWorkspace) return;
    let live = true;
    const timer = setTimeout(() => {
      const map = listMetaMod.buildCatalogMeta(buildOrders, targetCiv, { mapId: mapEnv.mapId, tier: mapEnv.tier });
      if (live) setMetaState({ civ: targetCiv, envKey, map });
    }, 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [listMetaMod, listMetaError, targetCiv, envKey, mapEnv.mapId, mapEnv.tier, isPlannerWorkspace]);

  useEffect(() => {
    if (!focusId || currentInvalid || typeof document === 'undefined') return;
    if (!buildOrders.some((b) => b.id === focusId)) return;
    document.getElementById(`bo-${focusId}`)?.scrollIntoView({ block: 'start' });
  }, [focusId, currentInvalid, groups, metaState]);

  const orderPath = (id: string) => {
    const next = new URLSearchParams(sp);
    next.set('bo', id);
    next.delete('step');
    next.delete('view');
    next.delete('mode');
    for (const key of CUSTOM_PARAM_KEYS) next.delete(key);
    return `/builds?${next}`;
  };
  const selectCiv = (en: string) => {
    setLatchedUnmodeledNotice(null);
    setPrevUnmodeledId(null);
    const next = new URLSearchParams(sp);
    if (en) next.set('civ', en);
    else next.delete('civ');
    setSp(next, { replace: true });
  };
  const selectMap = (mapId: string | null) => {
    setLatchedUnmodeledNotice(null);
    setPrevUnmodeledId(null);
    const next = new URLSearchParams(sp);
    if (mapId) next.set('map', mapId);
    else {
      next.delete('map');
      next.delete('tier');
    }
    setSp(next, { replace: true });
  };
  const selectTier = (tier: DistanceTier) => {
    if (!mapEnv.mapId) return;
    const next = new URLSearchParams(sp);
    next.set('map', mapEnv.mapId);
    if (tier === 'typical') next.delete('tier');
    else next.set('tier', tier);
    setSp(next, { replace: true });
  };
  const retry = () => {
    setListMetaError(false);
    setAttempt((n) => n + 1);
  };

  const mapStatusNotice: BuildMapNotice | null =
    mapEnv.kind === 'unmodeled_known' && mapEnv.notice
      ? { text: mapEnv.notice, catalogMap: mapEnv.unmodeledCatalogMap }
      : latchedUnmodeledNotice ??
        (mapEnv.kind === 'unknown' && mapEnv.notice
          ? { text: mapEnv.notice }
          : cleanedMapNotice
            ? { text: cleanedMapNotice }
            : null);

  const metaMap = metaState?.civ === targetCiv && metaState.envKey === envKey ? metaState.map : undefined;
  const showInfeasible = expandedInfeasibleCiv === targetCiv && !!activeCiv;
  const loadingSelected = !!activeCiv && !listMetaMod && !listMetaError;
  const recCount = groups?.recommended.length ?? 0;
  const recLabel = groups?.recommendKind === 'listed' ? '资料标注适用' : '常见开局参考';
  const simSupported = activeCiv && listMetaMod ? listMetaMod.civSimSupported(activeCiv.en) : true;

  const overview = (() => {
    if (isPlannerWorkspace)
      return (
        <div className="bo-civ-summary">
          {customCivSummary(activeCiv).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      );
    if (!activeCiv)
      return (
        <p className="bo-overview is-info">
          <Icon name="info" />
          <span>选定文明后，下方自动按该文明重算到达时间、置顶适配战术，并收起缺少核心兵种的开局。</span>
        </p>
      );
    if (loadingSelected)
      return (
        <p className="bo-overview is-info" role="status">
          <Icon name="info" />
          <span>正在按{activeCiv.zh}整理开局与到达时间…</span>
        </p>
      );
    if (listMetaError) return null;
    if (!groups) return null;
    if (!simSupported)
      return (
        <p className="bo-overview is-warn">
          <Icon name="triangle-alert" />
          <span>{activeCiv.zh}经济加成暂未计入模拟，到达时间暂按通用估算</span>
        </p>
      );
    return (
      <p className="bo-overview is-good">
        <Icon name="check" />
        <span>
          <CountText n={groups.feasible.length} suffix="套可用" />
          {recCount > 0 && (
            <>
              （<CountText n={recCount} suffix={`套${recLabel}已置顶`} />）
            </>
          )}
          {groups.infeasible.length > 0 && (
            <>
              ，<CountText n={groups.infeasible.length} suffix="套因缺核心兵种已折叠" />
            </>
          )}
          {groups.infeasible.length > 0 || recCount === 0 ? ' · ' : '· '}到达时间已按{activeCiv.zh}实算
        </span>
      </p>
    );
  })();

  const cardFor = (
    order: BuildOrder,
    options: {
      recommendation?: 'listed' | 'generic' | null;
      feasible?: boolean;
      missingUnits?: readonly import('../../domain/buildFeasibility').MissingCoreUnit[];
      degraded?: boolean;
    } = {},
  ) => {
    const feasible = options.feasible ?? true;
    const waterConflict = Boolean(mapEnv.model && !mapEnv.model.topology.hasWater && isWaterDependentBuildOrder(order));
    const meta = metaMap?.[order.id];
    return (
      <BuildOrderCard
        key={order.id}
        order={order}
        to={orderPath(order.id)}
        meta={meta}
        timePending={!meta?.time && !waterConflict}
        feasible={feasible}
        missingUnits={options.missingUnits ?? []}
        recommendation={options.recommendation ?? null}
        degraded={options.degraded ?? false}
        waterConflict={waterConflict}
      />
    );
  };
  const renderGrid = (orders: readonly BuildOrder[], recommendation: 'listed' | 'generic' | null = null) => (
    <ul className="bo-catalog-list">{orders.map((order) => cardFor(order, { recommendation }))}</ul>
  );

  const statusPill =
    activeMode === 'compare' ? (
      <>
        收藏对照 · <CountText n={savedCount} suffix="套" />
      </>
    ) : activeMode === 'custom' ? (
      '自定义目标规划'
    ) : !activeCiv ? (
      <>
        通用预览 · <CountText n={buildOrders.length} suffix="套" />
      </>
    ) : loadingSelected ? (
      `${activeCiv.zh} · 正在加载…`
    ) : listMetaError ? (
      `${activeCiv.zh} · 通用步骤预览`
    ) : groups ? (
      <>
        {activeCiv.zh} · <CountText n={groups.feasible.length} suffix="套可用" />
      </>
    ) : (
      `${activeCiv.zh} · 正在加载…`
    );

  const setMode = (mode: BuildMode) => {
    if (mode === 'compare') {
      setCompareOpen(true);
      setSavedCount(countSavedBuilds());
      return;
    }
    setCompareOpen(false);
    const next = new URLSearchParams(sp);
    if (mode === 'custom') {
      next.set('mode', 'custom');
      next.delete('bo');
      next.delete('view');
    } else {
      next.delete('mode');
      for (const key of CUSTOM_PARAM_KEYS) next.delete(key);
    }
    next.delete('step');
    setSp(next, { replace: false });
  };

  return (
    <section className="pane" id="builds">
      <Breadcrumbs />
      <header className="bo-catalog-head">
        <p className="ds-kicker">
          <span className="ds-diamond" aria-hidden="true" />
          <span>BUILD ORDERS</span>
        </p>
        <h1 className="page-heading bo-catalog-title">开局流程</h1>
        <p className="bo-catalog-lede">先选择文明，再挑选经典模板、按目标生成自定义开局，或收藏多套方案并排对照。</p>
      </header>
      {invalidBo && (
        <p className="note" role="status">
          {isCustomMode ? '链接中的开局无效，已为您保留自定义目标规划模式。' : '链接中的开局无效，已显示全部开局。'}
        </p>
      )}

      <section className="bo-step bo-step1" aria-labelledby="bo-step1-title">
        <div className="bo-step-head">
          <span className="bo-step-no is-active">01</span>
          <h2 id="bo-step1-title">选择文明</h2>
          {!activeCiv && (
            <span className="bo-step-side">
              <span className="num nw">{civs.length} 个</span>文明均支持实时经济模拟
            </span>
          )}
        </div>
        <div className="bo-civ-row">
          <div className="bo-civ-picker">
            <CivPicker
              id="bociv"
              label="选择文明"
              none="不指定（按通用预览）"
              emptyText={`搜索或选择文明（全部 ${civs.length} 个）`}
              value={activeCiv?.en ?? ''}
              onChange={selectCiv}
            />
          </div>
          {activeCiv && (
            <div className="bo-civ-actions">
              <Link className="bo-civ-action" to={`/civ/${encodeURIComponent(activeCiv.en)}`}>
                查看{activeCiv.zh}详情
                <Icon name="arrow-right" />
              </Link>
              <button type="button" className="bo-civ-action is-ghost" aria-label="清除当前文明，恢复通用预览" onClick={() => selectCiv('')}>
                <Icon name="x" />
                清除文明
              </button>
            </div>
          )}
        </div>
        {overview}
      </section>

      <BuildMapEnvBar
        env={mapEnv}
        activeCivEn={activeCiv?.en ?? ''}
        statusNotice={mapStatusNotice}
        onSelectMap={selectMap}
        onSelectTier={selectTier}
      />

      {!isPlannerWorkspace && listMetaError && (
        <div className="bo-load-error" role="alert">
          <Icon name="triangle-alert" />
          <span>开局数据加载失败，暂显示全部通用步骤。</span>
          <button type="button" onClick={retry}>
            重试
          </button>
        </div>
      )}

      <section className="bo-step bo-step2" aria-labelledby="bo-step2-title">
        <div className="bo-step-head">
          <span className={`bo-step-no${activeCiv ? ' is-active' : ''}`}>02</span>
          <h2 id="bo-step2-title">选择开局战术</h2>
          <span className="bo-step-pill">{statusPill}</span>
        </div>

        <BuildModeBar mode={activeMode} templateCount={buildOrders.length} savedCount={savedCount} onChange={setMode} />
        {isPlannerWorkspace ? (
          <div id={`bo-panel-${activeMode}`} role="tabpanel" aria-labelledby={`bo-tab-${activeMode}`}>
            <CustomBuildLoader
              activeMode={activeMode === 'compare' ? 'compare' : 'custom'}
              onSwitchToCustom={() => setCompareOpen(false)}
              onSavedCountChange={setSavedCount}
            />
          </div>
        ) : (
          <div id="bo-panel-templates" role="tabpanel" aria-labelledby="bo-tab-templates">
        {loadingSelected ? (
          <p className="note bo-catalog-loading" role="status" data-t="catalog-loading">
            正在按{activeCiv.zh}整理可用开局与到达时间…
          </p>
        ) : listMetaError ? (
          <ul className="bo-catalog-list">{buildOrders.map((order) => cardFor(order, { degraded: true }))}</ul>
        ) : !activeCiv ? (
          renderGrid(buildOrders)
        ) : groups ? (
          <>
            {groups.recommended.length > 0 && (
              <>
                <div className="bo-group-head">
                  <span>{groups.recommendKind === 'listed' ? '适配推荐' : '常见开局参考'}</span>
                  <CountText n={groups.recommended.length} suffix="套" />
                </div>
                {renderGrid(groups.recommended, groups.recommendKind === 'listed' ? 'listed' : 'generic')}
              </>
            )}
            {groups.otherFeasible.length > 0 && (
              <>
                {groups.recommended.length > 0 && (
                  <div className="bo-group-head">
                    <span>其余可执行开局</span>
                    <CountText n={groups.otherFeasible.length} suffix="套" />
                  </div>
                )}
                {renderGrid(groups.otherFeasible)}
              </>
            )}
            {groups.infeasible.length > 0 && (
              <div className="bo-infeasible">
                <button
                  type="button"
                  className="bo-infeasible-toggle"
                  aria-expanded={showInfeasible}
                  aria-controls="bo-infeasible-list"
                  onClick={() => setExpandedInfeasibleCiv(showInfeasible ? null : targetCiv)}
                >
                  <Icon name="circle-alert" />
                  <span className="bo-infeasible-title">
                    不适用{activeCiv.zh}（<CountText n={groups.infeasible.length} suffix="套" />）
                  </span>
                  <span className="bo-infeasible-sub">缺少核心兵种</span>
                  <span className="bo-infeasible-action">
                    {showInfeasible ? '收起' : '展开查看'}
                    <Icon name={showInfeasible ? 'chevron-up' : 'chevron-down'} />
                  </span>
                </button>
                {showInfeasible && (
                  <ul className="bo-catalog-list bo-infeasible-list" id="bo-infeasible-list">
                    {groups.infeasible.map((entry) => cardFor(entry.order, { feasible: false, missingUnits: entry.missingUnits }))}
                  </ul>
                )}
              </div>
            )}
          </>
        ) : null}
          </div>
        )}
      </section>
      <p className="bo-feedback-empty">
        <FeedbackLink kind="data" />
      </p>
    </section>
  );
}

/** #/builds：外层唯一收口坏 bo/view/map/tier 链接清理与时间线分流，目录懒加载在 BuildCatalog 内发生。 */
export default function BuildOrderList() {
  const [sp, setSp] = useSearchParams();
  const location = useLocation();
  const bo = sp.get('bo');
  const mapEnv = useMemo(() => resolveBuildMapEnv(sp.get('map'), sp.get('tier')), [sp]);
  const currentInvalid = !!bo && !buildOrders.some((b) => b.id === bo);
  const staleView = sp.getAll('view').some((value) => value === 'practice' || value === 'print');
  const needCleanMap = mapEnv.shouldCleanUrl;
  const locState = location.state as { buildsInvalidBo?: boolean; buildsInvalidMapNotice?: string } | null;
  const invalidBo = currentInvalid || (locState?.buildsInvalidBo ?? false);
  const cleanedMapNotice = locState?.buildsInvalidMapNotice ?? null;
  const focusId = readBuildsFocus(location.state);
  useEffect(() => {
    if (!currentInvalid && !staleView && !needCleanMap) return;
    const next = new URLSearchParams(sp);
    if (currentInvalid) next.delete('bo');
    if (staleView) next.delete('view');
    if (needCleanMap) {
      if (mapEnv.kind === 'unknown') next.delete('map');
      next.delete('tier');
    }
    const nextState: Record<string, unknown> = { ...((location.state as Record<string, unknown> | null) ?? {}) };
    if (currentInvalid) nextState.buildsInvalidBo = true;
    if (mapEnv.kind === 'unknown' && mapEnv.notice) nextState.buildsInvalidMapNotice = mapEnv.notice;
    setSp(next, { replace: true, state: Object.keys(nextState).length ? nextState : location.state });
  }, [currentInvalid, staleView, needCleanMap, mapEnv.kind, mapEnv.notice, sp, setSp, location.state]);
  const isTimeline = !!bo && buildOrders.some((b) => b.id === bo);
  const isCustomMode = !isTimeline && sp.get('mode') === 'custom';
  if (isTimeline)
    return (
      <>
        <BuildContext params={sp} />
        <TimelineLoader />
      </>
    );
  return (
    <BuildCatalog
      sp={sp}
      setSp={setSp}
      mapEnv={mapEnv}
      cleanedMapNotice={cleanedMapNotice}
      invalidBo={invalidBo}
      focusId={focusId}
      currentInvalid={currentInvalid}
      isCustomMode={isCustomMode}
    />
  );
}
