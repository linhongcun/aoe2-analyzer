import { expect, test, type Page } from '@playwright/test';
import { readUnitOptionTexts } from './helpers/unitOptionPicker';

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');
const customTab = (page: Page) => page.getByRole('tab', { name: /自定义规划/ });
const compareTab = (page: Page) => page.getByRole('tab', { name: /收藏对照/ });
const templateTab = (page: Page) => page.getByRole('tab', { name: /经典模板/ });

async function pickCiv(page: Page, en: string, zh: string) {
  await page.locator('#bociv').click();
  const dialog = page.getByRole('dialog', { name: '文明' });
  await dialog.getByRole('combobox').fill(zh);
  await dialog.locator(`[data-civ="${en}"]`).click();
}

test('issue 1846 市场策略（买石拍堡 / 卖石抢城 / 自定义超 10 手唯一 alert 与行内校验）', async ({ page }) => {
  await page.goto('./#/builds?mode=custom');
  await pickCiv(page, 'Saracens', '萨拉森');
  await expect(page.locator('.bo-civ-summary')).toContainText('5% 市场手续费');
  await expect(page.locator('.cbo-mkt-card')).toContainText('萨拉森手续费 5%');

  // 萨拉森卖初始石抢升城（2 马厩骑士）
  await page.locator('[data-preset="saracens-sell-stone-fc"]').click();
  await expect(page.getByRole('heading', { name: /萨拉森 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.cbo-mkt-status')).toContainText('已自动补建市场并锁定成交前置');
  await expect(page.locator('.cbo-mkt-ledger')).toContainText('市场交易：卖出');
  await expect(page.locator('.cbo-mkt-ledger')).toContainText('费率 5%');
  await expect.poll(() => hashQuery(page).get('mkt')).toBe('sell-stone:2:1');
  // P1-2 回归：卖石抢城「补买食物」步进器上限为 1 手，到 1 手即禁用增加按钮
  await expect(page.getByRole('button', { name: '补买食物手数增加' })).toBeDisabled();

  // P1-3 回归：自定义市场选「升城途中」后切回封建时代，自动归并为「封建市场建成后」且稳态卡不报错
  await page.getByRole('radio', { name: /自定义买卖批次/ }).click();
  await page.getByLabel('交易批次 1 时机').selectOption('castle-research');
  await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: /封建/ }).click();
  await expect(page.locator('.cbo-status-line')).toContainText('封建市场建成后');
  await expect(page.getByLabel('交易批次 1 时机')).toHaveValue('feudal-market');
  await expect(page.locator('.cbo-steady .cbo-inline-error')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /重新生成方案|生成开局方案/ })).toBeEnabled();

  // 孟加拉买石拍堡
  await page.goto('./#/builds?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1&mkt=buy-stone:2');
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.cbo-result .cbo-status.is-good').first()).toHaveText('实算可行');
  await expect(page.locator('.cbo-mkt-ledger')).toContainText('市场交易：买入');
  await expect(page.locator('.cbo-mkt-ledger')).toContainText('石料');

  // 自定义买卖批次超 10 手拦截：全页唯一 role="alert" + 行内 aria-describedby + aria-invalid="true"
  await page.getByRole('radio', { name: /自定义买卖批次/ }).click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '交易批次 1 手数增加' }).click();
  await page.getByRole('button', { name: '添加交易批次' }).click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '交易批次 2 手数增加' }).click();
  // 先减 1 手把总数降到 9 手，再添第 3 批并加到超 10 手（5+4+2 = 11 手）
  await page.getByRole('button', { name: '交易批次 2 手数减少' }).click();
  await page.getByRole('button', { name: '添加交易批次' }).click();
  await page.getByRole('button', { name: '交易批次 3 手数增加' }).click();
  await expect(page.locator('#cbo-mkt-limit-err')).toContainText('当前累计 11 手，请至少减少 1 手');
  await expect(page.getByLabel('交易批次 1 时机')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('交易批次 1 时机')).toHaveAttribute('aria-describedby', 'cbo-mkt-limit-err');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('alert')).toContainText('交易总手数超出上限');
});

