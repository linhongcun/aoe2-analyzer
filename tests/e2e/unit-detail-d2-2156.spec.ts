import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, test, type Page } from './fixtures';

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const matrixWidths = [360, 390, 720, 721, 900, 901, 1100, 1101, 1280, 1440] as const;
const knownLabelContentNameMismatchNodes = 6;

async function tokenColor(page: Page, token: string, property: 'color' | 'background-color'): Promise<string> {
  return page.evaluate(
    ([name, prop]) => {
      const probe = document.createElement('div');
      probe.style.setProperty(prop, `var(${name})`);
      document.body.appendChild(probe);
      const computed = getComputedStyle(probe);
      const value = prop === 'color' ? computed.color : computed.backgroundColor;
      probe.remove();
      return value;
    },
    [token, property] as const,
  );
}

async function expectUnitAxeNoNewViolations(page: Page, label: string): Promise<void> {
  const result = await new AxeBuilder({ page }).include('#unit').withTags(axeTags).analyze();
  const unexpected = result.violations
    .filter((violation) => violation.id !== 'label-content-name-mismatch')
    .map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.map((node) => node.target.join(' ')).slice(0, 8) }));
  expect(unexpected, `${label} 不应有新增 Axe 违规`).toEqual([]);
  const mismatch = result.violations.find((violation) => violation.id === 'label-content-name-mismatch');
  expect(mismatch?.nodes.length ?? 0, `${label} 既有 label-content-name-mismatch 节点数不得变化`).toBe(knownLabelContentNameMismatchNodes);
}

test('D2-1 身份卡深色圆角、无英文眉题且训练建筑链接保持触控高度', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  for (const route of ['/unit/531', '/unit/77', '/unit/1759'] as const) {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ] as const) {
      await openHash(route, { ready: '#unit h1', viewport });
      await expect(page.locator('#unit .dh-kicker')).toHaveCount(0);
      const actual = await page.evaluate(() => {
        const rect = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
        const card = document.querySelector('.dh-hero-body');
        const h1 = document.querySelector('#unit h1');
        const tagLink = document.querySelector('.ud-tags > a.ud-tag');
        if (!card || !h1 || !tagLink) return null;
        const cardStyle = getComputedStyle(card);
        return {
          bgColor: cardStyle.backgroundColor,
          bgRadius: Number.parseFloat(cardStyle.borderTopLeftRadius),
          h1Color: getComputedStyle(h1).color,
          topBottom: rect('.dh-hero-top')?.bottom ?? Number.POSITIVE_INFINITY,
          bgTop: card.getBoundingClientRect().top,
          decorativeLayers: document.querySelectorAll('#unit .dh-hero-bg, #unit .dh-hero-art, #unit .dh-hero-pattern, #unit .dh-hero-scrim').length,
          tagLinkHeight: tagLink.getBoundingClientRect().height,
        };
      });
      expect(actual, `${route} ${viewport.width}px 身份卡节点必须齐全`).not.toBeNull();
      expect(actual!.bgColor).toBe(await tokenColor(page, '--color-bento-dark', 'background-color'));
      expect(actual!.h1Color).toBe(await tokenColor(page, '--color-bento-dark-text', 'color'));
      expect(actual!.bgRadius).toBeCloseTo(viewport.width <= 900 ? 18 : 24, 1);
      expect(actual!.topBottom).toBeLessThanOrEqual(actual!.bgTop + 0.5);
      expect(actual!.decorativeLayers).toBe(0);
      expect(actual!.tagLinkHeight).toBeGreaterThanOrEqual(44);
    }
  }
});

