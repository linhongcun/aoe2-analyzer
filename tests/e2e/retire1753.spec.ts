import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const failures = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const errors: string[] = [];
  failures.set(page, errors);
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`http ${response.status()}: ${response.url()}`);
  });
});

test.afterEach(({ page }) => {
  expect(failures.get(page)).toEqual([]);
});

async function assertNoOverflowOrNumWrap(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const wrapped = await page.locator('main .num, main .nw').evaluateAll((els) =>
    els.flatMap((el) => {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return [];
      const range = document.createRange();
      range.selectNodeContents(el);
      const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top)));
      return tops.size > 1 ? [el.textContent?.trim() ?? ''] : [];
    }),
  );
  expect(wrapped).toEqual([]);
}

async function applyTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

test('#1753 导航、首页、搜索与 404 建议均零残留已下线 3 页', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/');
    await applyTheme(page, theme);
    await expect(page.locator('#home')).toBeVisible();
    await expect(page.locator('#home a[href="#/match-review"], #home a[href="#/team-plan"], #home a[href="#/start"]')).toHaveCount(0);
    await expect(page.locator('#home [data-testid="start-game"]')).toHaveCount(0);
    await expect(page.locator('#home')).toContainText('规划开局与应对局面。');
    await assertNoOverflowOrNumWrap(page);

    const toolsBtn = page.getByRole('button', { name: '工具', exact: true });
    await toolsBtn.click();
    if ((await toolsBtn.getAttribute('aria-expanded')) !== 'true') await toolsBtn.press('Enter');
    const toolsMenu = page.locator('#tools-menu');
    await expect(toolsMenu).toBeVisible();
    await expect(toolsMenu.locator('a[href="#/match-review"], a[href="#/team-plan"], a[href="#/start"]')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./#/');
    await applyTheme(page, theme);
    await assertNoOverflowOrNumWrap(page);
    await page.getByRole('button', { name: '菜单', exact: true }).click();
    const drawer = page.locator('nav.mainnav');
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('a[href="#/match-review"], a[href="#/team-plan"], a[href="#/start"]')).toHaveCount(0);
  }

  // 全局搜索：已下线词零命中，对照词正常命中
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/civs');
  await page.locator('header .searchbtn').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const input = dialog.getByRole('combobox', { name: '全局搜索' });
  for (const query of ['开一局', 'kaiyiju', 'kyj', '手填复盘', '复盘', '团战计划', '团战分工', '队伍分工']) {
    await input.fill(query);
    await expect(dialog.getByRole('option'), `query=${query}`).toHaveCount(0);
    await expect(dialog.getByRole('status')).toHaveText('无匹配结果');
  }
  await input.fill('生产与费用');
  await expect(dialog.getByRole('option').first()).toContainText('生产与费用');
  await page.keyboard.press('Escape');

  // 404 与「你是不是要找」均无已下线 3 页
  for (const missing of ['#/match-revie', '#/star', '#/team-pla', '#/unknown-route-1753']) {
    await page.goto(`./${missing}`);
    await expect(page.locator('main')).toContainText('找不到该页');
    await expect(page.locator('main a[href="#/match-review"], main a[href="#/team-plan"], main a[href="#/start"]')).toHaveCount(0);
  }
});

