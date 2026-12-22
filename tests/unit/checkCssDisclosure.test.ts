import { describe, expect, it } from 'vitest';
// @ts-expect-error scripts/check-css.mjs is a native Node ESM module without declaration.
import { checkCssDirectory, expandSelectorBranches, findUndefinedColorVars, findUnsafeSummaryRules } from '../../scripts/check-css.mjs';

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

  it('当前 src/ 全部 CSS 文件通过语法、折叠提示与未定义颜色变量守卫', () => {
    const res = checkCssDirectory('src');
    expect(res.syntaxErrors).toBe(0);
    expect(res.disclosureViolations).toEqual([]);
    expect(res.undefinedColorVars).toEqual([]);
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
