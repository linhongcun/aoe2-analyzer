import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import { civByEn } from '../../../data';
import { DLCS } from '../../../domain/dlc';
import { AGE_ZH } from '../../../domain/ratings';
import { UNIT_ROLE_ZH, type UnitRole } from '../../../domain/unitRoles';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import {
  CatalogFilterToggle,
  CatalogHelp,
  CatalogResultBar,
  CatalogToolbar,
  CatalogViewToggle,
  type CatalogHelpItem,
} from '../../../shared/ui/CatalogShell';
import { CivPicker } from '../../../shared/ui/CivPicker';
import {
  EntityActiveFilterBar,
  EntityCopyFilterLink,
  EntitySearchBox,
  EntitySortGroup,
  type EntityActiveChip,
} from '../../../shared/ui/EntityCatalogParts';
import { Icon } from '../../../shared/ui/Icon';
import {
  UNIT_SORT_OPTIONS,
  UNIT_TYPE_OPTIONS,
  UNIT_TYPE_ZH,
  type RawInvalidParam,
  type UnitCatalogQuery,
} from '../logic/unitCatalog';

const UNIT_HELP_ITEMS: readonly CatalogHelpItem[] = [
  { title: '交互说明', body: '点卡面看速览，点中英文名称进详情。' },
  {
    title: '属性口径',
    body: '按系列计数，生命、攻击、近战护甲、穿刺护甲、射程和每批造价不含折扣。',
  },
  { title: '兵种分类', body: '兵种可交叉，骑射同时属于骑兵和弓兵。' },
  {
    title: '排序规则',
    body: (
      <>
        默认按建筑和时代排列通用单位<Icon name="arrow-right" />区域单位<Icon name="arrow-right" />独特单位。选文明后，本文明独特单位在前。文明范围不含队友解锁。
      </>
    ),
  },
];

interface UnitCatalogToolbarProps {
  query: UnitCatalogQuery;
  invalidParams: readonly RawInvalidParam[];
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
  onChangeQuery: (patch: Partial<UnitCatalogQuery>) => void;
  onRemoveFilter: (patch: Partial<UnitCatalogQuery>) => void;
  onRemoveInvalid: (key: string) => void;
  onReset: () => void;
  onChangeView: (view: 'grid' | 'compact') => void;
}

