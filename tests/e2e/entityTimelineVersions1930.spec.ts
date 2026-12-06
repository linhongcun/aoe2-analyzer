import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const OFFICIAL_URL_RE = /^https:\/\/www\.ageofempires\.com\/news\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?$/;
const MAIN_LIMIT = 121_063;
const PLACEHOLDERS = ['暂无时间', '无链接', '未知时间', '未知日期'];
const VIEWPORTS = [
  [1280, 800],
  [768, 900],
  [390, 844],
  [360, 760],
] as const;

function watchErrors(page: Page, ignoreStatus500 = false) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (ignoreStatus500 && /500|Failed to load resource/i.test(message.text())) return;
    errors.push(message.text());
  });
  return errors;
}

async function expandTimeline(section: Locator) {
  await expect(section.locator('.et-group').first()).toBeVisible();
  const toggle = section.locator('.et-toggle');
  if ((await toggle.count()) > 0 && (await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
}

async function assertTouchHitAndLayout(section: Locator) {
  const links = section.locator('a.et-vtag.is-link');
  const linkCount = await links.count();
  for (let i = 0; i < linkCount; i += 1) {
    const link = links.nth(i);
    await link.scrollIntoViewIfNeeded();
    const hit = await link.evaluate((el) => {
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = el.getBoundingClientRect();
      const points: readonly [number, number][] = [
        [rect.left + 1, rect.top + 1],
        [rect.right - 1, rect.top + 1],
        [rect.left + 1, rect.bottom - 1],
        [rect.right - 1, rect.bottom - 1],
        [rect.left + rect.width / 2, rect.top + rect.height / 2],
      ];
      const misses = points.filter(([x, y]) => {
        const top = document.elementFromPoint(x, y);
        return !top || (top !== el && !el.contains(top));
      });
      return { width: rect.width, height: rect.height, misses: misses.length, label: el.getAttribute('aria-label') ?? '' };
    });
    expect(hit.width, hit.label).toBeGreaterThanOrEqual(44 - 0.5);
    expect(hit.height, hit.label).toBeGreaterThanOrEqual(44 - 0.5);
    expect(hit.misses, `5-point hit miss on ${hit.label}`).toBe(0);
  }

  const metrics = await section.evaluate((root) => {
    let wrapped = 0;
    for (const el of root.querySelectorAll('.num.nw, .et-group-date.nw, .et-res.nw, .et-impact.nw')) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length > 1 && Math.max(...rects.map((r) => r.top)) >= Math.min(...rects.map((r) => r.bottom)) - 1) wrapped += 1;
    }

    const controls = [...root.querySelectorAll<HTMLElement>('.et-filter-btn, a.et-vtag.is-link, .et-toggle, .et-source a')]
      .map((el) => ({ tag: el.className, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.height > 0);
    const overlaps: string[] = [];
    for (let i = 0; i < controls.length; i += 1) {
      for (let j = i + 1; j < controls.length; j += 1) {
        const a = controls[i]!.r;
        const b = controls[j]!.r;
        if (a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5) {
          overlaps.push(`${controls[i]!.tag} <-> ${controls[j]!.tag}`);
        }
      }
    }

    let minFont = 99;
    for (const el of root.querySelectorAll<HTMLElement>('.et-group-date, .et-ver, .et-vdate, .et-source, .et-source-note')) {
      const size = Number.parseFloat(getComputedStyle(el).fontSize);
      if (Number.isFinite(size) && size > 0) minFont = Math.min(minFont, size);
    }

    return { overflow: document.documentElement.scrollWidth > innerWidth, wrapped, overlaps, minFont };
  });

  expect(metrics.overflow, 'horizontal overflow').toBe(false);
  expect(metrics.wrapped, 'nw wrapped').toBe(0);
  expect(metrics.overlaps, 'interactive overlaps').toEqual([]);
  expect(metrics.minFont, 'min font size').toBeGreaterThanOrEqual(12);
}

test('构建产物独立产出 versions-*.json、主包隔离未内联且首页零请求', async ({ page }) => {
  const assetsDir = resolve('dist/assets');
  const files = readdirSync(assetsDir);
  const versionAssets = files.filter((f) => /^versions-[^/]+\.json$/.test(f));
  expect(versionAssets).toHaveLength(1);
  const rawVersions = readFileSync(join(assetsDir, versionAssets[0]!));
  expect(rawVersions.length).toBeGreaterThan(4096);

  const entryAssets = files.filter((f) => /^index-[^/]+\.js$/.test(f));
  expect(entryAssets).toHaveLength(1);
  const entryBuf = readFileSync(join(assetsDir, entryAssets[0]!));
  const entryText = entryBuf.toString('utf8');
  expect(entryText).not.toContain('ageofempires.com/news/');
  expect(entryText).not.toMatch(/versions-[A-Za-z0-9_-]+\.json/);
  expect(gzipSync(entryBuf).length).toBeLessThanOrEqual(MAIN_LIMIT);

  const errors = watchErrors(page);
  const versionReqs: string[] = [];
  page.on('request', (req) => {
    if (/versions-[^/]+\.json/.test(req.url())) versionReqs.push(req.url());
  });
  await page.goto('./');
  await expect(page.locator('#home')).toBeVisible();
  expect(versionReqs).toEqual([]);
  expect(errors).toEqual([]);
});

test('三类入口实数据、别名映射、极值样本（unit/83 4 版本、building/155 零外链）与降级态', async ({ page }) => {
  const errors = watchErrors(page);

  // 1. 文明：柏柏尔（DE 外链 + HD 5.3/5.7/5.8 外链 + 4.8 仅日期 + 时代年月）
  await page.goto('./#/civ/Berbers');
  const berbers = page.getByTestId('civ-patches');
  await expandTimeline(berbers);
  await expect(berbers.locator('.et-group-date').first()).toContainText('2026-02 发售');
  await expect(berbers.locator('a.et-vtag.is-link').first()).toBeVisible();
  await expect(berbers.locator('span.et-vtag .et-ver', { hasText: '4.8' }).first()).toBeVisible();
  await expect(berbers.locator('span.et-vtag .et-vtag-ic')).toHaveCount(0);
  await expect(berbers.locator('.et-source')).toContainText('条目整理参考：');
  await expect(berbers.locator('.et-source-note')).toContainText('版本日期与官方公告链接取自 ageofempires.com');

  const berberLinks = await berbers.locator('a.et-vtag.is-link').evaluateAll((els) =>
    els.map((el) => ({
      href: el.getAttribute('href') ?? '',
      target: el.getAttribute('target'),
      rel: el.getAttribute('rel'),
    })),
  );
  expect(berberLinks.length).toBeGreaterThanOrEqual(8);
  for (const link of berberLinks) {
    expect(link.href).toMatch(OFFICIAL_URL_RE);
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
  }

  // 2. 文明：波希米亚（151401 -> 153015 别名透明映射）
  await page.goto('./#/civ/Bohemians');
  const bohemians = page.getByTestId('civ-patches');
  await expandTimeline(bohemians);
  const alias151401 = bohemians.locator('a.et-vtag.is-link', { has: page.locator('.et-ver', { hasText: /^151401$/ }) }).first();
  await expect(alias151401).toBeVisible();
  await expect(alias151401).toHaveAttribute('href', /update-153015\/?$/);
  await expect(alias151401).toHaveAttribute('aria-label', /151401 版本（对应正式版本 153015），2025-08-12 发布/);
  await expect(alias151401).toHaveAttribute('title', /对应正式版本 153015/);

  // 3. 文明空态：丹麦（不渲染 .et-source-note，保留 >=44x44 seicing.com）
  await page.goto('./#/civ/Danes');
  const danes = page.getByTestId('civ-patches');
  await expect(danes.getByTestId('et-empty')).toBeVisible();
  await expect(danes.locator('.et-source-note')).toHaveCount(0);
  const danesSeicing = danes.locator('.et-source a');
  await expect(danesSeicing).toBeVisible();
  const danesBox = await danesSeicing.boundingBox();
  expect(danesBox!.width).toBeGreaterThanOrEqual(44 - 0.5);
  expect(danesBox!.height).toBeGreaterThanOrEqual(44 - 0.5);

  // 4. 单位：炮舰 #/unit/420（158894 纯 .et-ver 态 C、1.0b 与 4.8 态 B）
  await page.goto('./#/unit/420?tab=history');
  const unitSec = page.locator('#unit-history');
  await expandTimeline(unitSec);
  await expect(unitSec.locator('a.et-vtag.is-link .et-ver', { hasText: /^158894$/ })).toHaveCount(0);
  await expect(unitSec.locator('span.et-vtag .et-ver', { hasText: /^158894$/ })).toHaveCount(0);
  await expect(unitSec.locator('.et-ver', { hasText: /^158894$/ })).toHaveCount(1);
  await expect(unitSec.locator('span.et-vtag .et-ver', { hasText: /^1\.0b$/ })).toHaveCount(1);
  await expect(unitSec.locator('span.et-vtag .et-ver', { hasText: /^4\.8$/ })).toHaveCount(1);
  const unit420Text = await unitSec.innerText();
  for (const bad of PLACEHOLDERS) expect(unit420Text).not.toContain(bad);

  // 5. 单位极值：村民 #/unit/83（全库唯一 4 版本条目）与剑士 #/unit/75（双版本条目）
  await page.goto('./#/unit/83?tab=history');
  await expandTimeline(unitSec);
  const fourVerRow = unitSec.locator('.et-entry', { has: page.locator('.et-ver', { hasText: /^34699$/ }) }).filter({
    has: page.locator('.et-ver', { hasText: /^42848$/ }),
  });
  await expect(fourVerRow).toHaveCount(1);
  await expect(fourVerRow.locator('a.et-vtag.is-link')).toHaveCount(4);

  await page.goto('./#/unit/75?tab=history');
  await expandTimeline(unitSec);
  const dualVerRow = unitSec.locator('.et-entry', { has: page.locator('.et-ver', { hasText: /^35584$/ }) }).filter({
    has: page.locator('.et-ver', { hasText: /^36906$/ }),
  });
  await expect(dualVerRow).toHaveCount(1);
  await expect(dualVerRow.locator('a.et-vtag.is-link')).toHaveCount(2);

  // 6. 建筑：城镇中心 #/building/109（36909 -> 36906）、木墙 #/building/72（47725 -> 44725）、垛墙 #/building/155（有日志但零官方外链）
  const bldSec = page.locator('#building-history');
  await page.goto('./#/building/109?tab=history');
  await expandTimeline(bldSec);
  const alias36909 = bldSec.locator('a.et-vtag.is-link', { has: page.locator('.et-ver', { hasText: /^36909$/ }) }).first();
  await expect(alias36909).toHaveAttribute('href', /update-36906\/?$/);
  await expect(alias36909).toHaveAttribute('aria-label', /36909 版本（对应正式版本 36906）/);
  await expect(alias36909).toHaveAttribute('title', /对应正式版本 36906/);

  await page.goto('./#/building/72?tab=history');
  await expandTimeline(bldSec);
  const alias47725 = bldSec.locator('a.et-vtag.is-link', { has: page.locator('.et-ver', { hasText: /^47725$/ }) }).first();
  await expect(alias47725).toHaveAttribute('href', /update-44725\/?$/);
  await expect(alias47725).toHaveAttribute('aria-label', /47725 版本（对应正式版本 44725）/);
  await expect(alias47725).toHaveAttribute('title', /对应正式版本 44725/);

  await page.goto('./#/building/155?tab=history');
  await expandTimeline(bldSec);
  await expect(bldSec.locator('.et-group')).toHaveCount(4);
  await expect(bldSec.locator('.et-entry')).toHaveCount(6);
  await expect(bldSec.locator('span.et-vtag .et-ver', { hasText: /^4\.8$/ })).toHaveCount(1);
  await expect(bldSec.locator('a.et-vtag.is-link')).toHaveCount(0);
  await expect(bldSec.locator('.et-source-note')).toHaveCount(0);
  const bld155Seicing = bldSec.locator('.et-source a');
  await expect(bld155Seicing).toBeVisible();
  const bld155Box = await bld155Seicing.boundingBox();
  expect(bld155Box!.width).toBeGreaterThanOrEqual(44 - 0.5);
  expect(bld155Box!.height).toBeGreaterThanOrEqual(44 - 0.5);

  expect(errors).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  for (const [width, height] of VIEWPORTS) {
    test(`响应式 44x44、五点命中、零重叠、防穿透与 axe AA：${theme} ${width}x${height}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.setViewportSize({ width, height });

      // 文明页柏柏尔：全项触控/命中/零重叠 + .civ-read 防穿透 + 焦点环 + axe AA
      await page.goto('./#/civ/Berbers');
      const berbers = page.getByTestId('civ-patches');
      await expandTimeline(berbers);
      await expect(berbers.locator('.et-group-date').first()).toBeVisible();
      await assertTouchHitAndLayout(berbers);

      // 防穿透与键盘焦点环核验
      const styleGuard = await berbers.evaluate((section) => {
        const readRoot = document.querySelector('.civ-read')!;
        const resolveToken = (token: string) => {
          const probe = document.createElement('span');
          probe.style.color = getComputedStyle(readRoot).getPropertyValue(token).trim();
          readRoot.appendChild(probe);
          const color = getComputedStyle(probe).color;
          probe.remove();
          return color;
        };
        const stateBDate = section.querySelector<HTMLElement>('span.et-vtag .et-vdate.num')!;
        const stateADate = section.querySelector<HTMLElement>('a.et-vtag.is-link .et-vdate.num')!;
        const stateAVer = section.querySelector<HTMLElement>('a.et-vtag.is-link .et-ver.num')!;
        const bCs = getComputedStyle(stateBDate);
        const aDateCs = getComputedStyle(stateADate);
        const aVerCs = getComputedStyle(stateAVer);
        return {
          text2: resolveToken('--color-text-2'),
          link: resolveToken('--color-link'),
          text: resolveToken('--color-text'),
          gold: resolveToken('--civ-gold'),
          stateBColor: bCs.color,
          stateBWeight: bCs.fontWeight,
          stateADateColor: aDateCs.color,
          stateADateWeight: aDateCs.fontWeight,
          stateAVerColor: aVerCs.color,
          stateAVerWeight: aVerCs.fontWeight,
        };
      });
      expect(styleGuard.stateBColor).toBe(styleGuard.text2);
      expect(styleGuard.stateBColor).not.toBe(styleGuard.gold);
      expect(styleGuard.stateBWeight).toBe('400');
      expect(styleGuard.stateADateColor).toBe(styleGuard.link);
      expect(styleGuard.stateADateWeight).toBe('400');
      expect(styleGuard.stateAVerColor).toBe(styleGuard.text);
      expect(styleGuard.stateAVerWeight).toBe('600');

      // 键盘 Tab 聚焦首枚外链：外层无 outline/box-shadow，内层 .et-vtag-pill 渲染焦点环
      await berbers.locator('.et-filter-btn').last().focus();
      await page.keyboard.press('Tab');
      const firstLink = berbers.locator('a.et-vtag.is-link').first();
      await expect(firstLink).toBeFocused();
      const focusRing = await firstLink.evaluate((el) => {
        const outer = getComputedStyle(el);
        const pill = getComputedStyle(el.querySelector('.et-vtag-pill')!);
        return { outerOutline: outer.outlineStyle, outerShadow: outer.boxShadow, pillShadow: pill.boxShadow };
      });
      expect(focusRing.outerOutline).toBe('none');
      expect(focusRing.outerShadow).toBe('none');
      expect(focusRing.pillShadow).not.toBe('none');

      const axeBerbers = await new AxeBuilder({ page }).include('[data-testid="civ-patches"]').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axeBerbers.violations).toEqual([]);

      // 其余 4 个代表页（剑士、村民 4 版本、炮舰、城镇中心）
      const samples: readonly [string, string][] = [
        ['./#/unit/75?tab=history', '#unit-history'],
        ['./#/unit/83?tab=history', '#unit-history'],
        ['./#/unit/420?tab=history', '#unit-history'],
        ['./#/building/109?tab=history', '#building-history'],
      ];
      for (const [url, sel] of samples) {
        await page.goto(url);
        const sec = page.locator(sel);
        await expandTimeline(sec);
        await expect(sec.locator('.et-group-date').first()).toBeVisible();
        await assertTouchHitAndLayout(sec);
        const axe = await new AxeBuilder({ page }).include(sel).withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axe.violations, `${theme} ${width} ${url}`).toEqual([]);
      }

      expect(errors).toEqual([]);
    });
  }
}

test('versions.json 500 降级后防抖恢复 + 挂起零阻塞补齐', async ({ page }) => {
  // 1. 500 拦截 -> 无感降级 -> 等待 500 响应完成并清缓存 -> unroute -> 切页自动 200 恢复（P2-3）
  const errors = watchErrors(page, true);
  const versionsPattern = /\/assets\/versions-[^/]+\.json/;
  await page.route(versionsPattern, async (route) => {
    await route.fulfill({ status: 500, body: 'server error' });
  });

  const failed500 = page.waitForResponse((r) => versionsPattern.test(r.url()) && r.status() === 500);
  await page.goto('./#/civ/Berbers');
  await failed500;

  const berbers = page.getByTestId('civ-patches');
  await expect(berbers.locator('.et-group').first()).toBeVisible();
  await expect(berbers.locator('.et-error')).toHaveCount(0);
  await expect(berbers.locator('.et-group-date')).toHaveCount(0);
  await expect(berbers.locator('.et-source-note')).toHaveCount(0);
  await expect(berbers.locator('a.et-vtag.is-link')).toHaveCount(0);
  await expect(berbers.locator('.et-ver').first()).toBeVisible();
  await expect(berbers.locator('.et-source')).toContainText('条目整理参考：');

  // 等待微任务清空失败缓存后再 unroute 并切页
  await page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
  await page.unroute(versionsPattern);

  const recovered200 = page.waitForResponse((r) => versionsPattern.test(r.url()) && r.status() === 200);
  await page.evaluate(() => {
    window.location.hash = '/civ/Bohemians';
  });
  await recovered200;

  const bohemians = page.getByTestId('civ-patches');
  await expect(bohemians.locator('.et-group-date').first()).toBeVisible();
  await expect(bohemians.locator('a.et-vtag.is-link').first()).toBeVisible();
  await expect(bohemians.locator('.et-source-note')).toBeVisible();

  // 2. 挂起闸门：新上下文中扣住 versions.json，时间线不阻塞，释放后自动补齐
  const page2 = await page.context().newPage();
  const errors2 = watchErrors(page2);
  let releaseGate!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  await page2.route(versionsPattern, async (route) => {
    await gate;
    await route.continue();
  });

  try {
    await page2.goto('./#/unit/420?tab=history');
    const unitSec = page2.locator('#unit-history');
    await expect(unitSec.locator('.et-group').first()).toBeVisible();
    await expect(unitSec.locator('.et-error')).toHaveCount(0);
    await expect(unitSec.locator('.et-group-date')).toHaveCount(0);
    await expect(unitSec.locator('a.et-vtag.is-link')).toHaveCount(0);

    releaseGate();
    await expect(unitSec.locator('.et-group-date').first()).toBeVisible();
    await expect(unitSec.locator('a.et-vtag.is-link').first()).toBeVisible();
    await expect(unitSec.locator('.et-source-note')).toBeVisible();
  } finally {
    releaseGate();
    await page2.close();
  }

  expect(errors).toEqual([]);
  expect(errors2).toEqual([]);
});
