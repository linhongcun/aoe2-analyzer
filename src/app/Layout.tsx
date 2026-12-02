import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, matchPath, useLocation } from 'react-router-dom';
import { Icon } from '../shared/ui/Icon';
import { MobileTheme, ThemeMenu } from './nav/ThemeControls';
import { SiteFooter } from './SiteFooter';
import { Loading } from '../shared/ui/widgets';
import { QUICK_TOOL_SECTIONS, WIKI } from '../shared/nav/sections';
import { NavItem } from './nav/NavItem';
import { ToolsMenu } from './nav/ToolsMenu';
import { DATA_SOURCES, REPO, versionLabel } from '../shared/utils/dataInfo';
import { PAGES } from '../shared/nav/pageRegistry';
import { civs } from '../data';
import { catalogCivByRouteEn } from '../domain/civRoute';
import { searchShortcutLabel } from '../domain/platform';
import CivAboutFeedback from '../features/civs/components/CivAboutFeedback';
import { bindGlobalSearch } from '../shared/search/globalSearch';
import { useTheme } from './theme/useTheme';
import '../shared/styles/editorial-shell.css';
import '../shared/styles/community-tools.css';

// 全局搜索带着拼音索引和加成数据，改为第一次打开时才加载，不进首页入口包（issue 280）。
const loadCommandPalette = () => import('../features/search/components/CommandPalette');
const CommandPalette = lazy(loadCommandPalette);
const civDetailPath = PAGES.find((page) => page.key === 'civ-detail')!.path;

/**
 * 搜索分包加载期间先画出与正式面板同结构的外壳和「加载中」，输入框可立即打字；
 * 弹窗出现后把已输入的文字作为初始查询带进去（issue 280 / 325）。
 */
function PalettePending({ onType, onClose }: { onType: (value: string) => void; onClose: () => void }) {
  const [value, setValue] = useState('');
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="cmdk-mask" onClick={onClose}>
      <div
        className="cmdk"
        role="dialog"
        aria-modal="true"
        aria-label="全局搜索"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'Tab') {
            // 与正式面板一致：加载期间输入框也是唯一的 Tab 停靠点。
            e.preventDefault();
            input.current?.focus();
          }
        }}
      >
        <div className="cmdk-in">
          <Icon name="search" />
          <input
            ref={input}
            autoFocus
            aria-label="全局搜索"
            placeholder="搜索文明、单位、科技、页面、开局"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              onType(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <ul className="cmdk-list" role="listbox" aria-label="搜索结果">
          <li className="note" role="presentation">
            加载中
          </li>
        </ul>
      </div>
    </div>
  );
}

/** 外点的默认焦点行为结束后归还触发按钮；新弹窗接管焦点时不抢回。 */
function returnFocusAfterClose(target: HTMLElement | null) {
  requestAnimationFrame(() => {
    const dialogOpen = [...document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open]')].some((dialog) => dialog.getClientRects().length > 0);
    if (!dialogOpen) target?.focus();
  });
}

