import { expect, expectNoHorizontalOverflow, test, wrappedNums, type Theme } from './fixtures';
import type { Locator, Page } from '@playwright/test';

/**
 * 原生折叠提示、键盘交互、触控命中、对比度与 7 处条件/弹窗态定向回归。
 * 覆盖 5 类代表形态（纯标题、计数同行、前缀图标、默认展开、紧凑行内）在
 * 1280 / 390 / 360 宽及浅深双主题下的真实表现。
 */

async function parseTransformAngleDeg(el: Locator): Promise<number> {
  return el.evaluate((node) => {
    const t = getComputedStyle(node).transform;
    if (!t || t === 'none') return 0;
    const m = /^matrix\(([^)]+)\)$/.exec(t);
    if (!m) return 0;
    const parts = m[1]!.split(',').map((s) => parseFloat(s.trim()));
    const deg = (Math.atan2(parts[1] ?? 0, parts[0] ?? 1) * 180) / Math.PI;
    return Math.round(((deg % 360) + 360) % 360);
  });
}

async function contrastRatioOnPage(page: Page, el: Locator): Promise<number> {
  return el.evaluate((node) => {
    const parseRgba = (raw: string): [number, number, number, number] => {
      const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i);
      if (!m) return [0, 0, 0, 1];
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    };
    const composite = (fg: [number, number, number, number], bg: [number, number, number]): [number, number, number] => {
      const a = fg[3];
      return [
        Math.round(fg[0] * a + bg[0] * (1 - a)),
        Math.round(fg[1] * a + bg[1] * (1 - a)),
        Math.round(fg[2] * a + bg[2] * (1 - a)),
      ];
    };
    const lum = ([r, g, b]: [number, number, number]): number => {
      const chan = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
    };
    const fg = parseRgba(getComputedStyle(node).color);
    let bg: [number, number, number] = [255, 255, 255];
    const chain: Element[] = [];
    let cur: Element | null = node;
    while (cur) {
      chain.unshift(cur);
      cur = cur.parentElement;
    }
    for (const anc of chain) {
      const c = parseRgba(getComputedStyle(anc).backgroundColor);
      if (c[3] > 0) bg = composite(c, bg);
    }
    const l1 = lum(composite(fg, bg));
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
}

async function assertDisclosureHealthy(
  page: Page,
  details: Locator,
  opts: { initialOpen: boolean; label: string; checkContrast?: boolean; checkKeyboard?: boolean },
): Promise<void> {
  await expect(details, `${opts.label} mounted`).toHaveCount(1);
  const summary = details.locator('> summary');
  await expect(summary, `${opts.label} summary visible`).toBeVisible();
  await expect(summary, `${opts.label} must not set aria-expanded`).not.toHaveAttribute('aria-expanded');

  const chevrons = summary.locator('.ds-disclosure-chevron');
  await expect(chevrons, `${opts.label} single chevron`).toHaveCount(1);
  await expect(chevrons.first()).toBeVisible();
  await expect(chevrons.first()).toHaveAttribute('aria-hidden', 'true');

  const box = await summary.boundingBox();
  expect(box, `${opts.label} summary bounding box`).not.toBeNull();
  expect(box!.width, `${opts.label} min width 44px`).toBeGreaterThanOrEqual(44);
  expect(box!.height, `${opts.label} min height 44px`).toBeGreaterThanOrEqual(44);

  const markerInfo = await summary.evaluate((el) => ({
    listStyleType: getComputedStyle(el).listStyleType,
    markerContent: getComputedStyle(el, '::marker').content,
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(markerInfo.listStyleType, `${opts.label} list-style cleared`).toBe('none');
  expect(['""', 'none'], `${opts.label} marker cleared`).toContain(markerInfo.markerContent);
  expect(markerInfo.scrollWidth, `${opts.label} summary no horizontal overflow`).toBeLessThanOrEqual(markerInfo.clientWidth + 1);

  if (opts.initialOpen) {
    await expect(details, `${opts.label} initially open`).toHaveAttribute('open', '');
  } else {
    await expect(details, `${opts.label} initially closed`).not.toHaveAttribute('open');
  }

  if (opts.checkContrast) {
    const ratio = await contrastRatioOnPage(page, chevrons.first());
    expect(ratio, `${opts.label} chevron contrast >= 3:1`).toBeGreaterThanOrEqual(3);
  }

  if (opts.checkKeyboard) {
    await summary.focus();
    await expect(summary).toBeFocused();
    await page.keyboard.press('Enter');
    if (opts.initialOpen) await expect(details).not.toHaveAttribute('open');
    else await expect(details).toHaveAttribute('open', '');
    await expect.poll(() => parseTransformAngleDeg(chevrons.first()), { message: `${opts.label} toggled angle` }).toBe(opts.initialOpen ? 0 : 180);

    await page.keyboard.press('Space');
    if (opts.initialOpen) await expect(details).toHaveAttribute('open', '');
    else await expect(details).not.toHaveAttribute('open');
    await expect.poll(() => parseTransformAngleDeg(chevrons.first()), { message: `${opts.label} restored angle` }).toBe(opts.initialOpen ? 180 : 0);
    await expect(summary).not.toHaveAttribute('aria-expanded');
  }
}

test('工具页脚 5 处、默认展开 2 处与三目录速览：双主题与 1280/390/360 断言', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const enableSupplyLedger = async () => {
    const toggle = page.locator('#production-supply-toggle');
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    const cb = page.locator('#production-supply-body .supply-master-row input[type="checkbox"]');
    await expect(cb).toBeVisible();
    if (!(await cb.isChecked())) await cb.check();
    await expect(page.getByTestId('production-supply-ledger')).toBeVisible();
  };
  const cases: readonly {
    path: string;
    ready: string;
    selector: string;
    initialOpen: boolean;
    textCheck: RegExp;
    isToolFooter?: boolean;
    setup?: () => Promise<void>;
  }[] = [
    { path: '/siege', ready: '[data-testid="siege-page"]', selector: 'details.siege-model-details', initialOpen: false, textCheck: /村民维修/, isToolFooter: true },
    { path: '/garrison-healing', ready: '[data-testid="garrison-healing-page"]', selector: 'details.healing-model-details', initialOpen: false, textCheck: /僧侣主动治疗/, isToolFooter: true },
    { path: '/production', ready: '[data-testid="production-page"]', selector: 'details.production-methodology', initialOpen: false, textCheck: /农田补种/, isToolFooter: true },
    { path: '/market', ready: '.market-page', selector: 'details.market-method', initialOpen: false, textCheck: /四舍五入/, isToolFooter: true },
    { path: '/relic-income', ready: '[data-testid="relic-income-page"] .tool-foot', selector: '.tool-foot-notes > details.ds-disclosure', initialOpen: false, textCheck: /修道院工作速度/, isToolFooter: true },
    { path: '/production', ready: '[data-testid="production-page"]', setup: enableSupplyLedger, selector: 'details.supply-ledger-details', initialOpen: true, textCheck: /供给总人口/ },
    { path: '/building/82', ready: '#building h1', selector: 'details.bd-repair-source-details', initialOpen: false, textCheck: /外部参考/ },
    { path: '/building/109', ready: '#building h1', selector: 'details.bd-repair-source-details', initialOpen: false, textCheck: /团队加成/ },
  ];

  for (const theme of ['light', 'dark'] as const satisfies readonly Theme[]) {
    for (const width of [1280, 390, 360] as const) {
      await page.setViewportSize({ width, height: 900 });
      for (const c of cases) {
        await openHash(c.path, { ready: c.ready, theme, waitFonts: true });
        if (c.setup) await c.setup();
        await expectNoHorizontalOverflow(page, `${c.path} ${width} ${theme}`);
        const details = page.locator(c.selector).first();
        await assertDisclosureHealthy(page, details, {
          initialOpen: c.initialOpen,
          label: `${c.path} ${c.selector} ${width} ${theme}`,
          checkContrast: true,
          checkKeyboard: width === 1280 || (width === 360 && theme === 'light'),
        });
        if (c.isToolFooter) {
          const metrics = await details.evaluate((el) => {
            const foot = el.closest('.tool-foot-notes') ?? el.parentElement!;
            const sum = el.querySelector(':scope > summary')!;
            const chev = sum.querySelector('.ds-disclosure-chevron')!;
            const fr = foot.getBoundingClientRect();
            const sr = sum.getBoundingClientRect();
            const cr = chev.getBoundingClientRect();
            return {
              rightGap: Math.abs(fr.right - cr.right),
              widthGap: Math.abs(fr.width - sr.width),
            };
          });
          expect(metrics.rightGap, `${c.path} ${width} ${theme} chevron flush right`).toBeLessThanOrEqual(2);
          expect(metrics.widthGap, `${c.path} ${width} ${theme} summary full width`).toBeLessThanOrEqual(2);
        }
        if (!c.initialOpen && width === 1280 && theme === 'light') {
          const urlBefore = page.url();
          const summary = details.locator('> summary');
          if (c.isToolFooter) {
            await summary.scrollIntoViewIfNeeded();
            const sb = (await summary.boundingBox())!;
            await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2);
            await expect(details, `${c.path} mid-row click opens`).toHaveAttribute('open', '');
            const pWidth = await details.locator('p').first().evaluate((p) => p.getBoundingClientRect().width);
            const sWidth = sb.width;
            expect(pWidth, `${c.path} expanded prose stays constrained near 80ch`).toBeLessThan(sWidth - 100);
          } else {
            await summary.click();
          }
          await expect(details).toContainText(c.textCheck);
          expect(page.url()).toBe(urlBefore);
          await summary.click();
          await expect(details).not.toHaveAttribute('open');
        }
      }
    }
  }
});

test('工具页脚折叠开合保留当前输入与计算结果', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHash('/relic-income', { ready: '[data-testid="relic-income-page"] .tool-foot', waitFonts: true });
  await page.locator('#relic-count').fill('5');
  const rateBefore = await page.getByTestId('relic-rate-Gold').textContent();
  const urlBefore = page.url();
  const details = page.locator('.tool-foot-notes > details.ds-disclosure').first();
  const summary = details.locator('> summary');
  await summary.scrollIntoViewIfNeeded();
  const sb = (await summary.boundingBox())!;
  await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await expect(details).toHaveAttribute('open', '');
  await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await expect(details).not.toHaveAttribute('open');
  expect(page.url()).toBe(urlBefore);
  await expect(page.locator('#relic-count')).toHaveValue('5');
  expect(await page.getByTestId('relic-rate-Gold').textContent()).toBe(rateBefore);
});

test('三目录速览（单位 / 建筑 / 科技）可用文明折叠计数同行不折行且可就地展开', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  const catalogs = [
    { path: '/units', ready: '#ugrid .unit-row', row: '#ugrid .unit-row' },
    { path: '/buildings', ready: '#bgrid .card', row: '#bgrid .card' },
    { path: '/techs', ready: '#tgrid .tech-row', row: '#tgrid .tech-row' },
  ];
  for (const width of [1280, 390, 360] as const) {
    await page.setViewportSize({ width, height: 900 });
    for (const cat of catalogs) {
      await openHash(cat.path, { ready: cat.ready, waitFonts: true });
      if (width < 900) {
        await page.locator(cat.row).first().click();
      }
      const details = page.locator('details.ec-civ-disclosure:visible').first();
      await assertDisclosureHealthy(page, details, {
        initialOpen: false,
        label: `${cat.path} ec-civ-disclosure ${width}`,
        checkContrast: width === 360,
        checkKeyboard: width === 1280 || width === 360,
      });
      expect(await wrappedNums(page, 'details.ec-civ-disclosure:visible')).toEqual([]);
      await expectNoHorizontalOverflow(page, `${cat.path} overflow ${width}`);
    }
  }
});

