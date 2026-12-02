import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { WIKI, type Section } from '../nav/sections';
import { Icon } from './Icon';
import { Breadcrumbs } from './layout';
import './catalog-shell.css';

type CatalogKey = 'civs' | 'units' | 'buildings' | 'techs' | 'maps' | 'bonuses';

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
  /** 适用页把既有搜索/筛选/命中计数/清空/视图切换组合成插槽传入（bonuses 例外）；shell 只排版，不读取其数据。 */
  toolbar?: ReactNode;
  /** 仅 maps 窄屏详情面：保留 DOM，但 CSS 收成面包屑行。 */
  mobileDetailCrumbs?: boolean;
}

const CATALOG_KEYS = ['civs', 'units', 'buildings', 'techs', 'maps', 'bonuses'] as const;
const CATALOG_KEY_SET: ReadonlySet<string> = new Set(CATALOG_KEYS);
const catalogSections = WIKI.filter((section): section is Section & { key: CatalogKey } => CATALOG_KEY_SET.has(section.key));

export function CatalogShell({
  current,
  title,
  en,
  kicker,
  description,
  descriptionClassName,
  metricUnit,
  metricNote,
  toolbar,
  mobileDetailCrumbs = false,
}: CatalogShellProps) {
  const tabsRef = useRef<HTMLElement>(null);
  const currentSection = catalogSections.find((section) => section.key === current);
  if (!currentSection) throw new Error(`未知百科目录：${current}`);
  const metricValue = __CATALOG_COUNTS__[current];
  const shellClass = `catalog-shell${mobileDetailCrumbs ? ' catalog-shell--mobile-detail' : ''}`;

  useEffect(() => {
    const nav = tabsRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active) return;
    const targetLeft = active.offsetLeft - (nav.clientWidth - active.clientWidth) / 2;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    nav.scrollTo({ left: Math.max(0, targetLeft), behavior: reduced ? 'auto' : 'smooth' });
  }, [current]);

  return (
    <div className={shellClass}>
      <section className="cat-banner">
        <div className="cat-banner-art" aria-hidden="true">
          <img src={`${import.meta.env.BASE_URL}img/atmosphere/home-hero.webp`} alt="" />
        </div>
        <div className="cat-banner-content">
          <div className="cat-banner-top">
            <Breadcrumbs />
          </div>
          <div className="cat-banner-main">
            <span className="cat-icon">
              <Icon name={currentSection.icon} />
            </span>
            <div className="lhead cat-title-copy">
              <p className="ds-section-head cat-kicker">
                <span className="ds-diamond" aria-hidden="true" />
                <span className="ds-kicker">{kicker ?? en.toUpperCase()}</span>
              </p>
              <div className="cat-title-line">
                <h1>{title}</h1>
                <span className="cat-en" lang="en">
                  {en}
                </span>
              </div>
              <p className={descriptionClassName ? `note ${descriptionClassName}` : 'note'}>{description}</p>
            </div>
            <div className="cat-banner-metric">
              <strong className="num nw">{metricValue}</strong>
              <span>{metricUnit}</span>
              <small>{metricNote}</small>
            </div>
          </div>
        </div>
      </section>
      <nav className="cat-tabs" aria-label="百科目录" ref={tabsRef}>
        {catalogSections.map((section) => (
          <Link key={section.key} to={section.path} aria-current={section.key === current ? 'page' : undefined}>
            <Icon name={section.icon} />
            <span className="cat-tab-label">{section.label}</span>
            <span className="cat-tab-count num nw">{__CATALOG_COUNTS__[section.key]}</span>
          </Link>
        ))}
        <span className="cat-tabs-note">目录数据快照</span>
      </nav>
      {toolbar && <div className="cat-toolbar-slot">{toolbar}</div>}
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
