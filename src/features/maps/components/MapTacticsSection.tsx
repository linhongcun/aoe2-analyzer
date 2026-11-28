/**
 * Issue 1571：地图战术库主容器（由 MapTacticsLoader 按需动态导入）。
 * 严守两条门禁：① hadInvalidParam === false 时挂载零次调用 setParams；
 * ② 首次写入 map=arena 前触发 onBeforeSyncMapParam 防止桌面端详情区弹回顶部。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'react-router-dom';
import { civByEn } from '../../../data';
import {
  DEFAULT_MAP_TACTICS_FILTERS,
  decodeMapTacticsQuery,
  deriveRelatedTricks,
  encodeMapTacticsQuery,
  filterMapTactics,
  getTacticCivMatches,
  resolveJumpFilters,
  type MapTacticsCollection,
  type MapTacticsFilters as FiltersState,
} from '../../../domain/mapTactics';
import { Icon } from '../../../shared/ui/Icon';
import { MapTacticCard } from './MapTacticCard';
import { MapTacticsFilters } from './MapTacticsFilters';
import './map-tactics.css';

export interface MapTacticsSectionProps {
  collection: MapTacticsCollection;
  detailPaneRef: RefObject<HTMLDivElement | null>;
  onBeforeSyncMapParam: () => void;
}

export default function MapTacticsSection({ collection, detailPaneRef, onBeforeSyncMapParam }: MapTacticsSectionProps) {
  const [params, setParams] = useSearchParams();
  const decoded = useMemo(() => decodeMapTacticsQuery(params), [params]);
  const { filters, hadInvalidParam } = decoded;

  const [invalidNotice, setInvalidNotice] = useState(hadInvalidParam);
  const [prevHadInvalid, setPrevHadInvalid] = useState(hadInvalidParam);
  const [jumpNotice, setJumpNotice] = useState('');
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [pendingJumpId, setPendingJumpId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  if (hadInvalidParam !== prevHadInvalid) {
    setPrevHadInvalid(hadInvalidParam);
    if (hadInvalidParam) setInvalidNotice(true);
  }

  const sectionRef = useRef<HTMLElement>(null);
  const toggleRefs = useRef(new Map<string, HTMLButtonElement>());
  const highlightTimerRef = useRef<number | null>(null);

  // 仅当 URL 携带非法筛选参数时写回清洗后的参数；合法加载严格 0 次调用 setParams
  useEffect(() => {
    if (!hadInvalidParam) return;
    onBeforeSyncMapParam();
    setParams(encodeMapTacticsQuery(params, filters, collection.mapId), { replace: true });
  }, [hadInvalidParam, params, filters, collection.mapId, setParams, onBeforeSyncMapParam]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const relatedByFramework = useMemo(() => deriveRelatedTricks(collection.tactics), [collection.tactics]);
  const tacticTitleById = useMemo(() => new Map(collection.tactics.map((item) => [item.id, item.title] as const)), [collection.tactics]);
  const filtered = useMemo(() => filterMapTactics(collection.tactics, filters), [collection.tactics, filters]);

  const registerToggleRef = useCallback((id: string, el: HTMLButtonElement | null) => {
    if (el) toggleRefs.current.set(id, el);
    else toggleRefs.current.delete(id);
  }, []);

  const commitFilters = useCallback(
    (next: FiltersState, preserveJumpNotice = false) => {
      setInvalidNotice(false);
      if (!preserveJumpNotice) setJumpNotice('');
      onBeforeSyncMapParam();
      setParams(encodeMapTacticsQuery(params, next, collection.mapId), { replace: true });
    },
    [params, collection.mapId, setParams, onBeforeSyncMapParam],
  );

  const resetFilters = useCallback(() => {
    commitFilters(DEFAULT_MAP_TACTICS_FILTERS);
  }, [commitFilters]);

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
      const target = collection.tactics.find((item) => item.id === targetId);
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
    [collection.tactics, filters, commitFilters],
  );

  useEffect(() => {
    if (!pendingJumpId) return;
    const targetId = pendingJumpId;
    const frame = window.requestAnimationFrame(() => {
      const cardEl = sectionRef.current?.querySelector<HTMLElement>(`[data-tactic-id="${targetId}"]`);
      if (!cardEl) return;
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      const behavior: ScrollBehavior = reducedMotion ? 'auto' : 'smooth';
      const pane = detailPaneRef.current;
      if (pane && pane.scrollHeight > pane.clientHeight + 2) {
        const paneRect = pane.getBoundingClientRect();
        const cardRect = cardEl.getBoundingClientRect();
        const top = Math.max(0, pane.scrollTop + (cardRect.top - paneRect.top) - 12);
        pane.scrollTo({ top, behavior });
      } else {
        cardEl.scrollIntoView({ block: 'start', behavior });
      }
      toggleRefs.current.get(targetId)?.focus({ preventScroll: true });
      setHighlightedId(targetId);
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedId((cur) => (cur === targetId ? null : cur));
      }, 1800);
      setPendingJumpId(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingJumpId, filtered.items, detailPaneRef]);

  const verifiedBadgeText = `${collection.dataVersion.replace(/^DE Update\s+/u, 'DE ')} 核验`;
  const selectedCivZh = filters.civ ? (civByEn(filters.civ)?.zh ?? filters.civ) : '';

  return (
    <section ref={sectionRef} className="map-tactics" data-testid="map-tactics" aria-label={collection.title}>
      <div className="mt-head">
        <div className="mt-head-title">
          <h4>{collection.title}</h4>
          <span className="mt-verified-badge">
            <Icon name="check" />
            <span className="num nw">{verifiedBadgeText}</span>
          </span>
        </div>
        <p className="mt-count" role="status" data-testid="map-tactics-count">
          共 <span className="num nw">{filtered.items.length} 条</span>：<span className="num nw">{filtered.frameworks.length} 条</span>主流框架 ·{' '}
          <span className="num nw">{filtered.tricks.length} 条</span>奇招技巧
        </p>
      </div>
      <p className="mt-subtitle">{collection.subtitle}</p>

      {invalidNotice && (
        <div className="mt-invalid-banner" role="status" data-testid="map-tactics-invalid-banner">
          <Icon name="info" />
          <span>链接中的部分战术筛选参数无效，已自动回退默认选项。</span>
        </div>
      )}

      <MapTacticsFilters
        filters={filters}
        matchedCount={filtered.items.length}
        detailPaneRef={detailPaneRef}
        onChange={(next) => commitFilters(next)}
        onReset={resetFilters}
      />

      {jumpNotice && (
        <p className="mt-jump-notice" role="status" data-testid="map-tactics-jump-notice">
          <Icon name="info" />
          <span>{jumpNotice}</span>
        </p>
      )}

      {filtered.emptyDiagnosis ? (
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
                重置筛选查看全部 <span className="num nw">{collection.tactics.length} 条</span>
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
      ) : (
        <div className="mt-groups">
          {filtered.frameworks.length > 0 && (
            <div className="mt-group" data-testid="map-tactics-group-framework">
              <div className="mt-group-head">
                <div className="mt-group-title-row">
                  <h5>主流框架</h5>
                  <span className="mt-group-count is-framework num nw">{filtered.frameworks.length} 条</span>
                </div>
                <p className="mt-group-sub">构成竞技场克制底盘与经济基准的常规核心路线</p>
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
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
