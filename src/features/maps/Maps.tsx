import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { MAP_CATALOG as catalog } from '../../data/mapCatalog';
import { getMapAvailableMatchSizes, getMapPhysicalModel, hasMultiSizeMapModels } from '../../data/mapModels';
import { isMapMatchSize } from '../../domain/mapSpatial';
import { Icon } from '../../shared/ui/Icon';
import { CatalogShell } from '../../shared/ui/CatalogShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { buildMapAnalysisShareUrl, buildMapShareUrlFromSearch, parseMapAnalysisParams } from './mapAnalysisParams';
import { mapMatchesQuery, selectMap } from './mapSelection';
import { isMapsFromList, resolveMapSurface, withMapsFromList, withoutMapsFromList } from './mapSurface';
import './maps.css';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const LazyMapPhysicalWorkbench = lazy(() => import('./components/MapPhysicalWorkbenchHost'));

const GROUPS: Record<string, string> = {
  open: '开放陆图',
  closed: '封闭陆图',
  hybrid: '水陆混合',
  water: '海图',
  nomad: '游牧开局',
  other: '其他地图',
};
const KNOWN_IDS = catalog.maps.map((map) => map.id);
const mapName = (map: (typeof catalog.maps)[number]) => `${map.name} ${map.en}`;
// 桌面顶栏实测 64px（<=900px 为 61px），统一取 80px 基准（含 16px/19px 净距），与 maps.css 对齐
const STICKY_TOP_OFFSET = 80;
const DESKTOP_DUAL_PANE_QUERY = '(min-width: 900px)';

function useDesktopDualPane(): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window === 'undefined' || typeof window.matchMedia !== 'function' ? true : window.matchMedia(DESKTOP_DUAL_PANE_QUERY).matches,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(DESKTOP_DUAL_PANE_QUERY);
    const sync = () => setMatches(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return matches;
}

