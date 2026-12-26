import { Suspense, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { Link, matchPath, useLocation } from 'react-router-dom';
import { civs } from '../data';
import { catalogCivByRouteEn } from '../domain/civRoute';
import { searchShortcutLabel } from '../domain/platform';
import CivAboutFeedback from '../features/civs/components/CivAboutFeedback';
import { PAGES } from '../shared/nav/pageRegistry';
import { DRAWER_QUICK_SECTIONS, TOPBAR_DIRECT_SECTIONS, WIKI_MENU_SECTIONS } from '../shared/nav/sections';
import { CommandPaletteShell, usePaletteShell } from '../shared/search/CommandPaletteShell';
import { bindGlobalSearch, type GlobalSearchOpenOptions } from '../shared/search/globalSearch';
import '../shared/styles/community-tools.css';
import '../shared/styles/editorial-shell.css';
import { Icon } from '../shared/ui/Icon';
import { Loading } from '../shared/ui/widgets';
import { DATA_SOURCES, REPO, versionLabel } from '../shared/utils/dataInfo';
import { extractSameDocHashRoute, resolveDesktopFocusSelector } from '../domain/portalNavigation';
import { lockBodyScroll } from '../shared/utils/bodyScrollLock';
import { RouteScrollMainRegisterContext } from '../shared/utils/routeScrollOwner';
import { usePortalNavigationCoordinator } from './navigation/usePortalNavigationCoordinator';
import { useCommandPaletteLoader } from './search/useCommandPaletteLoader';
import { NavItem } from './nav/NavItem';
import { MobileTheme, ThemeSwitch } from './nav/ThemeControls';
import { ToolsMenu } from './nav/ToolsMenu';
import { WikiMenu } from './nav/WikiMenu';
import { SiteFooter } from './SiteFooter';
import { useTheme } from './theme/useTheme';

const civDetailPath = PAGES.find((page) => page.key === 'civ-detail')!.path;

type DrawerCloseMode = 'cancel' | 'navigate' | 'search' | 'viewport-expand';

function focusFirstVisible(selectors: readonly string[]): boolean {
  for (const selector of selectors) {
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if (el.getClientRects().length > 0) {
        el.focus();
        return true;
      }
    }
  }
  return false;
}

function PaletteLoading() {
  return (
    <p className="cmdk-status" role="status">
      正在加载搜索面板…
    </p>
  );
}

