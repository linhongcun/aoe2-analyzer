import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import { useCore } from '../../../data/hooks';
import { entityCivLink } from '../../../domain/civRoute';
import { DLCS } from '../../../domain/dlc';
import { civNote, dupIdsIn } from '../../../domain/dupNames';
import { collapse } from '../../../domain/family';
import { formatHp } from '../../../domain/hpFormat';
import { AGE_ZH } from '../../../domain/ratings';
import type { Unit } from '../../../domain/types';
import { filterUnitFamilies } from '../../../domain/unitFilters';
import { sortUnitFamilies } from '../../../domain/unitOrder';
import { UNIT_ROLE_ZH, type UnitRole } from '../../../domain/unitRoles';
import { catalogueTrainingUnit, trainingSites } from '../../../domain/unitTrainingSites';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CostView, UnitIcon, img } from '../../../shared/ui/art';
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
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { Loading, SearchInput } from '../../../shared/ui/widgets';
import { useSticky } from '../../../shared/utils/sticky';
import { formatCatalogStat } from '../catalogStat';
import { projectUnitDisplayAges } from '../displayAge';
import './unit-list.css';

const TYPES = [['', '全部'], ['UniqueUnit', '独特单位'], ['Unit', '通用单位'], ['UnitUpgrade', '升级单位'], ['RegionalUnit', '区域单位']] as const;
const TYPE_ZH: Record<string, string> = { UniqueUnit: '独特单位', Unit: '通用单位', UnitUpgrade: '升级单位', RegionalUnit: '区域单位' };
const statClass = (v: number) => (v === 0 ? 'num nw is-zero' : 'num nw');
const STAT_COLS = ['生命', '攻击', '近战护甲', '穿刺护甲', '射程'] as const;
const UNIT_HELP_ITEMS: readonly CatalogHelpItem[] = [
  { title: '属性口径', body: '生命、攻击、近战护甲、穿刺护甲、射程和造价是目录基础值，不是满科技或折后结果。' },
  {
    title: '排序规则',
    body: (
      <>
        默认顺序：通用单位优先（按建筑与时代）<Icon name="arrow-right" />区域单位<Icon name="arrow-right" />独特单位；选中文明时该文明独特单位排在最前。
      </>
    ),
  },
  { title: '兵种分类', body: '兵种按护甲类别划分，可以交叉。例如骑射同时属于骑兵和弓兵；战车、骆驼投石机等出现在骑兵中是同一规则。' },
  { title: '文明范围', body: '文明可用性按当前版本科技树，不计队友解锁。' },
];

function TrainingLabel({ unit, civ, core }: { unit: Unit; civ: string; core: Core }) {
  const available = trainingSites(unit, civ);
  const { primary, conditional, exceptions } = available?.kind === 'available' ? available : {};
  const prefix = exceptions?.length ? '通常：' : !civ && !conditional && primary?.civ ? `${civByEn(primary.civ)?.zh ?? primary.civ}：` : '';
  const name = primary ? (core.buildingById[primary.building]?.zh ?? '资料待核') : unit.bz || '—';
  const tech = conditional && core.techById[conditional.tech];
  const note = exceptions?.[0]
    ? `${exceptions.map(({ civ: owner }) => (owner ? (civByEn(owner)?.zh ?? owner) : '')).join('、')}：${core.buildingById[exceptions[0].building]?.zh ?? '资料待核'}`
    : conditional ? `研究${tech ? tech.zh : '相应科技'}后：${core.buildingById[conditional.building]?.zh ?? '资料待核'}` : null;
  return (
    <span className="unit-meta mini">
      {prefix}{name} ·{' '}
      <span className="unit-age nw">
        {AGE_ZH[unit.age] && <img src={img(`ages/${unit.age}.webp`)} alt="" loading="lazy" decoding="async" />}
        {AGE_ZH[unit.age] ?? ''}
      </span>
      {note && <span className="unit-training-condition">{note}</span>}
    </span>
  );
}

const UnitNames = ({ u, dup, elite }: { u: Unit; dup: ReadonlySet<number>; elite?: Unit }) => (
  <>
    <UnitIcon u={u} />
    <span className="unit-names">
      <span className="unit-zh">
        {u.zh}
        {dup.has(u.id) && <span className="civnote nw">{civNote(u, (en) => civByEn(en)?.zh)}</span>}
        {elite && <span className="elite-mark">含精锐</span>}
      </span>
      <span className="unit-en">{u.en}</span>
    </span>
  </>
);

