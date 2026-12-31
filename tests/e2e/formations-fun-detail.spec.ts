/**
 * 趣味阵容详情重排专项 E2E（issue 2698）：
 * 覆盖四宽（1440x980 / 1280x900 / 390x844 / 360x800）x 双主题 Axe WCAG 2.1 AA、
 * 零横溢、数字零折行（含波希米亚 0.7 格）、44x44 热区、马里模拟限制距按钮位置、
 * 10 条路线 173 项科技默认收起/1步展开/切路线重置且不写 URL、10 条 #/duel 链接字节守恒、
 * 四样本超 120 与非法输入恢复/焦点不落顶栏下、46 国空态、合集筛选 10/4/4/2 与常规双轨互链往返。
 */
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectTouchTargets,
  hashParams,
  test,
  type Page,
} from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;
const VIEWPORTS = [
  { width: 1440, height: 980 },
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 800 },
] as const;

const PRD_ROUTES = [
  { civ: 'Malians', id: 'malians-fun-tigui-tc-push', techs: 26, bytes: 710, min: 2, hasTopic: false },
  { civ: 'Koreans', id: 'koreans-fun-fire-lancer-keep', techs: 18, bytes: 699, min: 1, hasTopic: true, topicAge: '4' },
  { civ: 'Saxons', id: 'saxons-fun-retainer-keep', techs: 18, bytes: 699, min: 1, hasTopic: true, topicAge: '4' },
  { civ: 'Sicilians', id: 'sicilians-fun-donjon-serjeant', techs: 19, bytes: 713, min: 1, hasTopic: true, topicAge: '4' },
  { civ: 'Bulgarians', id: 'bulgarians-fun-krepost-konnik', techs: 18, bytes: 570, min: 1, hasTopic: true, topicAge: '3' },
  { civ: 'Georgians', id: 'georgians-fun-church-svan-monaspa', techs: 18, bytes: 653, min: 1, hasTopic: true, topicAge: '4' },
  { civ: 'Teutons', id: 'teutons-fun-crenellations-tk', techs: 16, bytes: 540, min: 1, hasTopic: false },
  { civ: 'Spanish', id: 'spanish-fun-supremacy-villagers', techs: 15, bytes: 661, min: 1, hasTopic: false },
  { civ: 'Bohemians', id: 'bohemians-fun-hussite-fortress', techs: 10, bytes: 426, min: 3, hasTopic: true, topicAge: '4' },
  { civ: 'Byzantines', id: 'byzantines-fun-greek-fire-bbt', techs: 15, bytes: 513, min: 1, hasTopic: false },
] as const;

const LIMIT_LINES = [
  '仅带我方（A 方），进 PK 后另配 B 方。',
  '不含前线施工窗口与战中维修。',
  '随机弹道掷骰时，默认单局使用固定种子，结果可能与多局均值不同。',
  '理论 2D 预览不等同实战胜率或整局收益。',
] as const;

async function expectMinFontSize12(page: Page, scope: string, label: string) {
  const small = await page.locator(`${scope} *`).evaluateAll((els) =>
    els
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const hasDirectText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
        if (!hasDirectText) return false;
        return parseFloat(getComputedStyle(el).fontSize) < 11.99;
      })
      .map((el) => ({ text: (el.textContent ?? '').trim().slice(0, 30), fs: getComputedStyle(el).fontSize })),
  );
  expect(small, label).toEqual([]);
}

async function expectFocusedBelowTopbar(page: Page, label: string) {
  const metrics = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const er = el.getBoundingClientRect();
    const tr = document.querySelector('header.topbar')?.getBoundingClientRect();
    return { top: er.top, bottom: er.bottom, navBottom: tr?.bottom ?? 0, innerH: window.innerHeight };
  });
  expect(metrics, `${label} 有聚焦元素`).not.toBeNull();
  expect(metrics!.top, `${label} 不落在顶栏下`).toBeGreaterThanOrEqual(metrics!.navBottom - 1);
  expect(metrics!.bottom, `${label} 不超出视口底`).toBeLessThanOrEqual(metrics!.innerH + 1);
}