test('issue 1846 封建 4 斥候转城四节点、美洲无斥候与土耳其/波希米亚第 4 时代直帝', async ({ page }) => {
  await page.goto('./#/builds?mode=custom');
  // 法兰克 1 马厩 4 斥候转双厩骑士
  await page.locator('[data-preset="franks-scouts-castle"]').click();
  await expect(page.getByRole('heading', { name: /法兰克 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.cbo-result .cbo-status.is-good').first()).toHaveText('实算可行');
  await expect(page.getByRole('heading', { name: '封建军事过渡四节点' })).toBeVisible();
  await expect(page.locator('.cbo-adv-nodes')).toContainText('节点 1 · 末兵入队');
  await expect(page.locator('.cbo-adv-nodes')).toContainText('节点 2 · 点城堡');
  await expect(page.locator('.cbo-adv-nodes')).toContainText('节点 3 · 末兵出营');
  await expect(page.locator('.cbo-adv-nodes')).toContainText('4 新 + 1 开局斥候');
  await expect(page.locator('.cbo-adv-nodes')).toContainText('节点 4 · 到达城堡');

  // 切阿兹特克：封建过渡自动关闭，且下拉不含斥候骑兵
  await pickCiv(page, 'Aztecs', '阿兹特克');
  await page.getByRole('switch', { name: /先出封建兵压制，再转城堡/ }).click();
  const ftOptions = await readUnitOptionTexts(page, '#cbo-ft-unit');
  expect(ftOptions.some((x) => x.includes('斥候骑兵'))).toBe(false);
  expect(ftOptions.some((x) => x.includes('鹰斥候'))).toBe(true);

  // 土耳其直帝火枪手 + 手推炮：免费化学绿标 + 双栏 + 四节点
  await page.locator('[data-preset="turks-fast-imp"]').click();
  await expect(page.getByRole('heading', { name: /土耳其 · 帝王自定义开局/ })).toBeVisible({ timeout: 25000 });
  await expect(page.locator('.cbo-result .cbo-status.is-good').first()).toHaveText('实算可行');
  await expect(page.locator('.bo-civ-summary')).toContainText('到达帝王时代自动免费完成化学');
  await expect(page.locator('.cbo-adv-nodes')).toContainText('化学（土耳其到帝免费）');
  await expect(page.locator('.cbo-fi-dual')).toContainText('到达帝王时代');
  await expect(page.locator('.cbo-fi-dual')).toContainText('首批主力出营');
  await expect(page.locator('.cbo-adv-nodes')).toContainText('节点 1 · 点帝王');
  await expect(page.locator('.cbo-adv-nodes')).toContainText('节点 3 · 具备训练条件');
  await expect.poll(() => hashQuery(page).get('age')).toBe('4');

  // 波希米亚：城堡时代允许火枪手，但不列手推炮；切帝王时代出现手推炮
  await pickCiv(page, 'Bohemians', '波希米亚');
  await expect(page.locator('.bo-civ-summary')).toContainText('城堡时代可研究化学并训练火枪手');
  await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: /城堡/ }).click();
  await page.getByRole('button', { name: /添加产兵目标/ }).click();
  const castleUnits = await readUnitOptionTexts(page, '#cbo-prod-unit-0');
  expect(castleUnits.some((x) => x.includes('火枪手'))).toBe(true);
  expect(castleUnits.some((x) => x.includes('手推炮'))).toBe(false);
});

test('issue 1846 本地收藏持久化、同名冲突二选一、坏条目隔离、内存降级与双方案 7 组对照', async ({ page }) => {
  await page.goto('./#/builds?mode=custom&v=1&civ=Saracens&bld=101:2&prod=83:109:1,38:101:2&mkt=sell-stone:2:1');
  await expect(page.getByRole('heading', { name: /萨拉森 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });

  // 1. 保存方案 A 并核对顶栏收藏计数刷新为 1
  await page.getByRole('button', { name: '保存方案' }).first().click();
  await page.locator('#cbo-save-input').fill('萨拉森 卖石抢城');
  await page.getByRole('button', { name: '确认保存' }).click();
  await expect(compareTab(page)).toContainText('1');

  // 2. 同名冲突二选一 -> 选另存为 "(2)"
  await page.getByRole('button', { name: '保存方案' }).first().click();
  await page.locator('#cbo-save-input').fill('萨拉森 卖石抢城');
  await page.getByRole('button', { name: '确认保存' }).click();
  await expect(page.locator('.cbo-conflict-bar')).toContainText('已存在同名方案');
  await page.getByRole('button', { name: '另存为「萨拉森 卖石抢城 (2)」' }).click();
  await expect(compareTab(page)).toContainText('2');

  // 3. 刷新页面后本地收藏持久保留
  await page.reload();
  await expect(compareTab(page)).toContainText('2');
  await compareTab(page).click();
  await expect(page.locator('.cbo-saved-card')).toHaveCount(2);

  // 4. 复制、改名与删除（删除后焦点不丢失）
  await page.locator('.cbo-saved-card').first().getByRole('button', { name: '复制' }).click();
  await expect(page.locator('.cbo-saved-card')).toHaveCount(3);
  await page.locator('.cbo-saved-card').first().getByRole('button', { name: '改名' }).click();
  await page.locator('.cbo-rename-box input').fill('萨拉森 对照副本');
  await page.getByRole('button', { name: '保存名称' }).click();
  await expect(page.locator('.cbo-saved-card').first()).toContainText('萨拉森 对照副本');
  await page.locator('.cbo-saved-card').first().getByRole('button', { name: '删除' }).click();
  await expect(page.locator('.cbo-saved-card')).toHaveCount(2);

  // 5. 自定义 vs 社区模板 7 组对照（第 7 组分民不硬减）+ 交换 A/B
  await page.locator('#cbo-cmp-slot-b').selectOption('template:fast-castle-knights');
  await expect(page.locator('.cbo-cmp-table')).toContainText('1. 各时代到达时间');
  await expect(page.locator('.cbo-cmp-table')).toContainText('7. 落地分民配比');
  await expect(page.locator('.cbo-cmp-table')).toContainText('口径不同不硬减');
  const beforeHeaderA = await page.locator('.cbo-cmp-table thead th').nth(1).innerText();
  await page.getByRole('button', { name: '交换 A/B' }).click();
  const afterHeaderB = await page.locator('.cbo-cmp-table thead th').nth(2).innerText();
  expect(afterHeaderB).toContain(beforeHeaderA.replace('方案 A · ', ''));

  // 6. 点击载入无缝切回 Tab 2 自定义规划
  await page.locator('.cbo-saved-card').first().getByRole('button', { name: '载入' }).click();
  await expect(customTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: /萨拉森 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });

  // 7. 注入 1 条损坏本地记录 + 1 条旧数据补丁记录 -> 隔离坏记录并显示重算提示
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('aoe2-custom-builds-v1') || '{"v":1,"items":[]}');
    raw.items[0].savedDataPatch = 'DE 170000';
    raw.items.push({ id: 'broken-row', name: '', goal: null });
    localStorage.setItem('aoe2-custom-builds-v1', JSON.stringify(raw));
  });
  await page.reload();
  await compareTab(page).click();
  await expect(page.locator('.cbo-saved-panel')).toContainText('已跳过 1 条损坏的本地收藏');
  await expect(page.locator('.cbo-saved-panel')).toContainText('已按当前版本重新计算较早收藏');

  // 7b. 同补丁仅模型版本从 m2-0.1 升至 m2-0.2：同样触发重算横幅并呈现 m2-0.2
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('aoe2-custom-builds-v1') || '{"v":1,"items":[]}');
    raw.items = raw.items.filter((x: { id?: string }) => x && x.id !== 'broken-row');
    raw.items[0].savedDataPatch = 'DE 188329';
    raw.items[0].savedModelVersion = 'm2-0.1';
    localStorage.setItem('aoe2-custom-builds-v1', JSON.stringify(raw));
  });
  await page.reload();
  await compareTab(page).click();
  await expect(page.locator('.cbo-saved-panel')).toContainText('已按当前版本重新计算较早收藏');
  await expect(page.locator('.cbo-saved-panel')).toContainText('m2-0.2');

  // 8. 零回归抽验：模板目录 8 套 + ?bo= + #/market
  await templateTab(page).click();
  await expect(page.locator('[data-t="build-order"]')).toHaveCount(8);
  await page.goto('./#/builds?bo=fast-castle-knights&civ=Saracens');
  await expect(page.getByRole('list', { name: '时间线' })).toBeVisible();
  await page.goto('./#/market');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('issue 1846 localStorage 禁用时回退内存模式且演算与对照仍可用', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Storage disabled', 'SecurityError');
      },
    });
  });
  await page.goto('./#/builds?mode=custom&v=1&civ=Saracens&bld=101:2&prod=83:109:1,38:101:2');
  await expect(page.getByRole('heading', { name: /萨拉森 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: '保存方案' }).first().click();
  await page.locator('#cbo-save-input').fill('内存回退方案');
  await page.getByRole('button', { name: '确认保存' }).click();
  await compareTab(page).click();
  await expect(page.locator('.cbo-saved-panel')).toContainText('本地存储受限，已回退内存模式');
  await expect(page.locator('.cbo-saved-card')).toHaveCount(1);
  await ctx.close();
});
