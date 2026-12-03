import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StatIcon } from '../../src/shared/ui/art';

describe('issue 1791 StatIcon 固有尺寸与同步解码', () => {
  it('非空图标声明 40×40、eager 与 sync，空标题不产生空 title', () => {
    const html = renderToStaticMarkup(createElement(StatIcon, { k: 'hp', t: '' }));
    expect(html).toContain('class="si"');
    expect(html).toContain('width="40"');
    expect(html).toContain('height="40"');
    expect(html).toContain('loading="eager"');
    expect(html).toContain('decoding="sync"');
    expect(html).toContain('alt=""');
    expect(html).not.toContain('title=""');
  });

  it('普通标题保留 alt/title，空 k 退化为占位 span', () => {
    const titled = renderToStaticMarkup(createElement(StatIcon, { k: 'atk', t: '攻击力' }));
    expect(titled).toContain('alt="攻击力"');
    expect(titled).toContain('title="攻击力"');
    expect(renderToStaticMarkup(createElement(StatIcon, { k: '' }))).toBe('<span class="si"></span>');
  });
});
