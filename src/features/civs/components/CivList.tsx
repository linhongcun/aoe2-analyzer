import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import { useCore, useTrees } from '../../../data/hooks';
import { EMPTY_CIV_FILTERS, readCivRequirements, resolveRequirements, searchRequirements, type RequirementCondition, type RequirementRef } from '../../../domain/civRequirements';
import { DLCS } from '../../../domain/dlc';
import { TYPE_ZH } from '../../../domain/ratings';
import type { CivType } from '../../../domain/types';
import { CivIcon } from '../../../shared/ui/art';
import { CopyPageLink } from '../../../shared/ui/DetailBlocks';
import { scrollToCatalogToolbar } from '../../../shared/ui/CatalogMobileBar';
import { CatalogFilterToggle, CatalogResultBar, CatalogShell, CatalogToolbar, CatalogViewToggle } from '../../../shared/ui/CatalogShell';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { markReturnHistoryEntry, readReturnHistoryEntry } from '../../../shared/utils/returnHistoryEntry';
import { useSticky } from '../../../shared/utils/sticky';
import { browseCivs, browseDetailPath, normalizeBrowseFilters, requirementKindLabel, requirementToken, suggestedRequirements, typeLabel, uniqueUnitLabel, writeBrowseQuery, type BrowseFilters } from '../logic/browse';
import { captureCivBrowseReturnSnapshot, consumeStoredCivBrowseReturnSnapshot, makeCivBrowseRestoreState, readCivBrowseReturnSnapshots, resolveCivBrowseRestoreRequest } from '../logic/browseReturnSnapshot';
import CivCatalogResults from './CivCatalogResults';
import { UniqueUnitText } from './uniqueUnitText';
import './civ-browse.css';
import './civ-list-links.css';
import './civ-catalog-d2.css';

const TYPE_OPTIONS = Object.keys(TYPE_ZH) as CivType[];

