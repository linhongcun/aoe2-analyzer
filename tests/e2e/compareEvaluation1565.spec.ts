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
import { expect, test, type Page } from '@playwright/test';

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');

test('Issue 1565 默认陆战冷加载 0 海战请求 + 景 01-02 维京 vs 高丽双缺爆破与独特/区域战船胶囊', async ({ page }) => {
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
  await expect(page.getByTestId('compare-naval-gold-hint')).toHaveText('全部战斗舰船均耗黄金，缺金对照仅适用于陆战。');

  const noGoldBtn = page.getByRole('button', { name: '后期缺金（无贸易线）' });
  await expect(noGoldBtn).toBeDisabled();
  await expect(noGoldBtn).toHaveAttribute('aria-disabled', 'true');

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
});

test('Issue 1565 景 03-06：同名楼船严格隔离、马来巨港 14 箭与玛雅反扣分、土拜对照、城堡攻城未解锁', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // 景 03：中国 vs 达罗毗荼（1302 龙舟、1948 东亚攻城楼船 vs 1750 达罗毗荼重型楼船）
  await page.goto('./#/compare?a=Chinese&b=Dravidians&theater=naval');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await page.locator('#ctab tr[data-axis="fire"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-fire-a')).toContainText('龙舟');
  await expect(page.getByTestId('compare-ev-card-fire-a')).toContainText('缺外板平接船体');

  await page.locator('#ctab tr[data-axis="hulk"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-hulk-b')).toContainText('楼船（达罗毗荼重型独特战船）');
  await expect(page.getByTestId('compare-ev-card-hulk-a')).not.toContainText('楼船');

  await page.locator('#ctab tr[data-axis="siege_ship"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-siege_ship-a')).toContainText('楼船（东亚攻城舰）');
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

  await page.goto('./#/compare?a=Vikings&b=Koreans&theater=naval');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await page.locator('#ctab tr[data-axis="galley"] .compare-axis-btn').click();
  await page.locator('#ctab tr[data-axis="water_eco"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-water_eco')).toBeVisible();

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
      await expect(page.getByTestId('compare-ev-water_eco')).toBeVisible();

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `${theme} @${width} 横向溢出`).toBe(false);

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
      expect(wrappedNums, `${theme} @${width} .num.nw 折行`).toEqual([]);

      // 所有控件热区（含禁用态缺金按钮与 6 行展开按钮）均 >= 44x44
      for (const btn of await page.locator('.eval-seg-btn, #ctab .compare-axis-btn').all()) {
        const box = await btn.boundingBox();
        expect(box!.height, `${theme} @${width} btn height`).toBeGreaterThanOrEqual(44);
        expect(box!.width, `${theme} @${width} btn width`).toBeGreaterThanOrEqual(44);
      }

      const axe = await new AxeBuilder({ page }).include('#compare').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `${theme} @${width} axe`).toEqual([]);
    }
  }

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
