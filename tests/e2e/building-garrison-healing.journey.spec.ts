/**
 * 建筑详情驻军回血双视角、htechs 隔离往返、旧路由重定向、零速率宿主与双主题 Axe（issue 2626）。
 */
import { expect, test } from '@playwright/test';
import { expectAxeClean, expectNoHorizontalOverflow, guardPage } from './fixtures';
import { openRoute } from './helpers/journey';

guardPage();

test('legacy garrison redirects: bare, hv=1 techs->htechs, illegal deposit rejected, valid relic & zero-rate handoff', async ({ page }) => {
  // 1. 裸链与三路径重定向至城镇中心 109（150 秒未研究草药）
  for (const path of ['/garrison-healing', '/garrison', '/garrison-general']) {
    await page.goto(`./#${path}`);
    await expect(page.getByTestId('building-healing-migration-banner')).toContainText('驻军回血已移至建筑详情');
    await expect.poll(() => new URL(page.url()).hash).toBe('#/building/109?tab=garrison&gmode=heal&civ=Britons&age=3');
    await expect(page.getByTestId('healing-seconds')).toContainText('150');
  }

  // 2. 合法完整书签 techs=441 -> htechs=441（城堡 + 草药 + 10->25 HP = 12.5 秒）
  await page.goto('./#/garrison?hv=1&b=82&civ=Britons&age=3&u=83&entry=enter&techs=441&current=10&target=25');
  await expect(page.getByTestId('building-healing-migration-banner')).toContainText('已从旧链接恢复城堡驻军回血条件');
  await expect.poll(() => new URL(page.url()).hash).toBe(
    '#/building/82?tab=garrison&gmode=heal&hv=1&civ=Britons&age=3&u=83&entry=enter&htechs=441&current=10&target=25',
  );
  await expect(page.getByTestId('healing-seconds')).toContainText('12.5');

  // 3. 非法 deposit 与 ?&& 畸形查询一律回落城镇中心 109 并提示无效
  for (const bad of [
    '?&&',
    '?hv=1&b=82&civ=Britons&age=3&u=83&entry=deposit&techs=&current=10&target=25',
    '?hv=1&b=82&civ=Britons&age=3&u=99999&entry=deposit&techs=&current=10&target=25',
    '?hv=1&b=104&civ=Britons&age=3&u=125&entry=deposit&techs=&current=10&target=25',
  ]) {
    await page.goto(`./#/garrison-healing${bad}`);
    await expect(page.getByTestId('building-healing-migration-banner')).toContainText('原链接参数无效');
    await expect.poll(() => new URL(page.url()).hash).toBe('#/building/109?tab=garrison&gmode=heal&civ=Britons&age=3');
  }

  // 4. 合法圣物 285 deposit 保留且无治疗时间；船坞 45 三键短链保留零速率说明 + 13 快捷入口
  await page.goto('./#/garrison-healing?hv=1&b=104&civ=Britons&age=3&u=285&entry=deposit&techs=&current=1&target=1');
  await expect(page.getByTestId('healing-paused')).toBeVisible();
  await expect(page.getByTestId('healing-paused')).toContainText('圣物只能存放');

  await page.goto('./#/garrison-healing?from=building&b=45&civ=Britons');
  await expect.poll(() => new URL(page.url()).hash).toBe('#/building/45?tab=garrison&gmode=heal&civ=Britons');
  await expect(page.getByTestId('healing-zero-rate-host')).toBeVisible();
  await expect(page.getByTestId('healing-quick-switch').locator('a, [aria-current="page"]')).toHaveCount(13);
});

test('BuildingDetail dual-mode round-trip preserves htechs=441, Teutons free 441, profile=full isolation & pic=0 range', async ({ page }) => {
  // 城堡 + 草药往返切回火力再回来不丢 441（12.5 秒），URL 火力干净无 gmode/htechs
  await openRoute(page, '/building/82?tab=garrison&gmode=heal&hv=1&civ=Britons&age=3&u=83&entry=enter&htechs=441&current=10&target=25&techs=194&profile=full', '[data-testid="healing-seconds"]', {
    viewport: { width: 1280, height: 900 },
  });
  // profile=full 不得覆盖显式 hv=1 时代 3
  await expect(page.getByTestId('healing-conditions')).toContainText('城堡时代');
  await expect(page.getByTestId('healing-seconds')).toContainText('12.5');

  await page.locator('#garrison-mode-firepower').click();
  await expect(page.getByTestId('garrison-preview')).toBeVisible();
  expect(page.url()).not.toContain('htechs=');
  expect(page.url()).not.toContain('gmode=');

  await page.locator('#garrison-mode-heal').click();
  await expect(page.getByTestId('healing-seconds')).toContainText('12.5');

  // 13 建筑速切条含靶场 87（pic === 0 正常渲染 img）
  const rangeImg = page.getByTestId('healing-quick-87').locator('img');
  await expect(rangeImg).toBeVisible();
  expect(await rangeImg.getAttribute('src')).toContain('buildings/0.webp');

  // 条顿城堡免费草药 441 锁定生效（12.5 秒）
  await openRoute(page, '/building/82?tab=garrison&gmode=heal&civ=Teutons&age=3', '[data-testid="healing-seconds"]');
  await expect(page.getByTestId('healing-seconds')).toContainText('12.5');
  await expect(page.getByTestId('healing-conditions')).toContainText('草药免费生效（已锁定）');
});

