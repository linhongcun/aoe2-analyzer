import { describe, expect, it } from 'vitest';
// @ts-expect-error scripts/check-css.mjs is a native Node ESM module without declaration.
import { checkCssDirectory, expandSelectorBranches, findMagicZIndex, findUndefinedColorVars, findUndefinedZIndexVars, findUnsafeSummaryRules } from '../../scripts/check-css.mjs';

describe('check-css 原生折叠标题静态守卫', () => {
  it('正确展开逗号组合与 :where() / :is() 选择器', () => {
    expect(expandSelectorBranches('.civ-bonus-dialog-scroll :where(a, summary)')).toEqual([
      '.civ-bonus-dialog-scroll a',
      '.civ-bonus-dialog-scroll summary',
    ]);
    expect(expandSelectorBranches('.bonusbody :is(.datfx, .bonus-wording) > summary, .other > summary')).toEqual([
      '.bonusbody .datfx > summary',
      '.bonusbody .bonus-wording > summary',
      '.other > summary',
    ]);
  });

  it('拦截两条宽泛祖先污染反例与缺少指示约定的规则', () => {
    const toolFoot = findUnsafeSummaryRules('.tool-foot summary { display: flex; align-items: center; }', 'toolShell.css');
    expect(toolFoot).toHaveLength(1);
    expect(toolFoot[0]?.reason).toBe('broad-summary-selector');

    const civDialog = findUnsafeSummaryRules(
      '.civ-bonus-dialog-scroll :where(a, summary) { display: inline-flex; min-height: 44px; align-items: center; }',
      'civ-kit.css',
    );
    expect(civDialog).toHaveLength(1);
    expect(civDialog[0]?.selector).toBe('.civ-bonus-dialog-scroll summary');
    expect(civDialog[0]?.reason).toBe('broad-summary-selector');

    expect(findUnsafeSummaryRules('summary { list-style: none; }')).toHaveLength(1);
    expect(findUnsafeSummaryRules('details > summary { display: flex; }')[0]?.reason).toBe('unscoped-direct-summary');
    expect(findUnsafeSummaryRules('.plain-card summary { list-style-type: none; }')).toHaveLength(1);
    expect(findUnsafeSummaryRules('.plain-card > summary { display: flex; }')[0]?.reason).toBe('missing-disclosure-cue');
  });

  it('不放行仅含普通装饰图标的宽泛容器', () => {
    const css = `
      .card summary { display: flex; align-items: center; gap: 6px; }
      .card summary .ic { width: 16px; height: 16px; }
    `;
    expect(findUnsafeSummaryRules(css)).toHaveLength(1);
  });

  it('放行纯链接、纯文字、原生 list-item、.ds-disclosure 及显式自定义指示', () => {
    const css = `
      .civ-bonus-dialog-scroll :where(a) { display: inline-flex; min-height: 44px; }
      .tool-foot summary { min-height: 44px; color: var(--color-text-2); font-weight: 650; }
      .native-box > summary { display: list-item; list-style-position: inside; }
      details.ds-disclosure > summary { display: flex; list-style: none; }
      details.ds-disclosure > summary::-webkit-details-marker { display: none; }
      .custom-panel > summary { display: flex; list-style: none; }
      .custom-panel[open] > summary .custom-chevron { transform: rotate(180deg); }
      .dual-box > summary { display: flex; }
      .dual-box[open] > summary .dual-action-expand { display: none; }
      .dual-box[open] > summary .dual-action-collapse { display: inline; }
      .pseudo-box > summary { display: flex; list-style: none; }
      .pseudo-box > summary::after { content: ''; border: 2px solid currentColor; }
      .other-summary { display: flex; }
    `;
    expect(findUnsafeSummaryRules(css)).toEqual([]);
  });

  it('当前 src/ 全部 CSS 文件通过语法、折叠提示、未定义颜色/层级变量与魔法 z-index 守卫', () => {
    const res = checkCssDirectory('src');
    expect(res.syntaxErrors).toBe(0);
    expect(res.disclosureViolations).toEqual([]);
    expect(res.undefinedColorVars).toEqual([]);
    expect(res.zIndexViolations).toEqual([]);
    expect(res.undefinedZIndexVars).toEqual([]);
  });

  it('拦截裸数字全局层级与非法 calc/回退 z-index，放行关键字、局部 -1/0/1/2/3 与 --z-* 令牌', () => {
    const ok = `
      .a { z-index: auto; }
      .b { z-index: inherit; }
      .c { z-index: -1; }
      .d { z-index: 0; }
      .e { z-index: 1; }
      .f { z-index: 2; }
      .g { z-index: 3; }
      .h { z-index: var(--z-header); }
      .i { z-index: calc(var(--z-picker) + 1); }
      .j { z-index: calc(var(--z-sticky-header) - 1); }
      .k { z-index: var(--z-modal) !important; }
      :root { --z-header: 20; --z-picker: 60; --z-sticky-header: 8; --z-modal: 60; }
    `;
    expect(findMagicZIndex(ok)).toEqual([]);

    const bad = `
      .a { z-index: 4; }
      .b { z-index: 60; }
      .c { z-index: -2; }
      .d { z-index: 9999; }
      .e { z-index: var(--z-header, 20); }
      .f { z-index: calc(var(--z-header) + 10); }
      .g { z-index: calc(10 + 20); }
      .h { z-index: var(--custom-z); }
    `;
    expect(findMagicZIndex(bad, 'bad.css').map((v: { line: number; value: string }) => [v.line, v.value])).toEqual([
      [2, '4'],
      [3, '60'],
      [4, '-2'],
      [5, '9999'],
      [6, 'var(--z-header, 20)'],
      [7, 'calc(var(--z-header) + 10)'],
      [8, 'calc(10 + 20)'],
      [9, 'var(--custom-z)'],
    ]);
  });

  it('检测未定义 --z-* 变量引用（含 calc 表达式）并放行已定义令牌与别名', () => {
    const violations = findUndefinedZIndexVars([
      {
        file: 'z.css',
        text: `
          .ok { z-index: var(--z-defined); }
          .bad1 { z-index: var(--z-missing); }
          .bad2 { z-index: calc(var(--z-missing-calc) + 1); }
        `,
      },
      {
        file: 'tokens.css',
        text: ':root { --z-defined: 20; }',
      },
    ]);
    expect(violations).toEqual([
      { file: 'z.css', line: 3, variable: '--z-missing' },
      { file: 'z.css', line: 4, variable: '--z-missing-calc' },
    ]);
  });

  it('检测未定义 --color-* 变量引用（含多行、嵌套与回退），并放行跨文件定义、字符串、注释和非颜色变量', () => {
    const violations = findUndefinedColorVars([
      {
        file: 'a.css',
        text: `
          /* var(--color-comment-only) */
          .card {
            content: "var(--color-in-double-quote)";
            --note: 'var(--color-in-single-quote)';
            color: var(--color-defined-later);
            border-color: var(
              --color-missing-multiline,
              var(--color-missing-fallback)
            );
            background: linear-gradient(var(--color-defined-later), var(--color-missing-nested));
            gap: var(--space-non-color-missing);
            --color-alias: var(--color-defined-later);
          }
        `,
      },
      {
        file: 'b.css',
        text: ':root { --color-defined-later: #000000; }',
      },
    ]);
    expect(violations).toEqual([
      { file: 'a.css', line: 8, variable: '--color-missing-multiline' },
      { file: 'a.css', line: 9, variable: '--color-missing-fallback' },
      { file: 'a.css', line: 11, variable: '--color-missing-nested' },
    ]);
  });
});
