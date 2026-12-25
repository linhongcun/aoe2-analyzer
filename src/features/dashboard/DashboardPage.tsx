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
import { SliceStateGuard } from '../../shared/ui/DashboardSectionShell';
import { Icon } from '../../shared/ui/Icon';
import { BreadcrumbsRow } from '../../shared/ui/layout';
import type { ToolRelatedLink } from '../../shared/ui/ToolPageHeader';
import { ToolFooter } from '../../shared/ui/ToolShell';
import '../../shared/ui/toolPageHeader.css';
import { useShareLink } from '../../shared/ui/useShareLink';
import { DATA_SOURCES } from '../../shared/utils/dataInfo';
import { readDashboardFocusSection } from './components/DashboardPrimitives';
import { ensureDashboardElementUnobscured, useDashboardReturnCapture, useDashboardReturnRestore } from './components/useDashboardFocus';
import { DASHBOARD_VIEWS, type DashboardViewDef, type DashboardViewParamsOptions } from './dashboardRegistry';
import './dashboard-shell.css';
import './dashboard-rank.css';

const RELATED_LINKS: ToolRelatedLink[] = [
  { to: '/duel', label: '进一步验算具体兵种对拼：单位 PK', suffix: '（默认条件）', spanFull: true },
  {
    to: '/civs',
    label: '查阅全 56 国科技树与加成：文明百科',
    content: (
      <>
        查阅全 <span className="num nw">56 国</span>科技树与加成：文明百科
      </>
    ),
    spanFull: true,
  },
  { to: '/formations', label: '阵容推荐', suffix: '（需另选文明）', spanFull: true },
];

const elementVisible = (el: Element) => el.getClientRects().length > 0 && el.getBoundingClientRect().height > 0;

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