test('沙盘稳态卡 A13 各项全额覆盖与 A14 模型说明（前缀图标与标题紧邻不拉散）', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await openHash('/sandbox', { ready: '#builds [data-testid="sbx-reading-tabs"]', waitFonts: true });
  await page.getByTestId('sbx-edit-config-btn').click();
  await expect(page.locator('#builds .cbo-layout')).toBeVisible();
  const summaryToggle = page.locator('[data-testid="cbo-inline-summary-open"], [data-testid="cbo-mobile-summary-open"]').first();
  if (await summaryToggle.isVisible()) await summaryToggle.click();
  const fullCover = page.locator('details.cbo-full-cover:visible').first();
  const modelNotes = page.locator('details.cbo-model-notes:visible').first();
  await assertDisclosureHealthy(page, fullCover, { initialOpen: false, label: 'A13 cbo-full-cover 360', checkContrast: true, checkKeyboard: true });
  await assertDisclosureHealthy(page, modelNotes, { initialOpen: false, label: 'A14 cbo-model-notes 360', checkContrast: true, checkKeyboard: true });

  const gapOk = await modelNotes.locator('> summary').evaluate((s) => {
    const icon = s.querySelector('.ds-disclosure-lead > .ic');
    const text = s.querySelector('.ds-disclosure-lead > span');
    const chev = s.querySelector('.ds-disclosure-chevron');
    if (!icon || !text || !chev) return false;
    const ir = icon.getBoundingClientRect();
    const tr = text.getBoundingClientRect();
    const cr = chev.getBoundingClientRect();
    return tr.left - ir.right <= 8 && cr.left >= tr.right - 1;
  });
  expect(gapOk, 'A14 info icon stays adjacent to title with chevron at right end').toBe(true);
  await expectNoHorizontalOverflow(page, 'sandbox 360 steady state');
});

