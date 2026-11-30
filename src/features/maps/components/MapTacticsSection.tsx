/**
 * Issue 1571 / 1649：地图战术库与文明专属机制主容器（由 MapTacticsLoader 按需动态导入）。
 * 严守三条门禁：① 合法加载（含隐式 arena）挂载不写 URL；
 * ② 战术写入由地图条目协调器提交，在实际写入前通知以抑制弹回顶部；
 * ③ 纯 React state 驱动 invalidNotice（零渲染期 ref、零 useEffect 内 setState），并在游牧态严格跳过 filterMapTactics。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { civByEn } from '../../../data';
import { getMapCivMechanics, getMapCivMechanicsCount, type MapCivMechanicMeta } from '../../../data/mapTacticsIndex';
import {
  DEFAULT_MAP_TACTICS_FILTERS,
  decodeMapTacticsQuery,
  deriveRelatedTricks,
  encodeMapTacticsQuery,
  filterMapTactics,
  getTacticCivMatches,
  resolveJumpFilters,
  type MapTacticEntry,
  type MapTacticToolLink,
  type MapTacticsCollection,
  type MapTacticsFilters as FiltersState,
} from '../../../domain/mapTactics';
import { restorableExpandedTacticIds, type MapTacticReturnSnapshot } from '../../../domain/mapTacticReturn';
import { Icon } from '../../../shared/ui/Icon';
import { captureMapTacticReturnSnapshot, consumeStoredMapTacticReturnSnapshot, getMapTacticReturnSnapshot } from '../../../shared/utils/mapTacticReturnStorage';
import { markReturnHistoryEntry } from '../../../shared/utils/returnHistoryEntry';
import { getMapTacticsPresentation } from '../mapTacticsPresentation';
import type { BeforeMapTool, WriteMapTactics } from '../useMapEntryWriter';
import { MapCivMechanicsZone } from './MapCivMechanicsZone';
import { MapTacticCard } from './MapTacticCard';
import { MapTacticsFilters } from './MapTacticsFilters';
import './map-tactics.css';

export interface MapTacticsSectionProps {
  mapId: string;
  mapNameZh: string;
  collection: MapTacticsCollection | null;
  MechanicsSlot?: ComponentType<{ civ: string }>;
  writeTactics: WriteMapTactics;
  beforeTool: BeforeMapTool;
  returnVisit?: MapTacticReturnSnapshot | null;
  /** 受控测试专用：生产路径不传，仍只读静态 index。 */
  mechanicsOverride?: readonly MapCivMechanicMeta[];
}