function UnitStatsDl({ u, className, dtClass }: { u: Unit; className: string; dtClass?: string }) {
  const rows: readonly [string, string, string, string | number][] = [
    ['hp', '生命', 'num nw', formatHp(u.hp)],
    ['atk', '攻击', statClass(u.atk), u.atk],
    ['ma', '近战护甲', statClass(u.ma), formatCatalogStat(u.ma)],
    ['pa', '穿刺护甲', statClass(u.pa), formatCatalogStat(u.pa)],
    ['rng', '射程', statClass(u.rng), u.rng],
  ];
  return (
    <dl className={className} aria-label="基础属性">
      {rows.map(([k, lbl, cls, val]) => <div key={k} data-stat={k}><dt className={dtClass}>{lbl}</dt><dd className={cls}>{val}</dd></div>)}
    </dl>
  );
}

export default function UnitList() {
  const core = useCore();
  const [q, setQ] = useSticky('u.q', ''), [t, setT] = useSticky('u.t', ''), [a, setA] = useSticky('u.a', ''), [dlc, setDlc] = useSticky('u.dlc', '');
  const [civ, setCiv] = useSticky('u.civ', ''), [role, setRole] = useSticky<UnitRole | ''>('u.role', ''), [view, setView] = useSticky<'grid' | 'compact'>('u.view', 'compact');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const panelId = useId(), toggle = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const all = useMemo(() => (core ? projectUnitDisplayAges(core.units, civ) : []), [core, civ]);
  const fams = useMemo(() => (core ? collapse(all, core.fam) : []), [core, all]);
  const r = useMemo(
    () => (core ? sortUnitFamilies(filterUnitFamilies(all, core.fam, { query: q, type: t, age: a, dlc, civ, role }, catalogueTrainingUnit), { civ }) : []),
    [core, all, q, t, a, dlc, civ, role],
  );
  const dirty = Boolean(q || t || a || dlc || civ || role);
  const secondaryCount = [t, a, dlc].filter(Boolean).length;
  const activeFilterCount = [civ, role, t, a, dlc].filter(Boolean).length;
  const reset = () => {
    setQ('');
    setT('');
    setA('');
    setDlc('');
    setCiv('');
    setRole('');
    document.getElementById('uq')?.focus();
  };
  const summary = [q && `搜索“${q}”`, civ && civByEn(civ)?.zh, role && UNIT_ROLE_ZH[role], t && TYPE_ZH[t], dlc && (dlc === 'none' ? '未标注' : DLCS[+dlc]?.zh), a && AGE_ZH[+a]].filter(Boolean).join(' · ');
  const dup = dupIdsIn(r.map((x) => x.u));
  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const onToolbarKeyDown = useCatalogFilterFold({ open: filtersOpen, close: closeFilters, toggleRef: toggle, panelRef: panel });

  const toolbar = (
    <CatalogToolbar
      className="unit-filters"
      onKeyDown={onToolbarKeyDown}
      filterCard={
        <>
          <div className="unit-filters-primary">
            <div className="unit-search">
              <SearchInput id="uq" value={q} onChange={setQ} placeholder="搜索单位（中文、英文、拼音或别名）" describedBy="unit-search-hint" />
              <p className="unit-search-hint" id="unit-search-hint">可搜中文、英文、拼音或别名</p>
            </div>
            <CivPicker id="uciv" value={civ} onChange={setCiv} none="全部文明" label="可用文明" />
            <select id="urole" aria-label="兵种" className={role ? 'is-on' : undefined} value={role} onChange={(e) => setRole(e.target.value as UnitRole | '')}>
              <option value="">全部兵种</option>
              {(Object.keys(UNIT_ROLE_ZH) as UnitRole[]).map((k) => <option key={k} value={k}>{UNIT_ROLE_ZH[k]}</option>)}
            </select>
            <CatalogFilterToggle ref={toggle} count={secondaryCount} open={filtersOpen} controls={panelId} onClick={() => setFiltersOpen((value) => !value)} />
          </div>
          {civ && (
            <p className="unit-civ-note">
              <Icon name="info" />
              <span>文明可用性按当前版本科技树，不计队友解锁。</span>
            </p>
          )}
          <div ref={panel} id={panelId} className="cat-filter-panel unit-filters-secondary" data-open={filtersOpen ? 'true' : 'false'}>
            <div className="unit-filter-row">
              <div className="unit-filter-label">时代</div>
              <AgePicker variant="inline" inlineStyle="chips" label="时代快捷筛选" className="unit-chips" value={a} options={[{ value: '', label: '全部' }, ...buildAgeOptions([1, 2, 3, 4], { short: true })]} onChange={setA} />
            </div>
            <div className="unit-filter-row">
              <div className="unit-filter-label">资料片</div>
              <select id="udlc" aria-label="资料片" className={dlc ? 'is-on' : undefined} value={dlc} onChange={(e) => setDlc(e.target.value)}>
                <option value="">全部</option>
                {DLCS.map((item, i) => <option key={item.en} value={String(i)}>{item.zh}</option>)}
                <option value="none">未标注</option>
              </select>
            </div>
            <div className="unit-filter-row">
              <div className="unit-filter-label">类别</div>
              <div className="unit-chips" role="group" aria-label="单位类别">
                {TYPES.map(([val, lbl]) => <button key={lbl} type="button" data-v={val} className={t === val ? 'on' : undefined} aria-pressed={t === val} onClick={() => setT(val)}>{lbl}</button>)}
              </div>
            </div>
          </div>
        </>
      }
      resultBar={
        <CatalogResultBar
          count={
            <>
              <span id="ucnt" className="cat-result-cnt num nw" role="status" aria-live="polite">{`${r.length} / ${fams.length}`}</span>
              <span className="cat-result-unit nw">个系列</span>
            </>
          }
          help={<CatalogHelp items={UNIT_HELP_ITEMS} className="unit-help" listClassName="unit-help-list" />}
          actions={<CatalogViewToggle value={view} onChange={setView} />}
          activeBar={
            dirty ? (
              <div className="cat-active-bar unit-active-bar" data-cat-toolbar="active-bar">
                {summary && <p className="cat-active-summary">已选：{summary}</p>}
                <button type="button" className="cat-reset-btn" onClick={reset}>清空筛选</button>
              </div>
            ) : undefined
          }
        />
      }
    />
  );

  return (
    <section id="units" className="pane">
      <CatalogShell
        current="units"
        title="单位"
        en="Units"
        metricUnit="个单位系列"
        metricNote="按升级系列折叠计数"
        description="查找单位并打开详情。"
        toolbar={toolbar}
        mobileQuickBar={{
          current: 'units',
          regionLabel: '快捷搜索与筛选单位',
          searchLabel: '快速搜索单位',
          searchPlaceholder: '搜索单位、拼音或别名',
          primaryInputId: 'uq',
          query: q,
          onQueryChange: setQ,
          activeFilterCount,
          filterMode: 'scroll-to-panel',
          onFilterTrigger: () => setFiltersOpen(true),
          primaryFilterRef: toggle,
        }}
      />
      {!core ? <Loading /> : !r.length ? (
        <div className="unit-filter-empty" role="status">
          <Icon name="search" /><h2>没有符合条件的单位</h2><p>试试减少文明、兵种、时代或资料片等条件。</p>
          {dirty && <button type="button" onClick={reset}>清空筛选</button>}
        </div>
      ) : view === 'grid' ? (
        <div id="ugrid" data-view="grid">
          {r.map(({ u, elite }) => (
            <Link key={u.id} className="unit-card" to={entityCivLink('unit', u.id, civ)} data-unit-id={u.id}>
              <span className="unit-card-head"><UnitNames u={u} dup={dup} elite={elite} /></span>
              <span className="unit-card-train"><TrainingLabel unit={u} civ={civ} core={core} /></span>
              <span className="unit-card-cost"><span className="unit-cost-label">造价</span><CostView c={u.cost} /></span>
              <UnitStatsDl u={u} className="unit-card-stats" />
              <Icon name="chevron-right" className="unit-go" />
            </Link>
          ))}
        </div>
      ) : (
        <div id="ugrid" data-view="compact">
          <div className="unit-head" aria-hidden="true">
            <span>单位</span><span>生产 / 时代</span><span>造价</span>
            {STAT_COLS.map((c) => <span key={c} className="unit-head-stat">{c}</span>)}
            <span />
          </div>
          {r.map(({ u, elite }) => (
            <Link key={u.id} className="unit-row" to={entityCivLink('unit', u.id, civ)} data-unit-id={u.id}>
              <span className="unit-id"><UnitNames u={u} dup={dup} elite={elite} /></span>
              <span className="unit-mid"><TrainingLabel unit={u} civ={civ} core={core} /><span className="unit-dot" aria-hidden="true">·</span><span className="unit-cost"><CostView c={u.cost} /></span></span>
              <UnitStatsDl u={u} className="unit-stats" dtClass="stat-label" />
              <Icon name="chevron-right" className="unit-go" />
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
