import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from '../../shared/ui/Icon';
import type { ThemePreference } from '../theme/theme';

export const THEME_OPTIONS = [
  { value: 'light', label: '浅色', icon: 'sun' },
  { value: 'dark', label: '深色', icon: 'moon' },
  { value: 'system', label: '跟随系统', icon: 'monitor' },
] as const;

function returnFocusAfterClose(target: HTMLElement | null) {
  requestAnimationFrame(() => {
    const dialogOpen = [...document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open]')].some((dialog) => dialog.getClientRects().length > 0);
    if (!dialogOpen) target?.focus();
  });
}

export function ThemeMenu({ preference, onSelect }: { preference: ThemePreference; onSelect: (value: ThemePreference) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const current = THEME_OPTIONS.find((option) => option.value === preference)!;
  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      trigger.current?.focus();
    };
    const pointer = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) {
        setOpen(false);
        const target = event.target instanceof Element ? event.target : null;
        const interactive = target?.closest('a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [tabindex], [contenteditable="true"]');
        if (!interactive) returnFocusAfterClose(trigger.current);
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    panel.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    document.addEventListener('pointerdown', pointer);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', pointer);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...(panel.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (event.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (index + items.length - 1) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    items[next]?.focus();
  };
  return (
    <div className="theme-control" ref={wrap}>
      <button ref={trigger} type="button" className="iconbtn" aria-label="外观" aria-haspopup="menu" aria-expanded={open} aria-controls="theme-menu" onClick={() => setOpen((value) => !value)}>
        <Icon name={current.icon} />
      </button>
      <div ref={panel} id="theme-menu" className="theme-menu" role="menu" aria-label="外观" hidden={!open} onKeyDown={move}>
        {THEME_OPTIONS.map((option) => (
          <button key={option.value} type="button" role="menuitemradio" aria-checked={preference === option.value} onClick={() => { onSelect(option.value); setOpen(false); trigger.current?.focus(); }}>
            <Icon name={option.icon} />
            <span>{option.label}</span>
            {preference === option.value && <Icon name="check" />}
          </button>
        ))}
      </div>
    </div>
  );
}

export function MobileTheme({ preference, onSelect }: { preference: ThemePreference; onSelect: (value: ThemePreference) => void }) {
  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const options = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const index = options.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % options.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index + options.length - 1) % options.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    else return;
    event.preventDefault();
    const option = THEME_OPTIONS[next];
    if (option) onSelect(option.value);
    options[next]?.focus();
  };
  return (
    <section className="drawer-appearance">
      <h2 id="appearance-label">外观</h2>
      <div className="theme-segments" role="radiogroup" aria-labelledby="appearance-label" onKeyDown={move}>
        {THEME_OPTIONS.map((option) => (
          <button key={option.value} type="button" role="radio" tabIndex={preference === option.value ? 0 : -1} aria-checked={preference === option.value} onClick={() => onSelect(option.value)}>
            <Icon name={option.icon} />
            {option.label}
          </button>
        ))}
      </div>
    </section>
  );
}