export function Layout({ children }: { children: ReactNode }) {
  const { pathname, search, hash } = useLocation();
  const civMatch = matchPath({ path: civDetailPath, end: true }, pathname);
  const footerCiv = civMatch ? catalogCivByRouteEn(civs, civMatch.params.en ?? '') : undefined;
  const { preference, select } = useTheme();
  const nav = useRef<HTMLElement>(null);
  const burger = useRef<HTMLButtonElement>(null);
  const [menuAt, setMenuAt] = useState<string | null>(null);
  const menu = menuAt === pathname; // 路由变化后自动收起
  const [cmdk, setCmdk] = useState(false);
  const searchTrigger = useRef<HTMLElement | null>(null);
  const main = useRef<HTMLElement>(null);
  const closeSearch = useCallback(() => setCmdk(false), []);
  // 每次输入都触发重渲染：正在进行的懒加载渲染会以最新文字重来，提交时不丢字。
  const [pendingQuery, setPendingQuery] = useState('');
  const openSearch = useCallback(() => {
    searchTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPendingQuery('');
    setMenuAt(null);
    setCmdk(true);
  }, []);
  useEffect(() => bindGlobalSearch({ open: openSearch, preload: () => void loadCommandPalette() }), [openSearch]);
  /** 让 main 临时可聚焦并移入焦点；离开后去掉 tabindex，平时点击正文不会把焦点吸到 main 上。 */
  const focusMain = useCallback((options?: FocusOptions) => {
    const target = main.current;
    if (!target) return;
    target.setAttribute('tabindex', '-1');
    target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
    target.focus(options);
  }, []);
  /** 跳到主内容：正文开头停在吸顶栏下方，不被顶栏挡住 */
  const skipToMain = useCallback(() => {
    focusMain({ preventScroll: true });
    const target = main.current;
    const bar = target?.ownerDocument.querySelector('header.topbar');
    if (!target || !bar) return;
    const gap = target.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
    if (gap < 0) window.scrollBy(0, gap);
  }, [focusMain]);
  useEffect(() => {
    if (cmdk) return;
    const target = searchTrigger.current;
    if (!target) return;
    // 等关闭和路由更新提交后再恢复；页面内的触发元素可能已随导航卸载。
    const frame = requestAnimationFrame(() => {
      if (target.isConnected) target.focus();
      if (target.isConnected && document.activeElement === target && target !== document.body) return;
      // 只在需要兜底时临时让 main 可聚焦，避免平时点击正文把焦点吸到 main 上。
      focusMain();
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
        const first = items[0];
        const last = items[items.length - 1];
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
      {/* 页面上第一个 Tab 停点。href 用当前页：普通点击只移动焦点、不改地址；中键、Ctrl/⌘+点击或「在新标签页打开」沿用这个地址，不会把 #main-content 当成路由。 */}
      <a
        href={`#${pathname}${search}${hash}`}
        className="skip-link"
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          skipToMain();
        }}
      >
        跳到主内容
      </a>
      <header className="topbar editorial-topbar">
        <Link to="/" className="brand" aria-label="帝国时代 II 分析器">
          <span className="brand-badge" aria-hidden="true"><Icon name="shield" className="ic hic" /></span>
          <span className="brand-copy"><span className="brand-title">帝国时代 II</span><span className="brand-sub">ANALYZER | 分析器</span></span>
        </Link>
        {menu && <div className="nav-backdrop" aria-hidden="true" />}
        <nav
          ref={nav}
          id="main-navigation"
          className={menu ? 'mainnav open' : 'mainnav'}
          aria-label="主导航"
          role={menu ? 'dialog' : undefined}
          aria-modal={menu || undefined}
          onClick={(event) => {
            if ((event.target as Element).closest('a[href]')) setMenuAt(null);
          }}
        >
          <div className="drawer-head">
            <span className="drawer-brand" aria-hidden="true"><span className="brand-badge"><Icon name="shield" /></span><span>帝国时代 II</span></span>
            <button type="button" className="iconbtn drawer-close" aria-label="关闭菜单" onClick={() => setMenuAt(null)}>
              <Icon name="x" />
            </button>
          </div>
          {/* issue 774：外观段放到抽屉首屏（导航上方），≤900 页头主题按钮隐藏时不必滚到抽屉底部才能切主题。 */}
          {menu && <MobileTheme preference={preference} onSelect={select} />}
          <div className="ngroup">
            <span className="nav-group-label">01 百科直达</span>
            <Link to="/" className={`nitem${pathname === '/' ? ' on' : ''}`} aria-current={pathname === '/' ? 'page' : undefined} data-t="home">
              <Icon name="home" />
              首页
            </Link>
            {WIKI.filter((s) => !s.hideNav).map((s) => (
              <NavItem key={s.key} s={s} path={pathname} />
            ))}
            {menu && (
              <>
                <span className="nav-group-label">02 常用工具</span>
                <div className="drawer-quick">
                  {QUICK_TOOL_SECTIONS.map((s) => (
                    <Link
                      key={s.key}
                      to={s.path}
                      className={`drawer-quick-item${s.match.test(pathname) ? ' is-current' : ''}`}
                      aria-current={s.match.test(pathname) ? 'page' : undefined}
                    >
                      <Icon name={s.icon} />
                      {s.label}
                    </Link>
                  ))}
                </div>
                <span className="nav-group-label">03 全部工具</span>
              </>
            )}
            <ToolsMenu key={menu ? `drawer:${pathname}` : `bar:${pathname}`} path={pathname} drawerOpen={menu} />
          </div>
          {menu && (
            <div className="drawer-footer">
              <Link
                to="/about-data"
                className={`drawer-data-link${pathname === '/about-data' ? ' on' : ''}`}
                aria-label={`关于数据（DE ${DATA_SOURCES.patch.build}），数据版本：${versionLabel(DATA_SOURCES)}，查看数据来源与补丁说明`}
              >
                <Icon name="database" />
                <span>关于数据（DE {DATA_SOURCES.patch.build}）</span>
              </Link>
              <a href={REPO} className="drawer-repo-link" target="_blank" rel="noopener noreferrer" aria-label="GitHub 仓库（在新标签页打开）">
                <Icon name="github" />
                <span>GitHub 仓库</span>
                <Icon name="external-link" className="ic drawer-ext-ic" />
              </a>
            </div>
          )}
        </nav>
        <div className="topbar-controls">
        <Link
          to="/about-data"
          className="verbadge"
          data-t="version-badge"
          title="关于数据：来源、固定版本与补丁说明"
          aria-label={`数据版本：${versionLabel(DATA_SOURCES)}，查看数据来源与补丁说明`}
        >
          <Icon name="database" />
          <span className="verbadge-full">数据版本：{versionLabel(DATA_SOURCES)}</span>
          <span className="verbadge-short" aria-hidden="true">
            数据
          </span>
        </Link>
        <button
          className="searchbtn"
          onClick={openSearch}
          onPointerEnter={() => void loadCommandPalette()}
          onFocus={() => void loadCommandPalette()}
          aria-label="全局搜索"
        >
          <Icon name="search" />
          <span>搜索</span>
          <kbd>{searchShortcutLabel()}</kbd>
        </button>
        <a
          href={REPO}
          className="iconbtn topbar-repo"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="GitHub 仓库（在新标签页打开）"
          title="GitHub 仓库（在新标签页打开）"
        >
          <Icon name="github" />
        </a>
        <ThemeMenu preference={preference} onSelect={select} />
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
      </header>
      <main ref={main} id="main-content">
        <Suspense fallback={<Loading />}>{children}</Suspense>
      </main>
      {cmdk && (
        <Suspense fallback={<PalettePending onType={setPendingQuery} onClose={closeSearch} />}>
          <CommandPalette open onClose={closeSearch} initialQuery={pendingQuery} />
        </Suspense>
      )}
      {footerCiv ? (
        <CivAboutFeedback key={footerCiv.en} civ={footerCiv.en} />
      ) : (
        <SiteFooter />
      )}
    </>
  );
}
