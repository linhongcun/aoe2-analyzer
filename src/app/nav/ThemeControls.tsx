import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { moveRovingFocus } from '../../shared/ui/focusTrap';
import { Icon } from '../../shared/ui/Icon';
import type { ResolvedTheme } from '../theme/theme';

export const THEME_SWITCH_OPTIONS = [
  { value: 'light', label: '浅色', icon: 'sun' },
  { value: 'dark', label: '深色', icon: 'moon' },
] as const;

export function ThemeSwitch({ resolved, onSelect }: { resolved: ResolvedTheme; onSelect: (value: ResolvedTheme) => void }) {
  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const next = moveRovingFocus(event, [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')], true);
    if (next >= 0 && THEME_SWITCH_OPTIONS[next]) onSelect(THEME_SWITCH_OPTIONS[next].value);
  };
  return (
    <div className="theme-switch" role="radiogroup" aria-label="外观" onKeyDown={move}>
      {THEME_SWITCH_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-label={option.label}
          tabIndex={resolved === option.value ? 0 : -1}
          aria-checked={resolved === option.value}
          onClick={() => onSelect(option.value)}
        >
          <Icon name={option.icon} />
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

export function MobileTheme({ resolved, onSelect }: { resolved: ResolvedTheme; onSelect: (value: ResolvedTheme) => void }) {
  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const next = moveRovingFocus(event, [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')], true);
    if (next >= 0 && THEME_SWITCH_OPTIONS[next]) onSelect(THEME_SWITCH_OPTIONS[next].value);
  };
  return (
    <section className="drawer-appearance">
      <h2 id="appearance-label">外观</h2>
      <div className="theme-segments" role="radiogroup" aria-labelledby="appearance-label" onKeyDown={move}>
        {THEME_SWITCH_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-label={option.label}
            tabIndex={resolved === option.value ? 0 : -1}
            aria-checked={resolved === option.value}
            onClick={() => onSelect(option.value)}
          >
            <Icon name={option.icon} />
            <span>{option.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
