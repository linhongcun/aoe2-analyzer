/** 通用页头原语：面包屑、侧栏块与列表页头（issue 1779：原 DetailPage 已统一收口至 DetailHero + DetailShell）。 */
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
/** 列表页统一头部：面包屑 + 可选编辑风微标 + 标题 + 说明。level=1 时标题用 h1 作页面主标题，外观与 h2 相同 */
export const ListHead = ({ title, desc, level = 2, kicker }: { title: string; desc: ReactNode; level?: 1 | 2; kicker?: string }) => {
  const H = level === 1 ? 'h1' : 'h2';
  return (
    <>
      <Breadcrumbs />
      {kicker && (
        <p className="ds-kicker">
          <span className="ds-diamond" aria-hidden="true" />
          {kicker}
        </p>
      )}
      <div className="lhead">
        <H>{title}</H>
        <span className="note">{desc}</span>
      </div>
    </>
  );
};
