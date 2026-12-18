import { readFileSync } from 'node:fs';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, pickCiv, test } from './fixtures';
import { openProductionViaConfirm } from './helpers/formationActions';
import { expectGoldSliderState, expectSingleSideMixDuelHref } from './helpers/formationUi';

const CIVS = JSON.parse(readFileSync(new URL('../../data/game/civs.json', import.meta.url), 'utf8')) as { en: string; zh: string }[];
const FORMATIONS = JSON.parse(readFileSync(new URL('../../data/content/civ-formations.json', import.meta.url), 'utf8')) as {
  civ: string;
  routes: { id: string; title: string; age: 2 | 3 | 4; candidate?: true; units: { core: number[]; choices?: number[][] }; weakness: string }[];
}[];

const formalRoutesForAge = (entry: (typeof FORMATIONS)[number], age: 2 | 3 | 4) =>
  entry.routes.filter((route) => route.age === age && route.candidate !== true);

test('S0–S8 状态机、旧地址单向兼容、?tab=formations 保留具体锚点与复制链接回退', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.defineProperty(window, '__copiedFormations', { configurable: true, value: copied });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
  });

  // 先访问法兰克详情，确认 S0 空态绝不代选 session.lastCiv
  await openHash('/civ/Franks', { ready: '#detail h1', viewport: { width: 1280, height: 900 } });
  await openHash('/formations', { ready: '[data-testid="formations-empty"]' });
  await expect(page.getByRole('heading', { level: 1, name: '阵容推荐', exact: true })).toBeVisible();
  await expect(page.getByTestId('formations-empty')).toContainText('先选一个文明');
  await expect(page.locator('#formations-civ-picker')).toContainText('选择文明');
  await expect(page.locator('#fm-duel')).toHaveCount(0);

  // S1 非法文明参数
  for (const bad of ['/formations?civ=', '/formations?civ=UnknownCiv', '/formations?civ=Franks&civ=Britons', '/formations?route=britons-archer-progression']) {
    await openHash(bad, { ready: '[data-testid="formations-invalid-civ"]' });
    await expect(page.getByTestId('formations-invalid-civ')).toHaveAttribute('role', 'alert');
    await expect(page.getByTestId('formations-invalid-civ')).toContainText('无法识别文明');
    await expect(page.locator('#fm-duel')).toHaveCount(0);
  }

  // S2 大小写归一（replace）保留非法 route 进入 S6，畸形 % 编码平滑落入 S6
  await openHash('/formations?civ=armenians&route=missing-route', { ready: '[data-testid="formations-invalid-route"]' });
  await expect(page).toHaveURL(/#\/formations\?civ=Armenians&route=missing-route$/);
  await expect(page.getByTestId('formations-invalid-route')).toHaveAttribute('role', 'alert');
  await expect(page.getByTestId('formations-invalid-route')).toContainText('未找到这条路线');
  await expect(page.locator('#fm-duel')).toHaveCount(0);

  // 从 S6 点击恢复按钮 replace 落入目标路线并聚焦标题
  const secondRecovery = page.locator('.formation-recovery-btn').nth(1);
  const chosenId = await secondRecovery.getAttribute('data-route-id');
  expect(chosenId).toBeTruthy();
  await secondRecovery.click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Armenians&route=${chosenId}$`));
  await expect(page.locator(`#formation-${chosenId}`)).toBeFocused();

  // 畸形百分号编码旧链不抛 URIError
  await openHash('/civ/Britons#formation-%E0%A4%A', { ready: '[data-testid="formations-invalid-route"]' });
  await expect(page.getByTestId('formations-invalid-route')).toContainText('未找到这条路线');

  // 无旧路线 tablist；帝王时代用黄金滑杆键盘切档并核对核心短板文本
  const armeniansEntry = FORMATIONS.find((entry) => entry.civ === 'Armenians')!;
  const armeniansImperial = formalRoutesForAge(armeniansEntry, 4);
  await openHash('/civ/ARMENIANS#formations', { ready: '[data-testid="formations-result"]' });
  await expect(page).toHaveURL(/#\/formations\?civ=Armenians$/);
  await expect(page.locator('[role="tab"]')).toHaveCount(0);
  await expect(page.locator(`#formation-${armeniansImperial[0]!.id}`)).toBeVisible();
  await expect(page.getByTestId('fm-weakness-bar')).toContainText(armeniansImperial[0]!.weakness);
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced', 'high'] });

  const slider = page.getByTestId('fm-gold-slider');
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveAttribute('data-tier', 'high');
  await expect(page).toHaveURL(/#\/formations\?civ=Armenians&age=4&route=/);

  // 复制方案链接成功与权限拒绝手动复制回退
  const copyBtn = page.getByTestId('formation-copy-link');
  await copyBtn.click();
  await expect(copyBtn).toContainText('已复制');
  const copied = await page.evaluate(() => (window as unknown as { __copiedFormations: string[] }).__copiedFormations);
  expect(copied[0]).toContain('#/formations?civ=Armenians&age=4&route=');

  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
    });
  });
  await copyBtn.click();
  const fallback = page.getByTestId('formation-copy-fallback');
  await expect(fallback).toBeVisible();
  await expect(fallback).toContainText('请手动复制');
  const input = fallback.locator('input');
  await expect(input).toBeFocused();
  const sel = await input.evaluate((el) => ({
    s: (el as HTMLInputElement).selectionStart,
    e: (el as HTMLInputElement).selectionEnd,
    n: (el as HTMLInputElement).value.length,
  }));
  expect(sel).toEqual({ s: 0, e: sel.n, n: sel.n });

  // ?tab=formations#techtree 与 #history 保留并规范具体锚点，不误跳 /formations
  await openHash('/civ/Armenians?tab=formations#techtree', { ready: '#detail h1' });
  await expect(page).toHaveURL(/#\/civ\/Armenians#techtree$/);
  await openHash('/civ/Armenians?tab=formations#history', { ready: '#detail h1' });
  await expect(page).toHaveURL(/#\/civ\/Armenians#patches$/);
  await openHash('/civ/UnknownCiv#formations', { ready: '.not-found-page' });
});

