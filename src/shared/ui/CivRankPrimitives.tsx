/** 单位与建筑「各文明满科技对照」共享 UI 原语（严格遵循 shared/ 零 features/ 依赖边界）。 */
import { Fragment, type ReactNode } from 'react';
import type { CivRankChampionItem, CivRankColMetaBase, SortDir } from '../../domain/civRankShared';
import { AGE_SHORT_ZH, AGE_ZH } from '../../domain/ratings';
import { AgePicker, type AgeNum } from './AgePicker';
import { CivIcon } from './art';
import { Icon } from './Icon';
import { SearchInput } from './widgets';

export const ariaSortFor = (active: boolean, dir: SortDir): 'ascending' | 'descending' | 'none' =>
  !active ? 'none' : dir === 'asc' ? 'ascending' : 'descending';

export const sortIconFor = (active: boolean, dir: SortDir): 'arrow-up' | 'arrow-down' | 'arrow-up-down' =>
  !active ? 'arrow-up-down' : dir === 'asc' ? 'arrow-up' : 'arrow-down';

export function CivRankToolbar({
  availableAges, age, ageLabel, compactAges = false, showSearch, searchId, query, onQueryChange, onAgeChange, countNode,
}: {
  availableAges: readonly number[]; age: number; ageLabel: string; compactAges?: boolean;
  showSearch: boolean; searchId: string; query: string; onQueryChange: (q: string) => void;
  onAgeChange: (age: number) => void; countNode: ReactNode;
}) {
  return (
    <div className="ucr-toolbar ds-row-wrap">
      <div className="ucr-toolbar-left ds-row-wrap">
        {availableAges.length > 1 ? (
          <AgePicker
            variant="inline"
            inlineStyle="segmented"
            compact={compactAges}
            className={compactAges ? 'ucr-ages is-compact' : 'ucr-ages'}
            label="选择时代"
            value={String(age)}
            options={(availableAges as readonly AgeNum[]).map((a) => {
              const full = AGE_ZH[a] ?? `${a}时代`;
              return { value: String(a), age: a, label: compactAges ? (AGE_SHORT_ZH[a] ?? full) : full, ...(compactAges ? { ariaLabel: full } : {}) };
            })}
            onChange={(v) => onAgeChange(Number(v))}
          />
        ) : (
          <span className="ucr-age-static ds-pill ds-text2-sm">{ageLabel}满科技</span>
        )}
        {showSearch && (
          <div className="ucr-search-wrap">
            <SearchInput id={searchId} value={query} onChange={onQueryChange} placeholder="搜索文明" label="搜索文明" />
          </div>
        )}
      </div>
      <p className="ucr-count ds-muted-sm">{countNode}</p>
    </div>
  );
}

