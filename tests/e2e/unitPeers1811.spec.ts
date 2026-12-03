import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function openUnit(page: Page, id: number, width = 1280, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height: width <= 430 ? 844 : 900 });
  await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
  await page.goto(`./#/unit/${id}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('#unit h1')).toBeVisible();
}

async function expectNoPageOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

async function expectPeerHeadersContained(page: Page) {
  const result = await page.locator('#unit-peers').evaluate((root) => {
    const wrap = root.querySelector<HTMLElement>('.upeers-table-wrap');
    const violations: string[] = [];
    const overlapViolations: string[] = [];
    const heads = Array.from(root.querySelectorAll<HTMLElement>('th.upeers-unit-head'));
    heads.forEach((head, columnIndex) => {
      const headRect = head.getBoundingClientRect();
      const nextRect = heads[columnIndex + 1]?.getBoundingClientRect();
      head.querySelectorAll<HTMLElement>('.upeers-head-meta, .upeers-civs').forEach((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.left < headRect.left - 1 || rect.right > headRect.right + 1) {
          violations.push(`${columnIndex}:${element.className}:${Math.round(rect.right - headRect.right)}`);
        }
        if (nextRect && rect.right > nextRect.left + 1) {
          overlapViolations.push(`${columnIndex}:${element.className}:${Math.round(rect.right - nextRect.left)}`);
        }
      });
    });
    return {
      wrapContained: wrap ? wrap.scrollWidth <= wrap.clientWidth + 1 : false,
      violations,
      overlapViolations,
    };
  });
  expect(result.wrapContained).toBe(true);
  expect(result.violations).toEqual([]);
  expect(result.overlapViolations).toEqual([]);
}

async function expectReadableMetrics(page: Page) {
  const result = await page.locator('#unit-peers').evaluate((root) => {
    const interactive = Array.from(root.querySelectorAll<HTMLElement>('a, button'));
    const minTouch = Math.min(...interactive.map((el) => Math.min(el.getBoundingClientRect().width, el.getBoundingClientRect().height)));
    const texts = Array.from(root.querySelectorAll<HTMLElement>('*')).filter((el) => (el.textContent ?? '').trim() && el.children.length === 0);
    const minFont = Math.min(...texts.map((el) => parseFloat(getComputedStyle(el).fontSize)));
    const nowrapBad = Array.from(root.querySelectorAll<HTMLElement>('.num, .nw')).filter((el) => {
      const style = getComputedStyle(el);
      return el.getBoundingClientRect().height > parseFloat(style.lineHeight) * 1.8 + 2;
    }).length;
    return { interactive: interactive.length, minTouch, minFont, nowrapBad };
  });
  expect(result.interactive).toBeGreaterThan(0);
  expect(result.minTouch).toBeGreaterThanOrEqual(43.5);
  expect(result.minFont).toBeGreaterThanOrEqual(12);
  expect(result.nowrapBad).toBe(0);
}

test('Issue 1811 长弓兵四列内容、一键 PK 与对手切换闭环', async ({ page }) => {
  await openUnit(page, 8);
  const section = page.locator('#unit-peers');
  await expect(section).toBeVisible();
  await expect(section.locator('h2')).toHaveText('同类实战对照');
  await expect(section.locator('.upeers-unit-head')).toHaveCount(4);
  await expect(section.locator('.upeers-unit-head').nth(0)).toContainText('长弓兵');
  await expect(section.locator('.upeers-unit-head').nth(1)).toContainText('弩手');
  await expect(section.locator('.upeers-unit-head').nth(2)).toContainText('精锐长弓兵');
  await expect(section.locator('.upeers-unit-head').nth(3)).toContainText('诸葛弩');
  await expect(section.locator('tbody tr')).toHaveCount(7);
  await expect(section.locator('[data-metric="cost"]')).toContainText('35');
  await expect(section.locator('[data-metric="cost"] img')).toHaveCount(8);
  await expect(section.locator('[data-metric="attack"]')).toContainText('含副弹丸，共 3 支');
  await expect(section.locator('.upeers-unit-head').nth(0)).toContainText('独特 · 不列颠');
  await expect(section.locator('.upeers-footnotes')).toContainText('目录基础值未计文明被动与科技，不代表等资源实战结果。');
  await expect(page.locator('.ud-jump button').filter({ hasText: '同类对照' })).toHaveCount(1);

  const cta = page.locator('[data-t="peers-duel-cta"]');
  await expect(cta).toHaveAttribute('href', '#/duel?a=8.Britons.3.c&b=24.Britons.3.c&m=r&bud=3000');
  await expect(section.locator('.upeers-pk-summary')).toContainText('不列颠 长弓兵');
  await page.getByRole('radio', { name: /精锐长弓兵/ }).click();
  await expect(cta).toHaveAttribute('href', '#/duel?a=8.Britons.4.f&b=530.Britons.4.f&m=r&bud=3000');
  await expect(section.locator('.upeers-pk-summary')).toContainText('精锐长弓兵');
  await cta.click();
  await expect(page).toHaveURL(/#\/duel\?a=8\.Britons\.4\.f&b=530\.Britons\.4\.f&m=r&bud=3000/);
  await expect(page.locator('#duel')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#unit-peers')).toBeVisible();
  await expectNoPageOverflow(page);
  await expectReadableMetrics(page);
});

test('Issue 1811 多形态变化格、姊妹回指与子形态 PK', async ({ page }) => {
  await openUnit(page, 1759);
  const section = page.locator('#unit-peers');
  await expect(section.locator('.upeers-form-note')).toContainText('变化');
  await expect(section.locator('[data-changed="true"]')).toHaveCount(3);
  await expect(section.locator('[data-metric="attack"]')).toContainText('近战 10');
  await expect(section.locator('[data-metric="range"]')).toContainText('近战接触攻击');
  await expect(page.locator('[data-t="peers-duel-cta"]')).toHaveAttribute('href', '#/duel?a=1759.Bengalis.3.c&b=1738.Bengalis.3.c&m=r&bud=3000');

  await openUnit(page, 1252);
  await expect(page.locator('#unit-peers .upeers-current-badge')).toHaveText('当前形态');
  await expect(page.locator('#unit-peers .upeers-unit-head').nth(1)).toContainText('保加利亚骑兵');
  await expect(page.locator('[data-t="peers-duel-cta"]')).toHaveAttribute('href', '#/duel?a=1252.Bulgarians.3.c&b=1225.Bulgarians.3.c&m=r&bud=3000');
  await expect(page.locator('#unit-peers [data-metric="cost"]')).toContainText('归属原单位');
  await expect(page.locator('[data-t="peers-dismount-note"]')).toContainText('阵亡单向生成，不可重新上马；训练建筑与造价归属骑乘原单位。');
});

test('Issue 1811 翼骑兵辨名双向承接且相关区无旧链接', async ({ page }) => {
  const reason = '通用单位 Hussar 的官方名就叫「翼骑兵」，和波兰翼骑兵只差两个字';
  await openUnit(page, 441);
  await expect(page.locator('#unit h1 .civnote')).toHaveText('柏柏尔等 30 个文明');
  await expect(page.locator('#unit-related [data-t="conf-link"]')).toHaveCount(0);
  const notice = page.locator('[data-t="peers-confusable"]');
  await expect(notice).toContainText('别和 波兰翼骑兵（Winged Hussar）混淆');
  await expect(notice).toContainText(reason);
  await expect(page.locator('[data-t="peers-confusable-link"]')).toHaveAttribute('href', '#/unit/1707');
  await page.locator('[data-t="peers-confusable-link"]').click();
  await expect(page).toHaveURL(/#\/unit\/1707/);
  await expect(page.locator('#unit h1 .civnote')).toHaveText('立陶宛等 2 个文明');
  await expect(page.locator('[data-t="peers-confusable"]')).toContainText('别和 翼骑兵（Hussar）混淆');
  await expect(page.locator('[data-t="peers-confusable-link"]')).toHaveAttribute('href', '#/unit/441');
});

test('Issue 1811 宗教诚实态与牧师战士手动入口', async ({ page }) => {
  await openUnit(page, 125);
  await expect(page.locator('#unit-peers tbody tr')).toHaveCount(6);
  await expect(page.locator('#unit-peers')).toContainText('无普通攻击');
  await expect(page.locator('[data-t="peers-duel-unavailable"]')).toContainText('当前单位无普通攻击，单位 PK 模型无法计算招降胜负。');
  await expect(page.locator('[data-t="peers-duel-cta"]')).toHaveCount(0);

  await openUnit(page, 1811);
  await expect(page.locator('[data-t="peers-duel-unavailable"]')).toContainText('牧师战士具备近战攻击');
  await expect(page.locator('[data-t="peers-duel-manual"]')).toHaveAttribute('href', '#/duel?a=1811.Armenians.3.c');
});

test('Issue 1811 免费召唤替算提示与排除项零渲染', async ({ page }) => {
  await openUnit(page, 1260);
  await expect(page.locator('#unit-peers')).toContainText('免费召唤（无训练价）');
  await expect(page.locator('[data-t="peers-free-summon-note"]')).toContainText('城堡训练的精锐钦察');
  await expect(page.locator('[data-t="peers-duel-cta"]')).toHaveAttribute('href', '#/duel?a=1233.Cumans.4.f&b=474.Cumans.4.f&m=r&bud=3000');

  await openUnit(page, 83);
  await expect(page.locator('#unit-peers')).toHaveCount(0);
  await expect(page.locator('.ud-jump button').filter({ hasText: '同类对照' })).toHaveCount(0);
  expect(await page.evaluate(() => document.getElementById('unit-peers'))).toBeNull();
});

test('Issue 1811 跨代标杆、通用单文明表头与巨型投石机脚注', async ({ page }) => {
  await openUnit(page, 46);
  const anchorHead = page.locator('#unit-peers .upeers-unit-head').nth(1);
  await expect(anchorHead).toContainText('跨代标杆');
  await expect(anchorHead.locator('.upeers-role-badge')).toHaveCount(0);
  await expect(anchorHead.locator('.upeers-cross-badge')).toHaveCount(1);
  await expect(anchorHead.locator('.upeers-cross-badge')).toContainText('跨代标杆');
  await expect(anchorHead.locator('.upeers-age')).toHaveClass(/is-cross-age/);

  await openUnit(page, 440);
  const peerCrossHead = page.locator('#unit-peers .upeers-unit-head').filter({ has: page.locator('.upeers-cross-badge') });
  await expect(peerCrossHead).toHaveCount(1);
  await expect(peerCrossHead.locator('.upeers-role-badge')).toHaveText('同类竞品');
  await expect(peerCrossHead.locator('.upeers-cross-badge')).toHaveCount(1);
  await expect(peerCrossHead.locator('.upeers-cross-badge')).toContainText('跨代');
  await expect(peerCrossHead.locator('.upeers-cross-badge')).not.toContainText('标杆');
  await expect(peerCrossHead.locator('.upeers-age')).toHaveClass(/is-cross-age/);

  await openUnit(page, 1786);
  await expect(page.locator('#unit-peers .upeers-unit-head').nth(0)).toContainText('通用 · 西西里');

  await openUnit(page, 331);
  await expect(page.locator('#unit-peers .upeers-footnotes')).toContainText('巨型投石机目录护甲与移速为打包态记录，攻击与射程为展开态记录。');
});

test('Issue 1811 R1 960：区域文明摘要列内换行且桌面无裁切横滚', async ({ page }) => {
  for (const id of [873, 1759]) {
    await openUnit(page, id, 960);
    await page.setViewportSize({ width: 960, height: 800 });
    await expectNoPageOverflow(page);
    await expectPeerHeadersContained(page);
  }
});

for (const width of [1280, 960, 390, 360] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`Issue 1811 ${width} ${theme}：对比度、整页溢出、字号、触控与数字折行`, async ({ page }) => {
      await openUnit(page, 1759, width, theme);
      await expectNoPageOverflow(page);
      await expectReadableMetrics(page);
      const axe = await new AxeBuilder({ page }).include('#unit-peers').withRules(['color-contrast']).analyze();
      expect(axe.violations, JSON.stringify(axe.violations)).toEqual([]);
    });

for (const width of [390, 360] as const)
  test(`Issue 1811 ${width}：表内局部横滚与左侧指标列吸顶`, async ({ page }) => {
    await openUnit(page, 1759, width);
    const wrap = page.locator('.upeers-table-wrap');
    await expect(wrap).toBeVisible();
    const before = await wrap.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
    expect(before.sw).toBeGreaterThan(before.cw);
    await wrap.evaluate((el) => {
      el.scrollLeft = 220;
    });
    expect(await wrap.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    const sticky = await wrap.evaluate((el) => {
      const metric = el.querySelector('th.upeers-metric-cell');
      if (!metric) return null;
      return { wrapLeft: el.getBoundingClientRect().left, metricLeft: metric.getBoundingClientRect().left };
    });
    expect(sticky).not.toBeNull();
    expect(Math.abs(sticky!.metricLeft - sticky!.wrapLeft)).toBeLessThanOrEqual(2);
    await expectNoPageOverflow(page);
  });