test('马里四宽双主题 Axe 零违例、限制紧邻按钮上方 8px、零横溢、数字零折行与 44px 热区', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const vp of VIEWPORTS) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/formations?civ=Malians&mode=fun&route=malians-fun-tigui-tc-push', {
        ready: '[data-testid="fm-fun-detail-card"]',
        viewport: vp,
        theme,
        waitFonts: true,
      });
      await applyTheme(page, theme);
      const label = `Malians ${vp.width}x${vp.height} ${theme}`;

      const pos = await page.evaluate(() => {
        const rectOf = (sel: string) => {
          const r = document.querySelector(sel)!.getBoundingClientRect();
          return { top: r.top + window.scrollY, bottom: r.bottom + window.scrollY };
        };
        return {
          title: rectOf('[data-testid="fm-fun-detail-title"]'),
          when: rectOf('[data-testid="fm-fun-when"]'),
          weakness: rectOf('[data-testid="fm-fun-weakness"]'),
          limits: rectOf('[data-testid="fm-fun-sim-limits"]'),
          duelBtn: rectOf('[data-testid="fm-fun-duel-link"]'),
          techDetails: rectOf('[data-testid="fm-fun-tech-details"]'),
        };
      });
      expect(pos.when.top, `${label} 何时好玩在标题下方`).toBeGreaterThanOrEqual(pos.title.bottom - 1);
      expect(pos.weakness.top, `${label} 怕什么与应对在标题下方`).toBeGreaterThanOrEqual(pos.title.bottom - 1);
      expect(pos.limits.bottom, `${label} 限制紧邻按钮上方`).toBeLessThanOrEqual(pos.duelBtn.top);
      expect(Math.round(pos.duelBtn.top - pos.limits.bottom), `${label} 限制距按钮约 8px`).toBeGreaterThanOrEqual(6);
      expect(Math.round(pos.duelBtn.top - pos.limits.bottom), `${label} 限制距按钮约 8px`).toBeLessThanOrEqual(12);
      expect(pos.techDetails.top, `${label} 科技在按钮后`).toBeGreaterThanOrEqual(pos.duelBtn.bottom - 1);
      if (vp.width > 900) {
        expect(Math.abs(pos.when.top - pos.weakness.top), `${label} 桌面双列导读齐顶`).toBeLessThanOrEqual(1);
      } else {
        expect(pos.weakness.top, `${label} 窄屏风险在何时好玩下`).toBeGreaterThanOrEqual(pos.when.bottom - 1);
      }
      await expect(page.getByTestId('fm-fun-detail-card')).not.toContainText('模型边界：');
      for (const line of LIMIT_LINES) {
        await expect(page.getByTestId('fm-fun-sim-limits')).toContainText(line);
      }
      await expect(page.getByTestId('fm-fun-duel-link')).toHaveAttribute('aria-describedby', 'fm-fun-sim-limits');
      await expect(page.getByTestId('fm-fun-tech-details')).not.toHaveAttribute('open', '');
      await expect(page.getByTestId('fm-fun-tech-summary')).toContainText('26 项');
      await expect(page.getByTestId('fm-fun-tech-summary')).toContainText('展开');

      await expectNoHorizontalOverflow(page, label);
      await expectNoWrappedNums(page, '[data-testid="fm-fun-detail-card"]', label);
      await expectTouchTargets(page, '[data-testid="fm-fun-detail-card"]', label);
      await expectMinFontSize12(page, '[data-testid="fm-fun-detail-card"]', label);
      await expectAxeClean(page, { include: '[data-testid="formations-page"]', tags: [...AXE_TAGS], label });
    }
  }
});

