import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { WIKI_MENU_KEYS, WIKI_MENU_SECTIONS, sectionOf } from '../../shared/nav/sections';
import { moveRovingFocus } from '../../shared/ui/focusTrap';
import { requestInAppLeave } from '../../shared/utils/inAppLeaveGuard';
import { Icon } from '../../shared/ui/Icon';

export function WikiMenu({
  path,
  onNavigateForward,
}: {
  path: string;
  onNavigateForward?: (targetPath: string, options?: { readonly skipLeaveGuard?: boolean }) => void;
}) {
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path;
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const activeSec = sectionOf(path);
  const on = Boolean(activeSec && WIKI_MENU_KEYS.has(activeSec.key));

  const visibleItems = () => [...(panel.current?.querySelectorAll<HTMLElement>('a[href]') ?? [])].filter((item) => item.getClientRects().length > 0);

  useEffect(() => {
    if (!open) return;
    const down = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpenAt(null);
    };
    document.addEventListener('pointerdown', down);
    return () => document.removeEventListener('pointerdown', down);
  }, [open]);

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    moveRovingFocus(event, visibleItems());
  };

  return (
    <div
      className="wiki-menu"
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
        aria-controls="wiki-menu"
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
        百科
        <Icon name="chevron-down" />
      </button>
      <div
        ref={panel}
        id="wiki-menu"
        className="wiki-panel"
        hidden={!open}
        data-inapp-leave-managed="true"
        onKeyDown={move}
        onClickCapture={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
          if (!anchor) return;
          event.preventDefault();
          const rawHref = anchor.getAttribute('href') ?? '';
          const targetPath = rawHref.startsWith('#/') ? rawHref.slice(1) : rawHref;
          if (targetPath && targetPath !== path) {
            requestInAppLeave(
              targetPath,
              () => {
                setOpenAt(null);
                onNavigateForward?.(targetPath, { skipLeaveGuard: true });
              },
              { triggerEl: trigger.current },
            );
          } else {
            setOpenAt(null);
            trigger.current?.focus();
          }
        }}
      >
        <p className="wiki-panel-head">
          资料百科 · <span className="num nw">{WIKI_MENU_SECTIONS.length} 项</span>
        </p>
        <div className="wiki-panel-grid">
          {WIKI_MENU_SECTIONS.map((section) => {
            const current = section.match.test(path);
            return (
              <Link
                key={section.key}
                to={section.path}
                className={`wiki-item${current ? ' on' : ''}`}
                aria-current={current ? 'page' : undefined}
                data-t={section.key}
              >
                <span className="wiki-item-ic" aria-hidden="true">
                  <Icon name={section.icon} />
                </span>
                <span className="wiki-item-copy">
                  <span className="wiki-item-title">{section.label}</span>
                  <span className="wiki-item-desc">{section.desc}</span>
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
