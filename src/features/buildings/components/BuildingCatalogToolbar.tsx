import { Fragment, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { BUILDING_TYPE_ZH } from '../../../domain/buildings';
import { DLCS } from '../../../domain/dlc';
import { AGE_ZH } from '../../../domain/ratings';
import type { BuildingType } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import {
  CatalogFilterToggle,
  CatalogHelp,
  CatalogResultBar,
  CatalogToolbar,
  CatalogViewToggle,
  type CatalogHelpItem,
} from '../../../shared/ui/CatalogShell';
import {
  EntityActiveFilterBar,
  EntityCopyFilterLink,
  EntitySearchBox,
  EntitySortGroup,
  type EntityActiveChip,
} from '../../../shared/ui/EntityCatalogParts';
import {
  BUILDING_SORT_OPTIONS,
  type BuildingCatalogQuery,
  type BuildingInvalidParam,
} from '../logic/buildingCatalog';

const AGE_GUIDES = [
  [101, '封建时代说明'],
  [102, '城堡时代说明'],
  [103, '帝王时代说明'],
] as const;

const BUILDING_HELP_ITEMS: readonly CatalogHelpItem[] = [
  { title: '交互说明', body: '点卡面看速览，点中英文名称进详情。' },
  { title: '造价与时代口径', body: '基础造价不含折扣。时代按目录精确匹配。生产与研究按全文明计数，不判时代及前置。' },
  {
    title: '时代升级说明',
    body: (
      <>
        查看升时代所需建筑：{' '}
        <nav className="b-age-guides" aria-label="时代升级说明">
          {AGE_GUIDES.map(([id, label], index) => (
            <Fragment key={id}>
              {index > 0 ? ' ' : null}
              <Link to={`/tech/${id}`}>{label}</Link>
            </Fragment>
          ))}
        </nav>
      </>
    ),
  },
];

const PRODUCES_OPTIONS = [
  ['', '不限'],
  ['1', '有生产'],
  ['0', '无生产'],
] as const;

function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: string }) {
  return (
    <button type="button" className="b-chip ds-surface ds-center" aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}

interface BuildingCatalogToolbarProps {
  query: BuildingCatalogQuery;
  invalidParams: readonly BuildingInvalidParam[];
  unlabeledCount: number;
  view: 'grid' | 'compact';
  filtersOpen: boolean;
  panelId: string;
  countText: string;
  blockedOrLoading: boolean;
  shareSearch: string;
  searchRef: RefObject<HTMLInputElement>;
  toggleRef: RefObject<HTMLButtonElement>;
  panelRef: RefObject<HTMLDivElement>;
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
  onToggleFilters: () => void;
  onChangeQuery: (patch: Partial<BuildingCatalogQuery>) => void;
  onRemoveFilter: (patch: Partial<BuildingCatalogQuery>) => void;
  onRemoveInvalid: (key: string) => void;
  onReset: () => void;
  onChangeView: (view: 'grid' | 'compact') => void;
}

export default function BuildingCatalogToolbar({
  query,
  invalidParams,
  unlabeledCount,
  view,
  filtersOpen,
  panelId,
  countText,
  blockedOrLoading,
  shareSearch,
  searchRef,
  toggleRef,
  panelRef,
  onKeyDown,
  onToggleFilters,
  onChangeQuery,
  onRemoveFilter,
  onRemoveInvalid,
  onReset,
  onChangeView,
}: BuildingCatalogToolbarProps) {
  const secondaryCount = [query.age, query.produces, query.dlc].filter(Boolean).length;

  const activeChips: EntityActiveChip[] = [
    ...(query.q.trim()
      ? [{ key: 'q', label: `搜索 · “${query.q.trim()}”`, removeLabel: `移除搜索${query.q.trim()}`, onRemove: () => onRemoveFilter({ q: '' }) }]
      : []),
    ...(query.type
      ? [{ key: 'type', label: `类别 · ${BUILDING_TYPE_ZH[query.type]}`, removeLabel: `移除类别${BUILDING_TYPE_ZH[query.type]}`, onRemove: () => onRemoveFilter({ type: '' }) }]
      : []),
    ...(query.age
      ? [
          {
            key: 'age',
            label: `时代 · ${AGE_ZH[+query.age] ?? query.age}`,
            removeLabel: `移除时代${AGE_ZH[+query.age] ?? query.age}`,
            onRemove: () => onRemoveFilter({ age: '' }),
          },
        ]
      : []),
    ...(query.produces
      ? [
          {
            key: 'produces',
            label: `单位生产 · ${query.produces === '1' ? '有生产' : '无生产'}`,
            removeLabel: `移除单位生产${query.produces === '1' ? '有生产' : '无生产'}`,
            onRemove: () => onRemoveFilter({ produces: '' }),
          },
        ]
      : []),
    ...(query.dlc
      ? [
          {
            key: 'dlc',
            label: `资料片 · ${query.dlc === 'none' ? '未标注' : (DLCS[+query.dlc]?.zh ?? query.dlc)}`,
            removeLabel: `移除资料片${query.dlc === 'none' ? '未标注' : (DLCS[+query.dlc]?.zh ?? query.dlc)}`,
            onRemove: () => onRemoveFilter({ dlc: '' }),
          },
        ]
      : []),
  ];

  const invalidChipItems = invalidParams.map((item) => ({
    key: `inv-${item.key}`,
    label: item.label,
    dimLabel: item.dimLabel,
    onRemove: () => onRemoveInvalid(item.key),
  }));

  return (
    <CatalogToolbar
      className="b-filters"
      onKeyDown={onKeyDown}
      filterCard={
        <>
          <div className="ec-toolbar-top">
            <EntitySearchBox
              id="bq"
              label="搜索建筑、中英文或拼音"
              placeholder="搜索建筑、中英文或拼音"
              mobilePlaceholder="搜索建筑"
              value={query.q}
              onChange={(val) => onChangeQuery({ q: val })}
              inputRef={searchRef}
            />
            <div className="ec-toolbar-actions">
              <EntitySortGroup value={query.sort} options={BUILDING_SORT_OPTIONS} onChange={(val) => onChangeQuery({ sort: val })} />
              <EntityCopyFilterLink shareSearch={shareSearch} disabled={blockedOrLoading} />
            </div>
          </div>
          <div className="b-filters-primary">
            <div className="b-type ds-row">
              <p className="b-label ds-field-label" id="b-type-label">
                类别
              </p>
              <div className="b-chips ds-wrap" role="group" aria-labelledby="b-type-label">
                <Chip pressed={query.type === ''} onClick={() => onChangeQuery({ type: '' })}>
                  不限
                </Chip>
                {(Object.keys(BUILDING_TYPE_ZH) as BuildingType[]).map((key) => (
                  <Chip key={key} pressed={query.type === key} onClick={() => onChangeQuery({ type: key })}>
                    {BUILDING_TYPE_ZH[key]}
                  </Chip>
                ))}
              </div>
            </div>
            <CatalogFilterToggle ref={toggleRef} count={secondaryCount} open={filtersOpen} controls={panelId} onClick={onToggleFilters} />
          </div>
          <div ref={panelRef} id={panelId} className="cat-filter-panel b-secondary" data-open={filtersOpen ? 'true' : 'false'}>
            <div className="b-age-filter">
              <p className="b-label ds-field-label" id="b-age-label">
                时代
              </p>
              <AgePicker
                variant="inline"
                inlineStyle="chips"
                labelledBy="b-age-label"
                label="时代"
                value={query.age}
                options={[{ value: '', label: '不限' }, ...buildAgeOptions([1, 2, 3, 4], { short: true })]}
                onChange={(val) => onChangeQuery({ age: val })}
              />
            </div>
            <div className="b-produces-filter">
              <p className="b-label ds-field-label" id="b-produces-label">
                单位生产
              </p>
              <div className="b-produces-chips" role="group" aria-labelledby="b-produces-label">
                {PRODUCES_OPTIONS.map(([val, lbl]) => (
                  <button
                    key={lbl}
                    type="button"
                    className="b-chip ds-surface ds-center"
                    data-produces={val}
                    aria-pressed={query.produces === val}
                    onClick={() => onChangeQuery({ produces: val })}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <div className="b-dlc">
              <label className="b-label ds-field-label" htmlFor="bdlc">
                资料片
              </label>
              <select
                id="bdlc"
                className={query.dlc ? 'is-on' : undefined}
                value={query.dlc}
                onChange={(event) => onChangeQuery({ dlc: event.target.value })}
              >
                <option value="">不限</option>
                {DLCS.map((item, index) => (
                  <option key={item.en} value={String(index)}>
                    {item.zh}
                  </option>
                ))}
                <option value="none">{`未标注（${unlabeledCount}）`}</option>
              </select>
            </div>
          </div>
        </>
      }
      resultBar={
        <CatalogResultBar
          count={
            <span id="bcnt" className="cat-result-cnt" role="status" aria-live="polite">
              <span className="num nw">{countText}</span>
              {!blockedOrLoading && (
                <>
                  {' '}
                  <span className="cat-result-unit nw">座建筑</span>
                </>
              )}
            </span>
          }
          help={<CatalogHelp items={BUILDING_HELP_ITEMS} />}
          actions={<CatalogViewToggle value={view} onChange={onChangeView} />}
          activeBar={<EntityActiveFilterBar chips={activeChips} invalidParams={invalidChipItems} onReset={onReset} />}
        />
      }
    />
  );
}
