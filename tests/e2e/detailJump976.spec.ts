// issue 976 与 issue 1639：四类百科详情页统一粘性章节导航、科技 256 倍折叠降噪与三页页头芯片对齐。
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const CIV_LABELS = ['身份', '加成', '套件', '科技树', '更新日志', '推荐阵容', '工具'];
const TECH_3_LABELS = ['研究', '作用对象', '说明', '文明'];
const TECH_34_LABELS = ['研究', '说明', '文明', '目录关联'];
const BUILDING_12_LABELS = ['属性', '生产', '研究', '说明', '相关', '各文明对照', '更新日志'];
const UNIT_1699_LABELS = ['属性', '如何获得', '驻军', '克制', '说明', '相关', '同类对照', '科技模拟器', '更新日志'];

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function setTheme(page: Page, theme: 'light' | 'dark', ready?: string) {
  await page.evaluate((value) => localStorage.setItem('aoe2-theme', value), theme);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('body')).toHaveCSS('background-color', theme === 'dark' ? 'rgb(16, 23, 19)' : 'rgb(247, 247, 242)');
  if (ready) await expect(page.locator(ready).first()).toBeVisible();
}

async function openAt(page: Page, hash: string, ready: string) {
  await page.goto('./#' + hash);
  await expect(page.locator(ready).first()).toBeVisible();
  await expect(page.getByText('正在加载更新日志…', { exact: true })).toHaveCount(0);
}

async function assertUnifiedChapterBar(page: Page, selector: string, expectedTop: number) {
  const nav = page.locator(selector);
  await expect(nav).toBeVisible();
  await expect(nav).toHaveClass(/\bdetail-chapters\b/);

  const metrics = await nav.evaluate((el) => {
    const style = getComputedStyle(el);
    const items = Array.from(el.querySelectorAll<HTMLElement>('a, button'));
    const rects = items.map((item) => item.getBoundingClientRect());
    const rows = new Set(rects.map((rect) => Math.round(rect.top))).size;
    return {
      count: items.length,
      rows,
      navHeight: el.getBoundingClientRect().height,
      stickyTop: Number.parseFloat(style.top),
      justify: style.justifyContent,
      flexWrap: style.flexWrap,
      paddingLeft: Number.parseFloat(style.paddingLeft),
      minItemHeight: Math.min(...rects.map((rect) => rect.height)),
      minItemWidth: Math.min(...rects.map((rect) => rect.width)),
      pageOverflow: document.documentElement.scrollWidth > innerWidth,
    };
  });

  expect(metrics.count).toBeGreaterThanOrEqual(4);
  expect(metrics.rows).toBe(1);
  expect(metrics.justify).toBe('flex-start');
  expect(metrics.flexWrap).toBe('nowrap');
  const width = page.viewportSize()!.width;
  const baseGutter =
    selector === 'nav.civ-chapters'
      ? width <= 374
        ? 16
        : width <= 600
          ? 20
          : width <= 1023
            ? 24
            : width <= 1199
              ? 32
              : 56
      : width <= 430
        ? 14
        : width <= 900
          ? 16
          : width <= 1100
            ? 24
            : 40;
  const expectedGutter = Math.max(baseGutter, (width - 1200) / 2);
  expect(Math.abs(metrics.paddingLeft - expectedGutter)).toBeLessThanOrEqual(1);
  expect(metrics.navHeight).toBeGreaterThanOrEqual(44);
  expect(metrics.navHeight).toBeLessThanOrEqual(47);
  expect(metrics.minItemHeight).toBeGreaterThanOrEqual(44);
  expect(metrics.minItemWidth).toBeGreaterThanOrEqual(44);
  expect(Math.abs(metrics.stickyTop - expectedTop)).toBeLessThanOrEqual(2);
  expect(metrics.pageOverflow).toBe(false);

  await page.evaluate(() => window.scrollTo(0, 600));
  const stickyCheck = await page.evaluate((sel) => {
    const topbar = document.querySelector<HTMLElement>('header.topbar');
    const bar = document.querySelector<HTMLElement>(sel);
    if (!topbar || !bar) return null;
    return { topbarBottom: topbar.getBoundingClientRect().bottom, navTop: bar.getBoundingClientRect().top };
  }, selector);
  expect(stickyCheck).not.toBeNull();
  expect(stickyCheck!.navTop).toBeGreaterThanOrEqual(stickyCheck!.topbarBottom - 1);
  await page.evaluate(() => window.scrollTo(0, 0));
}