export function CivRankChampionsBar<Col extends string>({
  champions, matchedCount, labelNode, sortCol, sortDir, onSelect,
}: {
  champions: readonly CivRankChampionItem<Col>[]; matchedCount: number; labelNode?: ReactNode;
  sortCol: Col | 'civ'; sortDir: SortDir; onSelect: (col: Col, bestDir: SortDir) => void;
}) {
  if (matchedCount < 2 || !champions.length) return null;
  return (
    <div className="ucr-champs ds-row" role="group" aria-label="各项第一">
      <span className="ucr-champs-label ds-field-label">{labelNode ?? '各项第一'}</span>
      <div className="ucr-champs-list">
        {champions.map((champ) => {
          const active = sortCol === champ.col && sortDir === champ.bestDir;
          const civNames = champ.civs.slice(0, 2).map((c) => c.civZh).join('、');
          return (
            <button
              key={champ.col}
              type="button"
              className={active ? 'ucr-champ is-on ds-surface ds-inline-sm' : 'ucr-champ ds-surface ds-inline-sm'}
              aria-pressed={active}
              onClick={() => onSelect(champ.col, champ.bestDir)}
            >
              <span>{champ.label}</span>
              <strong className="ucr-champ-val num nw">{champ.formattedValue}</strong>
              <span className="ucr-champ-sep" aria-hidden="true">·</span>
              <span>
                {civNames}
                {champ.civs.length > 2 && <> 等 <span className="num nw">{champ.civs.length} 家</span></>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CivRankMobileSort<Col extends string>({
  selectId, cols, sortCol, sortDir, onSelectCol, onToggleDir,
}: {
  selectId: string; cols: readonly Pick<CivRankColMetaBase<Col>, 'col' | 'fullLabel'>[];
  sortCol: Col | 'civ'; sortDir: SortDir; onSelectCol: (col: Col | 'civ') => void; onToggleDir: () => void;
}) {
  return (
    <div className="ucr-mobile-sort ds-row">
      <label htmlFor={selectId} className="ucr-ms-label ds-field-label">排序</label>
      <select id={selectId} className="ucr-ms-select ds-flex-1" value={sortCol} onChange={(e) => onSelectCol(e.target.value as Col | 'civ')}>
        {cols.map((m) => <option key={m.col} value={m.col}>{m.fullLabel}</option>)}
        <option value="civ">文明</option>
      </select>
      <button type="button" className="ucr-ms-dir ds-surface ds-inline-sm ds-field-label" onClick={onToggleDir}>
        <Icon name={sortDir === 'desc' ? 'arrow-down' : 'arrow-up'} />
        <span>{sortDir === 'desc' ? '从高到低' : '从低到高'}</span>
      </button>
    </div>
  );
}

export function CivRankMoreButton({ btnClassName, hiddenCount, onToggle }: { btnClassName: string; hiddenCount: number; onToggle: (showAll: boolean) => void }) {
  return (
    <div className="ucr-more-wrap">
      <button type="button" className={`${btnClassName} ucr-more-btn`} onClick={() => onToggle(hiddenCount > 0)}>
        {hiddenCount > 0 ? <><span>显示其余 <span className="num nw">{hiddenCount}</span> 个文明</span><Icon name="chevron-down" /></> : <><span>收起</span><Icon name="chevron-up" /></>}
      </button>
    </div>
  );
}

export function CivRankMissingTag({ missingTechs }: { missingTechs: readonly { id: number; zh: string }[] }) {
  if (!missingTechs.length) return <span className="ucr-all-tech ds-muted-xs">科技齐全</span>;
  return (
    <span className="ucr-tag is-miss ds-inline-sm">
      <span>缺</span>{' '}
      {missingTechs.map((t, i) => <Fragment key={t.id}>{i > 0 && '、'}<span className="nw">{t.zh}</span></Fragment>)}
    </span>
  );
}

export function CivRankCivHeaderCell({ active, sortDir, onSort }: { active: boolean; sortDir: SortDir; onSort: () => void }) {
  return (
    <th scope="col" aria-sort={ariaSortFor(active, sortDir)}>
      <button type="button" className={active ? 'ucr-sort is-civ is-on ds-inline-sm ds-field-label' : 'ucr-sort is-civ ds-inline-sm ds-field-label'} title="按文明英文名排序" onClick={onSort}>
        <span>文明</span>
        <Icon name={sortIconFor(active, sortDir)} />
      </button>
    </th>
  );
}

export function CivRankMetricHeaderCell({
  meta, sortable, active, sortDir, onSort,
}: {
  meta: Pick<CivRankColMetaBase, 'shortLabel' | 'unitLabel' | 'fullLabel'>; sortable: boolean; active: boolean; sortDir: SortDir; onSort: () => void;
}) {
  const labelNode = meta.unitLabel ? (
    <span className="ucr-th-stack"><span>{meta.shortLabel}</span><span className="ucr-th-unit ds-field-label">{meta.unitLabel}</span></span>
  ) : <span>{meta.shortLabel}</span>;
  return (
    <th scope="col" aria-sort={sortable ? ariaSortFor(active, sortDir) : undefined}>
      {sortable ? (
        <button type="button" className={active ? 'ucr-sort is-on ds-inline-sm ds-field-label' : 'ucr-sort ds-inline-sm ds-field-label'} title={meta.fullLabel} onClick={onSort}>
          {labelNode}
          <Icon name={sortIconFor(active, sortDir)} />
        </button>
      ) : (
        <span className="ucr-th-na ds-center ds-muted-xs" title={meta.fullLabel}>{labelNode}</span>
      )}
    </th>
  );
}

export function CivRankCivCell({ civ, civZh, sorted, children }: { civ: string; civZh: string; sorted: boolean; children: ReactNode }) {
  return (
    <th scope="row" tabIndex={-1} className={sorted ? 'ucr-civ-cell is-sorted' : 'ucr-civ-cell'}>
      <div className="ucr-civ-head ds-row">
        <CivIcon c={{ en: civ }} alt="" />
        <span className="ucr-civ-name">{civZh}</span>
      </div>
      {children}
    </th>
  );
}

export function CivRankMetricVal({ formatted, best, bestDir, estimated }: { formatted: string; best: boolean; bestDir: SortDir; estimated?: boolean }) {
  const valNode = <span className={best ? 'ucr-best num nw' : 'num nw'} title={best ? (bestDir === 'desc' ? '本列最高' : '本列最低') : undefined}>{formatted}</span>;
  return estimated ? <span className="ucr-cost-stack"><span className="ucr-est">估算</span>{valNode}</span> : valNode;
}
