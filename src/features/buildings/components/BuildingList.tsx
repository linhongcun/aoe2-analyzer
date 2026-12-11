import { Fragment, useCallback, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCore } from '../../../data/hooks';
import { BUILDING_TYPE_ZH, isUniqueBuilding } from '../../../domain/buildings';
import { DLCS } from '../../../domain/dlc';
import { AGE_ZH } from '../../../domain/ratings';
import type { Building, BuildingType } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { BuildingIcon, CostView } from '../../../shared/ui/art';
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
import { filterBuildings } from '../logic/filter';
import './building-list.css';

const AGE_GUIDES = [
  [101, '封建时代说明'],
  [102, '城堡时代说明'],
  [103, '帝王时代说明'],
] as const;

const BUILDING_HELP_ITEMS: readonly CatalogHelpItem[] = [
  { title: '造价口径', body: '造价为目录基础值，未计入文明折扣或科技改价。' },
  { title: '时代口径', body: '时代按目录时代精确匹配，默认按目录数据顺序展示。' },
  {
    title: '升时代门槛',
    body: (
      <>
        查看升时代所需建筑：{' '}
        <nav className="b-age-guides" aria-label="时代升级说明">
          {AGE_GUIDES.map(([id, label], index) => (
            <Fragment key={id}>
              {index > 0 ? ' ' : null}
              <Link to={`/tech/${id}`}>
                {label}
              </Link>
            </Fragment>
          ))}
        </nav>
      </>
    ),
  },
];

function cardFlags(b: Pick<Building, 'civs' | 'dlc'>): string {
  const bits: string[] = [];
  if (isUniqueBuilding(b)) bits.push('独特');
  if (b.dlc != null && b.dlc !== 0) {
    const name = DLCS[b.dlc]?.zh;
    if (name && name !== '国王时代') bits.push(name);
  }
  return bits.join(' · ');
}

