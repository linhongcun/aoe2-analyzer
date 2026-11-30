/**
 * Issue 1565: Playwright E2E suite mapping all 13 UX design scenes for #/compare
 * land/naval theater decoupling & independent 6-axis naval capability view:
 * - Default land cold load fetches 0 naval JSON slices and 0 naval validator chunks
 * - Scenes 01-06: Vikings/Koreans missing demo & unique/regional tags, Chinese/Dravidians
 *   homonymous Lou Chuan (1948 vs 1750) & Dragon Ship (1302) isolation, Malay/Mayans
 *   Harbor 14 arrows & paired fishing anti-distortion, Turks/Byzantines fire/siege, Castle age-locked
 * - Scenes 10-12: ?theater=naval&gold=none deep link fallback + 4-card naval rubric + removed placeholder,
 *   invalid ?theater=air & naval invalid ?age=99 isolated from #compare .note[role="status"],
 *   lazy hex skeleton & 500 dual-button recovery + concurrency A/B
 * - Scenes 07-09 & 13: 1280/390/360 x light/dark (including 360px long civ names),
 *   zero overflow, zero .num.nw wrap, >=44x44 targets, Axe wcag2a+wcag2aa 0 violations
 */
import AxeBuilder from '@axe-core/playwright';
import { toolMatrix, watchPageErrors as watchCompareErrors } from './helpers/toolMatrix1686';
import { expect, test, type Page } from '@playwright/test';

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');

for (const [state, query] of [
  ['陆战', 'a=Franks&b=Britons'],
  ['海战', 'a=Vikings&b=Koreans&theater=naval'],
  ['资料直达', 'theater=naval#compare-facts'],
  ['评估直达', 'theater=naval#compare-eval'],
  ['缺金纠正', 'theater=naval&gold=none'],
] as const) {
  toolMatrix(`对比 ${state}`, {
    route: `/compare?${query}`,
    ready: state === '陆战' ? '#ctab' : '[data-testid="compare-naval-board"]',
    regions: ['.compare-section-nav', '[data-testid="compare-eval-controls"]'],
    check: async (page) => {
      const url = page.url();
      const historyLength = await page.evaluate(() => history.length);
      const buttons = page.getByRole('navigation', { name: '本页分区' }).getByRole('button');
      await buttons.first().focus();
      await page.keyboard.press('Tab');
      await expect(buttons.nth(1)).toBeFocused();
      for (const [index, id] of [
        [1, 'eval'],
        [0, 'facts'],
      ] as const) {
        const button = buttons.nth(index);
        const rect = await button.boundingBox();
        expect(Math.min(rect!.width, rect!.height)).toBeGreaterThanOrEqual(44);
        await button.press('Enter');
        await expect(page.locator(`#compare-${id}-title`)).toBeFocused();
        expect(await page.locator(`#compare-${id}`).evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(60);
        expect(page.url()).toBe(url);
        expect(await page.evaluate(() => history.length)).toBe(historyLength);
      }
    },
  });
}

async function ensureAxisExpanded(page: Page, axis: string) {
  const btn = page.locator(`#ctab tr[data-axis="${axis}"] .compare-axis-btn`);
  if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
  await expect(page.getByTestId(`compare-ev-${axis}`)).toBeVisible();
}

async function ensureRubricOpen(page: Page) {
  const btn = page.getByRole('button', { name: /完整计算口径/ });
  if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
  await expect(page.getByTestId('compare-rating-full')).toBeVisible();
}

async function expectCompareLayoutSample(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow, `${label} 横向溢出`).toBe(false);

  const wrappedNums = await page.locator('#compare .num.nw').evaluateAll((els) =>
    els
      .filter((el) => {
        const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        if (rects.length <= 1) return false;
        const tops = rects.map((r) => r.top);
        return Math.max(...tops) - Math.min(...tops) > 6;
      })
      .map((el) => el.textContent),
  );
  expect(wrappedNums, `${label} .num.nw 折行`).toEqual([]);

  // 所有控件热区（含禁用态缺金按钮与 6 行展开按钮）均 >= 44x44
  for (const btn of await page.locator('.eval-seg-btn, #ctab .compare-axis-btn').all()) {
    const box = await btn.boundingBox();
    expect(box!.height, `${label} btn height`).toBeGreaterThanOrEqual(44);
    expect(box!.width, `${label} btn width`).toBeGreaterThanOrEqual(44);
  }

  const axe = await new AxeBuilder({ page }).include('#compare').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations, `${label} axe`).toEqual([]);
}

