import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import type { CatalogResultState } from '../../../domain/catalogResultCount';
import type { RequirementContext, RequirementOption, RequirementRef } from '../../../domain/civRequirements';
import { DLCS } from '../../../domain/dlc';
import { TYPE_ZH } from '../../../domain/ratings';
import type { CivType } from '../../../domain/types';
import { CatalogResultCount } from '../../../shared/ui/CatalogShell';
import { CopyPageLink } from '../../../shared/ui/DetailBlocks';
import { BROWSE_SORT_OPTIONS, requirementKindLabel, requirementToken, type BrowseFilters, type BrowseSort } from '../logic/browse';

const TYPE_OPTIONS = Object.keys(TYPE_ZH) as CivType[];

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
  onKeyDown?: (event: ReactKeyboardEvent<HTMLElement>) => void;
}

export default function CivFilterPanel({
  open,
  isDesktop,
  filters,
  optionQuery,
  context,
  loadError,
  retrying,
  selected,
  options,
  optionMatchesCount,
  resultSummary,
  shareSearch,
  shareDisabled,
  closeRef,
  panelRef,
  onClose,
  onChangeFilters,
  onOptionQueryChange,
  onToggleRequirement,
  onRetryLoad,
  onKeyDown,
}: CivFilterPanelProps) {
  const optionTrim = optionQuery.trim();
  const body = (
    <>
      <div className="civ-panel-head ds-row-between">
        <h2>筛选文明</h2>
        <button ref={closeRef} type="button" className="civ-panel-close" onClick={onClose}>
          收起
        </button>
      </div>
      <div className="civ-panel-body">
        {!isDesktop && (
          <div className="civ-drawer-top">
            <div className="civ-drawer-summary ds-row-between">
              <div className="civ-drawer-count">
                <CatalogResultCount state={resultSummary} live={false} />
              </div>
              <CopyPageLink
                label="复制筛选链接"
                className="civ-drawer-copy"
                syncLabelWithVisibleText
                searchOverride={shareSearch}
                disabled={shareDisabled}
                resetKey={shareSearch}
              />
            </div>
            <div className="civ-field civ-drawer-sort">
              <span className="civ-field-label" id="civ-drawer-sort-label">
                排序方式
              </span>
              <div className="civ-sort-group" role="group" aria-labelledby="civ-drawer-sort-label">
                {BROWSE_SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className="civ-sort-btn"
                    title={opt.title}
                    aria-pressed={filters.sort === opt.value}
                    onClick={() => onChangeFilters({ sort: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        <div className="civ-field">
          <label className="civ-field-label" htmlFor="ty">
            文明类型
          </label>
          <select id="ty" value={filters.ty} onChange={(e) => onChangeFilters({ ty: e.target.value })}>
            <option value="">不限类型</option>
            {TYPE_OPTIONS.map((type) => (
              <option key={type} value={type}>
                {TYPE_ZH[type]}
              </option>
            ))}
          </select>
        </div>
        <div className="civ-field">
          <label className="civ-field-label" htmlFor="dlc">
            所属版本 / DLC
          </label>
          <select id="dlc" value={filters.dlc} onChange={(e) => onChangeFilters({ dlc: e.target.value })}>
            <option value="">不限版本 / DLC</option>
            {DLCS.map((dlc, index) => (
              <option key={dlc.en} value={String(index)}>
                {dlc.zh}
              </option>
            ))}
          </select>
          <p className="civ-help">按文明首发版本分类，不代表账号已拥有的内容。</p>
        </div>
        <div className="civ-field">
          <label className="civ-field-label" htmlFor="option-search">
            查找要添加的单位与科技
          </label>
          <input
            id="option-search"
            type="search"
            value={optionQuery}
            placeholder="搜索，如骑士"
            autoComplete="off"
            disabled={!context}
            onChange={(e) => onOptionQueryChange(e.target.value)}
          />
          <p className="civ-help">仅查找候选，勾选后立即筛选。</p>
          {!context ? (
            loadError ? (
              <div className="civ-panel-error" role="status">
                <p className="civ-help">单位与科技加载失败。仍可按文明名称、类型或资料片筛选。</p>
                <button type="button" className="civ-retry-btn" onClick={onRetryLoad} disabled={retrying}>
                  重试
                </button>
              </div>
            ) : (
              <p className="civ-help" role="status">
                正在加载单位与科技…
              </p>
            )
          ) : (
            <div className="civ-options">
              {options.map(({ ref, entity }) => {
                const token = requirementToken(ref);
                const kind = requirementKindLabel(ref.kind);
                const on = selected.has(token);
                return (
                  <label className="civ-option ds-row" key={token}>
                    <input
                      type="checkbox"
                      checked={on}
                      aria-label={`${on ? '移除' : '添加'}${kind} ${entity.zh}`}
                      onChange={() => onToggleRequirement(ref)}
                    />
                    <span>{entity.zh}</span>
                    <small>{kind}</small>
                  </label>
                );
              })}
              {optionTrim && !options.length && <p className="civ-help">没有匹配的单位或科技</p>}
              {optionTrim && optionMatchesCount > options.length && <p className="civ-help">继续输入可缩小候选范围</p>}
              {!optionTrim && <p className="civ-help">支持搜索 {context.units.length + context.techs.length} 项单位与科技</p>}
            </div>
          )}
        </div>
        <p className="civ-notice">按本项目现有科技树的可用性筛选，不自动补齐升级前置科技，也不代表实战强度。</p>
      </div>
    </>
  );

  if (isDesktop) {
    return (
      <aside ref={panelRef} id="filter-panel" className="civ-panel ds-panel" hidden={!open} aria-label="筛选文明">
        {body}
      </aside>
    );
  }

  if (!open) {
    return <div id="filter-panel" className="civ-panel-shell" hidden />;
  }

  return (
    <>
      <div className="civ-drawer-scrim" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef as RefObject<HTMLDivElement>}
        id="filter-panel"
        className="civ-panel civ-drawer ds-panel"
        role="dialog"
        aria-modal="true"
        aria-label="筛选文明"
        onKeyDown={onKeyDown}
      >
        {body}
      </div>
    </>
  );
}
