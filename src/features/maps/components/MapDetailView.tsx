/** 地图完整详情视图：浅色/主题自适应概要、章节跳转、建模物理工作台或仅基础资料、辅栏与同页精准回程。 */
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { MAP_CATALOG as catalog } from '../../../data/mapCatalog';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../../../data/mapModels';
import { resolveMapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { hasMapHerdChoice } from '../../../domain/mapHerdPresets';
import { getDefaultMatchSizeForMap, isMapMatchSize, MAP_RANKED_SIZE_SPECS } from '../../../domain/mapSpatial';
import { DetailChapterNav, type DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { Icon } from '../../../shared/ui/Icon';
import { Breadcrumbs } from '../../../shared/ui/layout';
import { useMediaQuery } from '../../../shared/ui/ToolShell';
import { findEntityReturnById, makeEntityReturnState, readEntityReturnSnapshots, readEntityReturnState } from '../../../shared/utils/entityCatalogReturn';
import { useLastRouteTransition } from '../../../shared/utils/navigationEntry';
import { canonicalizeMapSearchParams, serializeMapAnalysisParams, type MapDetailTarget } from '../mapAnalysisParams';
import { MAP_GROUP_LABELS, stripMapNamePrefix, type MapGroupKey } from '../mapCatalogParams';
import { MapDetailRail, MapSourceLinksBlock } from './MapDetailRail';
import { MapSandboxCard } from './MapSandboxCard';
import { MapShareCopyControl } from './MapShareCopyControl';

const LazyMapPhysicalWorkbench = lazy(() => import('./MapPhysicalWorkbench'));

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
  const isCompactDetail = useMediaQuery('(max-width: 900px)', false);

  const selected = target.kind === 'valid' ? catalog.maps.find((m) => m.id === target.id) : undefined;
  const availableSizes = useMemo(() => (selected ? getMapAvailableMatchSizes(selected.id) : []), [selected]);
  const defaultSize = selected ? getDefaultMatchSizeForMap(selected.id, availableSizes) : '1v1';
  const basePhysicalModel = selected ? (getMapPhysicalModel(selected.id, defaultSize) ?? getMapPhysicalModel(selected.id)) : undefined;
  const selectedEnclosedKind = basePhysicalModel?.topology.enclosedKind;
  const isOpenSelectedMap = selectedEnclosedKind === 'open';
  const hasHerdChoice = basePhysicalModel ? hasMapHerdChoice(basePhysicalModel) : false;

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
  const physicalModel = selected && availableSizes.length > 0 ? getMapPhysicalModel(selected.id, activeSize) : undefined;
  const calibration = useMemo(() => (physicalModel ? resolveMapCalibrationSummary(physicalModel) : null), [physicalModel]);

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
  const focusKey = target.kind === 'error' ? `error:${target.reason}` : (selected?.id ?? '');
  useBrowserLayoutEffect(() => {
    if (lastFocusedMapKeyRef.current === focusKey) return;
    lastFocusedMapKeyRef.current = focusKey;
    if (!hasInDocOrigin) return;
    titleRef.current?.focus({ preventScroll: true });
  }, [focusKey, hasInDocOrigin]);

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
  const shareSearch = physicalModel && parsedMapParams
    ? serializeMapAnalysisParams(selected.id, parsedMapParams.state, { defaultSize, enclosedKind: selectedEnclosedKind, isOpenMap: isOpenSelectedMap, hasHerdChoice }).toString()
    : canonical.canonicalSearch;
  const nominalDim = MAP_RANKED_SIZE_SPECS[activeSize].widthTiles;
  const nomadGridDim = physicalModel?.nomadProfile?.actualGridDimensionTiles;
  const sandboxNode = physicalModel && calibration && parsedMapParams ? (
    <MapSandboxCard
      mapId={selected.id} mapName={selected.name} size={parsedMapParams.state.size}
      role={parsedMapParams.state.role} route={parsedMapParams.state.route} seed={parsedMapParams.state.seed}
      herd={parsedMapParams.state.herd} calibrationState={calibration.state} testIdPrefix="map-detail"
    />
  ) : null;

  return (
    <section className="pane map-guide is-detail" data-testid="map-detail-page">
      <Breadcrumbs current={selected.name} />
      <div className={`map-detail-topbar${physicalModel ? ' is-modeled' : ''}`}>
        <button type="button" className="map-back-btn" onClick={handleReturnToCatalog}><Icon name="arrow-left" className="ic" /><span>返回目录</span></button>
        <MapShareCopyControl kind="detail" canonicalSearch={shareSearch} />
      </div>
      <article id="map-details" data-map-id={selected.id} className={`map-detail-article map-detail-pane${physicalModel ? ' has-workbench' : ''}`}>
        <header className={`map-detail-hero${physicalModel ? ' is-modeled' : ' is-basic'}`}>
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
                {physicalModel ? <span className="map-tag map-tag-model">有物理模型</span> : <span className="map-tag">仅基础资料</span>}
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

        {physicalModel && calibration ? (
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
                <Suspense fallback={<p className="note map-wb-fallback" role="status">正在读取地图资料…</p>}>
                  <LazyMapPhysicalWorkbench
                    key={selected.id} mapId={selected.id} model={physicalModel} availableSizes={availableSizes}
                    params={params} onUpdateParams={handleUpdateParams} statusNotice={activeStatusNotice}
                    provenanceOpen={provenanceOpen} onProvenanceOpenChange={(open) => setProvState({ scopeKey: provenanceScopeKey, open })}
                    provenanceDetailsRef={provenanceRef} mobileAfterSpatial={isCompactDetail ? sandboxNode : undefined}
                  />
                </Suspense>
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
