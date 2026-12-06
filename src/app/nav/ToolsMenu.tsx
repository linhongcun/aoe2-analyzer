import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '../../shared/ui/Icon';
import { NavItem } from './NavItem';
import { PRIMARY_NAV_KEYS, QUICK_TOOL_KEYS, TOOL_GROUPS, navPlacement, splitGroupSubgroups } from '../../shared/nav/sections';

function currentGroupKey(path: string) {
  const placement = navPlacement(path);
  return placement.type === 'detail' ? placement.group : null;
}
function toolsPath(path: string) {
  const type = navPlacement(path).type;
  return type === 'quick' || type === 'detail';
}
export function ToolsMenu({ path, drawerOpen = false }: { path: string; drawerOpen?: boolean }) {
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = !drawerOpen && openAt === path;
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const drawerGroups = TOOL_GROUPS.map((group) => ({
    group,
    sections: group.sections.filter((s) => !PRIMARY_NAV_KEYS.has(s.key) && !QUICK_TOOL_KEYS.includes(s.key)),
  })).filter((entry) => entry.sections.length > 0);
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
          {drawerGroups.map(({ group, sections }) => {
            const subs = splitGroupSubgroups(group, sections);
            return (
              <details key={group.key} className="tools-group" open={group.key === groupKey}>
                <summary className="tools-group-title" id={`tools-${group.key}`}>
                  <span><span className="tools-group-name">{group.title}</span><span className="tools-group-count">（余 {sections.length} 项）</span></span>
                  <Icon name="chevron-down" />
                </summary>
                <div className="tools-group-items drawer-details-body">
                  {subs
                    ? subs.map((sg) => (
                        <Fragment key={sg.key}>
                          <p className="drawer-sublabel">{sg.title}</p>
                          {sg.sections.map((s) => (
                            <NavItem key={s.key} s={s} path={path} />
                          ))}
                        </Fragment>
                      ))
                    : sections.map((s) => <NavItem key={s.key} s={s} path={path} />)}
                </div>
              </details>
            );
          })}
        </div>
      </div>
    );
  }
  const desktopGroups = TOOL_GROUPS.map((group) => ({
    group,
    sections: group.sections.filter((s) => !PRIMARY_NAV_KEYS.has(s.key)),
  })).filter((entry) => entry.sections.length > 0);
  const renderDesktopGroup = (entry: (typeof desktopGroups)[number], extraClass = '') => {
    const { group, sections } = entry;
    const subs = splitGroupSubgroups(group, sections);
    return (
      <section
        key={group.key}
        className={`tools-group${subs ? ' tools-group--wide' : ''}${extraClass ? ` ${extraClass}` : ''}`}
        aria-labelledby={`tools-${group.key}`}
      >
        <p className="tools-group-title" id={`tools-${group.key}`}>
          <span className="tools-group-name">{group.title}</span>
        </p>
        <p>{group.desc}</p>
        {subs ? (
          <div className="tools-subgroups">
            {subs.map((sg) => (
              <div key={sg.key} className="tools-subgroup">
                <p className="tools-sublabel">{sg.title}</p>
                {sg.sections.map((s) => (
                  <NavItem key={s.key} s={s} path={path} />
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div className="tools-group-links">{sections.map((s) => <NavItem key={s.key} s={s} path={path} />)}</div>
        )}
      </section>
    );
  };
  const leading = desktopGroups.slice(0, 2);
  const stacked = desktopGroups.slice(2);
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
        {leading.map((entry) => renderDesktopGroup(entry))}
        {stacked.length > 0 && (
          <div className="tools-col-stack">{stacked.map((entry) => renderDesktopGroup(entry))}</div>
        )}
      </div>
    </div>
  );
}
