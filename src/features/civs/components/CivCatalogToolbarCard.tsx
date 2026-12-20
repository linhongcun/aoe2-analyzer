import type { RefObject } from 'react';
import { Link } from 'react-router-dom';
import type { RequirementCondition, RequirementContext, RequirementOption, RequirementRef, ResolvedRequirement } from '../../../domain/civRequirements';
import { DLCS } from '../../../domain/dlc';
import { TYPE_ZH } from '../../../domain/ratings';
import type { CivType } from '../../../domain/types';
import { CatalogFilterToggle } from '../../../shared/ui/CatalogShell';
import { CopyPageLink } from '../../../shared/ui/DetailBlocks';
import { EntitySearchBox, EntitySortGroup } from '../../../shared/ui/EntityCatalogParts';
import { Icon } from '../../../shared/ui/Icon';
import {
  BROWSE_SORT_OPTIONS,
  formatRequirementError,
  requirementKindLabel,
  requirementToken,
  typeLabel,
  type BrowseFilters,
  type BrowseSort,
} from '../logic/browse';

const TYPE_OPTIONS = Object.keys(TYPE_ZH) as CivType[];
const SORT_OPTS = BROWSE_SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label, ariaLabel: o.title }));

interface CivToolbarFilterCardProps {
  filters: BrowseFilters & { sort: BrowseSort };
  isDesktop: boolean;
  filterCount: number;
  filterOpen: boolean;
  context: RequirementContext | null;
  quickRequirements: readonly RequirementOption[];
  selectedTokens: ReadonlySet<string>;
  showQuickError: boolean;
  retrying: boolean;
  shareSearch: string;
  shareDisabled: boolean;
  searchRef: RefObject<HTMLInputElement>;
  toggleRef: RefObject<HTMLButtonElement>;
  onChangeFilters: (partial: Partial<BrowseFilters>) => void;
  onToggleFilterPanel: () => void;
  onToggleRequirement: (ref: RequirementRef) => void;
  onOpenMoreRequirements: () => void;
  onRetry: () => void;
}