test('全 10 条趣味路线 173 项科技默认收起、1 步展开、键盘与改人数保开、切路线复位且不写 URL，10 条 #/duel 链逐字节守恒', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  let totalTechs = 0;
  let topicCount = 0;

  await openHash('/formations?mode=fun', { ready: '[data-testid="fm-fun-collection-view"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  for (const r of PRD_ROUTES) {
    await page.goto(`./#/formations?civ=${r.civ}&mode=fun&route=${r.id}`);
    await expect(page.getByTestId('fm-fun-detail-card')).toBeVisible();
    await expect(page.getByTestId('fm-fun-tech-details')).not.toHaveAttribute('open', '');
    await expect(page.getByTestId('fm-fun-tech-summary')).toContainText(`${r.techs} 项`);
    await expect(page.getByTestId('fm-fun-tech-summary')).toContainText('与单位 PK「帝王满科」同源');
    await expect(page.getByTestId('fm-fun-tech-summary')).toContainText('展开');

    const href = (await page.getByTestId('fm-fun-duel-link').getAttribute('href')) ?? '';
    expect(Buffer.byteLength(href, 'utf8'), `${r.civ} duel href bytes`).toBe(r.bytes);
    const params = hashParams(`https://test.local/${href}`);
    expect(params.get('ma'), `${r.civ} ma`).toBeTruthy();
    expect(params.get('mb'), `${r.civ} mb`).toBeNull();
    expect(decodeMixedDuel(params).bPending, `${r.civ} bPending`).toBe(true);

    if (r.hasTopic) {
      topicCount++;
      await expect(page.getByTestId('fm-fun-same-topic-link')).toHaveAttribute('href', new RegExp(`age=${r.topicAge}`));
    } else {
      await expect(page.getByTestId('fm-fun-same-topic-link')).toHaveCount(0);
    }

    const urlBefore = page.url();
    const histBefore = await page.evaluate(() => history.length);
    await page.getByTestId('fm-fun-tech-summary').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('fm-fun-tech-details')).toHaveAttribute('open', '');
    await expect(page.getByTestId('fm-fun-tech-summary')).toBeFocused();
    await expect(page.getByTestId('fm-fun-tech-summary')).toContainText('收起');
    const items = page.locator('[data-testid="fm-fun-tech-list"] li');
    await expect(items).toHaveCount(r.techs);
    await expect(items.first()).toBeVisible();
    expect(page.url(), `${r.civ} 展开不改 URL`).toBe(urlBefore);
    expect(await page.evaluate(() => history.length), `${r.civ} 展开不写历史`).toBe(histBefore);
    totalTechs += await items.count();

    if (r.civ === 'Bohemians') {
      await page.setViewportSize({ width: 360, height: 800 });
      await expectNoWrappedNums(page, '[data-testid="fm-fun-weakness"]', '波希米亚 0.7 格不拆行');
      await expect(page.getByTestId('fm-fun-weakness')).toContainText('0.7 格');
      await expect(page.getByTestId('fm-fun-chem-note')).toBeVisible();
      await page.getByTestId('fm-fun-inc').click();
      await expect(page.getByTestId('fm-fun-tech-details')).toHaveAttribute('open', '');
      await expectNoHorizontalOverflow(page, 'Bohemians 360px 展开科技无横溢');
      await page.setViewportSize({ width: 1280, height: 900 });
    }
  }
  expect(totalTechs).toBe(173);
  expect(topicCount).toBe(6);

  // 键盘 Space 收起并切路线确认自动重置
  await page.getByTestId('fm-fun-tech-summary').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('fm-fun-tech-details')).not.toHaveAttribute('open', '');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('fm-fun-tech-details')).toHaveAttribute('open', '');
  await page.goto('./#/formations?civ=Malians&mode=fun&route=malians-fun-tigui-tc-push');
  await expect(page.getByTestId('fm-fun-tech-details')).not.toHaveAttribute('open', '');
});

