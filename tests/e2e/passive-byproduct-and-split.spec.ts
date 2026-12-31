/** 常驻被动副产默认基线与葡萄牙大商站 split 边界浏览器旅程。 */
import { mkdirSync } from 'node:fs';
import { expect, expectAxeClean, expectNoHorizontalOverflow, test } from './fixtures';

const SHOT_DIR = '/tmp/aoe2-2757-shots';
const SHOT_DIR_R2 = '/tmp/aoe2-2757-shots-r2';
const DESKTOP = { width: 1440, height: 900 } as const;
const DESKTOP_1280 = { width: 1280, height: 800 } as const;
const MOBILE_360 = { width: 360, height: 800 } as const;

const SHU_PROD = '/production?civ=Shu&age=4&walk=3&farm=1&techs=13,14,55,182,202,203,213,249,278,315&rows=359:12:5,6:87:6';
const POLES_PROD = '/production?civ=Poles&age=4&walk=3&farm=1&techs=13,14,55,202,203,213,249,278,279,315&rows=1707:101:5,283:101:2&fb=82:4';
const PT_R1_OVER = '/formations?civ=Portuguese&route=portuguese-arbalest-halberdier-bbc&unlock=47&sm=split&sv=100&feit=6';
const PT_R3_ZERO = '/formations?civ=Portuguese&route=portuguese-halberdier-skirmisher-zero-gold&sm=split&sv=0&feit=9';

test.beforeAll(() => {
  mkdirSync(SHOT_DIR, { recursive: true });
  mkdirSync(SHOT_DIR_R2, { recursive: true });
});

async function assertNumNwNoWrap(page: import('@playwright/test').Page, selector: string, label: string) {
  const wrapped = await page.locator(selector).evaluate((root) => {
    const out: string[] = [];
    for (const el of root.querySelectorAll('.num.nw')) {
      const text = (el.textContent ?? '').trim();
      if (!text) continue;
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length <= 1) continue;
      const minTop = Math.min(...rects.map((r) => r.top));
      const maxTop = Math.max(...rects.map((r) => r.top));
      if (maxTop - minTop > 2) out.push(text);
    }
    return out;
  });
  expect(wrapped, `${label} wrapped .num.nw`).toEqual([]);
}