test('prefers-reduced-motion: reduce 下共享箭头无活动过渡且终态方向正确', async ({ page, openHash }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openHash('/siege', { ready: '[data-testid="siege-page"]' });
  const details = page.locator('details.siege-model-details');
  const chev = details.locator('> summary .ds-disclosure-chevron');
  const dur = await chev.evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(dur, `reduced motion transition-duration=${dur}`).toBe('0s');
  await details.locator('> summary').click();
  await expect(details).toHaveAttribute('open', '');
  await expect.poll(() => parseTransformAngleDeg(chev)).toBe(180);
});

test('条件态 A08（单位 PK 费用说明）及无 notes 对照', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHash('/duel', { ready: '#duel-res .duel-win' });
  await expect(page.locator('details.pk-cost-more')).toHaveCount(0);

  await openHash('/duel?a=24.Persians.4.f&b=359.Japanese.4.f&m=1', { ready: '#duel-res .duel-win', waitFonts: true });
  const costMore = page.locator('details.pk-cost-more').first();
  await assertDisclosureHealthy(page, costMore, { initialOpen: false, label: 'A08 pk-cost-more', checkContrast: true, checkKeyboard: true });
  await costMore.locator('> summary').click();
  await expect(costMore).toContainText(/研究费用|每名/);
});

