import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import { offColumnSpecialBuildings, treeNodeIdentity } from '../../../domain/treeIdentity';
import { buildTreePreviewModel, type TreeEntityKind, type TreePreviewEntity, type TreePreviewTrigger } from '../../../domain/treePreview';
import { consumeTreeSummaryHistory, readTreeSummaryMemory } from '../../../domain/treeSummaryNavigation';
import type { Civ, Trees } from '../../../domain/types';
import { AgeImg, img } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { useSticky } from '../../../shared/utils/sticky';
import type { CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import { AGE_BANDS, HD, jumpScrollLeft, layoutTree, TH } from '../logic/layout';
import { buildTreeCellLabels, treeCellAriaLabel } from '../logic/shortLabel';
import '../tree.css';
import { JumpToBuilding, type JumpTarget } from './JumpToBuilding';
import { TreeBuildingMedia, TreeCellMedia, useTreeMedia, type MediaStatus } from './TreeNodeMedia';
import { TreeNodePreviewCard } from './TreeNodePreviewCard';
import { DiffLists, Legend } from './treeSections';
import { UnavailableSummary } from './UnavailableSummary';
import { useTreeNodePreview, type TreePreviewTriggerMeta } from './useTreeNodePreview';
import { useTreeNodeReturn, type TreeNodeCaptureInput } from './useTreeNodeReturn';

const JUMP_MS = 1600;
const DIR = { u: ['unit', 'units'], t: ['tech', 'techs'], b: ['building', 'buildings'] } as const;
const scrollBehavior = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
const destinationPathname = (to: string): string => {
  const path = to.split(/[?#]/)[0] ?? to;
  return path.startsWith('/') ? path : `/${path}`;
};

function TreeCanvas({
  trees,
  core,
  civ,
  cmp,
  jumpSlot,
  summaryOwnsRestore,
  onRestoreCompare,
}: {
  trees: Trees;
  core: Core;
  civ: Civ;
  cmp: string | null;
  jumpSlot: HTMLElement | null;
  summaryOwnsRestore: boolean;
  onRestoreCompare: (nextCmp: string) => void;
}) {
  const location = useLocation();
  const descBaseId = useId();
  const naDescId = `${descBaseId}-na`;
  const dupDescId = (hint: string | null) => {
    if (!hint) return '';
    const match = /\d+/.exec(hint);
    return match ? `${descBaseId}-dup-${match[0]}` : '';
  };
  const get = useCallback(
    (k: TreeEntityKind, id: number) => (k === 'u' ? core.unitById[id] : k === 'b' ? core.buildingById[id] : core.techById[id]),
    [core],
  );
  const blocks = trees.t[civ.en];
  const L = useMemo(() => layoutTree(trees, civ.en, cmp, (k, id) => !!get(k, id)), [trees, civ.en, cmp, get]);
  const cellCountByBid = useMemo(() => {
    const map = new Map<number, number>();
    for (const c of L.cells) map.set(c.bid, (map.get(c.bid) ?? 0) + 1);
    return map;
  }, [L.cells]);
  const cellLabels = useMemo(
    () =>
      buildTreeCellLabels(
        L.cells.map((c) => ({ triggerKey: c.triggerKey, bid: c.bid, row: c.row, col: c.col, zh: get(c.k, c.id)!.zh })),
      ),
    [L.cells, get],
  );
  const duplicateRanks = useMemo(() => {
    const ranks = new Set<string>();
    for (const label of cellLabels.values()) {
      const m = label.duplicateHint ? /\d+/.exec(label.duplicateHint) : null;
      if (m) ranks.add(m[0]);
    }
    return [...ranks].sort();
  }, [cellLabels]);
  const frameRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const gen = useRef(0);
  const [located, setLocated] = useState<number | null>(null);
  const [status, setStatus] = useState('');
  const [scrollState, setScrollState] = useState({ atStart: true, atEnd: false, canScrollX: false });
  const [buildingStatuses, setBuildingStatuses] = useState<Readonly<Record<number, MediaStatus>>>({});
  const [cellStatuses, setCellStatuses] = useState<Readonly<Record<string, MediaStatus>>>({});
  const handleBuildingStatus = useCallback((bid: number, next: MediaStatus) => {
    setBuildingStatuses((prev) => (prev[bid] === next ? prev : { ...prev, [bid]: next }));
  }, []);
  const handleCellStatus = useCallback((key: string, next: MediaStatus) => {
    setCellStatuses((prev) => (prev[key] === next ? prev : { ...prev, [key]: next }));
  }, []);
  const targets: JumpTarget[] = L.buildings.flatMap((b) => {
    const row = trees.b[b.bid];
    return row ? [{ bid: b.bid, name: row[0], kind: treeNodeIdentity('b', b.bid, null)?.label }] : [];
  });
  const missing = blocks ? offColumnSpecialBuildings(civ.en, core.buildings, blocks) : [];
  const cmpCiv = cmp ? civByEn(cmp) : undefined;
  const preview = useTreeNodePreview({ contextKey: `${civ.en}|${cmp ?? ''}|${location.hash}` });
  const nodeReturn = useTreeNodeReturn({
    civEn: civ.en,
    cmp,
    scrollerRef,
    disabled: summaryOwnsRestore,
    onRestoreCompare,
    onSuppressPreviewFocus: preview.suppressNextFocus,
  });
  const media = useTreeMedia({
    buildings: L.buildings,
    cellCountByBid,
    frameRef,
    scrollerRef,
    search: location.search,
    hash: location.hash,
  });
  const modelFor = (kind: TreeEntityKind, entity: TreePreviewEntity, trigger: TreePreviewTrigger) =>
    buildTreePreviewModel({ kind, id: entity.id, entity, trigger, mainCiv: { en: civ.en, zh: civ.zh }, cmpCiv: cmpCiv ? { en: cmpCiv.en, zh: cmpCiv.zh } : null });

  useEffect(() => () => { gen.current += 1; }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const sync = () => {
      const canScrollX = el.scrollWidth > el.clientWidth + 2;
      const atStart = !canScrollX || el.scrollLeft <= 2;
      const atEnd = !canScrollX || el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
      setScrollState((prev) => (prev.atStart === atStart && prev.atEnd === atEnd && prev.canScrollX === canScrollX ? prev : { atStart, atEnd, canScrollX }));
    };
    sync();
    el.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      observer.disconnect();
    };
  }, [civ.en, cmp]);

  const scrollHorizontal = (direction: -1 | 1) =>
    scrollerRef.current?.scrollBy({ left: direction * Math.max(240, Math.round(scrollerRef.current.clientWidth * 0.7)), behavior: scrollBehavior() });

  const locate = (bid: number) => {
    const scroller = scrollerRef.current;
    const col = L.buildings.find((b) => b.bid === bid);
    const name = trees.b[bid]?.[0];
    if (!scroller || !col || !name) return;
    const behavior = scrollBehavior();
    const dest = jumpScrollLeft(col.x, scroller.scrollWidth - scroller.clientWidth, col.w, scroller.clientWidth);
    media.prepareJump(bid, dest, behavior === 'auto');
    scroller.scrollTo({ left: dest, behavior });
    const next = ++gen.current;
    setLocated(bid);
    setStatus(`已定位：${name}`);
    window.setTimeout(() => {
      if (gen.current !== next) return;
      setLocated(null);
      setStatus('');
    }, JUMP_MS);
  };

  const openNode = (event: ReactMouseEvent, capture?: TreeNodeCaptureInput) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (location.pathname !== `/civ/${civ.en}` || location.hash !== '#techtree') {
      const next = new URL(window.location.href);
      next.hash = `/civ/${civ.en}${location.search}#techtree`;
      window.history.replaceState(window.history.state, '', next.href);
    }
    if (capture) nodeReturn.captureNodeReturn(capture);
    preview.close();
  };
  const onTriggerClick = (key: string | null, event: ReactMouseEvent<HTMLAnchorElement>, capture: TreeNodeCaptureInput) => {
    if (key && preview.consumeClick(key, event)) return event.preventDefault();
    openNode(event, capture);
  };
  const onPreviewDetailClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    const active = preview.active;
    if (!active) return openNode(event);
    const cellMatch = active.triggerKind === 'cell' ? L.cells.find((item) => item.triggerKey === active.key) : undefined;
    openNode(event, {
      nodeKey: active.key,
      triggerKind: active.triggerKind,
      bid: active.triggerKind === 'header' ? active.id : (cellMatch?.bid ?? null),
      row: cellMatch?.row ?? null,
      col: cellMatch?.col ?? null,
      entityKind: active.entityKind,
      entityId: active.id,
      destinationPath: destinationPathname(active.model.detailTo),
    });
  };

  return (
    <>
      {jumpSlot ? createPortal(<JumpToBuilding key={`${civ.en}|${cmp ?? ''}`} targets={targets} status={status || nodeReturn.returnStatus} onConfirm={locate} />, jumpSlot) : null}
      {missing.length > 0 && (
        <div className="tother" data-civ={civ.en}>
          <p className="tother-title ds-title-sm">其他独特/区域建筑</p>
          <p className="tother-note ds-muted-xs">这些建筑在本文明目录中，但科技树没有对应列（没有单位或科技格子）。此处只作补充，不表示时代位置、升级线或可用性。</p>
          <ul className="tother-list ds-wrap ds-list-reset">
            {missing.map((b) => {
              const ident = treeNodeIdentity('b', b.id, null);
              const key = `offcolumn:${b.id}`;
              const model = modelFor('b', b, { trigger: 'offcolumn' });
              return (
                <li key={b.id}>
                  <Link
                    className="tother-link"
                    to={model.detailTo}
                    aria-label={`${b.zh}${ident ? `，${ident.label}` : ''}，${preview.touchPreferred ? '预览（预览建筑）' : '详情（打开建筑详情）'}。此建筑不在科技树列中。`}
                    {...preview.bindTrigger({ key, triggerKind: 'offcolumn', entityKind: 'b', id: b.id, model })}
                    onClick={(e) => onTriggerClick(key, e, { nodeKey: key, triggerKind: 'offcolumn', bid: null, row: null, col: null, entityKind: 'b', entityId: b.id, destinationPath: destinationPathname(model.detailTo) })}
                  >
                    <img src={img(`buildings/${b.pic}.webp`)} alt="" width={28} height={28} />
                    <span>{b.zh}</span>
                    {ident && <span className={`ds-muted-xs tother-kind is-${ident.group === 'unique' ? 'uq' : 'rg'}`}>{ident.label}</span>}
                    <span className="tother-go">{preview.touchPreferred ? '预览' : '详情'}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {scrollState.canScrollX && (
        <div className="civ-tt-scrollbar ds-row-wrap-between" data-testid="civ-tt-scrollbar">
          {preview.touchPreferred ? (
            <p className="civ-tt-scroll-hint is-touch">轻点图标预览，左右滑动浏览科技树。</p>
          ) : (
            <p className="civ-tt-scroll-hint is-mouse">
              左右滑动或点左右按钮浏览全部 <span className="num nw">{L.buildings.length} 列</span>建筑科技树（
              {scrollState.atStart ? '当前位于最左侧，右侧还有更多建筑列' : scrollState.atEnd ? '已到达最右侧' : '左右均有更多建筑列'}）
            </p>
          )}
          <div className="civ-tt-scroll-btns ds-row-sm">
            <button type="button" className="civ-tt-scroll-btn ds-center" aria-label="向左滚动科技树" disabled={scrollState.atStart} onClick={() => scrollHorizontal(-1)}><Icon name="chevron-left" /></button>
            <button type="button" className="civ-tt-scroll-btn ds-center" aria-label="向右滚动科技树" disabled={scrollState.atEnd} onClick={() => scrollHorizontal(1)}><Icon name="chevron-right" /></button>
          </div>
        </div>
      )}
      <div
        ref={frameRef}
        className={`civ-tt-frame${scrollState.canScrollX ? ' can-scroll-x' : ''}${scrollState.atStart ? ' is-start' : ''}${scrollState.atEnd ? ' is-end' : ''}`}
        onFocusCapture={() => media.activate()}
      >
        <span id={naDescId} className="sr-only">不可用</span>
        {duplicateRanks.map((rank) => (
          <span key={rank} id={`${descBaseId}-dup-${rank}`} className="sr-only">同名第 {rank} 项</span>
        ))}
        <div
          className="tscroll"
          ref={scrollerRef}
          tabIndex={0}
          role="region"
          aria-label={`${civ.zh}科技树，可横向滚动`}
          onKeyDown={(e) => {
            if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey) {
              e.preventDefault();
              e.currentTarget.scrollBy({ left: e.key === 'ArrowLeft' ? -64 : 64 });
            }
          }}
        >
          <div className="tree" style={{ width: L.W, height: L.H }}>
            {AGE_BANDS.map(([n, r, h], i) => (
              <div key={n} className={`tband b${i}`} style={{ top: HD + r * TH, height: h * TH, width: L.W }}>
                <span className="tband-age ds-row ds-field-label">
                  {media.ageActivated ? (
                    <AgeImg age={i + 1} className="tband-age-icon" draggable={false} />
                  ) : (
                    <span className="tband-age-icon" aria-hidden="true" />
                  )}
                  <span aria-hidden="true">{n.replace(/时代$/, '')}</span>
                </span>
              </div>
            ))}
            <svg width={L.W} height={L.H}>{L.lines.map((l, i) => <path key={i} d={l.d} className={l.avail ? '' : 'na'} />)}</svg>
            {L.buildings.map((b) => {
              const B = trees.b[b.bid];
              if (!B) return <div key={b.bid} className="tbld" style={{ left: b.x, width: b.w }}><span className="tbld-name">建筑 ID <span className="num nw">{b.bid}</span></span></div>;
              const identB = treeNodeIdentity('b', b.bid, null);
              const catalog = core.buildingById[b.bid];
              const key = `header:${b.bid}`;
              const model = catalog ? modelFor('b', catalog, { trigger: 'header' }) : null;
              const meta: TreePreviewTriggerMeta | null = model ? { key, triggerKind: 'header', entityKind: 'b', id: b.bid, model } : null;
              const active = media.activeBids.has(b.bid);
              const bStatus = buildingStatuses[b.bid] ?? 'pending';
              return (
                <Link
                  key={b.bid}
                  className={`tbld${identB ? ' has-kind' : ''}${located === b.bid ? ' t-jump' : ''}${bStatus === 'ready' ? ' is-media-ready' : bStatus === 'error' ? ' is-media-error' : ' is-media-pending'}`}
                  data-bid={b.bid}
                  style={{ left: b.x, width: b.w }}
                  to={model?.detailTo ?? `/building/${b.bid}?civ=${civ.en}`}
                  aria-label={`${B[0]}，${model?.typeLabel ?? identB?.label ?? '建筑'}`}
                  {...(meta ? preview.bindTrigger(meta) : {})}
                  onClick={(e) => onTriggerClick(meta ? key : null, e, { nodeKey: key, triggerKind: 'header', bid: b.bid, row: null, col: null, entityKind: 'b', entityId: b.bid, destinationPath: destinationPathname(model?.detailTo ?? `/building/${b.bid}`) })}
                >
                  <BuildingHeaderMediaSlot
                    bid={b.bid}
                    src={active ? img(`buildings/${B[2]}.webp`) : null}
                    priority={media.priorityFor(b.bid)}
                    onStatus={handleBuildingStatus}
                  />
                  <span className="tbld-name">{B[0]}</span>
                  {identB ? <span className={`tbld-kind is-${identB.group === 'unique' ? 'uq' : 'rg'}`}>{identB.label}</span> : null}
                </Link>
              );
            })}
            {L.cells.map((c) => {
              const o = get(c.k, c.id)!;
              const ident = treeNodeIdentity(c.k, c.id, c.k === 'b' ? null : o.type);
              const model = modelFor(c.k, o, { trigger: 'cell', mainAvail: c.avail, cmpAvail: c.cmpAvail });
              const label = cellLabels.get(c.triggerKey) ?? { compact: o.zh, lines: [o.zh], text: o.zh, duplicateHint: null };
              const active = media.activeBids.has(c.bid);
              const cStatus = cellStatuses[c.triggerKey] ?? 'pending';
              const clearOverFade = cStatus !== 'ready' && media.isCellFullyVisible(c.x);
              const cls = [
                'tcell',
                c.k === 'u' && ident ? 'unit-identity' : '',
                c.avail ? '' : 'na',
                ident?.group === 'unique' ? 'uq' : '',
                ident?.group === 'regional' ? 'rg' : '',
                c.diff,
                cStatus === 'ready' ? 'is-media-ready' : cStatus === 'error' ? 'is-media-error' : 'is-media-pending',
                clearOverFade ? 'is-label-clear' : '',
              ].filter(Boolean).join(' ');
              const triggerProps = preview.bindTrigger({ key: c.triggerKey, triggerKind: 'cell', entityKind: c.k, id: c.id, model });
              const describedBy = [triggerProps['aria-describedby'], !c.avail ? naDescId : '', dupDescId(label.duplicateHint)].filter(Boolean).join(' ') || undefined;
              return (
                <Link
                  key={c.triggerKey}
                  className={cls}
                  to={model.detailTo}
                  style={{ left: c.x, top: c.y }}
                  aria-label={c.avail ? `${treeCellAriaLabel(o.zh, label)}，${model.typeLabel}` : `${treeCellAriaLabel(o.zh, label)}，不可用，${model.typeLabel}`}
                  {...triggerProps}
                  aria-describedby={describedBy}
                  onClick={(e) => onTriggerClick(c.triggerKey, e, { nodeKey: c.triggerKey, triggerKind: 'cell', bid: c.bid, row: c.row, col: c.col, entityKind: c.k, entityId: c.id, destinationPath: destinationPathname(model.detailTo) })}
                >
                  <CellMediaSlot
                    nodeKey={c.triggerKey}
                    src={active ? img(`${DIR[c.k][1]}/${o.pic}.webp`) : null}
                    priority={media.priorityFor(c.bid)}
                    lines={label.lines}
                    unavailable={!c.avail}
                    onStatus={handleCellStatus}
                  />
                </Link>
              );
            })}
          </div>
        </div>
      </div>
      {preview.active && typeof document !== 'undefined'
        ? createPortal(
            <TreeNodePreviewCard active={preview.active} cardRef={preview.cardRef} onClose={preview.close} onMeasure={preview.onMeasure} onPointerEnter={preview.onCardPointerEnter} onPointerLeave={preview.onCardPointerLeave} onDetailClick={onPreviewDetailClick} />,
            document.body,
          )
        : null}
    </>
  );
}

function BuildingHeaderMediaSlot({
  bid,
  src,
  priority,
  onStatus,
}: {
  bid: number;
  src: string | null;
  priority: 'high' | 'low';
  onStatus: (bid: number, status: MediaStatus) => void;
}) {
  const onStatusChange = useCallback((status: MediaStatus) => onStatus(bid, status), [bid, onStatus]);
  return <TreeBuildingMedia src={src} priority={priority} onStatusChange={onStatusChange} />;
}

function CellMediaSlot({
  nodeKey,
  src,
  priority,
  lines,
  unavailable,
  onStatus,
}: {
  nodeKey: string;
  src: string | null;
  priority: 'high' | 'low';
  lines: readonly string[];
  unavailable: boolean;
  onStatus: (key: string, status: MediaStatus) => void;
}) {
  const onStatusChange = useCallback((status: MediaStatus) => onStatus(nodeKey, status), [nodeKey, onStatus]);
  return <TreeCellMedia src={src} priority={priority} lines={lines} unavailable={unavailable} onStatusChange={onStatusChange} />;
}

function Placeholder({ text, alert, onRetry }: { text: string; alert?: boolean; onRetry?: () => void }) {
  return (
    <div className="civ-tt-frame is-start is-end">
      <div className="civ-tt-skel ds-row-between" role={alert ? 'alert' : 'status'}>
        <p>{text}</p>
        {alert && onRetry && <button type="button" className="civ-tt-retry ds-surface" onClick={onRetry}>重试科技树</button>}
      </div>
    </div>
  );
}

export default function CivTechTree({
  civEn,
  resources,
  onSelectCiv,
}: {
  civEn: string;
  resources: CoreTreesResources;
  onSelectCiv?: (nextEn: string) => void;
}) {
  const nav = useNavigate();
  const location = useLocation();
  const { core, trees, retry } = resources;
  const savedSummary = readTreeSummaryMemory(location.state, civEn);
  const [summaryOpen, setSummaryOpen] = useState(!!savedSummary);
  const [summaryFocus, setSummaryFocus] = useState(savedSummary?.focus);
  const [summaryCiv, setSummaryCiv] = useState(civEn);
  if (summaryCiv !== civEn) {
    setSummaryCiv(civEn);
    setSummaryFocus(undefined);
  }
  const summaryToggle = useRef<HTMLButtonElement>(null);
  const returnSummaryFocus = useRef(false);
  useLayoutEffect(() => {
    if (summaryOpen || !returnSummaryFocus.current) return;
    returnSummaryFocus.current = false;
    const button = summaryToggle.current;
    if (!button) return;
    button.focus({ preventScroll: true });
    const top = ['header.topbar', 'nav.civ-chapters'].reduce((sum, sel) => sum + (document.querySelector(sel)?.getBoundingClientRect().height ?? 0), 0);
    const rect = button.getBoundingClientRect();
    if (rect.top < top + 8 || rect.bottom > innerHeight - 8) window.scrollBy({ top: rect.top - top - Math.max(8, (innerHeight - top - rect.height) / 2), behavior: 'instant' });
  }, [summaryOpen]);
  const [compare, setCompare] = useSticky('civ.techtree.compare', '');
  const [jumpSlot, setJumpSlot] = useState<HTMLDivElement | null>(null);
  const civ = civByEn(civEn);
  if (compare === civEn) setCompare('');
  const activeCompare = compare && compare !== civEn ? civByEn(compare) : undefined;
  const cancelCompareFocus = useRef(false);
  useLayoutEffect(() => {
    if (activeCompare || !cancelCompareFocus.current) return;
    cancelCompareFocus.current = false;
    document.getElementById('civ-tt-cmp')?.focus({ preventScroll: true });
  }, [activeCompare]);
  const clearCompare = () => {
    cancelCompareFocus.current = true;
    setCompare('');
  };
  const ready = !!(core.data && trees.data && civ);
  const failed = core.error || trees.error;
  const blocks = ready && trees.data ? trees.data.t[civEn] : undefined;
  const showTree = !!(ready && blocks && trees.data && core.data && civ);
  const closeSummary = () => {
    window.history.replaceState(consumeTreeSummaryHistory(window.history.state, civEn, true), '');
    returnSummaryFocus.current = true;
    setSummaryOpen(false);
    setSummaryFocus(undefined);
  };
  if (!civ) return null;

  return (
    <>
      <div className="civ-tt-head ds-wrap">
        <div className="civ-tt-tools ds-row">
          <CivPicker
            id="civ-tt-civ"
            label="换文明看科技树"
            value={civ.en}
            onChange={(en) => {
              if (!en || en === civ.en) return;
              setSummaryFocus(undefined);
              if (onSelectCiv) onSelectCiv(en);
              else nav({ pathname: `/civ/${en}`, search: location.search, hash: '#techtree' }, { state: location.state });
            }}
          />
          <span className="civ-tt-cmp ds-inline-sm">
            <CivPicker
              id="civ-tt-cmp"
              label="差异对照"
              value={activeCompare?.en ?? ''}
              emptyText="差异对照"
              selectedPrefix={activeCompare ? '对照' : undefined}
              disabled={!showTree}
              onChange={(en) => setCompare(!en || en === civ.en ? '' : en)}
            />
            {activeCompare && <button type="button" className="civ-tt-clear ds-surface ds-center" aria-label="取消差异对照" onClick={clearCompare}><Icon name="x" /></button>}
          </span>
          <div className="civ-tt-jump" ref={setJumpSlot}>
            {showTree ? null : <div className="tjump-field"><button type="button" className="tjump-btn" disabled>跳到建筑</button></div>}
          </div>
          <button
            type="button"
            className="tsum-toggle"
            ref={summaryToggle}
            aria-expanded={summaryOpen}
            aria-controls="tree-unavailable"
            onClick={() => {
              if (summaryOpen) return closeSummary();
              setSummaryFocus(undefined);
              setSummaryOpen(true);
            }}
          >
            不可用项汇总
          </button>
        </div>
      </div>
      <div className="civ-tt-meta ds-row-wrap-between">
        <Legend mine={civ.zh} other={showTree && activeCompare ? activeCompare.zh : null} />
        {showTree ? <span className="civ-tt-hint ds-row-sm"><Icon name="move-horizontal" />共 <span className="num nw">{blocks!.length}</span> 列建筑，横向滚动查看</span> : null}
      </div>
      <div id="tree-unavailable" hidden={!summaryOpen}>
        {summaryOpen && <UnavailableSummary key={civ.en} civ={civ} resources={resources} restoreFocus={summaryCiv === civEn ? summaryFocus : undefined} onCollapse={closeSummary} />}
      </div>
      {failed ? (
        <Placeholder text="科技树资料加载失败，页面其他内容仍可查看。" alert onRetry={retry} />
      ) : !ready ? (
        <Placeholder text="正在加载科技树…" />
      ) : !blocks ? (
        <Placeholder text="暂无该文明的科技树数据" />
      ) : (
        <TreeCanvas
          key={civ.en}
          trees={trees.data!}
          core={core.data!}
          civ={civ}
          cmp={activeCompare?.en ?? null}
          jumpSlot={jumpSlot}
          summaryOwnsRestore={Boolean(savedSummary)}
          onRestoreCompare={(nextCmp) => setCompare(!nextCmp || nextCmp === civ.en ? '' : nextCmp)}
        />
      )}
      {showTree && activeCompare ? <DiffLists trees={trees.data!} core={core.data!} mine={civ} other={activeCompare} /> : null}
    </>
  );
}
