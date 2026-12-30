import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MobileTheme, ThemeSwitch } from '../../src/app/nav/ThemeControls';
import { parseThemePreference, resolveTheme, type ResolvedTheme } from '../../src/app/theme/theme';

describe('#6 本机主题偏好', () => {
  it('初次访问及失效的历史值均回到用户选定的浅色', () => {
    for (const stored of [null, '', 'unknown', 'Dark', '{"theme":"dark"}']) expect(parseThemePreference(stored)).toBe('light');
  });

  it('识别已有选择，不用系统偏好覆盖用户明确选择的主题', () => {
    for (const preference of ['light', 'dark'] as const) {
      expect(parseThemePreference(preference)).toBe(preference);
      expect(resolveTheme(preference, false)).toBe(preference);
      expect(resolveTheme(preference, true)).toBe(preference);
    }
  });

  it('只有主动选择跟随系统时才使用当前系统配色', () => {
    const preference = parseThemePreference('system');
    expect(resolveTheme(preference, false)).toBe('light');
    expect(resolveTheme(preference, true)).toBe('dark');
  });
});

describe('ThemeControls 单选项无障碍名称契约 (issue 2684)', () => {
  const attrOf = (tag: string, name: string): string | null => {
    const match = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
    return match ? match[1]! : null;
  };

  for (const [componentName, Component, groupAttr] of [
    ['ThemeSwitch', ThemeSwitch, 'aria-label="外观"'],
    ['MobileTheme', MobileTheme, 'aria-labelledby="appearance-label"'],
  ] as const) {
    for (const resolved of ['light', 'dark'] as const satisfies readonly ResolvedTheme[]) {
      it(`${componentName} (${resolved}) 渲染完整的 radiogroup / radio aria-label、aria-checked 与 roving tabindex 且无 title`, () => {
        const html = renderToStaticMarkup(createElement(Component, { resolved, onSelect: () => {} }));
        expect(html).toContain('role="radiogroup"');
        expect(html).toContain(groupAttr);
        expect(html).not.toMatch(/\btitle=/);

        const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
        expect(buttons).toHaveLength(2);

        const expected = [
          { label: '浅色', checked: resolved === 'light' },
          { label: '深色', checked: resolved === 'dark' },
        ] as const;
        for (const [index, spec] of expected.entries()) {
          const [, attrs = '', body = ''] = buttons[index]!;
          expect(attrOf(attrs, 'type')).toBe('button');
          expect(attrOf(attrs, 'role')).toBe('radio');
          expect(attrOf(attrs, 'aria-label')).toBe(spec.label);
          expect(attrOf(attrs, 'aria-checked')).toBe(String(spec.checked));
          expect(attrOf(attrs, 'tabindex')).toBe(spec.checked ? '0' : '-1');
          expect(attrs).not.toMatch(/\btitle=/);
          expect(body).toContain(`<span>${spec.label}</span>`);
        }
      });
    }
  }
});