export default function CivList() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const core = useCore(),
    trees = useTrees();
  const read = readCivRequirements(params, EMPTY_CIV_FILTERS);
  const filters = normalizeBrowseFilters({ q: read.filters.q, ty: read.filters.ty, dlc: read.filters.dlc });
  const { conditions } = read;
  const context = core && trees ? { units: core.units, techs: core.techs, trees } : null;
  const result = browseCivs(civs, filters, conditions, context);
  const [view, setView] = useSticky<'grid' | 'compact'>('civ.view', 'grid');
  const [optionQuery, setOptionQuery] = useState('');
  const [panel, setPanel] = useState<'filter' | 'detail' | null>(null);
  const [detailEn, setDetailEn] = useState<string | null>(null);
  const [listReturnTargetEn, setListReturnTargetEn] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const stickyFilterBtnRef = useRef<HTMLButtonElement | null>(null);
  const filterOpenSourceRef = useRef<'toolbar' | 'sticky'>('toolbar');
  const filterOpenSigRef = useRef('');
  const filterCloseRef = useRef<HTMLButtonElement>(null);
  const detailCloseRef = useRef<HTMLButtonElement>(null);
  const { key: sourceKey, idx: sourceIdx } = readReturnHistoryEntry();
  const restoreRequest = useMemo(
    () =>
      resolveCivBrowseRestoreRequest({
        state: location.state,
        navigationType,
        locationKey: location.key,
        locationSearch: location.search,
        sourceKey,
        sourceIdx,
        snapshots: readCivBrowseReturnSnapshots(),
      }),
    [location.key, location.search, location.state, navigationType, sourceKey, sourceIdx],
  );

  useEffect(() => {
    const current = new URLSearchParams(location.search);
    if (!current.has('view')) return;
    current.delete('view');
    setParams(current, { replace: true, state: location.state });
  }, [location.search, location.state, setParams]);

  const active = Boolean(filters.q.trim() || filters.ty || filters.dlc || conditions.length);
  const filterCount = (filters.ty ? 1 : 0) + (filters.dlc ? 1 : 0) + conditions.length;
  const filterCondSig = `${filters.ty}\0${filters.dlc}\0${conditions.map((item) => item.token).join(',')}`;
  const resolved = context ? resolveRequirements(conditions, context) : [];
  const selected = new Set(conditions.map((item) => item.token));
  const detail = detailEn ? civByEn(detailEn) : undefined;
  const detailOpen = panel === 'detail' && Boolean(detail);
  const optionTrim = optionQuery.trim();
  const optionMatches = context && optionTrim ? searchRequirements(context, optionTrim, 'all') : [];
  const options = !context ? [] : optionTrim ? optionMatches.slice(0, 14) : suggestedRequirements(context);
  const quickRequirements = context ? suggestedRequirements(context) : [];
  const focusOptionSearchRef = useRef(false);

  const commit = (nextFilters: BrowseFilters, nextConditions: RequirementCondition[]) => setParams(writeBrowseQuery(params, nextFilters, nextConditions), { replace: true });
  const changeFilters = (partial: Partial<BrowseFilters>) => commit({ ...filters, ...partial }, conditions);
  const removeCondition = (index: number) => commit(filters, conditions.filter((_, i) => i !== index));
  const toggleRequirement = (ref: RequirementRef) => {
    const token = requirementToken(ref);
    commit(filters, conditions.some((item) => item.token === token) ? conditions.filter((item) => item.token !== token) : [...conditions, { token, ref }]);
  };
  const reset = () => {
    setOptionQuery('');
    commit({ q: '', ty: '', dlc: '' }, []);
    searchRef.current?.focus();
  };
  const openListDetail = (en: string, event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const entry = markReturnHistoryEntry();
    const snapshotParams = new URLSearchParams(location.search);
    snapshotParams.delete('view');
    captureCivBrowseReturnSnapshot({ id: entry.key, sourceKey: entry.key, sourceIdx: entry.idx, view: 'list', search: snapshotParams.toString(), civ: en });
    navigate(browseDetailPath(en, filters, conditions), { state: makeCivBrowseRestoreState({ originId: entry.key, sourceView: 'list', targetCiv: en }) });
  };

  const consumedListRestoreKeysRef = useRef(new Set<string>());
  useEffect(() => {
    if (!restoreRequest || result.loading || result.blocked || consumedListRestoreKeysRef.current.has(restoreRequest.key)) return;
    const targetCiv = restoreRequest.targetCiv;
    const finishConsume = () => {
      consumedListRestoreKeysRef.current.add(restoreRequest.key);
      if (restoreRequest.originId) consumeStoredCivBrowseReturnSnapshot(restoreRequest.originId);
    };
    if (!result.civs.some((civ) => civ.en === targetCiv)) {
      finishConsume();
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      if (consumedListRestoreKeysRef.current.has(restoreRequest.key)) return;
      const card = document.querySelector<HTMLElement>(`#grid .card[data-civ="${CSS.escape(targetCiv)}"]`);
      const link = card?.querySelector<HTMLAnchorElement>('.civ-card-link');
      if (!card || !link) return;
      finishConsume();
      const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      card.scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
      setListReturnTargetEn(targetCiv);
      link.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [restoreRequest, result.loading, result.blocked, result.civs]);

  const setStickyFilterBtnNode = useCallback((node: HTMLButtonElement | null) => {
    stickyFilterBtnRef.current = node;
  }, []);

  const openFilterPanel = useCallback(
    (source: 'toolbar' | 'sticky') => {
      filterOpenSourceRef.current = source;
      filterOpenSigRef.current = filterCondSig;
      setPanel('filter');
    },
    [filterCondSig],
  );

  const closePanel = useCallback(() => {
    const restore = detailOpen ? detailEn : null;
    const closingFilter = panel === 'filter';
    const condChanged = closingFilter && filterCondSig !== filterOpenSigRef.current;
    const slotEl = closingFilter ? document.querySelector<HTMLElement>('#list .cat-toolbar-slot') : null;
    const headerEl = closingFilter ? document.querySelector<HTMLElement>('header.topbar') : null;
    const headerH = headerEl ? Math.round(headerEl.getBoundingClientRect().height) : 60;
    const toolbarOffscreen = Boolean(slotEl && slotEl.getBoundingClientRect().height > 0 && slotEl.getBoundingClientRect().bottom <= headerH);
    setPanel(null);
    if (condChanged && toolbarOffscreen) {
      scrollToCatalogToolbar(slotEl);
      requestAnimationFrame(() => {
        (toggleRef.current ?? searchRef.current)?.focus({ preventScroll: true });
      });
      return;
    }
    requestAnimationFrame(() => {
      const target = restore
        ? document.querySelector<HTMLButtonElement>(`#grid .card[data-civ="${CSS.escape(restore)}"] .civ-preview-btn`)
        : closingFilter && filterOpenSourceRef.current === 'sticky'
          ? (stickyFilterBtnRef.current ?? document.querySelector<HTMLButtonElement>('#list [data-cat-mobile-filter="true"]') ?? toggleRef.current)
          : toggleRef.current;
      (target ?? searchRef.current)?.focus({ preventScroll: true });
    });
  }, [detailOpen, detailEn, panel, filterCondSig]);

  useEffect(() => {
    const wantSearch = panel === 'filter' && focusOptionSearchRef.current;
    focusOptionSearchRef.current = false;
    const target = detailOpen ? detailCloseRef.current : wantSearch ? document.querySelector<HTMLInputElement>('#option-search') : panel === 'filter' ? filterCloseRef.current : null;
    const container = target?.closest<HTMLElement>('.civ-panel');
    if (container) container.scrollTop = 0;
    target?.focus({ preventScroll: true });
  }, [panel, detailOpen, detailEn]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && (panel === 'filter' || detailOpen)) {
        event.preventDefault();
        closePanel();
        return;
      }
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof HTMLElement) || target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panel, detailOpen, closePanel]);

  const activeChips: { key: string; label: string; aria: string; onRemove: () => void }[] = [
    ...(filters.q.trim() ? [{ key: 'q', label: `名称：${filters.q.trim()}`, aria: `移除名称 ${filters.q.trim()}`, onRemove: () => changeFilters({ q: '' }) }] : []),
    ...(filters.ty ? [{ key: 'ty', label: `类型：${typeLabel(filters.ty)}`, aria: `移除类型 ${typeLabel(filters.ty)}`, onRemove: () => changeFilters({ ty: '' }) }] : []),
    ...(filters.dlc ? [{ key: 'dlc', label: `DLC：${DLCS[Number(filters.dlc)]?.zh}`, aria: `移除 DLC ${DLCS[Number(filters.dlc)]?.zh ?? ''}`, onRemove: () => changeFilters({ dlc: '' }) }] : []),
  ];
  const resultCountContent = (
    <>
      <span id="cnt" className="cat-result-cnt num nw" role="status" aria-live="polite">
        {result.loading ? '加载中' : result.blocked ? '条件无效' : `${result.civs.length} / ${civs.length}`}
      </span>
      <span className="cat-result-unit nw">{result.loading ? '正在核对科技树可用性' : result.blocked ? '存在无效条件' : '个文明'}</span>
    </>
  );
  const activeFilterBar = active ? (
    <div className="cat-active-bar civ-summary" data-cat-toolbar="active-bar" role="group" aria-label="当前生效条件">
      {activeChips.map((chip) => (
        <span key={chip.key} className="civ-chip ds-row">
          {chip.label}
          <button type="button" aria-label={chip.aria} onClick={chip.onRemove}>移除</button>
        </span>
      ))}
      {(context ? resolved : conditions.map((c) => ({ ...c, entity: null, error: null }))).map((condition, index) => (
        <span className={`civ-chip${condition.error ? ' invalid' : ''}`} key={`${condition.token}-${index}`} data-testid="requirement-chip">
          {condition.error ? (
            <span data-testid="requirement-invalid"><b>无效条件：{condition.token || '空条件'}</b><small>{condition.error}</small></span>
          ) : condition.entity && condition.ref ? (
            <><span>{requirementKindLabel(condition.ref.kind)}</span><Link to={`/${condition.ref.kind}/${condition.ref.id}`}>{condition.entity.zh}</Link></>
          ) : (
            <span>{condition.token || '条件'}</span>
          )}
          <button
            type="button"
            aria-label={
              condition.error
                ? `移除无效条件 ${condition.token || '空条件'}`
                : condition.entity && condition.ref
                  ? `移除${requirementKindLabel(condition.ref.kind)} ${condition.entity.zh}`
                  : `移除条件 ${condition.token || '空条件'}`
            }
            onClick={() => removeCondition(index)}
          >
            移除
          </button>
        </span>
      ))}
      <button type="button" className="cat-reset-btn" onClick={reset}>清空筛选</button>
    </div>
  ) : undefined;

  return (
    <section id="list" className="pane">
      <CatalogShell
        current="civs"
        title="文明"
        en="Civilizations"
        metricUnit="个文明"
        metricNote="基于静态游戏数据"
        description="查文明定位、加成、特色单位与科技，按所需单位与科技组合筛选。"
        heroVariant="clean"
        contextLink={{ to: '/bonuses', icon: 'crown', label: '按文明加成反查', count: `${__CATALOG_COUNTS__.bonuses} 条` }}
        toolbar={
          <CatalogToolbar
            className="civ-toolbar"
            filterCard={
              <>
              <div className="civ-toolbar-main ds-row">
                <div className="civ-search">
                  <label className="civ-sr" htmlFor="q">搜索文明</label>
                  <Icon name="search" />
                  <input ref={searchRef} id="q" type="search" value={filters.q} placeholder="搜索文明，中英文或拼音" autoComplete="off" onChange={(e) => changeFilters({ q: e.target.value })} />
                  <kbd aria-hidden="true">/</kbd>
                </div>
                <div className="civ-toolbar-primary">
                  <CopyPageLink label="复制筛选链接" className="civ-copy-filter" />
                  <CatalogFilterToggle
                    ref={toggleRef}
                    count={filterCount}
                    open={panel === 'filter'}
                    controls="filter-panel"
                    alwaysVisible
                    onClick={() => (panel === 'filter' ? closePanel() : openFilterPanel('toolbar'))}
                  />
                </div>
              </div>
              <div className="civ-quick" data-testid="civ-quick-filters">
                <div className="civ-quick-row" role="group" aria-labelledby="civ-quick-ty">
                  <span className="civ-quick-label" id="civ-quick-ty">文明类型</span>
                  <div className="civ-quick-chips">
                    <button type="button" className="civ-qchip" aria-pressed={!filters.ty} onClick={() => changeFilters({ ty: '' })}>不限</button>
                    {TYPE_OPTIONS.map((type) => (
                      <button key={type} type="button" className="civ-qchip" data-ty={type} aria-pressed={filters.ty === type} onClick={() => changeFilters({ ty: filters.ty === type ? '' : type })}>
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
                        const on = selected.has(token);
                        return (
                          <button key={token} type="button" className="civ-qchip is-req" aria-pressed={on} aria-label={`${on ? '移除' : '添加'}${requirementKindLabel(ref.kind)} ${entity.zh}`} onClick={() => toggleRequirement(ref)}>
                            {on && <Icon name="check" />}
                            <span>{entity.zh}</span>
                            <small>{requirementKindLabel(ref.kind)}</small>
                          </button>
                        );
                      })
                    ) : (
                      <span className="civ-quick-loading" role="status">正在加载单位与科技…</span>
                    )}
                    <button
                      type="button"
                      className="civ-qmore"
                      aria-controls="filter-panel"
                      onClick={() => {
                        focusOptionSearchRef.current = true;
                        if (panel === 'filter') document.querySelector<HTMLInputElement>('#option-search')?.focus();
                        else openFilterPanel('toolbar');
                      }}
                    >
                      <Icon name="search" />
                      <span>更多单位与科技</span>
                    </button>
                  </div>
                </div>
              </div>
              </>
            }
            resultBar={<CatalogResultBar count={resultCountContent} actions={<CatalogViewToggle value={view} onChange={setView} />} activeBar={activeFilterBar} />}
          />
        }
        mobileQuickBar={{
          current: 'civs',
          regionLabel: '快捷搜索与筛选文明',
          searchLabel: '快速搜索文明',
          searchPlaceholder: '搜索文明、英文或拼音',
          primaryInputId: 'q',
          query: filters.q,
          onQueryChange: (value) => changeFilters({ q: value }),
          activeFilterCount: filterCount,
          filterMode: 'drawer',
          onFilterTrigger: () => (panel === 'filter' ? closePanel() : openFilterPanel('sticky')),
          filterExpanded: panel === 'filter',
          filterControlsId: 'filter-panel',
          primaryFilterRef: toggleRef,
          onStickyFilterBtnNode: setStickyFilterBtnNode,
        }}
      />
      {result.blocked && (
        <div className="requirements-blocked" data-testid="requirements-blocked" role="alert">
          <strong>链接中的筛选条件无效</strong>
          <p>请移除上方无效项，或清空筛选后重新查询。</p>
        </div>
      )}
      <div className="civ-layout">
        <section className="civ-results ds-flex-1" aria-label="文明结果">
          {result.loading ? (
            <p className="note" data-testid="requirements-loading" role="status">正在核对科技树可用性，请稍候。</p>
          ) : result.blocked ? null : (
            <CivCatalogResults
              civs={result.civs}
              view={view}
              detailOpen={detailOpen}
              detailEn={detailEn}
              listReturnTargetEn={listReturnTargetEn}
              detailPath={(en) => browseDetailPath(en, filters, conditions)}
              onOpenDetail={openListDetail}
              onPreview={(en) => {
                setDetailEn(en);
                setPanel('detail');
              }}
              onReset={reset}
            />
          )}
          <p className="civ-hint">点击文明卡片直达完整资料，点击「速览」在当前页查看定位、独特单位与加成。</p>
        </section>
        <aside id="filter-panel" className="civ-panel ds-panel" hidden={panel !== 'filter'} aria-label="筛选文明">
          <div className="civ-panel-head ds-row-between">
            <h2>筛选文明</h2>
            <button ref={filterCloseRef} type="button" onClick={closePanel}>收起</button>
          </div>
          <div className="civ-field">
            <label className="civ-field-label" htmlFor="ty">文明类型</label>
            <select id="ty" value={filters.ty} onChange={(e) => changeFilters({ ty: e.target.value })}>
              <option value="">不限类型</option>
              {TYPE_OPTIONS.map((type) => <option key={type} value={type}>{TYPE_ZH[type]}</option>)}
            </select>
          </div>
          <div className="civ-field">
            <label className="civ-field-label" htmlFor="dlc">所属版本 / DLC</label>
            <select id="dlc" value={filters.dlc} onChange={(e) => changeFilters({ dlc: e.target.value })}>
              <option value="">不限版本 / DLC</option>
              {DLCS.map((dlc, index) => <option key={dlc.en} value={String(index)}>{dlc.zh}</option>)}
            </select>
            <p className="civ-help">按文明首发版本分类，不代表账号已拥有的内容。</p>
          </div>
          <div className="civ-field">
            <label className="civ-field-label" htmlFor="option-search">查找要添加的单位与科技</label>
            <input id="option-search" type="search" value={optionQuery} placeholder="搜索，如骑士" autoComplete="off" disabled={!context} onChange={(e) => setOptionQuery(e.target.value)} />
            <p className="civ-help">此处搜索词只查找候选，不是生效条件。勾选后立即更新结果。</p>
            {!context ? (
              <p className="civ-help" role="status">正在加载单位与科技…</p>
            ) : (
              <div className="civ-options">
                {options.map(({ ref, entity }) => {
                  const token = requirementToken(ref),
                    kind = requirementKindLabel(ref.kind),
                    on = selected.has(token);
                  return (
                    <label className="civ-option ds-row" key={token}>
                      <input type="checkbox" checked={on} aria-label={`${on ? '移除' : '添加'}${kind} ${entity.zh}`} onChange={() => toggleRequirement(ref)} />
                      <span>{entity.zh}</span>
                      <small>{kind}</small>
                    </label>
                  );
                })}
                {optionTrim && !options.length && <p className="civ-help">没有匹配的单位或科技</p>}
                {optionTrim && optionMatches.length > options.length && <p className="civ-help">继续输入可缩小候选范围</p>}
                {!optionTrim && <p className="civ-help">支持搜索 {context.units.length + context.techs.length} 项单位与科技</p>}
              </div>
            )}
          </div>
          <p className="civ-notice">按本项目现有科技树的可用性筛选，不自动补齐升级前置科技，也不代表实战强度。</p>
        </aside>
        <aside id="civ-preview" className="civ-panel civ-preview ds-panel" hidden={!detailOpen} aria-label="文明速览">
          {detailOpen && detail && (
            <>
              <div className="civ-panel-head ds-row-between">
                <h2>文明速览</h2>
                <button ref={detailCloseRef} type="button" onClick={closePanel}>关闭</button>
              </div>
              <div className="civ-preview-id ds-row">
                <span className="civ-preview-crest"><CivIcon c={detail} alt="" /></span>
                <div><h3>{detail.zh}</h3><small className="civ-en ds-muted-sm">{detail.en}</small></div>
              </div>
              <p className="civ-type">{detail.desc}</p>
              <h4>文明加成</h4>
              <ul>{detail.bon.map((line) => <li key={line}><NumWrappedText text={line} /></li>)}</ul>
              <h4>团队加成</h4>
              <p><NumWrappedText text={detail.tb} /></p>
              <h4>独特单位</h4>
              <p className="civ-uu"><UniqueUnitText label={uniqueUnitLabel(detail.uu)} /></p>
              <Link className="civ-open-detail" to={browseDetailPath(detail.en, filters, conditions)} onClick={(e) => openListDetail(detail.en, e)}>
                打开完整文明资料<Icon name="arrow-right" />
              </Link>
              <p className="civ-help">完整资料在本站打开，本页条件保留。</p>
            </>
          )}
        </aside>
      </div>
    </section>
  );
}
