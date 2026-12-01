// issue 1639：共享章节导航判别联合与降级安全、科技 256 倍折叠 DOM 保活及单位页头升级单测。
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { DetailChapterNav, type DetailChapterItem } from '../../src/shared/ui/DetailChapterNav';
import { TechRepeatableRule } from '../../src/features/techs/components/TechRepeatableRule';
import UnitDetail from '../../src/features/units/components/UnitDetail';

const mountedViews: ReactTestRenderer[] = [];
const savedGlobals = new Map<string, PropertyDescriptor | undefined>();

function setGlobal(name: string, value: unknown) {
  if (!savedGlobals.has(name)) savedGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

afterEach(() => {
  while (mountedViews.length) {
    const view = mountedViews.pop()!;
    act(() => view.unmount());
  }
  for (const [name, descriptor] of savedGlobals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as Record<string, unknown>)[name];
  }
  savedGlobals.clear();
});

describe('DetailChapterNav（issue 1639）', () => {
  it('按判别联合分别渲染 Link 与 button，透传兼容类名并首项默认 aria-current="location"', () => {
    const linkItems: DetailChapterItem[] = [
      { kind: 'link', id: 'identity', label: '身份', to: '/civ/Franks#identity' },
      { kind: 'link', id: 'bonuses', label: '加成', to: '/civ/Franks#bonuses' },
    ];
    const linkHtml = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/civ/Franks' },
        createElement(DetailChapterNav, { items: linkItems, className: 'civ-chapters', routeKey: '/civ/Franks' }),
      ),
    );
    expect(linkHtml).toContain('class="detail-chapters civ-chapters"');
    expect(linkHtml).toContain('aria-label="本页章节"');
    expect(linkHtml).toContain('<a aria-current="location" href="/civ/Franks#identity">身份</a>');
    expect(linkHtml).toContain('<a href="/civ/Franks#bonuses">加成</a>');
    expect(linkHtml).not.toContain('<button');

    const buttonItems: DetailChapterItem[] = [
      { kind: 'button', id: 'tech-research', label: '研究', onClick: () => {} },
      { kind: 'button', id: 'tech-civs', label: '文明', onClick: () => {} },
    ];
    const buttonHtml = renderToStaticMarkup(
      createElement(StaticRouter, { location: '/tech/435' }, createElement(DetailChapterNav, { items: buttonItems, className: 'td-jump', routeKey: '435' })),
    );
    expect(buttonHtml).toContain('class="detail-chapters td-jump"');
    expect(buttonHtml).toContain('<button type="button" aria-current="location">研究</button>');
    expect(buttonHtml).toContain('<button type="button">文明</button>');
  });

  it('在缺少 document.querySelector / documentElement / ResizeObserver 的极简 mock 环境下安全挂载与卸载', async () => {
    setGlobal('document', {
      getElementById: () => null,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    setGlobal('window', {
      innerHeight: 800,
      scrollY: 0,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    setGlobal('ResizeObserver', undefined);

    const items: DetailChapterItem[] = [
      { kind: 'button', id: 'unit-core', label: '属性', onClick: () => {} },
      { kind: 'button', id: 'unit-notes', label: '说明', onClick: () => {} },
    ];
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(
        createElement(
          MemoryRouter,
          { initialEntries: ['/unit/38'] },
          createElement(DetailChapterNav, { items, className: 'ud-jump', routeKey: '38:ov', clearBelowId: 'missing' }),
        ),
        {
          createNodeMock: (element) =>
            element.type === 'nav'
              ? {
                  scrollWidth: 300,
                  clientWidth: 300,
                  scrollLeft: 0,
                  parentElement: null,
                  classList: { toggle: () => {} },
                  getBoundingClientRect: () => ({ height: 45, bottom: 109, top: 64 }),
                  addEventListener: () => {},
                  removeEventListener: () => {},
                }
              : null,
        },
      );
    });
    mountedViews.push(view);
    expect(view.root.findAllByType('button')).toHaveLength(2);
  });
});

describe('TechRepeatableRule 原生折叠保 DOM（issue 1639）', () => {
  it('默认折叠不带 open 属性，但完整保留状态胶囊、折叠文案与展开正文 DOM 供页内查找', () => {
    const html = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/tech/408' },
        createElement(TechRepeatableRule, {
          repeatable: false,
          researchScope: '本条的研究规则只指随机地图的「间谍」。',
        }),
      ),
    );
    expect(html).toContain('<details class="td-special-details">');
    expect(html).not.toContain('<details class="td-special-details" open');
    expect(html).toContain('256 倍');
    expect(html).toContain('不可重复研究');
    expect(html).toContain('展开说明');
    expect(html).toContain('本条的研究规则只指随机地图的「间谍」。');
    expect(html).toContain('不推算叠加后的属性、费用或研究时间');
    expect(html).toContain('规则说明');
    expect(html).toContain('数据说明');
  });
});

describe('UnitDetail 页头清理与 DlcBadgeL（issue 1639）', () => {
  beforeAll(async () => {
    await Promise.all([loadCore(), loadTrees()]);
  });

  it('SSR 输出不含内部 id 后缀并渲染静态大号 DlcBadgeL', () => {
    const html = renderToStaticMarkup(createElement(StaticRouter, { location: '/unit/38' }, createElement(UnitDetail)));
    expect(html).toContain('data-t="unit-identity"');
    expect(html).toContain('<p class="ud-en">Knight</p>');
    expect(html).not.toContain('· id');
    expect(html).toContain('class="dlcb big"');
    expect(html).not.toContain('href="/dlc"');
    expect(html).not.toMatch(/<a[^>]*class="dlcb big"/);
  });
});
