import { Fragment, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { search } from '../../../domain/search';
import { SEARCH_QUICK_SECTIONS, sectionOf } from '../../../shared/nav/sections';
import { CommandPaletteShell } from '../../../shared/search/CommandPaletteShell';
import { img } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { useSearchIndex } from '../hooks';

const KIND = { page: '页面', build: '开局', civ: '文明', unit: '单位', tech: '科技', building: '建筑', bonus: '加成' } as const;

/** Ctrl/Cmd+K 全局命令面板 */
export default function CommandPalette({ open, onClose, initialQuery }: { open: boolean; onClose: () => void; initialQuery?: string }) {
  const idx = useSearchIndex();
  const [q, setQ] = useState(initialQuery ?? '');
  const [sel, setSel] = useState(0);
  const listId = useId();
  const nav = useNavigate();
  if (!open) return null;
  const trimmed = q.trim();
  const isEmptyQuery = !trimmed;
  const res = isEmptyQuery ? [] : search(idx, q);
  const optionCount = isEmptyQuery ? SEARCH_QUICK_SECTIONS.length : res.length;
  const activeOptionId = sel >= 0 && sel < optionCount ? `${listId}-option-${sel}` : undefined;
  const go = (i: number) => {
    const href = isEmptyQuery ? SEARCH_QUICK_SECTIONS[i]?.path : res[i]?.href;
    if (href) {
      nav(href);
      onClose();
    }
  };
  return (
    <CommandPaletteShell
      onClose={onClose}
      inputProps={{
        role: 'combobox',
        'aria-autocomplete': 'list',
        'aria-controls': listId,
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
            if (optionCount > 0) setSel((s) => Math.max(0, Math.min(optionCount - 1, s + 1)));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (optionCount > 0) setSel((s) => Math.max(0, s - 1));
          } else if (e.key === 'Enter') go(sel);
        },
      }}
    >
      {(isEmptyQuery || res.length > 0) && (
        <ul id={listId} className="cmdk-list" role="listbox" aria-label="搜索结果">
          {isEmptyQuery ? (
            <>
              <li className="cmdk-sec" role="presentation">常用工具直达</li>
              {SEARCH_QUICK_SECTIONS.map((s, i) => (
                <li
                  key={`quick-${s.key}`}
                  id={`${listId}-option-${i}`}
                  role="option"
                  aria-selected={i === sel}
                  className={i === sel ? 'on' : undefined}
                  onMouseEnter={() => setSel(i)}
                  onClick={() => go(i)}
                >
                  <span className="cmdk-ph"><Icon name={s.icon} /></span>
                  <span className="cmdk-t">
                    <b>{s.label}</b> <small>{s.en}</small><br /><small className="note">{s.searchSub ?? s.desc}</small>
                  </span>
                  <span className="tag">{s.lane === 'wiki' ? '百科' : '工具'}</span>
                  {i === sel && <Icon name="enter" />}
                </li>
              ))}
            </>
          ) : (
            res.map((r, i) => {
              const pageIcon = r.kind === 'page' ? sectionOf(r.href.split(/[?#]/)[0] ?? r.href)?.icon : undefined;
              const groupOf = (kind: string) => (kind === 'page' || kind === 'build' ? '页面与工具' : '资料条目');
              const group = groupOf(r.kind);
              const prevGroup = i > 0 ? groupOf(res[i - 1]!.kind) : undefined;
              return (
                <Fragment key={r.kind + r.id}>
                  {group !== prevGroup && <li className="cmdk-sec" role="presentation">{group}</li>}
                  <li
                    id={`${listId}-option-${i}`}
                    role="option"
                    aria-selected={i === sel}
                    className={i === sel ? 'on' : undefined}
                    onMouseEnter={() => setSel(i)}
                    onClick={() => go(i)}
                  >
                    {r.img ? <img src={img(r.img)} alt="" /> : <span className="cmdk-ph"><Icon name={pageIcon ?? 'arrow-right'} /></span>}
                    <span className="cmdk-t">
                      <b>{r.zh}</b>
                      {r.civNote && res.some((o) => o !== r && o.kind === 'unit' && o.zh === r.zh) && <span className="civnote">{r.civNote}</span>}{' '}
                      <small>{r.en}</small><br /><small className="note">{r.sub}</small>
                    </span>
                    <span className="tag">{r.badge ?? KIND[r.kind]}</span>
                    {i === sel && <Icon name="enter" />}
                  </li>
                </Fragment>
              );
            })
          )}
        </ul>
      )}
      {trimmed && !res.length && <p className="cmdk-empty" role="status">无匹配结果</p>}
      <div className="cmdk-foot">
        <span>输入中文、英文或拼音实时搜索全站</span>
        <span className="cmdk-foot-keys"><Icon name="arrow-up-down" />选择 · <kbd>Enter</kbd> 打开 · <kbd>Esc</kbd> 关闭</span>
      </div>
    </CommandPaletteShell>
  );
}
