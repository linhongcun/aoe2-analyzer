import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  DRAWER_QUICK_KEY_SET,
  TOOL_GROUPS,
  TOPBAR_TOOLS_EXCLUDED_KEYS,
  WIKI_MENU_KEYS,
  sectionOf,
} from '../../shared/nav/sections';
import { moveRovingFocus } from '../../shared/ui/focusTrap';
import { Icon } from '../../shared/ui/Icon';
import { NavItem } from './NavItem';

export function ToolsMenu({ path, drawerOpen = false }: { path: string; drawerOpen?: boolean }) {
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = !drawerOpen && openAt === path;
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const activeSec = sectionOf(path);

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
    moveRovingFocus(event, visibleItems());
  };

  if (drawerOpen) {
    const drawerGroups = TOOL_GROUPS.map((group) => ({
      group,
      sections: group.sections.filter((s) => !WIKI_MENU_KEYS.has(s.key) && !DRAWER_QUICK_KEY_SET.has(s.key)),
    })).filter((entry) => entry.sections.length > 0);
    const drawerOpenGroupKey =
      activeSec && !WIKI_MENU_KEYS.has(activeSec.key) && !DRAWER_QUICK_KEY_SET.has(activeSec.key) ? activeSec.group : null;

    return (
      <div className="tools" ref={ref}>
        <div ref={panel} id="tools-menu" className="tools-panel" onKeyDown={move}>
          {drawerGroups.map(({ group, sections }) => (
            <details key={group.key} className="tools-group" open={group.key === drawerOpenGroupKey}>
              <summary className="tools-group-title" id={`tools-${group.key}`}>
                <span>
                  <span className="tools-group-name">{group.title}</span>
                  <span className="tools-group-count">
                    （余 <span className="num nw">{sections.length}</span> 项）
                  </span>
                </span>
                <Icon name="chevron-down" />
              </summary>
              <div className="tools-group-items drawer-details-body">
                {sections.map((s) => (
                  <NavItem key={s.key} s={s} path={path} />
                ))}
              </div>
            </details>
          ))}
        </div>
      </div>
    );
  }

  const desktopGroups = TOOL_GROUPS.map((group) => ({
    group,
    sections: group.sections.filter((s) => !TOPBAR_TOOLS_EXCLUDED_KEYS.has(s.key)),
  })).filter((entry) => entry.sections.length > 0);
  const on = Boolean(activeSec && !TOPBAR_TOOLS_EXCLUDED_KEYS.has(activeSec.key));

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
        {desktopGroups.map(({ group, sections }) => (
          <section key={group.key} className="tools-group" aria-labelledby={`tools-${group.key}`}>
            <p className="tools-group-title" id={`tools-${group.key}`}>
              <span className="tools-group-name">{group.title}</span>
              <span className="tools-group-badge num nw">{sections.length}</span>
            </p>
            <div className="tools-group-links">
              {sections.map((s) => (
                <NavItem key={s.key} s={s} path={path} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