test('#1753 七条旧链单次 replace 回到干净首页且无死循环', async ({ page }) => {
  const retiredUrls = [
    '#/match-review',
    '#/match-review/',
    '#/team-plan',
    '#/team-plan/?version=1&plan=bad',
    '#/start',
    '#/start?sgv=1&sg=bad',
    '#/?sgv=1&sg=bad',
  ] as const;

  for (const hash of retiredUrls) {
    await page.goto('./#/civs');
    await expect(page).toHaveURL(/#\/civs$/);
    await page.goto(`./${hash}`);
    await expect(page, `target=${hash}`).toHaveURL((u) => u.hash === '#/' || u.hash === '');
    await expect(page.locator('#home')).toBeVisible();
    await page.goBack();
    await expect(page, `back from ${hash}`).toHaveURL(/#\/civs$/);
  }

  // 首页旧 sgv 清理保留无关查询参数
  await page.goto('./#/?sgv=1&keep=ok');
  await expect(page).toHaveURL((u) => u.hash === '#/?keep=ok');
  await expect(page.locator('#home')).toBeVisible();
});

for (const width of [1280, 390] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`#1753 开局目录与时间线双宽双主题回归 ${width} ${theme}`, async ({ page }, info) => {
      const height = width === 390 ? 844 : 900;
      await page.setViewportSize({ width, height });
      await page.goto('./#/builds');
      await applyTheme(page, theme);

      await expect(page.locator('.bo-catalog-lede')).toHaveText('比较并选择一套开局，再查看时间线。');
      await expect(page.locator('.bo-catalog-practice')).toHaveCount(0);
      await expect(page.locator('main a[href="#/match-review"]')).toHaveCount(0);
      await expect(page.locator('main')).not.toContainText('跟练');
      await expect(page.locator('main')).not.toContainText('打印步骤单');
      await assertNoOverflowOrNumWrap(page);

      // 打开 scouts-18 检查顶部返回按钮、模拟核心、底部来源区与 390 防遮挡
      await page.goto('./#/builds?bo=scouts-18');
      await expect(page.locator('[data-t="timeline"]')).toBeVisible();
      await expect(page.locator('[data-testid="build-practice"]')).toHaveCount(0);
      await expect(page.locator('.bp-entry')).toHaveCount(0);
      await expect(page.locator('details.bo-sources')).toHaveCount(0);

      const backBtn = page.locator('.tl-back-nav .tl-back-btn');
      await expect(backBtn).toBeVisible();
      await expect(backBtn).toHaveText('返回开局列表');
      const backBox = (await backBtn.boundingBox())!;
      expect(backBox.width).toBeGreaterThanOrEqual(44);
      expect(backBox.height).toBeGreaterThanOrEqual(44);

      await expect(page.locator('.tl-steps li')).toHaveCount(13);
      await expect(page.locator('.tl-summary')).toContainText('9:15');
      await expect(page.locator('.tl-steps li').nth(4)).toContainText('2:55');
      await expect(page.locator('.tl-steps li').nth(4)).toContainText('木材差 50');
      await expect(page.locator('.tl-steps li').nth(4)).toContainText('1:27');

      const sources = page.getByRole('region', { name: '开局来源与估算限制', exact: true });
      await expect(sources).toBeVisible();
      await expect(sources).toContainText('MIT');
      await expect(sources).toContainText('Microsoft');
      await expect(sources.locator('a[href^="http"]').first()).toBeVisible();
      await assertNoOverflowOrNumWrap(page);

      if (width === 390) {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        const srcBox = (await sources.boundingBox())!;
        const stickyBox = (await page.locator('.tl-share-sticky').boundingBox())!;
        expect(srcBox.y + srcBox.height).toBeLessThanOrEqual(stickyBox.y + 1);
      }

      if (width === 1280 && theme === 'light') {
        await page.locator('[data-t="share-card-btn"]:visible').first().click();
        const card = page.getByRole('dialog', { name: '分享卡', exact: true });
        await expect(card).toBeVisible();
        const downloadPromise = page.waitForEvent('download');
        await card.locator('[data-t="card-download"]').click();
        const out = info.outputPath('scouts-18-share-1753.png');
        await (await downloadPromise).saveAs(out);
        const png = await readFile(out);
        expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350]);
        await card.getByRole('button', { name: '关闭', exact: true }).click();
      }
    });
  }
}

