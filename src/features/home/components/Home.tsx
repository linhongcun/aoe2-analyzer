import { Link, Navigate, useLocation } from 'react-router-dom';
import { searchShortcutLabel } from '../../../domain/platform';
import { HOME_GROUPS, HOME_QUICK_SECTIONS, TOPBAR_DIRECT_KEY_SET, TOPBAR_DIRECT_SECTIONS, WIKI_MENU_SECTIONS } from '../../../shared/nav/sections';
import { preloadGlobalSearch, requestGlobalSearch } from '../../../shared/search/globalSearch';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { DATA_SOURCES, REPO } from '../../../shared/utils/dataInfo';
import { useMediaQuery } from '../../../shared/utils/useMediaQuery';
import { homeWikiStats } from '../heroStats';
import { isToolPreviewKey } from '../toolPreviewSamples';
import { ToolCardPreview } from './ToolCardPreview';
import '../home.css';

const HOT_TERMS = ['蒙古', '游侠', '双刃斧', '箭塔'] as const;
const STRATEGY_CARD_DESC = '算圣物收益、拍堡耗时与直帝窗口';

type TaskCardCopy = { desc: string; descParts?: readonly [string, string]; mobileDesc?: string; gold?: boolean; icon?: IconName };

const TASK_CARD_COPY: Record<string, TaskCardCopy> = {
  sandbox: {
    desc: '选择文明和地图，推演开局步骤与经济曲线。',
    descParts: ['选择文明和地图，', '推演开局步骤与经济曲线。'],
    mobileDesc: '推演开局，查看经济曲线',
  },
  duel: {
    desc: '配置对战双方，比较伤害并查看战斗回放。',
    descParts: ['配置对战双方，', '比较伤害并查看战斗回放。'],
    mobileDesc: '看交战回放，对比双方掉血',
    gold: true,
  },
  formations: { desc: '选择我方文明，查看配兵建议。', mobileDesc: '按我方文明查看配兵建议', gold: true },
  strategy: { desc: `${STRATEGY_CARD_DESC}。`, mobileDesc: STRATEGY_CARD_DESC, gold: true },
  production: { desc: '估算持续生产所需村民和费用。', mobileDesc: '估算持续生产所需村民和费用' },
};

function renderTaskDesc(copy: TaskCardCopy) {
  if (!copy.descParts) return copy.desc;
  return (
    <>
      <span className="home-task-desc-part">{copy.descParts[0]}</span>
      <span className="home-task-desc-part">{copy.descParts[1]}</span>
    </>
  );
}

function taskCopy(key: string): TaskCardCopy {
  return TASK_CARD_COPY[key] ?? { desc: '' };
}

function wikiSection(key: string) {
  return WIKI_MENU_SECTIONS.find((section) => section.key === key);
}