test('AC2: 蜀/波兰持续生产默认含常驻被动副产、零噪音折叠、策略对照与蜀稳态', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // 1. 蜀持续生产默认态（sup=OFF，面板折叠，单列受益食物卡，无 KPI/横幅/误告警）
  await openHash(SHU_PROD, { ready: '[data-testid="production-total"]', viewport: DESKTOP, theme: 'light', waitFonts: true });
  await expect(page).not.toHaveURL(/sup=1/);
  await expect(page.getByTestId('production-total')).toHaveText('合计 80 人');
  const supplyToggle = page.locator('#production-supply-toggle');
  await expect(supplyToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(supplyToggle).toContainText('多元供给已关闭');
  const foodCard = page.getByTestId('production-resource-Food');
  await expect(foodCard).toContainText('净需 37 人');
  await expect(foodCard).toContainText('毛需求');
  await expect(foodCard).toContainText('伐木附食抵扣');
  await expect(foodCard).toContainText('−85.06 / 分钟');
  await expect(page.locator('.production-resources')).toHaveClass(/is-passive-single/);
  await expect(page.getByTestId('production-supply-delta-banner')).toHaveCount(0);
  await expect(page.locator('#production-summary')).not.toContainText('供给明细与人口');
  await expect(page.locator('#production-summary')).not.toContainText('伐木工产生食物');
  await expectNoHorizontalOverflow(page, 'Shu production 1440 light');
  await assertNumNwNoWrap(page, '#production-summary', 'Shu production 1440 light');
  await page.locator('#production-summary').screenshot({ path: `${SHOT_DIR}/01-shu-production-1440-light.png` });

  // 展开查看帮助文案
  await supplyToggle.click();
  await expect(page.locator('#production-supply-body')).toContainText(
    '蜀伐木附食、波兰采石附金默认计入。填入圣物或渔船数量，或改用非农田食物来源时，自动开启多元供给。',
  );
  await supplyToggle.click();

  // 开启 sup=1（0 外供）：零双算且横幅为「相比基础方案村民数不变」
  await openHash(`${SHU_PROD}&sup=1`, { ready: '[data-testid="production-supply-delta-banner"]', viewport: DESKTOP_1280, theme: 'light' });
  await expect(page.getByTestId('production-total')).toHaveText('合计 80 人');
  await expect(page.getByTestId('production-supply-delta-banner')).toContainText('相比基础方案村民数不变');
  await expect(page.getByTestId('production-supply-delta-banner')).not.toContainText('少派 0 人');

  // 蜀 0 木耗：无副产行、无单列类、无误告警
  await openHash('/production?civ=Shu&age=4&walk=3&farm=1&rows=83:109:1', { ready: '[data-testid="production-total"]', viewport: MOBILE_360, theme: 'dark' });
  await expect(page.locator('.production-resources')).not.toHaveClass(/is-passive-single/);
  await expect(page.locator('#production-summary')).not.toContainText('伐木附食抵扣');
  await expect(page.locator('#production-summary')).not.toContainText('伐木工产生食物');

  // 2. 波兰含前线城堡（合法科技集）：默认 69 人、黄金净需 16 人、−54.17 / 分钟、无采石附金误告警
  await openHash(POLES_PROD, { ready: '[data-testid="production-total"]', viewport: DESKTOP, theme: 'dark', waitFonts: true });
  await expect(page.getByTestId('production-total')).toHaveText('合计 69 人');
  const goldCard = page.getByTestId('production-resource-Gold');
  await expect(goldCard).toContainText('净需 16 人');
  await expect(goldCard).toContainText('采石附金抵扣');
  await expect(goldCard).toContainText('−54.17 / 分钟');
  await expect(page.getByTestId('frontline-summary-compare')).toContainText('7 人');
  await expect(page.getByTestId('frontline-summary-compare')).toContainText('+5 人');
  await expect(page.locator('#production-summary')).not.toContainText('石矿工不仅能产生石料');
  await expectNoHorizontalOverflow(page, 'Poles production 1440 dark');
  await page.locator('#production-summary').screenshot({ path: `${SHOT_DIR}/02-poles-frontline-1440-dark.png` });

  // 波兰 0 石耗：无采石附金抵扣行、无误告警
  await openHash('/production?civ=Poles&age=4&walk=3&farm=1&techs=13,14,55,202,203,213,249,278,279,315&rows=1707:101:5,283:101:2', {
    ready: '[data-testid="production-total"]', viewport: MOBILE_360, theme: 'light',
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 64 人');
  await expect(page.locator('.production-resources')).not.toHaveClass(/is-passive-single/);
  await expect(page.locator('#production-summary')).not.toContainText('石矿工不仅能产生石料');

  // 3. 策略页阿拉伯边家蜀对照文案
  await openHash('/strategy?map=arabia&topic=flank-archer&civ=Shu', { ready: '.st-af-reseed-box', viewport: DESKTOP_1280, theme: 'light' });
  await expect(page.locator('.st-af-reseed-box')).toContainText(/蜀伐木附食\s*7%（约\s*6\.00\s*食\/分），持续生产默认计入。不计副产需约\s*4\.27\s*名农夫，计入后需约\s*4\.06\s*名农夫。/);

  // 4. 蜀帝王稳态默认 77 民 / 123 余军 / 6 座兵营、5 座靶场
  await openHash('/formations?civ=Shu&route=shu-halberdier-skirmisher-zero-gold', { ready: '[data-testid="fm-steady-conclusion"]', viewport: DESKTOP_1280, theme: 'light' });
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('77');
  await expect(page.getByTestId('fm-steady-remaining')).toContainText('123 人口');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('6 座兵营、5 座靶场');
});

async function ensureSteadySupplyOpen(page: import('@playwright/test').Page) {
  const toggle = page.getByTestId('fm-steady-supply-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
}

test('AC4: 葡萄牙大商站越界深链、一键修复、草稿隐藏/Esc、自动钳回、满池展开聚焦、0 民与 B22', async ({ page, openHash }) => {
  test.setTimeout(240_000);

  // 1. 深链 6 座 sv=100 越界阻断 + 3 处出站禁用 + 唯一 alert + 顶部跳转 + 一键调至 77 + 刷新
  await openHash(PT_R1_OVER, { ready: '[data-testid="fm-steady-split-block"]', viewport: DESKTOP, theme: 'light', waitFonts: true });
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('村民目标超出可用上限');
  await expect(page.getByTestId('fm-steady-conclusion')).not.toContainText('分');
  await expect(page.getByTestId('fm-steady-split-block')).toContainText('6 座大商站占用 120 人口，剩余 80 人口。军队至少需 3 人口。');
  await expect(page.getByTestId('fm-steady-split-block')).toContainText('目标为 100 村民，最多可分配 77 村民。');
  await expect(page.getByTestId('fm-steady-split-compare')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-rows')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-resources')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-split-100')).toBeDisabled();
  await expect(page.getByTestId('fm-steady-split-120')).toBeDisabled();
  await expect(page.getByTestId('fm-steady-split-130')).toBeDisabled();
  await expect(page.getByTestId('fm-action-production')).toBeDisabled();
  await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
  await expect(page.getByTestId('fm-steady-mode-bldg')).toBeEnabled();
  await expect(page.getByTestId('fm-steady-mode-pace')).toBeEnabled();
  expect(await page.locator('[role="alert"]').count()).toBe(1);
  await expectNoHorizontalOverflow(page, 'PT blocked 1440 light');
  await expectAxeClean(page, 'PT blocked 1440 light', { include: '[data-testid="fm-steady-workspace"]' });
  await page.screenshot({ path: `${SHOT_DIR}/03-pt-blocked-1440-light.png` });

  // 打开供给面板验证去持续生产精调同样禁用
  await page.getByTestId('fm-steady-supply-toggle').click();
  await expect(page.getByTestId('fm-steady-supply-production')).toBeDisabled();
  await page.getByTestId('fm-steady-supply-toggle').click();

  // 顶部「查看补兵安排」聚焦并选中输入框
  await page.getByTestId('fm-sc-jump-steady').click();
  await expect(page.getByTestId('fm-steady-split-input')).toBeFocused();

  // 越界深链上手输 90 -> 恢复原值 -> Esc 回原阻断
  const splitInput = page.getByTestId('fm-steady-split-input');
  await splitInput.fill('90');
  await expect(page.getByTestId('fm-steady-split-error')).toContainText('请输入 0–77 的整数。');
  await expect(page.getByTestId('fm-steady-restore-draft')).toHaveText('恢复原值');
  await page.keyboard.press('Escape');
  await expect(splitInput).toHaveValue('100');
  await expect(page.getByTestId('fm-steady-split-block')).toBeVisible();

  // 点击「按可用上限调整」 -> sv=77、回焦选中、播报唯一一次、对比表守恒 200、出站解禁
  await page.getByTestId('fm-steady-block-action').click();
  await expect(page).toHaveURL(/[?&]sv=77(?:&|$)/);
  await expect(page).toHaveURL(/[?&]feit=6(?:&|$)/);
  await expect(page).toHaveURL(/[?&]unlock=47(?:&|$)/);
  await expect(splitInput).toBeFocused();
  await expect(splitInput).toHaveValue('77');
  await expect(page.getByTestId('fm-batch-announcement')).toContainText('村民目标已调至 77。');
  const compare = page.getByTestId('fm-steady-split-compare');
  await expect(compare.locator('tbody tr').nth(0)).toContainText(/已选目标\s*77\s*3\s*120\s*200/);
  await expect(compare.locator('tbody tr').nth(1)).toContainText(/200/);
  await expect(page.getByTestId('fm-action-production')).toBeEnabled();
  await page.screenshot({ path: `${SHOT_DIR}/04-pt-fixed-77-1440-light.png` });

  // 刷新可复现
  await page.reload();
  await expect(page.getByTestId('fm-steady-split-input')).toHaveValue('77');
  await expect(page.getByTestId('fm-steady-split-compare')).toBeVisible();

  // 字段错期间隐藏旧补齐时长/对比表/资源/价格，Esc 后恢复；坏草稿下切换模式不被锁死
  await splitInput.fill('99');
  await expect(page.getByTestId('fm-steady-split-error')).toBeVisible();
  await expect(splitInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('fm-steady-split-compare')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-rows')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-resources')).toHaveCount(0);
  await expect(page.getByTestId('fm-total-prices')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-conclusion')).not.toContainText('分');
  await expect(page.getByTestId('fm-action-production')).toBeDisabled();
  await expect(page.getByTestId('fm-steady-mode-bldg')).toBeEnabled();
  await expect(page.getByTestId('fm-steady-mode-pace')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(splitInput).toHaveValue('77');
  await expect(page.getByTestId('fm-steady-split-compare')).toBeVisible();
  await expect(page.getByTestId('fm-action-production')).toBeEnabled();

  // 阻断态切 bldg 模式不报错
  await openHash(PT_R1_OVER, { ready: '[data-testid="fm-steady-mode-bldg"]', viewport: DESKTOP_1280, theme: 'light' });
  await page.getByTestId('fm-steady-mode-bldg').click();
  await expect(page).toHaveURL(/[?&]sm=bldg(?:&|$)/);
  await expect(page).toHaveURL(/[?&]queue=/);
  await expect(page.getByTestId('fm-steady-rows')).toBeVisible();

  // 2. 页内 4 -> 5 -> 6 自动钳回
  await openHash('/formations?civ=Portuguese&route=portuguese-arbalest-halberdier-bbc&unlock=47&sm=split&sv=100&feit=4', {
    ready: '[data-testid="fm-steady-supply-toggle"]', viewport: DESKTOP_1280, theme: 'light',
  });
  await expect(page.getByTestId('fm-steady-split-100')).toBeEnabled();
  await expect(page.getByTestId('fm-steady-split-120')).toBeDisabled();
  await expect(page.getByTestId('fm-steady-split-130')).toBeDisabled();
  await ensureSteadySupplyOpen(page);
  await page.getByRole('button', { name: '增加大商站' }).click();
  await expect(page).toHaveURL(/[?&]feit=5(?:&|$)/);
  await expect(page).toHaveURL(/[?&]sv=97(?:&|$)/);
  await expect(page.getByTestId('fm-steady-feit-adjust')).toContainText('增至 5 座，村民目标从 100 调至 97。');
  await page.getByRole('button', { name: '增加大商站' }).click();
  await expect(page).toHaveURL(/[?&]feit=6(?:&|$)/);
  await expect(page).toHaveURL(/[?&]sv=77(?:&|$)/);
  await expect(page.getByTestId('fm-steady-feit-adjust')).toContainText('增至 6 座，村民目标从 97 调至 77。');

  // 3. 外部导航 9 -> 输入 18 -> 贴 10 -> 调整大商站座数（展开聚焦不关已开面板）-> 减回 9 恢复 17
  await openHash('/formations?civ=Portuguese&route=portuguese-arbalest-halberdier-bbc&unlock=47&sm=split&sv=17&feit=9', {
    ready: '[data-testid="fm-steady-split-input"]', viewport: MOBILE_360, theme: 'dark', waitFonts: true,
  });
  await page.getByTestId('fm-steady-split-input').fill('18');
  await expect(page.getByTestId('fm-steady-split-error')).toBeVisible();
  await page.evaluate(() => {
    window.location.hash = '#/formations?civ=Portuguese&route=portuguese-arbalest-halberdier-bbc&unlock=47&sm=split&sv=17&feit=10';
  });
  await expect(page.getByTestId('fm-steady-unreachable')).toContainText('没有可分配的人口');
  await expect(page.getByTestId('fm-steady-split-input')).toHaveCount(0);
  await expectNoHorizontalOverflow(page, 'PT full 360 dark');
  await page.screenshot({ path: `${SHOT_DIR}/05-pt-full-360-dark.png` });
  await page.getByTestId('fm-steady-block-action').click();
  await expect(page.getByTestId('fm-steady-feit-input')).toBeFocused();
  // 已打开时再点「调整大商站座数」不得关掉面板
  await page.getByTestId('fm-steady-block-action').click();
  await expect(page.getByTestId('fm-steady-feit-input')).toBeVisible();
  await expect(page.getByTestId('fm-steady-feit-input')).toBeFocused();
  await page.getByRole('button', { name: '减少大商站' }).click();
  await expect(page).toHaveURL(/[?&]feit=9(?:&|$)/);
  await expect(page.getByTestId('fm-steady-split-input')).toHaveValue('17');
  await expect(page.getByTestId('fm-steady-split-compare')).toBeVisible();
  // 步进至端点 10 时焦点转座数框
  await page.getByRole('button', { name: '增加大商站' }).click();
  await expect(page.getByTestId('fm-steady-feit-input')).toHaveValue('10');
  await expect(page.getByTestId('fm-steady-feit-input')).toBeFocused();

  // 4. R1 0 民不足 vs R3 0 民自给 [2,1]
  await openHash('/formations?civ=Portuguese&route=portuguese-arbalest-halberdier-bbc&unlock=47&sm=split&sv=0&feit=9', {
    ready: '[data-testid="fm-steady-split-block"]', viewport: DESKTOP_1280, theme: 'light',
  });
  await expect(page.getByTestId('fm-steady-split-block')).toContainText('仅靠大商站无法持续补兵');
  await expect(page.getByTestId('fm-steady-split-input')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('fm-batch-announcement')).not.toContainText('满产需 0 名村民');

  await openHash(PT_R3_ZERO, { ready: '[data-testid="fm-steady-split-compare"]', viewport: MOBILE_360, theme: 'light', waitFonts: true });
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('2 座兵营、1 座靶场');
  await expect(page.getByTestId('fm-steady-split-compare').locator('tbody tr').nth(1)).toContainText(/实际人口\s*0\s*20\s*180\s*200/);
  await expectNoHorizontalOverflow(page, 'PT R3 zero-vil 360 light');
  await page.screenshot({ path: `${SHOT_DIR}/06-pt-r3-zerovil-360-light.png` });

  // 5. 降回 0 座保留 sv=10 -> 村民目标低于下限
  await openHash('/formations?civ=Portuguese&route=portuguese-arbalest-halberdier-bbc&unlock=47&sm=split&sv=10&feit=1', {
    ready: '[data-testid="fm-steady-supply-toggle"]', viewport: DESKTOP_1280, theme: 'light',
  });
  await ensureSteadySupplyOpen(page);
  await page.getByRole('button', { name: '减少大商站' }).click();
  await expect(page).toHaveURL(/[?&]feit=0(?:&|$)/);
  await expect(page).toHaveURL(/[?&]sv=10(?:&|$)/);
  await expect(page.getByTestId('fm-steady-split-block')).toContainText('村民目标低于下限');

  // 6. B22 (1/9/3, feit=6)：保留可编辑行，禁用出站跳转
  await openHash('/formations?civ=Portuguese&route=portuguese-arbalest-halberdier-bbc&unlock=47&sm=bldg&queue=492:87:1,359:12:9,36:49:3&feit=6', {
    ready: '[data-testid="fm-steady-rows"]', viewport: DESKTOP_1280, theme: 'light',
  });
  await expect(page.getByTestId('fm-steady-count-359')).toBeEnabled();
  await expect(page.getByTestId('fm-action-production')).toBeDisabled();
  await ensureSteadySupplyOpen(page);
  await expect(page.getByTestId('fm-steady-supply-production')).toBeDisabled();
});

test('R1 返修回归: 清空圣物/渔船保留空串与报错互斥 + 坏草稿撤下阵容数/补种提示/失效明细与提示文案', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // P1-1: 清空渔船、圣物 -> URL 保留空串、aria-invalid、按圣物/渔船顺序报错、不显示成功合计，改距离不丢失，恢复 0 后恢复结果
  await openHash('/production?civ=Shu&age=4&walk=3&farm=1&rows=359:12:5,6:87:6&sup=1&ships=3&relics=2', {
    ready: '#production-supply-ships', viewport: DESKTOP, theme: 'light', waitFonts: true,
  });
  const shipsInput = page.locator('#production-supply-ships');
  const relicsInput = page.locator('#production-supply-relics');
  await shipsInput.fill('');
  await expect(page).toHaveURL(/[?&]ships=(?:&|$)/);
  await expect(shipsInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('production-total')).toHaveCount(0);
  await expect(page.locator('#production-summary')).toContainText('捕鱼船数量须为 0–100 的整数。');

  await relicsInput.fill('');
  await expect(page).toHaveURL(/[?&]relics=(?:&|$)/);
  await expect(page).toHaveURL(/[?&]ships=(?:&|$)/);
  await expect(relicsInput).toHaveAttribute('aria-invalid', 'true');
  await expect(shipsInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('production-total')).toHaveCount(0);
  const errSummaryText = await page.locator('#production-summary').innerText();
  expect(errSummaryText.indexOf('圣物数量须为 0–20 的整数。')).toBeGreaterThan(-1);
  expect(errSummaryText.indexOf('捕鱼船数量须为 0–100 的整数。')).toBeGreaterThan(errSummaryText.indexOf('圣物数量须为 0–20 的整数。'));
  await page.screenshot({ path: `${SHOT_DIR_R2}/01-p1-1-cleared-relics-ships-1440-light.png` });

  // 修改无关字段（木金石单程距离）保留两个空串
  await page.getByRole('combobox', { name: '木金石单程距离' }).selectOption('4');
  await expect(page).toHaveURL(/[?&]walk=4(?:&|$)/);
  await expect(page).toHaveURL(/[?&]relics=(?:&|$)/);
  await expect(page).toHaveURL(/[?&]ships=(?:&|$)/);
  await expect(page.getByTestId('production-total')).toHaveCount(0);

  // 恢复有效值 0 后移除查询键并回到成功汇总
  await relicsInput.fill('0');
  await shipsInput.fill('0');
  await expect(page).not.toHaveURL(/[?&]relics=/);
  await expect(page).not.toHaveURL(/[?&]ships=/);
  await expect(page.getByTestId('production-total')).toBeVisible();

  // P1-2 + P2-2 路径 1: feit=9, sv=17 -> 18 隐藏分兵数与模式提示，保留切回战损节奏，Esc 恢复
  await openHash('/formations?civ=Portuguese&route=portuguese-arbalest-halberdier-bbc&unlock=47&sm=split&sv=17&feit=9', {
    ready: '[data-testid="fm-steady-split-input"]', viewport: DESKTOP, theme: 'light', waitFonts: true,
  });
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('5');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('5');
  await expect(page.getByTestId('fm-roster-qty-36')).toContainText('1');
  const splitInput = page.getByTestId('fm-steady-split-input');
  await splitInput.fill('18');
  await expect(page.getByTestId('fm-steady-split-error')).toBeVisible();
  await expect(page.getByTestId('fm-roster-qty-492')).toHaveText('—');
  await expect(page.getByTestId('fm-roster-qty-359')).toHaveText('—');
  await expect(page.getByTestId('fm-roster-qty-36')).toHaveText('—');
  await expect(page.getByTestId('fm-steady-ladder-mode-hint')).not.toContainText('按农军人口计算。比较三档需切回战损节奏。');
  await expect(page.getByTestId('fm-steady-back-to-pace')).toBeEnabled();
  await page.screenshot({ path: `${SHOT_DIR_R2}/02-p1-2-pt-9-draft-18-1440-light.png` });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('5');
  await expect(page.getByTestId('fm-steady-ladder-mode-hint')).toContainText('按农军人口计算。比较三档需切回战损节奏。');

  // P1-2 + P2-2 路径 2: feit=6, sv=77, reseed=1, fb=82:4 -> 99 隐藏分兵数、补种说明与无目标「查看明细」，保留大商站/前线/模式切换，Esc 恢复
  await openHash('/formations?civ=Portuguese&route=portuguese-arbalest-halberdier-bbc&unlock=47&sm=split&sv=77&feit=6&reseed=1&fb=82:4', {
    ready: '[data-testid="fm-steady-reseed-details-link"]', viewport: DESKTOP, theme: 'light', waitFonts: true,
  });
  await expect(page.locator('.fm-supply-block')).toContainText('其中含补种伐木工');
  const splitInput2 = page.getByTestId('fm-steady-split-input');
  await splitInput2.fill('99');
  await expect(page.getByTestId('fm-steady-split-error')).toBeVisible();
  await expect(page.getByTestId('fm-roster-qty-492')).toHaveText('—');
  await expect(page.getByTestId('fm-roster-qty-359')).toHaveText('—');
  await expect(page.getByTestId('fm-roster-qty-36')).toHaveText('—');
  await expect(page.locator('.fm-supply-block')).not.toContainText('其中含补种伐木工');
  await expect(page.getByTestId('fm-steady-reseed-details-link')).toHaveCount(0);
  await expect(page.getByTestId('fm-details-steady')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-ladder-mode-hint')).not.toContainText('按农军人口计算。比较三档需切回战损节奏。');
  await expect(page.getByTestId('fm-steady-mode-bldg')).toBeEnabled();
  await expect(page.getByTestId('fm-steady-back-to-pace')).toBeEnabled();
  await expect(page.getByTestId('fm-action-production')).toBeDisabled();
  await ensureSteadySupplyOpen(page);
  await expect(page.getByTestId('fm-steady-feit-input')).toBeEnabled();
  await expect(page.getByTestId('fm-steady-feit-input')).toHaveValue('6');
  await expect(page.getByTestId('fm-steady-supply-panel')).not.toContainText('缺失');
  await expect(page.getByTestId('fm-steady-supply-production')).toBeDisabled();
  await expect(page.locator('.fm-fl-card')).toBeVisible();
  await page.screenshot({ path: `${SHOT_DIR_R2}/03-p1-2-pt-6-reseed-fb-draft-99-1440-light.png` });

  await splitInput2.focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-roster-qty-492')).not.toHaveText('—');
  await expect(page.locator('.fm-supply-block')).toContainText('其中含补种伐木工');
  await expect(page.getByTestId('fm-steady-reseed-details-link')).toBeVisible();
  await expect(page.getByTestId('fm-steady-ladder-mode-hint')).toContainText('按农军人口计算。比较三档需切回战损节奏。');
  await page.screenshot({ path: `${SHOT_DIR_R2}/04-p1-2-pt-6-reseed-fb-esc-restored-1440-light.png` });
});