function PaletteLoadError({ retry }: { retry: () => void }) {
  const shell = usePaletteShell();
  return (
    <div className="cmdk-error" role="alert">
      <p>搜索面板加载失败。请检查网络后重试。</p>
      <button
        type="button"
        className="cmdk-retry"
        onClick={() => {
          retry();
          requestAnimationFrame(() => shell.focusInput());
        }}
      >
        <Icon name="refresh-cw" /> 重试加载
      </button>
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { pathname, search, hash } = useLocation();
  const isHome = pathname === '/';
  const civMatch = matchPath({ path: civDetailPath, end: true }, pathname);
  const footerCiv = civMatch ? catalogCivByRouteEn(civs, civMatch.params.en ?? '') : undefined;
  const { resolved, select } = useTheme();
  const nav = useRef<HTMLElement>(null);
  const burger = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLElement>(null);
  const registerMainElement = useContext(RouteScrollMainRegisterContext);
  useLayoutEffect(() => {
    registerMainElement(main.current);
    return () => registerMainElement(null);
  }, [registerMainElement]);
  const pathnameRef = useRef(pathname);
  const drawerCloseMode = useRef<DrawerCloseMode>('cancel');
  const [menuAt, setMenuAt] = useState<string | null>(null);
  const menu = menuAt === pathname;
  const {
    cmdk,
    cmdkSeq,
    pendingQuery,
    setPendingQuery,
    openSearch: openCoordinatorSearch,
    closeSearch,
    selectSearchResult,
    navigateForward,
    focusMain,
  } = usePortalNavigationCoordinator({ mainRef: main });
  const palette = useCommandPaletteLoader(cmdk);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const closeDrawer = useCallback((mode: DrawerCloseMode = 'cancel') => {
    drawerCloseMode.current = mode;
    setMenuAt(null);
  }, []);

  const openSearch = useCallback(
    (initialQuery?: string, options?: GlobalSearchOpenOptions) => {
      closeDrawer('search');
      openCoordinatorSearch(initialQuery, options);
    },
    [closeDrawer, openCoordinatorSearch],
  );

  useEffect(() => bindGlobalSearch({ open: openSearch, preload: palette.preload }), [openSearch, palette.preload]);

  const skipToMain = useCallback(() => {
    focusMain({ preventScroll: true });
    const target = main.current;
    const bar = target?.ownerDocument.querySelector('header.topbar');
    if (!target || !bar) return;
    const gap = target.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
    if (gap < 0) window.scrollBy(0, gap);
  }, [focusMain]);

  useEffect(() => {
    if (!menu) return;
    const mobile = window.matchMedia('(max-width: 900px)');
    if (!mobile.matches) return;
    const menuTrigger = burger.current;
    const releaseBodyScrollLock = lockBodyScroll();
    const frame = requestAnimationFrame(() => nav.current?.querySelector<HTMLButtonElement>('.drawer-close')?.focus());
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDrawer('cancel');
      } else if (event.key === 'Tab') {
        const items = [...(nav.current?.querySelectorAll<HTMLElement>('a[href], summary, button:not([disabled]):not([tabindex="-1"])') ?? [])].filter(
          (item) => item.getClientRects().length > 0 && !item.closest('details:not([open]) > :not(summary)'),
        );
        const first = items[0],
          last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    const pointer = (event: PointerEvent) => {
      if (!nav.current?.contains(event.target as Node) && !burger.current?.contains(event.target as Node)) closeDrawer('cancel');
    };
    const resize = () => {
      if (!mobile.matches) closeDrawer('viewport-expand');
    };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', pointer);
    mobile.addEventListener('change', resize);
    return () => {
      cancelAnimationFrame(frame);
      releaseBodyScrollLock();
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', pointer);
      mobile.removeEventListener('change', resize);
      const mode = drawerCloseMode.current;
      if (mode === 'cancel') {
        requestAnimationFrame(() => menuTrigger?.focus());
      } else if (mode === 'viewport-expand') {
        requestAnimationFrame(() => {
          if (!focusFirstVisible(resolveDesktopFocusSelector(pathnameRef.current))) focusMain({ preventScroll: true });
        });
      }
    };
  }, [menu, closeDrawer, focusMain]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (cmdk) closeSearch('cancel');
        else {
          const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          openSearch(undefined, { kind: 'hotkey', triggerEl: active });
        }
      }
    };
    addEventListener('keydown', h);
    return () => removeEventListener('keydown', h);
  }, [cmdk, closeSearch, openSearch]);

  const handleNavClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
    const targetPath = extractSameDocHashRoute(anchor?.getAttribute('href') ?? null, window.location.href);
    if (!menu || !targetPath) return;
    event.preventDefault();
    closeDrawer('navigate');
    navigateForward(targetPath);
  };

  const PaletteBody = palette.state.status === 'ready' ? palette.state.Component : null;

  return (
    <>
      <a
        href={`#${pathname}${search}${hash}`}
        className="skip-link"
        onClick={(e) => {
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          skipToMain();
        }}
      >
        跳到主内容
      </a>
      <header className={`topbar editorial-topbar${isHome ? ' is-home' : ''}`}>
        <div className="topbar-inner">
          <Link to="/" className="brand" aria-label="AoE2 分析器，首页" data-t="home-brand">
            <span className="brand-badge" aria-hidden="true">
              <Icon name="crown" />
            </span>
            <span className="brand-title">AoE2 分析器</span>
          </Link>
          {menu && <div className="nav-backdrop" aria-hidden="true" />}
          <nav
            ref={nav}
            id="main-navigation"
            className={menu ? 'mainnav open' : 'mainnav'}
            aria-label="主导航"
            role={menu ? 'dialog' : undefined}
            aria-modal={menu || undefined}
            onClickCapture={handleNavClickCapture}
          >
            <div className="drawer-head">
              <span className="drawer-brand" aria-hidden="true">
                <span className="brand-badge">
                  <Icon name="crown" />
                </span>
                <span>AoE2 分析器</span>
              </span>
              <button type="button" className="iconbtn drawer-close" aria-label="关闭菜单" onClick={() => closeDrawer('cancel')}>
                <Icon name="x" />
              </button>
            </div>
            <div className="ngroup">
              {menu ? (
                <>
                  <span className="nav-group-label">常用工具</span>
                  <div className="drawer-quick">
                    {DRAWER_QUICK_SECTIONS.map((s) => (
                      <Link
                        key={s.key}
                        to={s.path}
                        className={`drawer-quick-item${s.match.test(pathname) ? ' is-current' : ''}`}
                        aria-current={s.match.test(pathname) ? 'page' : undefined}
                        data-t={s.key}
                      >
                        <Icon name={s.icon} />
                        {s.label}
                      </Link>
                    ))}
                  </div>
                  <Link to="/" className={`nitem${isHome ? ' on' : ''}`} aria-current={isHome ? 'page' : undefined} data-t="home">
                    <Icon name="home" />
                    首页
                  </Link>
                  <span className="nav-group-label">百科目录</span>
                  {WIKI_MENU_SECTIONS.map((s) => (
                    <NavItem key={s.key} s={s} path={pathname} />
                  ))}
                  <span className="nav-group-label">更多工具</span>
                  <ToolsMenu key={`drawer:${pathname}`} path={pathname} drawerOpen onNavigateForward={navigateForward} />
                </>
              ) : (
                <>
                  <Link to="/" className={`nitem${isHome ? ' on' : ''}`} aria-current={isHome ? 'page' : undefined} data-t="home">
                    <Icon name="home" />
                    首页
                  </Link>
                  <WikiMenu path={pathname} onNavigateForward={navigateForward} />
                  {TOPBAR_DIRECT_SECTIONS.map((s) => (
                    <NavItem key={s.key} s={s} path={pathname} />
                  ))}
                  <ToolsMenu key={`bar:${pathname}`} path={pathname} drawerOpen={false} onNavigateForward={navigateForward} />
                </>
              )}
            </div>
            {menu && <MobileTheme resolved={resolved} onSelect={select} />}
            {menu && (
              <div className="drawer-footer">
                <Link
                  to="/about-data"
                  className={`drawer-data-link${pathname === '/about-data' ? ' on' : ''}`}
                  aria-current={pathname === '/about-data' ? 'page' : undefined}
                  aria-label={`关于数据（DE ${DATA_SOURCES.patch.build}），数据版本：${versionLabel(DATA_SOURCES)}，查看数据来源与补丁说明`}
                >
                  <Icon name="database" />
                  <span>
                    关于数据（DE <span className="num nw">{DATA_SOURCES.patch.build}</span>）
                  </span>
                </Link>
                <a href={REPO} className="drawer-repo-link" target="_blank" rel="noopener noreferrer" aria-label="GitHub 开源仓库（在新标签页打开）">
                  <Icon name="github" />
                  <span>GitHub 开源仓库</span>
                  <Icon name="external-link" className="ic drawer-ext-ic" />
                </a>
              </div>
            )}
          </nav>
          <div className="topbar-controls">
            <style>{'.editorial-topbar .searchbtn kbd[data-shortcut]::before { content: attr(data-shortcut); }'}</style>
            <button
              type="button"
              className="searchbtn"
              onClick={(event) => openSearch(undefined, { kind: 'topbar-search', triggerEl: event.currentTarget })}
              onPointerEnter={palette.preload}
              onFocus={palette.preload}
              aria-label="全局搜索"
              aria-keyshortcuts="Meta+K Control+K"
            >
              <Icon name="search" />
              <span>全局搜索</span>
              <kbd aria-hidden="true" data-shortcut={searchShortcutLabel()} />
            </button>
            <Link
              to="/about-data"
              className={`topbar-ver${pathname === '/about-data' ? ' on' : ''}`}
              aria-current={pathname === '/about-data' ? 'page' : undefined}
              aria-label={`数据版本：${versionLabel(DATA_SOURCES)}，查看数据来源与补丁说明`}
            >
              <span className="topbar-ver-dot" aria-hidden="true" />
              <span className="num nw">DE {DATA_SOURCES.patch.build}</span>
            </Link>
            <ThemeSwitch resolved={resolved} onSelect={select} />
            <a
              href={REPO}
              className="topbar-repo"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GitHub 开源仓库（在新标签页打开）"
              title="GitHub 开源仓库（在新标签页打开）"
            >
              <Icon name="github" />
              <span>开源</span>
            </a>
          </div>
          <button
            ref={burger}
            type="button"
            className="iconbtn burger"
            aria-label="菜单"
            aria-expanded={menu}
            aria-controls="main-navigation"
            onClick={() => {
              if (menu) closeDrawer('cancel');
              else {
                drawerCloseMode.current = 'cancel';
                setMenuAt(pathname);
              }
            }}
          >
            <Icon name={menu ? 'x' : 'menu'} />
          </button>
        </div>
      </header>
      <main ref={main} id="main-content">
        <Suspense fallback={<Loading />}>{children}</Suspense>
      </main>
      {cmdk && (
        <CommandPaletteShell
          key={cmdkSeq}
          onClose={() => closeSearch('cancel')}
          onClear={() => setPendingQuery('')}
          inputProps={{
            value: pendingQuery,
            onChange: (event) => setPendingQuery(event.target.value),
          }}
        >
          {palette.state.status === 'error' && <PaletteLoadError retry={palette.retry} />}
          {(palette.state.status === 'idle' || palette.state.status === 'loading') && <PaletteLoading />}
          {PaletteBody && (
            <PaletteBody
              key={cmdkSeq}
              query={pendingQuery}
              onQueryChange={setPendingQuery}
              onNavigateSelect={selectSearchResult}
              onCancelClose={() => closeSearch('cancel')}
            />
          )}
        </CommandPaletteShell>
      )}
      {footerCiv ? <CivAboutFeedback key={footerCiv.en} civ={footerCiv.en} /> : <SiteFooter />}
    </>
  );
}
