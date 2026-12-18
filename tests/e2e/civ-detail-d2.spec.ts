import type { Route } from '@playwright/test';
import civs from '../../data/game/civs.json' with { type: 'json' };
import { civArchSet } from '../../src/domain/civArchitecture';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, pickCiv, test, type Page } from './fixtures';

const bodyUnitLinks = '[data-testid="civ-unique-units"] > a.kit-row';
const bodyTechLinks = '[data-testid="civ-unique-techs"] > a.kit-row';

async function readUniqueOrder(page: Page) {
  const read = (selector: string) => page.locator(selector).evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? ''));
  const bodyUnits = await read(bodyUnitLinks);
  const bodyTechs = await read(bodyTechLinks);
  return [...bodyUnits, ...bodyTechs];
}

async function holdChunk(page: Page, pattern: RegExp) {
  let release!: () => void;
  let requests = 0;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route: Route) => {
    requests += 1;
    await held;
    await route.continue();
  });
  return {
    wait: () => expect.poll(() => requests, '必须实际拦截目标分包').toBe(1),
    release,
    dispose: async () => {
      release();
      await page.unrouteAll({ behavior: 'wait' });
    },
  };
}

test('D2-1 全部文明页头事实同步、快捷入口清零与正文独特组唯一', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const civ of civs) {
    await openHash(`/civ/${civ.en}`, { ready: bodyUnitLinks, viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-testid="civ-unique-shortcuts"]')).toHaveCount(0);
    await expect(page.locator('.civ-official > span:not(.sr-only)')).toHaveText(civ.desc);
    await expect(page.locator('.civ-tags')).toHaveCount(0);
    await expect(page.locator('.civ-identity')).not.toContainText('目录分类');
    const facts = page.locator('[data-testid="civ-identity-facts"]');
    await expect(facts).toContainText('建筑风格');
    await expect(facts).toContainText(civArchSet(civ.archSet)?.zh ?? '');
    await expect(facts).toContainText('文明加成');
    await expect(facts).toContainText(`${civ.bon.length} 条`);
    if (civ.tb) await expect(facts).toContainText('团队加成');
    await expect(facts).not.toContainText(/数据版本|DE\s*\d+/);
    const order = await readUniqueOrder(page);
    expect(order.length, `${civ.en} 正文独特单位与独特科技不得为空`).toBeGreaterThan(0);
    expect(new Set(order).size, `${civ.en} 正文独特入口不得重复精锐或混入区域单位`).toBe(order.length);
    if (civ.en === 'Franks') await expect(page.locator('.civ-dlc')).toContainText('国王时代');
  }

  for (const en of ['Chinese', 'Franks', 'Gurjaras', 'Ethiopians', 'Wu']) {
    await openHash(`/civ/${en}`, { ready: bodyUnitLinks, viewport: { width: 360, height: 760 } });
    await expect(page.locator('[data-testid="civ-unique-shortcuts"]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page, `${en} 360px 页头与正文零横溢`);
    await expect(page.locator('.civ-identity-panel')).toBeVisible();
    await expect(page.locator('[data-testid="civ-unique-units"]')).toBeVisible();
  }
});

test('D2-2 键盘切换文明、保留/降级返回与单位、科技、比较目的地', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/civ/Britons?civList=q%3DBohemians', { ready: '#detail h1', viewport: { width: 1280, height: 900 } });
  const trigger = page.locator('#civ-head-switch');

  // 取消选择：Esc 关闭并回焦触发器。
  await trigger.focus();
  await page.keyboard.press('Enter');
  const panel = page.locator('.cp-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.cp-q')).toBeFocused();
  const panelBox = await panel.boundingBox();
  expect(panelBox).not.toBeNull();
  expect(panelBox!.x).toBeGreaterThanOrEqual(0);
  expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(1280);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // 纯键盘先选中国，再切法兰克；筛选来路参数在两次切换后保留。
  await page.keyboard.press('Enter');
  await expect(panel.locator('.cp-q')).toBeFocused();
  await page.keyboard.type('Chinese');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/civ\/Chinese\?civList=/);
  await expect(page.locator('#detail h1')).toContainText('中国');
  await expect(page.locator('[data-testid="civ-identity-facts"]')).toContainText('东亚');
  await expect(page.locator('[data-testid="civ-unique-units"]')).toContainText('诸葛弩');

  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(panel.locator('.cp-q')).toBeFocused();
  await page.keyboard.type('Franks');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/civ\/Franks\?civList=/);
  await expect(page.locator('#detail h1')).toContainText('法兰克');
  expect(hashParams(page).get('civList')).toBe('q=Bohemians');
  await expect(page.locator('[data-testid="civ-identity-facts"]')).toContainText('西欧');
  await expect(page.locator('[data-testid="civ-unique-units"]')).toContainText('掷斧兵');
  await expect(page.locator('[data-testid="civ-unique-units"]')).not.toContainText('诸葛弩');

  // 有效筛选回程与无效降级。
  await page.getByRole('link', { name: '返回筛选结果', exact: true }).click();
  await expect(page).toHaveURL(/#\/civs\?q=Bohemians/);
  await openHash('/civ/Franks?civList=bad', { ready: '#detail h1' });
  await expect(page.locator('#civ-list-return-note')).toHaveText('原筛选条件无法恢复，将打开全部文明。');
  const listLink = page.getByRole('link', { name: '文明列表', exact: true });
  await expect(listLink).toHaveAttribute('aria-describedby', 'civ-list-return-note');
  await openHash('/civ/Franks', { ready: '#detail h1' });
  await expect(page.locator('#civ-list-return-note')).toHaveCount(0);

  // 正文独特单位与独特科技目的地保持精确；页头不再提供重复快捷入口或已下线对比入口。
  await expect(page.locator(bodyUnitLinks).first()).toHaveAttribute('href', '#/unit/281?civ=Franks');
  await page.locator(bodyUnitLinks).first().click();
  await expect(page).toHaveURL(/#\/unit\/281\?civ=Franks$/);
  await expect(page.locator('#detail h1, #unit h1').first()).toBeVisible();

  await openHash('/civ/Franks', { ready: bodyTechLinks });
  await expect(page.locator(bodyTechLinks).first()).toHaveAttribute('href', '#/tech/1496');
  await page.locator(bodyTechLinks).first().click();
  await expect(page).toHaveURL(/#\/tech\/1496$/);
  await expect(page.locator('#tech h1')).toBeVisible();

  await openHash('/civ/Franks', { ready: '#detail h1' });
  await expect(page.getByTestId('civ-head-compare')).toHaveCount(0);
});

test('D2-3 科技树键盘直达、逐章当前项、依据/日志/阵容与四类实算参数', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/civ/Franks', { ready: '#detail h1', viewport: { width: 1280, height: 900 } });
  const cta = page.getByTestId('civ-head-techtree');
  await cta.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/civ\/Franks#techtree$/);
  await expect(page.locator('#techtree')).toBeFocused();
  await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('科技树');
  await expect(page.locator('.tree-pane[data-tree-civ="Franks"] .tree .tcell').first()).toBeVisible({ timeout: 15_000 });

  // 刷新后仍按锚点停在科技树，章节条不遮卡顶。
  await page.reload();
  await expect(page.locator('.tree-pane[data-tree-civ="Franks"] .tree .tcell').first()).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const nav = document.querySelector('nav.civ-chapters')!.getBoundingClientRect();
        const section = document.querySelector('#techtree')!.getBoundingClientRect();
        return { clear: section.top >= nav.bottom - 1, top: section.top, bottom: nav.bottom };
      }),
    )
    .toMatchObject({ clear: true });

  // 桌面逐章当前项与同锚重复点击。
  const chapters = [
    ['identity', '概览'],
    ['bonuses', '加成'],
    ['kit', '兵种与科技'],
    ['techtree', '科技树'],
    ['patches', '更新日志'],
    ['more', '工具 · 阵容推荐'],
  ] as const;
  for (const [id, label] of chapters) {
    await page.locator('nav.civ-chapters a', { hasText: label }).click();
    await expect(page).toHaveURL(new RegExp(`#\\/civ\\/Franks#${id}$`));
    await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText(label);
  }
  await page.locator('nav.civ-chapters a', { hasText: '科技树' }).click();
  await page.locator('nav.civ-chapters a', { hasText: '科技树' }).click();
  await expect(page.locator('#techtree')).toBeFocused();
  await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('科技树');

  // 手机章节条只内部横移，不产生页面横溢；末项仍可点击成为当前项。
  await openHash('/civ/Franks', { ready: '#detail h1', viewport: { width: 390, height: 760 } });
  const navMetrics = await page.locator('nav.civ-chapters').evaluate((el) => ({ client: el.clientWidth, scroll: el.scrollWidth }));
  expect(navMetrics.scroll).toBeGreaterThan(navMetrics.client);
  await page.locator('nav.civ-chapters a', { hasText: '工具 · 阵容推荐' }).click();
  await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('工具 · 阵容推荐');
  await expectNoHorizontalOverflow(page);

  // 加成依据弹窗 Esc 回焦。
  await openHash('/civ/Britons', { ready: '[data-bonus-id="Britons-0"]', viewport: { width: 1280, height: 900 } });
  const evidenceTrigger = page.locator('[data-bonus-id="Britons-0"]').getByRole('button', { name: /作用与依据/u });
  await evidenceTrigger.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(evidenceTrigger).toBeFocused();

  // 更新日志日期与官方链接。
  await openHash('/civ/Chinese#patches', { ready: '[data-testid="civ-patches"] .et-group' });
  const patches = page.getByTestId('civ-patches');
  await expect(patches.locator('.et-vdate').first()).toHaveText(/^\d{4}-\d{2}-\d{2}$/);
  await expect(patches.locator('a.et-vtag.is-link').first()).toHaveAttribute('href', /^https:\/\/www\.ageofempires\.com\/news\//);

  // 魏旧阵容锚点单向迁至独立工具 #/formations（默认落帝王首路），文明详情本身不再包含 #formations 章节。
  await openHash('/civ/Wei#formations', { ready: '#formation-wei-heavy-cavalry-heavy-scorpion' });
  await expect(page).toHaveURL(/#\/formations\?civ=Wei$/);
  await expect(page.locator('#formation-wei-heavy-cavalry-heavy-scorpion')).toBeVisible();
  const formations = page.getByTestId('formations-result');
  await expect(formations.getByTestId('fm-gold-slider')).toHaveAttribute('data-tier', 'high');
  await formations.getByTestId('fm-gold-tick-balanced').click();
  await expect(formations.locator('#formation-wei-heavy-cavalry-elite-skirmisher')).toBeVisible();
  await expect(formations.getByTestId('fm-roster-list')).toBeVisible();
  const weiDuelHref = await formations.locator('#fm-duel').getAttribute('href');
  expect(weiDuelHref).toMatch(/^#\/duel\?m=mix&/);
  expect(weiDuelHref).not.toContain('mb=');
  await expect(formations.locator('#fm-production-confirm')).toHaveAttribute('data-production-href', /\/production\?civ=Wei/);

  // 页末工具区 4 项与右栏 3 项顺序和参数完全一致，右栏不再包含阵容预热区或已下线对比入口。
  await openHash('/civ/Franks', { ready: '#detail h1' });
  await expect(page.locator('#formations')).toHaveCount(0);
  await expect(page.locator('[data-testid="civ-profile-prep"]')).toHaveCount(0);
  const expectedTools = [
    ['civ-tool-builds', '#/sandbox?civ=Franks'],
    ['civ-tool-production', '#/production?civ=Franks'],
    ['civ-tool-train-total', '#/production?mode=train-total&civ=Franks'],
    ['civ-tool-formations', '#/formations?civ=Franks'],
  ] as const;
  expect(expectedTools).toHaveLength(4);
  for (const [testId, href] of expectedTools) await expect(page.getByTestId(testId)).toHaveAttribute('href', href);
  await expect(page.locator('.civ-more-lead')).toHaveText('只带入法兰克，不预设地图、时代、资源、科技或兵量。');
  await expect(page.locator('.civ-more-notes p')).toHaveCount(1);
  await expect(page.locator('.civ-more-notes p').first()).toHaveText('阵容推荐默认显示帝王时代，可切换时代和调整兵量。');
  const expectedProfileTools = [
    ['civ-profile-tool-builds', '#/sandbox?civ=Franks'],
    ['civ-profile-tool-production', '#/production?civ=Franks'],
    ['civ-profile-tool-train-total', '#/production?mode=train-total&civ=Franks'],
  ] as const;
  expect(expectedProfileTools).toHaveLength(3);
  for (const [testId, href] of expectedProfileTools) await expect(page.getByTestId(testId)).toHaveAttribute('href', href);
  await expect(page.getByTestId('civ-profile-tool-compare')).toHaveCount(0);
});

test.describe('D2-4 复制回退与 core/tree 分层失败恢复（允许预期分包错误）', () => {
  test.use({ allowConsoleErrors: true });

  test('复制成功提示、拒绝回退真实占位、切换文明重置', async ({ page, openHash }) => {
    await page.addInitScript(() => {
      const copied: string[] = [];
      Object.defineProperty(window, '__copiedLinks', { configurable: true, value: copied });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (text: string) => {
            copied.push(text);
            return Promise.resolve();
          },
        },
      });
    });
    await openHash('/civ/Franks', { ready: '#detail h1', viewport: { width: 1280, height: 900 } });
    const copyButton = page.getByRole('button', { name: '复制链接', exact: true });
    await copyButton.click();
    await expect(page.locator('.detail-copy-toast')).toContainText('链接已复制');
    expect(await page.evaluate(() => (window as unknown as { __copiedLinks: string[] }).__copiedLinks.length)).toBe(1);
    await expect(page.locator('.detail-copy-toast')).toHaveCount(0, { timeout: 3_000 });

    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
      });
    });
    await copyButton.click();
    const fallback = page.locator('.detail-copy-fallback');
    await expect(fallback).toBeVisible();
    await expect(fallback).toContainText('请复制页面链接');
    const input = fallback.locator('input');
    await expect(input).toHaveAttribute('readonly', '');
    await expect(input).toHaveValue(/\/civ\/Franks\//);
    const geometry = await page.evaluate(() => {
      const fallbackBox = document.querySelector('.detail-copy-fallback')!.getBoundingClientRect();
      const heroBox = document.querySelector('.civ-identity .dh-hero-body')!.getBoundingClientRect();
      return {
        fallbackBottom: fallbackBox.bottom,
        heroTop: heroBox.top,
        position: getComputedStyle(document.querySelector('.detail-copy-fallback')!).position,
      };
    });
    expect(geometry.position).toBe('static');
    expect(geometry.fallbackBottom).toBeLessThanOrEqual(geometry.heroTop);
    await input.click();
    const selection = await input.evaluate((el) => ({
      start: (el as HTMLInputElement).selectionStart,
      end: (el as HTMLInputElement).selectionEnd,
      length: (el as HTMLInputElement).value.length,
    }));
    expect(selection).toEqual({ start: 0, end: selection.length, length: selection.length });

    await pickCiv(page, '#civ-head-switch', 'Japanese');
    await expect(page.locator('#detail h1')).toContainText('日本');
    await expect(fallback).toHaveCount(0);
  });

  test('core 延迟只保留一处正文播报，恢复后正文独特组完整', async ({ page, openHash }) => {
    const coreGate = await holdChunk(page, /\/assets\/core-[^/]+\.js(?:\?.*)?$/);
    try {
      await openHash('/civ/Franks', { ready: '#detail h1', viewport: { width: 390, height: 760 } });
      await coreGate.wait();
      await expect(page.locator('[data-testid="civ-unique-shortcuts"]')).toHaveCount(0);
      await expect(page.locator('#kit [role="status"]')).toHaveCount(1);
      await expect(page.locator('#kit [role="status"]')).toHaveText('正在加载兵种、科技和建筑…');
      await expect(page.locator('[data-testid="civ-unique-units"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="civ-regional-buildings"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="civ-identity-facts"]')).toContainText('西欧');
      coreGate.release();
      await expect(page.locator(bodyUnitLinks).first()).toBeVisible();
      const order = await readUniqueOrder(page);
      expect(new Set(order).size).toBe(order.length);
    } finally {
      await coreGate.dispose();
    }
  });

  test('core 失败单警告、原生重试聚焦恢复；trees 单独失败保留详情', async ({ page, openHash }) => {
    let failCore = true;
    await page.route(/\/assets\/core-[^/]+\.js(?:\?.*)?$/, async (route) => {
      if (failCore) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await openHash('/civ/Franks', { ready: '#detail h1', viewport: { width: 390, height: 760 } });
    await expect(page.locator('[data-testid="civ-unique-shortcuts"]')).toHaveCount(0);
    await expect(page.locator('#kit [role="alert"]')).toHaveCount(1);
    await expect(page.locator('#kit [role="alert"]')).toContainText('兵种、科技和建筑加载失败。');
    await expect(page.locator('#kit')).not.toContainText('正在加载兵种、科技和建筑');
    await expect(page.locator('#bonuses')).toBeVisible();
    await expect(page.getByRole('link', { name: '前往重试', exact: true })).toHaveCount(0);
    await expect(page.locator('[data-testid="civ-identity-facts"]')).toContainText('西欧');

    failCore = false;
    await page.getByRole('button', { name: '重新加载', exact: true }).click();
    await expect(page.locator(bodyUnitLinks).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#civ-kit-title')).toBeFocused();
    const order = await readUniqueOrder(page);
    expect(new Set(order).size).toBe(order.length);
    await page.locator('nav.civ-chapters a', { hasText: '概览' }).click();
    await expect(page).toHaveURL(/#\/civ\/Franks#identity$/);
    await expect(page.locator('[data-testid="civ-unique-units"]')).toContainText('掷斧兵');
    await page.unrouteAll({ behavior: 'wait' });

    await page.route(/\/assets\/trees-[^/]+\.js(?:\?.*)?$/, (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }));
    await page.goto('about:blank');
    await openHash('/civ/Franks', { ready: '#detail h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#techtree')).toContainText('科技树资料加载失败，页面其他内容仍可查看。', { timeout: 15_000 });
    await expect(page.locator('[data-testid="civ-unique-shortcuts"]')).toHaveCount(0);
    await expect(page.locator(bodyUnitLinks).first()).toBeVisible();
    await expect(page.locator('[data-testid="civ-regional-units"]')).toBeVisible();
    await expect(page.locator('#bonuses')).toContainText('骑乘单位从封建时代开始生命值');
  });
});

test('D2-5 双主题边界宽度零横溢、数字不折行、目标热区与 Tab 焦点', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const widths = [360, 390, 600, 601, 720, 721, 900, 901, 1100, 1101, 1440] as const;
  const targetSelector = [
    '.civ-top-actions a',
    '.civ-top-actions button',
    '.civ-primary-actions a',
    '#kit a',
    '.civ-profile-card .civ-tool-link',
    '.civ-more-tools a',
  ].join(',');

  await openHash('/civ/Wu', { ready: bodyUnitLinks, viewport: { width: widths[0], height: 820 }, theme: 'light', waitFonts: true });
  for (const width of widths) {
    await page.setViewportSize({ width, height: 820 });
    await page.waitForTimeout(80);
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      if (width <= 720) {
        const heroX = await page.locator('.civ-identity .dh-hero-body').evaluate((el) => el.getBoundingClientRect().left);
        expect(Math.round(heroX), `${width}px 手机页边`).toBe(width <= 374 ? 16 : 20);
      }
      await expectNoHorizontalOverflow(page, `${width}px ${theme} 页面零横溢`);
      for (const scope of ['.civ-identity', '.civ-kit', '.civ-profile-card', '.civ-more'])
        await expectNoWrappedNums(page, scope, `${width}px ${theme} ${scope} 数字与单位不折行`);
      if (width === 360 || width === 1440) await expectAxeClean(page, { include: '.civ-identity', label: `${width}px ${theme} 身份卡无障碍与对比度` });
      const tooSmall = await page.locator(targetSelector).evaluateAll((els) =>
        els
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44);
          })
          .map((el) => ({ text: (el.textContent ?? '').trim(), box: el.getBoundingClientRect().toJSON() })),
      );
      expect(tooSmall, `${width}px ${theme} 常用目标至少 44×44`).toEqual([]);

      // 用真实 Tab 到达页头切换器，验证键盘焦点环可见且宽度达到 2px；后续断点沿用同一键盘焦点。
      let reached = await page.evaluate(() => document.activeElement?.id === 'civ-head-switch');
      for (let step = 0; step < 40 && !reached; step += 1) {
        await page.keyboard.press('Tab');
        reached = await page.evaluate(() => document.activeElement?.id === 'civ-head-switch');
      }
      expect(reached, `${width}px ${theme} Tab 可到达切换文明`).toBe(true);
      const focusRing = await page.locator('#civ-head-switch').evaluate((el) => {
        const style = getComputedStyle(el);
        return { outlineWidth: Number.parseFloat(style.outlineWidth), outlineStyle: style.outlineStyle, boxShadow: style.boxShadow };
      });
      expect(focusRing.outlineStyle !== 'none' && focusRing.outlineWidth >= 2, `${width}px ${theme} 焦点环清晰：${JSON.stringify(focusRing)}`).toBe(true);
    }
  }
});
