import { expect, test } from '@playwright/test';

function decodeMaRows(urlStr: string): Array<{ uid: string; qty: string }> {
  const hash = new URL(urlStr).hash;
  const qIndex = hash.indexOf('?');
  const params = new URLSearchParams(qIndex >= 0 ? hash.slice(qIndex + 1) : '');
  const raw = params.get('ma') ?? '';
  const body = JSON.parse(raw) as { rows?: Array<{ uid: string; qty: string }> };
  return body.rows ?? [];
}

test('issue 2635 R1 P1-1: 360/1280 宽逐键输入 109 不打断不失焦，恢复推荐保持聚焦', async ({ page }) => {
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('./#/formations?civ=Koreans&mode=fun&route=koreans-fun-fire-lancer-keep');
    const input = page.getByTestId('fm-fun-count-input');
    await expect(input).toBeVisible();
    await input.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('109', { delay: 170 });
    await expect(input).toHaveValue('109');
    await expect(input).toBeFocused();
    await expect(page.getByTestId('fm-fun-entity-readout')).toContainText('121 / 120');
    await page.getByTestId('fm-fun-reset-count').click();
    await expect(input).toHaveValue('25');
    await expect(input).toBeFocused();
  }
});

test('issue 2635 R1 P1-2: 高丽 201/109 与波希米亚 200 缩编预览前后数与解码 ma.rows 一致', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 高丽 n=201 直开：预览推荐 25 缩至 108，确认带入 ma.rows[0].qty=108
  await page.goto('./#/formations?civ=Koreans&mode=fun&route=koreans-fun-fire-lancer-keep&n=201');
  await page.getByTestId('fm-fun-scale-preview-btn').click();
  await expect(page.getByTestId('fm-fun-scale-preview-panel')).toContainText('108 名');
  await expect(page.getByTestId('fm-fun-scale-row-1903')).toContainText('推荐 25 名，缩至 108 名');
  await expect(page.getByTestId('fm-fun-scale-preview-panel')).toContainText('120 / 120');
  await page.getByTestId('fm-fun-scale-confirm').click();
  await expect(page).toHaveURL(/#\/duel\?.*m=mix/);
  expect(decodeMaRows(page.url())).toEqual([{ uid: '1903', qty: '108' }]);

  // 高丽 n=109：预览显示「当前 109 名，缩至 108 名」
  await page.goto('./#/formations?civ=Koreans&mode=fun&route=koreans-fun-fire-lancer-keep&n=109');
  await page.getByTestId('fm-fun-scale-preview-btn').click();
  await expect(page.getByTestId('fm-fun-scale-row-1903')).toContainText('当前 109 名，缩至 108 名');

  // 波希米亚 n=200：预览前数 147/41/12（非 50/14/4），确认后 ma.rows 严格匹配缩后目标行
  await page.goto('./#/formations?civ=Bohemians&mode=fun&route=bohemians-fun-hussite-fortress&n=200');
  await page.getByTestId('fm-fun-scale-preview-btn').click();
  await expect(page.getByTestId('fm-fun-scale-row-359')).toContainText('当前 147 名，缩至 88 名');
  await expect(page.getByTestId('fm-fun-scale-row-1706')).toContainText('当前 41 名，缩至 25 名');
  await expect(page.getByTestId('fm-fun-scale-row-1709')).toContainText('当前 12 名，缩至 7 名');
  await page.getByTestId('fm-fun-scale-confirm').click();
  await expect(page).toHaveURL(/#\/duel\?.*m=mix/);
  expect(decodeMaRows(page.url())).toEqual([
    { uid: '359', qty: '88' },
    { uid: '1706', qty: '25' },
    { uid: '1709', qty: '7' },
  ]);
});

test('issue 2635 R1 P1-3: 输入 0 后 Tab+Enter 不导航，109 开预览后清空立即关闭且不可提交', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/formations?civ=Koreans&mode=fun&route=koreans-fun-fire-lancer-keep');
  const input = page.getByTestId('fm-fun-count-input');
  await input.fill('0');
  await expect(page.getByTestId('fm-fun-count-error')).toBeVisible();
  const duelBtn = page.getByTestId('fm-fun-duel-link');
  await expect(duelBtn).toBeDisabled();
  await expect(duelBtn).not.toHaveAttribute('href');
  await input.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/formations\?/);

  await input.fill('109');
  await page.getByTestId('fm-fun-scale-preview-btn').click();
  await expect(page.getByTestId('fm-fun-scale-preview-panel')).toBeVisible();
  await input.fill('');
  await expect(page.getByTestId('fm-fun-scale-preview-panel')).toHaveCount(0);
  await expect(page.getByTestId('fm-fun-count-error')).toBeVisible();
  await expect(page).toHaveURL(/#\/formations\?/);
});