test('四类详情页在桌面、平板与窄屏双主题下共享单行粘性下划线章节栏且无顶栏遮挡', async ({ page }) => {
  const errors = collectErrors(page);

  await page.setViewportSize({ width: 1280, height: 800 });
  for (const theme of ['light', 'dark'] as const) {
    await openAt(page, '/civ/Franks', 'nav.civ-chapters');
    await setTheme(page, theme, 'nav.civ-chapters');
    await expect(page.locator('nav.civ-chapters a')).toHaveText(CIV_LABELS);
    await assertUnifiedChapterBar(page, 'nav.civ-chapters', 68);

    await openAt(page, '/unit/1699', '#unit h1');
    await expect(page.locator('nav.ud-jump button')).toHaveText(UNIT_1699_LABELS);
    await assertUnifiedChapterBar(page, 'nav.ud-jump', 68);

    await openAt(page, '/building/12', '#building h1');
    await expect(page.locator('nav.bd-jump button')).toHaveText(BUILDING_12_LABELS);
    await assertUnifiedChapterBar(page, 'nav.bd-jump', 68);

    await openAt(page, '/tech/3', '#tech h1');
    await expect(page.locator('nav.td-jump button')).toHaveText(TECH_3_LABELS);
    await assertUnifiedChapterBar(page, 'nav.td-jump', 68);
  }

  for (const [width, height] of [
    [720, 900],
    [390, 844],
    [360, 760],
  ] as const) {
    await page.setViewportSize({ width, height });
    await openAt(page, '/civ/Franks', 'nav.civ-chapters');
    await setTheme(page, width === 360 ? 'dark' : 'light', 'nav.civ-chapters');
    await assertUnifiedChapterBar(page, 'nav.civ-chapters', 60);

    await openAt(page, '/unit/38', '#unit h1');
    await assertUnifiedChapterBar(page, 'nav.ud-jump', 60);

    await openAt(page, '/building/82', '#building h1');
    await assertUnifiedChapterBar(page, 'nav.bd-jump', 60);

    await openAt(page, '/tech/34', '#tech h1');
    await expect(page.locator('nav.td-jump button')).toHaveText(TECH_34_LABELS);
    await assertUnifiedChapterBar(page, 'nav.td-jump', 60);
  }

  expect(errors).toEqual([]);
});

