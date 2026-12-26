import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  BONUS_INLINE_LIMIT,
  SEARCH_EXPAND_STEP,
  searchGrouped,
  type SearchExpandableGroupKey,
  type SearchGroup,
  type SearchGroupKey,
  type SearchItem,
} from '../../../domain/search';
import { PAGE_SEARCH_EXTRAS } from '../../../domain/searchSubTasks';
import { SEARCH_QUICK_SECTIONS, sectionOf } from '../../../shared/nav/sections';
import { usePaletteShell } from '../../../shared/search/CommandPaletteShell';
import { img } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { useScrollActiveOption } from '../../../shared/ui/PickerShell';
import { useSearchIndex } from '../hooks';

const KIND = { page: '页面', civ: '文明', unit: '单位', tech: '科技', building: '建筑', map: '地图', bonus: '加成' } as const;
const GROUP_LABEL: Record<SearchGroupKey, string> = {
  pages: '页面与工具',
  entities: '百科条目',
  bonuses: '文明与团队加成',
};

export interface CommandPaletteBodyProps {
  readonly query: string;
  readonly onQueryChange: (value: string) => void;
  readonly onNavigateSelect: (href: string) => void;
  readonly onCancelClose?: () => void;
}

const isComposing = (event: KeyboardEvent) => event.nativeEvent.isComposing || event.keyCode === 229;
const isExpandableGroup = (key: SearchGroupKey): key is SearchExpandableGroupKey => key !== 'bonuses';
const POINTER_LOCK_TOLERANCE_PX = 1;

interface ExpansionState {
  readonly query: string;
  readonly pages: number;
  readonly entities: number;
}

type PaletteNavEntry =
  | { readonly type: 'link'; readonly href: string; readonly idSuffix: 'quick' | 'result' | 'bonus-more' }
  | { readonly type: 'expand'; readonly groupKey: SearchExpandableGroupKey; readonly idSuffix: 'action' };

interface GroupLayout {
  readonly start: number;
  readonly actionIndex: number | null;
}

interface PaletteNavModel {
  readonly entries: PaletteNavEntry[];
  readonly layouts: GroupLayout[];
}

function NumUnit({ value }: { readonly value: number }) {
  return <span className="num nw">{value} 条</span>;
}

function expandCopy(group: Pick<SearchGroup, 'shown' | 'total'>, otherGroupLabel: string): { title: ReactNode; sub: ReactNode } {
  const remaining = group.total - group.shown;
  const regularHint = (
    <>
      共 <NumUnit value={group.total} />
      ，还剩 <NumUnit value={remaining} />
    </>
  );
  const largeHint = (
    <>
      还剩 <NumUnit value={remaining} />
      ，可继续输入缩小范围
    </>
  );
  if (group.shown === 0) {
    if (group.total <= SEARCH_EXPAND_STEP) {
      return {
        title: (
          <>
            展开全部 <NumUnit value={group.total} />
          </>
        ),
        sub: (
          <>
            前 <NumUnit value={SEARCH_EXPAND_STEP} />
            均为{otherGroupLabel}
          </>
        ),
      };
    }
    return {
      title: (
        <>
          展开前 <NumUnit value={SEARCH_EXPAND_STEP} />
        </>
      ),
      sub: group.total >= 100 ? largeHint : regularHint,
    };
  }
  if (remaining <= SEARCH_EXPAND_STEP) {
    return {
      title: (
        <>
          展开剩余 <NumUnit value={remaining} />
        </>
      ),
      sub: (
        <>
          已显示{' '}
          <span className="num nw">
            {group.shown} / {group.total} 条
          </span>
        </>
      ),
    };
  }
  return {
    title: (
      <>
        再展开 <NumUnit value={SEARCH_EXPAND_STEP} />
      </>
    ),
    sub: group.total >= 100 ? largeHint : regularHint,
  };
}