test('Issue 1565 默认陆战冷加载 0 海战请求 + 景 01-02 维京 vs 高丽双缺爆破与独特/区域战船胶囊', async ({ page }) => {
  const errors = watchCompareErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const navalRequests: string[] = [];
  page.on('request', (req) => {
    if (/civ_evaluation_naval|civ-evaluation-naval|CompareNavalBoard/.test(req.url())) {
      navalRequests.push(req.url());
    }
  });

  await page.goto('./#/compare?a=Vikings&b=Koreans');
  await expect(page.locator('#ctab')).toBeVisible();
  expect(navalRequests).toEqual([]);
  await expect(page.locator('#compare-eval-title')).toHaveText('客观能力评估（陆战 7 维）');

  // 切至海战能力并验证 URL、标题、暖色切片徽章、置灰缺金与说明
  await page.getByRole('button', { name: '海战能力' }).click();
  await expect.poll(() => hashQuery(page).get('theater')).toBe('naval');
  await expect(page.locator('#compare-eval-title')).toHaveText('客观能力评估（海战 6 维）');
  await expect(page.getByTestId('compare-slice-badge')).toHaveText('海战 · 帝王');
  await expect(page.getByTestId('compare-naval-gold-hint')).toHaveText('黄金供给：固定按黄金充足计。全部战斗舰船均耗黄金，缺金对照仅适用于陆战。');

  await expect(page.getByRole('button', { name: '后期缺金（无贸易线）' })).toHaveCount(0);
  await expect(page.getByText('黄金供给', { exact: true })).toHaveCount(0);

  // 刷新后准确复现海战视图
  await page.reload();
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await expect(page.locator('#compare-eval-title')).toHaveText('客观能力评估（海战 6 维）');

  // 景 01-02：维京 vs 高丽双缺爆破 `—（无此舰种）` 不高亮；展开箭船/趸船/爆破核对区域/独特胶囊与空轴说明
  const demoRow = page.locator('#ctab tr[data-axis="demo"]');
  await expect(demoRow).toContainText('—（无此舰种）');
  await expect(demoRow.locator('.compare-higher')).toHaveCount(0);

  await page.locator('#ctab tr[data-axis="galley"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-galley-a')).toContainText('精锐维京长船');
  await expect(page.getByTestId('compare-ev-card-galley-a').locator('.ev-regional-tag')).toHaveText('区域战船');

  await page.locator('#ctab tr[data-axis="hulk"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-hulk-b')).toContainText('精锐龟甲船');
  await expect(page.getByTestId('compare-ev-card-hulk-b').locator('.ev-unique-tag')).toHaveText('独特战船');

  await page.locator('#ctab tr[data-axis="demo"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-demo-a')).toContainText('本文明科技树不含爆破船线（爆破筏至重型爆破船）；本轴不计分。');
  await page.getByRole('button', { name: '陆战能力' }).click();
  const gold = page.getByRole('group', { name: '黄金供给状态' });
  await gold.getByRole('button', { name: /后期缺金/ }).click();
  await expect.poll(() => hashQuery(page).get('gold')).toBe('none');
  await page.getByRole('button', { name: '海战能力' }).click();
  await expect(gold).toHaveCount(0);
  await expect.poll(() => hashQuery(page).has('gold')).toBe(false);
  await page.getByRole('button', { name: '陆战能力' }).click();
  await expect(gold.getByRole('button', { name: '黄金充足' })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('Issue 1679 帝王/城堡/封建满额多弹丸证据顺序、反例与未建模告警', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.goto('./#/compare?a=Vikings&b=Portuguese&theater=naval');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await ensureAxisExpanded(page, 'galley');
  const galleyA = page.getByTestId('compare-ev-card-galley-a');
  const galleyALines = galleyA.locator('.ev-block').first().locator('li');
  await expect(galleyALines.first()).toContainText('精锐维京长船');
  await expect(galleyALines.first()).toContainText('130 HP / 12 攻 全站 #1/4 / 每轮 ×4 / 10 射程');
  await expect(galleyALines.nth(1)).toContainText('大型战舰');
  const galleyB = page.getByTestId('compare-ev-card-galley-b');
  const caravelLine = galleyB.locator('.ev-block').first().locator('li').filter({ hasText: '精锐卡拉维尔战舰' });
  await expect(caravelLine).toContainText('11 攻');
  await expect(caravelLine).not.toContainText('每轮 ×');
  await expect(galleyB).toContainText('直线穿透');

  await page.goto('./#/compare?a=Koreans&b=Italians&theater=naval');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await ensureAxisExpanded(page, 'hulk');
  const hulkA = page.getByTestId('compare-ev-card-hulk-a');
  const hulkALines = hulkA.locator('.ev-block').first().locator('li');
  await expect(hulkALines.first()).toContainText('大帆船');
  await expect(hulkALines.first()).toContainText('135 HP / 6 攻 / 每轮 ×3 / 6/3 甲');
  await expect(hulkALines.nth(1)).toContainText('精锐龟甲船');
  await expect(hulkALines.nth(1)).toContainText('13 攻');
  await expect(hulkALines.nth(1)).not.toContainText('每轮 ×');
  await expect(hulkA).toContainText('充能远程攻击、多弹丸 / 副弹丸、额外弹矢 · 神机箭、固有溅射伤害');
  const hulkB = page.getByTestId('compare-ev-card-hulk-b');
  await expect(hulkB.locator('.ev-block').first().locator('li').first()).toContainText('135 HP / 8 攻 / 每轮 ×3 / 6/3 甲');

  await page.goto('./#/compare?a=Vikings&b=Portuguese&theater=naval&age=3');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await ensureAxisExpanded(page, 'galley');
  await expect(page.getByTestId('compare-ev-card-galley-a').locator('.ev-block').first().locator('li').first()).toContainText(
    '125 HP / 7 攻 / 每轮 ×4 / 8 射程',
  );
  const castleCaravel = page.getByTestId('compare-ev-card-galley-b').locator('.ev-block').first().locator('li').filter({ hasText: '卡拉维尔战舰' });
  await expect(castleCaravel).not.toContainText('每轮 ×');
  await ensureAxisExpanded(page, 'hulk');
  await expect(page.getByTestId('compare-ev-card-hulk-a').locator('.ev-block').first().locator('li').first()).toContainText('110 HP / 6 攻 / 每轮 ×3 / 4/2 甲');

  await page.goto('./#/compare?a=Vikings&b=Portuguese&theater=naval&age=2');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await ensureAxisExpanded(page, 'hulk');
  await expect(page.getByTestId('compare-ev-card-hulk-a').locator('.ev-block').first().locator('li').first()).toContainText('85 HP / 5 攻 / 每轮 ×3 / 3/1 甲');
});