test('#1753 旧 view=practice/print 清理、未知 view 保留、返回聚焦与多套模板完整', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const view of ['practice', 'print'] as const) {
    await page.goto('./#/civs');
    await page.goto(`./#/builds?bo=scouts-18&civ=Franks&dist=4&step=1&view=${view}`);
    await expect(page).toHaveURL((u) => {
      const q = new URLSearchParams(u.hash.split('?')[1] ?? '');
      return q.get('bo') === 'scouts-18' && q.get('civ') === 'Franks' && q.get('dist') === '4' && q.get('step') === '1' && !q.has('view');
    });
    await expect(page.locator('[data-t="timeline"]')).toBeVisible();
    await expect(page.locator('[data-t="sum-civ"]')).toHaveText('按法兰克计');
    await page.goBack();
    await expect(page).toHaveURL(/#\/civs$/);
  }

  // 未知 view 不误删
  await page.goto('./#/builds?bo=scouts-18&view=nope');
  await expect(page).toHaveURL((u) => new URLSearchParams(u.hash.split('?')[1] ?? '').get('view') === 'nope');
  await expect(page.locator('[data-t="timeline"]')).toBeVisible();

  // 返回目录保 civ 并带回视野
  await page.goto('./#/builds?bo=scouts-18&civ=Franks');
  await page.locator('.tl-back-nav .tl-back-btn').click();
  await expect(page).toHaveURL((u) => u.hash === '#/builds?civ=Franks');
  await expect(page.locator('#bo-scouts-18')).toBeInViewport();

  // 其他模板抽检
  for (const bo of ['fast-castle-knights', 'hybrid-fish-18'] as const) {
    await page.goto(`./#/builds?bo=${bo}`);
    await expect(page.locator('[data-t="timeline"]')).toBeVisible();
    await expect(page.getByRole('region', { name: '开局来源与估算限制', exact: true })).toBeVisible();
  }
});

test('#1753 跨页胶水清零与保留链路回归', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 文明详情：不再渲染开一局回跳条
  await page.goto('./#/civ/Britons?returnTo=%2Fstart%3Fsgv%3D1');
  await expect(page.locator('main h1')).toContainText('不列颠');
  await expect(page.locator('.civ-start-return')).toHaveCount(0);
  await expect(page.locator('main a[href="#/start"]')).toHaveCount(0);

  // 持续生产：无团战计划链接；单位 PK → 训练总价保留
  await page.goto('./#/production');
  await expect(page.locator('main a[href="#/team-plan"]')).toHaveCount(0);
  await page.goto('./#/duel?a=74.Franks.3.f.&b=38.Britons.3.f.');
  const trainTotal = page.locator('a[href*="/production?mode=train-total"]').first();
  await expect(trainTotal).toBeVisible();
  await trainTotal.click();
  await expect(page).toHaveURL(/#\/production\?.*mode=train-total/);

  // 对局助手：无 .mu-related-tools，保留子页
  await page.goto('./#/matchup');
  await expect(page.locator('.mu-related-tools')).toHaveCount(0);
  await expect(page.locator('main a[href="#/match-review"], main a[href="#/start"]')).toHaveCount(0);
  await expect(page.locator('main a[href="#/matchup/mixed-army"]')).toBeVisible();

  // 文明搭配 & 团队加成：2 步 / 2 页签，零团战分工，保留阵容互带与文明对比→团队加成
  await page.goto('./#/team-fit?v=1&mates=Persians%2CMayans&candidate=Franks');
  await expect(page.locator('.team-workflow-step')).toHaveText(['选队友', '查加成']);
  await expect(page.locator('[data-testid="team-sections"] a')).toHaveText(['文明搭配', '团队加成']);
  await expect(page.locator('#tf-next-heading')).toHaveText('继续核对团队加成');
  await expect(page.locator('.tf-next')).toContainText('只带入实际文明，不代选研究状态。');
  await expect(page.locator('main a[href*="/team-plan"]')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('团战分工');

  await page.locator('.tf-next a[href*="/team-bonuses"]').click();
  await expect(page).toHaveURL(/#\/team-bonuses\?.*players=.*Franks/);
  await expect(page.locator('.team-workflow-step')).toHaveText(['选队友', '查加成']);
  await expect(page.locator('[data-testid="team-sections"] a')).toHaveText(['文明搭配', '团队加成']);
  await expect(page.locator('main a[href*="/team-plan"]')).toHaveCount(0);
  await page.locator('[data-testid="team-sections"] a', { hasText: '文明搭配' }).click();
  await expect(page).toHaveURL(/#\/team-fit\?.*mates=/);

  await page.goto('./#/compare?a=Franks&b=Britons');
  const compareTeam = page.locator('main a[href*="/team-bonuses"]').first();
  await expect(compareTeam).toBeVisible();
  await compareTeam.click();
  await expect(page).toHaveURL(/#\/team-bonuses\?.*Franks/);
});
