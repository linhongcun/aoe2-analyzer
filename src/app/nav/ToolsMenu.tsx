import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '../../shared/ui/Icon';
import { NavItem } from './NavItem';
import { TOOL_GROUPS, WIKI, WIKI_NAV_KEYS } from '../../shared/nav/sections';

/** 当前页所在工具组：先剔除顶栏与抽屉「百科」已列出的项，避免百科页误展「资料」组。 */
function currentGroupKey(path: string) {
  return TOOL_GROUPS.find((group) => group.sections.some((s) => !WIKI_NAV_KEYS.has(s.key) && s.match.test(path)))?.key ?? null;
}
function toolsPath(path: string) {
  return !WIKI.some((s) => !s.hideNav && s.match.test(path)) && currentGroupKey(path) !== null;
}
export function ToolsMenu({ path, drawerOpen = false }: { path: string; drawerOpen?: boolean }) {
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = !drawerOpen && openAt === path;
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const on = toolsPath(path);
  const groupKey = currentGroupKey(path);
  const visibleItems = () =>
    [...(panel.current?.querySelectorAll<HTMLElement>('a[href], summary') ?? [])].filter(
      (item) => item.getClientRects().length > 0 && !item.closest('details:not([open]) > :not(summary)'),
    );
  useEffect(() => {
    if (drawerOpen || !open) return;
    const down = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpenAt(null);
    };
    document.addEventListener('pointerdown', down);
    return () => document.removeEventListener('pointerdown', down);
  }, [drawerOpen, open]);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = visibleItems();
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (event.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (index + items.length - 1) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    items[next]?.focus();
  };
  if (drawerOpen) {
    return (
      <div className="tools" ref={ref}>
        <div ref={panel} id="tools-menu" className="tools-panel" onKeyDown={move}>
          {TOOL_GROUPS.map((group) => {
            const sections = group.sections.filter((s) => !WIKI_NAV_KEYS.has(s.key));
            return (
              <details key={group.key} className="tools-group" open={group.key === groupKey}>
                <summary className="tools-group-title" id={`tools-${group.key}`}>
                  {group.title}
                  <Icon name="chevron-down" />
                </summary>
                {sections.map((s) => (
                  <NavItem key={s.key} s={s} path={path} />
                ))}
              </details>
            );
          })}
        </div>
      </div>
    );
  }
  return (
    <div
      className="tools"
      ref={ref}
      onBlur={(event) => {
        const target = event.relatedTarget as Node | null;
        if (event.currentTarget.contains(target)) return;
        setOpenAt(null);
      }}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setOpenAt(null);
          trigger.current?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        className={`nitem${on ? ' on' : ''}`}
        aria-expanded={open}
        aria-controls="tools-menu"
        onClick={() => setOpenAt(open ? null : path)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpenAt(path);
            const last = event.key === 'ArrowUp';
            requestAnimationFrame(() => {
              const items = visibleItems();
              items[last ? items.length - 1 : 0]?.focus();
            });
          }
        }}
      >
        工具
        <Icon name="chevron-down" />
      </button>
      <div
        ref={panel}
        id="tools-menu"
        className="tools-panel"
        hidden={!open}
        onKeyDown={move}
        onClick={(event) => {
          if ((event.target as Element).closest('a[href]')) {
            setOpenAt(null);
            trigger.current?.focus();
          }
        }}
      >
        {TOOL_GROUPS.map((group) => {
          const sections = group.sections.filter((s) => !WIKI_NAV_KEYS.has(s.key));
          return (
            <section key={group.key} className="tools-group" aria-labelledby={`tools-${group.key}`}>
              <p className="tools-group-title" id={`tools-${group.key}`}>
                {group.title}
              </p>
              <p>{group.desc}</p>
              {sections.map((s) => (
                <NavItem key={s.key} s={s} path={path} />
              ))}
            </section>
          );
        })}
        <div className="tools-footer">
          <span>顶栏已提供「文明 / 单位 / 建筑 / 科技 / 地图 / 更新历史」，此处不再重复</span>
          <span className="tools-footer-hint">Esc 关闭</span>
        </div>
      </div>
    </div>
  );
}
