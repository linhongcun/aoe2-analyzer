import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

type ClipboardWindow = Window & { __clipText: string; __clipFail: boolean };

async function mockClipboard(page: Page) {
  await page.addInitScript(() => {
    const w = window as ClipboardWindow;
    w.__clipText = '';
    w.__clipFail = false;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          if (w.__clipFail) throw new DOMException('denied', 'NotAllowedError');
          w.__clipText = text;
        },
        readText: async () => w.__clipText,
      },
    });
  });
}

async function openAt(page: Page, hash: string, theme: 'light' | 'dark' = 'light') {
  if (!page.url().startsWith('http')) await page.goto(`./#${hash}`);
  await page.evaluate((mode) => {
    window.localStorage.setItem('aoe2-theme', mode);
    document.documentElement.setAttribute('data-theme', mode);
  }, theme);
  await page.goto('about:blank');
  await page.goto(`./#${hash}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function expectTechtreeLanding(page: Page, civEn: string) {
  await expect(page).toHaveURL(new RegExp(`#\\/civ\\/${civEn}#techtree$`));
  await expect(page.locator('#techtree')).toBeFocused();
  await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('科技树');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const nav = document.querySelector('nav.civ-chapters');
        const title = document.querySelector('#civ-tt-title');
        return nav && title ? title.getBoundingClientRect().top - nav.getBoundingClientRect().bottom : -999;
      }),
    )
    .toBeGreaterThanOrEqual(-1);
}

async function switchCiv(page: Page, civEn: string, civZh: string) {
  await page.locator('#civ-head-switch').click();
  const panel = page.locator('.civ-identity-actions .cp-panel');
  await expect(panel).toBeVisible();
  await panel.locator('.cp-q').fill(civZh);
  await panel.locator(`[role="option"][data-civ="${civEn}"]`).click();
  await expect(page).toHaveURL(new RegExp(`#\\/civ\\/${civEn}$`));
  await expect(page.locator('header.civ-identity h1')).toContainText(civZh);
}

async function copyLayerMetrics(page: Page) {
  return page.evaluate(() => {
    const toast = document.querySelector<HTMLElement>('.detail-copy-toast');
    const hero = document.querySelector<HTMLElement>('.dh-hero');
    const nav = document.querySelector<HTMLElement>('nav.civ-chapters');
    const cta = document.querySelector<HTMLElement>('[data-testid="civ-head-techtree"]');
    if (!toast || !hero || !nav) return null;
    const rect = toast.getBoundingClientRect();
    const ctaRect = cta?.getBoundingClientRect();
    const hitInside = (() => {
      try {
        toast.style.pointerEvents = 'auto';
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return Boolean(hit && toast.contains(hit));
      } finally {
        toast.style.pointerEvents = '';
      }
    })();
    return {
      heroZ: Number(getComputedStyle(hero).zIndex),
      navZ: Number(getComputedStyle(nav).zIndex),
      inViewport: rect.left >= 0 && rect.right <= window.innerWidth + 0.5 && rect.top >= 0 && rect.bottom <= window.innerHeight + 0.5,
      pointerEvents: getComputedStyle(toast).pointerEvents,
      hitInside,
      overlapCta: Boolean(
        ctaRect &&
        !(rect.right <= ctaRect.left + 0.5 || ctaRect.right <= rect.left + 0.5 || rect.bottom <= ctaRect.top + 0.5 || ctaRect.bottom <= rect.top + 0.5),
      ),
    };
  });
}

async function expectCopySuccess(page: Page, width: number, civEn = 'Aztecs') {
  const copyBtn = page.getByTestId('civ-identity').getByRole('button', { name: '复制链接', exact: true });
  await expect(copyBtn.getByRole('status')).toHaveText('链接已复制');
  await expect(copyBtn).toHaveClass(/is-copied/);
  await expect(copyBtn.locator('svg.lucide-check')).toHaveCount(1);
  await expect(page.locator('.detail-copy-toast')).toBeVisible();
  const metrics = await copyLayerMetrics(page);
  expect(metrics).not.toBeNull();
  expect(metrics!.heroZ).toBe(width >= 900 ? 10 : 60);
  expect(metrics!.heroZ).toBeGreaterThan(metrics!.navZ);
  expect(metrics!.navZ).toBe(4);
  expect(metrics!.inViewport).toBe(true);
  expect(metrics!.pointerEvents).toBe('none');
  expect(metrics!.hitInside).toBe(true);
  expect(metrics!.overlapCta).toBe(false);
  const copied = await page.evaluate(() => (window as ClipboardWindow).__clipText);
  expect(new URL(copied).pathname).toMatch(new RegExp(`\\/civ\\/${civEn}\\/$`));
  expect(copied).not.toContain('#techtree');
}