test('四类详情页滚动高亮、建筑非概览态清高亮与跨视图横向滚动归位', async ({ page }) => {
  const errors = collectErrors(page);

  // 文明页 1280 双栏与 390 单栏切换高亮
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAt(page, '/civ/Franks', '#kit .kit-row');
  const civActive = page.locator('nav.civ-chapters [aria-current="location"]');
  await expect(civActive).toHaveText('身份');

  await page.locator('#bonuses').evaluate((el) => el.scrollIntoView());
  await expect(civActive).toHaveText('加成');
  for (const label of ['套件', '加成', '科技树']) {
    await page.locator('nav.civ-chapters').getByRole('link', { name: label, exact: true }).click();
    await expect(civActive).toHaveText(label);
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(civActive).toHaveText('工具');

  // 直链进入带 #bonuses 锚点的文明页（清除历史 previous 以验证真实直达行为）
  await page.goto('about:blank');
  await openAt(page, '/civ/Vietnamese#bonuses', '#bonuses');
  await expect(page.locator('.civ-identity h1')).toContainText('越南');
  await expect(civActive).toHaveText('加成');

  await page.setViewportSize({ width: 390, height: 844 });
  await openAt(page, '/civ/Franks', '#kit .kit-row');
  await page.locator('#kit').evaluate((el) => el.scrollIntoView());
  await expect(civActive).toHaveText('套件');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('#bonuses').evaluate((el) => el.scrollIntoView());
  await expect(civActive).toHaveText('加成');

  // 单位页跳转高亮且避开吸顶章节栏
  await openAt(page, '/unit/38', '#unit h1');
  const unitNav = page.locator('nav.ud-jump');
  const unitActive = unitNav.locator('[aria-current="location"]');
  await expect(unitActive).toHaveText('属性');
  for (const [label, targetId] of [
    ['如何获得', 'unit-obtain'],
    ['克制', 'unit-reverse-counters'],
  ] as const) {
    await unitNav.getByRole('button', { name: label, exact: true }).click();
    await expect(unitActive).toHaveText(label);
    const geom = await page.evaluate((id) => {
      const nav = document.querySelector<HTMLElement>('nav.ud-jump');
      const target = document.getElementById(id);
      return nav && target ? { navBottom: nav.getBoundingClientRect().bottom, targetTop: target.getBoundingClientRect().top } : null;
    }, targetId);
    expect(geom).not.toBeNull();
    expect(geom!.targetTop).toBeGreaterThanOrEqual(geom!.navBottom - 1);
  }

  // 科技页键盘聚焦与点击高亮
  await openAt(page, '/tech/3', '#tech h1');
  const techNav = page.locator('nav.td-jump');
  const techActive = techNav.locator('[aria-current="location"]');
  await techNav.getByRole('button', { name: '研究', exact: true }).focus();
  await expect(techNav.getByRole('button', { name: '研究', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(techNav.getByRole('button', { name: '作用对象', exact: true })).toBeFocused();
  await techNav.getByRole('button', { name: '作用对象', exact: true }).click();
  await expect(techActive).toHaveText('作用对象');

  // 建筑页窄屏横滑最右切入模拟器/驻军视图：scrollLeft 归位、滚入工作区清高亮、点击概览项回切
  await page.setViewportSize({ width: 390, height: 844 });
  await openAt(page, '/building/82?civ=Franks', '#building h1');
  const bNav = page.locator('nav.bd-jump');
  const scrolledRight = await bNav.evaluate((el) => {
    el.scrollLeft = el.scrollWidth - el.clientWidth;
    el.dispatchEvent(new Event('scroll'));
    return el.scrollLeft;
  });
  expect(scrolledRight).toBeGreaterThan(10);

  await page.getByRole('button', { name: '打开科技模拟器', exact: true }).click();
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'sim');
  await expect.poll(() => bNav.evaluate((el) => el.scrollLeft)).toBe(0);
  await expect(page.locator('#building-sim')).toBeVisible();
  await expect(page.locator('#building-sim').getByText('加载中…')).toHaveCount(0);
  await expect(page.locator('#building-sim .simtab')).toBeVisible();
  await page.locator('#building-workspace').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(bNav.locator('[aria-current="location"]')).toHaveCount(0);

  await page.getByRole('button', { name: '配置驻军预览', exact: true }).click();
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'garrison');
  await expect(page.locator('#building-garrison')).toBeVisible();
  await expect(page.locator('#building-garrison').getByText('加载中…')).toHaveCount(0);
  await expect(page.locator('#building-garrison').getByTestId('garrison-result')).toBeVisible();
  await page.locator('#building-workspace').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(bNav.locator('[aria-current="location"]')).toHaveCount(0);

  await bNav.getByRole('button', { name: '生产', exact: true }).click();
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
  await expect(page.locator('#building-prod')).toBeVisible();
  expect(errors).toEqual([]);
});

test('窄屏双向 38px 渐隐四态与当前章节自动滚入避渐隐区', async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });

  // 1. 无溢出（不挂左右渐隐）
  await openAt(page, '/tech/201', '#tech h1');
  const techNav = page.locator('nav.td-jump');
  await expect.poll(() => techNav.evaluate((el) => el.scrollWidth <= el.clientWidth + 2)).toBe(true);
  await expect(techNav).not.toHaveClass(/has-left-fade/);
  await expect(techNav).not.toHaveClass(/has-right-fade/);

  // 2. 溢出初态（仅右渐隐）与自动滚入可视区避开 38px 渐隐区
  await openAt(page, '/civ/Persians', '#formations');
  const civNav = page.locator('nav.civ-chapters');
  await expect(civNav).toHaveClass(/has-right-fade/);
  await expect(civNav).not.toHaveClass(/has-left-fade/);
  await page.locator('#formations').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(civNav.locator('[aria-current="location"]')).toHaveText('推荐阵容');
  await expect
    .poll(async () =>
      civNav.evaluate((el) => {
        const active = el.querySelector<HTMLElement>('[aria-current="location"]');
        if (!active) return false;
        const leftVis = active.offsetLeft - el.scrollLeft;
        const rightVis = el.clientWidth - (active.offsetLeft + active.offsetWidth - el.scrollLeft);
        return leftVis >= 36 && rightVis >= 36;
      }),
    )
    .toBe(true);

  // 3. 溢出中段（左右双渐隐）
  await openAt(page, '/unit/38', '#unit h1');
  const unitNav = page.locator('nav.ud-jump');
  await unitNav.evaluate((el) => {
    el.scrollLeft = Math.round((el.scrollWidth - el.clientWidth) / 2);
    el.dispatchEvent(new Event('scroll'));
  });
  await expect(unitNav).toHaveClass(/has-left-fade/);
  await expect(unitNav).toHaveClass(/has-right-fade/);

  // 4. 溢出最右（仅左渐隐）
  await openAt(page, '/building/82', '#building h1');
  const bNav = page.locator('nav.bd-jump');
  await bNav.evaluate((el) => {
    el.scrollLeft = el.scrollWidth - el.clientWidth;
    el.dispatchEvent(new Event('scroll'));
  });
  await expect(bNav).toHaveClass(/has-left-fade/);
  await expect(bNav).not.toHaveClass(/has-right-fade/);
  expect(errors).toEqual([]);
});

