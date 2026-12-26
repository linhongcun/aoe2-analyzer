/** Shared shell for the 9 atomic dashboards (issue 2643). */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import {
  BOARD_SUBTABS,
  dashboardLocationIsCurrent,
  defaultBoardSubTab,
  resolveBoardQuery,
  updateBoardSearch,
  type DashboardSlug,
} from '../../../domain/dashboardUrl';
import { sharePageUrl } from '../../../domain/shareUrl';
import { Icon } from '../../../shared/ui/Icon';
import { BreadcrumbsRow } from '../../../shared/ui/layout';
import { ToolFooter } from '../../../shared/ui/ToolShell';
import '../../../shared/ui/toolPageHeader.css';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
import { BOARD_META, type DashboardViewParamsOptions, type DashboardViewProps } from '../boardMeta';
import { DashboardSubTabs } from './DashboardSubTabs';
import {
  ensureDashboardElementUnobscured,
  hasDashboardReturnSnapshot,
  useDashboardReturnCapture,
  useDashboardReturnRestore,
} from './useDashboardFocus';
import '../dashboard-shell.css';
import '../dashboard-rank.css';

const elementVisible = (el: Element) => el.getClientRects().length > 0 && el.getBoundingClientRect().height > 0;
const topbarBottom = () => document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;

/** Track dismissed notice banners and consumed state focus entries without issuing replace navigations. */
const dismissedNoticeEntries = new Set<string>();
const consumedFocusEntries = new Set<string>();

function rememberLru(set: Set<string>, key: string, max = 80): void {
  set.delete(key);
  set.add(key);
  if (set.size > max) {
    const first = set.values().next().value;
    if (first) set.delete(first);
  }
}

export function buildDashboardShareUrl(boardPath: string, search: string, anchorId: string | undefined, baseUri: string): string {
  const url = new URL(sharePageUrl(boardPath, search, baseUri, boardPath));
  if (anchorId) url.hash = `${boardPath}${search}#${anchorId}`;
  return url.href;
}

export function hasConsumedDashboardFocus(entryId: string): boolean {
  return consumedFocusEntries.has(entryId);
}

export function markDashboardFocusConsumed(entryId: string): void {
  rememberLru(consumedFocusEntries, entryId);
}

function focusRescueTarget(hidden: HTMLElement): HTMLElement | null {
  const scope = hidden.closest<HTMLElement>('[data-dash-board]') ?? hidden.closest<HTMLElement>('section[id]');
  const btn = scope ? Array.from(scope.querySelectorAll<HTMLElement>('.dash-expand-btn, .econ-expand')).find(elementVisible) : null;
  if (btn) return btn;
  const title = scope?.querySelector<HTMLElement>('h1, h2, h3, [tabindex="-1"]') ?? null;
  if (title) {
    if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
    return title;
  }
  return document.getElementById('dashboard');
}

function useDashboardShellFocusHelpers() {
  useEffect(() => {
    let rescueFrame = 0;
    let visFrame = 0;
    let lastFocus: HTMLElement | null = null;
    let exitIntended = false;
    let tabNav = false;
    const onPointerDown = () => { exitIntended = true; tabNav = false; };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab') { exitIntended = true; tabNav = true; }
      else tabNav = false;
    };
    const onFocusIn = (e: FocusEvent) => {
      if (!(e.target instanceof HTMLElement) || !e.target.closest('#dashboard')) return;
      lastFocus = e.target;
      exitIntended = false;
      if (!tabNav) return;
      tabNav = false;
      const target = e.target;
      if (visFrame) window.cancelAnimationFrame(visFrame);
      visFrame = window.requestAnimationFrame(() => {
        visFrame = 0;
        if (document.activeElement === target) ensureDashboardElementUnobscured(target);
      });
    };
    const onFocusOut = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('#dashboard')) {
        if (e.target === lastFocus && exitIntended) lastFocus = null;
        exitIntended = false;
      }
    };
    const onResize = () => {
      if (rescueFrame) window.cancelAnimationFrame(rescueFrame);
      rescueFrame = window.requestAnimationFrame(() => {
        rescueFrame = 0;
        const active = document.activeElement;
        if (!(active instanceof HTMLElement)) return;
        if (active.closest('#dashboard') && elementVisible(active)) return;
        if (active !== document.body && !active.closest('#dashboard')) return;
        const hidden = active.closest('#dashboard') ? active : lastFocus;
        if (!hidden?.isConnected || !hidden.closest('#dashboard') || elementVisible(hidden)) return;
        const target = focusRescueTarget(hidden);
        if (target && target !== hidden) target.focus({ preventScroll: true });
      });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      window.removeEventListener('resize', onResize);
      if (rescueFrame) window.cancelAnimationFrame(rescueFrame);
      if (visFrame) window.cancelAnimationFrame(visFrame);
    };
  }, []);
}