test('条件态 A10（建筑满科移除科技）与 A11（驻军阈值表双分支）', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHash('/building/82?civ=Franks&age=3&profile=custom&techs=202,203', { ready: '[data-t="removed-techs-notice"]', waitFonts: true });
  const removed = page.locator('details.bd-removed-techs');
  await assertDisclosureHealthy(page, removed, { initialOpen: false, label: 'A10 bd-removed-techs', checkContrast: true, checkKeyboard: true });
  const listCount = await removed.locator('ul > li').count();
  await expect(removed.locator('> summary')).toContainText(`（${listCount} 项）`);

  await openHash('/building/109?tab=garrison&civ=Franks&age=4', { ready: '.garrison-thresholds', waitFonts: true });
  const thresh = page.locator('details.garrison-thresholds');
  await assertDisclosureHealthy(page, thresh, { initialOpen: false, label: 'A11 garrison-thresholds villager', checkContrast: true, checkKeyboard: true });
  await expect(thresh.locator('> summary')).toContainText('查看人数阈值表');

  // 切换到非单一村民单位分支（通过 UnitOptionPicker 搜索步弓手）
  const unitPickerBtn = page.locator('#garrison-unit-0');
  await expect(unitPickerBtn).toBeVisible();
  await unitPickerBtn.click();
  const searchInput = page.locator('input[placeholder*="搜索驻军单位"]').first();
  if (await searchInput.isVisible()) {
    await searchInput.fill('步弓手');
    const option = page.getByRole('option', { name: /步弓手/ }).first();
    await expect(option).toBeVisible();
    await option.click();
    await expect(thresh.locator('> summary')).toContainText('查看单一单位数量阈值表');
  }
});

