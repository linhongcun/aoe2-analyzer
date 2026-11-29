import { lazy, Suspense, useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Link, matchPath, useLocation } from 'react-router-dom';
import { Icon } from '../shared/ui/Icon';
import { Loading } from '../shared/ui/widgets';
import { QUICK_TOOL_SECTIONS, WIKI } from '../shared/nav/sections';
import { NavItem } from './nav/NavItem';
import { ToolsMenu } from './nav/ToolsMenu';
import FeedbackLink from '../shared/ui/FeedbackLink';
import { DATA_SOURCES, REPO, versionLabel } from '../shared/utils/dataInfo';
import { FEEDBACK_NOTE, SiteVersionInfo, SourceUsageStatement } from '../shared/ui/SiteInfo';
import { PAGES } from '../shared/nav/pageRegistry';
import { civs } from '../data';
import { catalogCivByRouteEn } from '../domain/civRoute';
import { searchShortcutLabel } from '../domain/platform';
import CivAboutFeedback from '../features/civs/components/CivAboutFeedback';
import { bindGlobalSearch } from '../shared/search/globalSearch';
import { useTheme } from './theme/useTheme';
import type { ThemePreference } from './theme/theme';
import '../shared/styles/editorial-shell.css';
import '../shared/styles/community-tools.css';

// 全局搜索带着拼音索引、术语表和加成数据，改为第一次打开时才加载，不进首页入口包（issue 280）。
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
            placeholder="搜索文明、单位、科技、术语、页面、开局"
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

const THEME_OPTIONS = [
  { value: 'light', label: '浅色', icon: 'sun' },
  { value: 'dark', label: '深色', icon: 'moon' },
  { value: 'system', label: '跟随系统', icon: 'monitor' },
] as const;

function ThemeMenu({ preference, onSelect }: { preference: ThemePreference; onSelect: (value: ThemePreference) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const current = THEME_OPTIONS.find((option) => option.value === preference)!;
  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      trigger.current?.focus();
    };
    const pointer = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) {
        setOpen(false);
        const target = event.target instanceof Element ? event.target : null;
        const interactive = target?.closest(
          'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [tabindex], [contenteditable="true"]',
        );
        // 外部按钮/链接保留自身交互与焦点；空白区域关闭才归还触发按钮。
        if (!interactive) returnFocusAfterClose(trigger.current);
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    panel.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    document.addEventListener('pointerdown', pointer);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', pointer);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...(panel.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (event.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (index + items.length - 1) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    items[next]?.focus();
  };
  return (
    <div
      className="theme-control"
      ref={wrap}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="iconbtn theme-trigger"
        aria-label={`主题：${current.label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="theme-menu"
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={current.icon} />
      </button>
      <div ref={panel} id="theme-menu" className="theme-menu" role="menu" aria-label="外观" hidden={!open} onKeyDown={move}>
        {THEME_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="menuitemradio"
            aria-checked={preference === option.value}
            onClick={() => {
              onSelect(option.value);
              setOpen(false);
              trigger.current?.focus();
            }}
          >
            <Icon name={option.icon} />
            <span>{option.label}</span>
            {preference === option.value && <Icon name="check" />}
          </button>
        ))}
      </div>
    </div>
  );
}

function MobileTheme({ preference, onSelect }: { preference: ThemePreference; onSelect: (value: ThemePreference) => void }) {
  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const options = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const index = options.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % options.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index + options.length - 1) % options.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    else return;
    event.preventDefault();
    const option = THEME_OPTIONS[next];
    if (option) onSelect(option.value);
    options[next]?.focus();
  };
  return (
    <section className="drawer-appearance">
      <h2 id="appearance-label">外观</h2>
      <div className="theme-segments" role="radiogroup" aria-labelledby="appearance-label" onKeyDown={move}>
        {THEME_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            tabIndex={preference === option.value ? 0 : -1}
            aria-checked={preference === option.value}
            onClick={() => onSelect(option.value)}
          >
            <Icon name={option.icon} />
            {option.label}
          </button>
        ))}
      </div>
    </section>
  );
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
        <Link to="/" className="brand">
          <Icon name="swords" className="ic hic" /> 帝国时代 II 分析器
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
            <span>导航</span>
            <button type="button" className="iconbtn drawer-close" aria-label="关闭菜单" onClick={() => setMenuAt(null)}>
              <Icon name="x" />
            </button>
          </div>
          {/* issue 774：外观段放到抽屉首屏（导航上方），≤900 页头主题按钮隐藏时不必滚到抽屉底部才能切主题。 */}
          {menu && <MobileTheme preference={preference} onSelect={select} />}
          <div className="ngroup">
            <Link to="/" className={`nitem${pathname === '/' ? ' on' : ''}`} aria-current={pathname === '/' ? 'page' : undefined} data-t="home">
              <Icon name="home" />
              首页
            </Link>
            <span className="nav-group-label">百科</span>
            {WIKI.filter((s) => !s.hideNav).map((s) => (
              <NavItem key={s.key} s={s} path={pathname} />
            ))}
            {menu && (
              <>
                <span className="nav-group-label">常用工具</span>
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
                <span className="nav-group-label">全部工具</span>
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
        {pathname !== '/' && (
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
        )}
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
        <footer className="editorial-footer">
          <p className="fbfoot">
            <FeedbackLink /> <FeedbackLink kind="feature" /> {FEEDBACK_NOTE} <SiteVersionInfo />
          </p>
          <details className="footer-sources">
            <summary>资料来源与使用声明</summary>
            <SourceUsageStatement />
          </details>
        </footer>
      )}
    </>
  );
}
