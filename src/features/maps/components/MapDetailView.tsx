/** 地图完整详情视图：浅色/主题自适应概要、章节跳转、建模物理工作台或仅基础资料、辅栏与同页精准回程。 */
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { MAP_CATALOG as catalog } from '../../../data/mapCatalog';
import { getIndexedMapAvailableSizes, getMapModelIndex } from '../../../data/mapModelsIndex';
import { getLoadedMapModel, loadMapModel } from '../../../data/mapModelsLoader';
import { resolveMapCalibrationLightSummary, resolveMapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { getDefaultMatchSizeForMap, isMapMatchSize, MAP_RANKED_SIZE_SPECS } from '../../../domain/mapSpatial';
import { DetailChapterNav, type DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { Icon } from '../../../shared/ui/Icon';
import { Breadcrumbs } from '../../../shared/ui/layout';
import { useMediaQuery } from '../../../shared/ui/ToolShell';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { findEntityReturnById, makeEntityReturnState, readEntityReturnSnapshots, readEntityReturnState } from '../../../shared/utils/entityCatalogReturn';
import { useLastRouteTransition } from '../../../shared/utils/navigationEntry';
import { canonicalizeMapSearchParams, serializeMapAnalysisParams, type MapDetailTarget } from '../mapAnalysisParams';
import type { MapAnalysisState } from '../mapWorkbenchContract';
import { MAP_GROUP_LABELS, stripMapNamePrefix, type MapGroupKey } from '../mapCatalogParams';
import { consumeStrategyMapReturnSnapshot, strategyMapSummary } from '../../../domain/strategyRoute';
import { MapDetailRail, MapSourceLinksBlock } from './MapDetailRail';
import { MapSandboxCard } from './MapSandboxCard';
import { MapShareCopyControl } from './MapShareCopyControl';
import { MapStrategyCard } from './MapStrategyCard';

const loadWorkbenchChunk = () => import('./MapPhysicalWorkbench');
const LazyMapPhysicalWorkbench = lazy(loadWorkbenchChunk);

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const CHAPTERS = [
  { id: 'sec-topology', label: '地形与距离', short: '地形' },
  { id: 'sec-resources', label: '资源分布', short: '资源' },
  { id: 'sec-opening', label: '开局条件', short: '开局' },
  { id: 'sec-provenance', label: '数据口径', short: '口径' },
] as const;

export interface MapDetailViewProps {
  readonly target: Extract<MapDetailTarget, { readonly kind: 'valid' | 'error' }>;
}

export function MapDetailView({ target }: MapDetailViewProps) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const isCompactDetail = useMediaQuery('(max-width: 900px)', false);

  const selected = target.kind === 'valid' ? catalog.maps.find((m) => m.id === target.id) : undefined;
  const availableSizes = useMemo(() => (selected ? getIndexedMapAvailableSizes(selected.id) : []), [selected]);
  const isModeledMap = availableSizes.length > 0;
  const defaultSize = selected ? getDefaultMatchSizeForMap(selected.id, availableSizes) : '1v1';
  const baseIdx = selected ? (getMapModelIndex(selected.id, defaultSize) ?? getMapModelIndex(selected.id, '1v1')) : undefined;
  const selectedEnclosedKind = baseIdx?.enclosedKind;
  const isOpenSelectedMap = selectedEnclosedKind === 'open';
  const hasHerdChoice = Boolean(baseIdx?.hasHerdChoice);

  const canonical = useMemo(
    () =>
      canonicalizeMapSearchParams({
        params,
        rawMap: target.kind === 'valid' ? target.id : target.rawMap,
        missing: target.kind === 'error',
        selectedId: selected?.id ?? null,
        selectedName: selected?.name ?? null,
        availableSizes,
        defaultSize,
        enclosedKind: selectedEnclosedKind,
        isOpenMap: isOpenSelectedMap,
        hasHerdChoice,
      }),
    [params, target, selected?.id, selected?.name, availableSizes, defaultSize, selectedEnclosedKind, isOpenSelectedMap, hasHerdChoice],
  );

  const parsedMapParams = canonical.parsed;
  const activeSize = parsedMapParams?.state.size ?? defaultSize;
  const targetParamsState = parsedMapParams?.state ?? null;

  // 原子 committedView：同图切档期间锁定旧 (model, paramsSnapshot) 防混档，缓存命中与同档改参同步持久化最新快照（issue 2624）。
  type CommittedView = {
    readonly snapshotKey: string;
    readonly mapId: string;
    readonly size: MapMatchSize;
    readonly model: MapPhysicalModel;
    readonly paramsSnapshot: MapAnalysisState | null;
  };
  const syncModelHit = selected && isModeledMap ? getLoadedMapModel(selected.id, activeSize) : undefined;
  const activeModelKey = selected && isModeledMap ? `${selected.id}:${activeSize}` : null;
  const paramsSig = targetParamsState ? `${targetParamsState.size}|${targetParamsState.role}|${targetParamsState.route ?? ''}|${targetParamsState.seed}|${targetParamsState.herd}` : '';
  const snapshotKey = selected && isModeledMap ? `${selected.id}:${activeSize}:${paramsSig}` : '';
  const [committedView, setCommittedView] = useState<CommittedView | null>(() =>
    selected && isModeledMap && syncModelHit
      ? { snapshotKey, mapId: selected.id, size: activeSize, model: syncModelHit, paramsSnapshot: targetParamsState }
      : null,
  );
  const [failedEntry, setFailedEntry] = useState<{ readonly key: string; readonly retrySeq: number } | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);
  const modelReqSeqRef = useRef(0);

  if (selected && isModeledMap && syncModelHit && committedView?.snapshotKey !== snapshotKey) {
    setCommittedView({ snapshotKey, mapId: selected.id, size: activeSize, model: syncModelHit, paramsSnapshot: targetParamsState });
  }
  if (failedEntry && failedEntry.key !== activeModelKey) {
    setFailedEntry(null);
  }

  useEffect(() => {
    const seq = ++modelReqSeqRef.current;
    let live = true;
    if (!selected || !isModeledMap || syncModelHit) return () => { live = false; };
    const targetKey = `${selected.id}:${activeSize}`;
    void loadWorkbenchChunk().catch(() => {});
    const isManual = retrySeq > 0;
    loadMapModel(selected.id, activeSize)
      .then((loadedModel) => {
        if (!live || modelReqSeqRef.current !== seq) return;
        setFailedEntry(null);
        setCommittedView({ snapshotKey, mapId: selected.id, size: activeSize, model: loadedModel, paramsSnapshot: targetParamsState });
      })
      .catch((err: unknown) => {
        if (!live || modelReqSeqRef.current !== seq) return;
        handleDynamicImportError(
          err,
          () => { if (live && modelReqSeqRef.current === seq) setFailedEntry({ key: targetKey, retrySeq }); },
          { manual: isManual, shouldProceed: () => live && modelReqSeqRef.current === seq },
        );
      });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, isModeledMap, activeSize, paramsSig, retrySeq, syncModelHit]);

  const effectiveCommitted: CommittedView | null = !selected || !isModeledMap
    ? null
    : syncModelHit
      ? { snapshotKey, mapId: selected.id, size: activeSize, model: syncModelHit, paramsSnapshot: targetParamsState }
      : committedView?.mapId === selected.id
        ? committedView
        : null;
  const physicalModel = effectiveCommitted?.model;
  const effectiveSize = effectiveCommitted?.size ?? activeSize;
  const effectiveParamsState = effectiveCommitted?.paramsSnapshot ?? targetParamsState;
  const calibration = physicalModel
    ? resolveMapCalibrationSummary(physicalModel)
    : selected && isModeledMap
      ? resolveMapCalibrationLightSummary(selected.id, activeSize)
      : null;
  const modelLoadFailed = Boolean(activeModelKey && !syncModelHit && failedEntry?.key === activeModelKey && failedEntry.retrySeq === retrySeq);
  const retryModelLoad = useCallback(() => {
    setFailedEntry(null);
    setRetrySeq((n) => n + 1);
  }, []);

  const rawSizeValues = params.getAll('size');
  const rawSingleSize = rawSizeValues.length === 1 ? (rawSizeValues[0]?.trim() ?? '') : '';
  const unmodeledTeamSize = selected && availableSizes.length === 0 && isMapMatchSize(rawSingleSize) && rawSingleSize !== '1v1' ? rawSingleSize : null;

  const provenanceScopeKey = selected ? `${selected.id}:${activeSize}` : '';
  const [provState, setProvState] = useState<{ readonly scopeKey: string; readonly open: boolean }>({ scopeKey: provenanceScopeKey, open: false });
  const provenanceOpen = provState.scopeKey === provenanceScopeKey ? provState.open : false;
  const provenanceRef = useRef<HTMLDetailsElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [observedMapId, setObservedMapId] = useState(selected?.id ?? '');
  if (observedMapId !== (selected?.id ?? '')) { setObservedMapId(selected?.id ?? ''); setHeroImgFailed(false); }

  const currentSearch = params.toString();
  const parsedNoticeText = parsedMapParams?.notices.join('；') ?? '';
  const [cleanedNotice, setCleanedNotice] = useState<{ readonly search: string; readonly text: string } | null>(null);
  if (typeof window !== 'undefined') {
    if (canonical.needsClean && parsedNoticeText) {
      if (cleanedNotice?.search !== canonical.canonicalSearch || cleanedNotice.text !== parsedNoticeText) {
        setCleanedNotice({ search: canonical.canonicalSearch, text: parsedNoticeText });
      }
    } else if (!canonical.needsClean && cleanedNotice && cleanedNotice.search !== currentSearch) {
      setCleanedNotice(null);
    }
  }
  const activeStatusNotice = parsedNoticeText || (cleanedNotice && cleanedNotice.search === currentSearch ? cleanedNotice.text : '');

  useEffect(() => {
    if (canonical.needsClean && target.kind !== 'error') setParams(new URLSearchParams(canonical.canonicalSearch), { replace: true, state: location.state });
  }, [canonical.needsClean, canonical.canonicalSearch, location.state, setParams, target.kind]);

  const lastTransition = useLastRouteTransition();
  const hasInDocOrigin = Boolean(lastTransition?.from);
  const lastFocusedMapKeyRef = useRef<string | null>(null);
  const pendingStrategyReturnRef = useRef<{ scrollY: number; cancelled: boolean } | null>(null);
  const focusKey = target.kind === 'error' ? `error:${target.reason}` : (selected?.id ?? '');
  useBrowserLayoutEffect(() => {
    if (lastFocusedMapKeyRef.current === focusKey) return;
    lastFocusedMapKeyRef.current = focusKey;
    if (navigationType === 'POP' && selected) {
      const snap = consumeStrategyMapReturnSnapshot(location.key, selected.id);
      if (snap) {
        pendingStrategyReturnRef.current = { scrollY: snap.scrollY, cancelled: false };
        return;
      }
    }
    if (!hasInDocOrigin) return;
    titleRef.current?.focus({ preventScroll: true });
  }, [focusKey, hasInDocOrigin, location.key, navigationType, selected]);

  useEffect(() => {
    const pending = pendingStrategyReturnRef.current;
    if (!pending || pending.cancelled || !selected) return;
    const cancel = () => { pending.cancelled = true; };
    window.addEventListener('wheel', cancel, { passive: true, once: true });
    window.addEventListener('touchstart', cancel, { passive: true, once: true });
    window.addEventListener('keydown', cancel, { once: true });
    window.addEventListener('pointerdown', cancel, { once: true });
    let raf = 0;
    let tries = 0;
    const tryRestore = () => {
      if (pending.cancelled) return;
      const el = document.querySelector<HTMLAnchorElement>('[data-testid="map-strategy-link"]');
      if (el) {
        window.scrollTo({ top: pending.scrollY, behavior: 'auto' });
        el.focus({ preventScroll: true });
        pendingStrategyReturnRef.current = null;
        return;
      }
      if (++tries < 20) raf = window.requestAnimationFrame(tryRestore);
    };
    raf = window.requestAnimationFrame(tryRestore);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchstart', cancel);
      window.removeEventListener('keydown', cancel);
      window.removeEventListener('pointerdown', cancel);
    };
  }, [selected, physicalModel, isCompactDetail]);

  const handleUpdateParams = useCallback((nextParams: URLSearchParams) => {
    setCleanedNotice(null);
    setParams(nextParams, { replace: true, state: location.state });
  }, [location.state, setParams]);

  const handleReturnToCatalog = useCallback(() => {
    const retState = readEntityReturnState(location.state);
    if (retState && retState.catalog === 'maps') {
      const snap = findEntityReturnById(readEntityReturnSnapshots(), retState.originId, 'maps');
      if (snap) { navigate(snap.search ? `/maps?${snap.search}` : '/maps', { state: makeEntityReturnState(retState) }); return; }
    }
    navigate('/maps');
  }, [location.state, navigate]);

  const jumpToChapter = useCallback((chapterId: (typeof CHAPTERS)[number]['id']) => {
    if (chapterId === 'sec-provenance') setProvState({ scopeKey: provenanceScopeKey, open: true });
    const scrollAndFocus = (triesLeft: number) => {
      const section = document.getElementById(chapterId);
      if (!section) return;
      const detailsEl = chapterId === 'sec-provenance' ? (provenanceRef.current ?? section.querySelector<HTMLDetailsElement>('#map-wb-provenance-details')) : null;
      if (chapterId === 'sec-provenance' && detailsEl && !detailsEl.open && triesLeft > 0) {
        window.requestAnimationFrame(() => scrollAndFocus(triesLeft - 1));
        return;
      }
      const behavior = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      const el = detailsEl ?? section;
      const focusSelector =
        chapterId === 'sec-topology' ? '#map-wb-topology-head'
          : chapterId === 'sec-resources' ? '#map-wb-zones-head'
            : chapterId === 'sec-opening' ? '#map-opening-head'
              : 'summary';
      el?.scrollIntoView({ behavior, block: 'start' });
      el?.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true });
    };
    window.requestAnimationFrame(() => scrollAndFocus(2));
  }, [provenanceScopeKey]);

  const mapChapterItems = useMemo<readonly DetailChapterItem[]>(
    () =>
      CHAPTERS.map((ch) => ({
        kind: 'button' as const,
        id: ch.id,
        label: ch.label,
        labelContent: (
          <>
            <span className="map-chapter-full">{ch.label}</span>
            <span className="map-chapter-short">{ch.short}</span>
          </>
        ),
        onClick: () => jumpToChapter(ch.id),
      })),
    [jumpToChapter],
  );
  const excludedChapterIds = useMemo(() => (provenanceOpen ? undefined : ['sec-provenance']), [provenanceOpen]);
  const resolveMapLockTarget = useCallback(
    (id: string) =>
      id === 'sec-provenance'
        ? (provenanceRef.current ?? document.getElementById('map-wb-provenance-details'))
        : document.getElementById(id),
    [],
  );

  if (target.kind === 'error' || !selected) {
    const errorMsg = target.kind === 'error' && target.reason === 'missing' ? '链接缺少地图名称。' : target.kind === 'error' && target.reason === 'conflict' ? '链接指定了多张地图。' : '未找到这张地图。';
    return (
      <section className="pane map-guide is-detail" data-testid="map-detail-error-page">
        <Breadcrumbs current="无法打开地图资料" />
        <div className="map-detail-error-box" role="alert" data-testid="map-detail-error">
          <h1 ref={titleRef} tabIndex={-1} className="map-detail-h1">无法打开地图资料</h1>
          <p>{errorMsg}</p>
          <button type="button" className="map-back-btn" onClick={handleReturnToCatalog}><Icon name="arrow-left" className="ic" /><span>返回目录</span></button>
        </div>
      </section>
    );
  }

  const groupLabel = MAP_GROUP_LABELS[selected.group as MapGroupKey] ?? MAP_GROUP_LABELS.other;
  const shortDesc = stripMapNamePrefix(selected.description, selected.name);
  const shareSearch = !modelLoadFailed && effectiveParamsState
    ? serializeMapAnalysisParams(selected.id, effectiveParamsState, { defaultSize, enclosedKind: selectedEnclosedKind, isOpenMap: isOpenSelectedMap, hasHerdChoice }).toString()
    : canonical.canonicalSearch;
  // 切档在途时将已提交快照序列化给工作台，切档失败时统一隐藏过期工作台/沙盘入口避免混档（issue 2624）。
  const effectiveParams = new URLSearchParams(shareSearch);
  const nominalDim = MAP_RANKED_SIZE_SPECS[effectiveSize].widthTiles;
  const nomadGridDim = physicalModel?.nomadProfile?.actualGridDimensionTiles ?? getMapModelIndex(selected.id, effectiveSize)?.actualGridDimensionTiles ?? null;
  const hasStrategyCard = Boolean(selected && strategyMapSummary(selected.id));
  const sandboxNode = isModeledMap && !modelLoadFailed && calibration && effectiveParamsState ? (
    <>
      <MapSandboxCard
        mapId={selected.id} mapName={selected.name} size={effectiveParamsState.size}
        role={effectiveParamsState.role} route={effectiveParamsState.route} seed={effectiveParamsState.seed}
        herd={effectiveParamsState.herd} calibrationState={calibration.state} testIdPrefix="map-detail"
      />
      {hasStrategyCard && <MapStrategyCard mapId={selected.id} size={effectiveParamsState.size} role={effectiveParamsState.role} originKey={location.key} />}
    </>
  ) : null;

  return (
    <section className="pane map-guide is-detail" data-testid="map-detail-page">
      <Breadcrumbs current={selected.name} />
      <div className={`map-detail-topbar${isModeledMap ? ' is-modeled' : ''}`}>
        <button type="button" className="map-back-btn" onClick={handleReturnToCatalog}><Icon name="arrow-left" className="ic" /><span>返回目录</span></button>
        <MapShareCopyControl kind="detail" canonicalSearch={shareSearch} />
      </div>
      <article id="map-details" data-map-id={selected.id} className={`map-detail-article map-detail-pane${isModeledMap ? ' has-workbench' : ''}`}>
        <header className={`map-detail-hero${isModeledMap ? ' is-modeled' : ' is-basic'}`}>
          <div className="map-detail-hero-main">
            <div className="map-detail-hero-thumb">
              {heroImgFailed ? (
                <div className="map-card-thumb-fallback"><Icon name="map" className="ic" /><span>缩略图暂不可用</span></div>
              ) : (
                <img src={`${import.meta.env.BASE_URL}${selected.preview.image}`} width={selected.preview.width} height={selected.preview.height} alt={`${selected.name} ${selected.en} 地形预览`} onError={() => setHeroImgFailed(true)} />
              )}
            </div>
            <div className="map-detail-hero-copy">
              <div className="map-detail-title-row">
                <h1 ref={titleRef} tabIndex={-1} className="map-detail-h1">{selected.name}</h1>
                <span className="map-detail-en" lang="en">{selected.en}</span>
              </div>
              <div className="map-detail-tags">
                <span className="map-tag">{groupLabel}</span>
                {isModeledMap ? <span className="map-tag map-tag-model">有物理模型</span> : <span className="map-tag">仅基础资料</span>}
                {selected.featured && <span className="map-tag map-tag-featured">站内精选</span>}
              </div>
            </div>
            {nomadGridDim && (
              <p className="map-detail-nomad-note">
                无初始城镇中心。名义边长 <span className="num nw">{nominalDim} 格</span>，录像网格 <span className="num nw">{nomadGridDim} 格</span>。先看散民汇合，再看落城后的距离。
              </p>
            )}
          </div>
        </header>

        {isModeledMap && calibration ? (
          <>
            <DetailChapterNav
              items={mapChapterItems}
              className="map-chapter-nav"
              ariaLabel="地图详情章节"
              routeKey={provenanceScopeKey}
              excludeIds={excludedChapterIds}
              lockOnClick
              lockTargetEl={resolveMapLockTarget}
              observeSelectors={['.map-wb', '#map-wb-provenance-details']}
              itemClassName="map-chapter-btn"
            />
            <div className="map-detail-grid">
              <div className="map-detail-main">
                {modelLoadFailed ? (
                  <div className="map-manifest-error" role="alert" data-testid="map-manifest-error">
                    <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
                    <span>地图资料加载失败，请重试。</span>
                    <button type="button" className="map-manifest-retry-btn nw" data-testid="map-manifest-retry" onClick={retryModelLoad}>
                      <Icon name="refresh-cw" className="ic map-wb-inline-ic" />
                      <span>重新加载</span>
                    </button>
                  </div>
                ) : physicalModel ? (
                  <Suspense fallback={<p className="note map-wb-fallback" role="status">正在读取地图资料…</p>}>
                    <LazyMapPhysicalWorkbench
                      key={selected.id} mapId={selected.id} model={physicalModel} availableSizes={availableSizes} requestedSize={activeSize}
                      params={effectiveParams} onUpdateParams={handleUpdateParams} statusNotice={activeStatusNotice}
                      provenanceOpen={provenanceOpen} onProvenanceOpenChange={(open) => setProvState({ scopeKey: provenanceScopeKey, open })}
                      provenanceDetailsRef={provenanceRef} mobileAfterSpatial={isCompactDetail ? sandboxNode : undefined}
                    />
                  </Suspense>
                ) : (
                  <p className="note map-wb-fallback" role="status">正在读取地图资料…</p>
                )}
              </div>
              <MapDetailRail map={selected} sandboxNode={!isCompactDetail ? sandboxNode : undefined} />
            </div>
          </>
        ) : (
          <div className={`map-basic-detail${unmodeledTeamSize ? ' has-unmodeled-size' : ''}`} data-testid="map-basic-detail">
            {unmodeledTeamSize ? (
              <div className="map-unmodeled-size-bar" data-testid="map-unmodeled-size-notice">
                <div className="map-unmodeled-size-copy">
                  <Icon name="info" className="ic" />
                  <span role="status">
                    本图尚未建立 <span className="num nw">{unmodeledTeamSize}</span> 物理模型，暂无该人数的资源与距离资料。可查看地形与侦察。
                  </span>
                </div>
                <Link className="map-unmodeled-size-cta nw" to={`/maps?forSize=${unmodeledTeamSize}`}>
                  查看有 <span className="num nw">{unmodeledTeamSize}</span> 资料的地图
                </Link>
              </div>
            ) : (
              <p className="map-basic-notice" role="note">尚未建模，暂无分人数的资源与距离资料。</p>
            )}
            <div className="map-overview">
              <figure>
                {heroImgFailed ? (
                  <div className="map-card-thumb-fallback is-large"><Icon name="map" className="ic" /><span>缩略图暂不可用</span></div>
                ) : (
                  <img src={`${import.meta.env.BASE_URL}${selected.preview.image}`} width={selected.preview.width} height={selected.preview.height} alt={`${selected.name} ${selected.en} 地形示意`} onError={() => setHeroImgFailed(true)} />
                )}
                <figcaption className="note">地形示意 · 每局布局会变化</figcaption>
              </figure>
              <div className="map-overview-copy">
                <h2>地图特点</h2>
                <p>{shortDesc}</p>
                <h2>地形与侦察</h2>
                <p>{selected.scouting}</p>
              </div>
            </div>
            <section className="map-basic-sources" aria-label="来源与核对日期">
              <h2>来源与核对日期</h2>
              <MapSourceLinksBlock map={selected} />
            </section>
          </div>
        )}
      </article>
    </section>
  );
}
