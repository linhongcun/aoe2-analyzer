import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { extractSameDocHashRoute } from '../../domain/portalNavigation';
import { getDesktopToolGroups, getDrawerMoreGroups } from '../../shared/nav/sections';
import { moveRovingFocus } from '../../shared/ui/focusTrap';
import { Icon } from '../../shared/ui/Icon';
import { NavItem } from './NavItem';

export function ToolsMenu({
  path,
  drawerOpen = false,
  onNavigateForward,
}: {
  path: string;
  drawerOpen?: boolean;
  onNavigateForward?: (targetPath: string) => void;
}) {
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = !drawerOpen && openAt === path;
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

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
    const drawerGroups = getDrawerMoreGroups(path);

    return (
      <div className="tools" ref={ref}>
        <div ref={panel} id="tools-menu" className="tools-panel" onKeyDown={move}>
          {drawerGroups.map(({ group, sections, open: groupOpen }) => (
            <details
              key={group.key}
              className="tools-group"
              open={groupOpen}
              onToggle={(event) => {
                const el = event.currentTarget;
                if (el.open) {
                  el.scrollIntoView({ block: 'nearest' });
                } else if (el.contains(document.activeElement) && document.activeElement !== el.querySelector('summary')) {
                  el.querySelector<HTMLElement>('summary')?.focus();
                }
              }}
            >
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

  const desktopGroups = getDesktopToolGroups();
  const on = desktopGroups.some(({ sections }) => sections.some((s) => s.match.test(path)));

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
        onClickCapture={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
          if (!anchor) return;
          const targetPath = extractSameDocHashRoute(anchor.getAttribute('href'), window.location.href);
          if (!targetPath) return;
          event.preventDefault();
          setOpenAt(null);
          if (targetPath !== path) onNavigateForward?.(targetPath);
          else trigger.current?.focus();
        }}
      >
        {desktopGroups.map(({ group, sections }) => (
          <section key={group.key} className="tools-group" data-group={group.key} aria-labelledby={`tools-${group.key}`}>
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