async function assertGeometry(page: Page, label: string) {
  await expect(page.getByTestId('civ-profile-card')).toBeVisible();
  await expect(page.locator('#kit .kit-row').first()).toBeVisible();
  const result = await page.evaluate(() => {
    const scopes = [...document.querySelectorAll<HTMLElement>('header.civ-identity, [data-testid="civ-profile-card"]')];
    let minFont = 99;
    for (const scope of scopes) {
      for (const el of [scope, ...scope.querySelectorAll<HTMLElement>('*')]) {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const hasOwnText = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim().length > 0);
        if (hasOwnText) minFont = Math.min(minFont, Number.parseFloat(style.fontSize));
      }
    }
    const controls = [
      ...document.querySelectorAll<HTMLElement>(
        'header.civ-identity .civ-identity-actions a, header.civ-identity .civ-identity-actions button, [data-testid="civ-profile-card"] a',
      ),
    ]
      .filter((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
      })
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return { text: (el.textContent ?? el.getAttribute('aria-label') ?? '').trim(), width: rect.width, height: rect.height };
      });
    return { overflow: document.documentElement.scrollWidth - window.innerWidth, minFont, small: controls.filter((c) => c.width < 43.5 || c.height < 43.5) };
  });
  expect(result.overflow, `${label} horizontal overflow`).toBeLessThanOrEqual(0);
  expect(result.minFont, `${label} minimum font`).toBeGreaterThanOrEqual(12);
  expect(result.small, `${label} controls below 44px`).toEqual([]);
  const wrapped = await page.locator('header.civ-identity .nw, [data-testid="civ-profile-card"] .nw').evaluateAll((els) =>
    els
      .filter((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) return false;
        const tops = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => r.top);
        return tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 6;
      })
      .map((el) => el.textContent?.trim()),
  );
  expect(wrapped, `${label} .nw wrapped`).toEqual([]);
}

async function expectTipInViewport(page: Page) {
  const tip = page.locator('.detail-copy-tip');
  await expect(tip).toBeVisible();
  const box = await tip.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(-0.5);
  expect(box!.x + box!.width).toBeLessThanOrEqual((await page.evaluate(() => window.innerWidth)) + 0.5);
}