test('Issue 1565 景 03-06：同名楼船严格隔离、马来巨港 14 箭与玛雅反扣分、土拜对照、城堡攻城未解锁', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // 景 03：中国 vs 达罗毗荼（1302 龙舟、1948 东亚攻城楼船 vs 1750 达罗毗荼重型楼船）
  await page.goto('./#/compare?a=Chinese&b=Dravidians&theater=naval');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await page.locator('#ctab tr[data-axis="fire"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-fire-a')).toContainText('龙舟');
  await expect(page.getByTestId('compare-ev-card-fire-a')).toContainText('缺外板平接船体');
  const dragonLine = page.getByTestId('compare-ev-card-fire-a').locator('.ev-block').first().locator('li').filter({ hasText: '龙舟' });
  await expect(dragonLine).not.toContainText('每轮 ×');

  await page.locator('#ctab tr[data-axis="hulk"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-hulk-b')).toContainText('楼船（达罗毗荼重型独特战船）');
  await expect(page.getByTestId('compare-ev-card-hulk-a')).not.toContainText('楼船');
  const thirisadaiLine = page
    .getByTestId('compare-ev-card-hulk-b')
    .locator('.ev-block')
    .first()
    .locator('li')
    .filter({ hasText: '楼船（达罗毗荼重型独特战船）' });
  await expect(thirisadaiLine).not.toContainText('每轮 ×');

  await page.locator('#ctab tr[data-axis="siege_ship"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-siege_ship-a')).toContainText('楼船（东亚攻城舰）');
  const eastAsiaLouChuanLine = page
    .getByTestId('compare-ev-card-siege_ship-a')
    .locator('.ev-block')
    .first()
    .locator('li')
    .filter({ hasText: '楼船（东亚攻城舰）' });
  await expect(eastAsiaLouChuanLine).not.toContainText('每轮 ×');
  await expect(page.getByTestId('compare-ev-card-siege_ship-b')).toContainText('精锐炮舰');
  await expect(page.getByTestId('compare-ev-card-siege_ship-b')).not.toContainText('楼船');

  // 景 04：马来 vs 玛雅（巨港 14 箭 + 养鱼场 3 倍 vs 普通码头伪攻击已过滤 + 玛雅成对防扣分）
  await page.goto('./#/compare?a=Malay&b=Mayans&theater=naval');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await page.locator('#ctab tr[data-axis="water_eco"] .compare-axis-btn').click();
  const ecoA = page.getByTestId('compare-ev-card-water_eco-a');
  const ecoB = page.getByTestId('compare-ev-card-water_eco-b');
  await expect(ecoA.getByTestId('compare-ev-defense-check')).toContainText('满驻 10 艘渔船 14 箭');
  await expect(ecoA).toContainText('2130 食物');
  await expect(ecoB.getByTestId('compare-ev-defense-check')).toContainText('目录伪攻击已过滤，不计伪攻击分值');
  await expect(ecoB).toContainText('×0.87');
  await expect(ecoB).toContainText('不作单边扣分');

  const ensureExpanded = async (axis: string) => {
    const btn = page.locator(`#ctab tr[data-axis="${axis}"] .compare-axis-btn`);
    if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
  };

  // 景 05：土耳其 vs 拜占庭（喷火与攻城舰对照）
  await page.goto('./#/compare?a=Turks&b=Byzantines&theater=naval');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await ensureExpanded('fire');
  await expect(page.getByTestId('compare-ev-card-fire-b')).toContainText('20.00 DPS');
  await expect(page.getByTestId('compare-ev-card-fire-a')).toContainText('燃烧弹');
  await ensureExpanded('siege_ship');
  await expect(page.getByTestId('compare-ev-card-siege_ship-a')).toContainText('精锐炮舰');
  await expect(page.getByTestId('compare-ev-card-siege_ship-b')).toContainText('德罗蒙战舰');
  await expect(page.getByTestId('compare-ev-card-siege_ship-b')).toContainText('希腊之火');
  const dromonLine = page.getByTestId('compare-ev-card-siege_ship-b').locator('.ev-block').first().locator('li').filter({ hasText: '德罗蒙战舰' });
  await expect(dromonLine).not.toContainText('每轮 ×');

  // 景 06：城堡时代海战（攻城舰双标「未解锁」不高亮，维京喷火正常有值，互换保留 theater=naval&age=3）
  await page.goto('./#/compare?a=Vikings&b=Koreans&theater=naval&age=3');
  await expect(page.getByTestId('compare-slice-badge')).toHaveText('海战 · 城堡');
  const castleSiege = page.locator('#ctab tr[data-axis="siege_ship"]');
  await expect(castleSiege).toContainText('未解锁');
  await expect(castleSiege.locator('.compare-higher')).toHaveCount(0);
  await expect(page.locator('#ctab tr[data-axis="fire"] .compare-score').first()).toHaveText('7.3');
  await ensureExpanded('siege_ship');
  await expect(page.getByTestId('compare-ev-card-siege_ship-a')).toContainText('城堡时代尚未解锁攻城舰船，进入帝王时代后方可建造。');
  await page.getByRole('button', { name: '互换 A、B 两个对比文明' }).click();
  await expect
    .poll(() => [hashQuery(page).get('a'), hashQuery(page).get('b'), hashQuery(page).get('theater'), hashQuery(page).get('age')])
    .toEqual(['Koreans', 'Vikings', 'naval', '3']);
});

