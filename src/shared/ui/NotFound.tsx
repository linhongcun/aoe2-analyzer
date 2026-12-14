import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ALL, sectionOf } from '../nav/sections';
import { suggestRoutes } from '../../domain/routeSuggestions';
import { requestGlobalSearch } from '../search/globalSearch';
import { safeDisplayPathname } from '../utils/safePath';
import { Icon } from './Icon';
import { Breadcrumbs } from './layout';
import './notFound.css';

const destinations = [...ALL.filter((section) => section.status !== 'planned'), { path: '/about-data', label: '关于数据' }];

export default function NotFound() {
  const { pathname } = useLocation();
  const section = sectionOf(pathname);
  const base = suggestRoutes(pathname, destinations);
  const suggestions = (section && base[0]?.path !== section.path ? [{ path: section.path, label: section.label }, ...base] : base)
    .filter((item, index, list) => list.findIndex((other) => other.path === item.path) === index)
    .slice(0, 3);
  useEffect(() => {
    document.documentElement.dataset.notFoundPage = 'true';
    document.title = '找不到该页 | 帝国时代 II 分析器';
    const description = '这个地址没有对应的页面，请检查链接，或通过全局搜索查找内容。';
    let tag = document.head.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!tag) {
      tag = document.createElement('meta');
      tag.name = 'description';
      document.head.append(tag);
    }
    tag.content = description;
    return () => {
      delete document.documentElement.dataset.notFoundPage;
    };
  }, []);
  return (
    <section className="pane not-found-page">
      <Breadcrumbs current="找不到该页" />
      <div className="not-found-card ds-surface">
        <p className="not-found-code">404</p>
        <h1>找不到该页</h1>
        <p className="note">这个地址没有对应的页面，请检查链接，或通过全局搜索查找内容。</p>
        <p className="not-found-path">
          当前路径：<code>{safeDisplayPathname(pathname)}</code>
        </p>
        <div className="not-found-actions">
          <Link to="/" className="btn btn-primary">
            <Icon name="home" /> 回首页
          </Link>
          <button
            type="button"
            className="btn btn-secondary"
            data-search-trigger="not-found-search"
            onClick={(event) => requestGlobalSearch(undefined, { kind: 'not-found-search', triggerEl: event.currentTarget })}
          >
            <Icon name="search" /> 打开全局搜索
          </button>
        </div>
        {suggestions.length > 0 && (
          <section aria-labelledby="not-found-suggestions">
            <h2 id="not-found-suggestions">你是不是要找</h2>
            <ul className="not-found-suggestions">
              {suggestions.map(({ path, label }) => (
                <li key={path}>
                  <Link to={path}>{label}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}