test.describe('issue 1829 文明页头主 CTA、复制图标与档案去重验收', () => {
  test('查看科技树主 CTA 支持点击、键盘、重复定位、多文明切换与筛选上下文', async ({ page }) => {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
      await openAt(page, '/civ/Aztecs');
      const actions = page.locator('.civ-identity-actions');
      const cta = page.getByTestId('civ-head-techtree');
      await expect(actions.locator('button, a').first()).toHaveAttribute('data-testid', 'civ-head-techtree');
      await expect(cta).toContainText('查看科技树');
      const box = await cta.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 0.5);

      await cta.click();
      await expectTechtreeLanding(page, 'Aztecs');
      await page.evaluate(() => window.scrollTo(0, 0));
      await cta.click();
      await expectTechtreeLanding(page, 'Aztecs');
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/civ/aztecs');
    await expect(page).toHaveURL(/#\/civ\/Aztecs$/);
    const cta = page.getByTestId('civ-head-techtree');
    await cta.focus();
    await page.keyboard.press('Enter');
    await expectTechtreeLanding(page, 'Aztecs');

    await page.evaluate(() => window.scrollTo(0, 0));
    await cta.focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#civ-head-switch')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('.civ-identity-actions .civ-list-link')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('civ-identity').getByRole('button', { name: '复制链接', exact: true })).toBeFocused();

    await openAt(page, '/civ/Aztecs');
    for (const [en, zh] of [
      ['Britons', '不列颠'],
      ['Armenians', '亚美尼亚'],
    ] as const) {
      await switchCiv(page, en, zh);
      expect(await page.evaluate(() => location.hash)).toBe(`#/civ/${en}`);
      await page.getByTestId('civ-head-techtree').click();
      await expectTechtreeLanding(page, en);
      await expect(page.locator('#techtree')).toHaveAttribute('data-tree-civ', en);
      await expect(page.locator('#techtree')).toContainText(zh);
    }

    await openAt(page, '/civ/Gurjaras?civList=dlc%3D8');
    await expect(page.locator('.civ-identity-actions .civ-list-link')).toHaveText('返回筛选结果');
    await page.getByTestId('civ-head-techtree').click();
    await expect(page).toHaveURL(/#\/civ\/Gurjaras\?civList=dlc%3D8#techtree$/);
    await expect(page.locator('.civ-identity-actions .civ-list-link')).toHaveText('返回筛选结果');

    await openAt(page, '/civ/Ethiopians?civList=req%3Du%3A999999');
    const note = page.locator('#civ-list-return-note');
    await expect(note).toHaveText('原筛选条件无法恢复，将打开全部文明。');
    await expect(page.locator('.civ-identity-actions .civ-list-link')).toHaveAccessibleDescription('原筛选条件无法恢复，将打开全部文明。');
    const noteBox = await note.boundingBox();
    const secondaryBox = await page.locator('.civ-identity-secondary').boundingBox();
    expect(noteBox!.y).toBeGreaterThanOrEqual(secondaryBox!.y + secondaryBox!.height - 0.5);
    await assertGeometry(page, 'invalid return state');
  });

  test('复制链接图标态成功、失败、层叠与其余 5 页文字态隔离', async ({ page }) => {
    await mockClipboard(page);
    for (const [width, keyboard] of [
      [1280, false],
      [390, true],
    ] as const) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
      await openAt(page, '/civ/Aztecs');
      const copyBtn = page.getByTestId('civ-identity').getByRole('button', { name: '复制链接', exact: true });
      await expect(copyBtn).toHaveClass(/is-icon-only/);
      await expect(copyBtn).toHaveAttribute('title', '复制链接');
      const box = await copyBtn.boundingBox();
      expect(Math.round(box!.width)).toBe(44);
      expect(Math.round(box!.height)).toBe(44);
      await copyBtn.hover();
      await page.waitForTimeout(150);
      await expectTipInViewport(page);
      await page.mouse.move(0, 0);
      await page.locator('.civ-identity-actions .civ-list-link').focus();
      await page.keyboard.press('Tab');
      await expect(copyBtn).toBeFocused();
      await expectTipInViewport(page);

      await page.getByTestId('civ-head-techtree').click();
      await expectTechtreeLanding(page, 'Aztecs');
      await page.evaluate(() => window.scrollTo(0, 0));
      if (keyboard) {
        await copyBtn.focus();
        await page.keyboard.press('Enter');
      } else {
        await copyBtn.click();
      }
      await expectCopySuccess(page, width);
      await expect(copyBtn.locator('svg.lucide-copy')).toHaveCount(1, { timeout: 3500 });
      await expect(page.locator('.detail-copy-toast')).toHaveCount(0);
    }

    for (const width of [1280, 900, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await openAt(page, '/civ/Aztecs');
      await page.evaluate(() => {
        (window as ClipboardWindow).__clipFail = true;
      });
      await page.getByTestId('civ-identity').getByRole('button', { name: '复制链接', exact: true }).click();
      const fallback = page.locator('.dh-hero .detail-copy-fallback');
      await expect(fallback).toBeVisible();
      await expect(fallback).toContainText('请复制页面链接');
      await expect(fallback.locator('input')).toHaveAttribute('readonly', '');
      const hit = await page.evaluate(() => {
        const box = document.querySelector<HTMLElement>('.dh-hero .detail-copy-fallback');
        const input = box?.querySelector<HTMLInputElement>('input');
        if (!box || !input) return null;
        const br = box.getBoundingClientRect();
        const ir = input.getBoundingClientRect();
        const hitBox = document.elementFromPoint(br.left + br.width / 2, br.top + 8);
        const hitInput = document.elementFromPoint(ir.left + ir.width / 2, ir.top + ir.height / 2);
        return {
          inViewport: br.left >= 0 && br.right <= window.innerWidth + 0.5,
          boxHitInside: Boolean(hitBox && box.contains(hitBox)),
          inputHitInside: Boolean(hitInput && box.contains(hitInput)),
          coveredByNav: Boolean(hitBox?.closest('nav.detail-chapters') || hitInput?.closest('nav.detail-chapters')),
        };
      });
      expect(hit, `fallback ${width}`).toEqual({ inViewport: true, boxHitInside: true, inputHitInside: true, coveredByNav: false });
    }

    for (const route of ['/unit/569', '/building/82', '/tech/15', '/civ/Britons/bonus/team', '/compare?a=Franks&b=Britons']) {
      await openAt(page, route);
      const copyBtn = page.locator('.detail-copy-button').first();
      await expect(copyBtn).toBeVisible();
      await expect(copyBtn).not.toHaveClass(/is-icon-only/);
      await expect(copyBtn).toContainText('复制链接');
    }
  });

  test('右栏「准备一局」去重、阵容直达、四工具语义、中屏 2x2 与文明切换同步', async ({ page }) => {
    const samples = [
      ['Saxons', '撒克逊人', '3 套', '帝王时代 · 含短板与实算', false, ['扈从部队'], ['神职人员招募', '盾墙']],
      ['Armenians', '亚美尼亚', '2 套', '帝王时代 · 含短板与实算', true, ['复合弓箭手', '牧师战士'], ['奇里乞亚舰队', '费雷特斯']],
      ['Wu', '吴', '2 套', '帝王时代 · 含短板与实算', true, ['剑士', '火焰弓箭手', '孙坚'], ['赤壁战术', '卧虎']],
      ['Gurjaras', '瞿折罗', '2 套', '帝王时代 · 含短板与实算', false, ['飞轮刃投掷手', '骆驼斥候', '施里瓦姆沙骑手'], ['刹帝利', '边防部队']],
    ] as const;
    const commonForbidden = ['官方定位', '首发版本', '文明标签', '文明档案', '特色套件', '单位 ·', '独特单位', '独特科技', '正在统计…', '套件暂未加载'];
    const readToolRects = () =>
      page
        .getByTestId('civ-profile-card')
        .locator('.civ-profile-tools a')
        .evaluateAll((els) =>
          els.map((el) => ({
            top: Math.round(el.getBoundingClientRect().top),
            width: el.getBoundingClientRect().width,
            height: el.getBoundingClientRect().height,
          })),
        );

    for (const [en, zh, count, meta, naval, units, techs] of samples) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await openAt(page, `/civ/${en}`);
      const header = page.locator('header.civ-identity');
      await expect(header.locator('.civ-official')).toContainText('官方定位');
      await expect(header.locator('.civ-dlc')).toBeVisible();
      await expect(header.locator('.civ-tags .tag').first()).toBeVisible();
      await expect(page.locator('aside[aria-label="准备一局"]')).toHaveCount(1);
      const card = page.getByTestId('civ-profile-card');
      await expect(card.locator('#civ-profile-title')).toHaveText('准备一局');
      await expect(card.getByTestId('civ-profile-prep')).toContainText('本页配兵参考');
      await expect(card.getByTestId('civ-profile-formations-jump')).toContainText('推荐阵容');
      await expect(card.getByTestId('civ-profile-formations-count')).toHaveText(count);
      await expect(card.getByTestId('civ-profile-formations-meta')).toHaveText(meta);
      await expect(card.locator('#civ-profile-tools-title')).toHaveText(`带入工具实算 · ${zh}`);
      await expect(card.locator('.civ-profile-chip')).toHaveCount(0);
      await expect(card.getByTestId('civ-profile-kit-count')).toHaveCount(0);
      for (const text of [...commonForbidden, ...units, ...techs]) await expect(card).not.toContainText(text);
      for (const name of units) await expect(page.getByTestId('civ-unique-units')).toContainText(name);
      for (const name of techs) await expect(page.getByTestId('civ-unique-techs')).toContainText(name);
      for (const [testId, href] of [
        ['civ-profile-tool-builds', `#/sandbox?civ=${en}`],
        ['civ-profile-tool-production', `#/production?civ=${en}`],
        ['civ-profile-tool-train-total', `#/production?mode=train-total&civ=${en}`],
        ['civ-profile-tool-compare', `#/compare?a=${en}`],
      ] as const) {
        await expect(page.getByTestId(testId)).toHaveAttribute('href', href);
        await expect(page.locator(`a[href="${href}"]`)).toHaveCount(2);
      }
      const compareLink = page.getByTestId('civ-profile-tool-compare');
      await expect(compareLink).toContainText(naval ? '对照对手与陆战 7 维、海战 6 维' : '对照对手与陆战 7 维客观能力');
      if (!naval) await expect(compareLink).not.toContainText('海战');
      const toolRects = await readToolRects();
      expect(toolRects).toHaveLength(4);
      expect(new Set(toolRects.map((t) => t.top)).size).toBe(4);
      expect(Math.min(...toolRects.map((t) => t.height))).toBeGreaterThanOrEqual(44);
      const prepBox = await card.getByTestId('civ-profile-formations-jump').boundingBox();
      expect(prepBox!.width).toBeGreaterThanOrEqual(44);
      expect(prepBox!.height).toBeGreaterThanOrEqual(44);
      await expect(card.locator('.ds-cta-primary')).toHaveCount(0);
      await expect(card.locator('.civ-profile-tools')).toHaveAttribute('role', 'group');
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/civ/Saxons?civList=dlc%3D8');
    await page.getByTestId('civ-profile-formations-jump').click();
    await expect(page).toHaveURL(/#\/civ\/Saxons\?civList=dlc%3D8#formations$/);
    await expect(page.locator('#formations-title')).toBeFocused();
    await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('推荐阵容');
    await expect
      .poll(() =>
        page.evaluate(() => {
          const nav = document.querySelector('nav.civ-chapters');
          const title = document.querySelector('#formations-title');
          return nav && title ? title.getBoundingClientRect().top - nav.getBoundingClientRect().bottom : -999;
        }),
      )
      .toBeGreaterThanOrEqual(8);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('#civ-head-switch').click();
    const panel = page.locator('.civ-identity-actions .cp-panel');
    await expect(panel).toBeVisible();
    await panel.locator('.cp-q').fill('亚美尼亚');
    await panel.locator('[role="option"][data-civ="Armenians"]').click();
    await expect(page).toHaveURL(/#\/civ\/Armenians\?civList=dlc%3D8$/);
    await expect(page.getByTestId('civ-profile-formations-count')).toHaveText('2 套');
    await expect(page.locator('#civ-profile-tools-title')).toHaveText('带入工具实算 · 亚美尼亚');
    await expect(page.getByTestId('civ-profile-tool-builds')).toHaveAttribute('href', '#/sandbox?civ=Armenians');
    await expect(page.getByTestId('civ-profile-tool-compare')).toContainText('海战 6 维');

    await page.setViewportSize({ width: 768, height: 1024 });
    await openAt(page, '/civ/Armenians');
    await expect(page.getByTestId('civ-profile-card')).toBeVisible();
    const midTools = await readToolRects();
    expect(midTools).toHaveLength(4);
    expect(new Set(midTools.map((t) => t.top)).size).toBe(2);
    expect(Math.max(...midTools.map((t) => t.width)) - Math.min(...midTools.map((t) => t.width))).toBeLessThanOrEqual(1);
    expect(Math.min(...midTools.map((t) => t.height))).toBeGreaterThanOrEqual(44);
    await assertGeometry(page, 'mid 768');

    await page.setViewportSize({ width: 390, height: 844 });
    await openAt(page, '/civ/Saxons');
    await expect(page.getByTestId('civ-profile-card')).toBeVisible();
    await expect(page.locator('#techtree')).toBeVisible();
    const positions = await page.evaluate(() => {
      const top = (selector: string) => document.querySelector<HTMLElement>(selector)?.getBoundingClientRect().top ?? -1;
      return { kit: top('#kit'), profile: top('[data-testid="civ-profile-card"]'), tree: top('#techtree') };
    });
    expect(positions.profile).toBeGreaterThan(positions.kit);
    expect(positions.profile).toBeLessThan(positions.tree);
    await assertGeometry(page, 'narrow 390 Saxons');
  });

  test('core 加载失败时右栏持续可用无套件报错，#kit 重试恢复完整套件', async ({ page }) => {
    let failures = 0;
    await page.route(/\/assets\/core-[^/]+\.js/, async (route) => {
      if (failures < 1) {
        failures += 1;
        await route.abort();
        return;
      }
      await route.continue();
    });
    await page.goto('./#/civ/Aztecs', { waitUntil: 'domcontentloaded' });
    const card = page.getByTestId('civ-profile-card');
    await expect(page.locator('#kit [role="alert"]')).toContainText('关键兵种与科技读取失败。');
    await expect(card.locator('#civ-profile-title')).toHaveText('准备一局');
    await expect(card.getByTestId('civ-profile-formations-count')).toHaveText('2 套');
    await expect(card.getByTestId('civ-profile-formations-meta')).toHaveText('城堡、帝王时代 · 含短板与实算');
    await expect(card.getByTestId('civ-profile-kit-error')).toHaveCount(0);
    for (const forbidden of ['正在统计…', '套件暂未加载', '0 单位', '0 科技', '独特单位']) {
      await expect(card).not.toContainText(forbidden);
    }
    for (const tool of ['builds', 'production', 'train-total', 'compare']) await expect(page.getByTestId(`civ-profile-tool-${tool}`)).toBeVisible();
    const axeError = await new AxeBuilder({ page })
      .include('header.civ-identity')
      .include('[data-testid="civ-profile-card"]')
      .withRules(['color-contrast'])
      .analyze();
    expect(axeError.violations).toEqual([]);
    await page.getByRole('button', { name: '重试兵种与科技' }).click();
    await expect(page.getByTestId('civ-unique-units')).toContainText('豹勇士');
    await expect(page.getByTestId('civ-unique-techs')).toContainText('掷矛器');
    await expect(page.getByTestId('civ-unique-techs')).toContainText('荣冠战争');
    for (const name of ['豹勇士', '掷矛器', '荣冠战争']) await expect(card).not.toContainText(name);
    expect(failures).toBe(1);
  });

  test('九档宽度双主题零溢出、极窄复制浮层锚定与 Axe 对比度门禁', async ({ page }) => {
    await mockClipboard(page);
    for (const theme of ['light', 'dark'] as const) {
      for (const width of [1280, 1031, 960, 900, 390, 360, 359, 350, 320]) {
        const civEn = width === 390 ? 'Ethiopians' : width <= 360 ? 'Shu' : 'Gurjaras';
        const route = width === 390 ? '/civ/Ethiopians?civList=dlc%3D3' : width <= 360 ? '/civ/Shu' : '/civ/Gurjaras?civList=dlc%3D8';
        await page.setViewportSize({ width, height: width <= 600 ? 800 : 844 });
        await openAt(page, route, theme);
        await assertGeometry(page, `${theme} ${width}`);
        const copyBtn = page.getByTestId('civ-identity').getByRole('button', { name: '复制链接', exact: true });
        await copyBtn.hover();
        await page.waitForTimeout(130);
        await expectTipInViewport(page);
        await copyBtn.click();
        await expectCopySuccess(page, width, civEn);
        if (width === 1280 || width === 390) {
          const axe = await new AxeBuilder({ page })
            .include('header.civ-identity')
            .include('[data-testid="civ-profile-card"]')
            .withRules(['color-contrast'])
            .analyze();
          expect(axe.violations, `${theme} ${width} axe`).toEqual([]);
        }
      }
    }
  });

  test('极窄 pending 返回态隐藏列表入口且复制提示与成功浮层零溢出', async ({ page }) => {
    await mockClipboard(page);
    let releaseCore: () => void = () => undefined;
    let gate: Promise<void> | null = null;
    await page.route(/\/assets\/core-[^/]+\.js/, async (route) => {
      if (gate) await gate;
      await route.continue();
    });
    for (const width of [359, 350, 320]) {
      gate = new Promise<void>((resolve) => {
        releaseCore = resolve;
      });
      try {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('about:blank');
        await page.goto('./#/civ/Shu?civList=req%3Du%3A4', { waitUntil: 'domcontentloaded' });
        const copyBtn = page.getByTestId('civ-identity').getByRole('button', { name: '复制链接', exact: true });
        await expect(copyBtn).toBeVisible();
        await expect(page.locator('.civ-identity-actions .civ-list-link')).toHaveCount(0);
        await expect(page.locator('#kit > [role="status"]')).toContainText('正在加载兵种与科技…');
        await expect(page.getByTestId('civ-profile-card')).not.toContainText('正在统计…');
        await expect(page.getByTestId('civ-profile-formations-count')).toHaveText('1 套');
        await copyBtn.hover();
        await page.waitForTimeout(130);
        await expectTipInViewport(page);
        await copyBtn.click();
        await expectCopySuccess(page, width, 'Shu');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      } finally {
        releaseCore();
        gate = null;
      }
      await expect(page.locator('#kit [role="status"]')).toHaveCount(0);
      await expect(page.locator('#kit .kit-row').first()).toBeVisible();
    }
  });
});