function renderScopeBrief(text: string): ReactNode {
  const tokenPattern = /(DE \d+|全?\s*\d+\s*国|1v1)/g;
  return text.split(tokenPattern).map((part, i) =>
    /^(?:DE \d+|全?\s*\d+\s*国|1v1)$/.test(part) ? (
      <span key={i} className="num nw">{part}</span>
    ) : (
      part
    ),
  );
}

function focusAnchorTarget(target: HTMLElement): void {
  const safeTop = topbarBottom() + 16;
  const rect = target.getBoundingClientRect();
  window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - safeTop), behavior: 'auto' });
  const heading = document.getElementById(`${target.id}-title`) ?? target.querySelector<HTMLElement>('h2, h3');
  if (heading) {
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  }
}

export function DashboardBoardShell({
  slug,
  children,
}: {
  readonly slug: DashboardSlug;
  readonly children: (props: DashboardViewProps) => ReactNode;
}) {
  useDashboardShellFocusHelpers();
  const board = BOARD_META[slug];
  const subTabs = BOARD_SUBTABS[slug];
  const location = useLocation();
  const navigate = useNavigate();
  const navType = useNavigationType();
  const { currentEntryId, isTrueHistoryPop, suppressAnchorOnHistoryPop } = useRouteScrollContext();
  const resolved = resolveBoardQuery(slug, location.search, location.hash);
  const activeSub = resolved.sub ?? defaultBoardSubTab(slug);
  const captureReturn = useDashboardReturnCapture();
  const returnNotice = useDashboardReturnRestore(slug);

  const locState = typeof location.state === 'object' && location.state !== null ? (location.state as Record<string, unknown>) : null;
  const migrationNotice = typeof locState?.dashboardMigrationNotice === 'string' && locState.dashboardMigrationNotice.trim() ? locState.dashboardMigrationNotice : null;
  const invalidEvent = resolved.invalidNotice || locState?.dashboardInvalidNotice === true;
  const rawInvalidKeys = resolved.invalidKeys ?? (Array.isArray(locState?.dashboardInvalidKeys) ? (locState.dashboardInvalidKeys as string[]) : []);
  const econPhysOnlyInvalid =
    slug === 'gathering' &&
    activeSub === 'physical' &&
    rawInvalidKeys.length > 0 &&
    rawInvalidKeys.every((k) => k === 'farms' || k === 'hc');
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const showInvalidNotice = (Boolean(migrationNotice) || invalidEvent) && !dismissedNoticeEntries.has(currentEntryId) && dismissedId !== currentEntryId;

  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const manualLinkRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingAnchorRef = useRef<{ id: string; key: string } | null>(null);
  const share = useShareLink({
    stateKey: `${board.path}${resolved.search}${resolved.anchorId ? `#${resolved.anchorId}` : ''}`,
    successMessage: '已复制当前看板链接和条件。',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });

  // Single positioning arbitration: POP restore suppresses pending anchors and default focus steals.
  const popSuppressed = isTrueHistoryPop && (hasDashboardReturnSnapshot(currentEntryId) || suppressAnchorOnHistoryPop);

  useLayoutEffect(() => {
    if (popSuppressed) {
      pendingAnchorRef.current = null;
      return;
    }
    if (resolved.anchorId) {
      pendingAnchorRef.current = { id: resolved.anchorId, key: location.key };
    } else {
      pendingAnchorRef.current = null;
    }
  }, [popSuppressed, resolved.anchorId, location.key]);

  useEffect(() => {
    if (popSuppressed) {
      pendingAnchorRef.current = null;
      return;
    }
    const pending = pendingAnchorRef.current;
    if (!pending) return;
    let cancelled = false;
    let timer = 0;
    const startedAt = Date.now();
    const attempt = () => {
      if (cancelled || pendingAnchorRef.current !== pending) return;
      const target = document.getElementById(pending.id);
      if (target) {
        pendingAnchorRef.current = null;
        focusAnchorTarget(target);
        return;
      }
      if (Date.now() - startedAt < 5000) timer = window.setTimeout(attempt, 100);
    };
    timer = window.setTimeout(attempt, 80);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [popSuppressed, slug, activeSub, resolved.search, location.key, resolved.anchorId]);

  useEffect(() => {
    if (typeof window !== 'undefined' && !dashboardLocationIsCurrent(location, window.location.hash)) return;
    if (!resolved.needsReplace || isTrueHistoryPop) return;
    const curState = typeof location.state === 'object' && location.state !== null ? (location.state as Record<string, unknown>) : {};
    const nextState: Record<string, unknown> = { ...curState };
    if (resolved.invalidNotice) {
      nextState.dashboardInvalidNotice = true;
      if (resolved.invalidKeys?.length) nextState.dashboardInvalidKeys = [...resolved.invalidKeys];
    }
    const nextHash = resolved.anchorId ? `#${resolved.anchorId}` : '';
    navigate({ pathname: board.path, search: resolved.search, hash: nextHash }, { replace: true, state: Object.keys(nextState).length ? nextState : undefined });
  }, [board.path, isTrueHistoryPop, location, navigate, resolved.anchorId, resolved.invalidKeys, resolved.invalidNotice, resolved.needsReplace, resolved.search]);

  useEffect(() => {
    if (navType !== 'POP' || popSuppressed) return;
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active.getAttribute('role') !== 'tab') return;
    if (active.closest('[data-testid="dash-sub-tabs"]') && activeSub) {
      const target = document.getElementById(`dash-sub-tab-${slug}-${activeSub}`);
      if (target && target !== active) {
        target.focus({ preventScroll: true });
        ensureDashboardElementUnobscured(target);
      }
    }
  }, [navType, popSuppressed, slug, activeSub]);

  useEffect(() => {
    if (!share.manualLink) return;
    manualLinkRef.current?.focus();
    manualLinkRef.current?.select();
  }, [share.manualLink]);

  const dismissNotice = () => {
    rememberLru(dismissedNoticeEntries, currentEntryId);
    setDismissedId(currentEntryId);
    const activeTabBtn = activeSub ? document.getElementById(`dash-sub-tab-${slug}-${activeSub}`) : null;
    (activeTabBtn ?? titleRef.current)?.focus();
  };

  const activateSubTab = useCallback((sub: string) => {
    if (sub === activeSub) return;
    rememberLru(dismissedNoticeEntries, currentEntryId);
    const defaultSub = defaultBoardSubTab(slug);
    navigate({ pathname: board.path, search: defaultSub && sub !== defaultSub ? `?sub=${sub}` : '', hash: '' });
  }, [activeSub, board.path, currentEntryId, navigate, slug]);

  const updateViewParams = useCallback((params: Record<string, string | undefined>, options?: DashboardViewParamsOptions) => {
    rememberLru(dismissedNoticeEntries, currentEntryId);
    const search = updateBoardSearch(slug, resolved.search, params, activeSub);
    if (search === resolved.search) return;
    const state: Record<string, unknown> = { dashboardStateMutation: true };
    if (options?.resetEntryKeys?.length) state.dashboardResetEntryKeys = [...options.resetEntryKeys];
    navigate({ pathname: board.path, search, hash: '' }, { replace: options?.replace === true, state });
  }, [activeSub, board.path, currentEntryId, navigate, resolved.search, slug]);

  const patch = DATA_SOURCES.patch?.build ?? 188329;
  const viewProps: DashboardViewProps = {
    search: resolved.search,
    subTab: activeSub,
    onSubTabChange: activateSubTab,
    onViewParamsChange: updateViewParams,
  };
  const body = children(viewProps);

  return (
    <section id="dashboard" className="pane dash-page ds-page" data-dash-board={slug} aria-labelledby="dashboard-title" onClickCapture={captureReturn}>
      <header className="tool-head dash-head">
        <BreadcrumbsRow>
          <nav className="crumbs" aria-label="面包屑">
            <Link to="/"><Icon name="home" /> 首页</Link>
            <Icon name="chevron-right" />
            <span>数据看板</span>
            <Icon name="chevron-right" />
            <span aria-current="page">{board.shortLabel}</span>
          </nav>
        </BreadcrumbsRow>
        <div className="dash-head-main">
          <div className="dash-head-copy ds-min-0">
            <h1 ref={titleRef} id="dashboard-title" className="tool-page-title" tabIndex={-1}>{board.title}</h1>
            <p className="dash-head-desc tool-page-lead">{board.headerDesc}</p>
          </div>
          <div className="dash-head-util ds-row">
            <button
              type="button"
              className="btn btn-secondary dash-copy-btn"
              aria-label={share.copied ? '已复制链接' : '复制当前链接'}
              onClick={() => void share.copy(() => buildDashboardShareUrl(board.path, resolved.search, resolved.anchorId, document.baseURI))}
            >
              <Icon name={share.copied ? 'check' : 'copy'} />
              <span className="dash-copy-label">{share.copied ? '已复制链接' : '复制当前链接'}</span>
            </button>
            <span {...share.statusProps} className="dash-copy-status">{share.status}</span>
            {share.manualLink && (
              <label className="dash-copy-fallback ds-muted-xs">
                完整链接
                <textarea ref={manualLinkRef} readOnly value={share.manualLink} onFocus={(e) => e.currentTarget.select()} />
              </label>
            )}
          </div>
        </div>
      </header>

      <details className="dash-scope-bar ds-surface" open={board.defaultScopeOpen}>
        <summary className="dash-scope-summary ds-row-between">
          <span className="dash-scope-brief ds-row">
            <Icon name="database" />
            <span>{renderScopeBrief(board.scopeBrief)}</span>
          </span>
          <span className="dash-scope-toggle ds-inline-sm">
            <span className="dash-scope-more">口径说明</span>
            <span className="dash-scope-less">收起说明</span>
            <Icon name="chevron-down" className="ic dash-scope-caret" />
          </span>
        </summary>
        <div className="dash-scope-body ds-text2-sm">
          <p>{board.renderScopeDetail(patch)}</p>
        </div>
      </details>

      {showInvalidNotice && (
        <div className="dash-fallback-banner" role="status" aria-live="polite" data-testid={migrationNotice ? 'dashboard-migration-banner' : undefined}>
          <Icon name="info" />
          <p>
            {migrationNotice ?? (
              econPhysOnlyInvalid
                ? '链接中的农田规模或手推车条件无效，已恢复该项默认值。'
                : `链接里有无效或冲突的条件，已忽略。当前查看「${board.shortLabel}」。`
            )}
          </p>
          <button type="button" aria-label="关闭提示" onClick={dismissNotice}>
            <Icon name="x" />
          </button>
        </div>
      )}
      {returnNotice && <p className="dash-return-notice" role="status">{returnNotice}</p>}

      <div className="dash-view-body" data-dashboard-view={slug}>
        {subTabs && activeSub ? (
          <DashboardSubTabs groupKey={slug} ariaLabel={`${board.shortLabel}子专题`} items={subTabs} activeSub={activeSub} onSelect={activateSubTab}>
            {body}
          </DashboardSubTabs>
        ) : (
          body
        )}
      </div>

      <ToolFooter related={{ label: '相关看板', links: [...board.relatedLinks] }} />
    </section>
  );
}
