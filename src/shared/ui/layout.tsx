/** 通用页头原语：面包屑与侧栏块（issue 1779：原 DetailPage 已统一收口至 DetailHero + DetailShell）。 */
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { sectionOf } from '../nav/sections';
import { readLiveEntityBreadcrumbReturn } from '../utils/entityCatalogReturn';
import { Icon } from './Icon';
import FeedbackLink from './FeedbackLink';
import '../styles/editorial-details.css';

export function BreadcrumbsRow({ children }: { children: ReactNode }) {
  return (
    <div className="crumbs-row">
      {children}
      <FeedbackLink compact />
    </div>
  );
}

export function Breadcrumbs({ current }: { current?: string }) {
  const { pathname, state } = useLocation();
  const s = sectionOf(pathname);
  const catalogReturn = current && s ? readLiveEntityBreadcrumbReturn(state, s.path) : null;
  return (
    <BreadcrumbsRow>
      <nav className="crumbs" aria-label="面包屑">
        <Link to="/">
          <Icon name="home" /> 首页
        </Link>
        {s && (
          <>
            <Icon name="chevron-right" />
            {current ? (
              <Link to={catalogReturn ? catalogReturn.to : s.path} state={catalogReturn?.state}>
                {s.label}
              </Link>
            ) : (
              <span>{s.label}</span>
            )}
          </>
        )}
        {current && (
          <>
            <Icon name="chevron-right" />
            <span>{current}</span>
          </>
        )}
      </nav>
    </BreadcrumbsRow>
  );
}

export const SideBlock = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="sideblk">
    <h4>{title}</h4>
    {children}
  </div>
);
