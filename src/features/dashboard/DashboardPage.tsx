import { Suspense, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import {
  DASHBOARD_RESERVED_LABELS,
  dashboardLocationIsCurrent,
  dashboardTabSearch,
  defaultDashboardSubTab,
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
import { DASHBOARD_VIEWS, type DashboardBasisKind, type DashboardViewDef, type DashboardViewParamsOptions } from './dashboardRegistry';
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
  { to: '/formations', label: '阵容推荐', spanFull: true },
];

const BASIS_SUB_LABEL: Readonly<Record<DashboardBasisKind, string>> = {
  model: '模型评分',
  reference: '科技树资料',
  calc: '条件实算',
};

const elementVisible = (el: Element) => el.getClientRects().length > 0 && el.getBoundingClientRect().height > 0;
const topbarBottom = () => document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;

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

function renderScopeBrief(kind: DashboardBasisKind, patch: number) {
  if (kind === 'model') return <>模型评分 · <span className="nw">不代表实战胜率</span></>;
  if (kind === 'reference') return <>科技树资料 · <span className="nw">DE <span className="num nw">{patch}</span> 固定统计</span></>;
  return <>条件实算 · <span className="nw">DE <span className="num nw">{patch}</span> 同条件复算</span></>;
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

export default function DashboardPage({ views = DASHBOARD_VIEWS }: { views?: readonly DashboardViewDef[] }) {
  useDashboardShellFocusHelpers();
  const location = useLocation();
  const navigate = useNavigate();
  const navType = useNavigationType();
  const resolved = resolveDashboardQuery(location.search, views, location.hash);
  const activeView = views.find((v) => v.key === resolved.tab) ?? views[0]!;
  const activeSub = resolved.sub ?? defaultDashboardSubTab(activeView.key);
  const captureReturn = useDashboardReturnCapture();
  const returnNotice = useDashboardReturnRestore(activeView.key);
  const [noticeState, setNoticeState] = useState<{ key: string | null; dismissed: string | null }>({ key: null, dismissed: null });
  const locState = typeof location.state === 'object' && location.state !== null ? (location.state as Record<string, unknown>) : null;
  const invalidEvent = resolved.invalidNotice || locState?.dashboardInvalidNotice === true;
  const rawInvalidKeys = resolved.invalidKeys ?? (Array.isArray(locState?.dashboardInvalidKeys) ? (locState.dashboardInvalidKeys as string[]) : []);
  const econPhysOnlyInvalid =
    !resolved.fallbackTab &&
    activeView.key === 'economy' &&
    resolved.sub === 'physical' &&
    rawInvalidKeys.length > 0 &&
    rawInvalidKeys.every((k) => k === 'farms' || k === 'hc');
  if (invalidEvent && noticeState.key !== location.key) setNoticeState({ key: location.key, dismissed: null });
  const clearInvalidNotice = () => setNoticeState((cur) => ({ ...cur, dismissed: cur.key }));
  const showInvalidNotice = invalidEvent && noticeState.key === location.key && noticeState.dismissed !== location.key;

  const tabRefs = useRef<Partial<Record<DashboardViewKey, HTMLButtonElement | null>>>({});
  const pendingAnchorRef = useRef<{ id: string; key: string } | null>(null);
  const prevTabRef = useRef(activeView.key);
  const manualLinkRef = useRef<HTMLTextAreaElement | null>(null);
  const share = useShareLink({
    stateKey: resolved.search,
    successMessage: '已复制当前专题和条件。',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });
  const hasFocusSection = Boolean(readDashboardFocusSection(location.state));
  const subAlignKeyRef = useRef<string | null>(null);

  // Stash anchor before replace clears location.hash so consecutive searches inside one sub-tab re-target (issue 2622).
  useLayoutEffect(() => {
    if (resolved.anchorId) pendingAnchorRef.current = { id: resolved.anchorId, key: location.key };
  }, [resolved.anchorId, location.key]);

  useEffect(() => {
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
  }, [activeView.key, activeSub, resolved.search, location.key, resolved.anchorId]);

  useEffect(() => {
    if (typeof window !== 'undefined' && !dashboardLocationIsCurrent(location, window.location.hash)) return;
    if (!resolved.needsReplace && location.key !== 'default' && location.pathname === '/dashboard') return;
    const curState = typeof location.state === 'object' && location.state !== null ? (location.state as Record<string, unknown>) : {};
    const preserveFocusSection = typeof curState.focusSection === 'string' && curState.focusSection.length > 0;
    const nextState = resolved.invalidNotice
      ? {
          ...curState,
          dashboardInvalidNotice: true,
          ...(resolved.invalidKeys?.length ? { dashboardInvalidKeys: [...resolved.invalidKeys] } : {}),
        }
      : preserveFocusSection
        ? curState
        : undefined;
    navigate({ pathname: '/dashboard', search: resolved.search, hash: '' }, { replace: true, state: nextState });
  }, [location, navigate, resolved.invalidKeys, resolved.invalidNotice, resolved.needsReplace, resolved.search]);

  useEffect(() => {
    if (prevTabRef.current === activeView.key) return;
    prevTabRef.current = activeView.key;
    if (!hasFocusSection) tabRefs.current[activeView.key]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeView.key, hasFocusSection]);

  // On history POP while focus sits inside either tablist, move focus onto the active tab of that level.
  useEffect(() => {
    if (navType !== 'POP') return;
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active.getAttribute('role') !== 'tab') return;
    if (active.closest('[data-testid="dash-primary-tabs"]')) {
      const target = tabRefs.current[activeView.key];
      if (target && target !== active) {
        target.focus({ preventScroll: true });
        ensureDashboardElementUnobscured(target);
      }
    } else if (active.closest('[data-testid="dash-sub-tabs"]') && activeSub) {
      const target = document.getElementById(`dash-sub-tab-${activeView.key}-${activeSub}`);
      if (target && target !== active) {
        target.focus({ preventScroll: true });
        ensureDashboardElementUnobscured(target);
      }
    }
  }, [navType, activeView.key, activeSub]);

  // Bring the sub-tab bar below the sticky topbar when directly opening a non-default sub-tab whose heading or conditions sit below the fold (issue 2622).
  useEffect(() => {
    const defaultSub = defaultDashboardSubTab(activeView.key);
    if (!defaultSub || !activeSub || activeSub === defaultSub) return;
    if (resolved.anchorId || pendingAnchorRef.current || hasFocusSection || navType === 'POP') return;
    const alignToken = `${activeView.key}|${activeSub}|${resolved.search}`;
    if (subAlignKeyRef.current === alignToken) return;
    let cancelled = false;
    let timer = 0;
    let frame = 0;
    const startedAt = Date.now();
    const attempt = () => {
      if (cancelled || pendingAnchorRef.current) return;
      const bar = document.querySelector<HTMLElement>('[data-testid="dash-sub-tabs"]');
      const panel = document.querySelector<HTMLElement>('.dash-sub-panel');
      const loading = Boolean(panel?.querySelector('.dash-skeleton[aria-busy="true"]'));
      if (!bar || !panel || loading) {
        if (Date.now() - startedAt < 5000) timer = window.setTimeout(attempt, 80);
        return;
      }
      subAlignKeyRef.current = alignToken;
      const safeTop = topbarBottom() + 12;
      const barRect = bar.getBoundingClientRect();
      const foldBottom = window.innerHeight - 12;
      const heading = panel.querySelector<HTMLElement>('h2, h3');
      const headingBelowFold = Boolean(heading && heading.getBoundingClientRect().bottom > foldBottom);
      const controls = Array.from(
        panel.querySelectorAll<HTMLElement>(
          '.econ-phys-controls, .econ-payoff-controls, .econ-controls, .dash-filter-row, .dash-segmented, .ceil-controls, .combat-controls, [role="radiogroup"]',
        ),
      ).filter(elementVisible);
      const controlsBelowFold = controls.some((el) => el.getBoundingClientRect().bottom > foldBottom);
      if (barRect.top < safeTop - 4 || barRect.top > window.innerHeight - 160 || headingBelowFold || controlsBelowFold) {
        window.scrollTo({ top: Math.max(0, window.scrollY + barRect.top - safeTop), behavior: 'auto' });
      }
    };
    frame = window.requestAnimationFrame(attempt);
    return () => {
      cancelled = true;
      if (frame) window.cancelAnimationFrame(frame);
      if (timer) window.clearTimeout(timer);
    };
  }, [activeView.key, activeSub, hasFocusSection, navType, resolved.anchorId, resolved.search]);

  useEffect(() => {
    if (!share.manualLink) return;
    manualLinkRef.current?.focus();
    manualLinkRef.current?.select();
  }, [share.manualLink]);

  const activateView = (key: DashboardViewKey) => {
    if (key === activeView.key) return;
    clearInvalidNotice();
    pendingAnchorRef.current = null;
    navigate({ pathname: '/dashboard', search: dashboardTabSearch(key) });
  };

  const activateSubTab = (sub: string) => {
    if (sub === activeSub) return;
    clearInvalidNotice();
    pendingAnchorRef.current = null;
    navigate({ pathname: '/dashboard', search: dashboardTabSearch(activeView.key, sub) });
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
    const btn = tabRefs.current[target.key];
    if (btn) {
      btn.focus({ preventScroll: true });
      ensureDashboardElementUnobscured(btn);
    }
  };

  const updateViewParams = (params: Record<string, string | undefined>, options?: DashboardViewParamsOptions) => {
    clearInvalidNotice();
    const search = updateDashboardViewSearch(activeView, resolved.search, params, activeSub);
    if (search === resolved.search) return;
    const state: Record<string, unknown> = { dashboardStateMutation: true };
    if (options?.resetEntryKeys?.length) state.dashboardResetEntryKeys = [...options.resetEntryKeys];
    navigate({ pathname: '/dashboard', search }, { replace: options?.replace === true, state });
  };

  const ActiveComponent = activeView.component;
  const patch = DATA_SOURCES.patch?.build ?? 188329;
  const modelViews = views.filter((v) => v.navGroup === 'model');
  const objectiveViews = views.filter((v) => v.navGroup !== 'model');
  const orderedViews = [...modelViews, ...objectiveViews];
  const renderTabButton = (view: DashboardViewDef) => {
    const active = view.key === activeView.key;
    const index = orderedViews.findIndex((v) => v.key === view.key);
    const isObjective = view.navGroup !== 'model';
    return (
      <button
        key={view.key}
        ref={(node) => { tabRefs.current[view.key] = node; }}
        type="button"
        role="tab"
        id={`dash-tab-${view.key}`}
        aria-selected={active}
        aria-controls={`dash-panel-${view.key}`}
        aria-describedby={isObjective ? 'dash-group-objective-title' : 'dash-group-model-title dash-group-model-note'}
        tabIndex={active ? 0 : -1}
        title={view.shortDesc}
        className={isObjective ? 'is-objective' : 'is-model'}
        onClick={() => activateView(view.key)}
        onKeyDown={(e) => onTabKeyDown(e, index)}
      >
        <span className="dash-tab-label">{view.label}</span>
        {isObjective && <span className="dash-tab-sub">{BASIS_SUB_LABEL[view.basisKind]}</span>}
      </button>
    );
  };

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
            <button
              type="button"
              className="btn btn-secondary dash-copy-btn"
              aria-label={share.copied ? '已复制链接' : '复制当前链接'}
              onClick={() => void share.copy(() => sharePageUrl('/dashboard', resolved.search, document.baseURI))}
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

      <details className="dash-scope-bar ds-surface">
        <summary className="dash-scope-summary ds-row-between">
          <span className="dash-scope-brief ds-row">
            <Icon name="database" />
            <span>{renderScopeBrief(activeView.basisKind, patch)}</span>
          </span>
          <span className="dash-scope-toggle ds-inline-sm">
            <span className="dash-scope-more">口径说明</span>
            <span className="dash-scope-less">收起说明</span>
            <Icon name="chevron-down" className="ic dash-scope-caret" />
          </span>
        </summary>
        <div className="dash-scope-body ds-text2-sm">
          <p>仅 <span className="num nw">1v1</span> 单排，不含队友加成和团战商路。 <span>{activeView.renderScopeDetail(patch)}</span></p>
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
        <div className="dash-tabs-shell">
          <div className="dash-tabs-group-heads" aria-hidden="true">
            {modelViews.length > 0 && (
              <div className="dash-tab-group-head is-model">
                <span id="dash-group-model-title" className="dash-tab-group-title">模型评分（仅供参考）</span>
                <span className="dash-tab-group-meta num nw">{modelViews.length} 项</span>
                <span id="dash-group-model-note" className="dash-tab-group-note">启发式评分，非实战胜率</span>
              </div>
            )}
            {objectiveViews.length > 0 && (
              <div className="dash-tab-group-head is-objective">
                <span id="dash-group-objective-title" className="dash-tab-group-title">客观实算与资料</span>
                <span className="dash-tab-group-meta num nw">{objectiveViews.length} 项</span>
              </div>
            )}
          </div>
          <div
            className="dash-tabs dash-tabs-grouped"
            role="tablist"
            aria-label="1v1 数据看板专题视图"
            data-testid="dash-primary-tabs"
          >
            {orderedViews.map(renderTabButton)}
          </div>
        </div>
      )}

      <div
        className="dash-view-body"
        data-dashboard-view={activeView.key}
        {...(views.length >= 2 ? { role: 'tabpanel', id: `dash-panel-${activeView.key}`, 'aria-labelledby': `dash-tab-${activeView.key}` } : {})}
      >
        <Suspense fallback={<SliceStateGuard status="loading" label={activeView.label} />}>
          <ActiveComponent search={resolved.search} subTab={activeSub} onSubTabChange={activateSubTab} onViewParamsChange={updateViewParams} />
        </Suspense>
      </div>

      <ToolFooter related={{ label: '相关工具', links: [...(activeView.relatedLinks ?? RELATED_LINKS)] }} />
    </section>
  );
}