function HomeContent() {
  const isCompact = useMediaQuery('(max-width: 900px)', false);
  const previewCompact = useMediaQuery('(max-width: 1099px)', false);
  const stats = homeWikiStats(__CATALOG_COUNTS__);
  const quickSections = isCompact ? HOME_QUICK_SECTIONS.filter((section) => !TOPBAR_DIRECT_KEY_SET.has(section.key)) : HOME_QUICK_SECTIONS;
  const desktopTaskSections = TOPBAR_DIRECT_SECTIONS.filter((section) => !HOME_QUICK_SECTIONS.some((quick) => quick.key === section.key));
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
            {' · 数据来源'}
          </span>
          <Icon name="chevron-right" className="home-ver-chevron" />
        </Link>
        <h1 id="site-title">
          帝国时代 II <span className="home-title-accent">分析器</span>
        </h1>
        <p className="home-lede">查文明、单位与地图，推演开局、对战、配兵与战略。</p>
        <button
          type="button"
          className="home-search-bar"
          data-search-trigger="home-search"
          onClick={(event) => requestGlobalSearch(undefined, { kind: 'home-search', triggerEl: event.currentTarget })}
          onPointerEnter={preloadGlobalSearch}
          onFocus={preloadGlobalSearch}
        >
          <Icon name="search" className="ic home-search-ic" />
          <span className="home-search-placeholder">搜索文明、单位、地图或工具</span>
          <kbd className="home-search-kbd">{searchShortcutLabel()}</kbd>
        </button>
        <div className="home-hot-row" aria-label="热门搜索词">
          <span className="home-hot-label">热门</span>
          {HOT_TERMS.map((term) => (
            <button
              key={term}
              type="button"
              className="home-hot-chip"
              data-search-hot={term}
              onClick={(event) => requestGlobalSearch(term, { kind: 'home-hot', term, triggerEl: event.currentTarget })}
              onPointerEnter={preloadGlobalSearch}
              onFocus={preloadGlobalSearch}
            >
              {term}
            </button>
          ))}
        </div>
      </section>

      {isCompact && (
        <div className="home-mobile-tasks" aria-label="核心工具入口">
          {TOPBAR_DIRECT_SECTIONS.map((section) => {
            const copy = taskCopy(section.key);
            return (
              <Link key={section.key} to={section.path} className="home-mobile-task" data-k={section.key}>
                <span className={`home-task-ic${copy.gold ? ' is-gold' : ''}`} aria-hidden="true">
                  <Icon name={copy.icon ?? section.icon} />
                </span>
                <span className="home-task-copy">
                  <span className="home-task-title">{section.label}</span>
                  <span className="home-task-desc">{copy.mobileDesc ?? copy.desc}</span>
                </span>
                <Icon name="arrow-right" className="home-task-arrow" />
                {isToolPreviewKey(section.key) && <ToolCardPreview toolKey={section.key} compact />}
              </Link>
            );
          })}
        </div>
      )}

      <section className="home-bento-wrap" aria-label="核心功能入口">
        <div className="home-bento-grid">
          <div className="home-bento-card home-wiki-card" aria-labelledby="home-wiki-title">
            <div className="home-wiki-head">
              <span className="home-bento-top-ic" aria-hidden="true">
                <Icon name="flag" />
              </span>
              <div>
                <h2 id="home-wiki-title">探索百科</h2>
                <p>按类别查资料，也可直接搜索名称。</p>
              </div>
            </div>
            <div className="home-wiki-tiles">
              {stats.map((item) => {
                const section = wikiSection(item.key);
                if (!section) return null;
                return (
                  <Link key={item.key} to={section.path} className="home-wiki-tile" data-k={item.key}>
                    <span className="home-wiki-tile-head">
                      <span className="home-wiki-tile-ic" aria-hidden="true">
                        <Icon name={section.icon} />
                      </span>
                      <span className="home-wiki-name">{section.label}</span>
                    </span>
                    <span className="home-wiki-meta">
                      <span className="num nw">{item.value}</span>
                      <span className="home-wiki-unit">{item.unit}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>

          {!isCompact &&
            desktopTaskSections.map((section) => {
              const copy = taskCopy(section.key);
              return (
                <Link key={section.key} to={section.path} className="home-bento-card home-task-card" data-k={section.key}>
                  <span className={`home-task-ic${copy.gold ? ' is-gold' : ''}`} aria-hidden="true">
                    <Icon name={copy.icon ?? section.icon} />
                  </span>
                  <div className="home-task-copy">
                    <h2>{section.label}</h2>
                    <p>{renderTaskDesc(copy)}</p>
                  </div>
                  {isToolPreviewKey(section.key) && <ToolCardPreview toolKey={section.key} compact={previewCompact} />}
                  <Icon name="arrow-right" className="home-task-arrow" />
                </Link>
              );
            })}
        </div>

        <div className="home-quick-grid">
          {quickSections.map((section) => {
            const copy = taskCopy(section.key);
            return (
              <Link key={section.key} to={section.path} className="home-quick-card" data-k={section.key}>
                <span className={`home-task-ic${copy.gold ? ' is-gold' : ''}`} aria-hidden="true">
                  <Icon name={copy.icon ?? section.icon} />
                </span>
                <span className="home-task-copy">
                  <span className="home-task-title">{section.label}</span>
                  <span className="home-task-desc">{isCompact ? (copy.mobileDesc ?? copy.desc) : copy.desc}</span>
                </span>
                {isToolPreviewKey(section.key) && <ToolCardPreview toolKey={section.key} compact={previewCompact} />}
                <Icon name="arrow-right" className="home-task-arrow" />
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
                <span className="home-group-count num nw">{group.sections.length}</span>
              </div>
              <ul className="home-tool-list" data-cols={group.sections.length <= 4 ? '1' : '2'}>
                {group.sections.map((section) => (
                  <li key={section.key} className={section.isModel ? 'is-model-entry' : undefined}>
                    <Link className="home-card" to={section.path}>
                      <Icon name={section.icon} className="ic home-tool-icon" />
                      <span>{section.label}</span>
                      {section.isModel && <span className="nav-model-badge" aria-hidden="true">模型</span>}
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
          <p>这是非官方玩家工具。你可以核对游戏数据版本、来源与补丁变化。</p>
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
