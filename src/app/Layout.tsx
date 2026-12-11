import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, matchPath, useLocation } from 'react-router-dom';
import { civs } from '../data';
import { catalogCivByRouteEn } from '../domain/civRoute';
import { searchShortcutLabel } from '../domain/platform';
import CivAboutFeedback from '../features/civs/components/CivAboutFeedback';
import { PAGES } from '../shared/nav/pageRegistry';
import { DRAWER_QUICK_SECTIONS, TOPBAR_DIRECT_SECTIONS, WIKI_MENU_SECTIONS } from '../shared/nav/sections';
import { CommandPaletteShell } from '../shared/search/CommandPaletteShell';
import { bindGlobalSearch } from '../shared/search/globalSearch';
import '../shared/styles/community-tools.css';
import '../shared/styles/editorial-shell.css';
import { Icon } from '../shared/ui/Icon';
import { Loading } from '../shared/ui/widgets';
import { DATA_SOURCES, REPO, versionLabel } from '../shared/utils/dataInfo';
import { NavItem } from './nav/NavItem';
import { MobileTheme, ThemeSwitch } from './nav/ThemeControls';
import { ToolsMenu } from './nav/ToolsMenu';
import { WikiMenu } from './nav/WikiMenu';
import { SiteFooter } from './SiteFooter';
import { useTheme } from './theme/useTheme';

const loadCommandPalette = () => import('../features/search/components/CommandPalette');
const CommandPalette = lazy(loadCommandPalette);
const civDetailPath = PAGES.find((page) => page.key === 'civ-detail')!.path;

