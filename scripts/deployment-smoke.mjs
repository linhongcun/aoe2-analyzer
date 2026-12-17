/** Short build/deployment checks; detailed interactions and four widths run once in CI. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createSmokeDiagnostics, diagnosticText } from './smoke-diagnostics.mjs';

const check = expect.configure({ timeout: 10_000 });
export function assertFooter(actual, expected) {
  assert.match(expected.commit, /^[0-9a-f]{40}$/);
  assert.equal(actual.version?.trim(), expected.version, 'Published version differs from the intended build');
  const build = actual.build?.match(/[0-9a-f]{7,40}/)?.[0];
  assert.ok(build && expected.commit.startsWith(build), 'Published build must identify the exact main commit');
}
export function smokeFeatures(features) {
  assert.ok(Array.isArray(features) && features.every((x) => typeof x === 'string'), 'Invalid feature smoke plan');
  return [...new Set(features.includes('all') ? ['units', 'simulator', ...features.filter((x) => x !== 'all')] : features)].sort();
}
/** Core full plans must exercise the supported build economy as well as page-local builds plans. */
export function needsBuildsSmoke(features) {
  return features.includes('all') || features.includes('builds');
}
/** pull_request drops the "all" tour; detected features and the home/footer check remain (#514). */
export function deploymentSmokeFeatures(features, env = process.env) {
  if (!Array.isArray(features)) return [];
  const expandAll = env.GITHUB_EVENT_NAME !== 'pull_request' && env.CI_E2E_FULL !== 'false';
  return expandAll ? features : features.filter((feature) => feature !== 'all');
}
export async function checkSite({ site, version, commit, features = [], diagnosticsDir = join('test-results', 'deployment-smoke') }) {
  const diagnostics = createSmokeDiagnostics({ site, version, commit, diagnosticsDir });
  let browser, page;
  let failed = false;
  const errors = [];
  const visited = [];
  try {
    const root = new URL(site);
    assert.ok(['http:', 'https:'].includes(root.protocol), 'Smoke checks need an HTTP site');
    diagnostics.phase('browser-launch');
    browser = await chromium.launch();
    diagnostics.phase('browser-context');
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    diagnostics.phase('browser-page');
    page = await context.newPage();
    const observe = (opened) => {
      diagnostics.observe(opened);
      opened.on('pageerror', (error) => errors.push(error.message));
      opened.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
    };
    observe(page);
    page.context().on('page', observe);
    const goto = async (route) => {
      const url = new URL(root);
      url.searchParams.set('_deployment_check', String(Date.now()));
      url.hash = route;
      diagnostics.phase('navigate', { route });
      await page.goto(url.href);
      diagnostics.phase('footer-visible');
      const footerVersion = page.locator('[data-t="footer-app-version"]').first();
      await check(footerVersion).toBeAttached();
      if (!(await footerVersion.isVisible())) {
        const aboutToggle = page.locator('.civ-about-toggle').first();
        if (await aboutToggle.isVisible()) await aboutToggle.click();
      }
      await check(footerVersion).toBeVisible();
      diagnostics.phase('footer-version');
      const actualVersion = await footerVersion.textContent();
      diagnostics.phase('footer-build');
      const actualBuild = await page.locator('[data-t="footer-build"]').first().textContent();
      diagnostics.phase('footer-assert');
      assertFooter({ version: actualVersion, build: actualBuild }, { version, commit });
      diagnostics.phase('page-heading');
      await check(page.locator('main h1, main h2').first()).toBeVisible();
      visited.push(route);
      diagnostics.phase('feature-assertions');
    };
    await goto('/');
    if (features.includes('all')) {
      const repositoryLink = page.locator('header.topbar').getByRole('link', { name: 'GitHub 仓库（在新标签页打开）', exact: true });
      await check(repositoryLink).toBeVisible();
      await check(repositoryLink).toHaveAttribute('href', 'https://github.com/linhongcun/aoe2-analyzer');
      await check(repositoryLink).toHaveAttribute('target', '_blank');
      await check(repositoryLink).toHaveAttribute('rel', 'noopener noreferrer');
    }
    const metadata = JSON.parse(readFileSync(new URL('../data/game/page-metadata.json', import.meta.url), 'utf8'));
    if (needsBuildsSmoke(features)) {
      diagnostics.phase('feature-assertions', { feature: 'builds-core' });
      const solveFreeBuild = async (query) => {
        await goto(`/sandbox?${query}`);
        await check(page.locator('.cbo-result')).toBeVisible();
        await check(page.locator('[data-testid="timeline-chart"]')).toHaveCount(0);
        await page.getByTestId('sbx-tab-chart').click();
        await check(page.locator('[data-testid="timeline-chart"]')).toBeVisible();
        await check(page.locator('[role="alert"]')).toHaveCount(0);
        return (await page.locator('.cbo-result').textContent()) ?? '';
      };

      // A. 自由推演核心文明经济差异实算防线 + 56 文明全选可用
      await solveFreeBuild('v=1&civ=Generic&age=2&bld=101:1&prod=83:109:1,448:101:1');
      for (const civ of ['Portuguese', 'Shu', 'Malians']) {
        await solveFreeBuild(`v=1&civ=${civ}&age=2&bld=101:1&prod=83:109:1,448:101:1`);
      }
      await page.locator('[data-testid="sbx-edit-config-btn"]').click();
      await page.locator('#bociv').click();
      const picker = page.getByRole('dialog', { name: '文明', exact: true });
      for (const civ of ['Portuguese', 'Shu', 'Malians', 'Chinese', 'Wei', 'Bengalis', 'Poles', 'Romans']) {
        await check(picker.locator(`[data-civ="${civ}"]`)).toBeVisible();
        await check(picker.locator(`[data-civ="${civ}"]`)).not.toHaveAttribute('aria-disabled', 'true');
      }
      await page.keyboard.press('Escape');

      // 孟加拉时代赠村实算 + 四维曲线图
      await solveFreeBuild('v=1&civ=Bengalis&age=3&bld=82:1&prod=83:109:1,1759:82:1&hz=20');
      await check(page.locator('[data-t="bonus-villager-event"]').first()).toBeVisible();

      // 阿拉伯 1v1 策略折叠面板
      await solveFreeBuild('v=1&civ=Franks&map=arabia&bld=101:2&prod=83:109:1,38:101:2');
      await check(page.locator('[data-testid="sandbox-map-strategy"]')).toBeVisible();

      // B. 自由推演 3 键操作栏与单方案一键送入 #/duel（无旧模式切换 tablist，保留方案阅读三页签）
      await check(page.getByRole('tablist', { name: '沙盘推演模式' })).toHaveCount(0);
      await check(page.getByRole('tablist', { name: '结果阅读方式' })).toBeVisible();
      await check(page.locator('[data-testid="cbo-lock-ab"]')).toHaveCount(0);
      await check(page.locator('.cbo-actions button')).toHaveCount(3);
      await page.locator('[data-testid="sbx-summary-toggle"]').click();
      await check(page.locator('[data-testid="sbx-ms-last_unit"]')).toBeVisible();
      await page.locator('[data-testid="sbx-ms-last_unit"]').click();
      await page.locator('[data-testid="cbo-steady-duel-btn"]').click();
      await check(page.locator('[data-testid="sde-modal"]')).toBeVisible();
      const goDuel = page.locator('[data-testid="sde-go-duel"]');
      await check(goDuel).toBeVisible();
      await check(goDuel).toBeEnabled();
      await check(goDuel).toHaveAttribute('href', /^#\/duel\?/);
      await page.keyboard.press('Escape');
      await check(page.locator('[data-testid="sde-modal"]')).toHaveCount(0);
      console.log('Verified free planner (Generic/Portuguese/Shu/Malians/Bengalis/Arabia strategy) and single-plan duel export');

      // C. 保留全部 /civ/*/bonus/* 文明加成对账与 /construction 防线
      await goto('/civ/Tatars/bonus/0');
      await check(page.locator('#bonus [data-usage="sim"]')).toHaveAttribute('data-on', 'true');
      await check(page.locator('#bonus [data-usage="sim"]')).toContainText('已计入牧羊产量与工作率配对；羊总量和耗尽未模拟');
      await goto('/civ/Tatars/bonus/2');
      await check(page.locator('#bonus')).toContainText('城镇中心会产生 2 头绵羊');
      await check(page.locator('#bonus [data-usage="sim"][data-on="true"]')).toHaveCount(0);
      await goto('/civ/Mayans/bonus/1');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'true');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText('已计入资源产量与工作率配对；储量和耗尽未模拟');
      await goto('/civ/Sicilians/bonus/4');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'true');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText('实际施工工期');
      await goto('/civ/Sicilians/bonus/1');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'false');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText('也未估算节省的木材');
      await goto('/construction?cv=1&building=109&civ=Sicilians&age=3&techs=&builders=1&baseline=1&tc=1&task=&walk=3&farm=0');
      await check(page.getByTestId('construction-seconds')).toHaveText('75 秒');
      await goto('/civ/Wei/bonus/0');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'true');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText('研究完成');
      await check(page.locator('#bonus .bonusbody [data-usage="gather"]')).toHaveAttribute('data-on', 'false');
      await check(page.locator('#bonus .bonusbody [data-usage="gather"]')).toContainText('赠送村民未计入采集模型');
      await goto('/civ/Bengalis/bonus/0');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'true');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText('到达新时代');
      await check(page.locator('#bonus .bonusbody [data-usage="gather"]')).toHaveAttribute('data-on', 'false');
      await check(page.locator('#bonus .bonusbody [data-usage="gather"]')).toContainText('赠送村民未计入采集模型');
      for (const index of [0, 1]) {
        await goto('/civ/Armenians/bonus/' + index);
        await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'true');
        await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText(index === 0 ? '逐次付费骡车费用' : '对应研究完成后');
      }
      await goto('/civ/Georgians/bonus/0');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'true');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText('起始免费骡车与逐次付费骡车');
      const slavicFarmNote = '农田按田内走动折损与斯拉夫供给上限校准计入';
      await goto('/civ/Slavs/bonus/0');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'true');
      await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText(slavicFarmNote);
      const khmerPrerequisiteNote = '当前开局免建筑前置已计入，显式建筑照常付费建造';
      const khmerFarmNote = '农田按免回仓、田内走动折损与供给上限校准计入';
      for (const idx of [0, 1]) {
        await goto(`/civ/Khmer/bonus/${idx}`);
        await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'true');
        await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText(idx === 0 ? khmerPrerequisiteNote : khmerFarmNote);
      }
      for (const idx of [0, 3]) {
        await goto(`/civ/Jurchens/bonus/${idx}`);
        await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toHaveAttribute('data-on', 'false');
        await check(page.locator('#bonus .bonusbody [data-usage="sim"]')).toContainText(idx === 0 ? '腐烂' : '当前8套开局');
      }

      // D. 保留全部 10 组 #/duel real-cost 边界防线
      await goto('/duel?a=74.Portuguese.3.f.&b=74.Magyars.3.f.&m=t');
      await check(page.locator('[data-t="rc-a"] [data-t="rc-unsupported"]')).toHaveText('未计入：葡萄牙 采浆果同时产木材（采果兼产木材，未建模）');
      await goto('/duel?a=74.Shu.3.f.&b=74.Magyars.3.f.&m=t');
      await check(page.locator('[data-t="rc-a"] [data-t="rc-unsupported"]')).toHaveText('未计入：蜀 伐木同时产食物（伐木兼产食物，未建模）');
      await goto('/duel?a=74.Malians.3.f.&b=74.Magyars.3.f.&m=t');
      await check(page.locator('[data-t="rc-a"] [data-t="rc-unsupported"]')).toHaveText('未计入：马里 采金加成（存放黄金加成，未建模）');
      for (const civ of ['Varangians', 'Tatars', 'Wei', 'Bengalis']) {
        await goto(`/duel?a=74.${civ}.3.f.&b=74.Magyars.3.f.&m=t`);
        await check(page.locator('[data-t="rc-a"]')).toBeVisible();
        await check(page.locator('[data-t="rc-a"] [data-t="rc-unsupported"]')).toHaveCount(0);
      }
      await goto('/duel?a=4.Mayans.4.f.&b=4.Franks.4.f.&m=t');
      const mayanUncounted = page.locator('[data-t="rc-a"] [data-t="rc-unsupported"]');
      await check(mayanUncounted).toHaveCount(4);
      await check(mayanUncounted).toContainText(Array(4).fill('资源多持续 15%，不是采集变快，暂不计入'));
      await goto('/duel?a=74.Sicilians.3.f.&b=74.Magyars.3.f.&m=t');
      await check(page.locator('[data-t="rc-a"] [data-t="rc-unsupported"]')).toHaveText('未计入：西西里 农田食物储量（农田升级，未建模）');
      await goto('/duel?a=74.Armenians.3.f.&b=74.Magyars.3.f.&m=t');
      await check(page.locator('[data-t="rc-a"]')).toContainText('骡车科技效率 +40%');
      console.log('Verified all 10 civ bonus-usage pages, construction timing and all 10 duel real-cost boundaries');
    }
    for (const feature of smokeFeatures(features)) {
      diagnostics.phase('feature-assertions', { feature });
      if (feature === 'builds') {
        await goto('/sandbox?bo=scouts-18&civ=Franks&map=arabia');
        await check(page).toHaveURL(/#\/sandbox\?civ=Franks&map=arabia$/);
        await check(page.locator('[data-testid="bo-legacy-notice"]')).toContainText('经典开局预设已下线，已保留文明与地图环境并进入自由推演。');
        await check(page.locator('.cbo-layout')).toBeVisible();
        await check(page.locator('[role="alert"]')).toHaveCount(0);

        await goto('/builds?bo=fast-castle-boom&view=practice');
        await check(page).toHaveURL(/#\/sandbox$/);
        await check(page.locator('[data-testid="bo-legacy-notice"]')).toContainText('经典开局预设已下线，已为您进入自由推演。');

        await goto('/sandbox?mode=ab&v=1&bo=drush-fc&b_civ=Mayans');
        await check(page).toHaveURL(/#\/sandbox$/);
        await check(page.locator('[data-testid="bo-legacy-notice"]')).toContainText(
          '方案对比功能已下线，已为您进入自由推演；如需对比多套方案，可打开两个标签页。',
        );
        await check(page.locator('[role="alert"]')).toHaveCount(0);
        await check(page.locator('[data-testid="sandbox-ab-workbench"]')).toHaveCount(0);
        await check(page.locator('.cbo-result')).toHaveCount(0);

        await goto('/sandbox?mode=ab&v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2&b_civ=Mayans&b_bld=109:2');
        await check(page).not.toHaveURL(/mode=ab|b_civ=|b_bld=/);
        await check(page.locator('.cbo-result')).toBeVisible();
        await check(page.locator('[data-testid="bo-legacy-notice"]')).toContainText(
          '方案对比功能已下线，已保留方案 A 配置并进入自由推演；如需对比多套方案，可打开两个标签页。',
        );
        await check(page.locator('[role="alert"]')).toHaveCount(0);
        console.log('Verified legacy classic and mode=ab link degradation across custom and /builds redirect');
      } else if (feature === 'patches') {
        await goto('/patches/185872');
        await check(page).toHaveURL(/#\/$/);
        await check(page.locator('#home')).toBeVisible();
      } else if (feature === 'duel') {
        const expand = () => page.locator('#duel details').evaluateAll((details) => details.forEach((element) => (element.open = true)));
        const duelHeadings = async () => {
          const result = await new AxeBuilder({ page }).include('#duel').withRules(['heading-order']).analyze();
          assert.deepEqual(result.violations, [], 'Published Duel headings skip a level');
          await check(page.locator('[data-t="duel-compare-a"], [data-t="duel-compare-b"]').getByRole('heading', { level: 2 })).toHaveCount(2);
        };
        const sides = 'a=569.Franks.4.f.&b=359.Japanese.4.f.';
        await goto(`/duel?${sides}&m=1&be=1`);
        await check(page.locator('#duel-res')).toBeVisible();
        await duelHeadings();
        await expand();
        await duelHeadings();
        await goto(`/duel?${sides}&m=t&vil=10&min=10`);
        await check(page.locator('#duel-res')).toBeVisible();
        await expand();
        await page.locator('#duel-a [data-t="rc-basis-btn"]').click();
        await check(page.locator('#duel-a [data-t="rc-pop"]')).toBeVisible();
        await duelHeadings();
        await goto('/duel?a=569.Britons.4.f.&b=359.Japanese.4.f.&m=1');
        await check(page.locator('#duel-pending')).toBeVisible();
        await expand();
        await duelHeadings();
        const panelTitle = '科技模拟器 选择文明与科技，查看属性变化与累计研究费用';
        const unitPanelTitle = '文明与科技';
        for (const [route, title, children] of [
          [
            '/unit/38/Franks/4/?tab=sim',
            unitPanelTitle,
            ['马厩', '铁匠铺', '城堡（独特科技）', '城堡', '本方常驻团队加成', '累计研究费用（0 项）', '克制加成 / Bonus damage', '护甲类别（防御）'],
          ],
          [
            '/building/82?tab=sim&civ=Britons&age=4',
            panelTitle,
            ['城堡', '铁匠铺', '城镇中心', '大学', '城堡（独特科技）', '累计研究费用（0 项）', '克制加成 / Bonus damage'],
          ],
        ]) {
          await goto(route);
          const panel = page.locator('#sim');
          await check(panel).toBeVisible();
          assert.deepEqual(
            await panel
              .getByRole('heading')
              .evaluateAll((headings) => headings.map((heading) => ({ tag: heading.tagName, text: heading.textContent.replace(/\s+/g, ' ').trim() }))),
            [{ tag: 'H3', text: title }, ...children.map((text) => ({ tag: 'H4', text }))],
            'Published shared simulator default headings changed',
          );
          const result = await new AxeBuilder({ page }).include('main').withRules(['heading-order']).analyze();
          const violations = await Promise.all(
            result.violations.map(async (violation) => ({
              id: violation.id,
              targets: await Promise.all(
                violation.nodes.map(async (node) => {
                  assert.equal(typeof node.target[0], 'string', 'Expected a document heading target');
                  return page.locator(node.target[0]).evaluate((heading) => ({ tag: heading.tagName, text: heading.textContent.replace(/\s+/g, ' ').trim() }));
                }),
              ),
            })),
          );
          assert.deepEqual(violations, [], 'Published shared simulator heading-order baseline regressed');
        }
        await goto('/unit/38');
        await page.locator('[data-t="rc-basis-btn"]').first().click();
        await check(page.locator('[data-t="rc-pop"]').getByRole('heading', { level: 4, name: '采集时间怎么算', exact: true })).toBeVisible();
        console.log('Verified Duel heading-order: default, expanded, time popup, unavailable; Unit/Building default headings and Unit Basis retained');
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: root.origin });
        await goto('/duel');
        await check(page.locator('[data-testid="champi-presets"]')).toBeVisible();
        await page.locator('[data-testid="champi-presets"] summary.duel-champi-summary').click();
        const feudalCard = page.locator('[data-champi-preset="feudal"]');
        await feudalCard.getByRole('button', { name: /复制链接/ }).click();
        await check(feudalCard.getByRole('status')).toHaveText('参考对照链接已复制。');
        const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
        assert.equal(copied.origin, root.origin);
        assert.equal(copied.pathname, new URL('duel/', root).pathname);
        assert.equal(copied.hash, '');
        assert.deepEqual([...copied.searchParams.keys()], ['a', 'b', 'm']);
        assert.equal(copied.searchParams.get('a'), '2588.Muisca.2.c');
        assert.equal(copied.searchParams.get('b'), '4.Franks.2.c');
        assert.equal(copied.searchParams.get('m'), '1');
        const fresh = await page.context().newPage();
        try {
          await fresh.goto(copied.href);
          await check(fresh.locator('#duel-res')).toBeVisible();
          await check(fresh.locator('[data-t="duel-compare-a"]')).toContainText('穆伊斯卡');
          await check(fresh.locator('[data-t="duel-compare-b"]')).toContainText('法兰克');
          await fresh.reload();
          await check(fresh.locator('#duel-res')).toBeVisible();
          await check(fresh.locator('[data-t="duel-compare-a"]')).toContainText('穆伊斯卡');
          await check(fresh.locator('[data-t="duel-compare-b"]')).toContainText('法兰克');
        } finally {
          await fresh.close();
        }
        console.log('Verified Duel Champi reference static share: real clipboard, direct entity page and refresh');
        await goto('/duel?a=569.Franks.4.f.0-1&b=359.Japanese.4.f.2&m=t&vil=19&min=13&bud=8800&be=1');
        const presets = page.getByRole('region', { name: '波希米亚预置对战', exact: true });
        await check(presets).toHaveCount(0);
        await check(page.getByRole('button', { name: '查看波希米亚预置', exact: true })).toHaveCount(0);
      } else if (feature === 'simulator' || feature === 'simRoute') {
        await goto('/unit/38/Franks/4/?tab=sim');
        await check(page.locator('#simciv')).toHaveAttribute('data-value', 'Franks');
      } else if (feature === 'compare') {
        await goto('/compare?a=Franks&b=Britons');
        await check(page.locator('#home')).toBeVisible();
        assert.equal(new URL(page.url()).hash, '#/', 'retired compare hash must replace to the clean home hash');
        for (const entityPath of ['compare', 'compare/']) {
          const response = await page.context().request.get(new URL(entityPath, root).href);
          assert.equal(response.status(), 404, `retired static entity page ${entityPath} must return HTTP 404`);
        }
      } else {
        const route = '/' + feature.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
        if (metadata[route]) {
          await goto(route);
          if (feature === 'units') {
            await check(page.locator('a[href^="#/unit/"]').first()).toBeVisible();
            await goto('/civ/Poles');
            await check(page.locator('[data-testid="civ-regional-units"]').locator('a[href="#/unit/1707?civ=Poles"]')).toHaveCount(1);
            await check(page.locator('[data-testid="civ-unique-units"]').locator('a[href^="#/unit/1707"]')).toHaveCount(0);
            await goto('/civ/Lithuanians');
            await check(page.locator('[data-testid="civ-unique-units"]')).toBeVisible();
            await check(page.locator('[data-testid="civ-regional-units"]').locator('a[href="#/unit/1707?civ=Lithuanians"]')).toHaveCount(1);
            await goto('/unit/1707/Lithuanians/4/');
            await check(page.locator('h1').first()).toContainText('波兰翼骑兵');
          }
          if (feature === 'civs') {
            await check(page.locator('#grid .card').first()).toBeVisible();
            await goto('/civ/Franks');
            const regional = page.locator('[data-testid="civ-regional-units"]');
            await check(regional.locator('a[href="#/unit/2700?civ=Franks"]')).toHaveCount(1);
            await check(regional.locator('a[href="#/unit/2701?civ=Franks"]')).toHaveCount(1);
            await goto('/civ/Japanese');
            await check(page.locator('[data-testid="civ-unique-units"]')).toBeVisible();
            await check(page.locator('[data-testid="civ-regional-units"]')).toHaveCount(0);
            const buildings = page.locator('[data-testid="civ-regional-buildings"]');
            const uniqueBuildings = page.locator('[data-testid="civ-unique-buildings"]');
            await check(buildings).toHaveCount(0);
            await check(uniqueBuildings).toHaveCount(0);
            await goto('/civ/Armenians');
            await check(buildings.locator('.kit-name')).toHaveText(['骡车', '强化教堂']);
            await check(buildings.locator('.kit-bdesc')).toHaveText([
              '亚美尼亚和格鲁吉亚的独特移动存放点。用于存放木材、石料、黄金和打猎所获食物。可将其指派到一处资源旁，并使其停留在资源附近直至该处资源被耗尽。',
              '亚美尼亚和格鲁吉亚的独特修道院。用于训练和升级僧侣。驻守圣物可以产生黄金。村民和修道院单位可以在内部驻扎，获得保护。村民和圣物可提供额外的炮弹。无法被敌方僧侣招降。',
            ]);
            await check(buildings.locator('a[href="#/building/1806?civ=Armenians&age=3"]')).toHaveCount(1);
            await check(uniqueBuildings).toHaveCount(0);
            await goto('/civ/Bulgarians');
            await check(uniqueBuildings.locator('.kit-name')).toHaveText(['营垒']);
            await check(uniqueBuildings.locator('.kit-bdesc')).toHaveText([
              '保加利亚独特防御工事，可用于训练独特单位。各单位可在内部进行驻扎，获得保护。远程士兵和村民可发射额外的炮弹。提供 20 人口。无法被敌方僧侣招降。',
            ]);
            await check(uniqueBuildings.locator('a[href="#/building/1251?civ=Bulgarians&age=3"]')).toHaveCount(1);
            await check(regional).toHaveCount(0);
            await check(buildings).toHaveCount(0);
          }
        }
      }
      diagnostics.phase('browser-errors');
      assert.deepEqual(errors, [], 'Deployment smoke found browser errors');
    }
    diagnostics.phase('browser-errors');
    assert.deepEqual(errors, [], 'Deployment smoke found browser errors');
    console.log(`Verified ${version} / ${commit.slice(0, 7)}: ${visited.join(', ')}`);
    return visited;
  } catch (error) {
    failed = true;
    try {
      await diagnostics.capture(error, page);
    } catch (problem) {
      diagnostics.secondary('capture', problem);
    }
    throw error;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch (error) {
        if (failed) diagnostics.secondary('browser-close', error);
        else {
          diagnostics.phase('browser-close');
          try {
            await diagnostics.capture(error, page);
          } catch (problem) {
            diagnostics.secondary('capture', problem);
          }
          throw error;
        }
      }
    }
  }
}
function argValue(flag) {
  const position = process.argv.indexOf(flag);
  return position >= 0 ? process.argv[position + 1] : undefined;
}
async function main() {
  const site = argValue('--site') ?? argValue('--url') ?? 'https://linhongcun.github.io/aoe2-analyzer/';
  const planPosition = process.argv.indexOf('--plan');
  const path = planPosition >= 0 ? process.argv[planPosition + 1] : process.env.CI_PLAN_PATH;
  const raw = path ? JSON.parse(readFileSync(path, 'utf8')) : { features: [] };
  const plan = raw.plan ?? raw;
  const features = deploymentSmokeFeatures(plan.features ?? []);
  if (Array.isArray(plan.features) && features.length !== plan.features.length)
    console.log('PR deployment smoke keeps detected features and skips the full-suite tour');
  await checkSite({
    site,
    version: process.env.RELEASE_VERSION || `v${JSON.parse(readFileSync('package.json', 'utf8')).version}`,
    commit: process.env.EXPECTED_DEPLOYED_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    features,
  });
}
if (import.meta.url === pathToFileURL(resolve(process.argv[1] || '')).href) {
  main().catch((error) => {
    console.error(diagnosticText(error?.stack ?? error, 4000));
    process.exitCode = 1;
  });
}
