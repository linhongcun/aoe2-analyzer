import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';
import { expectGoldSliderState, expectSingleSideMixDuelHref, openLineupModalAndSelect } from './helpers/formationUi';

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;

async function sliderCoords(page: Page, selector = '[data-testid="fm-gold-slider"]') {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`missing bounding box for ${selector}`);
  const y = box.y + box.height / 2;
  return {
    left: box.x + 4,
    mid: box.x + box.width / 2,
    right: box.x + box.width - 4,
    y,
    box,
  };
}

test('黄金滑杆拖动实时预览不改 URL、松手单次 replace 提交且不回顶；多路径取消完整还原非首套搭配', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/about-data', { ready: 'main', viewport: DESKTOP, theme: 'light' });
  await openHash('/formations?civ=Bengalis', { ready: '[data-testid="fm-gold-slider"]', viewport: DESKTOP, theme: 'light' });

  // 孟加拉裸链必须按数据原序落到常规档 bengalis-light-cav-ratha
  await expect(page.locator('#formation-bengalis-light-cav-ratha')).toBeVisible();
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced', 'high'] });

  const historyBefore = await page.evaluate(() => window.history.length);
  await page.evaluate(() => window.scrollTo(0, 120));
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const hashBefore = await page.evaluate(() => location.hash);

  // 拖动到右端充裕档：拖动中预览生效、URL 不变、复制链接禁用
  const c = await sliderCoords(page);
  await page.mouse.move(c.mid, c.y);
  await page.mouse.down();
  await page.mouse.move(c.right, c.y, { steps: 6 });

  await expect(page.getByTestId('fm-lineup-title')).toContainText('象', { timeout: 10_000 });
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);
  await expect(page.getByTestId('formation-copy-link')).toBeDisabled();

  // 松手单次 replace 提交，历史长度不增加，滚位不回顶
  await page.mouse.up();
  await expect(page).toHaveURL(/route=bengalis-elephant-elephant-archer/);
  await expectGoldSliderState(page, { activeTier: 'high', availableTiers: ['low', 'balanced', 'high'] });
  expect(await page.evaluate(() => window.history.length)).toBe(historyBefore);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(4);

  // 切到孟加拉缺金第二套 pick=546（长戟兵＋轻型骑兵），测试 Escape / pointercancel / window.blur 三路径取消完整还原
  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-halberdier-trash-zero-gold&pick=546&n=36', {
    ready: '[data-testid="fm-gold-slider"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-lineup-title')).toHaveText('长戟兵＋轻型骑兵');
  await expect(page.getByTestId('fm-roster-qty-546')).toContainText('18 名');

  // 路径 1: Escape 取消拖动
  const c2 = await sliderCoords(page);
  await page.mouse.move(c2.left, c2.y);
  await page.mouse.down();
  await page.mouse.move(c2.right, c2.y, { steps: 5 });
  await expect(page.getByTestId('fm-lineup-title')).toContainText('象', { timeout: 10_000 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.getByTestId('fm-lineup-title')).toHaveText('长戟兵＋轻型骑兵');
  await expect(page.getByTestId('fm-roster-qty-546')).toContainText('18 名');
  await expect(page).toHaveURL(/pick=546&n=36/);

  // 路径 2: pointercancel 取消拖动
  await page.mouse.move(c2.left, c2.y);
  await page.mouse.down();
  await page.mouse.move(c2.right, c2.y, { steps: 5 });
  await expect(page.getByTestId('fm-lineup-title')).toContainText('象', { timeout: 10_000 });
  await page.getByTestId('fm-gold-slider').dispatchEvent('pointercancel', { pointerId: 1, isPrimary: true });
  await page.mouse.up();
  await expect(page.getByTestId('fm-lineup-title')).toHaveText('长戟兵＋轻型骑兵');
  await expect(page).toHaveURL(/pick=546&n=36/);

  // 路径 3: window.blur 取消拖动
  await page.mouse.move(c2.left, c2.y);
  await page.mouse.down();
  await page.mouse.move(c2.right, c2.y, { steps: 5 });
  await expect(page.getByTestId('fm-lineup-title')).toContainText('象', { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.mouse.up();
  await expect(page.getByTestId('fm-lineup-title')).toHaveText('长戟兵＋轻型骑兵');
  await expect(page).toHaveURL(/pick=546&n=36/);
});

test('缺档 2 档键盘边界（土耳其/拜占庭）、印加候选无伪滑杆与恢复、换搭配模态框键盘焦点陷阱', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  // 土耳其 2 档（常规/充裕）键盘边界
  await openHash('/formations?civ=Turks&age=4', { ready: '[data-testid="fm-gold-slider"]', viewport: DESKTOP, theme: 'light' });
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['balanced', 'high'] });
  const slider = page.getByTestId('fm-gold-slider');
  await slider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveAttribute('data-tier', 'balanced');
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveAttribute('data-tier', 'high');
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveAttribute('data-tier', 'high');
  await page.keyboard.press('Home');
  await expect(slider).toHaveAttribute('data-tier', 'balanced');
  await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('data-tier', 'high');

  // 拜占庭 2 档（缺金/常规）键盘边界
  await openHash('/formations?civ=Byzantines&age=4&route=byzantines-cataphract', {
    ready: '[data-testid="fm-gold-slider"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced'] });
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveAttribute('data-tier', 'low');
  await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('data-tier', 'balanced');

  // 印加候选态隐藏进度与圆柄、无伪 role="slider"，点选档位切回正式态恢复滑杆语义
  await openHash('/formations?civ=Incas&age=4&route=incas-champi-candidate', {
    ready: '[data-testid="fm-gold-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expectGoldSliderState(page, { candidate: true, availableTiers: ['low', 'balanced', 'high'] });
  await expect(page.locator('.fm-gold-fill')).toHaveCount(0);
  await expect(page.locator('.fm-gold-knob')).toHaveCount(0);
  await page.getByTestId('fm-gold-tick-high').click();
  await expect(page).toHaveURL(/route=incas-kamayuk-arbalester-trebuchet/);
  await expectGoldSliderState(page, { activeTier: 'high', availableTiers: ['low', 'balanced', 'high'] });

  // 孟加拉缺金「换搭配」模态框：初始焦点落当前项、Tab 循环、Esc 回焦触发器、选中切换
  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-halberdier-trash-zero-gold', {
    ready: '[data-testid="fm-alt-trigger"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  const trigger = page.getByTestId('fm-alt-trigger');
  await trigger.click();
  const modal = page.getByTestId('fm-alt-modal');
  await expect(modal).toBeVisible();
  const firstOpt = modal.getByTestId('fm-alt-option-bengalis-halberdier-trash-zero-gold');
  await expect(firstOpt).toBeFocused({ timeout: 5_000 });
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(trigger).toBeFocused({ timeout: 5_000 });

  await openLineupModalAndSelect(page, { routeId: 'bengalis-halberdier-trash-zero-gold', pick: '546' });
  await expect(page).toHaveURL(/pick=546/);
  await expect(page.getByTestId('fm-lineup-title')).toHaveText('长戟兵＋轻型骑兵');

  // 女真城堡「换搭配」（无黄金滑杆，保留换搭配）
  await openHash('/formations?civ=Jurchens&age=3', { ready: '[data-testid="fm-alt-trigger"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-gold-panel')).toHaveCount(0);
  await page.getByTestId('fm-alt-trigger').click();
  await expect(page.getByTestId('fm-alt-modal')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('解锁开关、免金科技、估算空格撤销、非法草稿 201 恢复、故事 6 魏 40 规范化与冷载零请求', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  // 冷开 #/formations 零 civFormations 网络请求
  const coldHits: string[] = [];
  await page.route(/civFormations-[^/]+\.js/, (route) => {
    coldHits.push(route.request().url());
    return route.continue();
  });
  await openHash('/formations', { ready: '[data-testid="formations-empty"]', viewport: DESKTOP, theme: 'light' });
  expect(coldHits).toEqual([]);
  await page.unrouteAll({ behavior: 'wait' });

  // 故事 6：魏 40 名旧书签（含全部退役敌情/锁定参数）静默 replace 规范化
  await openHash('/formations?civ=Wei&age=4&kind=rush&eg=1&ec=Franks&ea=4&enemy=569&partner=none&act=tight&lock=1946:20&n=40', {
    ready: '[data-testid="fm-gold-slider"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page).toHaveURL(/#\/formations\?civ=Wei&age=4&n=40$/);
  await expect(page.getByTestId('fm-total-input')).toHaveValue('40');
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);

  // 非法草稿 201 保草稿 + aria-invalid + 恢复 40 名回焦输入框
  const totalInput = page.getByTestId('fm-total-input');
  await totalInput.fill('201');
  await expect(totalInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('fm-total-error')).toBeVisible();
  await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
  await page.getByTestId('fm-fix-total').click();
  await expect(totalInput).toHaveValue('40');
  await expect(totalInput).toBeFocused({ timeout: 5_000 });
  await expect(page.getByTestId('fm-total-error')).toHaveCount(0);

  // 马普切 1380 估算开关与空格撤销
  await openHash('/formations?civ=Mapuche&age=4&route=mapuche-imperial-bolas-hold', {
    ready: '[data-testid="fm-cost-tech-1380"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  const tech1380 = page.getByTestId('fm-cost-tech-1380');
  await tech1380.click();
  await expect(page.getByTestId('fm-estimate-note')).toBeVisible();
  await tech1380.focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('fm-estimate-note')).toHaveCount(0);
  await expect(page.getByTestId('fm-total-prices')).toBeVisible();

  // 西班牙 47 未解锁严禁显示 0 金，解锁后三工具可用
  await openHash('/formations?civ=Spanish&age=4&route=handcannon-halberdier', {
    ready: '[data-testid="fm-unlock-required-note"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-total-prices')).toHaveCount(0);
  await page.getByTestId('fm-assume-unlock-47').click();
  await expect(page.getByTestId('fm-total-gold')).toHaveText('750');
  await expectSingleSideMixDuelHref(page);
});

test('1440×900 与 390×844 双宽双主题关键态零横溢、数字不折行与 Axe 0 违规', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const paths = [
    '/formations?civ=Bengalis',
    '/formations?civ=Turks&age=4',
    '/formations?civ=Incas&age=4&route=incas-champi-candidate',
    '/formations?civ=Spanish&age=4&route=handcannon-halberdier',
  ] as const;
  for (const viewport of [DESKTOP, MOBILE]) {
    for (const theme of ['light', 'dark'] as const) {
      for (const path of paths) {
        await openHash(path, { ready: '[data-testid="fm-gold-panel"]', viewport, theme, waitFonts: true });
        const label = `${viewport.width}px ${theme} ${path}`;
        await expectNoHorizontalOverflow(page, `${label} 无横溢`);
        await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
        await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
        await expectAxeClean(page, {
          include: '[data-testid="formations-page"]',
          tags: [...AXE_TAGS],
          label: `${label} Axe`,
        });
      }
    }
  }
});
