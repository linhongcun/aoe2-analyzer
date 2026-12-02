import { type ImgHTMLAttributes, type ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { civs, civByEn } from '../../../data';
import { searchShortcutLabel } from '../../../domain/platform';
import { preloadGlobalSearch, requestGlobalSearch } from '../../../shared/search/globalSearch';
import { HOME_GROUPS, QUICK_TOOL_SECTIONS, WIKI, splitGroupSubgroups, type Section } from '../../../shared/nav/sections';
import { img } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { HOME_AGE_PICS, HOME_BUILDING_PICS, HOME_EMBLEM_CIVS, HOME_REFERENCE_COPY, HOME_UNIT_PICS } from '../homeReference';
import '../home.css';

// React 18.3.1 DOMProperty 尚未收录 fetchPriority，传小写属性兼顾类型严格、零开发态警告与原生高优先级抓取（升级 React 19 后可改回 fetchPriority="high"；issue 1314）。
const HERO_ART_PRIORITY = { fetchpriority: 'high' } as unknown as ImgHTMLAttributes<HTMLImageElement>;

function wikiEntry(key: keyof typeof HOME_REFERENCE_COPY): Section {
  const section = WIKI.find((item) => item.key === key);
  if (!section) throw new Error(`缺少资料入口 ${key}`);
  return section;
}

function withNums(text: string): ReactNode[] {
  return text.split(/(\d+(?:\.\d+)?)/g).map((part, index) =>
    /^\d/.test(part) ? (
      <span className="num nw" key={index}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function ExampleIcons({ paths, size }: { paths: readonly string[]; size: number }) {
  return (
    <span className="home-examples" aria-hidden="true">
      {paths.map((path) => (
        <img key={path} src={img(path)} alt="" width={size} height={size} />
      ))}
    </span>
  );
}

export default function Home() {
  const { search } = useLocation();
  if (search) {
    const params = new URLSearchParams(search);
    if (params.has('sgv') || params.has('sg')) {
      params.delete('sgv');
      params.delete('sg');
      const nextSearch = params.toString();
      return <Navigate to={nextSearch ? { pathname: '/', search: `?${nextSearch}` } : '/'} replace />;
    }
  }
  // 顶栏百科里已有首页专用卡的四项不再进下方目录；文明对比、地图和文明加成留在资料与对比。
  const featured = new Set(WIKI.filter((section) => !section.hideNav && section.key !== 'maps').map((section) => section.key));
  const catalog = HOME_GROUPS.map((group) => ({
    ...group,
    sections: group.sections.filter((section) => !featured.has(section.key)),
  })).filter((group) => group.sections.length > 0);
  const emblems = HOME_EMBLEM_CIVS.flatMap((en) => {
    const found = civByEn(en);
    return found ? [found.en.toLowerCase()] : [];
  });
  // 四张资料卡同级排列，右上角的数量都从当前数据算出。
  const reference = [
    { key: 'civs', count: civs.length, art: emblems.map((en) => `civs/${en}.webp`), size: 40 },
    { key: 'units', count: __CATALOG_COUNTS__.units, art: HOME_UNIT_PICS.map((pic) => `units/${pic}.webp`), size: 32 },
    { key: 'buildings', count: __CATALOG_COUNTS__.buildings, art: HOME_BUILDING_PICS.map((pic) => `buildings/${pic}.webp`), size: 32 },
    { key: 'techs', count: __CATALOG_COUNTS__.techs, art: HOME_AGE_PICS.map((pic) => `techs/${pic}.webp`), size: 32 },
  ] as const;

  const renderToolList = (sections: readonly Section[], cols: '2' | '3') => (
    <ul className="home-tool-list" data-cols={cols}>
      {sections.map((section) => (
        <li key={section.key}>
          <Link to={section.path}>
            <span className="home-tool-name">
              <Icon name={section.icon} className="ic home-tool-icon" />
              <span>{section.label}</span>
            </span>
            <span className="home-tool-about">{withNums(section.desc)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <section id="home" className="pane home-page">
      <section className="home-mast" aria-labelledby="site-title">
        <div className="home-mast-bg" aria-hidden="true">
          <img className="home-mast-art" src={img('atmosphere/home-hero.webp')} alt="" width={1376} height={768} decoding="async" {...HERO_ART_PRIORITY} />
          <div className="home-mast-scrim" />
        </div>
        <div className="home-mast-content">
          <p className="home-kicker">资料与计算</p>
          <h1 id="site-title">帝国时代 II 分析器</h1>
          <p className="home-lede">查精准资料，算战斗模拟、经济建造与文明对比。</p>
          <button
            type="button"
            className="home-search"
            data-testid="home-search"
            aria-label="全局搜索"
            aria-keyshortcuts="Control+K Meta+K"
            onClick={() => requestGlobalSearch()}
            onPointerEnter={() => preloadGlobalSearch()}
            onFocus={() => preloadGlobalSearch()}
          >
            <Icon name="search" />
            <span>搜索文明、单位、科技、经济回本…</span>
            <kbd>{searchShortcutLabel()}</kbd>
          </button>
        </div>
      </section>

      <section className="home-ref" aria-labelledby="home-ref-title">
        <h2 id="home-ref-title">资料</h2>
        <div className="home-ref-grid">
          {reference.map((item) => {
            const entry = wikiEntry(item.key);
            return (
              <Link className="home-ref-card" data-k={item.key} to={entry.path} key={item.key}>
                <span className="home-ref-top">
                  <ExampleIcons paths={item.art} size={item.size} />
                  <span className="home-ref-count num nw">{item.count}</span>
                </span>
                <span className="home-ref-name">{entry.label}</span>
                <span className="home-ref-desc">{HOME_REFERENCE_COPY[item.key]}</span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="home-quick" data-testid="home-quick" aria-labelledby="home-quick-title">
        <h2 id="home-quick-title" className="home-quick-title">
          常用工具
        </h2>
        <ul className="home-quick-list">
          {QUICK_TOOL_SECTIONS.map((section) => (
            <li key={section.key}>
              <Link className="home-quick-item" to={section.path}>
                <span className="home-quick-icon" aria-hidden="true">
                  <Icon name={section.icon} />
                </span>
                <span className="home-quick-label nw">{section.label}</span>
                <Icon name="chevron-right" className="ic home-quick-arrow" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-catalog" data-testid="home-catalog" aria-labelledby="home-catalog-title">
        <h2 id="home-catalog-title">工具与资料</h2>
        <div className="home-catalog-grid">
          {catalog.map((group) => {
            const subs = splitGroupSubgroups(group, group.sections);
            return (
              <section key={group.key} className="home-group" data-group={group.key} aria-labelledby={`home-${group.key}`}>
                <div className="home-group-head">
                  <h3 className="home-group-title" id={`home-${group.key}`}>
                    {group.title}
                  </h3>
                  <p className="home-group-count">
                    <span className="num nw">{group.sections.length}</span> 项
                  </p>
                  <p className="home-group-desc">{group.desc}</p>
                </div>
                {subs ? (
                  <div className="home-subgroups">
                    {subs.map((sg) => (
                      <div key={sg.key} className="home-subgroup" data-count={sg.sections.length}>
                        <h4 className="home-subgroup-title">
                          {sg.title} <span className="num nw">{sg.sections.length} 项</span>
                        </h4>
                        {renderToolList(sg.sections, sg.sections.length === 3 ? '3' : '2')}
                      </div>
                    ))}
                  </div>
                ) : (
                  renderToolList(group.sections, group.sections.length === 3 ? '3' : '2')
                )}
              </section>
            );
          })}
        </div>
      </section>
    </section>
  );
}