test('科技页筛选器回归文档流、CivPicker 无遮挡、256 倍默认折叠保 DOM 且 360px 间距宽裕', async ({ page }) => {
  const errors = collectErrors(page);

  await page.setViewportSize({ width: 1280, height: 800 });
  await openAt(page, '/tech/435', '#affects');
  expect(await page.locator('.td-filter').evaluate((el) => getComputedStyle(el).position)).toBe('static');

  await page.locator('#affciv').click();
  const panel = page.locator('.cp-panel');
  await expect(panel).toBeVisible();
  const panelBox = (await panel.boundingBox())!;
  expect(panelBox.y).toBeGreaterThanOrEqual(0);
  expect(panelBox.height).toBeGreaterThan(120);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  // 390 与 360 窄屏首屏直露 #affects 且未展开态 DOM 完整保正文
  for (const [width, height] of [
    [390, 844],
    [360, 760],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const id of [435, 22, 875]) {
      await openAt(page, `/tech/${id}`, '#affects');
      const details = page.locator('details.td-special-details');
      await expect(details).not.toHaveAttribute('open', '');
      const domText = await page.locator('.td-special-body').evaluate((el) => el.textContent ?? '');
      expect(domText).toContain('不推算叠加后的属性、费用或研究时间');
      const affectsBox = (await page.locator('#affects').boundingBox())!;
      expect(affectsBox.y).toBeLessThan(height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }

  // 360px 最长胶囊 408 间谍/叛徒：单行留距、展开显全量与路由切换复原折叠
  await page.setViewportSize({ width: 360, height: 760 });
  await openAt(page, '/tech/408', '#tech h1');
  const rule = page.getByRole('region', { name: '256 倍科技特殊规则' });
  const details408 = rule.locator('details.td-special-details');
  await expect(details408).not.toHaveAttribute('open', '');
  const summaryGap = await rule.locator('summary.td-special-summary').evaluate((el) => {
    const badge = el.querySelector<HTMLElement>('.td-rep-badge')!.getBoundingClientRect();
    const toggle = el.querySelector<HTMLElement>('.td-special-toggle')!.getBoundingClientRect();
    return {
      gap: toggle.left - badge.right,
      badgeHeight: badge.height,
      toggleHeight: toggle.height,
      summaryHeight: el.getBoundingClientRect().height,
    };
  });
  expect(summaryGap.summaryHeight).toBeGreaterThanOrEqual(44);
  expect(summaryGap.badgeHeight).toBeLessThan(36);
  expect(summaryGap.toggleHeight).toBeLessThan(36);
  expect(summaryGap.gap).toBeGreaterThanOrEqual(8);

  await rule.locator('summary.td-special-summary').click();
  await expect(details408).toHaveAttribute('open', '');
  await expect(rule).toContainText('本条的研究规则只指随机地图的「间谍」');
  await expect(rule.getByRole('link', { name: '规则说明' })).toBeVisible();
  await expect(rule.getByRole('link', { name: '数据说明' })).toBeVisible();

  await openAt(page, '/tech/435', '#tech h1');
  await expect(page.locator('details.td-special-details')).not.toHaveAttribute('open', '');
  expect(errors).toEqual([]);
});

test('单位去内部编号、三页页头芯片齐平、桌面热区零劫持、手机 44px 与双主题 Axe 零违规', async ({ page }) => {
  const errors = collectErrors(page);

  await page.setViewportSize({ width: 1280, height: 800 });
  await openAt(page, '/unit/38', '#unit h1');
  await setTheme(page, 'light', '#unit h1');
  await expect(page.locator('#unit .ud-en')).toHaveText('Knight');
  const staticBadge = page.locator('.ud-tags .dlcb.big');
  await expect(staticBadge).toContainText('国王时代 · 1999');
  // #1752：首发标牌静态化，不再是锚点、不参与悬停与触控热区。
  expect(await staticBadge.evaluate((el) => el.tagName)).toBe('SPAN');
  await expect(page.locator('.ud-tags a.dlcb.big')).toHaveCount(0);

  // 验证桌面三页页头芯片统一 32px、宿主 position: relative、::after 44px 且悬停反馈有效
  for (const [hash, ready, tagsSel] of [
    ['/unit/38', '#unit h1', '.ud-tags'],
    ['/building/82', '#building h1', '.bd-tags'],
    ['/tech/875', '#tech h1', '.td-tags'],
  ] as const) {
    await openAt(page, hash, ready);
    const chipAudit = await page.locator(tagsSel).evaluate((container) => {
      const chips = Array.from(container.querySelectorAll<HTMLElement>('.ud-tag, .bd-tag, .td-tag, .tag[data-tech-release], .dlcb.big'));
      const anchors = Array.from(container.querySelectorAll<HTMLElement>('a.ud-tag, a.bd-tag, a.td-tag'));
      return {
        heights: chips.map((el) => Math.round(el.getBoundingClientRect().height)),
        anchors: anchors.map((el) => {
          const host = getComputedStyle(el);
          const after = getComputedStyle(el, '::after');
          return { position: host.position, afterHeight: after.height, afterPos: after.position };
        }),
      };
    });
    expect(chipAudit.heights.length).toBeGreaterThanOrEqual(3);
    for (const h of chipAudit.heights) {
      expect(h).toBeGreaterThanOrEqual(30);
      expect(h).toBeLessThanOrEqual(34);
    }
    for (const anchor of chipAudit.anchors) {
      expect(anchor.position).toBe('relative');
      expect(anchor.afterPos).toBe('absolute');
      expect(anchor.afterHeight).toBe('44px');
    }
  }

  // 验证桌面 ::after 热区不劫持页头卡片空白区域点击，且悬停芯片触发反馈色
  await openAt(page, '/unit/38', '#unit h1');
  // 静态首发标牌悬停无反馈；真实可点建筑芯片保持悬停反馈色。
  const badgeEl = page.locator('.ud-tags .dlcb.big');
  const badgeBg = await badgeEl.evaluate((el) => getComputedStyle(el).backgroundColor);
  await badgeEl.hover();
  expect(await badgeEl.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(badgeBg);
  const anchorChip = page.locator('.ud-tags a.ud-tag').first();
  const bgBefore = await anchorChip.evaluate((el) => getComputedStyle(el).backgroundColor);
  await anchorChip.hover();
  const bgHover = await anchorChip.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bgHover).not.toBe(bgBefore);
  const idCardBox = (await page.locator('.ud-id').boundingBox())!;
  await page.mouse.click(idCardBox.x + idCardBox.width - 12, idCardBox.y + idCardBox.height - 10);
  await expect(page).toHaveURL(/#\/unit\/38$/);

  // 正文 #unit-obtain a.ud-tag 桌面保持 >= 44px
  await page.setViewportSize({ width: 1280, height: 900 });
  await openAt(page, '/unit/93?civ=Mapuche', '#unit-obtain');
  const settlementBox = (await page.locator('#unit-obtain .ud-training-condition a.ud-tag').boundingBox())!;
  expect(settlementBox.width).toBeGreaterThanOrEqual(44);
  expect(settlementBox.height).toBeGreaterThanOrEqual(44);

  // 手机 390px 三页全部页头可点芯片 >= 44px（含 a.td-tag；静态 .dlcb.big 不再是可点芯片、不受 44px 约束）
  await page.setViewportSize({ width: 390, height: 844 });
  // 建筑页头芯片全是静态 span、无锚点，反真空按三页合计：单位兵营链（a.ud-tag）与科技马厩链（a.td-tag）真实存在。
  let totalAnchors = 0;
  for (const [hash, ready, tagsSel] of [
    ['/unit/38', '#unit h1', '.ud-tags'],
    ['/building/82', '#building h1', '.bd-tags'],
    ['/tech/435', '#tech h1', '.td-tags'],
  ] as const) {
    await openAt(page, hash, ready);
    const sizes = await page.locator(tagsSel).evaluate((container) =>
      Array.from(container.querySelectorAll<HTMLElement>('a.ud-tag, a.bd-tag, a.td-tag')).map((el) => {
        const rect = el.getBoundingClientRect();
        return { w: rect.width, h: rect.height };
      }),
    );
    totalAnchors += sizes.length;
    for (const size of sizes) {
      expect(size.w).toBeGreaterThanOrEqual(44);
      expect(size.h).toBeGreaterThanOrEqual(44);
    }
  }
  expect(totalAnchors).toBeGreaterThanOrEqual(2);

  // 双主题 Axe 无障碍与对比度零违规（针对四类页改动面）
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const theme of ['light', 'dark'] as const) {
    for (const [hash, ready, targets] of [
      ['/civ/Franks', 'nav.civ-chapters', ['nav.civ-chapters']],
      ['/unit/38', 'nav.ud-jump', ['.ud-id', 'nav.ud-jump']],
      ['/building/82', 'nav.bd-jump', ['.bd-id', 'nav.bd-jump']],
      ['/tech/435', 'nav.td-jump', ['.td-id', 'nav.td-jump', '.td-special-rule']],
    ] as const) {
      await openAt(page, hash, ready);
      await setTheme(page, theme, ready);
      let builder = new AxeBuilder({ page });
      for (const target of targets) {
        await expect(page.locator(target)).toBeVisible();
        builder = builder.include(target);
      }
      const result = await builder.analyze();
      expect(result.violations, `${theme} ${hash}: ${JSON.stringify(result.violations)}`).toEqual([]);
    }
  }

  expect(errors).toEqual([]);
});