function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: string }) {
  return (
    <button type="button" className="b-chip ds-surface ds-center" aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}

export default function BuildingList() {
  const core = useCore();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [q, setQ] = useSticky('b.q', ''),
    [age, setAge] = useSticky('b.a', ''),
    [type, setType] = useSticky('b.t', ''),
    [dlc, setDlc] = useSticky('b.dlc', ''),
    [view, setView] = useSticky<'grid' | 'compact'>('b.view', 'grid');
  const all = core?.buildings ?? [];
  const r = filterBuildings(all, { q, age, type, dlc });
  const unlabeled = all.filter((b) => b.dlc == null).length;
  const dirty = Boolean(q || type || age || dlc);
  const summary = [
    q && `搜索「${q}」`,
    type && type in BUILDING_TYPE_ZH ? BUILDING_TYPE_ZH[type as BuildingType] : '',
    age && AGE_ZH[+age],
    dlc === 'none' ? '未标注资料片' : dlc ? DLCS[+dlc]?.zh : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const reset = () => {
    setQ('');
    setType('');
    setAge('');
    setDlc('');
    document.getElementById('bq')?.focus();
  };
  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const onToolbarKeyDown = useCatalogFilterFold({ open: filtersOpen, close: closeFilters, toggleRef: toggle, panelRef: panel });
  const secondaryCount = [age, dlc].filter(Boolean).length;
  const activeFilterCount = [type, age, dlc].filter(Boolean).length;
  const toolbar = (
    <CatalogToolbar
      className="b-filters"
      onKeyDown={onToolbarKeyDown}
      filterCard={
        <>
          <div className="b-filters-primary">
            <div className="b-search">
              <SearchInput id="bq" value={q} onChange={setQ} placeholder="搜索中文、英文或拼音" label="搜索建筑，可搜中文、英文或拼音" />
            </div>
            <div className="b-type ds-row">
              <p className="b-label ds-field-label" id="b-type-label">
                类型
              </p>
              <div className="b-chips ds-wrap" role="group" aria-labelledby="b-type-label">
                <Chip pressed={type === ''} onClick={() => setType('')}>
                  全部
                </Chip>
                {(Object.keys(BUILDING_TYPE_ZH) as BuildingType[]).map((key) => (
                  <Chip key={key} pressed={type === key} onClick={() => setType(key)}>
                    {BUILDING_TYPE_ZH[key]}
                  </Chip>
                ))}
              </div>
            </div>
            <CatalogFilterToggle ref={toggle} count={secondaryCount} open={filtersOpen} controls={panelId} onClick={() => setFiltersOpen((value) => !value)} />
          </div>
          <div ref={panel} id={panelId} className="cat-filter-panel b-secondary" data-open={filtersOpen ? 'true' : 'false'}>
            <div className="b-age-filter">
              <p className="b-label ds-field-label" id="b-age-label">
                时代
              </p>
              <AgePicker
                variant="inline"
                inlineStyle="chips"
                labelledBy="b-age-label"
                label="时代"
                value={age}
                options={[{ value: '', label: '全部' }, ...buildAgeOptions([1, 2, 3, 4], { short: true })]}
                onChange={setAge}
              />
            </div>
            <div className="b-dlc">
              <label className="b-label ds-field-label" htmlFor="bdlc">
                资料片
              </label>
              <select id="bdlc" className={dlc ? 'is-on' : undefined} value={dlc} onChange={(event) => setDlc(event.target.value)}>
                <option value="">全部</option>
                {DLCS.map((item, index) => (
                  <option key={item.en} value={String(index)}>
                    {item.zh}
                  </option>
                ))}
                <option value="none">未标注（{unlabeled}）</option>
              </select>
            </div>
          </div>
        </>
      }
      resultBar={
        <CatalogResultBar
          count={
            <span id="bcnt" className="cat-result-cnt" role="status" aria-live="polite">
              <span className="num nw">{`${r.length} / ${all.length}`}</span>{' '}
              <span className="cat-result-unit nw">座建筑</span>
            </span>
          }
          help={<CatalogHelp items={BUILDING_HELP_ITEMS} />}
          actions={<CatalogViewToggle value={view} onChange={setView} />}
          activeBar={
            dirty ? (
              <div className="cat-active-bar b-active-bar" data-cat-toolbar="active-bar">
                {summary && <p className="cat-active-summary b-summary">已选：{summary}</p>}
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
    <section id="buildings" className="pane">
      <CatalogShell
        current="buildings"
        title="建筑"
        en="Buildings"
        metricUnit="座建筑"
        metricNote="基于静态游戏数据"
        description="查找建筑并打开详情。"
        toolbar={toolbar}
        mobileQuickBar={{
          current: 'buildings',
          regionLabel: '快捷搜索与筛选建筑',
          searchLabel: '快速搜索建筑',
          searchPlaceholder: '搜索建筑、英文或拼音',
          primaryInputId: 'bq',
          query: q,
          onQueryChange: setQ,
          activeFilterCount,
          filterMode: 'scroll-to-panel',
          onFilterTrigger: () => setFiltersOpen(true),
          primaryFilterRef: toggle,
        }}
      />
      {!core ? (
        <Loading />
      ) : !r.length ? (
        <div className="b-empty ds-card" role="status">
          <p>没有符合条件的建筑。</p>
          <button type="button" className="b-clear" onClick={reset}>
            清空筛选
          </button>
        </div>
      ) : (
        <div id="bgrid" data-view={view}>
          {view === 'compact' && (
            <div className="b-head" aria-hidden="true">
              <span>建筑</span>
              <span>类型</span>
              <span>时代</span>
              <span>基础造价</span>
              <span>标记</span>
              <span />
            </div>
          )}
          {r.map((b) => {
            const flags = cardFlags(b);
            if (view === 'compact') {
              return (
                <Link key={b.id} className="b-row" to={`/building/${b.id}`} data-building-id={b.id}>
                  <span className="b-row-id ds-row">
                    <BuildingIcon b={b} />
                    <span className="b-id">
                      <span className="b-zh">{b.zh}</span>
                      <span className="b-en ds-muted-sm">{b.en}</span>
                    </span>
                  </span>
                  <span className="b-row-type">{BUILDING_TYPE_ZH[b.type]}</span>
                  <span className="b-row-age">{AGE_ZH[b.age] ?? ''}</span>
                  <span className="b-row-cost ds-wrap">
                    <CostView c={b.cost} />
                  </span>
                  <span className="b-row-flags ds-muted-sm">{flags}</span>
                  <Icon name="chevron-right" className="b-go" />
                </Link>
              );
            }
            return (
              <Link key={b.id} className="card b-card" to={`/building/${b.id}`} data-building-id={b.id}>
                <BuildingIcon b={b} />
                <div className="b-id">
                  <h2 className="b-zh">{b.zh}</h2>
                  <p className="b-en ds-muted-sm">{b.en}</p>
                </div>
                <p className="b-meta ds-row-wrap ds-text2-sm">
                  <span className="b-type-tag">{BUILDING_TYPE_ZH[b.type]}</span>
                  <span>{AGE_ZH[b.age] ?? ''}</span>
                </p>
                <div className="b-foot ds-wrap">
                  <p className="b-cost ds-wrap">
                    <span className="b-cost-label">造价</span>
                    <CostView c={b.cost} />
                  </p>
                  {flags && <p className="b-flags ds-muted-sm">{flags}</p>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