test('条件态 A12（游牧录像依据）及非游牧对照', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 360, height: 844 });
  await openHash('/sandbox', { ready: '#builds [data-testid="sbx-reading-tabs"]' });
  await expect(page.locator('details.sbx-nomad-ref')).toHaveCount(0);

  await openHash('/sandbox?map=nomad', { ready: '#builds .cbo-layout', waitFonts: true });
  const genBtn = page.locator('[data-testid="cbo-mobile-generate"]:visible, [data-testid="cbo-generate"]:visible').first();
  await expect(genBtn).toBeEnabled({ timeout: 15_000 });
  await genBtn.click();
  const nomadRef = page.locator('details.sbx-nomad-ref');
  await expect(nomadRef).toBeVisible({ timeout: 20_000 });
  await assertDisclosureHealthy(page, nomadRef, { initialOpen: false, label: 'A12 sbx-nomad-ref 360', checkContrast: true, checkKeyboard: true });
  await expectNoHorizontalOverflow(page, 'sandbox nomad 360');
});

test('条件态 A15（盈亏平衡溢出档位）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHash('/duel?a=359.Byzantines.4.f.&b=569.Franks.4.f.&m=n&na=10&nb=10&el=b&be=1', { ready: '#duel-res', waitFonts: true });
  const probeBtn = page.locator('[data-t="be-probe-start"]');
  await expect(probeBtn).toBeVisible({ timeout: 30_000 });
  await probeBtn.click();
  const beMore = page.locator('details.be-more');
  await expect(beMore).toBeVisible({ timeout: 30_000 });
  await assertDisclosureHealthy(page, beMore, { initialOpen: false, label: 'A15 be-more', checkContrast: true, checkKeyboard: true });
});

test('弹窗态 A17（单位战力样本弹窗）与 Esc 回焦', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHash('/unit/4', { ready: '#unit h1', waitFonts: true });
  const trigger = page.locator('button', { hasText: '裸 DPS' }).first();
  await expect(trigger).toBeVisible();
  await trigger.click();
  const row = page.locator('details.ud-modal-subject').first();
  await expect(row).toBeVisible();
  await assertDisclosureHealthy(page, row, { initialOpen: false, label: 'A17 ud-modal-subject', checkContrast: true, checkKeyboard: true });
  await page.keyboard.press('Escape');
  await expect(page.locator('details.ud-modal-subject')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('嵌套弹窗态 A18（不列颠射程作用与依据）外层展开不误转内层箭头且 Esc 回焦', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHash('/civ/Britons', { ready: '#detail h1', waitFonts: true });
  const trigger = page.locator('button[aria-label^="作用与依据："]').filter({ hasText: /射程/ }).first();
  const fallbackTrigger = page.locator('button[aria-label*="射程"]').first();
  const btn = (await trigger.count()) > 0 ? trigger : fallbackTrigger;
  await expect(btn).toBeVisible();
  await btn.click();

  const dialog = page.locator('dialog.civ-bonus-dialog');
  await expect(dialog).toBeVisible();
  const outer = dialog.locator('details.datfx').first();
  await expect(outer).toBeVisible();
  if ((await outer.getAttribute('open')) === null) await outer.locator('> summary').click();
  await expect(outer).toHaveAttribute('open', '');

  const inner = dialog.locator('details.bonus-raw-more-targets').first();
  await expect(inner).toBeVisible();
  await expect(inner).not.toHaveAttribute('open');
  expect(await parseTransformAngleDeg(inner.locator('> summary .ds-disclosure-chevron'))).toBe(0);
  await assertDisclosureHealthy(page, inner, { initialOpen: false, label: 'A18 bonus-raw-more-targets', checkContrast: true, checkKeyboard: true });

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(btn).toBeFocused();
});

test('相邻 B / C 类既有折叠入口无重复标识回归', async ({ page, openHash }) => {
  await openHash('/market', { ready: '.market-page' });
  const footerSummary = page.locator('footer.editorial-footer .footer-sources summary').first();
  await expect(footerSummary.locator('.ds-disclosure-chevron')).toHaveCount(0);
  expect(await footerSummary.evaluate((el) => getComputedStyle(el).display)).toBe('list-item');

  const preFeeSummary = page.locator('main summary', { hasText: '手续费前基价' }).first();
  if (await preFeeSummary.count()) {
    await expect(preFeeSummary.locator('.ds-disclosure-chevron')).toHaveCount(0);
    expect(await preFeeSummary.evaluate((el) => getComputedStyle(el).display)).toBe('list-item');
  }
});