export default function Maps() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const raw = params.get('map');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  const [implicitId, setImplicitId] = useState(KNOWN_IDS[0] ?? '');
  const [reselectToken, setReselectToken] = useState(0);
  const focusDetail = useRef(false);
  const returnFocus = useRef<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const detailPaneRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const popFocusReadyRef = useRef(false);
  const filtered = catalog.maps.filter((map) => (group === 'all' || map.group === group) && mapMatchesQuery(map, query));
  const selection = selectMap({ raw, filteredIds: filtered.map((map) => map.id), knownIds: KNOWN_IDS, implicitId });
  const selected = selection.kind === 'map' ? catalog.maps.find((map) => map.id === selection.id) : undefined;
  const availableSizes = selected ? getMapAvailableMatchSizes(selected.id) : [];
  const basePhysicalModel = selected ? getMapPhysicalModel(selected.id) : undefined;
  const isOpenSelectedMap = basePhysicalModel?.topology.enclosedKind === 'open';
  const parsedMapParams = selected ? parseMapAnalysisParams(params, { availableSizes, mapName: selected.name, isOpenMap: isOpenSelectedMap }) : null;
  const effectiveSize = parsedMapParams?.state.size ?? '1v1';
  const physicalModel = selected ? getMapPhysicalModel(selected.id, effectiveSize) : undefined;
  const multiSizeSupported = selected ? hasMultiSizeMapModels(selected.id) : false;
  const rawSizeParam = params.get('size')?.trim() ?? '';
  const unmodeledTeamSize = selected && availableSizes.length === 0 && isMapMatchSize(rawSizeParam) && rawSizeParam !== '1v1' ? rawSizeParam : null;
  const missing = selection.kind === 'missing';
  const surface = resolveMapSurface({ raw, hasDetailTarget: Boolean(selected || missing) });
  const showDetail = surface === 'detail';
  const isDesktopDualPane = useDesktopDualPane();
  const shouldMountWorkbench = Boolean(physicalModel && (showDetail || isDesktopDualPane));
  const prevNavRef = useRef<{ id: string | undefined; missing: boolean }>({ id: selected?.id, missing });
  const prevDetailRef = useRef<{ raw: string | null; id: string | undefined }>({ raw, id: raw !== null ? selected?.id : undefined });
  const shareSearchRef = useRef<string | null>(null);
  const share = useShareLink({
    stateKey: `${selected?.id ?? ''}?${params.toString()}`,
    successMessage: '已复制分析链接。',
    failureMessage: '自动复制失败，请手动复制下方完整分析链接。',
  });

  useEffect(() => {
    if (!physicalModel) shareSearchRef.current = null;
  }, [physicalModel]);

  const handleWorkbenchParams = useCallback(
    (nextParams: URLSearchParams) => {
      setParams(nextParams, { replace: true, state: location.state });
    },
    [location.state, setParams],
  );

  const handleCopyAnalysisLink = () => {
    if (!selected || !physicalModel) return;
    void share.copy(() => {
      const baseHref = typeof document !== 'undefined' ? document.baseURI : window.location.href;
      if (shareSearchRef.current) {
        return buildMapShareUrlFromSearch(baseHref, shareSearchRef.current);
      }
      const parsed = parsedMapParams ?? parseMapAnalysisParams(params, { availableSizes, mapName: selected.name, isOpenMap: isOpenSelectedMap });
      return buildMapAnalysisShareUrl(baseHref, selected.id, parsed.state, params, { isOpenMap: isOpenSelectedMap });
    });
  };

  useEffect(() => {
    const pane = listRef.current;
    const row = pane?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!pane || !row) return;
    const paneTop = pane.getBoundingClientRect().top;
    const rowTop = row.getBoundingClientRect().top;
    const delta = rowTop - paneTop;
    if (delta < 0 || delta > pane.clientHeight - row.offsetHeight) pane.scrollTop += delta - 8;
  }, [selected?.id, filtered.length]);

  useEffect(() => {
    const mapChanged = prevNavRef.current.id !== selected?.id || prevNavRef.current.missing !== missing;
    prevNavRef.current = { id: selected?.id, missing };
    if (mapChanged || focusDetail.current) {
      const pane = detailPaneRef.current;
      const rect = pane && pane.offsetParent !== null ? pane.getBoundingClientRect() : undefined;
      if (rect && rect.top < STICKY_TOP_OFFSET) {
        window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - STICKY_TOP_OFFSET), behavior: 'auto' });
      }
    }
    if (!focusDetail.current) return;
    focusDetail.current = false;
    detailRef.current?.focus({ preventScroll: true });
  }, [selected?.id, missing, showDetail, location.key]);

  useBrowserLayoutEffect(() => {
    const prev = prevDetailRef.current;
    prevDetailRef.current = { raw, id: raw !== null ? selected?.id : undefined };
    if (prev.raw === null || raw !== null) return;
    const pane = detailPaneRef.current;
    if (pane && pane.offsetParent !== null) return;
    returnFocus.current = prev.id ?? '';
    if (prev.id) setImplicitId(prev.id);
  }, [raw, selected?.id]);

  useEffect(() => {
    const want = returnFocus.current;
    if (want === null || showDetail) return;
    if (want && selected?.id !== want && filtered.some((map) => map.id === want)) return;
    returnFocus.current = null;
    const row = want ? listRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') : null;
    const target = row ?? searchRef.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  });

  useEffect(() => {
    if (!popFocusReadyRef.current) {
      popFocusReadyRef.current = true;
      return;
    }
    if (navigationType !== 'POP' || returnFocus.current !== null) return;
    const active = document.activeElement as HTMLElement | null;
    const focusLost = !active || active === document.body || active.offsetParent === null;
    if (!focusLost) return;
    if (showDetail) {
      detailRef.current?.focus({ preventScroll: true });
      return;
    }
    const row = listRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    (row ?? searchRef.current)?.focus({ preventScroll: true });
  }, [navigationType, showDetail, selected?.id]);

  const chooseMap = (id: string) => {
    focusDetail.current = true;
    setReselectToken((n) => n + 1);
    setParams(new URLSearchParams({ map: id }), {
      state: raw === null ? withMapsFromList(location.state) : withoutMapsFromList(location.state),
    });
  };

  const openArenaForSize = (size: '2v2' | '3v3' | '4v4') => {
    focusDetail.current = true;
    setReselectToken((n) => n + 1);
    setParams(new URLSearchParams({ map: 'arena', size }), {
      state: withoutMapsFromList(location.state),
    });
  };

  const retarget = (nextQuery: string, nextGroup: string) => {
    const nextFiltered = catalog.maps.filter((map) => (nextGroup === 'all' || map.group === nextGroup) && mapMatchesQuery(map, nextQuery));
    const next = selectMap({
      raw,
      filteredIds: nextFiltered.map((map) => map.id),
      knownIds: KNOWN_IDS,
      implicitId,
    });
    if (next.implicitId !== implicitId) setImplicitId(next.implicitId);
    if (next.kind === 'map' && next.replaceParam) {
      const nextParams = new URLSearchParams({ map: next.id });
      setParams(nextParams, { replace: true, state: location.state });
    }
    setQuery(nextQuery);
    setGroup(nextGroup);
  };

  const showDirectory = () => {
    if (isMapsFromList(location.state)) navigate(-1);
    else setParams(new URLSearchParams(), { replace: true, state: withoutMapsFromList(location.state) });
  };

  const clearFilters = () => retarget('', 'all');

  return (
    <section className={`pane map-guide${showDetail ? ' is-detail' : ' is-list'}`}>
      <CatalogShell
        current="maps"
        title="标准随机地图"
        en="Maps"
        metricUnit="张标准随机地图"
        metricNote="AoE2 Companion 固定版本"
        descriptionClassName="map-source"
        description={
          <>
            图像与官方说明来自{' '}
            <a href="https://app.aoe2companion.com/" target="_blank" rel="noopener noreferrer">
              AoE2 Companion
            </a>
            。预览用于辨认地形，实际布局随版本和随机种子变化；这里不表示当前天梯地图池。
          </>
        }
        mobileDetailCrumbs={showDetail}
        toolbar={
          <>
            <div className="map-filters ds-card ds-wrap">
              <label className="map-search">
                <span>搜索地图</span>
                <span className="map-search-wrap">
                  <Icon name="search" />
                  <input
                    ref={searchRef}
                    type="search"
                    value={query}
                    placeholder="黑森林、Black Forest、BF"
                    onChange={(event) => retarget(event.target.value, group)}
                  />
                </span>
              </label>
              <div className="map-filter-row ds-row">
                <label>
                  <span>地图类型</span>
                  <select value={group} onChange={(event) => retarget(query, event.target.value)}>
                    <option value="all">全部类型</option>
                    {Object.entries(GROUPS).map(([key, label]) => (
                      <option value={key} key={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" onClick={clearFilters}>
                  清除筛选
                </button>
              </div>
            </div>
            <p className="note map-result-count" role="status">
              {filtered.length ? (
                <>
                  显示{' '}
                  <span className="num nw">
                    {filtered.length} / {catalog.maps.length} 张
                  </span>
                  地图
                </>
              ) : (
                '没有匹配的地图，请换一个名称或清除筛选。'
              )}
            </p>
          </>
        }
      />
      <div className="map-workspace">
        <div className="map-list-pane" ref={listRef}>
          {filtered.length > 0 && (
            <nav className="map-catalog" id="map-list" aria-label="选择地图">
              {filtered.map((map) => (
                <button
                  type="button"
                  key={map.id}
                  aria-label={mapName(map)}
                  aria-pressed={selected?.id === map.id}
                  aria-controls={selected ? 'map-details' : undefined}
                  onClick={() => chooseMap(map.id)}
                >
                  <img src={`${import.meta.env.BASE_URL}${map.preview.image}`} width="48" height="48" loading="lazy" alt="" />
                  <span className="map-row-meta ds-stack-md">
                    <span className="map-row-zh">{map.name}</span>
                    <span className="map-row-en" lang="en">
                      {map.en}
                    </span>
                    <span className="map-row-tags ds-wrap">
                      <span className="map-tag">{GROUPS[map.group] ?? GROUPS.other}</span>
                    </span>
                  </span>
                </button>
              ))}
            </nav>
          )}
        </div>
        {(selected || missing) && (
          <div className="map-detail-pane" ref={detailPaneRef}>
            <button type="button" className="map-back" onClick={showDirectory}>
              <Icon name="arrow-left" />
              返回目录
            </button>
            {missing && (
              <p className="map-missing ds-tone-bad" role="alert">
                链接里的地图不存在
              </p>
            )}
            {selected && (
              <article id="map-details" ref={detailRef} aria-label={mapName(selected)} tabIndex={-1} data-map-id={selected.id}>
                <div className="map-detail-head ds-row-wrap-between">
                  <h3 className="map-detail-title ds-wrap">
                    {selected.name} <span className="map-english">{selected.en}</span>
                    <span className="map-tag">{GROUPS[selected.group] ?? GROUPS.other}</span>
                    {physicalModel && <span className="map-tag map-tag-model nw">{multiSizeSupported ? '1v1–4v4 物理模型' : '1v1 物理模型'}</span>}
                  </h3>
                  {physicalModel && (
                    <div className="map-detail-actions ds-row">
                      <button type="button" className="map-share-btn ds-subcard ds-row-sm" onClick={handleCopyAnalysisLink}>
                        <Icon name={share.copied ? 'check' : 'link'} className="ic" />
                        <span>{share.copied ? '已复制分析链接' : '复制分析链接'}</span>
                      </button>
                    </div>
                  )}
                </div>
                {physicalModel && (
                  <>
                    <span className="share-link-status" {...share.statusProps}>
                      {share.status}
                    </span>
                    {share.manualLink && (
                      <div className="share-link-manual map-share-manual">
                        <label>
                          <span>{share.status}</span>
                          <input type="text" readOnly value={share.manualLink} aria-label="完整分析链接" onFocus={(e) => e.currentTarget.select()} />
                        </label>
                      </div>
                    )}
                  </>
                )}
                {unmodeledTeamSize && (
                  <div className="map-unmodeled-size-bar ds-surface-2 ds-row-wrap-between" role="status" data-testid="map-unmodeled-size-notice">
                    <div className="map-unmodeled-size-copy">
                      <Icon name="info" className="ic" />
                      <span>
                        「{selected.name}」暂未建立 <span className="num nw">{unmodeledTeamSize}</span> 物理模型；当前仅「竞技场」支持{' '}
                        <span className="num nw">1v1–4v4</span> 多规模物理建模工作台。
                      </span>
                    </div>
                    <button type="button" className="map-unmodeled-size-cta nw" onClick={() => openArenaForSize(unmodeledTeamSize)}>
                      查看竞技场 <span className="num nw">{unmodeledTeamSize}</span> 模型
                    </button>
                  </div>
                )}
                <div className="map-overview">
                  <figure>
                    <img
                      src={`${import.meta.env.BASE_URL}${selected.preview.image}`}
                      width={selected.preview.width}
                      height={selected.preview.height}
                      alt={`${mapName(selected)}地图预览`}
                    />
                    <figcaption className="note">{mapName(selected)} · 地形示意</figcaption>
                  </figure>
                  <div>
                    <h4>地图特点</h4>
                    <p>{selected.description}</p>
                    <h4>地形与侦察</h4>
                    <p>{selected.scouting}</p>
                    <h4>开局参考</h4>
                    <p>{selected.opening}</p>
                  </div>
                </div>
                {shouldMountWorkbench && physicalModel && (
                  <Suspense
                    fallback={
                      <p className="note map-wb-fallback" role="status">
                        {physicalModel.topology.enclosedKind === 'open' ? '正在加载 1v1 开放图物理建模工作台…' : '正在加载地图物理建模工作台…'}
                      </p>
                    }
                  >
                    <LazyMapPhysicalWorkbench
                      key={selected.id}
                      mapId={selected.id}
                      model={physicalModel}
                      availableSizes={availableSizes}
                      params={params}
                      onUpdateParams={handleWorkbenchParams}
                      shareSearchRef={shareSearchRef}
                      reselectToken={reselectToken}
                    />
                  </Suspense>
                )}
                <details className="map-detail-provenance">
                  <summary>来源与核对日期</summary>
                  <ul>
                    <li>
                      <a href={selected.preview.sourceUrl} target="_blank" rel="noopener noreferrer">
                        AoE2 Companion · {mapName(selected)}预览图（固定版本）
                      </a>
                    </li>
                    <li>
                      <a href={catalog.meta.sourceUrls.zh} target="_blank" rel="noopener noreferrer">
                        AoE2 Companion · 中文地图名称与说明
                      </a>
                    </li>
                    <li>
                      <a href={catalog.meta.sourceUrls.en} target="_blank" rel="noopener noreferrer">
                        AoE2 Companion · 英文地图名称与说明
                      </a>
                    </li>
                  </ul>
                  <p className="note">
                    名称、地图说明与图片于{' '}
                    <time className="nw" dateTime={catalog.meta.checkedAt}>
                      {catalog.meta.checkedAt}
                    </time>{' '}
                    核对。侦察与开局提示为本站整理，具体布局和资源以游戏内侦察为准。游戏图像及地图说明 © Microsoft。
                  </p>
                </details>
              </article>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
