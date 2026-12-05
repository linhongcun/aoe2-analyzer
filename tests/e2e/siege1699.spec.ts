import { expect, test, type Page } from '@playwright/test';

function hashParams(url: string): URLSearchParams {
  const hash = new URL(url).hash;
  return new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');
}

async function mockClipboard(page: Page, fail = false) {
  await page.addInitScript((shouldFail) => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          (window as unknown as { __copied?: string }).__copied = text;
          return shouldFail ? Promise.reject(new Error('denied')) : Promise.resolve();
        },
      },
    });
  }, fail);
}

async function expectTractionMetrics(page: Page, hits: string, game: string, real: string) {
  await expect(page.getByTestId('siege-hits')).toHaveText(hits);
  await expect(page.getByTestId('siege-game-seconds')).toHaveText(game);
  await expect(page.getByTestId('siege-real-seconds')).toHaveText(real);
}

async function patchCastleInActualCore(page: Page, mode: 'delete-hp' | 'null-hp' | 'delete-barm') {
  const patched = await page.evaluate(async (kind) => {
    const urls = performance
      .getEntriesByType('resource')
      .map((entry) => (entry as PerformanceResourceTiming).name)
      .filter((url) => url.endsWith('.js'));
    for (const url of urls) {
      try {
        const mod = (await import(url)) as {
          CORE?: { buildings: { id: number; hp?: unknown; barm?: unknown }[]; buildingById: Record<number, { hp?: unknown; barm?: unknown }> };
        };
        const core = mod.CORE;
        if (!core?.buildingById?.[82]) continue;
        const index = core.buildings.findIndex((b) => b.id === 82);
        const original = core.buildingById[82];
        const clone = { ...original };
        if (kind === 'delete-hp') delete clone.hp;
        if (kind === 'null-hp') clone.hp = null;
        if (kind === 'delete-barm') delete clone.barm;
        core.buildings[index] = clone as never;
        core.buildingById[82] = clone;
        return { url, index };
      } catch {
        // 非核心分包没有 CORE 导出，继续找实际核心目录模块。
      }
    }
    return null;
  }, mode);
  expect(patched, '测试替身必须命中实际核心目录模块').toBeTruthy();
  await page.evaluate(() => {
    location.hash = '#/';
  });
  await expect(page.getByTestId('siege-page')).toHaveCount(0);
}

async function reopenSiege(page: Page, query: string) {
  await page.evaluate((q) => {
    location.hash = `#/siege${q}`;
  }, query);
  await expect(page.getByTestId('siege-page')).toBeVisible();
}