test('BuildingDetail healing cross-building raw civ/age guard & 360/390 dual-theme Axe clean', async ({ page }) => {
  // 跨楼不适用：英格兰不能建强化教堂 1806，保留原始时代提示
  await openRoute(page, '/building/1806?tab=garrison&gmode=heal&civ=Britons&age=3', '[data-testid="healing-cross-civ-guard"]');
  await expect(page.getByTestId('healing-cross-civ-guard')).toContainText('不列颠不能建造强化教堂');

  // 跨楼原始时代低于城堡最低时代（城堡 age=2）
  await openRoute(page, '/building/82?tab=garrison&gmode=heal&civ=Britons&age=2', '[data-testid="healing-cross-age-guard"]');
  await expect(page.getByTestId('healing-cross-age-guard')).toContainText('请切换至城堡时代或更晚时代');

  // 360/390 双主题 Axe 0 violations
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [360, 390] as const) {
      await openRoute(page, '/building/82?tab=garrison&gmode=heal&hv=1&civ=Britons&age=3&u=83&entry=enter&htechs=441&current=10&target=25', '[data-testid="healing-seconds"]', {
        viewport: { width, height: 844 },
        theme,
      });
      await expectNoHorizontalOverflow(page, `healing-${width}-${theme}`);
      await expectAxeClean(page, { include: '#building-garrison', label: `healing-axe-${width}-${theme}` });
    }
  }
});

test('R1 regressions: invalid HP draft round-trip, unified header/panel civ switch, 3-key short link & inspect-unit reload', async ({ page }) => {
  const castleHerbal = '/building/82?tab=garrison&gmode=heal&hv=1&civ=Britons&age=3&u=83&entry=enter&htechs=441&current=10&target=25';

  // P1-1: 非法 HP 999 切火力再切回血，不污染地址、不锁输入，保留 htechs=441 与 target=25
  await openRoute(page, castleHerbal, '[data-testid="healing-seconds"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('#healing-target-hp').fill('999');
  await expect(page.locator('#healing-error-target-hp')).toBeVisible();
  expect(new URL(page.url()).hash).toContain('target=25');
  await page.locator('#garrison-mode-firepower').click();
  await expect(page.getByTestId('garrison-preview')).toBeVisible();
  await page.locator('#garrison-mode-heal').click();
  await expect(page.getByTestId('healing-seconds')).toContainText('12.5');
  expect(new URL(page.url()).hash).toContain('target=25');
  expect(new URL(page.url()).hash).toContain('htechs=441');
  await expect(page.locator('#healing-target-hp')).toBeEnabled();
  await expect(page.getByTestId('building-healing-panel')).not.toContainText('原链接参数无效');
  await page.locator('#healing-target-hp').fill('20');
  await expect(page.locator('#healing-error-target-hp')).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).hash).toContain('target=20');

  // P1-2: 建筑顶部与回血面板统一处理主动换文明（不列颠 -> 土耳其），自动移除不可用 htechs=441，保留提示与 HP
  for (const pickerId of ['#building-civ', '#healing-civ'] as const) {
    await openRoute(page, castleHerbal, '[data-testid="healing-seconds"]', { viewport: { width: 1280, height: 900 } });
    await page.locator(pickerId).click();
    await page.getByRole('option', { name: /土耳其/ }).click();
    await expect.poll(() => new URL(page.url()).hash).toContain('civ=Turks');
    expect(new URL(page.url()).hash).toContain('htechs=&');
    await expect(page.locator('#healing-target-hp')).toBeEnabled();
    await expect(page.locator('#healing-current-hp')).toHaveValue('10');
    await expect(page.locator('#healing-target-hp')).toHaveValue('25');
    await expect(page.getByTestId('healing-auto-notice')).toContainText('已清空自选科技');
  }

  // P1-3a: 三键短链起算 1→上限（城堡 120s，城镇中心 240s），裸链仍为 10→25（150s）
  for (const [bid, sec] of [[82, '120'], [109, '240']] as const) {
    await page.goto(`./#/garrison?from=building&b=${bid}&civ=Britons`);
    await expect(page.getByTestId('healing-seconds')).toContainText(sec);
    await expect(page.locator('#healing-current-hp')).toHaveValue('1');
    await expect(page.locator('#healing-target-hp')).toHaveValue('25');
    await page.reload();
    await expect(page.getByTestId('healing-seconds')).toContainText(sec);
  }

  // P1-3b: 驻军列表添加步弓手 4 并点击「测此单位回血」，刷新后仍为步弓手 4（1→30）
  await openRoute(page, '/building/82?tab=garrison&civ=Britons&age=3', '[data-testid="garrison-preview"]', { viewport: { width: 1280, height: 900 } });
  await page.getByRole('button', { name: /添加驻军单位/ }).click();
  await page.locator('#garrison-unit-0').click();
  await page.getByRole('option', { name: /步弓手.*Archer/ }).first().click();
  await page.getByTestId('garrison-inspect-heal-0').click();
  await expect.poll(() => {
    const h = new URL(page.url()).hash;
    return h.includes('hv=1') && h.includes('u=4') && h.includes('entry=enter') && h.includes('current=1') && h.includes('target=30');
  }).toBe(true);
  await page.reload();
  await expect(page.locator('#healing-current-hp')).toHaveValue('1');
  await expect(page.locator('#healing-target-hp')).toHaveValue('30');
  await expect(page.getByTestId('healing-max-hp')).toContainText('30 HP');
  await expect(page.getByTestId('healing-seconds')).toContainText('145');
});

