import { Suspense, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  DASHBOARD_RESERVED_LABELS,
  dashboardLocationIsCurrent,
  dashboardTabSearch,
  resolveDashboardQuery,
  updateDashboardViewSearch,
  type DashboardViewKey,
} from '../../domain/dashboardUrl';
import { sharePageUrl } from '../../domain/sharePage';
import { SECTION_GROUPS } from '../../shared/nav/pageRegistry';
import { ToolFooter } from '../../shared/ui/ToolShell';
import { Icon } from '../../shared/ui/Icon';
import { BreadcrumbsRow } from '../../shared/ui/layout';
import { useShareLink } from '../../shared/ui/useShareLink';
import { DATA_SOURCES } from '../../shared/utils/dataInfo';
import { DashboardSliceSkeleton, readDashboardFocusSection } from './components/DashboardPrimitives';
import { ensureDashboardElementUnobscured, useDashboardReturnCapture, useDashboardReturnRestore } from './components/useDashboardFocus';
import { DASHBOARD_VIEWS, type DashboardViewDef, type DashboardViewParamsOptions } from './dashboardRegistry';
import './dashboard-shell.css';
import './dashboard-rank.css';

const RELATED_LINKS = [
  { to: '/duel', label: '进一步验算具体兵种对拼：单位 PK' },
  { to: '/civs', label: '查阅全 56 国科技树与加成：文明百科' },
  { to: '/formations', label: '阵容推荐（需另选文明）' },
];

function elementVisible(element: Element): boolean {
  return element.getClientRects().length > 0 && element.getBoundingClientRect().height > 0;
}

function focusRescueTarget(hidden: HTMLElement): HTMLElement | null {
  const board = hidden.closest<HTMLElement>('[data-dash-board]');
  const section = hidden.closest<HTMLElement>('section[id]');
  const scope = board ?? section;
  const button = scope ? Array.from(scope.querySelectorAll<HTMLElement>('.dash-expand-btn, .econ-expand')).find(elementVisible) : null;
  if (button) return button;
  const title = scope?.querySelector<HTMLElement>('h1, h2, h3, [tabindex="-1"]') ?? null;
  if (title) {
    if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
    return title;
  }
  return document.getElementById('dashboard');
}

function useDashboardBreakpointFocusRescue() {
  useEffect(() => {
    let frame = 0;
    let lastDashboardFocus: HTMLElement | null = null;
    let focusExitIntended = false;
    const noteInputIntent = () => {
      focusExitIntended = true;
    };
    const noteKeyIntent = (event: KeyboardEvent) => {
      if (event.key === 'Tab') focusExitIntended = true;
    };
    const rememberFocus = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('#dashboard')) lastDashboardFocus = event.target;
      focusExitIntended = false;
    };
    const releaseIntentionalFocus = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement) || !event.target.closest('#dashboard')) return;
      if (event.target === lastDashboardFocus && focusExitIntended) lastDashboardFocus = null;
      focusExitIntended = false;
    };
    const rescue = () => {
      frame = 0;
      const active = document.activeElement;
      if (!(active instanceof HTMLElement)) return;
      if (active.closest('#dashboard') && elementVisible(active)) return;
      if (active !== document.body && !active.closest('#dashboard')) return;
      const hidden = active.closest('#dashboard') ? active : lastDashboardFocus;
      if (!hidden || !hidden.isConnected || !hidden.closest('#dashboard') || elementVisible(hidden)) return;
      const target = focusRescueTarget(hidden);
      if (!target || target === hidden) return;
      target.focus({ preventScroll: true });
    };
    const onResize = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(rescue);
    };
    document.addEventListener('pointerdown', noteInputIntent, true);
    document.addEventListener('keydown', noteKeyIntent, true);
    document.addEventListener('focusin', rememberFocus, true);
    document.addEventListener('focusout', releaseIntentionalFocus, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', noteInputIntent, true);
      document.removeEventListener('keydown', noteKeyIntent, true);
      document.removeEventListener('focusin', rememberFocus, true);
      document.removeEventListener('focusout', releaseIntentionalFocus, true);
      window.removeEventListener('resize', onResize);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
}

function useDashboardKeyboardFocusVisibility() {
  useEffect(() => {
    let tabNavigation = false;
    let frame = 0;
    const noteKeydown = (event: KeyboardEvent) => {
      tabNavigation = event.key === 'Tab';
    };
    const notePointer = () => {
      tabNavigation = false;
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!tabNavigation || !(event.target instanceof HTMLElement) || !event.target.closest('#dashboard')) return;
      tabNavigation = false;
      const target = event.target;
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (document.activeElement === target) ensureDashboardElementUnobscured(target);
      });
    };
    document.addEventListener('keydown', noteKeydown, true);
    document.addEventListener('pointerdown', notePointer, true);
    document.addEventListener('focusin', onFocusIn, true);
    return () => {
      document.removeEventListener('keydown', noteKeydown, true);
      document.removeEventListener('pointerdown', notePointer, true);
      document.removeEventListener('focusin', onFocusIn, true);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
}