test('Issue 1565 景 10-12：深链忽略缺金、海战 4 卡口径、非法参数隔离 .note、慢加载六边形骨架与失败双钮恢复', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // 景 10：?theater=naval&gold=none 深链兜底 + 海战 4 卡口径 + 已移除旧陆战占位句
  await page.goto('./#/compare?a=Vikings&b=Koreans&theater=naval&gold=none');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await expect(page.getByTestId('compare-naval-gold-ignored-note')).toHaveText('海战全部战斗舰船均耗黄金，已忽略链接中的缺金筛选并展示当前时代海战评估。');
  await expect.poll(() => [hashQuery(page).get('theater'), hashQuery(page).get('gold')]).toEqual(['naval', null]);
  await expect(page.locator('#compare .note[role="status"]')).toHaveCount(0);

  await page.getByRole('button', { name: /查看完整计算口径/ }).click();
  const fullRubric = page.getByTestId('compare-rating-full');
  await expect(fullRubric).toContainText('2. 陆海解耦与 6 维舰种拓扑');
  await expect(fullRubric).toContainText('3. 独特战船唯一归属与同名区分');
  await expect(fullRubric).toContainText('4. 黄金供给边界与反失真机制');
  await expect(fullRubric).toContainText(
    '同型满额弹丸按单位 PK 的发数计分。维京长船系先折算单发护甲影响，再计每轮 ×4，趸船系按单发输出计每轮 ×3。独立副弹丸、散射、溅射和充能等附加效果仍在未折算项单列。',
  );
  await expect(fullRubric).not.toContainText('海战另见独立海战视图');

  // 景 12b：非法 ?theater=air 回退陆战 + 海战态非法 ?age=99 回退海战帝王 + .note[role="status"] 严格隔离
  await page.goto('./#/compare?a=Vikings&b=Koreans&theater=air');
  await expect(page.getByTestId('compare-theater-invalid-note')).toHaveText('链接中的战场参数无效，已自动回退为「陆战能力」。');
  await expect.poll(() => [hashQuery(page).get('a'), hashQuery(page).get('b'), hashQuery(page).get('theater')]).toEqual(['Vikings', 'Koreans', null]);

  await page.goto('./#/compare?a=Nope&theater=naval&age=99');
  await expect(page.locator('#compare .note[role="status"]')).toHaveCount(1);
  await expect(page.getByTestId('compare-eval-invalid-note')).toHaveText('链接中的评估参数无效，已自动回退为「海战能力 · 帝王时代」。');

  // 景 11-12：受控路由拦截海战分片，验证六边形骨架态、500 双 44x44 按钮恢复及在途并发切回
  let hits = 0;
  let releaseFirst!: () => void;
  const holdFirst = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  let releaseSecond!: () => void;
  const holdSecond = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });

  await page.route('**/civ_evaluation_naval_a2*.json', async (route) => {
    hits += 1;
    if (hits === 1) {
      await holdFirst;
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
      return;
    }
    if (hits === 2) {
      await holdSecond;
    }
    await route.continue();
  });

  await page.goto('./#/compare?a=Vikings&b=Koreans&age=2');
  await expect(page.locator('#ctab')).toBeVisible();
  await page.getByRole('button', { name: '海战能力' }).click();
  await expect(page.getByTestId('compare-eval-loading')).toContainText('正在加载「封建时代 · 海战能力」分片数据…');
  await expect(page.locator('.compare-skeleton-radar.is-hex')).toBeVisible();
  await expect(page.locator('#compare-facts')).toBeVisible();

  releaseFirst();
  const errBox = page.getByTestId('compare-eval-error');
  await expect(errBox).toBeVisible();
  await expect(errBox).toContainText('海战分片加载失败');
  const retryBtn = errBox.getByRole('button', { name: '重新加载海战分片' });
  const backLandBtn = errBox.getByRole('button', { name: '返回陆战能力视图' });
  expect((await retryBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await backLandBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // 点击返回陆战视图 -> 再切回海战（进入第 2 次请求并挂起）-> 立即切回陆战 -> 后台 200 -> 再切海战瞬间展示数据且 0 重复请求
  await backLandBtn.click();
  await expect(page.locator('#compare-eval-title')).toHaveText('客观能力评估（陆战 7 维）');
  await page.getByRole('button', { name: '海战能力' }).click();
  await expect(page.getByTestId('compare-eval-loading')).toBeVisible();
  await expect(page.getByTestId('compare-eval-error')).toHaveCount(0);

  await page.getByRole('button', { name: '陆战能力' }).click();
  const settled = page.waitForResponse((res) => res.url().includes('civ_evaluation_naval_a2') && res.status() === 200);
  releaseSecond();
  await settled;

  await page.getByRole('button', { name: '海战能力' }).click();
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await expect(page.getByTestId('compare-eval-loading')).toHaveCount(0);
  expect(hits).toBe(2);
});

