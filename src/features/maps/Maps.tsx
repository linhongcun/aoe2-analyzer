import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { civByEn } from '../../data';
import { buildOrders } from '../../data/buildOrders';
import { MAP_CATALOG as catalog } from '../../data/mapCatalog';
import { getMapCivMechanics, getMapCivMechanicsCount, getMapTacticsCount, hasMapCivContent, hasMapTactics } from '../../data/mapTacticsIndex';
import { MAP_STATS_KEYS } from '../../domain/ladderQuery';
import { DEFAULT_MAP_TACTICS_FILTERS, decodeMapTacticsQuery, encodeMapTacticsQuery } from '../../domain/mapTactics';
import { resolveMapTacticReturnLanding } from '../../domain/mapTacticReturn';
import { CivIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';
import { Breadcrumbs } from '../../shared/ui/layout';
import { readMapTacticReturnSnapshots } from '../../shared/utils/mapTacticReturnStorage';
import { readReturnHistoryEntry } from '../../shared/utils/returnHistoryEntry';
import { MapLadderRecommendations } from './components/MapLadderRecommendations';
import { MapTacticsLoader } from './components/MapTacticsLoader';
import { mapGuides } from './guides';
import { mapMatchesQuery, selectMap } from './mapSelection';
import { getMapDetailJumpLabel, getMapTacticsPresentation, getMapTopicBadges } from './mapTacticsPresentation';
import { migrateMapListHold, resolveMapSurface, tokenForRaw, withMapListHold, withoutMapListHold } from './mapListHold';
import { MapPositions } from './MapPositions';
import SuddenDessaster3 from './SuddenDessaster3';
import SuddenDessasterMechanics from './SuddenDessasterMechanics';
import SuddenDessasterWatch from './SuddenDessasterWatch';
import { mapHref, useMapEntryWriter, type WriteMapTactics } from './useMapEntryWriter';
import { useMapStatsNavigation } from './useMapStatsNavigation';
import './maps.css';
import './components/map-guide-label.css';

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
const TACTICS_ANCHOR_ID = 'map-tactics';

function clearStatsOrigin(state: unknown) {
  if (!state || typeof state !== 'object') return state;
  const next = { ...state } as Record<string, unknown>;
  delete next.mapStatsOrigin;
  return next;
}

function topicBadgesForMap(mapId: string): string[] {
  return getMapTopicBadges({ hasTactics: hasMapTactics(mapId), tacticsCount: getMapTacticsCount(mapId), mechanics: getMapCivMechanics(mapId) });
}

function focusMechanicAnchor(civEn: string): boolean {
  const anchor = document.getElementById(`map-mechanic-${civEn}`);
  const heading = anchor?.querySelector<HTMLElement>('h5[tabindex="-1"]');
  if (!anchor || !heading) return false;
  const reducedMotion =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  anchor.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
  heading.focus({ preventScroll: true });
  return true;
}

function readMapArrival(location: ReturnType<typeof useLocation>, action: ReturnType<typeof useNavigationType>) {
  const { key: entryKey, idx: entryIdx } = readReturnHistoryEntry();
  const search = new URLSearchParams(location.search);
  const visit = resolveMapTacticReturnLanding(readMapTacticReturnSnapshots(), {
    action,
    state: location.state,
    entryKey,
    entryIdx,
    search,
    knownIds: KNOWN_IDS,
  });
  return { location, visit, returnedImplicitId: search.has('map') ? undefined : visit?.mapId };
}

export default function Maps() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const raw = params.get('map');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  const [implicitId, setImplicitId] = useState(KNOWN_IDS[0] ?? '');
  // Keep the arrival stable while the lazy card consumes its visit. A different location must qualify independently.
  const [arrival, setArrival] = useState(() => readMapArrival(location, navigationType));
  if (arrival.location !== location) setArrival(readMapArrival(location, navigationType));
  const activeImplicitId = arrival.returnedImplicitId ?? implicitId;
  const focusDetail = useRef(false);
  const focusList = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const detailPaneRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const popFocusReadyRef = useRef(false);
  const pendingMechanicJumpRef = useRef<{ mapId: string; civEn: string } | null>(null);
  const filtered = catalog.maps.filter((map) => (group === 'all' || map.group === group) && mapMatchesQuery(map, query));
  const selection = selectMap({ raw, filteredIds: filtered.map((map) => map.id), knownIds: KNOWN_IDS, implicitId: activeImplicitId });
  const selected = selection.kind === 'map' ? catalog.maps.find((map) => map.id === selection.id) : undefined;
  const missing = selection.kind === 'missing';
  const guide = selected ? mapGuides[selected.id] : undefined;
  const hasTactics = selected ? hasMapTactics(selected.id) : false;
  const tacticsCount = selected ? getMapTacticsCount(selected.id) : 0;
  const mechanicsCount = selected ? getMapCivMechanicsCount(selected.id) : 0;
  const mechanics = selected ? getMapCivMechanics(selected.id) : [];
  const hasCivContent = selected ? hasMapCivContent(selected.id) : false;
  const topicPresentation = selected ? getMapTacticsPresentation({ mapId: selected.id, mapNameZh: selected.name, hasTactics, mechanicsCount }) : null;
  const detailJumpLabel = selected ? getMapDetailJumpLabel({ hasTactics, tacticsCount, mechanics }) : null;
  const surface = resolveMapSurface({ raw, state: location.state, hasDetailTarget: Boolean(selected || missing) });
  const showDetail = surface === 'detail';
  // Issue 1571 / 1633：仅因隐式 arena 战术筛选补写 map=arena 导致 showDetail 翻转时，不把整页/详情弹回顶部
  const prevNavRef = useRef<{ id: string | undefined; missing: boolean }>({ id: selected?.id, missing });
  const skipScrollResetRef = useRef(false);
  const handleBeforeSyncMapParam = useCallback(() => {
    skipScrollResetRef.current = true;
  }, []);
  const writer = useMapEntryWriter(location, selected?.id, showDetail);
  const writeTactics: WriteMapTactics = useCallback(
    (mapId, update) => {
      writer.submit({
        mapId,
        detail: true,
        apply({ location: current }) {
          const base = new URLSearchParams(current.search);
          if (base.has('map') && base.get('map') !== mapId) return;
          const edit = update(base);
          const canonical = !(edit instanceof URLSearchParams);
          const next = canonical ? edit.params : edit;
          if (base.toString() === next.toString()) return;
          return {
            href: mapHref(next),
            replace: true,
            canonicalTactics: canonical,
            state: migrateMapListHold(current.state, base, next),
            before: handleBeforeSyncMapParam,
          };
        },
      });
    },
    [writer, handleBeforeSyncMapParam],
  );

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
    const skipScroll = skipScrollResetRef.current && !mapChanged && !focusDetail.current;
    skipScrollResetRef.current = false;
    if (!skipScroll && (mapChanged || focusDetail.current)) {
      const rect = detailPaneRef.current?.getBoundingClientRect();
      if (rect && rect.top < STICKY_TOP_OFFSET) {
        window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - STICKY_TOP_OFFSET), behavior: 'auto' });
      }
    }
    if (!focusDetail.current) return;
    focusDetail.current = false;
    detailRef.current?.focus({ preventScroll: true });
  }, [selected?.id, missing, showDetail]);

  useEffect(() => {
    if (showDetail || !focusList.current) return;
    focusList.current = false;
    const row = listRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    const target = row ?? searchRef.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  }, [showDetail]);

  useEffect(() => {
    if (!popFocusReadyRef.current) {
      popFocusReadyRef.current = true;
      return;
    }
    if (navigationType !== 'POP') return;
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
    writer.submit({
      mapId: selected?.id,
      seal: true,
      apply({ location: current, mapId }) {
        const sameMap = mapId === id;
        const next = sameMap ? new URLSearchParams(current.search) : new URLSearchParams();
        next.set('map', id);
        const state = withoutMapListHold(sameMap ? current.state : clearStatsOrigin(current.state));
        return {
          href: mapHref(next),
          state,
          replace: false,
          before: () => {
            pendingMechanicJumpRef.current = null;
            focusDetail.current = true;
          },
        };
      },
    });
  };
  const retarget = (nextQuery: string, nextGroup: string) => {
    const nextFiltered = catalog.maps.filter((map) => (nextGroup === 'all' || map.group === nextGroup) && mapMatchesQuery(map, nextQuery));
    const filteredIds = nextFiltered.map((map) => map.id);
    writer.submit({
      mapId: selected?.id,
      seal: Boolean(selected && !filteredIds.includes(selected.id)),
      apply({ location: current, mapId }) {
        const base = new URLSearchParams(current.search);
        const next = selectMap({ raw: base.get('map'), filteredIds, knownIds: KNOWN_IDS, implicitId: mapId ?? activeImplicitId });
        setArrival((previous) => {
          if (previous.location !== current) return previous;
          const visit = next.kind === 'map' && next.id === previous.visit?.mapId ? previous.visit : null;
          return previous.returnedImplicitId || visit !== previous.visit ? { ...previous, returnedImplicitId: undefined, visit } : previous;
        });
        setImplicitId(next.implicitId);
        setQuery(nextQuery);
        setGroup(nextGroup);
        if (next.kind === 'map' && next.replaceParam) {
          const nextParams = new URLSearchParams({ map: next.id });
          return { href: mapHref(nextParams), replace: true, state: migrateMapListHold(clearStatsOrigin(current.state), base, nextParams) };
        }
        if (next.kind === 'map' && mapId && next.id !== mapId) {
          const nextParams = encodeMapTacticsQuery(base, DEFAULT_MAP_TACTICS_FILTERS);
          for (const key of MAP_STATS_KEYS) nextParams.delete(key);
          if (nextParams.toString() !== base.toString()) return { href: mapHref(nextParams), replace: true, state: clearStatsOrigin(current.state) };
        }
      },
    });
  };
  const showDirectory = () => {
    writer.submit({
      id: 'directory',
      mapId: selected?.id,
      seal: 'directory',
      apply({ location: current, entry, mapId }) {
        const raw = new URLSearchParams(current.search).get('map');
        return {
          href: entry.href,
          replace: true,
          state: withMapListHold(current.state, tokenForRaw(raw)),
          before: () => {
            focusList.current = true;
            if (raw === null && mapId) setImplicitId(mapId);
          },
        };
      },
    });
  };
  const { changeStats, openStats } = useMapStatsNavigation(writer, selected?.id, detailPaneRef, handleBeforeSyncMapParam);
  const clearFilters = () => retarget('', 'all');
  useEffect(() => {
    const abandonJumpOutsideTactics = (event: Event) => {
      if (event.target instanceof Element && !event.target.closest(`#${TACTICS_ANCHOR_ID}`)) pendingMechanicJumpRef.current = null;
    };
    document.addEventListener('focusin', abandonJumpOutsideTactics);
    document.addEventListener('pointerdown', abandonJumpOutsideTactics);
    return () => {
      document.removeEventListener('focusin', abandonJumpOutsideTactics);
      document.removeEventListener('pointerdown', abandonJumpOutsideTactics);
    };
  }, []);
  const jumpToTactics = () => {
    const soleMechanic = selected && !hasTactics && mechanics.length === 1 ? mechanics[0] : undefined;
    if (soleMechanic) {
      if (focusMechanicAnchor(soleMechanic.civEn)) {
        pendingMechanicJumpRef.current = null;
        return;
      }
      pendingMechanicJumpRef.current = { mapId: selected!.id, civEn: soleMechanic.civEn };
      const { filters } = decodeMapTacticsQuery(params, { hasTactics: false });
      if (filters.civ && filters.civ !== soleMechanic.civEn)
        writeTactics(selected!.id, (current) => {
          const { filters: latest } = decodeMapTacticsQuery(current, { hasTactics: false });
          if (!latest.civ || latest.civ === soleMechanic.civEn) return current;
          const next = new URLSearchParams(current);
          next.delete('civ');
          return next;
        });
    } else {
      pendingMechanicJumpRef.current = null;
    }
    const target = document.getElementById(TACTICS_ANCHOR_ID);
    if (!target) return;
    const reducedMotion =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
    const retry = target.querySelector<HTMLButtonElement>('[data-testid="map-tactics-error"] .mt-retry-btn');
    (retry ?? target).focus({ preventScroll: true });
  };

  const handleTacticsContentReady = useCallback((readyMapId: string) => {
    const pending = pendingMechanicJumpRef.current;
    if (!pending || pending.mapId !== readyMapId) return;
    pendingMechanicJumpRef.current = null;
    focusMechanicAnchor(pending.civEn);
  }, []);

  return (
    <section className={`pane map-guide${showDetail ? ' is-detail' : ' is-list'}`}>
      <Breadcrumbs />
      <div className="map-head">
        <h1 className="page-heading">地图与开局</h1>
        <p className="note map-source">
          图像和地图说明来自{' '}
          <a href="https://app.aoe2companion.com/" target="_blank" rel="noopener noreferrer">
            AoE2 Companion
          </a>
          。预览用于辨认地形，实际布局随版本和随机种子变化；这里不表示当前天梯地图池。
        </p>
      </div>
      <div className="map-filters">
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
        <div className="map-filter-row">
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
      <div className="map-workspace">
        <div className="map-list-pane" ref={listRef}>
          {filtered.length > 0 && (
            <nav className="map-catalog" id="map-list" aria-label="选择地图">
              {filtered.map((map) => {
                const topicBadges = topicBadgesForMap(map.id);
                const topicDescription = topicBadges.length > 0 ? `map-topic-${map.id}` : undefined;
                return (
                  <button
                    type="button"
                    key={map.id}
                    aria-label={mapName(map)}
                    aria-describedby={topicDescription}
                    aria-pressed={selected?.id === map.id}
                    aria-controls={selected ? 'map-details' : undefined}
                    onClick={() => chooseMap(map.id)}
                  >
                    <img src={`${import.meta.env.BASE_URL}${map.preview.image}`} width="48" height="48" loading="lazy" alt="" />
                    <span className="map-row-meta">
                      <span className="map-row-zh">{map.name}</span>
                      <span className="map-row-en" lang="en">
                        {map.en}
                      </span>
                      <span className="map-row-tags">
                        <span className="map-tag">{GROUPS[map.group] ?? GROUPS.other}</span>
                        {mapGuides[map.id] && <span className="map-tag map-tag-guide">指南</span>}
                        {topicBadges.length > 0 && (
                          <span className="map-tag map-tag-topic" id={`map-topic-${map.id}`}>
                            {topicBadges[0]}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                );
              })}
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
              <p className="map-missing" role="alert">
                链接里的地图不存在
              </p>
            )}
            {selected && (
              <article id="map-details" ref={detailRef} aria-label={mapName(selected)} tabIndex={-1} data-map-id={selected.id}>
                <div className="map-detail-head">
                  <h3 className="map-detail-title">
                    {selected.name} <span className="map-english">{selected.en}</span>
                    <span className="map-tag">{GROUPS[selected.group] ?? GROUPS.other}</span>
                    {guide && <span className="map-tag map-tag-guide">指南</span>}
                  </h3>
                  {hasCivContent && (
                    <button type="button" className="map-detail-jump" onClick={jumpToTactics}>
                      <span>
                        {!hasTactics && mechanics.length === 1 ? (
                          detailJumpLabel
                        ) : hasTactics && mechanicsCount > 0 ? (
                          <>
                            直达战术与机制（<span className="num nw">{tacticsCount} 条</span> · <span className="num nw">{mechanicsCount} 项</span>）
                          </>
                        ) : hasTactics ? (
                          <>
                            直达战术库（<span className="num nw">{tacticsCount} 条</span>）
                          </>
                        ) : (
                          <>
                            直达文明机制（<span className="num nw">{mechanicsCount} 项</span>）
                          </>
                        )}
                      </span>
                      <Icon name="arrow-down" />
                    </button>
                  )}
                </div>
                {selected.id === 'arabia' && <MapLadderRecommendations params={params} onChange={changeStats} onOpen={openStats} />}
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
                    {guide && (
                      <>
                        <h4>资源特点</h4>
                        <p>{guide.resources}</p>
                      </>
                    )}
                  </div>
                </div>
                <h4>开局参考</h4>
                <p>{guide?.opening ?? selected.opening}</p>
                {guide && (
                  <>
                    <div className="map-links">
                      {guide.builds.map((id) => (
                        <Link key={id} to={`/builds?bo=${id}`}>
                          {buildOrders.find((order) => order.id === id)?.name.zh}
                        </Link>
                      ))}
                    </div>
                    {selected.id === 'islands' && (
                      <section aria-label="码头与渔船经济">
                        <h4>码头与渔船经济</h4>
                        <p>混合图速封参考：先建一座码头，安排三艘渔船，再以封建军舰保护捕鱼。村民数、渔船数与总人口要分开读，渔船也占人口。</p>
                        <p>
                          第一个码头放在可持续捕鱼且容易保护的位置。补码头前先检查木材和持续造船能力；一开始连铺多个空码头会挤占经济。保持造房，受攻击时把渔船撤到军舰保护范围，失去水域后及时转农田。
                        </p>
                        <p>
                          <a href="https://aoebuddy.com/build-orders/18-fishing-ship-build" target="_blank" rel="noopener noreferrer">
                            查看已核对的单码头速封流程（外部）
                          </a>
                        </p>
                      </section>
                    )}
                    <h4>{hasTactics ? '入门示例文明' : '推荐文明'}</h4>
                    <ul className="map-civs">
                      {guide.civs.map(([id, why]) => (
                        <li key={id}>
                          <Link to={`/civ/${id}`}>
                            <CivIcon alt="" c={{ en: id }} />
                            {civByEn(id)?.zh}
                          </Link>
                          <span>：{why}</span>
                        </li>
                      ))}
                    </ul>
                    {hasCivContent && <p className="map-tactics-intro-guide">{topicPresentation?.intro}</p>}
                  </>
                )}
                {hasCivContent && (
                  <MapTacticsLoader
                    mapId={selected.id}
                    mapNameZh={selected.name}
                    returnVisit={arrival.visit}
                    writeTactics={writeTactics}
                    beforeTool={writer.beforeTool}
                    onContentReady={handleTacticsContentReady}
                  />
                )}
                <MapPositions mapId={selected.id} />
                <details>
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
                    {guide?.sources.map(([name, url]) => (
                      <li key={url}>
                        <a href={url} target="_blank" rel="noopener noreferrer">
                          {name}
                        </a>
                      </li>
                    ))}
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
      <details className="map-sd3" data-testid="map-sd3">
        <summary>赛事地图专题（SD3，本届已结束）</summary>
        <SuddenDessasterWatch />
        <SuddenDessaster3 />
        <SuddenDessasterMechanics />
      </details>
    </section>
  );
}