test('四样本超 120 实体双分支、非法草稿分层报错与恢复/Esc 焦点不落顶栏下', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const cases = [
    { civ: 'Malians', id: 'malians-fun-tigui-tc-push', n: '115', total: '126 / 120', after: '≤109 名', min: 2, hasBld: true, scaledRows: [{ uid: '330', qty: '48' }, { uid: '1015', qty: '61' }] },
    { civ: 'Koreans', id: 'koreans-fun-fire-lancer-keep', n: '115', total: '127 / 120', after: '≤108 名', min: 1, hasBld: true, scaledRows: [{ uid: '1903', qty: '108' }] },
    { civ: 'Georgians', id: 'georgians-fun-church-svan-monaspa', n: '120', total: '122 / 120', after: '≤118 名', min: 1, hasBld: true, scaledRows: [{ uid: '1805', qty: '118' }] },
    { civ: 'Bohemians', id: 'bohemians-fun-hussite-fortress', n: '200', total: '200 / 120', after: '≤120 看 2D', min: 3, hasBld: false, scaledRows: [{ uid: '359', qty: '88' }, { uid: '1706', qty: '25' }, { uid: '1709', qty: '7' }] },
  ] as const;

  for (const c of cases) {
    await openHash(`/formations?civ=${c.civ}&mode=fun&route=${c.id}`, {
      ready: '[data-testid="fm-fun-count-input"]',
      viewport: { width: 390, height: 844 },
      theme: c.civ === 'Koreans' || c.civ === 'Georgians' ? 'dark' : 'light',
    });
    const input = page.getByTestId('fm-fun-count-input');
    for (const bad of ['', '0', 'abc', '-5']) {
      await input.fill(bad);
      await expect(page.getByRole('alert')).toHaveCount(1);
      await expect(page.getByTestId('fm-fun-count-error')).toContainText(`请输入 ${c.min} 至 200 的整数。`);
      await expect(page.getByTestId('fm-fun-duel-link')).toBeDisabled();
      await expect(page.getByTestId('fm-fun-duel-link')).not.toHaveAttribute('href');
    }
    await page.getByTestId('fm-fun-reset-count').click();
    await expect(page.getByTestId('fm-fun-count-error')).toHaveCount(0);
    await expect(input).toBeFocused();
    await expectFocusedBelowTopbar(page, `${c.civ} 恢复推荐规模`);

    await input.fill('201');
    await expect(page.getByTestId('fm-fun-count-error')).toBeVisible();
    await expect(page.getByTestId('fm-fun-duel-analytic-link')).toHaveCount(0);
    await page.getByTestId('fm-fun-reset-count').click();

    await input.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(c.n, { delay: 60 });
    await expect(input).toHaveValue(c.n);
    await expect(input).toBeFocused();
    await expect(page.getByTestId('fm-fun-entity-readout')).toContainText(c.total);
    await expect(page.getByTestId('fm-fun-sim-limits')).toBeVisible();
    await expect(page.getByTestId('fm-fun-over-cap-warn')).toBeVisible();
    if (c.hasBld) await expect(page.getByTestId('fm-fun-over-cap-warn')).toContainText('快速解析不模拟建筑');
    else await expect(page.getByTestId('fm-fun-over-cap-warn')).not.toContainText('快速解析不模拟建筑');
    await expect(page.getByTestId('fm-fun-scale-preview-btn')).toContainText(c.after);

    const limitsBottom = await page.getByTestId('fm-fun-sim-limits').evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
    const warnTop = await page.getByTestId('fm-fun-over-cap-warn').evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    expect(warnTop, `${c.civ} 强警示位于模拟限制之后`).toBeGreaterThanOrEqual(limitsBottom - 1);

    await page.getByTestId('fm-fun-scale-preview-btn').click();
    await expect(page.getByTestId('fm-fun-scale-preview-panel')).toBeVisible();
    if (c.civ === 'Bohemians') {
      await expect(page.getByTestId('fm-fun-scale-row-359')).toContainText('当前 147 名，缩至 88 名');
      await expect(page.getByTestId('fm-fun-scale-row-1706')).toContainText('当前 41 名，缩至 25 名');
      await expect(page.getByTestId('fm-fun-scale-row-1709')).toContainText('当前 12 名，缩至 7 名');
    }
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('fm-fun-scale-preview-panel')).toHaveCount(0);
    await expect(page.getByTestId('fm-fun-scale-preview-btn')).toBeFocused();
    await expectFocusedBelowTopbar(page, `${c.civ} Esc 关闭预览回焦`);

    await page.getByTestId('fm-fun-scale-preview-btn').click();
    await page.getByTestId('fm-fun-scale-cancel').click();
    await expect(page.getByTestId('fm-fun-scale-preview-btn')).toBeFocused();
    await expectFocusedBelowTopbar(page, `${c.civ} 取消预览回焦`);

    await page.getByTestId('fm-fun-scale-preview-btn').click();
    await page.getByTestId('fm-fun-scale-confirm').click();
    await expect(page).toHaveURL(/#\/duel\?.*m=mix/);
    const scaledParams = hashParams(page);
    expect(scaledParams.get('mb'), `${c.civ} 缩编进 PK 不带 mb`).toBeNull();
    expect(decodeMixedDuel(scaledParams).input.a.rows, `${c.civ} 缩编进 PK rows`).toEqual([...c.scaledRows]);
    await page.goBack();
    await expect(page.getByTestId('fm-fun-detail-card')).toBeVisible();
    await expectNoHorizontalOverflow(page, `${c.civ} 390px 超限态`);
  }

  // 360px 步进器单行且全部控件 >= 44x44
  await openHash('/formations?civ=Malians&mode=fun&route=malians-fun-tigui-tc-push', {
    ready: '[data-testid="fm-fun-count-input"]',
    viewport: { width: 360, height: 800 },
    theme: 'light',
  });
  const stepperTops = await page.locator('.fm-fun-stepper > *').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(Math.max(...stepperTops) - Math.min(...stepperTops), '360px 步进器与恢复按钮同排').toBeLessThanOrEqual(2);
  await expectTouchTargets(page, '.fm-fun-stepper', '360px 步进器热区');
});

