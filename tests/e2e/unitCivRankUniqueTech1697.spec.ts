/** Issue 1697：单位各文明满科技对照独特科技披露双宽 E2E。 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

async function open(page: Page, hash: string, width: number, height: number, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height });
  await page.goto(`./#${hash}`);
  await page.evaluate((mode) => {
    window.localStorage.setItem('aoe2-theme', mode);
    document.documentElement.setAttribute('data-theme', mode);
  }, theme);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('#unit h1')).toBeVisible();
  await expect(page.locator('#unit-civ-rank .ucr-table')).toBeVisible();
  return page.locator('#unit-civ-rank');
}

async function expandAll(sec: Locator) {
  const more = sec.locator('.ucr-more-btn').filter({ hasText: '显示其余' });
  if (await more.count()) await more.click();
}

const research = (sec: Locator, id: number) => sec.locator(`[data-rank-content="research:${id}"]`);

async function expectOverflowAndNums(page: Page) {
  const result = await page.evaluate(() => {
    const root = document.getElementById('unit-civ-rank');
    const wrapped: string[] = [];
    for (const el of root?.querySelectorAll<HTMLElement>('.num.nw') ?? []) {
      const tops = new Set(
        Array.from(el.getClientRects())
          .filter((r) => r.width > 0)
          .map((r) => Math.round(r.top)),
      );
      if (tops.size > 1) wrapped.push((el.textContent ?? '').trim());
    }
    return { scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, wrapped };
  });
  expect(result.scrollW - result.innerW, `横向溢出；折行数字：${result.wrapped.join('|')}`).toBeLessThanOrEqual(0);
  expect(result.wrapped).toEqual([]);
}

test('#1697 桌面 1280：死士/马镫披露、键盘 aria-controls 闭环、负例与时代清理', async ({ page }) => {
  const errors = trackErrors(page);
  const sec = await open(page, '/unit/546', 1280, 900);
  await expandAll(sec);
  await expect(sec.getByText('「缺」和「科技齐全」仅指通用及区域科技。')).toBeVisible();

  const malians = sec.locator('tr[data-civ="Malians"]').first();
  const deadly = malians.locator('[data-t="ucr-utech-btn"]');
  await expect(deadly).toHaveCount(1);
  await expect(deadly).toContainText('死士');
  await expect(deadly).toContainText('需研究 · 死士');
  const target = (await deadly.getAttribute('aria-controls'))!;
  const shell = sec.locator(`[id="${target}"]`);
  await expect(shell).toHaveCount(1);
  await expect(shell).toBeHidden();
  await expect(malians).toContainText('缺 鼓风炉');

  await deadly.focus();
  await expect(deadly).toBeFocused();
  await page.keyboard.press('Enter');
  const detail = research(sec, 577);
  await expect(detail).toBeVisible();
  await expect(deadly).toHaveAttribute('aria-controls', target);
  await expect(deadly).toHaveAttribute('aria-expanded', 'true');
  await expect(detail).toContainText('死士');
  await expect(detail).toContainText('帝王时代 · 城堡');
  await expect(detail).toContainText('仅切换这项科技，其余条件相同。');
  await expect(detail.locator('[data-metric="atk"]')).toContainText('攻击');
  await expect(detail.locator('[data-metric="atk"]')).toContainText('9');
  await expect(detail.locator('[data-metric="atk"]')).toContainText('14');
  await expect(detail.locator('[data-metric="dps"]')).toContainText('裸 DPS（推算）');
  await expect(detail.locator('[data-metric="dps"]')).toContainText('4.50');
  await expect(detail.locator('[data-metric="dps"]')).toContainText('7.00');

  await page.keyboard.press('Space');
  await expect(deadly).toBeFocused();
  await expect(deadly).toHaveAttribute('aria-expanded', 'false');
  await expect(deadly).toHaveAttribute('aria-controls', target);
  await expect(shell).toBeHidden();
  await expect(detail).toHaveCount(0);

  const bulgarianBtn = sec.locator('tr[data-civ="Bulgarians"]').first().locator('[data-t="ucr-utech-btn"]');
  await bulgarianBtn.click();
  const stirrupsDetail = research(sec, 685);
  await expect(stirrupsDetail).toContainText('城堡时代 · 城堡');
  await expect(stirrupsDetail.locator('[data-metric="rof"]')).toContainText('攻击间隔');
  await expect(stirrupsDetail.locator('[data-metric="rof"]')).toContainText('2.00 秒');
  await expect(stirrupsDetail.locator('[data-metric="rof"]')).toContainText('1.50 秒');
  await expect(stirrupsDetail.locator('[data-metric="dps"]')).toContainText('5.50');
  await expect(stirrupsDetail.locator('[data-metric="dps"]')).toContainText('7.33');

  await expect(sec.locator('tr[data-civ="Mongols"]').first().locator('[data-t="ucr-utech-btn"]')).toHaveCount(0);
  await expect(sec.locator('tr[data-civ="Burmese"]').first().locator('[data-t="ucr-utech-btn"]')).toHaveCount(0);
  await expect(sec.locator('tr[data-civ="Burmese"]').first().locator('[data-t="ucr-modeled-tag"]')).toHaveCount(1);

  await sec.getByRole('radio', { name: '城堡时代' }).click();
  await expandAll(sec);
  await expect(sec.locator('tr[data-civ="Malians"]').first().locator('[data-t="ucr-utech-btn"]')).toHaveCount(0);
  await expect(sec.locator('tr[data-civ="Bulgarians"]').first().locator('[data-t="ucr-utech-btn"]')).toHaveCount(1);
  await expect(sec.locator('[data-t="ucr-utech-detail"]')).toHaveCount(0);
  await expectOverflowAndNums(page);
  expect(errors).toEqual([]);
});

test('#1697 桌面：反曲弓/丝护甲/博格斯维加尔、古吉拉双组单展开替换与葡萄牙唯一命中', async ({ page }) => {
  const errors = trackErrors(page);
  let sec = await open(page, '/unit/39', 1280, 900);
  await expandAll(sec);
  await sec.locator('tr[data-civ="Magyars"]').first().locator('[data-t="ucr-utech-btn"]').click();
  const recurve = research(sec, 515);
  await expect(recurve.locator('[data-metric="atk"]')).toContainText('11');
  await expect(recurve.locator('[data-metric="rng"]')).toContainText('8');
  await expect(recurve.locator('[data-metric="dps"]')).toContainText('6.11');

  // 搜索使展开行不可见后幂等清理；恢复搜索时不复活旧展开。
  await sec.locator('#ucr-search').fill('鞑靼');
  await expect(research(sec, 515)).toHaveCount(0);
  await expect(sec.locator('tr[data-civ="Magyars"]')).toHaveCount(0);
  await sec.locator('#ucr-search').fill('');
  await expandAll(sec);
  const magyarBtn = sec.locator('tr[data-civ="Magyars"]').first().locator('[data-t="ucr-utech-btn"]');
  await expect(magyarBtn).toHaveAttribute('aria-expanded', 'false');
  await magyarBtn.click();
  await expect(research(sec, 515)).toBeVisible();

  await sec.locator('tr[data-civ="Tatars"]').first().locator('[data-t="ucr-utech-btn"]').click();
  const silk = research(sec, 687);
  await expect(silk.locator('[data-metric="ma"]')).toContainText('近甲');
  await expect(silk.locator('[data-metric="pa"]')).toContainText('远甲');
  await expect(research(sec, 515)).toHaveCount(0);

  sec = await open(page, '/unit/873', 1280, 900);
  await expandAll(sec);
  const row = sec.locator('tr[data-civ="Gurjaras"]').first();
  const btns = row.locator('[data-t="ucr-utech-btn"]');
  await expect(btns).toHaveCount(2);
  await btns.nth(0).click();
  await expect(research(sec, 835)).toContainText('有效总价');
  await btns.nth(1).click();
  await expect(research(sec, 835)).toHaveCount(0);
  await expect(research(sec, 836)).toContainText('近甲');
  await expect(btns.nth(1)).toBeFocused();

  sec = await open(page, '/unit/420', 1280, 900);
  await expandAll(sec);
  const portugal = sec.locator('tr[data-civ="Portuguese"]').first();
  await expect(portugal.locator('[data-t="ucr-utech-btn"]')).toHaveCount(1);
  await portugal.locator('[data-t="ucr-utech-btn"]').click();
  const world = research(sec, 1404);
  await expect(world).toContainText('环游世界');
  await expect(world).toContainText('训练时间');
  await expect(world.locator('[data-metric="bt"]')).toContainText('46.0 秒');
  await expect(world.locator('[data-metric="bt"]')).toContainText('34.5 秒');

  sec = await open(page, '/unit/492', 1280, 900);
  await expandAll(sec);
  const vikings = sec.locator('tr[data-civ="Vikings"]').first();
  await expect(vikings).toContainText('缺 扳指');
  await vikings.locator('[data-t="ucr-utech-btn"]').click();
  await expect(research(sec, 49)).toContainText('博格斯维加尔');
  expect(errors).toEqual([]);
});

test('#1697 移动 390 深色：纯文本标签、行末一次展开两组、火枪手唯一射程与 axe/溢出', async ({ page }) => {
  const errors = trackErrors(page);
  let sec = await open(page, '/unit/873', 390, 844, 'dark');
  await expandAll(sec);
  const row = sec.locator('tr[data-civ="Gurjaras"]').first();
  await expect(row.locator('[data-t="ucr-utech-btn"]')).toHaveCount(0);
  await expect(row.locator('[data-t="ucr-utech-text"]')).toHaveCount(2);
  await expect(row.locator('[data-t="ucr-utech-text"]')).toContainText(['需研究 · 刹帝利', '需研究 · 边防部队']);

  const exp = row.locator('button.ucr-exp-btn');
  const target = (await exp.getAttribute('aria-controls'))!;
  const detail = sec.locator(`[id="${target}"]`);
  await expect(detail).toHaveCount(1);
  await expect(detail).toBeHidden();
  await exp.click();
  await expect(exp).toHaveAttribute('aria-controls', target);
  await expect(detail.locator('[data-t="ucr-utech-detail"]')).toHaveCount(2);
  await expect(detail).toContainText('有效总价');
  await expect(detail).toContainText('近甲');
  await expect(detail).toContainText('在模拟器打开帝王时代满科技');

  // 跨宽残留不造成死锁：窄屏整行态到桌面不展开单科技；重新展开后回窄屏仍可视同文明整行并必能收起。
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(research(sec, 835)).toHaveCount(0);
  const desktopFirst = sec.locator('tr[data-civ="Gurjaras"]').first().locator('[data-t="ucr-utech-btn"]').first();
  await desktopFirst.click();
  await expect(research(sec, 835)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(detail).toBeVisible();
  await sec.locator('tr[data-civ="Gurjaras"]').first().locator('button.ucr-exp-btn').click();
  await expect(detail).toBeHidden();

  sec = await open(page, '/unit/5', 390, 844, 'dark');
  await expandAll(sec);
  const hindu = sec.locator('tr[data-civ="Hindustanis"]').first();
  await expect(hindu).toContainText('科技齐全');
  await hindu.locator('button.ucr-exp-btn').click();
  const hinduDetail = sec.locator('[data-civ-detail="Hindustanis"]');
  await expect(hinduDetail.locator('[data-t="ucr-utech-detail"]')).toHaveCount(1);
  await expect(hinduDetail).toContainText('印度火铳');
  await expect(hinduDetail.locator('[data-metric="rng"]')).toContainText('7');
  await expect(hinduDetail.locator('[data-metric="rng"]')).toContainText('9');
  await expect(research(sec, 507).locator('[data-metric="ma"], [data-metric="pa"]')).toHaveCount(0);
  for (const col of ['ma', 'pa']) await expect(hinduDetail.locator(`[data-t="rank-auto-detail"] tr[data-metric="${col}"] td`)).toHaveText(['4', '5']);
  await expect(hinduDetail).not.toContainText('los+2');
  await expect(hinduDetail.locator('.ucr-dl')).toContainText('5');
  await expectOverflowAndNums(page);
  const scan = await new AxeBuilder({ page }).include('#unit-civ-rank').analyze();
  expect(scan.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([]);
  expect(errors).toEqual([]);
});
