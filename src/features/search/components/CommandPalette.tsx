import { Fragment, useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { searchGrouped, type SearchGroupKey, type SearchItem } from '../../../domain/search';
import { SEARCH_QUICK_SECTIONS, sectionOf } from '../../../shared/nav/sections';
import { CommandPaletteShell } from '../../../shared/search/CommandPaletteShell';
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

/** Ctrl/Cmd+K 全局命令面板 */
export default function CommandPalette({ open, onClose, initialQuery }: { open: boolean; onClose: () => void; initialQuery?: string }) {
  const idx = useSearchIndex();
  const [q, setQ] = useState(initialQuery ?? '');
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const pointerRef = useRef({ x: -1, y: -1, locked: false });
  const listId = useId();
  const nav = useNavigate();

  const trimmed = q.trim();
  const isEmptyQuery = !trimmed;
  const grouped = open && !isEmptyQuery ? searchGrouped(idx, q) : { groups: [], bonusMore: null };
  const flatItems: SearchItem[] = grouped.groups.flatMap((g) => g.items);
  const navTargets: string[] = isEmptyQuery
    ? SEARCH_QUICK_SECTIONS.map((s) => s.path)
    : [...flatItems.map((r) => r.href), ...(grouped.bonusMore ? [grouped.bonusMore.href] : [])];
  const hasResults = grouped.groups.length > 0;
  const optionCount = navTargets.length;
  const safeSel = optionCount > 0 ? Math.min(sel, optionCount - 1) : -1;

  useScrollActiveOption(open, listRef, safeSel, optionCount);
  useEffect(() => {
    if (open && safeSel === 0 && listRef.current && listRef.current.scrollTop > 0) {
      listRef.current.scrollTop = 0;
    }
  }, [open, safeSel, trimmed]);

  if (!open) return null;

  const activeOptionId = safeSel >= 0 && safeSel < optionCount ? `${listId}-option-${safeSel}` : undefined;
  const go = (i: number) => {
    const href = navTargets[i];
    if (href) {
      nav(href);
      onClose();
    }
  };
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
    setSel(optionIdx);
  };
  const groupStarts: number[] = [];
  let offset = 0;
  for (const g of grouped.groups) {
    groupStarts.push(offset);
    offset += g.items.length;
  }
  const bonusMoreIdx = offset;

  return (
    <CommandPaletteShell
      onClose={onClose}
      onClear={() => {
        setQ('');
        setSel(0);
      }}
      inputProps={{
        role: 'combobox',
        'aria-autocomplete': 'list',
        'aria-controls': isEmptyQuery || hasResults ? listId : undefined,
        'aria-expanded': optionCount > 0,
        'aria-activedescendant': activeOptionId,
        value: q,
        onChange: (e) => {
          setQ(e.target.value);
          setSel(0);
        },
        onKeyDown: (e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            pointerRef.current.locked = true;
            if (optionCount > 0) setSel((s) => Math.max(0, Math.min(optionCount - 1, s + 1)));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            pointerRef.current.locked = true;
            if (optionCount > 0) setSel((s) => Math.max(0, s - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (safeSel >= 0) go(safeSel);
          }
        },
      }}
    >
      {(isEmptyQuery || hasResults) && (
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
                  <span className="cmdk-ph"><Icon name={s.icon} /></span>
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
                  <span className="num nw">
                    {group.shown < group.total ? `已显示 ${group.shown} / ${group.total} 条` : `${group.total} 条`}
                  </span>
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
                      {r.img ? <img src={img(r.img)} alt="" /> : <span className="cmdk-ph"><Icon name={pageIcon ?? 'arrow-right'} /></span>}
                      {isBonus ? (
                        <span className="cmdk-t cmdk-t-bonus">
                          <b className="cmdk-bonus-zh" title={r.zh}>{r.zh}</b>
                          <small className="note cmdk-bonus-sub">{r.sub}</small>
                        </span>
                      ) : (
                        <span className="cmdk-t">
                          <b>{r.zh}</b>
                          {r.civNote && flatItems.some((o) => o !== r && o.kind === 'unit' && o.zh === r.zh) && <span className="civnote">{r.civNote}</span>}{' '}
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
                    <span className="cmdk-ph cmdk-more-ic"><Icon name="arrow-right" /></span>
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
      {trimmed && !hasResults && <p className="cmdk-empty" role="status">无匹配结果</p>}
      <div className="cmdk-foot">
        <span>输入中文、英文或拼音实时搜索全站</span>
        <span className="cmdk-foot-keys"><Icon name="arrow-up-down" />选择 · <kbd>Enter</kbd> 打开 · <kbd>Esc</kbd> 关闭</span>
      </div>
    </CommandPaletteShell>
  );
}