export default function DashboardPage({ views = DASHBOARD_VIEWS }: { views?: readonly DashboardViewDef[] }) {
  useDashboardShellFocusHelpers();
  const location = useLocation();
  const navigate = useNavigate();
  const resolved = resolveDashboardQuery(location.search, views, location.hash);
  const activeView = views.find((v) => v.key === resolved.tab) ?? views[0]!;
  const captureReturn = useDashboardReturnCapture();
  const returnNotice = useDashboardReturnRestore(activeView.key);
  const [noticeState, setNoticeState] = useState<{ key: string | null; dismissed: string | null }>({ key: null, dismissed: null });
  const locState = typeof location.state === 'object' && location.state !== null ? (location.state as Record<string, unknown>) : null;
  const invalidEvent = resolved.invalidNotice || locState?.dashboardInvalidNotice === true;
  const rawInvalidKeys = resolved.invalidKeys ?? (Array.isArray(locState?.dashboardInvalidKeys) ? (locState.dashboardInvalidKeys as string[]) : []);
  const econPhysOnlyInvalid =
    !resolved.fallbackTab &&
    activeView.key === 'economy' &&
    rawInvalidKeys.length > 0 &&
    rawInvalidKeys.every((k) => k === 'farms' || k === 'hc');
  if (invalidEvent && noticeState.key !== location.key) setNoticeState({ key: location.key, dismissed: null });
  const clearInvalidNotice = () => setNoticeState((cur) => ({ ...cur, dismissed: cur.key }));
  const showInvalidNotice = invalidEvent && noticeState.key === location.key && noticeState.dismissed !== location.key;

  const tabRefs = useRef<Partial<Record<DashboardViewKey, HTMLButtonElement | null>>>({});
  const anchorRef = useRef<string | null>(null);
  const prevTabRef = useRef(activeView.key);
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
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [activeView.key, resolved.search]);

  useEffect(() => {
    if (typeof window !== 'undefined' && !dashboardLocationIsCurrent(location, window.location.hash)) return;
    if (!resolved.needsReplace && location.key !== 'default' && location.pathname === '/dashboard') return;
    const curState = typeof location.state === 'object' && location.state !== null ? (location.state as Record<string, unknown>) : {};
    navigate(
      { pathname: '/dashboard', search: resolved.search, hash: '' },
      {
        replace: true,
        state: resolved.invalidNotice
          ? {
              ...curState,
              dashboardInvalidNotice: true,
              ...(resolved.invalidKeys?.length ? { dashboardInvalidKeys: [...resolved.invalidKeys] } : {}),
            }
          : undefined,
      },
    );
  }, [location, navigate, resolved.invalidKeys, resolved.invalidNotice, resolved.needsReplace, resolved.search]);

  useEffect(() => {
    if (prevTabRef.current === activeView.key) return;
    prevTabRef.current = activeView.key;
    if (!hasFocusSection) tabRefs.current[activeView.key]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeView.key, hasFocusSection]);

  useEffect(() => {
    if (!share.manualLink) return;
    manualLinkRef.current?.focus();
    manualLinkRef.current?.select();
  }, [share.manualLink]);

  const activateView = (key: DashboardViewKey) => {
    if (key === activeView.key) return;
    clearInvalidNotice();
    navigate({ pathname: '/dashboard', search: dashboardTabSearch(key) });
  };
  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const next =
      event.key === 'ArrowRight' ? (index + 1) % views.length
      : event.key === 'ArrowLeft' ? (index - 1 + views.length) % views.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? views.length - 1
      : -1;
    if (next < 0) return;
    event.preventDefault();
    const target = views[next];
    if (!target) return;
    activateView(target.key);
    tabRefs.current[target.key]?.focus();
  };
  const updateViewParams = (params: Record<string, string | undefined>, options?: DashboardViewParamsOptions) => {
    clearInvalidNotice();
    const search = updateDashboardViewSearch(activeView, resolved.search, params);
    if (search === resolved.search) return;
    const state: Record<string, unknown> = { dashboardStateMutation: true };
    if (options?.resetEntryKeys?.length) state.dashboardResetEntryKeys = [...options.resetEntryKeys];
    navigate({ pathname: '/dashboard', search }, { replace: options?.replace === true, state });
  };

  const ActiveComponent = activeView.component;
  const patch = DATA_SOURCES.patch?.build ?? 188329;
  const modelView = activeView.key === 'windows' || activeView.key === 'nogold';

  return (
    <section id="dashboard" className="pane dash-page ds-page" aria-labelledby="dashboard-title" onClickCapture={captureReturn}>
      <header className="tool-head dash-head">
        <BreadcrumbsRow>
          <nav className="crumbs" aria-label="面包屑">
            <Link to="/"><Icon name="home" /> 首页</Link>
            <Icon name="chevron-right" />
            <span>{SECTION_GROUPS.find((g) => g.key === 'reference')?.title ?? '资料与数据'}</span>
            <Icon name="chevron-right" />
            <span>1v1 数据看板</span>
          </nav>
        </BreadcrumbsRow>
        <div className="dash-head-main">
          <div className="dash-head-copy ds-min-0">
            <h1 id="dashboard-title" className="tool-page-title">1v1 数据看板</h1>
            <p className="dash-head-desc tool-page-lead">{activeView.headerDesc}</p>
          </div>
          <div className="dash-head-util ds-row">
            <button type="button" className="btn btn-secondary dash-copy-btn" onClick={() => void share.copy(() => sharePageUrl('/dashboard', resolved.search, document.baseURI))}>
              <Icon name={share.copied ? 'check' : 'copy'} />
              {share.copied ? '已复制链接' : '复制当前链接'}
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

      <details className="dash-scope-bar ds-surface">
        <summary className="dash-scope-summary ds-row-between">
          <span className="dash-scope-brief ds-row">
            <Icon name="database" />
            <span>DE <span className="num nw">{patch}</span> · 仅 <span className="num nw">1v1</span> 单排 · {modelView ? '模型评分' : '资料与计算'}</span>
          </span>
          <span className="dash-scope-toggle ds-inline-sm">
            <span className="dash-scope-more">口径说明</span>
            <span className="dash-scope-less">收起说明</span>
            <Icon name="chevron-down" className="ic dash-scope-caret" />
          </span>
        </summary>
        <div className="dash-scope-body ds-text2-sm">
          <p>不含队友加成和团战商路。 <span>{activeView.renderScopeDetail(patch)}</span></p>
        </div>
      </details>

      {showInvalidNotice && (
        <div className="dash-fallback-banner" role="status" aria-live="polite">
          <Icon name="info" />
          <p>
            {econPhysOnlyInvalid
              ? '链接中的农田规模或手推车条件无效，已恢复该项默认值。'
              : `链接里有无效或冲突的条件，已忽略。当前查看「${DASHBOARD_RESERVED_LABELS[activeView.key]}」。`}
          </p>
          <button type="button" aria-label="关闭提示" onClick={() => { clearInvalidNotice(); tabRefs.current[activeView.key]?.focus(); }}>
            <Icon name="x" />
          </button>
        </div>
      )}
      {returnNotice && <p className="dash-return-notice" role="status">{returnNotice}</p>}

      {views.length >= 2 && (
        <div className="dash-tabs ds-grid-2-sm" role="tablist" aria-label="1v1 数据看板专题视图">
          {views.map((view, idx) => {
            const active = view.key === activeView.key;
            return (
              <button
                key={view.key}
                ref={(node) => { tabRefs.current[view.key] = node; }}
                type="button"
                role="tab"
                id={`dash-tab-${view.key}`}
                aria-selected={active}
                aria-controls={`dash-panel-${view.key}`}
                tabIndex={active ? 0 : -1}
                title={view.shortDesc}
                onClick={() => activateView(view.key)}
                onKeyDown={(e) => onTabKeyDown(e, idx)}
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
        <Suspense fallback={<SliceStateGuard status="loading" label={activeView.label} />}>
          <ActiveComponent search={resolved.search} onViewParamsChange={updateViewParams} />
        </Suspense>
      </div>

      <ToolFooter related={{ label: '相关工具', links: [...(activeView.relatedLinks ?? RELATED_LINKS)] }} />
    </section>
  );
}