test('冷开文明页零阵容分包请求；旧链直达后实体回焦不被抢焦；页末中性入口 POP 回焦', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  const blockedHits: string[] = [];
  await page.route(/(FormationsPage|civFormations|civ-formation|armyCost|mixedFight|duelFighter|production)[-.]/, (route) => {
    blockedHits.push(route.request().url());
    return route.abort();
  });
  await openHash('/civ/Franks', { ready: '#techtree .tt-grid, #techtree svg, #detail h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#bonuses')).toBeVisible();
  await expect(page.locator('#formations')).toHaveCount(0);
  expect(blockedHits).toEqual([]);
  await page.unrouteAll({ behavior: 'wait' });

  // 旧链直达 -> 聚焦路线标题 -> 点击实体进详情 -> POP 返回回焦实体链接
  await openHash('/civs', { ready: '#grid .card' });
  await page.goto('./#/civ/Armenians#formation-armenians-composite-bowman-infantry');
  const routeHeading = page.locator('#formation-armenians-composite-bowman-infantry');
  await expect(routeHeading).toBeVisible();
  await expect(routeHeading).toBeFocused();
  const firstEntity = page.locator('[data-testid="formation-route-panel"] .fm-roster-unit-link').first();
  const entityId = await firstEntity.getAttribute('id');
  expect(entityId).toBeTruthy();
  await firstEntity.click();
  await expect(page).toHaveURL(/#\/(unit|building|tech)\//);
  await page.goBack();
  await expect(page).toHaveURL(/#\/formations\?civ=Armenians&route=armenians-composite-bowman-infantry$/);
  await expect(page.locator(`#${entityId}`)).toBeFocused();

  // 后退一次直接回到进入旧链前的 #/civs（单向 replace 无中转历史）
  await page.goBack();
  await expect(page).toHaveURL(/#\/civs$/);

  // 文明页末中性入口 -> POP 返回精准回焦 civ-tool-formations
  await openHash('/civ/Armenians#more', { ready: '[data-testid="civ-tool-formations"]' });
  const neutralEntry = page.getByTestId('civ-tool-formations');
  await neutralEntry.click();
  await expect(page).toHaveURL(/#\/formations\?civ=Armenians$/);
  await expect(page.getByTestId('formations-result')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Armenians#more$/);
  await expect(page.getByTestId('civ-tool-formations')).toBeFocused();
});

test.describe('失败重试、单源失败换国自动重拉与异步竞态', () => {
  test.use({ allowConsoleErrors: true });

  test('civFormations 失败重试恢复原路线，core 失败换文明自动清错重拉', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    let failMod = true;
    await page.route(/\/assets\/civFormations-[^/]+\.js(?:\?.*)?$/, (route) => {
      if (failMod) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await openHash('/formations?civ=Armenians&route=armenians-composite-bowman-infantry', {
      ready: '[data-testid="formations-error"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('formations-error')).toContainText('配兵建议加载失败');
    await expect(page.getByTestId('formations-error')).toContainText('已保留亚美尼亚、帝王时代和所选路线。');
    await expect(page.locator('#fm-duel')).toHaveCount(0);

    failMod = false;
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(page.locator('#formation-armenians-composite-bowman-infantry')).toBeVisible({ timeout: 15_000 });
    await page.unrouteAll({ behavior: 'wait' });

    // 独立上下文测试 core 失败后换国自动 retry()
    let failCore = true;
    await page.route(/\/assets\/core-[^/]+\.js(?:\?.*)?$/, (route) => {
      if (failCore) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await page.goto('about:blank');
    await openHash('/formations?civ=Franks', { ready: '[data-testid="formations-error"]' });
    failCore = false;
    await pickCiv(page, '#formations-civ-picker', 'Britons');
    await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=4/);
    await expect(page.locator('#formation-britons-imperial-arbalester-halberdier')).toBeVisible({ timeout: 15_000 });
  });
});

test('维京末卡到瓦兰吉人双宽连续切换稳定性、双主题 Axe 与 44×44 热区', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const varangiansFirstImp = formalRoutesForAge(FORMATIONS.find((e) => e.civ === 'Varangians')!, 4)[0]!;
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await openHash('/civ/Vikings#formation-vikings-bogsveigar-arbalest-pikeman', {
      ready: '#formation-vikings-bogsveigar-arbalest-pikeman',
      viewport,
      waitFonts: true,
    });
    for (let round = 0; round < 6; round++) {
      await page.goto('./#/civ/Varangians#formations');
      await expect(page.locator(`#formation-${varangiansFirstImp.id}`)).toBeVisible({ timeout: 4_000 });
      await expect(page.locator('#formation-vikings-bogsveigar-arbalest-pikeman')).toHaveCount(0);
      await page.goto('./#/civ/Vikings#formation-vikings-bogsveigar-arbalest-pikeman');
      await expect(page.locator('#formation-vikings-bogsveigar-arbalest-pikeman')).toBeVisible({ timeout: 4_000 });
    }
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await expectNoHorizontalOverflow(page, `${viewport.width}px ${theme} 无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${viewport.width}px ${theme} 数字不折行`);
      await expectAxeClean(page, { include: '[data-testid="formations-page"]', label: `${viewport.width}px ${theme} Axe` });
      const tooSmall = await page.locator('[data-testid="formations-result"] :is(button, a)').evaluateAll((els) =>
        els
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44);
          })
          .map((el) => (el.textContent ?? '').trim()),
      );
      expect(tooSmall, `${viewport.width}px ${theme} 热区 ≥ 44×44`).toEqual([]);
    }
  }
});

test('动态全量 2N+R 旧链落地对账与代表路线无敌情单侧 PK 及持续生产实点验证', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const routeMap = new Map(FORMATIONS.map((entry) => [entry.civ, entry.routes] as const));
  await openHash('/formations', { ready: '[data-testid="formations-page"]', viewport: { width: 1280, height: 900 } });

  let checked = 0;
  for (const civ of CIVS) {
    const routes = routeMap.get(civ.en) ?? [];
    for (const legacy of [`./#/civ/${civ.en}#formations`, `./#/civ/${civ.en}?tab=formations`]) {
      await page.goto(legacy);
      await expect.poll(() => new URL(page.url()).hash).toBe(`#/formations?civ=${civ.en}`);
      const defaultRoutes = routes.filter((route) => route.age === 4 && route.candidate !== true);
      if (defaultRoutes.length > 0) {
        await expect(page.locator(`#formation-${defaultRoutes[0]!.id}`)).toBeVisible({ timeout: 4_000 });
        await expect(page.locator('[role="tab"]')).toHaveCount(0);
      }
      checked++;
    }
    for (const route of routes) {
      await page.goto(`./#/civ/${civ.en}#formation-${route.id}`);
      await expect.poll(() => new URL(page.url()).hash).toBe(`#/formations?civ=${civ.en}&route=${route.id}`);
      await expect(page.locator(`#formation-${route.id}`)).toBeVisible({ timeout: 4_000 });
      await expect(page.locator('[role="tab"]')).toHaveCount(0);
      if (route.candidate === true) {
        await expect(page.getByTestId('formation-route-panel').locator('.fm-pill-candidate')).toHaveCount(1);
      }
      await expect(page.getByTestId('fm-weakness-bar')).toContainText(route.weakness);
      const unlockPendingCount = await page.locator('[data-testid^="fm-assume-unlock-"][aria-checked="false"]').count();
      if (unlockPendingCount > 0) {
        await expect(page.locator('#fm-duel')).toBeDisabled();
        await expect(page.locator('#fm-production-confirm')).toBeDisabled();
      } else {
        await expectSingleSideMixDuelHref(page);
        await expect(page.locator('#fm-production-confirm')).toBeEnabled();
      }
      checked++;
    }
  }
  expect(checked).toBe(CIVS.length * 2 + FORMATIONS.reduce((sum, e) => sum + e.routes.length, 0));

  // 代表路线无敌情直达单侧单位 PK 与持续生产（含巨投 331 仅测野战提示）
  await openHash('/formations?civ=Saxons&route=saxons-retainer-tower', { ready: '#formation-saxons-retainer-tower' });
  await expect(page.getByTestId('fm-trebuchet-note')).toContainText('巨型投石机 2 名不支持 PK');
  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?m=mix&/);
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible({ timeout: 15_000 });

  await openHash('/formations?civ=Armenians&route=armenians-composite-bowman-infantry', {
    ready: '#formation-armenians-composite-bowman-infantry',
  });
  await openProductionViaConfirm(page);
});