test.describe('Issue 1699: 牵引抛石机攻城拆建筑', () => {
  test('1280 概览与模拟器入口：文明、实际已选科技、键盘 Enter、新标签 href 与 Back 恢复', async ({ page, context }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/unit/1942/Shu');
    const overview = page.getByTestId('unit-siege-overview-entry');
    await expect(overview).toBeVisible();
    await expect(overview).toHaveAttribute('href', '#/siege?unit=1942&civ=Shu');
    await expect(page.locator('.ud-siege-tool')).toContainText('用当前文明拆建筑');
    await expect(page.locator('.ud-siege-tool')).toContainText('蜀 · 不预选攻方科技。');
    await expect(page.getByTestId('unit-siege-entry')).toHaveCount(0);

    await page.goto('./#/unit/1942');
    await expect(page.getByTestId('unit-siege-overview-entry')).toHaveAttribute('href', '#/siege?unit=1942');
    await expect(page.locator('.ud-siege-tool')).toContainText('不限文明 · 不预选攻方科技。');

    await page.goto('./#/unit/1942/Chinese');
    await expect(page.getByTestId('unit-siege-overview-entry')).toHaveAttribute('href', '#/siege?unit=1942&civ=Chinese');
    await page.goto('./#/unit/1942/Chinese?tab=sim');
    await expect(page.getByTestId('sim-siege-entry')).toHaveCount(1);
    await expect(page.getByTestId('sim-siege-entry')).toHaveAttribute('href', '#/siege?unit=1942&civ=Chinese');
    await expect(page.locator('.ud-workspace')).toContainText('中国 · 不带入攻方科技。');
    await expect(page.locator('.ud-workspace')).toContainText('该文明无法训练本单位，因此不给出该文明的近似模拟值。');
    await expect(page.locator('.ud-workspace')).not.toContainText('当前设置下的近似模拟值');

    await page.goto('./#/unit/1942/Shu/4/47,377/?tab=sim');
    const simEntry = page.getByTestId('sim-siege-entry');
    await expect(simEntry).toHaveCount(1);
    await expect(page.locator('.ud-workspace .ud-siege-tool')).toContainText('用牵引抛石机拆建筑');
    await expect(page.locator('.ud-workspace .ud-siege-tool')).toContainText('蜀 · 带入化学、攻城技师。');
    await expect(simEntry).toHaveAttribute('href', '#/siege?unit=1942&civ=Shu&techs=47%2C377');
    const href = await simEntry.getAttribute('href');
    const newTab = await context.newPage();
    await newTab.goto(`./${href}`);
    await expect(newTab.getByTestId('siege-result')).toBeVisible();
    await expectTractionMetrics(newTab, '4', '33', '19.4');
    await newTab.close();

    await page.getByRole('button', { name: '清空', exact: true }).click();
    await expect(page.locator('.ud-workspace .ud-siege-tool')).toContainText('蜀 · 不带入攻方科技。');
    await expect(simEntry).toHaveAttribute('href', '#/siege?unit=1942&civ=Shu');
    await page.getByRole('checkbox', { name: /化学/ }).check();
    await page.getByRole('checkbox', { name: /攻城技师/ }).check();
    await expect(simEntry).toHaveAttribute('href', '#/siege?unit=1942&civ=Shu&techs=47%2C377');
    await simEntry.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('siege-result')).toBeVisible();
    expect(hashParams(page.url()).get('techs')).toBe('47,377');
    await page.goBack();
    await expect(page.getByTestId('sim-siege-entry')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /化学/ })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: /攻城技师/ })).toBeChecked();
  });

  test('1280 非默认七字段、规范链接复制/手动复制、洁净上下文刷新和焦点落点', async ({ page, context }) => {
    await mockClipboard(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/siege?unit=1942&n=6&bldg=79&civ=Shu&armor=50&techs=47&bage=3');
    await expect(page.getByTestId('siege-result')).toBeVisible();
    await expect.poll(() => new URL(page.url()).hash).toBe('#/siege?unit=1942&n=6&bldg=79&civ=Shu&armor=50&techs=47&bage=3');
    await expect(page.getByLabel('攻城单位', { exact: true })).toHaveValue('1942');
    await expect(page.getByLabel('数量', { exact: true })).toHaveValue('6');
    await expect(page.getByLabel('目标建筑', { exact: true })).toHaveValue('79');
    await expect(page.getByLabel('攻方文明', { exact: true })).toHaveValue('Shu');
    await expect(page.getByTestId('siege-target-age').getByRole('button', { name: '城堡', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('checkbox', { name: '石工术', exact: true })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: '化学', exact: true })).toBeChecked();
    await expectTractionMetrics(page, '1', '0', '0');
    await expect(page.getByTestId('siege-shot-damage')).toHaveText('276');
    await expect(page.getByTestId('siege-volley-damage')).toHaveText('1656');
    await expect(page.getByTestId('siege-target-hp')).toHaveText('1122 HP');
    await expect(page.getByTestId('siege-compare')).toContainText('齐射轮数');

    await page.getByRole('button', { name: '复制分享链接', exact: true }).click();
    await expect(page.locator('.calc-dock-note')).toContainText('链接已复制');
    const copied = await page.evaluate(() => (window as unknown as { __copied: string }).__copied);
    expect(copied).toContain('#/siege?unit=1942&n=6&bldg=79&civ=Shu&armor=50&techs=47&bage=3');
    expect(copied).toMatch(/^http/);
    const clean = await context.newPage();
    await clean.goto(copied.replace(/^https?:\/\/[^/]+\//, './'));
    await expectTractionMetrics(clean, '1', '0', '0');
    await clean.reload();
    await expectTractionMetrics(clean, '1', '0', '0');
    await clean.close();

    const jump = page.getByRole('button', { name: '看结果', exact: true });
    if (await jump.count()) {
      await jump.click();
      await expect(page.locator('#siege-result-title')).toBeFocused();
    }

    const manual = await context.newPage();
    await mockClipboard(manual, true);
    await manual.goto('./#/siege?unit=1942&n=6&bldg=79&civ=Shu&armor=50&techs=47&bage=3');
    await manual.getByRole('button', { name: '复制分享链接', exact: true }).click();
    await expect(manual.locator('.calc-dock-note')).toContainText('自动复制失败');
    await expect(manual.locator('.siege-share input')).toHaveValue(copied);
    await manual.getByLabel('数量', { exact: true }).fill('5');
    await expect(manual.locator('.siege-share')).toHaveCount(0);
    await manual.close();
  });

  test('1280 吴脏链接裁剪、蜀吴魏切换、中国停算/刷新与恢复，不保留旧数字', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/siege?unit=1942&n=6&bldg=79&civ=Wu&armor=50&techs=47%2C377%2C1081%2C99999&bage=3');
    await expect(page.getByTestId('siege-result')).toBeVisible();
    expect(hashParams(page.url()).get('techs')).toBe('47');
    expect(hashParams(page.url()).get('armor')).toBe('50');
    expect(hashParams(page.url()).get('bage')).toBe('3');
    await expect(page.getByTestId('siege-techs-trimmed')).toHaveText('已自动移出当前攻方时代或文明不适用的科技。实际计入：化学。');
    await expect(page.getByTestId('siege-how')).toContainText('仅算主弹，卧虎的额外弹丸未计入。');
    await expectTractionMetrics(page, '1', '0', '0');

    await page.getByLabel('攻方文明', { exact: true }).selectOption('Wei');
    expect(hashParams(page.url()).get('techs')).toBe('47');
    await expect(page.getByTestId('siege-result')).toBeVisible();
    await page.getByLabel('攻方文明', { exact: true }).selectOption('Chinese');
    await expect(page.getByTestId('siege-unverified')).toBeVisible();
    await expect(page.getByTestId('siege-unverified')).toContainText('该文明不可训练');
    await expect(page.getByTestId('siege-unverified-reason')).toHaveText('中国无法训练牵引抛石机。可换为魏、蜀或吴，也可更换攻城单位。');
    await expect(page.getByTestId('siege-attacker-techs').locator('input[type="checkbox"]')).toHaveCount(0);
    await expect(page.getByTestId('siege-hits')).toHaveCount(0);
    await expect(page.getByTestId('siege-compare')).toHaveCount(0);
    expect(hashParams(page.url()).get('unit')).toBe('1942');
    expect(hashParams(page.url()).get('civ')).toBe('Chinese');
    await page.reload();
    await expect(page.getByTestId('siege-unverified')).toBeVisible();
    await expect(page.getByTestId('siege-hits')).toHaveCount(0);
    await page.getByLabel('攻方文明', { exact: true }).selectOption('Shu');
    await expect(page.getByTestId('siege-result')).toBeVisible();
    await expectTractionMetrics(page, '1', '0', '0');
  });

  test('魏石墙两时代验收值、农田反例与 390 深色石工术空态、零横向溢出', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem('aoe2-theme', 'dark'));
    await page.goto('./#/siege?unit=1942&n=6&bldg=117&civ=Wei&techs=47&bage=2');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('siege-result')).toBeVisible();
    await expectTractionMetrics(page, '1', '0', '0');
    await expect(page.getByTestId('siege-volley-damage')).toHaveText('1542');
    await expect(page.getByTestId('siege-target-hp')).toHaveText('1080 HP');
    await expect(page.getByTestId('siege-attacker-techs')).toContainText('已选 1/1');
    await expect(page.locator('.siege-armor')).toContainText('石墙不适用石工术、建筑学，且「围墙」为城堡／城楼生命科技，不作用于石墙建筑。');
    await expect(page.locator('.siege-armor')).not.toContainText('砌石');
    await page.getByLabel('目标建筑', { exact: true }).selectOption('50');
    await expect(page.locator('.siege-armor')).not.toContainText('石墙不适用石工术');
    await expect(page.locator('.siege-armor')).toContainText('当前建筑没有可核实的守方防御科技，未提供选项。');
    await expect(page.getByTestId('siege-result')).toBeVisible();
    await expect(page.getByTestId('siege-target-hp')).toHaveText('480 HP');
    await page.getByLabel('目标建筑', { exact: true }).selectOption('117');
    await expect(page.locator('.siege-armor')).toContainText('石墙不适用石工术、建筑学，且「围墙」为城堡／城楼生命科技，不作用于石墙建筑。');
    await expect(page.getByTestId('siege-target-hp')).toHaveText('1080 HP');
    await page.getByTestId('siege-target-age').getByRole('button', { name: '城堡', exact: true }).click();
    await expectTractionMetrics(page, '2', '11', '6.5');
    await expect(page.getByTestId('siege-shot-damage')).toHaveText('257');
    await expect(page.getByTestId('siege-target-hp')).toHaveText('1800 HP');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  for (const mode of ['delete-hp', 'null-hp', 'delete-barm'] as const) {
    test(`P2 测试专用核心目录 ${mode}：无 NaN、时代可切、完整目标恢复`, async ({ page }) => {
      await page.goto('./#/siege?unit=1942&n=4&bldg=82&civ=Shu&techs=47%2C377');
      await expect(page.getByTestId('siege-result')).toBeVisible();
      await patchCastleInActualCore(page, mode);
      await reopenSiege(page, '?unit=1942&n=4&bldg=82&civ=Shu&techs=47%2C377');
      await expect(page.getByTestId('siege-unverified')).toBeVisible();
      await expect(page.getByTestId('siege-unverified')).toContainText('目标数据不全，暂不计算');
      if (mode === 'delete-barm') {
        await expect(page.getByTestId('siege-unverified-reason')).toHaveText('城堡缺少「所有建筑」类别的护甲数据，无法核对单发伤害。可更换目标建筑。');
        await expect(page.getByTestId('siege-target-age-note')).toBeVisible();
      } else {
        await expect(page.getByTestId('siege-unverified-reason')).toHaveText('城堡缺少目标生命数据，无法核对齐射轮数。可更换目标建筑。');
        await expect(page.getByTestId('siege-target-age-note')).toHaveCount(0);
      }
      expect(await page.getByTestId('siege-page').innerText()).not.toContain('NaN');
      await page.getByTestId('siege-target-age').getByRole('button', { name: '封建', exact: true }).click();
      await expect(page.getByTestId('siege-target-age').getByRole('button', { name: '封建', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('siege-unverified')).toBeVisible();
      await page.getByLabel('目标建筑', { exact: true }).selectOption('109');
      await expect(page.getByTestId('siege-result')).toBeVisible();
      await expect(page.getByTestId('siege-target-hp')).toContainText('HP');
      await expect(page.getByTestId('siege-hits')).toBeVisible();
    });
  }
});
