import { forwardRef, useCallback, useEffect, useRef, type HTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { isCatalogResultZero, type CatalogResultState } from '../../domain/catalogResultCount';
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
}

interface CatalogShellProps {
  current: CatalogKey;
  title: string;
  en: string;
  description: ReactNode;
  descriptionClassName?: string;
  /** 仅文明与文明加成目录传入，渲染于页头右区（移动端独占一行）。 */
  contextLink?: CatalogContextLink;
  /** 适用页把既有搜索/筛选/命中计数/清空/视图切换组合成插槽传入（bonuses 例外）；shell 只排版，不读取其数据。 */
  toolbar?: ReactNode;
  /** 仅 maps 窄屏详情面：保留 DOM，但 CSS 收成面包屑行。 */
  mobileDetailCrumbs?: boolean;
  /** 窄屏（<=720px）目录工具栏离屏后的固定轻条配置；未传则不启用。 */
  mobileQuickBar?: CatalogMobileBarConfig;
  /** 页头形态：默认与文明目录 clean 均为无氛围图页头；clean 保留文明目录现有紧凑排版。 */
  heroVariant?: 'banner' | 'clean';
}

export function CatalogShell({
  current,
  title,
  en,
  description,
  descriptionClassName,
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
  const clean = heroVariant === 'clean';
  const shellClass = `catalog-shell${mobileDetailCrumbs ? ' catalog-shell--mobile-detail' : ''}${clean ? ' catalog-shell--clean' : ''}`;

  return (
    <div ref={shellRef} className={shellClass}>
      <section className={clean ? 'cat-banner cat-banner--clean' : 'cat-banner'}>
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
              <div className="cat-title-line ds-wrap">
                <h1>{title}</h1>
                <span className="cat-en" lang="en">
                  {en}
                </span>
              </div>
              <p className={descriptionClassName ? `note ${descriptionClassName}` : 'note'}>{description}</p>
            </div>
            {contextLink && (
              <div className="cat-banner-side ds-row">
                <Link className="cat-context-link" to={contextLink.to}>
                  <Icon name={contextLink.icon} className="ic cat-context-icon" />
                  <span className="cat-context-label">{contextLink.label}</span>
                  <Icon name="arrow-right" className="ic cat-context-arrow" />
                </Link>
              </div>
            )}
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

interface CatalogResultCountProps {
  id?: string;
  state: CatalogResultState;
  live?: boolean;
  tabIndex?: number;
  className?: string;
}

export function CatalogResultCount({ id, state, live = true, tabIndex, className }: CatalogResultCountProps) {
  const zero = isCatalogResultZero(state);
  return (
    <span
      id={id}
      tabIndex={tabIndex}
      className={cx('cat-result-cnt', state.kind === 'status' && 'is-status', className)}
      role={live ? 'status' : undefined}
      aria-live={live ? 'polite' : undefined}
      aria-atomic={live ? 'true' : undefined}
    >
      {state.kind === 'status' ? (
        <>
          <span className="cat-count-status">{state.label}</span>
          {state.detail && (
            <>
              {' '}
              <span className="cat-count-status-detail">{state.detail}</span>
            </>
          )}
        </>
      ) : state.filtered ? (
        <>
          <strong className={cx('cat-count-main num nw', zero && 'is-zero')}>{state.matched}</strong>
          {' / '}
          <span className="cat-count-ref num nw">{`${state.total} ${state.unit}`}</span>
          {state.secondary && (
            <>
              {' · '}
              <span className="cat-count-extra num nw">{`${state.secondary.count} ${state.secondary.unit}`}</span>
            </>
          )}
        </>
      ) : (
        <>
          <span className="cat-count-prefix nw">共</span>{' '}
          <strong className={cx('cat-count-main num nw', zero && 'is-zero')}>{state.total}</strong>{' '}
          <span className="cat-count-unit nw">{state.unit}</span>
          {state.secondary && (
            <>
              {' · '}
              <span className="cat-count-extra num nw">{`${state.secondary.count} ${state.secondary.unit}`}</span>
            </>
          )}
        </>
      )}
    </span>
  );
}

interface CatalogResultBarProps {
  count: ReactNode;
  scopeNote?: ReactNode;
  help?: ReactNode;
  actions: ReactNode;
  activeBar?: ReactNode;
  className?: string;
}

export function CatalogResultBar({ count, scopeNote, help, actions, activeBar, className }: CatalogResultBarProps) {
  return (
    <div className={cx('cat-result-bar', className)} data-cat-toolbar="result-bar">
      <div className={cx('cat-result-count', Boolean(scopeNote) && 'has-scope')}>
        {count}
        {scopeNote && <span className="cat-result-scope">{scopeNote}</span>}
      </div>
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
