import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { civByEn } from '../../data';
import { buildOrders } from '../../data/buildOrders';
import { getMapPhysicalModel } from '../../data/mapModels';
import { resolveBuildMapEnv, type ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import { sandboxClassicAbPath } from '../../domain/buildRoute';
import { hasMapHerdChoice } from '../../domain/mapHerdPresets';
import type { DistanceTier, MapHerdPresetId } from '../../domain/mapModelTypes';
import { Breadcrumbs } from '../../shared/ui/layout';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { Icon } from '../../shared/ui/Icon';
import TimelineLoader from './TimelineLoader';
import { BuildModeBar, type BuildMode } from './BuildModeBar';
import { BuildTemplatesPanel, CountText } from './BuildTemplatesCatalog';
import { SandboxEnvStep, type SandboxDefaultEnv } from './SandboxEnvStep';
import { SandboxScienceFooter } from './SandboxScienceFooter';
import CustomBuildLoader from './custom/CustomBuildLoader';
import { SANDBOX_AB_B_KEYS } from './custom/sandboxAbTypes';
import type { SandboxMode } from './custom/sandboxAbTypes';
import { countSavedBuilds } from './custom/savedBuildsStore';
import { BuildContext } from './BuildContext';
import { readBuildsFocus } from './buildsFocus';
import { useBuildMapNotice } from './useBuildMapNotice';
import type { ListMeta } from './listMeta';
import './catalog.css';

type ListMetaModule = typeof import('./listMeta');
type MetaState = { civ: string; envKey: string; map: Record<string, ListMeta> };

const CUSTOM_PARAM_KEYS: readonly string[] = [
  'v',
  'age',
  'bld',
  'tech',
  'loom',
  'prod',
  'ft',
  'mkt',
  'maint',
  'deer',
  'ov',
  'dist',
  'house',
  'step',
  'herd',
  'ev',
  'hz',
  ...SANDBOX_AB_B_KEYS,
];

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

function BuildCatalog({
  sp,
  setSp,
  mapEnv,
  cleanedMapNotice,
  invalidBo,
  focusId,
  currentInvalid,
  activeMode,
}: {
  sp: URLSearchParams;
  setSp: ReturnType<typeof useSearchParams>[1];
  mapEnv: ResolvedBuildMapEnv;
  cleanedMapNotice: string | null;
  invalidBo: boolean;
  focusId: string | null;
  currentInvalid: boolean;
  activeMode: SandboxMode;
}) {
  const activeCiv = civByEn(sp.get('civ') ?? '');
  const targetCiv = activeCiv?.en ?? 'Generic';
  const envKey = `${mapEnv.mapId ?? 'generic'}:${mapEnv.tier}`;
  const [savedCount, setSavedCount] = useState(() => countSavedBuilds());
  const isPlannerWorkspace = activeMode !== 'classic';
  const isAbMode = activeMode === 'ab';
  const isCustomMode = activeMode === 'custom';

  // issue 1953：mode=ab 下步骤 01 折叠条仅改本地 defaultEnv，严禁改写当前锁定的 A/B URL。
  const urlEnvKey = `${activeCiv?.en ?? ''}|${mapEnv.mapId ?? ''}|${mapEnv.tier}`;
  const [defaultEnv, setDefaultEnv] = useState<SandboxDefaultEnv>(() => ({
    civ: activeCiv?.en ?? '',
    mapId: mapEnv.mapId,
    tier: mapEnv.tier,
  }));
  const [syncedEnvKey, setSyncedEnvKey] = useState(urlEnvKey);
  const [envFoldOpen, setEnvFoldOpen] = useState(false);

  if (!isAbMode && syncedEnvKey !== urlEnvKey) {
    setSyncedEnvKey(urlEnvKey);
    setDefaultEnv({
      civ: activeCiv?.en ?? '',
      mapId: mapEnv.mapId,
      tier: mapEnv.tier,
    });
    if (envFoldOpen) setEnvFoldOpen(false);
  }

  const [listMetaMod, setListMetaMod] = useState<ListMetaModule | null>(cachedListMetaMod);
  const [listMetaError, setListMetaError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [metaState, setMetaState] = useState<MetaState | null>(null);
  const [expandedInfeasibleCiv, setExpandedInfeasibleCiv] = useState<string | null>(null);
  const { mapStatusNotice, clearUnmodeledNotice, clearAllMapNotices } = useBuildMapNotice(mapEnv, cleanedMapNotice);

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
    return `/sandbox?${next}`;
  };
  const abPath = (id: string) =>
    sandboxClassicAbPath({
      boId: id,
      civ: activeCiv?.en,
      mapId: mapEnv.mapId,
      tier: mapEnv.tier,
    });

  const selectCiv = (en: string) => {
    if (isAbMode) {
      setDefaultEnv((prev) => ({ ...prev, civ: en }));
      return;
    }
    clearUnmodeledNotice();
    const next = new URLSearchParams(sp);
    if (en) next.set('civ', en);
    else next.delete('civ');
    setSp(next, { replace: true });
  };
  const selectMap = (mapId: string | null) => {
    if (isAbMode) {
      setDefaultEnv((prev) => ({ ...prev, mapId, tier: mapId ? prev.tier : 'typical' }));
      return;
    }
    clearAllMapNotices();
    const next = new URLSearchParams(sp);
    if (mapId) {
      next.set('map', mapId);
      if (!hasMapHerdChoice(getMapPhysicalModel(mapId))) next.delete('herd');
    } else {
      next.delete('map');
      next.delete('tier');
      next.delete('herd');
    }
    setSp(next, { replace: true });
  };
  const selectTier = (tier: DistanceTier) => {
    if (isAbMode) {
      setDefaultEnv((prev) => (prev.mapId ? { ...prev, tier } : prev));
      return;
    }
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

  const metaMap = metaState?.civ === targetCiv && metaState.envKey === envKey ? metaState.map : undefined;
  const showInfeasible = expandedInfeasibleCiv === targetCiv && !!activeCiv;
  const loadingSelected = !!activeCiv && !listMetaMod && !listMetaError;
  const simSupported = activeCiv && listMetaMod ? listMetaMod.civSimSupported(activeCiv.en) : true;
  const defaultCivObj = civByEn(defaultEnv.civ);
  const defaultMapEnv = useMemo(() => resolveBuildMapEnv(defaultEnv.mapId, defaultEnv.tier), [defaultEnv.mapId, defaultEnv.tier]);

  const statusPill =
    activeMode === 'ab' ? (
      <>
        A/B 对照 · <CountText n={savedCount} suffix="套收藏" />
      </>
    ) : activeMode === 'custom' ? (
      '目标导向自由推演'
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
    const next = new URLSearchParams(sp);
    next.delete('view');
    next.delete('step');
    if (mode === 'ab') {
      next.set('mode', 'ab');
      setSavedCount(countSavedBuilds());
      setSp(next, { replace: false });
      return;
    }
    if (mode === 'custom') {
      next.set('mode', 'custom');
      next.delete('bo');
      for (const key of SANDBOX_AB_B_KEYS) next.delete(key);
      if (isAbMode) {
        if (defaultEnv.civ) next.set('civ', defaultEnv.civ);
        else next.delete('civ');
        if (defaultEnv.mapId) {
          next.set('map', defaultEnv.mapId);
          if (defaultEnv.tier === 'typical') next.delete('tier');
          else next.set('tier', defaultEnv.tier);
          if (!hasMapHerdChoice(getMapPhysicalModel(defaultEnv.mapId))) next.delete('herd');
        } else {
          next.delete('map');
          next.delete('tier');
          next.delete('herd');
        }
      }
      setSp(next, { replace: false });
      return;
    }
    next.delete('mode');
    next.delete('bo');
    for (const key of CUSTOM_PARAM_KEYS) next.delete(key);
    if (isAbMode) {
      if (defaultEnv.civ) next.set('civ', defaultEnv.civ);
      else next.delete('civ');
      if (defaultEnv.mapId) {
        next.set('map', defaultEnv.mapId);
        if (defaultEnv.tier === 'typical') next.delete('tier');
        else next.set('tier', defaultEnv.tier);
      } else {
        next.delete('map');
        next.delete('tier');
      }
    }
    setSp(next, { replace: false });
  };

  return (
    <section className="pane" id="builds">
      <Breadcrumbs />
      <header className="bo-catalog-head">
        <p className="ds-kicker">
          <span className="ds-diamond" aria-hidden="true" />
          <span>SANDBOX · DE {__DATA_SOURCES__.patch.build}</span>
        </p>
        <h1 className="page-heading bo-catalog-title">沙盘</h1>
        <p className="bo-catalog-lede">先选文明与地图环境，再浏览预置经典场景、自由推演开局，或一键固定基线做单变量 A/B 对照。</p>
      </header>
      {invalidBo && (
        <p className="note" role="status">
          {isAbMode
            ? '链接中的预置场景无效，已为您保留 A/B 对照实验台。'
            : isCustomMode
              ? '链接中的预置场景无效，已为您保留自由推演模式。'
              : '链接中的预置场景无效，已显示全部预置经典场景。'}
        </p>
      )}

      <SandboxEnvStep
        isAbMode={isAbMode}
        isPlannerWorkspace={isPlannerWorkspace}
        activeCiv={activeCiv}
        mapEnv={mapEnv}
        activeHerd={
          (isCustomMode && mapEnv.kind === 'modeled' && hasMapHerdChoice(mapEnv.model) && sp.get('herd')?.trim() === 'cow' ? 'cow' : 'sheep') as MapHerdPresetId
        }
        mapStatusNotice={mapStatusNotice}
        defaultEnv={defaultEnv}
        defaultCivObj={defaultCivObj}
        defaultMapEnv={defaultMapEnv}
        envFoldOpen={envFoldOpen}
        onToggleFold={() => setEnvFoldOpen((open) => !open)}
        loadingSelected={loadingSelected}
        listMetaError={listMetaError}
        groups={groups}
        simSupported={simSupported}
        onSelectCiv={selectCiv}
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
          <span className={`bo-step-no${activeCiv || isAbMode ? ' is-active' : ''}`}>02</span>
          <h2 id="bo-step2-title">推演工作区</h2>
          <span className="bo-step-pill">{statusPill}</span>
        </div>

        <BuildModeBar mode={activeMode} templateCount={buildOrders.length} savedCount={savedCount} onChange={setMode} />
        {isPlannerWorkspace ? (
          <div id={`bo-panel-${activeMode}`} role="tabpanel" aria-labelledby={`bo-tab-${activeMode}`}>
            <CustomBuildLoader
              activeMode={activeMode === 'ab' ? 'ab' : 'custom'}
              onSwitchToCustom={() => setMode('custom')}
              onSavedCountChange={setSavedCount}
            />
          </div>
        ) : (
          <BuildTemplatesPanel
            orders={buildOrders}
            activeCiv={activeCiv}
            mapEnv={mapEnv}
            metaMap={metaMap}
            loadingSelected={loadingSelected}
            listMetaError={listMetaError}
            groups={groups}
            showInfeasible={showInfeasible}
            onToggleInfeasible={() => setExpandedInfeasibleCiv(showInfeasible ? null : targetCiv)}
            orderPath={orderPath}
            abPath={abPath}
          />
        )}
      </section>
      <SandboxScienceFooter />
      <p className="bo-feedback-empty">
        <FeedbackLink kind="data" />
      </p>
    </section>
  );
}

/** #/sandbox：外层唯一收口坏 bo/view/map/tier 链接清理与模式分流（ab > timeline > custom > classic）。 */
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
    const nextState: Record<string, unknown> = { ...((location.state as Record<string, unknown> | null) ?? {}) };
    if (currentInvalid) nextState.buildsInvalidBo = true;
    if (mapEnv.kind === 'unknown' && mapEnv.notice) nextState.buildsInvalidMapNotice = mapEnv.notice;
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (currentInvalid) next.delete('bo');
        if (staleView) next.delete('view');
        if (needCleanMap) {
          if (mapEnv.kind === 'unknown') next.delete('map');
          next.delete('tier');
          if (mapEnv.kind !== 'modeled') next.delete('herd');
        }
        return next;
      },
      { replace: true, state: Object.keys(nextState).length ? nextState : location.state },
    );
  }, [currentInvalid, staleView, needCleanMap, mapEnv.kind, mapEnv.notice, setSp, location.state]);

  const isAbMode = sp.get('mode') === 'ab';
  const isTimeline = !isAbMode && !!bo && buildOrders.some((b) => b.id === bo);
  const isCustomMode = !isAbMode && !isTimeline && sp.get('mode') === 'custom';
  if (isTimeline)
    return (
      <>
        <BuildContext params={sp} />
        <TimelineLoader />
      </>
    );
  const activeMode: SandboxMode = isAbMode ? 'ab' : isCustomMode ? 'custom' : 'classic';
  return (
    <BuildCatalog
      sp={sp}
      setSp={setSp}
      mapEnv={mapEnv}
      cleanedMapNotice={cleanedMapNotice}
      invalidBo={invalidBo}
      focusId={focusId}
      currentInvalid={currentInvalid}
      activeMode={activeMode}
    />
  );
}
