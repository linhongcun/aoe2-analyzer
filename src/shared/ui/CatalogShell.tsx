import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { WIKI } from '../nav/sections';
import { Icon, type IconName } from './Icon';
import { Breadcrumbs } from './layout';
import './catalog-shell.css';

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
}: CatalogShellProps) {
  const currentSection = WIKI.find((section) => section.key === current);
  if (!currentSection) throw new Error(`未知百科目录：${current}`);
  const metricValue = __CATALOG_COUNTS__[current];
  const shellClass = `catalog-shell${mobileDetailCrumbs ? ' catalog-shell--mobile-detail' : ''}`;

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
          <div className="cat-banner-main ds-row">
            <span className="cat-icon ds-center">
              <Icon name={currentSection.icon} />
            </span>
            <div className="lhead cat-title-copy">
              <p className="ds-section-head cat-kicker">
                <span className="ds-diamond" aria-hidden="true" />
                <span className="ds-kicker">{kicker ?? en.toUpperCase()}</span>
              </p>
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
