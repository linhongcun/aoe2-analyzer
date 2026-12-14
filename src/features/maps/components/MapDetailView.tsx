/** 地图完整详情视图：浅色/主题自适应概要、章节跳转、建模物理工作台或仅基础资料、辅栏与同页精准回程。 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { MAP_CATALOG as catalog } from '../../../data/mapCatalog';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../../../data/mapModels';
import { resolveMapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { hasMapHerdChoice } from '../../../domain/mapHerdPresets';
import { formatMapInt } from '../../../domain/mapMetricFormat';
import { getDefaultMatchSizeForMap, isMapMatchSize, MAP_RANKED_SIZE_SPECS } from '../../../domain/mapSpatial';
import { Icon } from '../../../shared/ui/Icon';
import { Breadcrumbs } from '../../../shared/ui/layout';
import { useMediaQuery } from '../../../shared/ui/ToolShell';
import { canonicalizeMapSearchParams, serializeMapAnalysisParams, type MapDetailTarget } from '../mapAnalysisParams';
import { MAP_GROUP_LABELS, stripMapNamePrefix, type MapGroupKey } from '../mapCatalogParams';
import { findMapReturnById, makeMapReturnState, readMapReturnSnapshots, readMapReturnState } from '../mapCatalogReturn';
import { MapDetailRail, MapSourceLinksBlock } from './MapDetailRail';
import { MapSandboxCard } from './MapSandboxCard';
import { MapShareCopyControl } from './MapShareCopyControl';

const LazyMapPhysicalWorkbench = lazy(() => import('./MapPhysicalWorkbench'));

const CHAPTERS = [
  { id: 'sec-topology', label: '地形示意', short: '地形' },
  { id: 'sec-distance', label: '空间距离', short: '距离' },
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
  const isCompactDetail = useMediaQuery('(max-width: 720px)', false);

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

  if (observedMapId !== (selected?.id ?? '')) {
    setObservedMapId(selected?.id ?? '');
    setHeroImgFailed(false);
  }

  // 清洗非法/退役参数时保留修正提示供工作台展示一次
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
    if (!canonical.needsClean || target.kind === 'error') return;
    setParams(new URLSearchParams(canonical.canonicalSearch), { replace: true, state: location.state });
  }, [canonical.needsClean, canonical.canonicalSearch, location.state, setParams, target.kind]);

  // 进站聚焦地图名标题（不抢滚动）
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, [selected?.id, target.kind]);

  const handleUpdateParams = useCallback(
    (nextParams: URLSearchParams) => {
      setCleanedNotice(null);
      setParams(nextParams, { replace: true, state: location.state });
    },
    [location.state, setParams],
  );

  const handleReturnToCatalog = useCallback(() => {
    const retState = readMapReturnState(location.state);
    if (retState) {
      const snap = findMapReturnById(readMapReturnSnapshots(), retState.originId);
      if (snap) {
        navigate(snap.search ? `/maps?${snap.search}` : '/maps', {
          state: makeMapReturnState(retState),
        });
        return;
      }
    }
    navigate('/maps');
  }, [location.state, navigate]);

  const jumpToChapter = useCallback(
    (chapterId: (typeof CHAPTERS)[number]['id']) => {
      if (chapterId === 'sec-provenance') {
        setProvState({ scopeKey: provenanceScopeKey, open: true });
      }
      window.requestAnimationFrame(() => {
        const section = document.getElementById(chapterId);
        if (!section) return;
        const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (chapterId === 'sec-provenance') {
          const detailsEl = provenanceRef.current ?? section.querySelector<HTMLElement>('#map-wb-provenance-details');
          detailsEl?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
          detailsEl?.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
          return;
        }
        section.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        const heading = section.querySelector<HTMLElement>('h3, h4, summary');
        heading?.focus({ preventScroll: true });
      });
    },
    [provenanceScopeKey],
  );

  if (target.kind === 'error' || !selected) {
    const errorMsg =
      target.kind === 'error' && target.reason === 'missing'
        ? '链接缺少地图名称。'
        : target.kind === 'error' && target.reason === 'conflict'
          ? '链接指定了多张地图。'
          : '未找到这张地图。';

    return (
      <section className="pane map-guide is-detail" data-testid="map-detail-error-page">
        <Breadcrumbs current="无法打开地图资料" />
        <div className="map-detail-error-box" role="alert" data-testid="map-detail-error">
          <h1 ref={titleRef} tabIndex={-1}>
            无法打开地图资料
          </h1>
          <p>{errorMsg}</p>
          <button type="button" className="map-back-btn" onClick={handleReturnToCatalog}>
            <Icon name="arrow-left" className="ic" />
            <span>返回目录</span>
          </button>
        </div>
      </section>
    );
  }

  const groupLabel = MAP_GROUP_LABELS[selected.group as MapGroupKey] ?? MAP_GROUP_LABELS.other;
  const shortDesc = stripMapNamePrefix(selected.description, selected.name);
  const shareSearch =
    physicalModel && parsedMapParams
      ? serializeMapAnalysisParams(selected.id, parsedMapParams.state, {
          defaultSize,
          enclosedKind: selectedEnclosedKind,
          isOpenMap: isOpenSelectedMap,
          hasHerdChoice,
        }).toString()
      : canonical.canonicalSearch;

  const nominalDim = MAP_RANKED_SIZE_SPECS[activeSize].widthTiles;
  const isNomad = Boolean(physicalModel?.nomadProfile);
  const nomadGridDim = physicalModel?.nomadProfile?.actualGridDimensionTiles;

  const sandboxNode =
    physicalModel && calibration && parsedMapParams ? (
      <MapSandboxCard
        mapId={selected.id}
        mapName={selected.name}
        size={parsedMapParams.state.size}
        role={parsedMapParams.state.role}
        route={parsedMapParams.state.route}
        seed={parsedMapParams.state.seed}
        herd={parsedMapParams.state.herd}
        calibrationState={calibration.state}
        testIdPrefix="map-detail"
      />
    ) : null;

  return (
    <section className="pane map-guide is-detail" data-testid="map-detail-page">
      <Breadcrumbs current={selected.name} />

      <div className="map-detail-topbar">
        <button type="button" className="map-back-btn" onClick={handleReturnToCatalog}>
          <Icon name="arrow-left" className="ic" />
          <span>返回目录</span>
        </button>
        <MapShareCopyControl kind="detail" canonicalSearch={shareSearch} />
      </div>

      <article id="map-details" data-map-id={selected.id} className="map-detail-article">
        <header className={`map-detail-hero${physicalModel ? ' is-modeled' : ' is-basic'}`}>
          <div className="map-detail-hero-main">
            <div className="map-detail-hero-thumb">
              {heroImgFailed ? (
                <div className="map-card-thumb-fallback">
                  <Icon name="map" className="ic" />
                  <span>缩略图暂不可用</span>
                </div>
              ) : (
                <img
                  src={`${import.meta.env.BASE_URL}${selected.preview.image}`}
                  width={selected.preview.width}
                  height={selected.preview.height}
                  alt={`${selected.name} ${selected.en} 地形预览`}
                  onError={() => setHeroImgFailed(true)}
                />
              )}
            </div>
            <div className="map-detail-hero-copy">
              <div className="map-detail-title-row">
                <h1 ref={titleRef} tabIndex={-1} className="map-detail-h1">
                  {selected.name}
                </h1>
                <span className="map-detail-en" lang="en">
                  {selected.en}
                </span>
              </div>
              <div className="map-detail-tags">
                <span className="map-tag">{groupLabel}</span>
                {physicalModel ? <span className="map-tag map-tag-model">有物理模型</span> : <span className="map-tag">仅基础资料</span>}
                {selected.featured && <span className="map-tag map-tag-featured">站内精选</span>}
              </div>
              {isNomad && nomadGridDim && (
                <p className="map-detail-nomad-note">
                  无初始城镇中心。名义边长 <span className="num nw">{nominalDim} 格</span>，录像网格 <span className="num nw">{nomadGridDim} 格</span>
                  。先看散民汇合，再看落城后的距离。
                </p>
              )}
            </div>
          </div>

          {physicalModel && calibration && (
            <dl className="map-detail-kpis" aria-label="当前地图档位概要">
              <div className="map-detail-kpi">
                <dt>当前人数</dt>
                <dd className="num nw">{activeSize}</dd>
              </div>
              <div className="map-detail-kpi">
                <dt>名义边长</dt>
                <dd className="num nw">{nominalDim} 格</dd>
              </div>
              <div className="map-detail-kpi">
                <dt>独立对局</dt>
                <dd>
                  <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>
                  {calibration.state === 'small_sample' && <small className="map-kpi-limit is-warn">小样本 · 未满 30 局</small>}
                  {calibration.state === 'rms_only' && <small className="map-kpi-limit">仅脚本约束</small>}
                </dd>
              </div>
              <div className="map-detail-kpi">
                <dt>数据版本</dt>
                <dd className="num nw">DE {calibration.dataBuild}</dd>
              </div>
            </dl>
          )}
        </header>

        {physicalModel && calibration ? (
          <>
            <nav className="map-chapter-nav" aria-label="地图详情章节">
              {CHAPTERS.map((ch) => (
                <button key={ch.id} type="button" className="map-chapter-btn" aria-label={ch.label} onClick={() => jumpToChapter(ch.id)}>
                  <span className="map-chapter-full">{ch.label}</span>
                  <span className="map-chapter-short" aria-hidden="true">
                    {ch.short}
                  </span>
                </button>
              ))}
            </nav>

            <div className="map-detail-grid">
              <div className="map-detail-main">
                <Suspense
                  fallback={
                    <p className="note map-wb-fallback" role="status">
                      正在读取地图资料…
                    </p>
                  }
                >
                  <LazyMapPhysicalWorkbench
                    key={selected.id}
                    mapId={selected.id}
                    model={physicalModel}
                    availableSizes={availableSizes}
                    params={params}
                    onUpdateParams={handleUpdateParams}
                    statusNotice={activeStatusNotice}
                    provenanceOpen={provenanceOpen}
                    onProvenanceOpenChange={(nextOpen) => setProvState({ scopeKey: provenanceScopeKey, open: nextOpen })}
                    provenanceDetailsRef={provenanceRef}
                    mobileAfterControls={isCompactDetail ? sandboxNode : undefined}
                  />
                </Suspense>
              </div>

              <MapDetailRail
                map={selected}
                calibration={calibration}
                sandboxNode={!isCompactDetail ? sandboxNode : undefined}
                onJumpProvenance={() => jumpToChapter('sec-provenance')}
              />
            </div>
          </>
        ) : (
          <div className="map-basic-detail" data-testid="map-basic-detail">
            {unmodeledTeamSize && (
              <div className="map-unmodeled-size-bar" role="status" data-testid="map-unmodeled-size-notice">
                <div className="map-unmodeled-size-copy">
                  <Icon name="info" className="ic" />
                  <span>
                    {selected.name}尚未建立 <span className="num nw">{unmodeledTeamSize}</span> 物理模型。以下为基础资料。
                  </span>
                </div>
                <Link className="map-unmodeled-size-cta nw" to={`/maps?forSize=${unmodeledTeamSize}`}>
                  查看有 <span className="num nw">{unmodeledTeamSize}</span> 资料的地图
                </Link>
              </div>
            )}

            <p className="map-basic-notice" role="note">
              尚未建模，暂无分人数的资源与距离资料。
            </p>

            <div className="map-overview">
              <figure>
                {heroImgFailed ? (
                  <div className="map-card-thumb-fallback is-large">
                    <Icon name="map" className="ic" />
                    <span>缩略图暂不可用</span>
                  </div>
                ) : (
                  <img
                    src={`${import.meta.env.BASE_URL}${selected.preview.image}`}
                    width={selected.preview.width}
                    height={selected.preview.height}
                    alt={`${selected.name} ${selected.en} 地形示意`}
                    onError={() => setHeroImgFailed(true)}
                  />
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
