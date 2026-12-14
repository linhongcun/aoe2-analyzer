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
} from 'react';
import { searchGrouped, type SearchGroupKey, type SearchItem } from '../../../domain/search';
import { SEARCH_QUICK_SECTIONS, sectionOf } from '../../../shared/nav/sections';
import { usePaletteShell } from '../../../shared/search/CommandPaletteShell';
import { img } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { useScrollActiveOption } from '../../../shared/ui/PickerShell';
import { useSearchIndex } from '../hooks';

const KIND = { page: '页面', civ: '文明', unit: '单位', tech: '科技', building: '建筑', bonus: '加成' } as const;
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

/** Ctrl/Cmd+K 全局命令面板子体；外壳与输入框由 Layout 唯一常驻持有。 */
export default function CommandPalette({ query, onNavigateSelect }: CommandPaletteBodyProps) {
  const shell = usePaletteShell();
  const trimmed = query.trim();
  const isEmptyQuery = !trimmed;
  const idx = useSearchIndex(trimmed.length > 0);
  const [selection, setSelection] = useState(() => ({ query, index: 0 }));
  const listRef = useRef<HTMLUListElement>(null);
  const pointerRef = useRef({ x: -1, y: -1, locked: false });
  const listId = useId();

  const entitiesReady = isEmptyQuery || idx.ready;
  const sel = selection.query === query ? selection.index : 0;
  const grouped = useMemo(
    () => (!isEmptyQuery && idx.ready ? searchGrouped([...idx.items], query) : { groups: [], bonusMore: null }),
    [isEmptyQuery, idx.items, idx.ready, query],
  );
  const flatItems: SearchItem[] = useMemo(() => grouped.groups.flatMap((g) => g.items), [grouped.groups]);
  const navTargets: string[] = useMemo(
    () =>
      isEmptyQuery
        ? SEARCH_QUICK_SECTIONS.map((s) => s.path)
        : entitiesReady
          ? [...flatItems.map((r) => r.href), ...(grouped.bonusMore ? [grouped.bonusMore.href] : [])]
          : [],
    [entitiesReady, flatItems, grouped.bonusMore, isEmptyQuery],
  );
  const hasResults = grouped.groups.length > 0;
  const optionCount = navTargets.length;
  const safeSel = optionCount > 0 ? Math.min(sel, optionCount - 1) : -1;
  const showList = (isEmptyQuery || hasResults) && entitiesReady && !idx.error;
  const activeOptionId = showList && safeSel >= 0 && safeSel < optionCount ? `${listId}-option-${safeSel}` : undefined;

  useScrollActiveOption(true, listRef, safeSel, optionCount);
  useEffect(() => {
    if (safeSel === 0 && listRef.current && listRef.current.scrollTop > 0) listRef.current.scrollTop = 0;
  }, [safeSel, trimmed]);

  const go = useCallback(
    (i: number) => {
      const href = navTargets[i];
      if (href) onNavigateSelect(href);
    },
    [navTargets, onNavigateSelect],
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
        if (safeSel >= 0) go(safeSel);
      }
    },
    [go, optionCount, safeSel, query],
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
      if (p.x === e.clientX && p.y === e.clientY) return;
      p.locked = false;
    }
    p.x = e.clientX;
    p.y = e.clientY;
    setSelection({ query, index: optionIdx });
  };
  const groupStarts: number[] = [];
  let offset = 0;
  for (const g of grouped.groups) {
    groupStarts.push(offset);
    offset += g.items.length;
  }
  const bonusMoreIdx = offset;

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
                  id={`${listId}-option-${i}`}
                  data-idx={i}
                  role="option"
                  aria-selected={i === safeSel}
                  className={i === safeSel ? 'on' : undefined}
                  onMouseMove={(e) => handleOptionHover(i, e)}
                  onClick={() => go(i)}
                >
                  <span className="cmdk-ph">
                    <Icon name={s.icon} />
                  </span>
                  <span className="cmdk-t">
                    <b>{s.label}</b> <small>{s.en}</small>
                    <br />
                    <small className="note">{s.searchSub ?? s.desc}</small>
                  </span>
                  <span className="tag">{s.lane === 'wiki' ? '百科' : '工具'}</span>
                  {i === safeSel && <Icon name="enter" />}
                </li>
              ))}
            </>
          ) : (
            grouped.groups.map((group, gi) => (
              <Fragment key={group.key}>
                <li className="cmdk-sec" role="presentation" data-group={group.key}>
                  <span>{GROUP_LABEL[group.key]}</span>
                  <span className="num nw">{group.shown < group.total ? `已显示 ${group.shown} / ${group.total} 条` : `${group.total} 条`}</span>
                </li>
                {group.items.map((r, ii) => {
                  const optionIdx = groupStarts[gi]! + ii;
                  const isBonus = r.kind === 'bonus';
                  const pageIcon = r.kind === 'page' ? sectionOf(r.href.split(/[?#]/)[0] ?? r.href)?.icon : undefined;
                  return (
                    <li
                      key={r.kind + r.id}
                      id={`${listId}-option-${optionIdx}`}
                      data-idx={optionIdx}
                      role="option"
                      aria-selected={optionIdx === safeSel}
                      className={optionIdx === safeSel ? 'on' : undefined}
                      onMouseMove={(e) => handleOptionHover(optionIdx, e)}
                      onClick={() => go(optionIdx)}
                    >
                      {r.img ? (
                        <img src={img(r.img)} alt="" />
                      ) : (
                        <span className="cmdk-ph">
                          <Icon name={pageIcon ?? 'arrow-right'} />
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
                          <small>{r.en}</small>
                          <br />
                          <small className="note">{r.sub}</small>
                        </span>
                      )}
                      <span className="tag">{r.badge ?? KIND[r.kind]}</span>
                      {optionIdx === safeSel && <Icon name="enter" />}
                    </li>
                  );
                })}
                {group.key === 'bonuses' && grouped.bonusMore && (
                  <li
                    key="bonus-more"
                    id={`${listId}-option-${bonusMoreIdx}`}
                    data-idx={bonusMoreIdx}
                    data-cmdk-action="bonus-more"
                    role="option"
                    aria-selected={bonusMoreIdx === safeSel}
                    className={bonusMoreIdx === safeSel ? 'cmdk-more on' : 'cmdk-more'}
                    onMouseMove={(e) => handleOptionHover(bonusMoreIdx, e)}
                    onClick={() => go(bonusMoreIdx)}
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
                    {bonusMoreIdx === safeSel && <Icon name="enter" />}
                  </li>
                )}
              </Fragment>
            ))
          )}
        </ul>
      )}
      {trimmed && entitiesReady && !hasResults && !idx.error && (
        <p className="cmdk-empty" role="status">
          无匹配结果
        </p>
      )}
      <div className="cmdk-foot">
        <span>输入中文、英文或拼音实时搜索全站</span>
        <span className="cmdk-foot-keys">
          <Icon name="arrow-up-down" />
          选择 · <kbd>Enter</kbd> 打开 · <kbd>Esc</kbd> 关闭
        </span>
      </div>
    </>
  );
}
