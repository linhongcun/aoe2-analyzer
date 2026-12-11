import { useCallback, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCore } from '../../../data/hooks';
import { DLCS } from '../../../domain/dlc';
import { AGE_ZH } from '../../../domain/ratings';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CostView, TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import {
  CatalogFilterToggle,
  CatalogHelp,
  CatalogResultBar,
  CatalogShell,
  CatalogToolbar,
  CatalogViewToggle,
  useCatalogFilterFold,
  type CatalogHelpItem,
} from '../../../shared/ui/CatalogShell';
import { Loading, SearchInput } from '../../../shared/ui/widgets';
import { useSticky } from '../../../shared/utils/sticky';
import { filterTechList, techBuildingOptions, techCivLabel, techReleaseLabel, unlabeledTechCount, type TechListFilters } from './techQuery';
import './tech-list.css';

const SEARCH_LABEL = '搜索名称、拼音、效果或已收录别名';
const TECH_HELP_ITEMS: readonly CatalogHelpItem[] = [
  { title: '费用口径', body: '费用为目录基础值，未计入文明折扣。' },
  { title: '时代口径', body: '时代按目录字段精确匹配，不代表当前仍可研究。' },
  { title: '排序规则', body: '默认按首次引入版本排序，同版本保留目录数据顺序；原版首发科技在列表中留空不写「国王时代」。' },
];
const TYPES = [
  ['', '全部'],
  ['UniqueTech', '独特科技'],
  ['Research', '通用科技'],
  ['RegionalTech', '区域科技'],
] as const;
const TYPE_ZH: Record<string, string> = { UniqueTech: '独特科技', Research: '通用科技', RegionalTech: '区域科技' };

function releaseSummary(value: string, unlabeled: number): string {
  if (value === 'update') return '免费更新';
  if (value === 'none') return `未标注（当前 ${unlabeled}）`;
  return DLCS[+value]?.zh ?? '';
}