test('合集筛选 10/4/4/2 返回恢复焦点、未收录空态与法兰克双轨往返零回归', async ({ page, openHash }) => {
  await openHash('/formations?mode=fun', { ready: '[data-testid="fm-fun-collection-view"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const cards = page.locator('[data-testid^="fm-fun-card-"]');
  await expect(cards).toHaveCount(10);
  await page.getByTestId('fm-fun-filter-tower-push').click();
  await expect(cards).toHaveCount(4);
  await page.getByTestId('fm-fun-filter-fort-tc-push').click();
  await expect(cards).toHaveCount(4);
  await page.getByTestId('fm-fun-filter-mobile-quirk').click();
  await expect(cards).toHaveCount(2);
  const bhCard = page.getByTestId('fm-fun-card-bohemians-fun-hussite-fortress');
  await bhCard.click();
  await expect(page.getByTestId('fm-fun-detail-title')).toBeFocused();
  await page.goBack();
  await expect(bhCard).toBeFocused();

  // 未收录空态保留常规入口及 10 套合集
  await openHash('/formations?civ=Franks&mode=fun', { ready: '[data-testid="fm-fun-uncollected-empty"]' });
  await expect(page.getByTestId('fm-fun-go-standard')).toBeVisible();
  await expect(cards).toHaveCount(10);
  await page.getByTestId('fm-fun-go-standard').click();
  await expect(page.getByTestId('formations-result')).toBeVisible();
  // 展开常规稳态供给面板零回归（issue 2698）
  await expect(page.getByTestId('fm-steady-supply-toggle')).toBeVisible();
  await page.getByTestId('fm-steady-supply-toggle').click();
  await expect(page.getByTestId('fm-steady-supply-toggle')).toHaveAttribute('aria-expanded', 'true');
  await page.goBack();
  await expect(page.getByTestId('fm-fun-uncollected-empty')).toBeVisible();

  // 保加利亚城堡时代同题常规互链往返
  await openHash('/formations?civ=Bulgarians&mode=fun&route=bulgarians-fun-krepost-konnik', { ready: '[data-testid="fm-fun-same-topic-link"]' });
  await expect(page.getByTestId('fm-fun-same-topic-link')).toHaveAttribute('href', /age=3.*bulgarians-krepost-konnik/);
  await page.getByTestId('fm-fun-same-topic-link').click();
  await expect(page).toHaveURL(/age=3&route=bulgarians-krepost-konnik/);
  await page.goBack();
  await expect(page.getByTestId('fm-fun-detail-card')).toBeVisible();
});

test('趣味合集本页隐藏同名自链接、保留筛选与跨文明入口（issue 2744）', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const cards = page.locator('[data-testid^="fm-fun-card-"]');

  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `fun-collection ${vp.width}x${vp.height} ${theme}`;
      await openHash('/formations?mode=fun', {
        ready: '[data-testid="fm-fun-collection-view"]',
        viewport: vp,
        theme,
      });
      await applyTheme(page, theme);

      await expect(page.getByTestId('fm-fun-collection-entry')).toHaveCount(0);
      await expect(page.getByTestId('fm-mode-standard')).toBeVisible();
      await expect(page.getByTestId('fm-mode-fun')).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('#fm-fun-collection-title')).toHaveText('趣味玩法合集（10 国）');
      await expect(cards).toHaveCount(10);

      const layout = await page.evaluate(() => {
        const bar = document.querySelector('[data-testid="fm-mode-bar"]')!;
        const links = bar.querySelector('.fm-mode-links')!;
        const barCs = getComputedStyle(bar);
        const barRect = bar.getBoundingClientRect();
        const linksRect = links.getBoundingClientRect();
        return {
          linkCount: bar.querySelectorAll('a').length,
          leftGap: Math.abs(linksRect.left - (barRect.left + parseFloat(barCs.paddingLeft))),
        };
      });
      expect(layout.linkCount, `${label} 模式条仅保留双轨链接`).toBe(2);
      expect(layout.leftGap, `${label} 双轨左对齐无占位`).toBeLessThanOrEqual(1);
      await expectNoHorizontalOverflow(page, label);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', label);
      await expectTouchTargets(page, '[data-testid="fm-mode-bar"]', label);

      // 合法筛选态仍隐藏自链接，点「全部（10）」恢复
      await page.getByTestId('fm-fun-filter-tower-push').click();
      await expect(page).toHaveURL(/funCategory=tower-push/);
      await expect(page.getByTestId('fm-fun-collection-entry')).toHaveCount(0);
      await expect(cards).toHaveCount(4);
      await page.getByTestId('fm-fun-filter-all').click();
      await expect(page.getByTestId('fm-fun-collection-entry')).toHaveCount(0);
      await expect(cards).toHaveCount(10);

      // 非法筛选态同样隐藏自链接并显示全部
      await page.goto('./#/formations?mode=fun&funCategory=invalid');
      await expect(page.getByTestId('fm-fun-filter-invalid')).toBeVisible();
      await expect(page.getByTestId('fm-fun-collection-entry')).toHaveCount(0);
      await expect(cards).toHaveCount(10);

      // 双轨切换回到常规页，恢复跨文明合集入口并可点击返回纯净合集
      await page.getByTestId('fm-mode-standard').click();
      await expect(page.getByTestId('fm-fun-collection-entry')).toBeVisible();
      await expect(page.getByTestId('fm-mode-standard')).toHaveAttribute('aria-current', 'page');

      // 常规页、未收录空态、单文明详情页均保留入口并可跳至纯净合集页
      for (const route of [
        { hash: '/formations', ready: '[data-testid="fm-fun-collection-entry"]' },
        { hash: '/formations?civ=Franks', ready: '[data-testid="formations-result"]' },
        { hash: '/formations?civ=Franks&mode=fun', ready: '[data-testid="fm-fun-uncollected-empty"]' },
        { hash: '/formations?civ=Franks&mode=fun&funCategory=tower-push', ready: '[data-testid="fm-fun-uncollected-empty"]' },
        { hash: '/formations?civ=Koreans&mode=fun', ready: '[data-testid="fm-fun-detail-card"]' },
        { hash: '/formations?civ=Koreans&mode=fun&route=nonsense', ready: '[data-testid="formations-invalid-route"]' },
      ] as const) {
        await page.goto(`./#${route.hash}`);
        await expect(page.locator(route.ready), `${label} ${route.hash}`).toBeVisible();
        const entry = page.getByTestId('fm-fun-collection-entry');
        await expect(entry, `${label} ${route.hash} 保留入口`).toBeVisible();
        await entry.click();
        await expect(page.getByTestId('fm-fun-collection-view'), `${label} ${route.hash} 返回合集`).toBeVisible();
        await expect.poll(() => new URL(page.url()).hash).toBe('#/formations?mode=fun');
        await expect(page.getByTestId('fm-fun-collection-entry')).toHaveCount(0);
      }
    }
  }

  // 非法模式不渲染模式条，保留独立恢复入口
  await openHash('/formations?mode=invalid', { ready: '[data-testid="formations-invalid-mode"]' });
  await expect(page.getByTestId('fm-mode-bar')).toHaveCount(0);
  await expect(page.getByTestId('fm-recover-fun')).toBeVisible();
  await page.getByTestId('fm-recover-fun').click();
  await expect(page.getByTestId('fm-fun-collection-view')).toBeVisible();
  await expect(page.getByTestId('fm-fun-collection-entry')).toHaveCount(0);
});
