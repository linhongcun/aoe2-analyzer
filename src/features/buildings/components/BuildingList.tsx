import { useLayoutEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCore } from '../../../data/hooks';
import { BUILDING_TYPE_ZH, isUniqueBuilding } from '../../../domain/buildings';
import { DLCS } from '../../../domain/dlc';
import { AGE_ZH } from '../../../domain/ratings';
import type { Building, BuildingType } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { BuildingIcon, CostView } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { CatalogShell, CatalogViewToggle } from '../../../shared/ui/CatalogShell';
import { Loading, SearchInput } from '../../../shared/ui/widgets';
import { useSticky } from '../../../shared/utils/sticky';
import { filterBuildings } from '../logic/filter';
import './building-list.css';

const DESKTOP_QUERY = '(min-width: 721px)';
const ageGuides = [
  [101, '封建时代说明'],
  [102, '城堡时代说明'],
  [103, '帝王时代说明'],
] as const;

function useDesktopList() {
  const [desktop, setDesktop] = useState(() => window.matchMedia(DESKTOP_QUERY).matches);
  useLayoutEffect(() => {
    const media = window.matchMedia(DESKTOP_QUERY);
    const apply = () => setDesktop(media.matches);
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);
  return desktop;
}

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
  const desktop = useDesktopList();
  const [moreOpen, setMoreOpen] = useState(false);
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
  };
  const toolbar = (
    <>
      <div className="b-toolbar-top ds-row-wrap-between">
        <nav className="b-guides ds-row-wrap" aria-label="时代升级说明">
          {ageGuides.map(([id, label]) => (
            <Link key={id} to={`/tech/${id}`}>
              {label}
            </Link>
          ))}
        </nav>
        <CatalogViewToggle value={view} onChange={setView} />
      </div>
      <div className="b-filters ds-panel">
        <div className="b-search ds-row">
          <SearchInput id="bq" value={q} onChange={setQ} placeholder="搜索中文、英文或拼音" label="搜索建筑，可搜中文、英文或拼音" />
          {dirty && (
            <button type="button" className="b-clear" onClick={reset}>
              清空筛选
            </button>
          )}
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
        <details
          className="b-more"
          open={desktop || moreOpen}
          onToggle={(event) => {
            if (window.matchMedia(DESKTOP_QUERY).matches) {
              if (!event.currentTarget.open) event.currentTarget.open = true;
              return;
            }
            setMoreOpen(event.currentTarget.open);
          }}
        >
          <summary>
            <span>筛选</span>
            <Icon name="chevron-down" />
          </summary>
          <div className="b-secondary">
            <div>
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
              <select id="bdlc" value={dlc} onChange={(event) => setDlc(event.target.value)}>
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
        </details>
      </div>
      <div className="b-results-bar ds-row-wrap-between">
        <div className="b-result ds-row-wrap">
          <p className="b-count">
            <span id="bcnt" className="num nw">
              {r.length} / {all.length} 座建筑
            </span>
          </p>
          {summary && <p className="b-summary ds-muted-sm">{summary}</p>}
        </div>
        <p className="b-note ds-muted-sm">造价为目录基础值。时代按目录时代精确匹配。</p>
      </div>
    </>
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