export default function MapTacticsSection({
  mapId,
  mapNameZh,
  collection,
  MechanicsSlot,
  writeTactics,
  beforeTool,
  returnVisit,
  mechanicsOverride,
}: MapTacticsSectionProps) {
  const hasTactics = collection !== null;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const searchKey = params.toString();
  const decoded = useMemo(() => decodeMapTacticsQuery(params, { hasTactics }), [params, hasTactics]);
  const { filters, hadInvalidParam, needsCanonicalSync } = decoded;

  const cleanedSearch = useMemo(
    () => (hadInvalidParam ? encodeMapTacticsQuery(params, filters, mapId).toString() : null),
    [hadInvalidParam, params, filters, mapId],
  );
  const [bannerSearch, setBannerSearch] = useState<string | null>(cleanedSearch);
  const [prevSearchKey, setPrevSearchKey] = useState(searchKey);

  if (searchKey !== prevSearchKey) {
    setPrevSearchKey(searchKey);
    if (hadInvalidParam) {
      setBannerSearch(cleanedSearch);
    } else if (needsCanonicalSync || (bannerSearch !== null && bannerSearch !== searchKey)) {
      setBannerSearch(null);
    }
  }

  const invalidNotice = hadInvalidParam || (bannerSearch !== null && bannerSearch === searchKey);

  const [jumpNotice, setJumpNotice] = useState('');
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [pendingJumpId, setPendingJumpId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const sectionRef = useRef<HTMLElement>(null);
  const toggleRefs = useRef(new Map<string, HTMLButtonElement>());
  const highlightTimerRef = useRef<number | null>(null);

  // 仅当 URL 携带非法筛选参数或需大小写静默规范化时写回；合法加载严格 0 次调用 setParams
  useEffect(() => {
    if (hadInvalidParam || needsCanonicalSync) {
      writeTactics(mapId, (current) => {
        const latest = decodeMapTacticsQuery(current, { hasTactics });
        if (!latest.hadInvalidParam && !latest.needsCanonicalSync) return current;
        const params = encodeMapTacticsQuery(current, latest.filters, mapId);
        return latest.hadInvalidParam ? params : { params, canonical: true };
      });
    }
  }, [hadInvalidParam, needsCanonicalSync, params, hasTactics, mapId, writeTactics]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const tactics = useMemo(() => collection?.tactics ?? [], [collection]);
  const mechanics = useMemo(() => mechanicsOverride ?? getMapCivMechanics(mapId), [mapId, mechanicsOverride]);
  const presentation = useMemo(
    () => getMapTacticsPresentation({ mapId, mapNameZh, hasTactics, mechanicsCount: getMapCivMechanicsCount(mapId) }),
    [mapId, mapNameZh, hasTactics],
  );
  const mechanicCivSet = useMemo(() => new Set(mechanics.map((m) => m.civEn)), [mechanics]);
  const isPureSingleMechanic = !hasTactics && mechanics.length === 1;
  const pureSingleDefaultCiv = isPureSingleMechanic && !filters.civ ? (mechanics[0]?.civEn ?? '') : '';
  const effectiveSelectedCiv = pureSingleDefaultCiv || filters.civ;
  const isMechanicCiv = Boolean(effectiveSelectedCiv && mechanicCivSet.has(effectiveSelectedCiv));
  const showSelectedMechanic = isMechanicCiv && (!hasTactics || filters.role !== 'counter');
  const matchedMechanicsCount = showSelectedMechanic ? 1 : 0;

  const relatedByFramework = useMemo(() => deriveRelatedTricks(tactics), [tactics]);
  const tacticTitleById = useMemo(() => new Map(tactics.map((item) => [item.id, item.title] as const)), [tactics]);
  const filtered = useMemo(() => (hasTactics ? filterMapTactics(tactics, filters) : null), [hasTactics, tactics, filters]);
  const filteredItems = filtered?.items;

  const registerToggleRef = useCallback((id: string, el: HTMLButtonElement | null) => {
    if (el) toggleRefs.current.set(id, el);
    else toggleRefs.current.delete(id);
  }, []);
  const commitFilters = useCallback(
    (next: FiltersState, preserveJumpNotice = false) => {
      setBannerSearch(null);
      if (!preserveJumpNotice) setJumpNotice('');
      writeTactics(mapId, (current) => encodeMapTacticsQuery(current, next, mapId));
    },
    [mapId, writeTactics],
  );

  const resetFilters = useCallback(() => {
    commitFilters(DEFAULT_MAP_TACTICS_FILTERS);
  }, [commitFilters]);

  const handleSelectMechanicCiv = useCallback(
    (civEn: string) => {
      commitFilters({ ...DEFAULT_MAP_TACTICS_FILTERS, civ: civEn });
    },
    [commitFilters],
  );

  const handleOpenTool = (tactic: MapTacticEntry, tool: MapTacticToolLink, link: HTMLAnchorElement) => {
    beforeTool(mapId, ({ location: confirmed }) => {
      if (!link.isConnected) return;
      const entry = markReturnHistoryEntry();
      captureMapTacticReturnSnapshot({
        id: entry.key,
        originKey: entry.key,
        originIdx: entry.idx,
        mapId,
        mapNameZh,
        originSearch: new URLSearchParams(confirmed.search).toString(),
        expandedIds: [...expandedIds],
        originTacticId: tactic.id,
        originTacticTitle: tactic.title,
        toolPathname: tool.to.split(/[?#]/u)[0] || '/',
      });
      navigate(tool.to, { state: { mapTacticReturnId: entry.key } });
    });
  };

  useEffect(() => {
    if (!collection || !returnVisit || returnVisit.mapId !== mapId) return;
    const frame = window.requestAnimationFrame(() => {
      // The visit may have expired while the correct collection was loading.
      const snapshot = getMapTacticReturnSnapshot(returnVisit.id);
      if (!snapshot) return;
      const ids = restorableExpandedTacticIds(snapshot, collection);
      consumeStoredMapTacticReturnSnapshot(snapshot.id);
      if (ids.length === 0) return;
      setExpandedIds(new Set(ids));
      setPendingJumpId(snapshot.originTacticId);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [collection, mapId, returnVisit]);

  const handleToggle = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleJump = useCallback(
    (targetId: string) => {
      const target = tactics.find((item) => item.id === targetId);
      if (!target) return;
      const { nextFilters, relaxedLabels } = resolveJumpFilters(target, filters);
      if (relaxedLabels.length > 0) {
        setJumpNotice(`已自动放宽冲突的「${relaxedLabels.join('、')}」筛选并定位到「${target.title}」。`);
        commitFilters(nextFilters, true);
      } else {
        setJumpNotice(`已定位并展开「${target.title}」。`);
      }
      setExpandedIds((prev) => {
        if (prev.has(targetId)) return prev;
        const next = new Set(prev);
        next.add(targetId);
        return next;
      });
      setPendingJumpId(targetId);
    },
    [tactics, filters, commitFilters],
  );

  useEffect(() => {
    if (!pendingJumpId) return;
    const targetId = pendingJumpId;
    const frame = window.requestAnimationFrame(() => {
      const cardEl = sectionRef.current?.querySelector<HTMLElement>(`[data-tactic-id="${targetId}"]`);
      if (!cardEl) return;
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      const behavior: ScrollBehavior = reducedMotion ? 'auto' : 'smooth';
      cardEl.scrollIntoView({ block: 'start', behavior });
      toggleRefs.current.get(targetId)?.focus({ preventScroll: true });
      setHighlightedId(targetId);
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedId((cur) => (cur === targetId ? null : cur));
      }, 1800);
      setPendingJumpId(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingJumpId, filteredItems]);

  const sectionTitle = presentation.title;
  const sectionSubtitle = presentation.subtitle;

  const verifiedBadgeText = collection ? `${collection.dataVersion.replace(/^DE Update\s+/u, 'DE ')} 核验` : '';
  const selectedCivZh = filters.civ ? (civByEn(filters.civ)?.zh ?? filters.civ) : '';
  const isUnfilteredOverview = !filters.civ && filters.tier === 'all' && filters.age === 'all';
  const showMechanicMildNote = isMechanicCiv && filters.role !== 'counter' && filters.tier === 'all' && filters.age === 'all';

  return (
    <section ref={sectionRef} id="map-tactics" tabIndex={-1} className="map-tactics" data-testid="map-tactics" aria-label={sectionTitle}>
      <div className="mt-head">
        <div className="mt-head-title">
          <h4>{sectionTitle}</h4>
          {verifiedBadgeText && (
            <span className="mt-verified-badge">
              <Icon name="check" />
              <span className="num nw">{verifiedBadgeText}</span>
            </span>
          )}
        </div>
        <p className="mt-count" role="status" data-testid="map-tactics-count">
          {hasTactics && filtered !== null ? (
            mechanics.length > 0 && isUnfilteredOverview ? (
              <>
                <span className="num nw">{tactics.length} 条</span>战术（<span className="num nw">{filtered.frameworks.length} 主流</span> ·{' '}
                <span className="num nw">{filtered.tricks.length} 奇招</span>） · <span className="num nw">{mechanics.length} 项</span>文明专属机制
              </>
            ) : showSelectedMechanic ? (
              <>
                <span className="num nw">1 项</span>文明专属机制 · <span className="num nw">{filtered.items.length} 条</span>通用战术
              </>
            ) : (
              <>
                共 <span className="num nw">{filtered.items.length} 条</span>：<span className="num nw">{filtered.frameworks.length} 条</span>主流框架 ·{' '}
                <span className="num nw">{filtered.tricks.length} 条</span>奇招技巧
              </>
            )
          ) : !filters.civ && !isPureSingleMechanic ? (
            <>
              共 <span className="num nw">{mechanics.length} 项</span>文明专属机制 · 通用战术待扩充
            </>
          ) : isMechanicCiv ? (
            <>
              命中 <span className="num nw">1 项</span>文明专属机制
            </>
          ) : (
            '当前文明暂未收录专属机制'
          )}
        </p>
      </div>
      <p className="mt-subtitle">{sectionSubtitle}</p>

      {invalidNotice && (
        <div className="mt-invalid-banner" role="status" data-testid="map-tactics-invalid-banner">
          <Icon name="info" />
          <span>{hasTactics ? '链接中的部分战术筛选参数无效，已自动回退默认选项。' : '链接中的部分筛选参数无效，已自动回退默认选项。'}</span>
        </div>
      )}

      {!isPureSingleMechanic && (
        <MapTacticsFilters
          filters={filters}
          matchedCount={filtered?.items.length ?? 0}
          hasTactics={hasTactics}
          mechanicCivs={mechanicCivSet}
          matchedMechanicsCount={matchedMechanicsCount}
          onChange={(next) => commitFilters(next)}
          onReset={resetFilters}
        />
      )}

      {mechanics.length > 0 && (
        <MapCivMechanicsZone
          mapId={mapId}
          mechanics={mechanics}
          selectedCiv={effectiveSelectedCiv}
          hideSelectedCard={hasTactics && filters.role === 'counter'}
          MechanicsSlot={MechanicsSlot}
          onSelectCiv={handleSelectMechanicCiv}
          focusSelectedCard={!pureSingleDefaultCiv}
        />
      )}

      {jumpNotice && (
        <p className="mt-jump-notice" role="status" data-testid="map-tactics-jump-notice">
          <Icon name="info" />
          <span>{jumpNotice}</span>
        </p>
      )}

      {hasTactics && filtered !== null ? (
        filtered.emptyDiagnosis ? (
          showMechanicMildNote ? (
            <div className="mcm-tactics-mild-note" data-testid="map-tactics-mild-note">
              <div className="mcm-tactics-mild-body">
                <Icon name="info" className="ic" />
                <p className="mcm-tactics-mild-text">已显示{selectedCivZh}的本图专属机制。暂未收录该文明的通用战术。</p>
              </div>
              <button type="button" className="mt-btn-secondary" onClick={resetFilters}>
                <span>
                  查看全部 <span className="num nw">{tactics.length} 条</span>战术
                </span>
              </button>
            </div>
          ) : (
            <div className="mt-empty-card" data-testid="map-tactics-empty">
              <div className="mt-empty-head">
                <Icon name="inbox" />
                <h5>当前筛选条件下暂无匹配战术</h5>
              </div>
              <p className="mt-empty-reason">
                {filtered.emptyDiagnosis.kind === 'unavailable'
                  ? `「${civByEn(filtered.emptyDiagnosis.civ)?.zh ?? filtered.emptyDiagnosis.civ}」在「${filtered.emptyDiagnosis.tacticTitle}」中被列为不可用文明（${filtered.emptyDiagnosis.reason}），当前筛选下无匹配条目。`
                  : '未找到同时满足所选文明、视角、层级与时代条件的战术条目。'}
              </p>
              <div className="mt-empty-actions">
                <button type="button" className="mt-btn-primary" onClick={resetFilters}>
                  <Icon name="rotate-ccw" />
                  <span>
                    重置筛选查看全部 <span className="num nw">{tactics.length} 条</span>
                  </span>
                </button>
                {filters.civ && (
                  <button type="button" className="mt-btn-secondary" onClick={() => commitFilters({ ...DEFAULT_MAP_TACTICS_FILTERS, civ: filters.civ })}>
                    <span>查看「{selectedCivZh}」全部相关战术</span>
                    <Icon name="arrow-right" />
                  </button>
                )}
              </div>
            </div>
          )
        ) : (
          <div className="mt-groups">
            {filtered.frameworks.length > 0 && (
              <div className="mt-group" data-testid="map-tactics-group-framework">
                <div className="mt-group-head">
                  <div className="mt-group-title-row">
                    <h5>主流框架</h5>
                    <span className="mt-group-count is-framework num nw">{filtered.frameworks.length} 条</span>
                  </div>
                  <p className="mt-group-sub">本图常见的开局选择、经济安排与推进路线。</p>
                </div>
                <div className="mt-card-list">
                  {filtered.frameworks.map((tactic) => (
                    <MapTacticCard
                      key={tactic.id}
                      tactic={tactic}
                      expanded={expandedIds.has(tactic.id)}
                      highlighted={highlightedId === tactic.id}
                      activeCiv={filters.civ}
                      civMatches={getTacticCivMatches(tactic, filters.civ, filters.role)}
                      relatedTricks={relatedByFramework.get(tactic.id)}
                      tacticTitleById={tacticTitleById}
                      onToggle={handleToggle}
                      onJump={handleJump}
                      registerToggleRef={registerToggleRef}
                      onOpenTool={handleOpenTool}
                    />
                  ))}
                </div>
              </div>
            )}

            {filtered.tricks.length > 0 && (
              <div className="mt-group" data-testid="map-tactics-group-trick">
                <div className="mt-group-head">
                  <div className="mt-group-title-row">
                    <h5>奇招 / 反制技巧</h5>
                    <span className="mt-group-count is-trick num nw">{filtered.tricks.length} 条</span>
                  </div>
                  <p className="mt-group-sub">依附己方框架、专打敌方框架的信息差与机制变招</p>
                </div>
                <div className="mt-card-list">
                  {filtered.tricks.map((tactic) => (
                    <MapTacticCard
                      key={tactic.id}
                      tactic={tactic}
                      expanded={expandedIds.has(tactic.id)}
                      highlighted={highlightedId === tactic.id}
                      activeCiv={filters.civ}
                      civMatches={getTacticCivMatches(tactic, filters.civ, filters.role)}
                      tacticTitleById={tacticTitleById}
                      onToggle={handleToggle}
                      onJump={handleJump}
                      registerToggleRef={registerToggleRef}
                      onOpenTool={handleOpenTool}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      ) : filters.civ && !isMechanicCiv ? (
        <div className="mt-empty-card" data-testid="map-tactics-empty">
          <div className="mt-empty-head">
            <Icon name="inbox" />
            <h5>
              {mapNameZh}暂未收录「{selectedCivZh}」专属战术与机制
            </h5>
          </div>
          <p className="mt-empty-reason">当前地图仅收录部分文明专属机制；其余文明的专属战术与机制将在后续持续扩充。</p>
          <div className="mt-empty-actions">
            <button type="button" className="mt-btn-secondary" onClick={resetFilters}>
              <Icon name="rotate-ccw" />
              <span>清空文明筛选</span>
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
