import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  filterTeamBonusHighlights,
  TEAM_BONUS_CATEGORY_LABELS,
  type TeamBonusCatalog,
  type TeamBonusCategory,
  type TeamBonusHighlight,
} from '../../../domain/dashboardCombatTeamBonuses';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { DashboardCivName, DashboardSegmented } from '../components/DashboardPrimitives';

type CategoryFilter = 'all' | TeamBonusCategory;

function TeamBonusCard({ row }: { row: TeamBonusHighlight }) {
  return (
    <article className="combat-card combat-team-card" data-team-civ={row.civEn} data-category={row.category}>
      <header className="combat-team-head">
        <div className="combat-team-civ"><DashboardCivName en={row.civEn} /></div>
        <span className={`combat-level-pill level-${row.bonusLevel}`}>{row.bonusLevelLabel}</span>
      </header>
      <p className="combat-team-text"><NumWrappedText text={row.tbZh} /></p>
      <div className="combat-tags" aria-label="团队加成标签">
        <span className="combat-tag category">{row.categoryLabel}</span>
        {row.ageLabel && <span className="combat-tag age">{row.ageLabel}</span>}
        {row.hasWaterMapTag && <span className="combat-tag water">水图</span>}
        {row.hasCompoundVisionTag && <span className="combat-tag vision">兼含视野</span>}
      </div>
      <div className="combat-actions compact-row">
        <Link className="combat-action compact primary" to={row.bonusHref}>团队加成证据</Link>
        <Link className="combat-action compact" to={row.civHref}>文明详情</Link>
      </div>
    </article>
  );
}

export function CombatTeamBonusSection({ catalog }: { catalog: TeamBonusCatalog }) {
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [query, setQuery] = useState('');
  const [waterOnly, setWaterOnly] = useState(false);
  const [ageOnly, setAgeOnly] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const filtered = useMemo(
    () => filterTeamBonusHighlights(catalog.rows, { category, query, waterOnly, ageOnly }),
    [catalog.rows, category, query, waterOnly, ageOnly],
  );
  const visible = expanded ? filtered : filtered.slice(0, 12);
  const categoryOptions = [
    { value: 'all' as const, label: `全部 ${catalog.totalKept}` },
    ...(Object.entries(TEAM_BONUS_CATEGORY_LABELS) as [TeamBonusCategory, string][]).map(([key, label]) => ({
      value: key,
      label: `${label} ${catalog.countsByCategory[key]}`,
    })),
  ];
  return (
    <section className="dash-topic combat-topic" id="dash-combat-team-bonuses" aria-labelledby="combat-team-title" data-testid="combat-team-bonuses">
      <header className="dash-topic-head">
        <div>
          <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" />03 TEAM BONUS</p>
          <h2 id="combat-team-title">1v1 本方常驻团队加成红利</h2>
          <p>
            在单排 1v1 中，本方团队加成仍然常驻生效。目录保留 <span className="num nw">{catalog.totalKept}/{catalog.totalCivs}</span> 国；建模标签只表示站内工具是否计入，不代表游戏内是否生效，也不代表强弱排名。
          </p>
        </div>
      </header>
      <div className="combat-redline soft" role="note">
        <Icon name="info" />
        <p>
          已排除纯贸易团队加成：{catalog.excluded.map((row, index) => <span key={row.civEn}>{index > 0 ? '、' : ''}<Link to={row.civHref}>{row.civZh}</Link></span>)}。这些加成在 1v1 无盟友贸易对象，不进入下方目录。
        </p>
      </div>
      <div className="combat-filter-panel team" aria-label="团队加成筛选">
        <DashboardSegmented<CategoryFilter> label="主类" value={category} options={categoryOptions} onChange={setCategory} />
        <label className="combat-search">
          <span className="dash-control-label">搜索文明 / 加成 / 标签</span>
          <span className="combat-searchbox">
            <Icon name="search" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="例如：视野、波斯、水图" />
          </span>
        </label>
        <div className="combat-checks">
          <label><input type="checkbox" checked={waterOnly} onChange={(event) => setWaterOnly(event.target.checked)} />只看水图 <span className="num nw">({catalog.waterCount})</span></label>
          <label><input type="checkbox" checked={ageOnly} onChange={(event) => setAgeOnly(event.target.checked)} />只看时代前提 <span className="num nw">({catalog.agePrereqCount})</span></label>
        </div>
      </div>
      <div className="combat-team-summary" role="status">
        显示 <span className="num nw">{visible.length} / {filtered.length}</span> 条；已计入 <span className="num nw">{catalog.countsByLevel.all}</span>、部分计入 <span className="num nw">{catalog.countsByLevel.part}</span>、仅文本 <span className="num nw">{catalog.countsByLevel.none}</span>
      </div>
      {visible.length ? (
        <div className="combat-card-grid combat-team-grid">
          {visible.map((row) => <TeamBonusCard key={row.civEn} row={row} />)}
        </div>
      ) : (
        <div className="combat-empty combat-empty-card" role="status">
          <h3>未找到匹配{query ? `「${query}」` : ''}的 1v1 本方团队加成</h3>
          <p>孟加拉与西班牙 2 条纯贸易团战项已按 1v1 单排边界排除；请尝试搜索其他兵种、建筑或文明名称。</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setCategory('all');
              setQuery('');
              setWaterOnly(false);
              setAgeOnly(false);
            }}
          >
            清除筛选
          </button>
        </div>
      )}
      {filtered.length > 12 && (
        <div className="combat-expand-row">
          <button type="button" className="btn btn-secondary dash-expand-btn" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
            {expanded ? <>收起至 <span className="num nw">12 条</span><Icon name="chevron-up" /></> : <>展开全部 <span className="num nw">{filtered.length} 条</span><Icon name="chevron-down" /></>}
          </button>
        </div>
      )}
    </section>
  );
}