test('issue 2635 R1 P1-4: 冷开与热切坏 age 不误报未收录，恢复帝王保留 mode=fun', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const badSearch of ['?civ=Koreans&mode=fun&age=bogus', '?civ=Koreans&mode=fun&age=4&age=3']) {
    // 冷开
    await page.goto(`./#/formations${badSearch}`);
    await expect(page.getByTestId('formations-invalid-age')).toBeVisible();
    await expect(page.getByTestId('fm-fun-uncollected-empty')).toHaveCount(0);
    await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
    // 恢复至帝王应回到趣味视图
    await page.getByRole('button', { name: '从帝王时代看起' }).click();
    await expect(page.getByTestId('fm-fun-detail-view')).toBeVisible();
    await expect(page).toHaveURL(/mode=fun/);
  }
  // 热切：从有效趣味详情改 hash 至坏 age
  await page.evaluate(() => { window.location.hash = '#/formations?civ=Koreans&mode=fun&age=bogus'; });
  await expect(page.getByTestId('formations-invalid-age')).toBeVisible();
  await expect(page.getByTestId('fm-fun-uncollected-empty')).toHaveCount(0);
});

test('issue 2635 R1 P2-1/P2-2/P2-3: 筛选提示保留、未收录文明显式坏路线、单次 replaceState 与同题回跳聚焦', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // P2-1a：funCategory=typo 保留恢复提示
  await page.goto('./#/formations?mode=fun&funCategory=typo');
  await expect(page.getByTestId('fm-fun-filter-invalid')).toBeVisible();
  await expect(page).toHaveURL(/funCategory=typo/);

  // P2-1b：未收录文明 + 显式坏路线先显示路线失配
  await page.goto('./#/formations?civ=Franks&mode=fun&route=nonsense');
  await expect(page.getByTestId('formations-invalid-route')).toBeVisible();
  await expect(page.getByTestId('fm-fun-uncollected-empty')).toHaveCount(0);

  // P2-2：冲突链接带退役键仅触发 1 次 URL 变更的 replaceState
  const page2 = await page.context().newPage();
  await page2.addInitScript(() => {
    const urls: string[] = [];
    const orig = history.replaceState.bind(history);
    history.replaceState = (data, unused, url) => {
      const next = url != null ? String(url) : window.location.href;
      if (next !== window.location.href) urls.push(next);
      return orig(data, unused, url);
    };
    (window as unknown as { __fmReplaceUrls: string[] }).__fmReplaceUrls = urls;
  });
  await page2.goto('./#/formations?civ=Koreans&mode=fun&age=4&route=koreans-fire-lancer-garrison&wing=old');
  await expect(page2).toHaveURL(/#\/formations\?civ=Koreans&age=4&route=koreans-fire-lancer-garrison$/);
  const replaceUrls = await page2.evaluate(() => (window as unknown as { __fmReplaceUrls: string[] }).__fmReplaceUrls);
  expect(replaceUrls.length).toBeLessThanOrEqual(1);
  await page2.close();

  // P2-3：常规同题链接跳回趣味版时焦点落到趣味标题
  await page.goto('./#/formations?civ=Koreans&age=4&route=koreans-fire-lancer-garrison');
  await page.getByTestId('fm-standard-fun-link-anchor').click();
  await expect(page.getByTestId('fm-fun-detail-title')).toBeFocused();
});