test('R2 P1: row inspect-unit healing obeys current firepower age across age changes and preserves same-age herbal', async ({ page }) => {
  // 1. 裸开 #/garrison -> 城镇中心勾选草药 (25s) -> 切火力选封建 (age=2) -> 点村民行「测此单位回血」
  await page.goto('./#/garrison');
  await expect(page.getByTestId('healing-seconds')).toContainText('150');
  await page.getByRole('checkbox', { name: /草药/ }).check();
  await expect(page.getByTestId('healing-seconds')).toContainText('25');

  // 同代 (age=3) 切火力再按行回血仍保留草药 (25s)
  await page.locator('#garrison-mode-firepower').click();
  await expect(page.getByTestId('garrison-preview')).toBeVisible();
  await page.getByTestId('garrison-inspect-heal-0').click();
  await expect(page.getByTestId('healing-seconds')).toContainText('25');
  await expect.poll(() => new URL(page.url()).hash).toContain('age=3');
  expect(new URL(page.url()).hash).toContain('htechs=441');

  // 跨代 (age=3 -> age=2)：切火力选封建，按行回血保持 age=2 且清草药 (150s)，刷新不变，再回火力仍为 age=2
  await page.locator('#garrison-mode-firepower').click();
  await page.locator('#garrison-age').click();
  await page.getByRole('option', { name: /封建时代/ }).click();
  await expect.poll(() => new URL(page.url()).hash).toContain('age=2');
  await page.getByTestId('garrison-inspect-heal-0').click();
  await expect.poll(() => new URL(page.url()).hash).toContain('age=2');
  expect(new URL(page.url()).hash).not.toContain('htechs=441');
  await expect(page.locator('#healing-current-hp')).toHaveValue('10');
  await expect(page.locator('#healing-target-hp')).toHaveValue('25');
  await expect(page.getByTestId('healing-seconds')).toContainText('150');

  await page.reload();
  await expect(page.getByTestId('healing-seconds')).toContainText('150');
  expect(new URL(page.url()).hash).toContain('age=2');
  expect(new URL(page.url()).hash).not.toContain('htechs=441');

  await page.locator('#garrison-mode-firepower').click();
  await expect(page.getByTestId('garrison-preview')).toBeVisible();
  expect(new URL(page.url()).hash).toContain('age=2');

  // 2. 城堡 age=3 含草药 -> 切火力添加村民并改帝王 (age=4) -> 按行回血保持 age=4 且清草药 (75s)
  await openRoute(page, '/building/82?tab=garrison&gmode=heal&hv=1&civ=Britons&age=3&u=83&entry=enter&htechs=441&current=10&target=25', '[data-testid="healing-seconds"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('healing-seconds')).toContainText('12.5');
  await page.locator('#garrison-mode-firepower').click();
  await page.locator('#garrison-age').click();
  await page.getByRole('option', { name: /帝王时代/ }).click();
  await expect.poll(() => new URL(page.url()).hash).toContain('age=4');
  await page.getByRole('button', { name: /添加驻军单位/ }).click();
  await page.locator('#garrison-unit-0').click();
  await page.getByRole('option', { name: /村民.*Villager/ }).first().click();
  await page.getByTestId('garrison-inspect-heal-0').click();
  await expect.poll(() => new URL(page.url()).hash).toContain('age=4');
  expect(new URL(page.url()).hash).not.toContain('htechs=441');
  await expect(page.getByTestId('healing-seconds')).toContainText('75');
});