export function CivToolbarFilterCard({
  filters, isDesktop, filterCount, filterOpen, context, quickRequirements, selectedTokens, showQuickError,
  retrying, shareSearch, shareDisabled, searchRef, toggleRef, onChangeFilters, onToggleFilterPanel,
  onToggleRequirement, onOpenMoreRequirements, onRetry,
}: CivToolbarFilterCardProps) {
  return (
    <>
      <div className="civ-toolbar-main ds-row">
        <EntitySearchBox
          id="q"
          label="搜索文明"
          placeholder="搜索文明，中英文或拼音"
          mobilePlaceholder="搜索文明、英文或拼音"
          value={filters.q}
          onChange={(q) => onChangeFilters({ q })}
          inputRef={searchRef}
        />
        <div className="civ-toolbar-primary">
          {isDesktop && <EntitySortGroup value={filters.sort} options={SORT_OPTS} onChange={(sort) => onChangeFilters({ sort })} />}
          {isDesktop && (
            <CopyPageLink
              label="复制筛选链接"
              className="civ-copy-filter ec-copy-filter"
              syncLabelWithVisibleText
              searchOverride={shareSearch}
              disabled={shareDisabled}
              resetKey={shareSearch}
            />
          )}
          <CatalogFilterToggle ref={toggleRef} count={filterCount} open={filterOpen} controls="filter-panel" alwaysVisible onClick={onToggleFilterPanel} />
        </div>
      </div>
      <div className="civ-quick" data-testid="civ-quick-filters">
        <div className="civ-quick-row" role="group" aria-labelledby="civ-quick-ty">
          <span className="civ-quick-label" id="civ-quick-ty">文明类型</span>
          <div className="civ-quick-chips">
            <button type="button" className="civ-qchip" aria-pressed={!filters.ty} onClick={() => onChangeFilters({ ty: '' })}>不限</button>
            {TYPE_OPTIONS.map((type) => (
              <button
                key={type}
                type="button"
                className="civ-qchip"
                data-ty={type}
                aria-pressed={filters.ty === type}
                onClick={() => onChangeFilters({ ty: filters.ty === type ? '' : type })}
              >
                {TYPE_ZH[type]}
              </button>
            ))}
          </div>
        </div>
        <div className="civ-quick-row" role="group" aria-labelledby="civ-quick-req">
          <span className="civ-quick-label" id="civ-quick-req">必备单位与科技</span>
          <div className="civ-quick-chips">
            {context ? (
              quickRequirements.map(({ ref, entity }) => {
                const token = requirementToken(ref);
                const on = selectedTokens.has(token);
                return (
                  <button key={token} type="button" className="civ-qchip is-req" aria-pressed={on} onClick={() => onToggleRequirement(ref)}>
                    {on && <Icon name="check" />}
                    <span>{entity.zh}</span>
                    <small>{requirementKindLabel(ref.kind)}</small>
                  </button>
                );
              })
            ) : showQuickError ? (
              <span className="civ-quick-error" role="status">
                <span>单位与科技加载失败。仍可按文明名称、类型或资料片筛选。</span>
                <button type="button" className="ec-retry-btn" onClick={onRetry} disabled={retrying}>重试</button>
              </span>
            ) : (
              <span className="civ-quick-loading" role="status">正在加载单位与科技…</span>
            )}
            <button type="button" className="civ-qmore" aria-expanded={filterOpen} aria-controls={filterOpen ? 'filter-panel' : undefined} onClick={onOpenMoreRequirements}>
              <Icon name="search" />
              <span>更多单位与科技</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

interface CivActiveFilterBarProps {
  filters: BrowseFilters;
  conditions: readonly RequirementCondition[];
  resolved: readonly ResolvedRequirement[];
  hasContext: boolean;
  isFilteredEmpty?: boolean;
  onRemoveFilter: (partial: Partial<BrowseFilters>) => void;
  onRemoveCondition: (index: number) => void;
  onReset: () => void;
}

export function CivActiveFilterBar({
  filters, conditions, resolved, hasContext, isFilteredEmpty = false, onRemoveFilter, onRemoveCondition, onReset,
}: CivActiveFilterBarProps) {
  const activeChips = [
    ...(filters.q.trim() ? [{ key: 'q', label: `名称：${filters.q.trim()}`, aria: `移除名称 ${filters.q.trim()}`, onRemove: () => onRemoveFilter({ q: '' }) }] : []),
    ...(filters.ty ? [{ key: 'ty', label: `类型：${typeLabel(filters.ty)}`, aria: `移除类型 ${typeLabel(filters.ty)}`, onRemove: () => onRemoveFilter({ ty: '' }) }] : []),
    ...(filters.dlc ? [{ key: 'dlc', label: `DLC：${DLCS[Number(filters.dlc)]?.zh}`, aria: `移除 DLC ${DLCS[Number(filters.dlc)]?.zh ?? ''}`, onRemove: () => onRemoveFilter({ dlc: '' }) }] : []),
  ];
  const reqItems = hasContext ? resolved : conditions.map((c) => ({ ...c, entity: null, error: null }));

  return (
    <div className="cat-active-bar ec-active-bar civ-summary" data-cat-toolbar="active-bar" role="group" aria-label="当前生效条件">
      {activeChips.map((chip) => (
        <span key={chip.key} className="ec-chip civ-chip">
          {chip.label}
          <button type="button" aria-label={chip.aria} onClick={chip.onRemove}>移除</button>
        </span>
      ))}
      {reqItems.map((condition, index) => (
        <span className={`ec-chip civ-chip${condition.error ? ' is-invalid invalid' : ''}`} key={`${condition.token}-${index}`} data-testid="requirement-chip">
          {condition.error ? (
            <span data-testid="requirement-invalid">
              <b>{`无效条件 ${index + 1}`}</b>
              <small>{formatRequirementError(condition)}</small>
            </span>
          ) : condition.entity && condition.ref ? (
            <>
              <span>{requirementKindLabel(condition.ref.kind)}</span>
              <Link to={`/${condition.ref.kind}/${condition.ref.id}`}>{condition.entity.zh}</Link>
            </>
          ) : (
            <span>{`必备条件 ${index + 1}`}</span>
          )}
          <button
            type="button"
            aria-label={condition.error ? `移除无效条件 ${index + 1}` : condition.entity && condition.ref ? `移除${requirementKindLabel(condition.ref.kind)} ${condition.entity.zh}` : `移除必备条件 ${index + 1}`}
            onClick={() => onRemoveCondition(index)}
          >
            移除
          </button>
        </span>
      ))}
      {!isFilteredEmpty && <button type="button" className="cat-reset-btn" onClick={onReset}>清空筛选</button>}
    </div>
  );
}