export default function UnitCatalogToolbar({
  query,
  invalidParams,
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
}: UnitCatalogToolbarProps) {
  const secondaryCount = [query.age, query.type, query.dlc].filter(Boolean).length;

  const activeChips: EntityActiveChip[] = [
    ...(query.q.trim()
      ? [{ key: 'q', label: `搜索 · “${query.q.trim()}”`, removeLabel: `移除搜索${query.q.trim()}`, onRemove: () => onRemoveFilter({ q: '' }) }]
      : []),
    ...(query.civ
      ? [
          {
            key: 'civ',
            label: `可用文明 · ${civByEn(query.civ)?.zh ?? query.civ}`,
            removeLabel: `移除可用文明${civByEn(query.civ)?.zh ?? query.civ}`,
            onRemove: () => onRemoveFilter({ civ: '' }),
          },
        ]
      : []),
    ...(query.role
      ? [{ key: 'role', label: `兵种 · ${UNIT_ROLE_ZH[query.role]}`, removeLabel: `移除兵种${UNIT_ROLE_ZH[query.role]}`, onRemove: () => onRemoveFilter({ role: '' }) }]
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
    ...(query.type
      ? [
          {
            key: 'type',
            label: `归属 · ${UNIT_TYPE_ZH[query.type] ?? query.type}`,
            removeLabel: `移除归属${UNIT_TYPE_ZH[query.type] ?? query.type}`,
            onRemove: () => onRemoveFilter({ type: '' }),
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
      className="unit-filters"
      onKeyDown={onKeyDown}
      filterCard={
        <>
          <div className="ec-toolbar-top">
            <EntitySearchBox
              id="uq"
              label="搜索单位、中英文、拼音或别名"
              placeholder="搜索单位、中英文、拼音或别名"
              mobilePlaceholder="搜索单位"
              value={query.q}
              onChange={(val) => onChangeQuery({ q: val })}
              inputRef={searchRef}
            />
            <div className="ec-toolbar-actions">
              <EntitySortGroup value={query.sort} options={UNIT_SORT_OPTIONS} onChange={(val) => onChangeQuery({ sort: val })} />
              <EntityCopyFilterLink shareSearch={shareSearch} disabled={blockedOrLoading} />
            </div>
          </div>
          <div className="unit-filters-primary">
            <CivPicker id="uciv" value={query.civ} onChange={(val) => onChangeQuery({ civ: val })} none="全部文明" label="可用文明" />
            <select
              id="urole"
              aria-label="兵种"
              className={query.role ? 'is-on' : undefined}
              value={query.role}
              onChange={(e) => onChangeQuery({ role: e.target.value as UnitRole | '' })}
            >
              <option value="">不限兵种</option>
              {(Object.keys(UNIT_ROLE_ZH) as UnitRole[]).map((k) => (
                <option key={k} value={k}>
                  {UNIT_ROLE_ZH[k]}
                </option>
              ))}
            </select>
            <CatalogFilterToggle ref={toggleRef} count={secondaryCount} open={filtersOpen} controls={panelId} onClick={onToggleFilters} />
          </div>
          {query.civ && (
            <p className="unit-civ-note">
              <Icon name="info" />
              <span>文明可用性按当前版本科技树，不计队友解锁。</span>
            </p>
          )}
          <div ref={panelRef} id={panelId} className="cat-filter-panel unit-filters-secondary" data-open={filtersOpen ? 'true' : 'false'}>
            <div className="unit-filter-row">
              <div className="unit-filter-label">时代</div>
              <AgePicker
                variant="inline"
                inlineStyle="chips"
                label="时代快捷筛选"
                className="unit-chips"
                value={query.age}
                options={[{ value: '', label: '不限' }, ...buildAgeOptions([1, 2, 3, 4], { short: true })]}
                onChange={(val) => onChangeQuery({ age: val })}
              />
            </div>
            <div className="unit-filter-row">
              <div className="unit-filter-label">资料片</div>
              <select
                id="udlc"
                aria-label="资料片"
                className={query.dlc ? 'is-on' : undefined}
                value={query.dlc}
                onChange={(e) => onChangeQuery({ dlc: e.target.value })}
              >
                <option value="">不限</option>
                {DLCS.map((item, i) => (
                  <option key={item.en} value={String(i)}>
                    {item.zh}
                  </option>
                ))}
                <option value="none">未标注</option>
              </select>
            </div>
            <div className="unit-filter-row">
              <div className="unit-filter-label">归属</div>
              <div className="unit-chips" role="group" aria-label="单位归属">
                {UNIT_TYPE_OPTIONS.map(([val, lbl]) => (
                  <button
                    key={lbl}
                    type="button"
                    data-v={val}
                    className={query.type === val ? 'on' : undefined}
                    aria-pressed={query.type === val}
                    onClick={() => onChangeQuery({ type: val })}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      }
      resultBar={
        <CatalogResultBar
          count={
            <>
              <span id="ucnt" className="cat-result-cnt num nw" role="status" aria-live="polite">
                {countText}
              </span>
              {!blockedOrLoading && <span className="cat-result-unit nw">个系列</span>}
            </>
          }
          help={<CatalogHelp items={UNIT_HELP_ITEMS} className="unit-help" listClassName="unit-help-list" />}
          actions={<CatalogViewToggle value={view} onChange={onChangeView} />}
          activeBar={<EntityActiveFilterBar chips={activeChips} invalidParams={invalidChipItems} onReset={onReset} />}
        />
      }
    />
  );
}