test('Issue 1565 景 07-09 & 13：1280/390/360 × 浅暗双主题 + 360px 长文明名压测，0 溢出/0 折行/≥44×44/Axe WCAG 2A+2AA 0 违规', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });

  test.setTimeout(120_000);

  const scenarios = [
    {
      name: '帝王长船证据',
      url: './#/compare?a=Vikings&b=Portuguese&theater=naval',
      axis: 'galley',
      card: 'compare-ev-card-galley-a',
      orderedText: '130 HP / 12 攻 全站 #1/4 / 每轮 ×4 / 10 射程',
    },
    {
      name: '帝王大帆船证据',
      url: './#/compare?a=Koreans&b=Italians&theater=naval',
      axis: 'hulk',
      card: 'compare-ev-card-hulk-a',
      orderedText: '135 HP / 6 攻 / 每轮 ×3 / 6/3 甲',
    },
  ] as const;

  for (const scene of scenarios) {
    await page.goto(scene.url);
    await expect(page.getByTestId('compare-naval-board')).toBeVisible();
    await ensureAxisExpanded(page, scene.axis);
    if (scene.axis === 'galley') await ensureAxisExpanded(page, 'water_eco');
    await ensureRubricOpen(page);

    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((v) => {
        localStorage.setItem('aoe2-theme', v);
        document.documentElement.dataset.theme = v;
      }, theme);
      for (const [width, height] of [
        [1280, 800],
        [390, 844],
        [360, 760],
      ] as const) {
        await page.setViewportSize({ width, height });
        await expect(page.getByTestId(`compare-ev-${scene.axis}`)).toBeVisible();
        if (scene.axis === 'galley') await expect(page.getByTestId('compare-ev-water_eco')).toBeVisible();
        await expect(page.getByTestId('compare-rating-full')).toBeVisible();
        await expect(page.getByTestId(scene.card)).toContainText(scene.orderedText);
        await expect(page.getByTestId('compare-rating-full')).toContainText(
          '同型满额弹丸按单位 PK 的发数计分。维京长船系先折算单发护甲影响，再计每轮 ×4，趸船系按单发输出计每轮 ×3。',
        );
        await expectCompareLayoutSample(page, `${scene.name} ${theme} @${width}`);
      }
    }
  }

  await page.evaluate(() => {
    localStorage.setItem('aoe2-theme', 'light');
    document.documentElement.dataset.theme = 'light';
  });
  await page.setViewportSize({ width: 360, height: 760 });

  await page.goto('./#/compare?a=Vikings&b=Portuguese&theater=naval&age=3');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await ensureAxisExpanded(page, 'galley');
  await ensureAxisExpanded(page, 'hulk');
  await expect(page.locator('#compare')).toContainText('125 HP / 7 攻 / 每轮 ×4 / 8 射程');
  await expect(page.locator('#compare')).toContainText('110 HP / 6 攻 / 每轮 ×3 / 4/2 甲');
  await expectCompareLayoutSample(page, '城堡多弹丸 light @360');

  await page.goto('./#/compare?a=Vikings&b=Portuguese&theater=naval&age=2');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await ensureAxisExpanded(page, 'hulk');
  await expect(page.locator('#compare')).toContainText('85 HP / 5 攻 / 每轮 ×3 / 3/1 甲');
  await expectCompareLayoutSample(page, '封建趸船 light @360');

  await page.goto('./#/compare?a=Chinese&b=Dravidians&theater=naval');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await ensureAxisExpanded(page, 'fire');
  await ensureAxisExpanded(page, 'hulk');
  await ensureAxisExpanded(page, 'siege_ship');
  for (const [card, name] of [
    ['compare-ev-card-fire-a', '龙舟'],
    ['compare-ev-card-hulk-b', '楼船（达罗毗荼重型独特战船）'],
    ['compare-ev-card-siege_ship-a', '楼船（东亚攻城舰）'],
  ] as const) {
    const line = page.getByTestId(card).locator('.ev-block').first().locator('li').filter({ hasText: name });
    await expect(line).not.toContainText('每轮 ×');
  }
  await expectCompareLayoutSample(page, '龙舟楼船反例 light @360');

  await page.goto('./#/compare?a=Turks&b=Byzantines&theater=naval');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await ensureAxisExpanded(page, 'siege_ship');
  const matrixDromonLine = page.getByTestId('compare-ev-card-siege_ship-b').locator('.ev-block').first().locator('li').filter({ hasText: '德罗蒙战舰' });
  await expect(matrixDromonLine).not.toContainText('每轮 ×');
  await expectCompareLayoutSample(page, '德罗蒙反例 light @360');

  // P2-5 专项：360px 超窄屏长文明名对（埃塞俄比亚 vs 达罗毗荼 / 撒克逊人）0 横向溢出 + 六边形雷达不贴边
  await page.setViewportSize({ width: 360, height: 760 });
  for (const pair of ['a=Ethiopians&b=Dravidians', 'a=Ethiopians&b=Saxons'] as const) {
    await page.goto(`./#/compare?${pair}&theater=naval`);
    await expect(page.getByTestId('compare-naval-board')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, `360px ${pair} 横向溢出`).toBe(false);
  }

  // 核验 320x320 正六边形雷达左缘「与船坞防御」实测留白（>= 6px 不贴边）
  const leftMarginPx = await page.locator('#crd').evaluate((canvas) => {
    const cv = canvas as HTMLCanvasElement;
    const ctx2d = cv.getContext('2d');
    if (!ctx2d) return -1;
    const { data, width, height } = ctx2d.getImageData(0, 0, cv.width, cv.height);
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        if (data[(y * width + x) * 4 + 3]! > 20) return x;
      }
    }
    return width;
  });
  expect(leftMarginPx, 'hex radar left margin px').toBeGreaterThanOrEqual(6);

  expect(errors).toEqual([]);
});