function DashboardBreadcrumbs() {
  return (
    <BreadcrumbsRow>
      <nav className="crumbs" aria-label="面包屑">
        <Link to="/">
          <Icon name="home" /> 首页
        </Link>
        <Icon name="chevron-right" />
        <span>{SECTION_GROUPS.find((group) => group.key === 'reference')?.title ?? '资料与数据'}</span>
        <Icon name="chevron-right" />
        <span>1v1 数据看板</span>
      </nav>
    </BreadcrumbsRow>
  );
}

export default function DashboardPage({ views = DASHBOARD_VIEWS }: { views?: readonly DashboardViewDef[] }) {
  useDashboardBreakpointFocusRescue();
  useDashboardKeyboardFocusVisibility();
  const location = useLocation();
  const navigate = useNavigate();
  const resolved = resolveDashboardQuery(location.search, views, location.hash);
  const activeView = views.find((view) => view.key === resolved.tab) ?? views[0]!;
  const captureReturn = useDashboardReturnCapture();
  const returnNotice = useDashboardReturnRestore(activeView.key);
  const [noticeState, setNoticeState] = useState<{ key: string | null; dismissed: string | null }>({ key: null, dismissed: null });
  const locationState = typeof location.state === 'object' && location.state !== null ? (location.state as Record<string, unknown>) : null;
  const invalidNoticeEvent = resolved.invalidNotice || locationState?.dashboardInvalidNotice === true;
  if (invalidNoticeEvent && noticeState.key !== location.key) setNoticeState({ key: location.key, dismissed: null });
  const clearInvalidNotice = () => setNoticeState((current) => ({ ...current, dismissed: current.key }));
  const activeInvalidNotice = invalidNoticeEvent && noticeState.key === location.key && noticeState.dismissed !== location.key;
  const closeInvalidNotice = () => {
    clearInvalidNotice();
    tabRefs.current[activeView.key]?.focus();
  };
  const tabRefs = useRef<Partial<Record<DashboardViewKey, HTMLButtonElement | null>>>({});
  const anchorRef = useRef<string | null>(null);
  const previousActiveTabKey = useRef(activeView.key);
  const manualLinkRef = useRef<HTMLTextAreaElement | null>(null);
  const share = useShareLink({
    stateKey: resolved.search,
    successMessage: '已复制链接，打开后按设备显示首组。',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });
  const hasFocusSection = Boolean(readDashboardFocusSection(location.state));

  useEffect(() => {
    if (resolved.anchorId) anchorRef.current = resolved.anchorId;
  }, [resolved.anchorId]);

  useEffect(() => {
    const anchorId = anchorRef.current;
    if (!anchorId) return;
    let cancelled = false;
    let timer = 0;
    const startedAt = Date.now();
    const attempt = () => {
      if (cancelled) return;
      const target = document.getElementById(anchorId);
      if (target) {
        anchorRef.current = null;
        target.scrollIntoView({ block: 'start' });
        return;
      }
      if (Date.now() - startedAt < 5000) timer = window.setTimeout(attempt, 100);
    };
    timer = window.setTimeout(attempt, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeView.key, resolved.search]);

  useEffect(() => {
    if (typeof window !== 'undefined' && !dashboardLocationIsCurrent(location, window.location.hash)) return;
    const needsUniqueEntryKey = location.key === 'default';
    if (!resolved.needsReplace && !needsUniqueEntryKey && location.pathname === '/dashboard') return;
    const currentState = typeof location.state === 'object' && location.state !== null ? (location.state as Record<string, unknown>) : {};
    const nextState = resolved.invalidNotice ? { ...currentState, dashboardInvalidNotice: true } : undefined;
    navigate({ pathname: '/dashboard', search: resolved.search, hash: '' }, { replace: true, state: nextState });
  }, [location, navigate, resolved.invalidNotice, resolved.needsReplace, resolved.search]);

  useEffect(() => {
    if (previousActiveTabKey.current === activeView.key) return;
    previousActiveTabKey.current = activeView.key;
    if (hasFocusSection) return;
    tabRefs.current[activeView.key]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeView.key, hasFocusSection]);

  const activateView = (key: DashboardViewKey) => {
    if (key === activeView.key) return;
    clearInvalidNotice();
    navigate({ pathname: '/dashboard', search: dashboardTabSearch(key) });
  };
  const focusAndActivate = (index: number) => {
    const target = views[index];
    if (!target) return;
    activateView(target.key);
    tabRefs.current[target.key]?.focus();
  };
  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % views.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + views.length) % views.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = views.length - 1;
    if (next < 0) return;
    event.preventDefault();
    focusAndActivate(next);
  };
  const updateViewParams = (params: Record<string, string | undefined>, options?: DashboardViewParamsOptions) => {
    clearInvalidNotice();
    const search = updateDashboardViewSearch(activeView, resolved.search, params);
    if (search === resolved.search) return;
    const state: Record<string, unknown> = { dashboardStateMutation: true };
    if (options?.resetEntryKeys?.length) state.dashboardResetEntryKeys = [...options.resetEntryKeys];
    navigate({ pathname: '/dashboard', search }, { replace: options?.replace === true, state });
  };
  useEffect(() => {
    if (!share.manualLink) return;
    const box = manualLinkRef.current;
    if (box) {
      box.focus();
      box.select();
    }
  }, [share.manualLink]);
  const copyCurrent = () => void share.copy(() => sharePageUrl('/dashboard', resolved.search, document.baseURI));
  const ActiveComponent = activeView.component;
  const patch = DATA_SOURCES.patch?.build ?? 188329;
  const modelView = activeView.key === 'windows' || activeView.key === 'nogold';

  return (
    <section id="dashboard" className="pane dash-page" aria-labelledby="dashboard-title" onClickCapture={captureReturn}>
      <DashboardBreadcrumbs />
      <header className="dash-head">
        <div className="dash-head-copy">
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" />
            1V1 STRATEGY DASHBOARD
          </p>
          <h1 id="dashboard-title">1v1 数据看板</h1>
          <p className="dash-head-desc">{activeView.headerDesc}</p>
        </div>
        <div className="dash-head-util ds-row">
          <button type="button" className="btn btn-secondary dash-copy-btn" onClick={copyCurrent}>
            <Icon name={share.copied ? 'check' : 'copy'} />
            {share.copied ? '已复制链接' : '复制当前链接'}
          </button>
          <span {...share.statusProps} className="dash-copy-status">
            {share.status}
          </span>
          {share.manualLink && (
            <label className="dash-copy-fallback ds-muted-xs">
              完整链接
              <textarea ref={manualLinkRef} readOnly value={share.manualLink} onFocus={(event) => event.currentTarget.select()} />
            </label>
          )}
        </div>
      </header>

      <details className="dash-scope-bar ds-surface">
        <summary className="dash-scope-summary ds-row-between">
          <span className="dash-scope-brief ds-row">
            <Icon name="database" />
            <span>
              DE <span className="num nw">{patch}</span> · 仅 <span className="num nw">1v1</span> 单排 · {modelView ? '模型评分' : '资料与计算'}
            </span>
          </span>
          <span className="dash-scope-toggle ds-inline-sm">
            <span className="dash-scope-more">口径说明</span>
            <span className="dash-scope-less">收起说明</span>
            <Icon name="chevron-down" className="ic dash-scope-caret" />
          </span>
        </summary>
        <div className="dash-scope-body ds-text2-sm">
          <p>
            不含队友加成和团战商路。 <span>{activeView.renderScopeDetail(patch)}</span>
          </p>
        </div>
      </details>

      {activeInvalidNotice && (
        <div className="dash-fallback-banner" role="status" aria-live="polite">
          <Icon name="info" />
          <p>链接里有无效或冲突的条件，已忽略。当前查看「{DASHBOARD_RESERVED_LABELS[activeView.key]}」。</p>
          <button type="button" aria-label="关闭提示" onClick={closeInvalidNotice}>
            <Icon name="x" />
          </button>
        </div>
      )}
      {returnNotice && (
        <p className="dash-return-notice" role="status">
          {returnNotice}
        </p>
      )}

      {views.length >= 2 && (
        <div className="dash-tabs ds-grid-2-sm" role="tablist" aria-label="1v1 数据看板专题视图">
          {views.map((view, index) => {
            const active = view.key === activeView.key;
            return (
              <button
                key={view.key}
                ref={(node) => {
                  tabRefs.current[view.key] = node;
                }}
                type="button"
                role="tab"
                id={`dash-tab-${view.key}`}
                aria-selected={active}
                aria-controls={`dash-panel-${view.key}`}
                tabIndex={active ? 0 : -1}
                title={view.shortDesc}
                onClick={() => activateView(view.key)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                {view.label}
              </button>
            );
          })}
        </div>
      )}

      <div
        className="dash-view-body"
        data-dashboard-view={activeView.key}
        {...(views.length >= 2 ? { role: 'tabpanel', id: `dash-panel-${activeView.key}`, 'aria-labelledby': `dash-tab-${activeView.key}` } : {})}
      >
        <Suspense fallback={<DashboardSliceSkeleton label={activeView.label} />}>
          <ActiveComponent search={resolved.search} onViewParamsChange={updateViewParams} />
        </Suspense>
      </div>

      <ToolFooter related={{ links: [...(activeView.relatedLinks ?? RELATED_LINKS)] }} />
    </section>
  );
}