test('issue 2671: 波希米亚趣味版 68 人编制、PK 往返零清理及常规高金版弱点互链与口径分离', async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./#/formations?civ=Bohemians&mode=fun&route=bohemians-fun-hussite-fortress');
    await expect(page.getByTestId('fm-fun-detail-title')).toHaveText('长戟战车榴弹炮移动堡垒');
    await expect(page.getByTestId('fm-fun-field-row-359')).toContainText('50 名');
    await expect(page.getByTestId('fm-fun-field-row-1706')).toContainText('14 名');
    await expect(page.getByTestId('fm-fun-field-row-1709')).toContainText('4 名');
    await expect(page.getByTestId('fm-fun-train-total')).toContainText('1,750 食、3,690 木、2,020 金');
    await expect(page.getByTestId('fm-fun-entity-readout')).toContainText('68 / 120');
    await expect(page.getByTestId('fm-fun-no-buildings')).toBeVisible();
    await expect(page.getByTestId('fm-fun-chem-note')).toBeVisible();
    await expect(page.locator('[data-testid="fm-fun-tech-list"] li')).toHaveCount(10);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.goto('./#/formations?civ=Bohemians&age=4&route=bohemians-hussite-wagon-handcannon-houfnice&unlock=47');
    await expect(page.getByTestId('fm-weakness-bar')).toContainText('缺反骑前排，被纯重骑或波兰翼骑正面强冲易崩且贴脸混战榴弹炮友伤极重；战车受城堡产能约束且推进偏慢。');
    await expect(page.getByTestId('fm-standard-fun-link')).toContainText('长戟战车榴弹炮移动堡垒');
    await expect(page.getByTestId('fm-steady-remaining')).toContainText('72 人口');
    await expect(page.getByTestId('fm-roster-qty-1706')).toContainText('11');
    await expect(page.getByTestId('fm-roster-qty-5')).toContainText('56');
    await expect(page.getByTestId('fm-roster-qty-1709')).toContainText('5');
    await page.getByTestId('fm-details-toggle').click();
    await expect(page.locator('[id$="-details-body"]')).toContainText('黄金充裕且对手以步兵、弓兵为主时启用，严格战车居前、火枪居中、榴弹炮殿后并防多线绕袭；资源吃紧或遇重骑、翼骑强冲先转长戟护炮。');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  // 趣味版进 PK 零清理横幅且往返幂等
  await page.goto('./#/formations?civ=Bohemians&mode=fun&route=bohemians-fun-hussite-fortress');
  await page.getByTestId('fm-fun-duel-link').click();
  await expect(page).toHaveURL(/#\/duel\?.*m=mix/);
  const firstDuelUrl = page.url();
  await expect(page.locator('[data-t="duel-buildings-cleaned"]')).toHaveCount(0);
  expect(decodeMaRows(firstDuelUrl)).toEqual([
    { uid: '359', qty: '50' },
    { uid: '1706', qty: '14' },
    { uid: '1709', qty: '4' },
  ]);
  await page.goBack();
  await expect(page.getByTestId('fm-fun-detail-title')).toHaveText('长戟战车榴弹炮移动堡垒');
  await page.getByTestId('fm-fun-duel-link').click();
  await expect(page).toHaveURL(firstDuelUrl);

  // 常规高金版 70 人单批试算与 72 人稳态口径分离 + 反向互链切换
  await page.goto('./#/formations?civ=Bohemians&age=4&route=bohemians-hussite-wagon-handcannon-houfnice&n=70&unlock=47');
  await expect(page.getByTestId('fm-steady-remaining')).toContainText('72 人口');
  const trialBody = page.getByTestId('fm-trial-body');
  await expect(trialBody).toBeVisible();
  await expect(trialBody).toContainText('11');
  await expect(trialBody).toContainText('54');
  await expect(trialBody).toContainText('5');
  await page.getByTestId('fm-standard-fun-link-anchor').click();
  await expect(page.getByTestId('fm-fun-detail-title')).toHaveText('长戟战车榴弹炮移动堡垒');
  await expect(page.getByTestId('fm-fun-detail-title')).toBeFocused();
});
