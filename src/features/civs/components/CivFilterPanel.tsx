import type { RefObject } from 'react';
import type { CatalogResultState } from '../../../domain/catalogResultCount';
import type { RequirementContext, RequirementOption, RequirementRef } from '../../../domain/civRequirements';
import { DLCS } from '../../../domain/dlc';
import { TYPE_ZH } from '../../../domain/ratings';
import type { CivType } from '../../../domain/types';
import { CatalogResultCount } from '../../../shared/ui/CatalogShell';
import { CopyPageLink } from '../../../shared/ui/DetailBlocks';
import { EntityPreviewShell, EntitySortGroup } from '../../../shared/ui/EntityCatalogParts';
import { BROWSE_SORT_OPTIONS, requirementKindLabel, requirementToken, type BrowseFilters, type BrowseSort } from '../logic/browse';

const TYPE_OPTIONS = Object.keys(TYPE_ZH) as CivType[];
const SORT_OPTS = BROWSE_SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label, ariaLabel: o.title }));

interface CivFilterPanelProps {
  open: boolean;
  isDesktop: boolean;
  filters: BrowseFilters & { sort: BrowseSort };
  optionQuery: string;
  context: RequirementContext | null;
  loadError: boolean;
  retrying: boolean;
  selected: ReadonlySet<string>;
  options: RequirementOption[];
  optionMatchesCount: number;
  resultSummary: CatalogResultState;
  shareSearch: string;
  shareDisabled: boolean;
  closeRef: RefObject<HTMLButtonElement>;
  panelRef: RefObject<HTMLElement>;
  onClose: () => void;
  onChangeFilters: (partial: Partial<BrowseFilters>) => void;
  onOptionQueryChange: (value: string) => void;
  onToggleRequirement: (ref: RequirementRef) => void;
  onRetryLoad: () => void;
}

export default function CivFilterPanel({
  open, isDesktop, filters, optionQuery, context, loadError, retrying, selected, options,
  optionMatchesCount, resultSummary, shareSearch, shareDisabled, closeRef, panelRef,
  onClose, onChangeFilters, onOptionQueryChange, onToggleRequirement, onRetryLoad,
}: CivFilterPanelProps) {
  const optionTrim = optionQuery.trim();
  return (
    <EntityPreviewShell
      id="filter-panel"
      titleId="civ-filter-title"
      titleText="筛选文明"
      open={open}
      isDesktop={isDesktop}
      scrollKey={open ? 'open' : null}
      panelRef={panelRef}
      closeRef={closeRef}
      onClose={onClose}
      headContent={<div className="ec-preview-head-titles"><h2 id="civ-filter-title">筛选文明</h2></div>}
    >
      {!isDesktop && (
        <div className="civ-drawer-top">
          <div className="ds-row-wrap-between">
            <CatalogResultCount state={resultSummary} live={false} />
            <CopyPageLink label="复制筛选链接" className="civ-copy-filter ec-copy-filter" syncLabelWithVisibleText searchOverride={shareSearch} disabled={shareDisabled} resetKey={shareSearch} />
          </div>
          <div className="civ-field civ-drawer-sort">
            <span className="ds-field-label" id="civ-drawer-sort-label">排序方式</span>
            <EntitySortGroup value={filters.sort} options={SORT_OPTS} onChange={(sort) => onChangeFilters({ sort })} />
          </div>
        </div>
      )}
      <div className="civ-field">
        <label className="ds-field-label" htmlFor="ty">文明类型</label>
        <select id="ty" value={filters.ty} onChange={(e) => onChangeFilters({ ty: e.target.value })}>
          <option value="">不限类型</option>
          {TYPE_OPTIONS.map((type) => <option key={type} value={type}>{TYPE_ZH[type]}</option>)}
        </select>
      </div>
      <div className="civ-field">
        <label className="ds-field-label" htmlFor="dlc">所属版本 / DLC</label>
        <select id="dlc" value={filters.dlc} onChange={(e) => onChangeFilters({ dlc: e.target.value })}>
          <option value="">不限版本 / DLC</option>
          {DLCS.map((dlc, index) => <option key={dlc.en} value={String(index)}>{dlc.zh}</option>)}
        </select>
        <p className="ds-muted-xs">按文明首发版本分类，不代表账号已拥有的内容。</p>
      </div>
      <div className="civ-field">
        <label className="ds-field-label" htmlFor="option-search">查找要添加的单位与科技</label>
        <input id="option-search" type="search" value={optionQuery} placeholder="搜索，如骑士" autoComplete="off" disabled={!context} onChange={(e) => onOptionQueryChange(e.target.value)} />
        <p className="ds-muted-xs">仅查找候选，勾选后立即筛选。</p>
        {!context ? (
          loadError ? (
            <div className="ds-row-wrap" role="status">
              <p className="ds-muted-xs">单位与科技加载失败。仍可按文明名称、类型或资料片筛选。</p>
              <button type="button" className="ec-retry-btn" onClick={onRetryLoad} disabled={retrying}>重试</button>
            </div>
          ) : (
            <p className="ds-muted-xs" role="status">正在加载单位与科技…</p>
          )
        ) : (
          <div className="civ-options">
            {options.map(({ ref, entity }) => {
              const token = requirementToken(ref);
              const kind = requirementKindLabel(ref.kind);
              const on = selected.has(token);
              return (
                <label className="civ-option ds-row" key={token}>
                  <input type="checkbox" checked={on} aria-label={`${on ? '移除' : '添加'}${kind} ${entity.zh}`} onChange={() => onToggleRequirement(ref)} />
                  <span>{entity.zh}</span>
                  <small>{kind}</small>
                </label>
              );
            })}
            {optionTrim && !options.length && <p className="ds-muted-xs">没有匹配的单位或科技</p>}
            {optionTrim && optionMatchesCount > options.length && <p className="ds-muted-xs">继续输入可缩小候选范围</p>}
            {!optionTrim && <p className="ds-muted-xs">支持搜索 {context.units.length + context.techs.length} 项单位与科技</p>}
          </div>
        )}
      </div>
      <p className="ds-muted-xs">按本项目现有科技树的可用性筛选，不自动补齐升级前置科技，也不代表实战强度。</p>
    </EntityPreviewShell>
  );
}
