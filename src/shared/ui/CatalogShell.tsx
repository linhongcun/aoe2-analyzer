import { forwardRef, useCallback, useEffect, useRef, type HTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { WIKI } from '../nav/sections';
import { CatalogMobileBar, type CatalogMobileBarConfig } from './CatalogMobileBar';
import { Icon, type IconName } from './Icon';
import { Breadcrumbs } from './layout';
import './catalog-shell.css';
import './catalog-shell-clean.css';

type CatalogKey = 'civs' | 'units' | 'buildings' | 'techs' | 'maps' | 'bonuses';

interface CatalogContextLink {
  to: string;
  icon: IconName;
  label: string;
  count: string;
}

interface CatalogShellProps {
  current: CatalogKey;
  title: string;
  en: string;
  /** 缺省为 en.toUpperCase()；只在特殊文案时才覆盖。 */
  kicker?: string;
  description: ReactNode;
  descriptionClassName?: string;
  metricUnit: string;
  metricNote: ReactNode;
  /** 仅文明与文明加成目录传入，渲染于横幅右区指标卡旁（移动端排于指标条下方）。 */
  contextLink?: CatalogContextLink;
  /** 适用页把既有搜索/筛选/命中计数/清空/视图切换组合成插槽传入（bonuses 例外）；shell 只排版，不读取其数据。 */
  toolbar?: ReactNode;
  /** 仅 maps 窄屏详情面：保留 DOM，但 CSS 收成面包屑行。 */
  mobileDetailCrumbs?: boolean;
  /** 窄屏（<=720px）目录工具栏离屏后的固定轻条配置（issue 2055）；未传则不启用。 */
  mobileQuickBar?: CatalogMobileBarConfig;
  /** 页头形态：banner 为旧氛围图横幅；clean 为 Direction 2 通透页头（issue 2086，先由文明目录启用）。 */
  heroVariant?: 'banner' | 'clean';
}

export function CatalogShell({
  current,
  title,
  en,
  kicker,
  description,
  descriptionClassName,
  metricUnit,
  metricNote,
  contextLink,
  toolbar,
  mobileDetailCrumbs = false,
  mobileQuickBar,
  heroVariant = 'banner',
}: CatalogShellProps) {
  const shellRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const currentSection = WIKI.find((section) => section.key === current);
  if (!currentSection) throw new Error(`未知百科目录：${current}`);
  const metricValue = __CATALOG_COUNTS__[current];
  const clean = heroVariant === 'clean';
  const shellClass = `catalog-shell${mobileDetailCrumbs ? ' catalog-shell--mobile-detail' : ''}${clean ? ' catalog-shell--clean' : ''}`;

  return (
    <div ref={shellRef} className={shellClass}>
      <section className={clean ? 'cat-banner cat-banner--clean' : 'cat-banner'}>
        {!clean && (
          <div className="cat-banner-art" aria-hidden="true">
            <img src={`${import.meta.env.BASE_URL}img/atmosphere/home-hero.webp`} alt="" />
          </div>
        )}
        <div className="cat-banner-content">
          <div className="cat-banner-top">
            <Breadcrumbs />
          </div>
          <div className="cat-banner-main ds-row">
            {!clean && (
              <span className="cat-icon ds-center">
                <Icon name={currentSection.icon} />
              </span>
            )}
            <div className="lhead cat-title-copy">
              {!clean && (
                <p className="ds-section-head cat-kicker">
                  <span className="ds-diamond" aria-hidden="true" />
                  <span className="ds-kicker">{kicker ?? en.toUpperCase()}</span>
                </p>
              )}
              <div className="cat-title-line ds-wrap">
                <h1>{title}</h1>
                <span className="cat-en" lang="en">
                  {en}
                </span>
              </div>
              <p className={descriptionClassName ? `note ${descriptionClassName}` : 'note'}>{description}</p>
            </div>
            <div className="cat-banner-side ds-row">
              {contextLink && (
                <Link className="cat-context-link" to={contextLink.to}>
                  <Icon name={contextLink.icon} className="ic cat-context-icon" />
                  <span className="cat-context-label">{contextLink.label}</span> <span className="cat-context-count num nw">{contextLink.count}</span>
                  <Icon name="arrow-right" className="ic cat-context-arrow" />
                </Link>
              )}
              <div className="cat-banner-metric">
                <strong className="num nw">{metricValue}</strong>
                <span>{metricUnit}</span>
                <small>{metricNote}</small>
              </div>
            </div>
          </div>
        </div>
      </section>
      {toolbar && (
        <div ref={slotRef} className="cat-toolbar-slot">
          {toolbar}
        </div>
      )}
      {toolbar && mobileQuickBar && <CatalogMobileBar config={mobileQuickBar} shellRef={shellRef} slotRef={slotRef} />}
    </div>
  );
}

export function CatalogViewToggle({ value, onChange }: { value: 'grid' | 'compact'; onChange: (value: 'grid' | 'compact') => void }) {
  return (
    <div className="cat-view-toggle" role="group" aria-label="显示视图">
      <button type="button" aria-pressed={value === 'grid'} onClick={() => onChange('grid')}>
        <Icon name="layout-grid" />
        <span>网格</span>
      </button>
      <button type="button" aria-pressed={value === 'compact'} onClick={() => onChange('compact')}>
        <Icon name="list" />
        <span>紧凑</span>
      </button>
    </div>
  );
}

export const CATALOG_MOBILE_QUERY = '(max-width: 720px)';

const cx = (...parts: readonly (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

interface CatalogToolbarProps extends HTMLAttributes<HTMLDivElement> {
  filterCard: ReactNode;
  resultBar?: ReactNode;
}

export function CatalogToolbar({ filterCard, resultBar, className, ...rest }: CatalogToolbarProps) {
  return (
    <div {...rest} className={cx('cat-toolbar', className)} data-cat-toolbar="root">
      <div className="cat-filter-card" data-cat-toolbar="filter-card">
        {filterCard}
      </div>
      {resultBar}
    </div>
  );
}

interface CatalogFilterToggleProps {
  count?: number;
  open: boolean;
  controls: string;
  onClick: () => void;
  alwaysVisible?: boolean;
  className?: string;
}

export const CatalogFilterToggle = forwardRef<HTMLButtonElement, CatalogFilterToggleProps>(function CatalogFilterToggle(
  { count = 0, open, controls, onClick, alwaysVisible = false, className },
  ref,
) {
  const active = open || count > 0;
  return (
    <button
      ref={ref}
      type="button"
      className={cx('cat-filter-toggle', alwaysVisible && 'is-always', active && 'is-on', className)}
      aria-expanded={open}
      aria-controls={controls}
      onClick={onClick}
    >
      <Icon name="filter" />
      <span>{`筛选${count > 0 ? `（${count}）` : ''}`}</span>
      <Icon name="chevron-down" className="ic cat-filter-chevron" />
    </button>
  );
});

interface CatalogResultBarProps {
  count: ReactNode;
  help?: ReactNode;
  actions: ReactNode;
  activeBar?: ReactNode;
  className?: string;
}

export function CatalogResultBar({ count, help, actions, activeBar, className }: CatalogResultBarProps) {
  return (
    <div className={cx('cat-result-bar', className)} data-cat-toolbar="result-bar">
      <div className="cat-result-count">{count}</div>
      <div className="cat-result-help-slot">{help}</div>
      <div className="cat-result-actions">{actions}</div>
      {activeBar}
    </div>
  );
}

export interface CatalogHelpItem {
  title: string;
  body: ReactNode;
}

export function CatalogHelp({ items, className, listClassName }: { items: readonly CatalogHelpItem[]; className?: string; listClassName?: string }) {
  return (
    <details className={cx('cat-result-help', className)}>
      <summary>
        <Icon name="circle-help" />
        <span>目录说明</span>
        <Icon name="chevron-down" className="ic cat-help-chevron" />
      </summary>
      <dl className={cx('cat-help-list', listClassName)}>
        {items.map((item) => (
          <div key={item.title}>
            <dt>{item.title}</dt>
            <dd>{item.body}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

type HTMLElementRef<T extends HTMLElement> = { readonly current: T | null };

interface UseCatalogFilterFoldOptions {
  open: boolean;
  close: () => void;
  toggleRef: HTMLElementRef<HTMLButtonElement>;
  panelRef: HTMLElementRef<HTMLDivElement>;
}

export function useCatalogFilterFold({ open, close, toggleRef, panelRef }: UseCatalogFilterFoldOptions) {
  const focusedInPanel = useRef(false);

  useEffect(() => {
    const media = window.matchMedia(CATALOG_MOBILE_QUERY);
    const trackFocus = (event: FocusEvent) => {
      focusedInPanel.current = panelRef.current?.contains(event.target as Node) ?? false;
    };
    const change = () => {
      if (media.matches && !open && (focusedInPanel.current || panelRef.current?.contains(document.activeElement))) toggleRef.current?.focus();
    };
    document.addEventListener('focusin', trackFocus);
    media.addEventListener('change', change);
    window.addEventListener('resize', change);
    return () => {
      document.removeEventListener('focusin', trackFocus);
      media.removeEventListener('change', change);
      window.removeEventListener('resize', change);
    };
  }, [open, panelRef, toggleRef]);

  return useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Escape' && !event.defaultPrevented && open && window.matchMedia(CATALOG_MOBILE_QUERY).matches) {
        event.preventDefault();
        close();
        toggleRef.current?.focus();
      }
    },
    [open, close, toggleRef],
  );
}