/** Ctrl/Cmd+K 全局命令面板子体；外壳与输入框由 Layout 唯一常驻持有。 */
export default function CommandPalette({ query, onNavigateSelect }: CommandPaletteBodyProps) {
  const shell = usePaletteShell();
  const trimmed = query.trim();
  const isEmptyQuery = !trimmed;
  const idx = useSearchIndex(trimmed.length > 0);
  const [selection, setSelection] = useState(() => ({ query, index: 0 }));
  const [expansionState, setExpansionState] = useState<ExpansionState>(() => ({ query, pages: 0, entities: 0 }));
  const [liveState, setLiveState] = useState(() => ({ query, text: '' }));
  const [queryEpoch, setQueryEpoch] = useState(query);
  const [failedMapImgs, setFailedMapImgs] = useState<Record<string, true>>({});
  const listRef = useRef<HTMLUListElement>(null);
  const pointerRef = useRef({ x: -1, y: -1, locked: false });
  const pointerTypeRef = useRef<string | null>(null);
  const pendingScrollRef = useRef<{ query: string; index: number } | null>(null);
  const listId = useId();

  if (queryEpoch !== query) {
    setQueryEpoch(query);
    setSelection({ query, index: 0 });
    setExpansionState({ query, pages: 0, entities: 0 });
    setLiveState({ query, text: '' });
  }

  const entitiesReady = isEmptyQuery || idx.ready;
  const sel = selection.query === query ? selection.index : 0;
  const expansionPages = expansionState.query === query ? expansionState.pages : 0;
  const expansionEntities = expansionState.query === query ? expansionState.entities : 0;
  const grouped = useMemo(
    () =>
      !isEmptyQuery && idx.ready
        ? searchGrouped([...idx.items], query, 30, BONUS_INLINE_LIMIT, { pages: expansionPages, entities: expansionEntities })
        : { groups: [], bonusMore: null },
    [isEmptyQuery, idx.items, idx.ready, query, expansionPages, expansionEntities],
  );
  const flatItems: SearchItem[] = useMemo(() => grouped.groups.flatMap((g) => g.items), [grouped.groups]);
  const navModel = useMemo<PaletteNavModel>(() => {
    if (isEmptyQuery) {
      return {
        entries: SEARCH_QUICK_SECTIONS.map((s) => ({ type: 'link', href: s.path, idSuffix: 'quick' })),
        layouts: [],
      };
    }
    if (!entitiesReady) return { entries: [], layouts: [] };
    const entries: PaletteNavEntry[] = [];
    const layouts: GroupLayout[] = [];
    for (const group of grouped.groups) {
      const start = entries.length;
      for (const item of group.items) entries.push({ type: 'link', href: item.href, idSuffix: 'result' });
      let actionIndex: number | null = null;
      if (isExpandableGroup(group.key) && group.shown < group.total) {
        actionIndex = entries.length;
        entries.push({ type: 'expand', groupKey: group.key, idSuffix: 'action' });
      }
      layouts.push({ start, actionIndex });
    }
    if (grouped.bonusMore) entries.push({ type: 'link', href: grouped.bonusMore.href, idSuffix: 'bonus-more' });
    return { entries, layouts };
  }, [entitiesReady, grouped, isEmptyQuery]);
  const navEntries = navModel.entries;
  const hasResults = grouped.groups.length > 0;
  const optionCount = navEntries.length;
  const safeSel = optionCount > 0 ? Math.min(sel, optionCount - 1) : -1;
  const showList = (isEmptyQuery || hasResults) && entitiesReady && !idx.error;
  const activeEntry = safeSel >= 0 ? navEntries[safeSel] : undefined;
  const activeOptionId = showList && activeEntry ? `${listId}-option-${safeSel}-${activeEntry.idSuffix}` : undefined;
  const liveText = liveState.query === query ? liveState.text : '';

  useScrollActiveOption(true, listRef, safeSel, optionCount);
  useEffect(() => {
    if (safeSel === 0 && listRef.current && listRef.current.scrollTop > 0) listRef.current.scrollTop = 0;
  }, [safeSel, query]);

  useEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending || pending.query !== query) return;
    pendingScrollRef.current = null;
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>(`[data-idx="${pending.index}"]`);
    if (!list || !item) return;
    const listRect = list.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (listRect.height <= 0 || itemRect.height <= 0) return;
    const relativeTop = itemRect.top - listRect.top;
    const fullyVisible = itemRect.top >= listRect.top && itemRect.bottom <= listRect.bottom;
    if (fullyVisible && relativeTop <= listRect.height * 0.5) return;
    const itemDocumentTop = list.scrollTop + relativeTop;
    const desired = itemDocumentTop - listRect.height * 0.38;
    const minForItem = itemDocumentTop + itemRect.height - listRect.height;
    const maxForItem = itemDocumentTop;
    const maxScroll = Math.max(0, list.scrollHeight - list.clientHeight);
    let next = Math.min(Math.max(desired, minForItem), maxForItem);
    next = Math.min(Math.max(next, 0), maxScroll);
    if (Math.abs(next - list.scrollTop) > 0.5) list.scrollTop = next;
  }, [navModel, query]);

  const activate = useCallback(
    (i: number) => {
      const entry = navEntries[i];
      if (!entry) return;
      if (entry.type === 'link') {
        onNavigateSelect(entry.href);
        return;
      }
      const group = grouped.groups.find((g) => g.key === entry.groupKey);
      if (!group) return;
      const remaining = group.total - group.shown;
      const batch = Math.min(SEARCH_EXPAND_STEP, remaining);
      if (batch <= 0) return;
      const nextShown = group.shown + batch;
      const label = GROUP_LABEL[entry.groupKey];
      const text =
        group.shown === 0 && nextShown === group.total
          ? `${label}本次已展开全部 ${group.total} 条。`
          : nextShown === group.total
            ? `${label}本次展开 ${batch} 条，已显示全部 ${group.total} 条。`
            : `${label}本次展开 ${batch} 条，已显示 ${nextShown} 条，共 ${group.total} 条。`;
      pointerRef.current.locked = true;
      pendingScrollRef.current = { query, index: i };
      setSelection({ query, index: i });
      setLiveState({ query, text });
      setExpansionState((current) => {
        const base = current.query === query ? current : { pages: 0, entities: 0 };
        return {
          query,
          pages: entry.groupKey === 'pages' ? base.pages + batch : base.pages,
          entities: entry.groupKey === 'entities' ? base.entities + batch : base.entities,
        };
      });
    },
    [grouped.groups, navEntries, onNavigateSelect, query],
  );

  const handleBodyKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (isComposing(event)) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        pointerRef.current.locked = true;
        if (optionCount > 0)
          setSelection((current) => {
            const base = current.query === query ? current.index : 0;
            return { query, index: Math.max(0, Math.min(optionCount - 1, base + 1)) };
          });
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        pointerRef.current.locked = true;
        if (optionCount > 0)
          setSelection((current) => {
            const base = current.query === query ? current.index : 0;
            return { query, index: Math.max(0, base - 1) };
          });
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (safeSel >= 0) activate(safeSel);
      }
    },
    [activate, optionCount, safeSel, query],
  );

  const comboboxAria = useMemo(
    () => ({
      listId: showList ? listId : undefined,
      expanded: showList && optionCount > 0,
      activeOptionId,
    }),
    [activeOptionId, listId, optionCount, showList],
  );

  useLayoutEffect(() => {
    shell.registerBody({ comboboxAria, onKeyDown: handleBodyKeyDown });
    return () => shell.registerBody(null);
  }, [comboboxAria, handleBodyKeyDown, shell]);

  const handleOptionHover = (optionIdx: number, e: ReactMouseEvent<HTMLLIElement>) => {
    const p = pointerRef.current;
    if (p.locked) {
      if (p.x < 0) {
        p.x = e.clientX;
        p.y = e.clientY;
        return;
      }
      if (Math.abs(p.x - e.clientX) <= POINTER_LOCK_TOLERANCE_PX && Math.abs(p.y - e.clientY) <= POINTER_LOCK_TOLERANCE_PX) return;
      p.locked = false;
    }
    p.x = e.clientX;
    p.y = e.clientY;
    setSelection({ query, index: optionIdx });
  };
  const handleActionPointerDown = (event: ReactPointerEvent<HTMLLIElement>) => {
    pointerTypeRef.current = event.pointerType;
    pointerRef.current.x = event.clientX;
    pointerRef.current.y = event.clientY;
  };
  const handleActionMouseDown = (event: ReactMouseEvent<HTMLLIElement>) => {
    if (event.button !== 0 || pointerTypeRef.current === 'touch' || pointerTypeRef.current === 'pen') return;
    event.preventDefault();
    shell.inputRef.current?.focus({ preventScroll: true });
  };
  const optionDomId = (index: number) => `${listId}-option-${index}-${navEntries[index]?.idSuffix ?? 'result'}`;
  const enterVerb = activeEntry?.type === 'expand' ? '展开' : '打开';

  return (
    <>
      {!isEmptyQuery && idx.loading && (
        <p className="cmdk-status" role="status">
          正在加载百科资料…
        </p>
      )}
      {!isEmptyQuery && idx.error && (
        <div className="cmdk-error" role="alert">
          <Icon name="triangle-alert" className="cmdk-error-ic" />
          <p>搜索资料加载失败。请检查网络后重试。</p>
          <button
            type="button"
            className="cmdk-retry"
            onClick={() => {
              idx.retry();
              shell.focusInput();
            }}
          >
            <Icon name="refresh-cw" /> 重试加载
          </button>
        </div>
      )}
      {showList && (
        <ul ref={listRef} id={listId} className="cmdk-list" role="listbox" aria-label="搜索结果">
          {isEmptyQuery ? (
            <>
              <li className="cmdk-sec" role="presentation">
                <span>常用工具直达</span>
              </li>
              {SEARCH_QUICK_SECTIONS.map((s, i) => (
                <li
                  key={`quick-${s.key}`}
                  id={optionDomId(i)}
                  data-idx={i}
                  role="option"
                  aria-selected={i === safeSel}
                  className={i === safeSel ? 'on' : undefined}
                  onMouseMove={(e) => handleOptionHover(i, e)}
                  onClick={() => activate(i)}
                >
                  <span className="cmdk-ph">
                    <Icon name={s.icon} />
                  </span>
                  <span className="cmdk-t">
                    <b>{s.label}</b> <small>{s.en}</small>
                    <br />
                    <small className="note">{PAGE_SEARCH_EXTRAS[s.key]?.sub ?? s.searchSub ?? s.desc}</small>
                  </span>
                  <span className="tag">{s.lane === 'wiki' ? '百科' : '工具'}</span>
                  {i === safeSel && <Icon name="enter" />}
                </li>
              ))}
            </>
          ) : (
            grouped.groups.map((group, gi) => {
              const layout = navModel.layouts[gi];
              const actionIndex = layout?.actionIndex ?? null;
              const otherGroupLabel = group.key === 'pages' ? GROUP_LABEL.entities : GROUP_LABEL.pages;
              const copy = actionIndex !== null && isExpandableGroup(group.key) ? expandCopy(group, otherGroupLabel) : null;
              return (
                <Fragment key={group.key}>
                  <li className="cmdk-sec" role="presentation" data-group={group.key}>
                    <span>{GROUP_LABEL[group.key]}</span>
                    <span className="num nw">{group.shown < group.total ? `已显示 ${group.shown} / ${group.total} 条` : `${group.total} 条`}</span>
                  </li>
                  {group.items.map((r, ii) => {
                    const optionIdx = (layout?.start ?? 0) + ii;
                    const isBonus = r.kind === 'bonus';
                    const pageIcon = r.kind === 'page' ? sectionOf(r.href.split(/[?#]/)[0] ?? r.href)?.icon : undefined;
                    return (
                      <li
                        key={r.kind + r.id}
                        id={optionDomId(optionIdx)}
                        data-idx={optionIdx}
                        role="option"
                        aria-selected={optionIdx === safeSel}
                        className={optionIdx === safeSel ? 'on' : undefined}
                        onMouseMove={(e) => handleOptionHover(optionIdx, e)}
                        onClick={() => activate(optionIdx)}
                      >
                        {r.img && !(r.kind === 'map' && failedMapImgs[r.img]) ? (
                          <img
                            className={r.kind === 'map' ? 'cmdk-map-img' : undefined}
                            src={img(r.img)}
                            alt=""
                            onError={r.kind === 'map' ? () => setFailedMapImgs((prev) => (prev[r.img!] ? prev : { ...prev, [r.img!]: true })) : undefined}
                          />
                        ) : (
                          <span className="cmdk-ph" aria-hidden="true">
                            <Icon name={r.kind === 'map' ? 'map' : (pageIcon ?? 'arrow-right')} />
                          </span>
                        )}
                        {isBonus ? (
                          <span className="cmdk-t cmdk-t-bonus">
                            <b className="cmdk-bonus-zh" title={r.zh}>
                              {r.zh}
                            </b>
                            <small className="note cmdk-bonus-sub">{r.sub}</small>
                          </span>
                        ) : (
                          <span className="cmdk-t">
                            <b>{r.zh}</b>
                            {r.civNote && flatItems.some((o) => o !== r && o.kind === 'unit' && o.zh === r.zh) && (
                              <span className="civnote">{r.civNote}</span>
                            )}{' '}
                            <small className={r.disambiguateEn ? 'cmdk-disambig' : undefined} lang={r.kind === 'map' ? 'en' : undefined}>
                              {r.en}
                            </small>
                            <br />
                            <small className="note">{r.sub}</small>
                          </span>
                        )}
                        <span className="tag">{r.badge ?? KIND[r.kind]}</span>
                        {optionIdx === safeSel && <Icon name="enter" />}
                      </li>
                    );
                  })}
                  {copy && actionIndex !== null && isExpandableGroup(group.key) && (
                    <li
                      key={`${group.key}-more`}
                      id={optionDomId(actionIndex)}
                      data-idx={actionIndex}
                      data-cmdk-action={`${group.key}-more`}
                      role="option"
                      aria-selected={actionIndex === safeSel}
                      className={actionIndex === safeSel ? 'cmdk-expand on' : 'cmdk-expand'}
                      onMouseMove={(e) => handleOptionHover(actionIndex, e)}
                      onPointerDown={handleActionPointerDown}
                      onMouseDown={handleActionMouseDown}
                      onClick={() => activate(actionIndex)}
                    >
                      <span className="cmdk-ph cmdk-expand-ic" aria-hidden="true">
                        <Icon name="chevron-down" />
                      </span>
                      <span className="cmdk-t cmdk-expand-t">
                        <b className="cmdk-expand-title">{copy.title}</b>
                        <small className="note cmdk-expand-sub">{copy.sub}</small>
                      </span>
                      <span className="tag cmdk-expand-tag">{GROUP_LABEL[group.key]}</span>
                      {actionIndex === safeSel && <Icon name="enter" />}
                    </li>
                  )}
                  {group.key === 'bonuses' && grouped.bonusMore && (
                    <li
                      key="bonus-more"
                      id={optionDomId(navEntries.length - 1)}
                      data-idx={navEntries.length - 1}
                      data-cmdk-action="bonus-more"
                      role="option"
                      aria-selected={navEntries.length - 1 === safeSel}
                      className={navEntries.length - 1 === safeSel ? 'cmdk-more on' : 'cmdk-more'}
                      onMouseMove={(e) => handleOptionHover(navEntries.length - 1, e)}
                      onClick={() => activate(navEntries.length - 1)}
                    >
                      <span className="cmdk-ph cmdk-more-ic">
                        <Icon name="arrow-right" />
                      </span>
                      <span className="cmdk-t cmdk-t-bonus">
                        <b className="cmdk-more-title">
                          {grouped.bonusMore.queryFiltered ? (
                            <>
                              查看全部 <span className="num nw">{grouped.bonusMore.total} 条</span>相关加成
                            </>
                          ) : (
                            '前往文明加成页浏览全部加成'
                          )}
                        </b>
                        <small className="note cmdk-more-sub">
                          {grouped.bonusMore.queryFiltered ? (
                            grouped.bonusMore.shown > 0 ? (
                              `前往文明加成页按「${grouped.bonusMore.query}」筛选`
                            ) : (
                              <>
                                前 <span className="num nw">30 条</span>结果已满 · 前往文明加成页按「{grouped.bonusMore.query}」筛选
                              </>
                            )
                          ) : (
                            <>
                              当前为拼音匹配（命中 <span className="num nw">{grouped.bonusMore.total} 条</span>）· 专页支持中英文与文明名筛选
                            </>
                          )}
                        </small>
                      </span>
                      <span className="tag">文明加成</span>
                      {navEntries.length - 1 === safeSel && <Icon name="enter" />}
                    </li>
                  )}
                </Fragment>
              );
            })
          )}
        </ul>
      )}
      {trimmed && entitiesReady && !hasResults && !idx.error && (
        <p className="cmdk-empty" role="status">
          无匹配结果
        </p>
      )}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveText}
      </div>
      <div className="cmdk-foot">
        <span>输入中文、英文或拼音实时搜索全站</span>
        <span className="cmdk-foot-keys">
          <Icon name="arrow-up-down" />
          选择 · <kbd>Enter</kbd> {enterVerb} · <kbd>Esc</kbd> 关闭
        </span>
      </div>
    </>
  );
}
