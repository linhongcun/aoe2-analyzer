import { useState, type ImgHTMLAttributes, type ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { civs } from '../../../data';
import { HOME_CORE_SECTIONS, HOME_GROUPS, splitGroupSubgroups, type Section, type SectionGroup } from '../../../shared/nav/sections';
import { img } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { DATA_SOURCES, REPO, versionLabel } from '../../../shared/utils/dataInfo';
import { heroStats, type HeroCountInput } from '../heroStats';
import '../home.css';

// React 18.3.1 DOMProperty 尚未收录 fetchPriority，传小写属性兼顾类型严格、零开发态警告与原生高优先级抓取（升级 React 19 后可改回 fetchPriority="high"；issue 1314）。
const HERO_ART_PRIORITY = { fetchpriority: 'high' } as unknown as ImgHTMLAttributes<HTMLImageElement>;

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

function ToolList({ sections, cols }: { sections: readonly Section[]; cols: '2' | '3' }) {
  return (
    <ul className="home-tool-list" data-cols={cols}>
      {sections.map((section) => (
        <li key={section.key}>
          <Link className="home-card" to={section.path}>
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
}

function HomeContent() {
  const [tab, setTab] = useState<'all' | SectionGroup>('all');
  const [heroArtFailed, setHeroArtFailed] = useState(false);
  const heroArtSrc = img('atmosphere/home-hero.webp');
  const counts: HeroCountInput = { civs: civs.length, units: __CATALOG_COUNTS__.units, techs: __CATALOG_COUNTS__.techs, buildings: __CATALOG_COUNTS__.buildings };
  const stats = heroStats(counts);
  const total = HOME_GROUPS.reduce((sum, group) => sum + group.sections.length, 0);
  const groups = tab === 'all' ? HOME_GROUPS : HOME_GROUPS.filter((group) => group.key === tab);
  const coreActions = ['浏览文明', '查阅单位', '开始核算', '开始对比'] as const;

  return (
    <section id="home" className="pane home-page">
      <section className="home-mast" aria-labelledby="site-title">
        <div className="home-mast-bg" aria-hidden="true">
          {!heroArtFailed && (
            <img className="home-mast-art" src={heroArtSrc} alt="" width={1376} height={768} decoding="async" onError={() => setHeroArtFailed(true)} {...HERO_ART_PRIORITY} />
          )}
          <div className="home-mast-scrim" />
        </div>
        <div className="home-mast-content">
          <p className="home-kicker"><span className="ds-diamond" aria-hidden="true" />1V1 资料与计算 · AGE OF EMPIRES II: DE</p>
          <h1 id="site-title">帝国时代 II <span className="home-title-accent">分析器</span></h1>
          <p className="home-lede">基于决定版固定 .dat 数据的 1v1 资料库与模拟推演台。查文明与兵种，用沙盘自由推演开局与经济，做 2D 战斗仿真与产能核算。</p>
          <div className="home-cta">
            <Link to="/civs" className="btn btn-primary"><Icon name="shield" />探索文明百科<Icon name="arrow-right" /></Link>
            <Link to="/sandbox" className="btn btn-secondary"><Icon name="compass" />进入沙盘推演<Icon name="arrow-right" /></Link>
            <Link to="/duel" className="btn btn-secondary"><Icon name="swords" />单位 PK 模拟<Icon name="arrow-right" /></Link>
          </div>
          <p className="home-data-note"><Icon name="database" />当前数据版本：{versionLabel(DATA_SOURCES)} · 免费开源 · 静态数据离线可用</p>
        </div>
        <dl className="home-stats">
          {stats.map((item) => (
            <div key={item.key} className="home-stat">
              <dt>{item.label}</dt>
              <dd className="num nw">{item.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="home-core" aria-labelledby="home-core-title">
        <div className="ds-section-head">
          <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" />QUICK TOOLS & ENCYCLOPEDIA</p>
          <h2 id="home-core-title">常用工具与百科</h2>
          <p>1v1 常用入口：查文明与单位、算生产费用或对照文明。</p>
        </div>
        <div className="home-core-grid">
          {HOME_CORE_SECTIONS.map((section, index) => (
            <Link className="home-core-card" data-k={section.key} to={section.path} key={section.key}>
              <span className="home-core-icon"><Icon name={section.icon} /></span>
              <span className="home-core-no">0{index + 1}</span>
              <span className="home-core-en">{section.en}</span>
              <span className="home-core-title">{section.label}</span>
              {(section.key === 'civs' || section.key === 'units') && (
                <span className="home-core-count num nw">{section.key === 'civs' ? `${counts.civs} 个文明` : `${counts.units} 个单位系列`}</span>
              )}
              <span className="home-core-desc">{section.homeCoreDesc ?? section.desc}</span>
              <span className="home-core-action">{coreActions[index]}<Icon name="arrow-right" /></span>
            </Link>
          ))}
        </div>
      </section>

      <section className="home-catalog-wrap" aria-labelledby="home-catalog-title">
        <div className="ds-section-head home-catalog-head">
          <div>
            <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" />ALL TOOLS & ENCYCLOPEDIA</p>
            <h2 id="home-catalog-title">全站工具与资料目录</h2>
            <p>共 <span className="num nw">{total}</span> 项 1v1 在役入口，按战斗、经济与资料用途分区。</p>
          </div>
          <div className="home-tabs" role="tablist" aria-label="目录分组">
            {(['all', ...HOME_GROUPS.map((group) => group.key)] as const).map((key, index) => {
              const group = key === 'all' ? undefined : HOME_GROUPS.find((item) => item.key === key);
              const label = key === 'all' ? '全部' : group!.title;
              const count = key === 'all' ? total : group!.sections.length;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  id={`home-tab-${key}`}
                  aria-selected={tab === key}
                  aria-controls="home-catalog"
                  tabIndex={tab === key ? 0 : -1}
                  onClick={() => setTab(key)}
                  onKeyDown={(event) => {
                    const keys = ['all', ...HOME_GROUPS.map((item) => item.key)] as const;
                    let next: number;
                    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % keys.length;
                    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index + keys.length - 1) % keys.length;
                    else if (event.key === 'Home') next = 0;
                    else if (event.key === 'End') next = keys.length - 1;
                    else return;
                    event.preventDefault();
                    setTab(keys[next] ?? 'all');
                    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
                  }}
                >
                  {label} <span className="num nw">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="home-catalog" data-testid="home-catalog" id="home-catalog" role="tabpanel" aria-labelledby={`home-tab-${tab}`}>
          {HOME_GROUPS.map((group) => {
            if (!groups.includes(group)) return null;
            const subs = splitGroupSubgroups(group, group.sections);
            return (
              <section key={group.key} className="home-group" data-group={group.key} aria-labelledby={`home-${group.key}`}>
                {tab === 'all' ? (
                  <div className="home-group-head">
                    <h3 className="home-group-title" id={`home-${group.key}`}>{group.title}</h3>
                    <p className="home-group-count"><span className="num nw">{group.sections.length} 项</span></p>
                  </div>
                ) : (
                  <h3 className="sr-only" id={`home-${group.key}`}>{group.title}</h3>
                )}
                {subs ? (
                  <div className="home-subgroups">
                    {subs.map((sg) => (
                      <div key={sg.key} className="home-subgroup" data-count={sg.sections.length}>
                        <h4 className="home-subgroup-title">{sg.title} · <span className="num nw">{sg.sections.length} 项</span></h4>
                        <ToolList sections={sg.sections} cols={sg.sections.length === 3 ? '3' : '2'} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <ToolList sections={group.sections} cols={group.sections.length === 4 ? '2' : '3'} />
                )}
              </section>
            );
          })}
        </div>
      </section>

      <section className="home-community" aria-label="开源社区声明">
        <span className="home-community-mark" aria-hidden="true" />
        <div>
          <h2>开源共建，数值可追溯。</h2>
          <p>非官方玩家开源工具，全部核心属性与加成均派生自决定版固定 .dat 文件，无广告、免登录。</p>
        </div>
        <div className="home-community-actions">
          <Link to="/about-data" className="btn btn-secondary">核对数据来源</Link>
          <a href={REPO} className="btn btn-secondary" target="_blank" rel="noopener noreferrer">GitHub 仓库</a>
        </div>
      </section>
    </section>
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
  return <HomeContent />;
}