function PalettePending({
  initialQuery = '',
  onType,
  onClose,
}: {
  initialQuery?: string;
  onType: (value: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initialQuery);
  return (
    <CommandPaletteShell
      onClose={onClose}
      onClear={() => {
        setValue('');
        onType('');
      }}
      inputProps={{
        value,
        onChange: (e) => {
          setValue(e.target.value);
          onType(e.target.value);
        },
        onKeyDown: (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        },
      }}
    >
      <ul className="cmdk-list" role="listbox" aria-label="搜索结果">
        <li className="note" role="presentation">
          加载中
        </li>
      </ul>
    </CommandPaletteShell>
  );
}

function returnFocusAfterClose(target: HTMLElement | null) {
  requestAnimationFrame(() => {
    const dialogOpen = [...document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open]')].some((d) => d.getClientRects().length > 0);
    if (!dialogOpen) target?.focus();
  });
}

export function Layout({ children }: { children: ReactNode }) {
  const { pathname, search, hash } = useLocation();
  const isHome = pathname === '/';
  const civMatch = matchPath({ path: civDetailPath, end: true }, pathname);
  const footerCiv = civMatch ? catalogCivByRouteEn(civs, civMatch.params.en ?? '') : undefined;
  const { resolved, select } = useTheme();
  const nav = useRef<HTMLElement>(null);
  const burger = useRef<HTMLButtonElement>(null);
  const searchTrigger = useRef<HTMLElement | null>(null);
  const main = useRef<HTMLElement>(null);
  const [menuAt, setMenuAt] = useState<string | null>(null);
  const [cmdk, setCmdk] = useState(false);
  const [cmdkSeq, setCmdkSeq] = useState(0);
  const [pendingQuery, setPendingQuery] = useState('');
  const menu = menuAt === pathname;
  const closeSearch = useCallback(() => setCmdk(false), []);
  const openSearch = useCallback((initialQuery?: string) => {
    searchTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPendingQuery(initialQuery ?? '');
    setCmdkSeq((n) => n + 1);
    setMenuAt(null);
    setCmdk(true);
  }, []);
  useEffect(() => bindGlobalSearch({ open: openSearch, preload: () => void loadCommandPalette() }), [openSearch]);

  const focusMain = useCallback((options?: FocusOptions) => {
    const target = main.current;
    if (!target) return;
    target.setAttribute('tabindex', '-1');
    target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
    target.focus(options);
  }, []);
  const skipToMain = useCallback(() => {
    focusMain({ preventScroll: true });
    const target = main.current;
    const bar = target?.ownerDocument.querySelector('header.topbar');
    if (!target || !bar) return;
    const gap = target.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
    if (gap < 0) window.scrollBy(0, gap);
  }, [focusMain]);

  useEffect(() => {
    if (cmdk || !searchTrigger.current) return;
    const target = searchTrigger.current;
    const frame = requestAnimationFrame(() => {
      if (target.isConnected) target.focus();
      if (!(target.isConnected && document.activeElement === target && target !== document.body)) focusMain();
    });
    return () => cancelAnimationFrame(frame);
  }, [cmdk, focusMain]);

  useEffect(() => {
    if (!menu) return;
    const mobile = window.matchMedia('(max-width: 900px)');
    if (!mobile.matches) return;
    const menuTrigger = burger.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const frame = requestAnimationFrame(() => nav.current?.querySelector<HTMLButtonElement>('.drawer-close')?.focus());
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuAt(null);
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
      if (!nav.current?.contains(event.target as Node) && !burger.current?.contains(event.target as Node)) setMenuAt(null);
    };
    const resize = () => {
      if (!mobile.matches) setMenuAt(null);
    };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', pointer);
    mobile.addEventListener('change', resize);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', pointer);
      mobile.removeEventListener('change', resize);
      returnFocusAfterClose(menuTrigger);
    };
  }, [menu]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (cmdk) setCmdk(false);
        else openSearch();
      }
    };
    addEventListener('keydown', h);
    return () => removeEventListener('keydown', h);
  }, [cmdk, openSearch]);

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
          <Link to="/" className="brand" aria-label="帝国时代 II 分析器">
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
            onClick={(e) => {
              if ((e.target as Element).closest('a[href]')) setMenuAt(null);
            }}
          >
            <div className="drawer-head">
              <span className="drawer-brand" aria-hidden="true">
                <span className="brand-badge">
                  <Icon name="crown" />
                </span>
                <span>AoE2 分析器</span>
              </span>
              <button type="button" className="iconbtn drawer-close" aria-label="关闭菜单" onClick={() => setMenuAt(null)}>
                <Icon name="x" />
              </button>
            </div>
            {menu && <MobileTheme resolved={resolved} onSelect={select} />}
            <div className="ngroup">
              {menu ? (
                <>
                  <span className="nav-group-label">01 百科目录</span>
                  <Link to="/" className={`nitem${isHome ? ' on' : ''}`} aria-current={isHome ? 'page' : undefined} data-t="home">
                    <Icon name="home" />
                    首页
                  </Link>
                  {WIKI_MENU_SECTIONS.map((s) => (
                    <NavItem key={s.key} s={s} path={pathname} />
                  ))}
                  <span className="nav-group-label">02 常用工具</span>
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
                  <span className="nav-group-label">03 更多工具</span>
                  <ToolsMenu key={`drawer:${pathname}`} path={pathname} drawerOpen />
                </>
              ) : (
                <>
                  <Link to="/" className={`nitem${isHome ? ' on' : ''}`} aria-current={isHome ? 'page' : undefined} data-t="home">
                    <Icon name="home" />
                    首页
                  </Link>
                  <WikiMenu path={pathname} />
                  {TOPBAR_DIRECT_SECTIONS.map((s) => (
                    <NavItem key={s.key} s={s} path={pathname} />
                  ))}
                  <ToolsMenu key={`bar:${pathname}`} path={pathname} drawerOpen={false} />
                </>
              )}
            </div>
            {menu && (
              <div className="drawer-footer">
                <Link
                  to="/about-data"
                  className={`drawer-data-link${pathname === '/about-data' ? ' on' : ''}`}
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
            <button
              type="button"
              className="searchbtn"
              onClick={() => openSearch()}
              onPointerEnter={() => void loadCommandPalette()}
              onFocus={() => void loadCommandPalette()}
              aria-label="全局搜索"
            >
              <Icon name="search" />
              <span>全局搜索</span>
              <kbd>{searchShortcutLabel()}</kbd>
            </button>
            {!isHome && (
              <Link
                to="/about-data"
                className="topbar-ver"
                aria-label={`数据版本：${versionLabel(DATA_SOURCES)}，查看数据来源与补丁说明`}
              >
                <span className="topbar-ver-dot" aria-hidden="true" />
                <span className="num nw">DE {DATA_SOURCES.patch.build}</span>
              </Link>
            )}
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
            onClick={() => setMenuAt(menu ? null : pathname)}
          >
            <Icon name={menu ? 'x' : 'menu'} />
          </button>
        </div>
      </header>
      <main ref={main} id="main-content">
        <Suspense fallback={<Loading />}>{children}</Suspense>
      </main>
      {cmdk && (
        <Suspense fallback={<PalettePending key={cmdkSeq} initialQuery={pendingQuery} onType={setPendingQuery} onClose={closeSearch} />}>
          <CommandPalette key={cmdkSeq} open onClose={closeSearch} initialQuery={pendingQuery} />
        </Suspense>
      )}
      {footerCiv ? <CivAboutFeedback key={footerCiv.en} civ={footerCiv.en} /> : <SiteFooter />}
    </>
  );
}