test('D2-2 右上操作几何与普通精锐往返', async ({ page, openHash }) => {
  await openHash('/unit/281', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.dh-actions .eseg[role="radiogroup"]')).toHaveAccessibleName('普通或精锐');
  const measureActions = async () =>
    page.evaluate(() => {
      const rect = (selector: string) => {
        const r = document.querySelector(selector)!.getBoundingClientRect();
        return { top: r.top, right: r.right, bottom: r.bottom, left: r.left, width: r.width, height: r.height, centerY: r.top + r.height / 2 };
      };
      const esegEl = document.querySelector('.dh-actions > .eseg')!;
      const copyEl = document.querySelector('.dh-actions > .detail-copy')!;
      const overlap = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) =>
        Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      return {
        actions: rect('.dh-actions'),
        card: rect('.dh-hero-body'),
        main: rect('.dh-main'),
        h1: rect('#unit h1'),
        eseg: rect('.dh-actions > .eseg'),
        copy: rect('.dh-actions > .detail-copy'),
        copyButton: rect('.dh-actions .detail-copy-button'),
        esegBeforeCopy: Boolean(esegEl.compareDocumentPosition(copyEl) & Node.DOCUMENT_POSITION_FOLLOWING),
        esegCopyOverlap: overlap(rect('.dh-actions > .eseg'), rect('.dh-actions > .detail-copy')),
        h1ActionsOverlap: overlap(rect('#unit h1'), rect('.dh-actions')),
      };
    });
  const expectActionGeometry = async (label: string, mobile: boolean) => {
    const m = await measureActions();
    expect(m.esegBeforeCopy, `${label} 普通/精锐在复制前`).toBe(true);
    expect(m.h1ActionsOverlap, `${label} 标题与操作零重叠`).toBe(0);
    expect(m.esegCopyOverlap, `${label} 切换与复制零重叠`).toBe(0);
    expect(Math.abs(m.eseg.centerY - m.copy.centerY), `${label} 切换与复制同排垂直居中`).toBeLessThanOrEqual(1);
    expect(m.copy.left - m.eseg.right, `${label} 切换与复制保留 flex 间距`).toBeGreaterThanOrEqual(7.5);
    expect(m.copyButton.width, `${label} 复制命中宽`).toBeGreaterThanOrEqual(44);
    expect(m.copyButton.height, `${label} 复制命中高`).toBeGreaterThanOrEqual(44);
    expect(m.actions.top, `${label} 操作在内容卡内`).toBeGreaterThanOrEqual(m.card.top - 0.5);
    expect(m.actions.bottom, `${label} 操作不越出内容卡`).toBeLessThanOrEqual(m.card.bottom + 0.5);
    if (mobile) {
      expect(m.eseg.top, `${label} 移动精锐切换在正文之后第二行`).toBeGreaterThan(m.main.bottom - 0.5);
      expect(m.eseg.bottom, `${label} 移动精锐切换保留卡底内边距`).toBeLessThanOrEqual(m.card.bottom - 15);
    } else {
      expect(Math.abs(m.card.right - m.actions.right - 40), `${label} 桌面操作右缘`).toBeLessThanOrEqual(1);
      expect(Math.abs(m.eseg.centerY - m.card.centerY), `${label} 桌面精锐切换在身份卡内垂直居中`).toBeLessThanOrEqual(1.5);
      expect(m.eseg.top, `${label} 桌面精锐切换保留卡顶内边距`).toBeGreaterThanOrEqual(m.card.top + 31);
      expect(m.eseg.bottom, `${label} 桌面精锐切换保留卡底内边距`).toBeLessThanOrEqual(m.card.bottom - 31);
      expect(m.eseg.top, `${label} 桌面精锐切换不掉出正文行`).toBeLessThan(m.main.bottom);
      expect(m.eseg.bottom, `${label} 桌面精锐切换与标题纵向交叠同排`).toBeGreaterThan(m.h1.top);
    }
    await expectUnobscured44Targets(page.locator('.dh-actions .eseg a, .dh-actions .detail-copy-button'), `${label} 操作区连续命中`);
  };
  await expectActionGeometry('1280px 普通档', false);

  await page.locator('.dh-actions .eseg').getByRole('radio', { name: '精锐', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/531$/);
  await expect(page.locator('#unit h1')).toContainText('精锐掷斧兵');
  await expectActionGeometry('1280px 精锐档', false);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(80);
  await expectActionGeometry('390px 精锐档', true);

  await page.locator('.dh-actions .eseg').getByRole('radio', { name: '普通', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/281$/);
  await expect(page.locator('#unit h1')).toContainText('掷斧兵');
  await expectActionGeometry('390px 普通档', true);

  await openHash('/unit/1759', { ready: '.ud-form-bar', viewport: { width: 1280, height: 900 } });
  const formGeometry = await page.evaluate(() => {
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    return { heroBottom: rect('.dh-hero').bottom, formTop: rect('.ud-form-bar').top, formBottom: rect('.ud-form-bar').bottom, navTop: rect('nav.ud-jump').top };
  });
  expect(formGeometry.formTop, '1759 形态栏不压身份卡').toBeGreaterThanOrEqual(formGeometry.heroBottom);
  expect(formGeometry.formBottom, '1759 形态栏不压章节条').toBeLessThanOrEqual(formGeometry.navTop);
});

test('D2-3 胶囊章节选中与同章重定位间距', async ({ page, openHash }) => {
  await openHash('/unit/531', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
  const active = page.locator('nav.ud-jump [aria-current="location"]');
  await expect(active).toHaveText('属性');
  const activeStyle = await active.evaluate((el) => {
    const style = getComputedStyle(el);
    return { backgroundColor: style.backgroundColor, radius: Number.parseFloat(style.borderTopLeftRadius) };
  });
  expect(activeStyle.backgroundColor).toBe(await tokenColor(page, '--color-selected', 'background-color'));
  expect(activeStyle.radius).toBeGreaterThanOrEqual(22);

  const expectCardChapterGap = async (expected: number) => {
    const navBox = await page.locator('nav.ud-jump').boundingBox();
    const heroBgBox = await page.locator('.dh-hero-body').boundingBox();
    if (!navBox || !heroBgBox) throw new Error('missing chapter nav or identity card box');
    expect(Math.abs(navBox.y - heroBgBox.y - heroBgBox.height - expected)).toBeLessThanOrEqual(0.75);
  };
  await expectCardChapterGap(20);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(80);
  await expectCardChapterGap(20);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(80);

  await page.locator('nav.ud-jump button', { hasText: '克制' }).click();
  await expect(active).toHaveText('克制');
  await page.waitForTimeout(120);
  const diff = await page.evaluate(() => {
    const nav = document.querySelector('nav.ud-jump')!.getBoundingClientRect();
    const target = document.getElementById('unit-reverse-counters')!.getBoundingClientRect();
    return target.top - nav.bottom;
  });
  expect(diff).toBeGreaterThanOrEqual(10);
  expect(diff).toBeLessThanOrEqual(14);
});

test('D2-4 战车形态条与选择文明白卡对齐', async ({ page, openHash }) => {
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ] as const) {
    await openHash('/unit/1759', { ready: '#unit h1', viewport });
    const actual = await page.evaluate(() => {
      const form = document.querySelector('.ud-form-bar');
      const context = document.querySelector('.ds-context-bar');
      if (!form || !context) return null;
      const formBox = form.getBoundingClientRect();
      const contextBox = context.getBoundingClientRect();
      return {
        leftDelta: Math.abs(formBox.left - contextBox.left),
        rightDelta: Math.abs(formBox.right - contextBox.right),
        backgroundColor: getComputedStyle(form).backgroundColor,
      };
    });
    expect(actual, `${viewport.width}px 战车必须有形态切换条与选择文明条`).not.toBeNull();
    expect(actual!.leftDelta).toBeLessThanOrEqual(1);
    expect(actual!.rightDelta).toBeLessThanOrEqual(1);
    expect(actual!.backgroundColor).toBe(await tokenColor(page, '--color-surface', 'background-color'));
  }
});

test.describe('D2-5 主头像失败', () => {
  test.use({ allowConsoleErrors: true });

  test('回收头像列且保留名称操作，切换实体后重新加载真实图标', async ({ page, openHash }) => {
    await openHash('/unit/77', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
    const srcPath = await page.locator('#unit .dh-media img').first().evaluate((img: HTMLImageElement) => new URL(img.currentSrc || img.src).pathname);
    await page.route(`**${srcPath}`, (route) => route.abort());
    await page.reload();
    await expect(page.locator('#unit h1')).toContainText('长剑士');
    await expect(page.locator('#unit .dh-media')).toHaveCount(0);
    await expect(page.locator('#unit .dh-hero')).toHaveClass(/\bno-media\b/);
    await expect(page.locator('.dh-actions .detail-copy-button')).toBeVisible();
    await expect(page.locator('#unit .dh-hero-bg')).toHaveCount(0);

    await page.unroute(`**${srcPath}`);
    await openHash('/unit/359', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#unit .dh-media img')).toBeVisible();
  });
});

test('D2-6 十档宽度双主题零横溢、数字单行、触控目标与 Axe 无新增', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash('/unit/1759', { ready: '#unit h1', viewport: { width: matrixWidths[0], height: 900 }, theme: 'light', waitFonts: true });
  await expect(page.locator('#unit-core [data-stat]').first()).toBeVisible();
  await expect(page.locator('#unit-peers')).toBeVisible();
  await expect(page.locator('#unit-history')).toBeVisible();

  for (const width of matrixWidths) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.waitForTimeout(80);
      const label = `${width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 页面零横溢`);
      await expectNoWrappedNums(page, '#unit', `${label} 数字与单位不折行`);
      const tooSmall = await page.evaluate(() => {
        const out: { scope: string; text: string; width: number; height: number }[] = [];
        for (const scope of ['.dh-hero-body', 'nav.ud-jump', '.ds-context-bar', '.ud-form-bar']) {
          const root = document.querySelector(scope);
          if (!root) continue;
          for (const el of root.querySelectorAll<HTMLElement>(
            'a[href], button, input, select, textarea, summary, [role="button"], [role="radio"], [role="link"]',
          )) {
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) continue;
            if (rect.width < 44 || rect.height < 44) {
              out.push({ scope, text: (el.textContent ?? '').trim(), width: rect.width, height: rect.height });
            }
          }
        }
        return out;
      });
      expect(tooSmall, `${label} 改动区可点目标至少 44×44`).toEqual([]);
      await expectUnitAxeNoNewViolations(page, `${label} #unit`);
    }
  }
});
