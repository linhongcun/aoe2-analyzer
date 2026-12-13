import { Link, Navigate, useLocation } from 'react-router-dom';
import { civs } from '../../../data';
import { searchShortcutLabel } from '../../../domain/platform';
import { HOME_GROUPS, HOME_QUICK_SECTIONS } from '../../../shared/nav/sections';
import { preloadGlobalSearch, requestGlobalSearch } from '../../../shared/search/globalSearch';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { DATA_SOURCES, REPO } from '../../../shared/utils/dataInfo';
import { heroStats, type HeroCountInput } from '../heroStats';
import '../home.css';

const HOT_TERMS = ['蒙古', '游侠', '双刃斧', '箭塔'] as const;

const QUICK_CARD_COPY: Record<string, { title: string; desc: string; icon?: IconName }> = {
  units: { title: '单位百科', desc: '查属性、克制和升级路线' },
  formations: { title: '阵容推荐', desc: '按文明查配兵建议和阵容短板', icon: 'layout-grid' },
  production: { title: '生产与费用', desc: '算持续生产开销和训练总价' },
};

function HomeContent() {
  const counts: HeroCountInput = {
    civs: civs.length,
    units: __CATALOG_COUNTS__.units,
    techs: __CATALOG_COUNTS__.techs,
    buildings: __CATALOG_COUNTS__.buildings,
  };
  const stats = heroStats(counts);
  const total = HOME_GROUPS.reduce((sum, group) => sum + group.sections.length, 0);

  return (
    <section id="home" className="pane home-page">
      <section className="home-hero" aria-labelledby="site-title">
        <Link to="/about-data" className="home-ver-pill">
          <span className="home-ver-dot" aria-hidden="true" />
          <span>
            <span className="num nw">DE {DATA_SOURCES.patch.build}</span>
            {' · '}
            <span className="num nw">{DATA_SOURCES.patch.date}</span>
            {' · 免费开源 · 离线可用'}
          </span>
        </Link>
        <h1 id="site-title">
          帝国时代 II <span className="home-title-accent">分析器</span>
        </h1>
        <p className="home-lede">
          <span className="num nw">1v1</span> 资料库与模拟推演台。查文明与兵种，自由推演开局与经济，做 <span className="num nw">2D</span> 战斗仿真与产能核算。
        </p>
        <button
          type="button"
          className="home-search-bar"
          onClick={() => requestGlobalSearch()}
          onPointerEnter={preloadGlobalSearch}
          onFocus={preloadGlobalSearch}
        >
          <Icon name="search" className="ic home-search-ic" />
          <span className="home-search-placeholder">搜索文明、单位、科技、建筑、文明加成…</span>
          <kbd className="home-search-kbd">{searchShortcutLabel()}</kbd>
        </button>
        <div className="home-hot-row" aria-label="热门搜索词">
          <span className="home-hot-label">热门：</span>
          {HOT_TERMS.map((term) => (
            <button
              key={term}
              type="button"
              className="home-hot-chip"
              onClick={() => requestGlobalSearch(term)}
              onPointerEnter={preloadGlobalSearch}
              onFocus={preloadGlobalSearch}
            >
              {term}
            </button>
          ))}
        </div>
      </section>

      <section className="home-bento-wrap" aria-label="核心功能入口">
        <div className="home-bento-grid">
          <Link to="/civs" className="home-bento-card home-bento-dark" data-k="civs">
            <span className="home-bento-top-ic" aria-hidden="true">
              <Icon name="flag" />
            </span>
            <h2>探索文明百科</h2>
            <p>
              <span className="num nw">{counts.civs}</span> 个文明，按必备单位与科技筛选，查看独特单位、科技树和加成。
            </p>
            <dl className="home-bento-stats">
              {stats.map((item) => (
                <div key={item.key} className="home-bento-stat">
                  <dd className="num nw">{item.value}</dd>
                  <dt>{item.label}</dt>
                </div>
              ))}
            </dl>
          </Link>

          <Link to="/sandbox" className="home-bento-card home-bento-teal" data-k="sandbox">
            <div className="home-bento-copy">
              <h2>进入沙盘推演</h2>
              <p>按文明、地图与目标自由推演开局流程、多维经济曲线与外部骚扰情景。</p>
            </div>
            <span className="home-bento-deco" aria-hidden="true">
              <Icon name="compass" />
            </span>
          </Link>

          <Link to="/duel" className="home-bento-card home-bento-gold" data-k="duel">
            <div className="home-bento-copy">
              <h2>单位 PK 模拟</h2>
              <p>
                <span className="num nw">1v1</span> / N vs M / 混编 <span className="num nw">2D</span> 战场仿真、防御建筑驻军、伤害拆解与回放。
              </p>
            </div>
            <span className="home-bento-deco" aria-hidden="true">
              <Icon name="swords" />
            </span>
          </Link>
        </div>

        <div className="home-quick-grid">
          {HOME_QUICK_SECTIONS.map((section) => {
            const copy = QUICK_CARD_COPY[section.key];
            return (
              <Link key={section.key} to={section.path} className="home-quick-card" data-k={section.key}>
                <span className="home-quick-ic" aria-hidden="true">
                  <Icon name={copy?.icon ?? section.icon} />
                </span>
                <span className="home-quick-title">{copy?.title ?? section.label}</span>
                <span className="home-quick-desc">{copy?.desc ?? section.homeCoreDesc ?? section.desc}</span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="home-catalog-wrap" aria-labelledby="home-catalog-title">
        <div className="home-catalog-head">
          <h2 id="home-catalog-title">全部工具与资料</h2>
          <span className="home-catalog-total num nw">{total} 项</span>
        </div>
        <div className="home-catalog" data-testid="home-catalog">
          {HOME_GROUPS.map((group) => (
            <section key={group.key} className="home-group" data-group={group.key} aria-labelledby={`home-${group.key}`}>
              <div className="home-group-head">
                <h3 className="home-group-title" id={`home-${group.key}`}>
                  {group.title}
                </h3>
                <span className="home-group-dot" aria-hidden="true">
                  ·
                </span>
                <span className="home-group-count num nw">{group.sections.length}</span>
              </div>
              <ul className="home-tool-list" data-cols={group.sections.length <= 4 ? '1' : '2'}>
                {group.sections.map((section) => (
                  <li key={section.key}>
                    <Link className="home-card" to={section.path}>
                      <Icon name={section.icon} className="ic home-tool-icon" />
                      <span>{section.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </section>

      <section className="home-community" aria-label="开源社区声明">
        <div className="home-community-copy">
          <h2>开源共建，数值可追溯。</h2>
          <p>非官方玩家开源工具，全部核心属性与加成均派生自决定版固定 .dat 文件，无广告、免登录。</p>
        </div>
        <div className="home-community-actions">
          <Link to="/about-data" className="home-community-btn home-community-sec">
            核对数据来源
          </Link>
          <a href={REPO} className="home-community-btn home-community-pri" target="_blank" rel="noopener noreferrer">
            <Icon name="github" />
            <span>GitHub</span>
          </a>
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
      const rest = params.toString();
      return <Navigate to={rest ? `/?${rest}` : '/'} replace />;
    }
  }
  return <HomeContent />;
}