export default function TechList() {
  const core = useCore();
  const [q, setQ] = useSticky('t.q', ''),
    [ty, setTy] = useSticky('t.t', ''),
    [a, setA] = useSticky('t.a', ''),
    [b, setB] = useSticky('t.b', ''),
    [dlc, setDlc] = useSticky('t.dlc', ''),
    [view, setView] = useSticky<'grid' | 'compact'>('t.view', 'compact');
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const all = core?.techs ?? [];
  const filters: TechListFilters = { query: q, type: ty, age: a, building: b, release: dlc };
  const shown = filterTechList(all, filters);
  const unlabeled = unlabeledTechCount(all);
  const buildings = techBuildingOptions(all);
  const dirty = Boolean(q.trim() || ty || a || b || dlc);
  const secondary = [a, b, dlc].filter(Boolean).length;
  const activeFilterCount = [ty, a, b, dlc].filter(Boolean).length;
  const summary = [q.trim() && `搜索「${q.trim()}」`, ty && TYPE_ZH[ty], a && AGE_ZH[+a], b, dlc && releaseSummary(dlc, unlabeled)].filter(Boolean).join(' · ');
  const reset = () => {
    setQ('');
    setTy('');
    setA('');
    setB('');
    setDlc('');
    document.getElementById('tq')?.focus();
  };
  const closeFilters = useCallback(() => setOpen(false), []);
  const onToolbarKeyDown = useCatalogFilterFold({ open, close: closeFilters, toggleRef: toggle, panelRef: panel });
  const toolbar = (
    <CatalogToolbar
      className="tech-filters"
      onKeyDown={onToolbarKeyDown}
      filterCard={
        <>
          <div className="tech-filters-primary">
            <div className="tech-search">
              <SearchInput id="tq" value={q} onChange={setQ} placeholder={SEARCH_LABEL} label={SEARCH_LABEL} />
            </div>
            <div id="tt" className="tech-chips" role="group" aria-label="科技类别">
              {TYPES.map(([value, label]) => (
                <button key={label} type="button" data-v={value} className={ty === value ? 'on' : undefined} aria-pressed={ty === value} onClick={() => setTy(value)}>
                  {label}
                </button>
              ))}
            </div>
            <CatalogFilterToggle ref={toggle} count={secondary} open={open} controls={panelId} onClick={() => setOpen((value) => !value)} />
          </div>
          <div ref={panel} id={panelId} className="cat-filter-panel tech-secondary" data-open={open ? 'true' : 'false'}>
            <div className="tech-field">
              <label htmlFor="ta">时代</label>
              <AgePicker
                variant="popover"
                id="ta"
                label="时代"
                value={a}
                options={[{ value: '', label: '全部时代' }, ...buildAgeOptions()]}
                onChange={setA}
              />
            </div>
            <label className="tech-field">
              <span>研究建筑</span>
              <select id="tb" className={b ? 'is-on' : undefined} value={b} onChange={(e) => setB(e.target.value)}>
                <option value="">全部建筑</option>
                {buildings.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label className="tech-field">
              <span>首发版本</span>
              <select id="tdlc" className={dlc ? 'is-on' : undefined} value={dlc} onChange={(e) => setDlc(e.target.value)}>
                <option value="">全部</option>
                {DLCS.map((item, index) => (
                  <option key={item.en} value={String(index)}>
                    {item.zh}
                  </option>
                ))}
                <option value="update">免费更新</option>
                <option value="none">{`未标注（当前 ${unlabeled}）`}</option>
              </select>
            </label>
          </div>
        </>
      }
      resultBar={
        <CatalogResultBar
          count={
            <span id="tcnt" className="cat-result-cnt" role="status" aria-live="polite">
              <span className="num nw">{`${shown.length} / ${all.length}`}</span>{' '}
              <span className="cat-result-unit nw">项科技</span>
            </span>
          }
          help={<CatalogHelp items={TECH_HELP_ITEMS} />}
          actions={<CatalogViewToggle value={view} onChange={setView} />}
          activeBar={
            dirty ? (
              <div className="cat-active-bar tech-active-bar" data-cat-toolbar="active-bar">
                {summary && <p className="cat-active-summary">已选：{summary}</p>}
                <button type="button" className="cat-reset-btn" onClick={reset}>
                  清空筛选
                </button>
              </div>
            ) : undefined
          }
        />
      }
    />
  );

  return (
    <section id="techs" className="pane">
      <CatalogShell
        current="techs"
        title="科技"
        en="Technologies"
        metricUnit="项科技"
        metricNote="默认按首发版本排序"
        description="按名称、类别、时代、研究建筑或首发版本查找科技。"
        toolbar={toolbar}
        mobileQuickBar={{
          current: 'techs',
          regionLabel: '快捷搜索与筛选科技',
          searchLabel: '快速搜索科技',
          searchPlaceholder: '搜索科技、拼音或效果',
          primaryInputId: 'tq',
          query: q,
          onQueryChange: setQ,
          activeFilterCount,
          filterMode: 'scroll-to-panel',
          onFilterTrigger: () => setOpen(true),
          primaryFilterRef: toggle,
        }}
      />
      {!core ? (
        <Loading />
      ) : !shown.length ? (
        <div className="tech-empty" role="status">
          <p>没有符合条件的科技。</p>
          <button type="button" onClick={reset}>
            清空筛选
          </button>
        </div>
      ) : view === 'grid' ? (
        <div id="tgrid" data-view="grid">
          {shown.map((t) => {
            const civ = techCivLabel(t);
            const release = techReleaseLabel(t);
            return (
              <Link key={t.id} className="tech-card" to={`/tech/${t.id}`} data-tech-id={t.id}>
                <span className="tech-card-head">
                  <TechIcon t={t} />
                  <span className="tech-names">
                    <span className="tech-zh">{t.zh}</span>
                    <span className="tech-en">{t.en}</span>
                  </span>
                </span>
                <span className="tech-card-meta">
                  <span>{t.bz}</span>
                  <span>{AGE_ZH[t.age] ?? ''}</span>
                </span>
                <span className="tech-card-tags">
                  {civ && <span className="tech-card-tag">{civ}</span>}
                  {release && <span className="tech-card-tag">{release}</span>}
                </span>
                <span className="tech-card-cost">
                  <span className="tech-cost-label">费用</span>
                  <CostView c={t.cost} />
                </span>
                <Icon name="chevron-right" className="tech-go" />
              </Link>
            );
          })}
        </div>
      ) : (
        <div id="tgrid" data-view="compact">
          <div className="tech-head">
            <span>科技</span>
            <span>研究建筑</span>
            <span>时代</span>
            <span>文明</span>
            <span>费用</span>
            <span>首发</span>
          </div>
          {shown.map((t) => {
            const civ = techCivLabel(t);
            const release = techReleaseLabel(t);
            return (
              <Link key={t.id} className="tech-row" to={`/tech/${t.id}`} data-tech-id={t.id}>
                <span className="tech-id">
                  <TechIcon t={t} />
                  <span className="tech-names">
                    <span className="tech-zh">{t.zh}</span>
                    <span className="tech-en">{t.en}</span>
                  </span>
                </span>
                <span className="tech-pair">
                  <span className="tech-bz">
                    <span className="tech-k">建筑</span>
                    {t.bz}
                  </span>
                  <span className="tech-age">
                    <span className="tech-k">时代</span>
                    {AGE_ZH[t.age] ?? ''}
                  </span>
                </span>
                <span className="tech-tail">
                  <span className="tech-civ">{civ}</span>
                  <span className="tech-release nw">{release}</span>
                </span>
                <span className="tech-cost">
                  <span className="tech-k">费用</span>
                  <CostView c={t.cost} />
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
