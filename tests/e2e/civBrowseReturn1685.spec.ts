import { expect, test, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on('pageerror', (error) => messages.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') messages.push(message.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function waitFrames(page: Page, count: number) {
  await page.evaluate(
    (frames) =>
      new Promise<void>((resolve) => {
        let left = frames;
        const step = () => {
          left -= 1;
          if (left <= 0) resolve();
          else window.requestAnimationFrame(step);
        };
        window.requestAnimationFrame(step);
      }),
    count,
  );
}

test('Issue 1685 列表详情返回链复选目标卡、不打开速览且持久边线', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/civs?q=%E4%B8%8D%E5%88%97%E9%A2%A0');
  const card = page.locator('#grid .card[data-civ="Britons"]');
  await expect(card).toBeVisible();
  await card.click();
  await expect(page.locator('#civ-preview')).toBeVisible();
  await page.getByRole('link', { name: '打开完整文明资料', exact: true }).click();
  await expect(page).toHaveURL(/#\/civ\/Britons\?civList=/);
  await page.getByTestId('civ-identity').getByRole('link', { name: '返回筛选结果', exact: true }).click();
  await expect(card).toBeFocused();
  await expect(card).toHaveClass(/\bis-return-target\b/);
  await expect(page.locator('#civ-preview')).toBeHidden();
  await page.keyboard.press('Tab');
  await expect(card).not.toBeFocused();
  await expect(card).toHaveClass(/\bis-return-target\b/);
});

async function switchDetailCiv(page: Page, query: string, targetEn: string) {
  await page.locator('#civ-head-switch').click();
  await expect(page.locator('.cp-q')).toBeFocused();
  await page.locator('.cp-q').fill(query);
  await page.locator(`.cp-opt[data-civ="${targetEn}"]`).click();
  await expect(page).toHaveURL(new RegExp(`#\\/civ\\/${targetEn}\\?civList=`));
}

const britonsUrl = './#/civs?view=globe&q=%E4%B8%8D%E5%88%97%E9%A2%A0';
const detailLink = (page: Page) => page.getByTestId('globe-explore-card').getByRole('link', { name: '查看文明详情', exact: true });
const returnLink = (page: Page) => page.getByTestId('civ-identity').getByRole('link', { name: '返回地球筛选结果', exact: true });

async function latestSnapshot(page: Page) {
  return page.evaluate(() => {
    const snapshots = JSON.parse(sessionStorage.getItem('aoe2.civBrowseReturn.v1') ?? '[]');
    return snapshots[0] as { id: string; civ: string; pose: { lat: number; lng: number; altitude: number }; consumed?: boolean };
  });
}

function expectPose(actual: Awaited<ReturnType<typeof latestSnapshot>>['pose'], expected: typeof actual) {
  expect(actual.lat).toBeCloseTo(expected.lat, 2);
  expect(actual.lng).toBeCloseTo(expected.lng, 2);
  expect(actual.altitude).toBeCloseTo(expected.altitude, 2);
}

for (const width of [1280, 390]) {
  for (const via of ['link', 'POP']) {
    test(`唯一命中 ${width} ${via} 恢复用户镜头且不会被延迟飞镜覆盖`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(britonsUrl);
      const pin = page.locator('[data-globe-pin="Britons"]');
      await expect(page.getByRole('button', { name: '放大视图', exact: true })).toBeVisible();
      // Cross the unique-hit timer before manually framing and zooming the pin.
      await page.waitForTimeout(350);
      await pin.click();
      await page.getByRole('button', { name: '放大视图', exact: true }).click();
      await detailLink(page).click();
      await expect(page).toHaveURL(/#\/civ\/Britons\?/);
      const before = (await latestSnapshot(page)).pose;
      expect(before.altitude).toBeLessThan(1.2);
      if (via === 'link') await returnLink(page).click();
      else await page.goBack();
      await expect(page.locator('.civ-globe-card-close')).toBeFocused();
      expect((await latestSnapshot(page)).consumed).toBe(true);
      // Reduced motion makes the 300ms callback apply its final pose immediately.
      await page.waitForTimeout(400);
      await expect(pin).toHaveAttribute('aria-pressed', 'true');
      await detailLink(page).click();
      await expect(page).toHaveURL(/#\/civ\/Britons\?/);
      const after = (await latestSnapshot(page)).pose;
      await info.attach('camera-poses', { body: JSON.stringify({ before, after }), contentType: 'application/json' });
      expectPose(after, before);
    });
  }
}

async function openFranksDetailFromLanGlobe(page: Page, zoomSteps = 0) {
  await page.goto('./#/civs?view=globe&q=%E5%85%B0');
  await expect(page.getByTestId('civ-globe-stage')).toBeVisible();
  await expect(page.locator('#cnt')).toHaveText('3 / 56');
  await page.getByTestId('globe-region-bar').getByRole('button', { name: '西欧与北欧', exact: true }).click();
  const franksPin = page.locator('[data-globe-pin="Franks"]');
  await expect(franksPin).toBeVisible();
  await franksPin.click();
  for (let step = 0; step < zoomSteps; step++) await page.getByRole('button', { name: '放大视图', exact: true }).click();
  await expect(page.getByTestId('globe-explore-card')).toBeVisible();
  await page.getByTestId('globe-explore-card').getByRole('link', { name: '查看文明详情', exact: true }).click();
  await expect(page).toHaveURL(/#\/civ\/Franks\?civList=/);
}

async function openTechTreeChapter(page: Page) {
  const link = page.locator('.civ-chapters').getByRole('link', { name: '科技树', exact: true });
  await link.click();
  await expect(page).toHaveURL(/#techtree$/);
  await expect(page.locator('#techtree')).toBeFocused();
  return link;
}

for (const via of ['link', 'POP']) {
  test(`R3 科技树保留浏览来源：${via} 正确复选并恢复实拍镜头`, async ({ page }, info) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openFranksDetailFromLanGlobe(page, 2);
    const before = await latestSnapshot(page);
    expect(before.pose.altitude).toBeLessThan(1);
    const chapter = await openTechTreeChapter(page);
    const restored = via === 'link' ? 'Franks' : 'Poles';
    let pickerState: unknown;
    if (via === 'link') {
      await chapter.click();
      await expect(page.locator('#techtree')).toBeFocused();
      const chapterKey = await page.evaluate(() => history.state.key);
      await switchDetailCiv(page, '法兰克', 'Franks');
      await expect(page).toHaveURL(/#techtree$/);
      expect(await page.evaluate(() => history.state.key)).toBe(chapterKey);
      await returnLink(page).click();
    } else {
      await switchDetailCiv(page, '波兰', 'Poles');
      pickerState = await page.evaluate(() => history.state.usr);
      await page.goBack();
      await expect(page).toHaveURL(/\/civ\/Franks\?.*#techtree$/);
      await page.goBack();
      await expect(page).toHaveURL(/\/civ\/Franks\?[^#]+$/);
      await page.goBack();
    }
    await expect(page.locator('#q')).toHaveValue('兰');
    await expect(page.locator(`[data-globe-pin="${restored}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('globe-explore-card')).toBeVisible();
    await expect(page.locator('.civ-globe-card-close')).toBeFocused();
    expect(await latestSnapshot(page)).toMatchObject({ id: before.id, civ: restored, consumed: true });
    if (via === 'POP') expect(pickerState).toEqual({ civBrowseRestore: { originId: before.id, sourceView: 'globe', targetCiv: 'Poles' } });
    // Observe beyond both the delayed unique-result effect and a standard flight.
    await page.waitForTimeout(850);
    await detailLink(page).click();
    const after = await latestSnapshot(page);
    await info.attach('chapter-poses', { body: JSON.stringify({ before: before.pose, after: after.pose }), contentType: 'application/json' });
    expectPose(after.pose, via === 'link' ? before.pose : { lat: 50.06, lng: 27.44, altitude: 1.24 });
  });
}

test('R4 地球：法兰克科技树在切波兰、Back/Forward/Back 后仍恢复原镜头', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFranksDetailFromLanGlobe(page, 2);
  const before = await latestSnapshot(page);
  expect(before.pose.altitude).toBeCloseTo(0.72, 2);
  await openTechTreeChapter(page);
  await switchDetailCiv(page, '波兰', 'Poles');
  await page.goBack();
  await expect(page).toHaveURL(/\/civ\/Franks\?.*#techtree$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/civ\/Poles\?/);
  await page.goBack();
  await expect(page).toHaveURL(/\/civ\/Franks\?.*#techtree$/);
  await returnLink(page).press('Enter');
  await expect(page.locator('#q')).toHaveValue('兰');
  await expect(page.locator('[data-globe-pin="Franks"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.civ-globe-card-close')).toBeFocused();
  expect(await latestSnapshot(page)).toMatchObject({ id: before.id, civ: 'Poles', consumed: true });
  await page.waitForTimeout(850);
  // The normal detail link captures the actual settled scene, not the previous stored expectation.
  await detailLink(page).press('Enter');
  const after = await latestSnapshot(page);
  expect(after.id).not.toBe(before.id);
  await info.attach('interleaved-poses', { body: JSON.stringify({ before: before.pose, after: after.pose }), contentType: 'application/json' });
  expectPose(after.pose, before.pose);
});

test('R4 原生 hash 进入地球：详情 PUSH 不破坏索引，真实 Back 恢复来源', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/civ/Chinese#formations');
  await expect(page.locator('#formations-title')).toBeVisible();
  await page.goto(britonsUrl);
  await expect(page.getByTestId('globe-unique-hit-cta')).toBeVisible();
  expect(await page.evaluate(() => history.state)).toBeNull();
  await page.getByTestId('globe-unique-hit-cta').press('Enter');
  await expect(page).toHaveURL(/#\/civ\/Britons\?civList=/u);
  expect(await page.evaluate(() => history.state.idx)).toBe(1);
  const origin = await latestSnapshot(page);
  await page.goBack();
  await expect(page.locator('[data-globe-pin="Britons"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.civ-globe-card-close')).toBeFocused();
  expect(await latestSnapshot(page)).toMatchObject({ id: origin.id, consumed: true });
  expect(await page.evaluate(() => history.state)).toMatchObject({ idx: null, aoe2ReturnEntry: origin.id });
  expect(new URL(page.url()).hash).toBe(new URL(britonsUrl, page.url()).hash);
});

test('R3 列表经阵容章节返回仍回焦；重复访问已消费来源不重放', async ({ page }) => {
  await page.goto('./#/civs?q=%E5%85%B0');
  const card = page.locator('#grid .card[data-civ="Franks"]');
  await card.click();
  await page.getByRole('link', { name: '打开完整文明资料', exact: true }).click();
  await page.locator('.civ-chapters a[href$="#formations"]').click();
  await expect(page.locator('#formations-title')).toBeFocused();
  await page.getByTestId('civ-identity').getByRole('link', { name: '返回筛选结果', exact: true }).click();
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport();
  await expect(page.locator('#civ-preview')).toBeHidden();
  expect((await latestSnapshot(page)).consumed).toBe(true);
  await page.goBack();
  await expect(page).toHaveURL(/#formations$/);
  await page.goForward();
  await expect(card).toBeVisible();
  await expect(card).not.toHaveClass(/\bis-return-target\b/);
  await expect(card).not.toBeFocused();
});

test('R3 共享详情直开没有来源，科技树及阵容章节点仍独立回焦', async ({ page }) => {
  await page.goto('./#/civ/Franks?civList=view%3Dglobe%26q%3D%25E5%2585%25B0');
  await openTechTreeChapter(page);
  expect(await page.evaluate(() => history.state.usr)).toEqual({ civChapterFocus: 'techtree' });
  await page.locator('.civ-chapters a[href$="#formations"]').click();
  await expect(page.locator('#formations-title')).toBeFocused();
  expect(await page.evaluate(() => history.state.usr)).toEqual({ focusFormation: true });
  await returnLink(page).click();
  await expect(page.getByTestId('civ-globe-stage')).toBeVisible();
  await expect(page.locator('#cnt')).toHaveText('3 / 56');
  await expect(page.locator('[data-globe-pin][aria-pressed="true"]')).toHaveCount(0);
  await expect(page.getByTestId('globe-explore-card')).toHaveCount(0);
  expect(await page.evaluate(() => history.state.usr)).toBeNull();
});

test('Issue 1685 CivPicker 切到集合外 Franks 后点击返回 q=不列颠：静默不复选且无错误浮卡', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/civs?view=globe&q=%E4%B8%8D%E5%88%97%E9%A2%A0');
  await expect(page.getByTestId('globe-unique-hit-status')).toContainText('已聚焦唯一命中 · 不列颠');
  await page.getByTestId('globe-unique-hit-cta').click();
  await expect(page).toHaveURL(/#\/civ\/Britons\?civList=/);

  await switchDetailCiv(page, '法兰克', 'Franks');
  await page.getByTestId('civ-identity').getByRole('link', { name: '返回地球筛选结果', exact: true }).click();
  await expect(page).toHaveURL(/#\/civs\?view=globe&q=/);
  await expect(page.locator('#q')).toHaveValue('不列颠');
  await expect(page.getByTestId('globe-unique-hit-status')).toContainText('已聚焦唯一命中 · 不列颠');
  await expect(page.locator('[data-globe-pin][aria-pressed="true"]')).toHaveCount(0);
  await expect(page.getByTestId('globe-explore-card')).toHaveCount(0);
  await expect(page.locator('.civ-globe-modal')).toHaveCount(0);
  await expect(page.getByText('原筛选条件无法恢复，将打开全部文明。', { exact: true })).toHaveCount(0);
});

test('Issue 1685 CivPicker 经阵容章切到集合外 Franks 后浏览器 POP 回 q=不列颠：静默放弃失配复选', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/civs?view=globe&q=%E4%B8%8D%E5%88%97%E9%A2%A0');
  await expect(page.getByTestId('globe-unique-hit-status')).toContainText('已聚焦唯一命中 · 不列颠');
  await page.getByTestId('globe-unique-hit-cta').click();
  await expect(page).toHaveURL(/#\/civ\/Britons\?civList=/);

  await page.locator('.civ-chapters a[href$="#formations"]').click();
  await expect(page.locator('#formations-title')).toBeFocused();
  await switchDetailCiv(page, '法兰克', 'Franks');
  await page.goBack();
  await expect(page).toHaveURL(/#formations$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Britons\?civList=/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/civs\?view=globe&q=/);
  await expect(page.locator('#q')).toHaveValue('不列颠');
  await expect(page.getByTestId('globe-unique-hit-status')).toContainText('已聚焦唯一命中 · 不列颠');
  await expect(page.locator('[data-globe-pin][aria-pressed="true"]')).toHaveCount(0);
  await expect(page.getByTestId('globe-explore-card')).toHaveCount(0);
  await expect(page.locator('.civ-globe-modal')).toHaveCount(0);
});

test('Issue 1685 CivPicker 切到仍在集合内文明后点击返回：复选新文明并恢复浮卡焦点', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openFranksDetailFromLanGlobe(page);

  await switchDetailCiv(page, '波兰', 'Poles');
  await page.getByTestId('civ-identity').getByRole('link', { name: '返回地球筛选结果', exact: true }).click();
  await expect(page).toHaveURL(/#\/civs\?view=globe&q=/);
  await expect(page.locator('#q')).toHaveValue('兰');
  await expect(page.locator('[data-globe-pin="Franks"]')).toHaveAttribute('aria-pressed', 'false');
  const polesPin = page.locator('[data-globe-pin="Poles"]');
  await expect(polesPin).toHaveAttribute('aria-pressed', 'true');
  const card = page.getByTestId('globe-explore-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('波兰');
  await expect(card).toContainText('Poles');
  await expect(page.locator('.civ-globe-card-close')).toBeFocused();
  await expectPolesCamera(page);
});

test('Issue 1685 CivPicker 切到仍在集合内文明后浏览器 POP：复选新文明并恢复浮卡焦点', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openFranksDetailFromLanGlobe(page);

  await switchDetailCiv(page, '波兰', 'Poles');
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Franks\?civList=/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/civs\?view=globe&q=/);
  await expect(page.locator('#q')).toHaveValue('兰');
  await expect(page.locator('[data-globe-pin="Franks"]')).toHaveAttribute('aria-pressed', 'false');
  const polesPin = page.locator('[data-globe-pin="Poles"]');
  await expect(polesPin).toHaveAttribute('aria-pressed', 'true');
  const card = page.getByTestId('globe-explore-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('波兰');
  await expect(card).toContainText('Poles');
  await expect(page.locator('.civ-globe-card-close')).toBeFocused();
  await expectPolesCamera(page);
});

async function expectPolesCamera(page: Page) {
  await detailLink(page).click();
  await expect(page).toHaveURL(/#\/civ\/Poles\?/);
  const snapshot = await latestSnapshot(page);
  await test.info().attach('picker-camera', { body: JSON.stringify(snapshot.pose), contentType: 'application/json' });
  expectPose(snapshot.pose, { lat: 50.06, lng: 27.44, altitude: 1.24 });
}

test('CivPicker 后退到旧详情再点返回时仍复选当前阅读文明', async ({ page }) => {
  await openFranksDetailFromLanGlobe(page);
  await switchDetailCiv(page, '波兰', 'Poles');
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Franks\?/);
  await returnLink(page).click();
  await expect(page.locator('[data-globe-pin="Franks"]')).toHaveAttribute('aria-pressed', 'true');
});

test('有 opener 的新标签继承快照，但只有原标签首个 history entry 能恢复文明', async ({ page }) => {
  await page.goto(britonsUrl);
  const shareUrl = page.url();
  await expect(page.getByTestId('globe-unique-hit-cta')).toBeVisible();
  expect(await page.evaluate(() => history.state?.idx)).toBe(0);
  await page.getByTestId('globe-unique-hit-cta').click();
  await expect(page).toHaveURL(/#\/civ\/Britons\?/);
  const original = await latestSnapshot(page);
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.evaluate((url) => { window.open(url, '_blank'); }, shareUrl),
  ]);
  const popupErrors: string[] = [];
  popup.on('pageerror', (error) => popupErrors.push(error.message));
  popup.on('console', (message) => { if (message.type() === 'error') popupErrors.push(message.text()); });
  try {
    await expect(popup.locator('[data-globe-pin="Britons"]')).toBeVisible();
    await waitFrames(popup, 8);
    expect(await popup.evaluate(() => ({ opener: !!window.opener, routeState: history.state?.usr ?? null }))).toEqual({ opener: true, routeState: null });
    expect(await latestSnapshot(popup)).toMatchObject({ id: original.id, civ: 'Britons' });
    expect((await latestSnapshot(popup)).consumed).toBeUndefined();
    await expect(popup.locator('[data-globe-pin][aria-pressed="true"]')).toHaveCount(0);
    await expect(popup.getByTestId('globe-explore-card')).toHaveCount(0);
    await expect(popup.locator('.civ-globe-card-close')).toHaveCount(0);
    expect(popupErrors).toEqual([]);
  } finally {
    await popup.close();
  }
  await page.goBack();
  await expect(page.locator('[data-globe-pin="Britons"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.civ-globe-card-close')).toBeFocused();
  expect(await latestSnapshot(page)).toMatchObject({ id: original.id, consumed: true });
  await page.goForward();
  await expect(page).toHaveURL(/#\/civ\/Britons\?/);
  await page.goBack();
  await expect(page.locator('[data-globe-pin="Britons"]')).toHaveAttribute('aria-pressed', 'false');
  await waitFrames(page, 8);
  await expect(page.getByTestId('globe-explore-card')).toHaveCount(0);
});

test('Issue 1685 文明回程 consume-once：离开再回同一 history entry 不再恢复或抢焦点', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openFranksDetailFromLanGlobe(page);
  await page.goBack();
  await expect(page).toHaveURL(/#\/civs\?view=globe&q=/);
  const franksPin = page.locator('[data-globe-pin="Franks"]');
  await expect(franksPin).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('globe-explore-card')).toBeVisible();
  await expect(page.locator('.civ-globe-card-close')).toBeFocused();
  expect((await latestSnapshot(page)).consumed).toBe(true);

  await page.locator('header.topbar a[data-t="home"]').click();
  await expect(page.getByTestId('civ-globe-stage')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/#\/civs\?view=globe&q=/);
  await expect(page.getByTestId('civ-globe-stage')).toBeVisible();
  await waitFrames(page, 8);
  await expect(page.locator('[data-globe-pin][aria-pressed="true"]')).toHaveCount(0);
  await expect(page.getByTestId('globe-explore-card')).toHaveCount(0);
  await expect(page.locator('.civ-globe-card-close')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('civ-globe-card-close'))).toBe(
    false,
  );
});
