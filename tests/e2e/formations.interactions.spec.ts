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
import {
  expectGoldSliderState,
  expectSingleSideMixDuelHref,
  openLineupModalAndSelect,
  openProductionViaConfirm,
  queryFromHref,
  selectGoldTier,
} from './helpers/formationUi';

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;
const ARMENIAN_ROUTE = 'armenians-composite-bowman-infantry';
const BRITONS_IMPERIAL = 'britons-imperial-arbalester-halberdier';

async function expectContinuationSingleLine(page: Page, expectedItems: readonly string[], label: string) {
  const items = await page.getByTestId('formation-upgrade-continuation').evaluate((note) =>
    [...note.querySelectorAll<HTMLElement>('.num.nw')].map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      const lines: { top: number; bottom: number }[] = [];
      for (const r of rects) {
        if (!lines.some((l) => r.top < l.bottom - 2 && r.bottom > l.top + 2)) lines.push({ top: r.top, bottom: r.bottom });
      }
      return { text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(), lines: lines.length, rects: rects.length };
    }),
  );
  expect(
    items.map((item) => item.text),
    `${label} 续升费用项`,
  ).toEqual(expectedItems);
  expect(
    items.every((item) => item.rects > 0 && item.lines === 1),
    `${label} 续升费用单行`,
  ).toBe(true);
}

test('唯一折叠明细关闭 0px、重载收起，科技树/训练建筑/前置/单位返回保持展开与回焦', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(`/formations?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}&pick=567`, {
    ready: `#formation-${ARMENIAN_ROUTE}`,
    viewport: DESKTOP,
    theme: 'light',
  });
  const toggle = page.getByTestId('fm-details-toggle');
  const body = page.getByTestId('fm-details-body');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await body.evaluate((el) => ({ h: el.getBoundingClientRect().height, d: getComputedStyle(el).display }))).toEqual({ h: 0, d: 'none' });

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(body).toContainText('满产每分钟消耗');
  await page.reload();
  await expect(page.locator(`#formation-${ARMENIAN_ROUTE}`)).toBeVisible({ timeout: 15_000 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  // 科技树与单位详情返回恢复展开态并精确回焦
  await toggle.click();
  const techtree = page.locator(`#formation-${ARMENIAN_ROUTE}-techtree`);
  await techtree.click();
  await expect(page).toHaveURL(/#\/civ\/Armenians#techtree$/);
  await page.goBack();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(techtree).toBeFocused({ timeout: 10_000 });

  const unitLink = page.locator(`#formation-${ARMENIAN_ROUTE}-unit-1802`);
  await unitLink.click();
  await expect(page).toHaveURL(/#\/unit\/1802\?civ=Armenians$/);
  await page.goBack();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(unitLink).toBeFocused({ timeout: 10_000 });

  // 队列建筑与前置单位回焦
  await openHash(`/formations?civ=Britons&route=${BRITONS_IMPERIAL}`, { ready: `#formation-${BRITONS_IMPERIAL}`, viewport: MOBILE, theme: 'light' });
  await page.getByTestId('fm-details-toggle').click();
  const queueBuilding = page.locator(`#formation-${BRITONS_IMPERIAL}-queue-building-87`);
  await queueBuilding.click();
  await expect(page).toHaveURL(/#\/building\/87\?civ=Britons$/);
  await page.goBack();
  await expect(queueBuilding).toBeFocused({ timeout: 10_000 });

  const prereq = page.locator(`#formation-${BRITONS_IMPERIAL}-prereq-unit-24`);
  await prereq.click();
  await expect(page).toHaveURL(/#\/unit\/24\?civ=Britons$/);
  await page.goBack();
  await expect(page.getByTestId('fm-details-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(prereq).toBeFocused({ timeout: 10_000 });
});

test('付费解锁门控、估算降级与特科免金实时联动', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // 西班牙火枪手需化学 47：未解锁阻断三去向、隐藏总价并标无法精确比较；解锁后 750 金且 PK 省略 47
  await openHash('/formations?civ=Spanish&age=4&route=handcannon-halberdier', {
    ready: '[data-testid="fm-unlock-required-note"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-total-prices')).toHaveCount(0);
  await expect(page.locator('#fm-train-total')).toBeDisabled();
  await expect(page.locator('#fm-duel')).toBeDisabled();
  await expect(page.locator('#fm-production-confirm')).toBeDisabled();
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-queue-unlock-5')).toContainText('需先研究化学');
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('无法精确比较');

  await page.getByTestId('fm-assume-unlock-47').click();
  await expect(page).toHaveURL(/unlock=47/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,750');
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('少用 1,750 金');
  const { params } = await expectSingleSideMixDuelHref(page);
  const decoded = decodeMixedDuel(params);
  expect(decoded.bPending).toBe(true);
  expect(decoded.input.a.techs).not.toContain('47');

  // 马普切 1380 估算开关、空格撤销与切档清理临时估算
  await openHash('/formations?civ=Mapuche&age=4&route=mapuche-imperial-bolas-hold', { ready: '[data-testid="fm-cost-tech-1380"]' });
  const tech1380 = page.getByTestId('fm-cost-tech-1380');
  await tech1380.click();
  await expect(page.getByTestId('fm-estimate-note')).toBeVisible();
  await expect(page.locator('#fm-train-total')).toBeDisabled();
  await tech1380.focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('fm-estimate-note')).toHaveCount(0);
  await tech1380.click();
  await selectGoldTier(page, 'high');
  await expect(page).toHaveURL(/route=mapuche-imperial-bolas-hold&pick=2568/);
  await expect(page).not.toHaveURL(/ctech=/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('3,325');

  // 特科免金实时联动（波斯 488 / 马来 625 / 马扎尔 514）
  const freeGoldCases = [
    { path: '/formations?civ=Persians&age=4&route=persian-savar-crossbow-bombard&unlock=47', tech: 488, before: '5,040', after: '3,600' },
    { path: '/formations?civ=Malay&age=4&route=malay-two-handed-swordsman-sustain', tech: 625, before: '1,400', after: '0' },
    { path: '/formations?civ=Magyars&age=4&route=magyars-huszar-hca', tech: 514, before: '4,405', after: '2,920' },
  ] as const;
  for (const item of freeGoldCases) {
    await openHash(item.path, { ready: `[data-testid="fm-cost-tech-${item.tech}"]`, viewport: DESKTOP });
    await expect(page.getByTestId('fm-total-gold')).toHaveText(item.before);
    await page.getByTestId(`fm-cost-tech-${item.tech}`).click();
    await expect(page).toHaveURL(new RegExp(`ctech=${item.tech}`));
    await expect(page.getByTestId('fm-total-gold')).toHaveText(item.after);
  }
});

test('越界校验、坏链/损坏队列隔离、生产弹层与单侧 PK/总价往返保态', async ({ page, openHash }) => {
  test.setTimeout(240_000);

  // 原位越界 n=201 / n=1、复制禁用提示、一键修复回焦、三类坏链 n=0 与损坏队列隔离
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=40', { ready: '[data-testid="fm-total-input"]', viewport: DESKTOP });
  const totalInput = page.getByTestId('fm-total-input');
  await totalInput.fill('201');
  await expect(totalInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('fm-total-error')).toBeVisible();
  const copyBtn = page.getByTestId('formation-copy-link');
  await expect(copyBtn).toBeDisabled();
  const hintId = await copyBtn.getAttribute('aria-describedby');
  await expect(page.locator(`[id="${hintId}"]`)).toContainText('冲突或越界参数');
  await page.getByTestId('fm-fix-total').click();
  await expect(totalInput).toHaveValue('40');
  await expect(totalInput).toBeFocused();
  await expect(copyBtn).toBeEnabled();

  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=0', { ready: '[data-testid="fm-invalid-batch-banner"]' });
  await expect(copyBtn).toBeDisabled();
  for (const preset of [30, 70, 100]) await expect(page.getByTestId(`fm-pop-preset-${preset}`)).toBeDisabled();
  await page.getByTestId('fm-reset-batch-link').click();
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
  await expect(totalInput).toBeFocused();
  for (const preset of [30, 70, 100]) await expect(page.getByTestId(`fm-pop-preset-${preset}`)).toBeEnabled();

  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&queue=531:82:0,546:101:0', { ready: '[data-testid="fm-queue-error"]' });
  await expect(page.locator('#fm-train-total')).toHaveAttribute('href', /mode=train-total/);
  await expect(page.locator('#fm-production-confirm')).toContainText('重新确认生产建筑');

  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=121', { ready: '#fm-duel' });
  await expect(page.getByTestId('fm-fast-fallback-note')).toHaveText('实占 121 人口 / 实编 121 名，超 120 实体将用快速解析。');

  // 撒克逊巨投单次提示 + 生产弹层校验/暂停 1-0/提交/返回回焦 + 穆伊斯卡切训练建筑 12->104
  await openHash('/formations?civ=Saxons&age=4&route=saxons-retainer-tower', { ready: '#fm-duel' });
  await expect(page.getByTestId('fm-trebuchet-note')).toHaveCount(1);
  await expect(page.getByTestId('fm-trebuchet-note')).toContainText('巨型投石机 5 架不参加 PK');
  const { href: saxonDuel } = await expectSingleSideMixDuelHref(page);
  expect(decodeURIComponent(saxonDuel)).not.toContain('"uid":"331"');

  await page.getByTestId('fm-details-toggle').click();
  await page.locator('#fm-production-confirm').click();
  const modal = page.getByTestId('fm-production-modal');
  await expect(modal.getByTestId('fm-prod-repeat-warn')).toContainText('同一座建筑不能同时生产两行');
  await modal.getByTestId('fm-prod-count-2706').fill('0');
  await modal.getByTestId('fm-prod-count-331').fill('0');
  await expect(modal.getByTestId('fm-prod-global-error')).toContainText('全部暂停');
  await modal.getByTestId('fm-prod-count-2706').fill('101');
  await expect(modal.getByTestId('fm-prod-err-2706')).toContainText('0–100');
  await modal.getByTestId('fm-prod-count-2706').fill('1');
  await modal.getByTestId('fm-prod-count-331').fill('0');
  await modal.getByTestId('fm-prod-modal-submit').click();
  await expect(page).toHaveURL(/#\/production\?/);
  expect(hashParams(page).get('rows')).toBe('2706:82:1,331:82:0');
  await page.goBack();
  await expect(page).toHaveURL(/queue=2706(?:%3A|:)82(?:%3A|:)1(?:%2C|,)331(?:%3A|:)82(?:%3A|:)0/);
  await expect(page.locator('#fm-production-confirm')).toBeFocused({ timeout: 10_000 });
  await expect(page.locator('#fm-production-confirm')).toHaveAttribute('data-return-focus', '1');
  await expect(page.getByTestId('fm-details-body')).toBeVisible();

  await openHash('/formations?civ=Muisca&age=4&route=muisca-arbalester-temple-champi', { ready: '#fm-production-confirm' });
  await page.locator('#fm-production-confirm').click();
  await page.getByTestId('fm-prod-site-2587').selectOption('104');
  await page.getByTestId('fm-prod-modal-submit').click();
  await expect(page).toHaveURL(/#\/production\?/);
  expect(hashParams(page).get('rows')).toContain('2587:104:1');

  // 土耳其单侧 PK 与生产原位改数返回保态 + 法兰克训练总价直达返回
  await openHash('/formations?civ=Turks&age=4&route=turks-hussar-handcannon', { ready: '#fm-duel' });
  await page.getByTestId('fm-details-toggle').click();
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();
  await page.locator('#mix-a-qty-0').fill('12');
  await page.locator('#mix-a-qty-0').press('Enter');
  await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.rows[0]?.qty).toBe('12');
  await page.goBack();
  await expect(page.locator('#fm-duel')).toBeFocused({ timeout: 10_000 });
  await expect(page.locator('#fm-duel')).toHaveAttribute('data-return-focus', '1');
  expect(decodeMixedDuel(queryFromHref((await page.locator('#fm-duel').getAttribute('href'))!)).input.a.rows[0]?.qty).toBe('33');
  await page.getByTestId('fm-help-toggle').focus();
  await expect(page.locator('#fm-duel')).not.toHaveAttribute('data-return-focus', '1');
  await openProductionViaConfirm(page);
  await page.locator('#production-count-0').fill('2');
  await page.locator('#production-count-0').press('Enter');
  await expect.poll(() => hashParams(page).get('rows') ?? '').toContain(':2');
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeFocused({ timeout: 10_000 });
  await expect(page.getByTestId('fm-details-body')).toBeVisible();

  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&pick=531', { ready: '#fm-train-total' });
  await page.locator('#fm-train-total').click();
  await expect(page).toHaveURL(/#\/production\?.*mode=train-total/);
  expect(hashParams(page).get('units')).toBe('569:35,531:35');
  await page.goBack();
  await expect(page.locator('#fm-train-total')).toBeFocused({ timeout: 10_000 });
});

test('代表文明职责配比、零留余提示、禁用单位与独科展示核对', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // 图皮帝王默认 70 人口偶数对齐零留余
  await openHash('/formations?civ=Tupi&age=4&route=tupi-blackwood-halberdier', { ready: '[data-testid="fm-surplus-note"]', viewport: DESKTOP });
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,575');
  await expect(page.getByTestId('fm-surplus-note')).toContainText('整批交付 105 只');
  await expect(page.getByTestId('fm-surplus-note')).toContainText('留余 0 只');

  // 土耳其禁用兵种排除与免费前置；勃艮第封建注记
  await openHash('/formations?civ=Turks&route=turks-hussar-handcannon', { ready: '#formation-turks-hussar-handcannon' });
  for (const banned of [358, 359, 6]) await expect(page.getByTestId(`fm-roster-row-${banned}`)).toHaveCount(0);
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('formation-prerequisites')).toContainText('翼骑兵（免费）');
  await expect(page.getByTestId('formation-prerequisites')).toContainText('化学（免费）');
  await expect(page.getByTestId('formation-upgrade-cost')).toContainText('无需另付');

  await openHash('/formations?civ=Burgundians&age=2', { ready: '#formation-burgundians-feudal-scouts' });
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-details-body')).toContainText('弗拉芒民兵每件 35 食 25 金');

  // 柏柏尔 & 吴 32/7/31 职责配比 + 马来换搭配 + 瞿折罗缺档转正
  await openHash('/formations?civ=Berbers&age=4&route=berbers-heavy-camel-camel-archer-high-gold', { ready: '[data-testid="fm-gold-panel"]' });
  await openLineupModalAndSelect(page, { routeId: 'berbers-heavy-camel-camel-archer-high-gold', pick: '330.550.1009' });
  await expect(page.getByTestId('fm-roster-qty-330')).toContainText('32 只');
  await expect(page.getByTestId('fm-roster-qty-550')).toContainText('7 只');
  await expect(page.getByTestId('fm-roster-qty-1009')).toContainText('31 只');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('4,341');

  await openHash('/formations?civ=Wu&age=4&route=wu-halberdier-onager-ranged', { ready: '[data-testid="fm-gold-panel"]' });
  await expect(page.getByTestId('fm-roster-qty-550')).toContainText('7 只');
  await openLineupModalAndSelect(page, { routeId: 'wu-halberdier-onager-ranged', pick: '1970' });
  await expect(page.getByTestId('fm-roster-qty-1970')).toContainText('31 只');

  await openHash('/formations?civ=Malay&age=4&route=malay-elephant-skirmisher-halb-arb', { ready: '[data-testid="fm-gold-panel"]' });
  await expect(page.getByTestId('fm-roster-qty-1134')).toContainText('23 只');
  await openLineupModalAndSelect(page, { routeId: 'malay-elephant-skirmisher-halb-arb', pick: '359.492' });
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,575');

  await openHash('/formations?civ=Gurjaras&age=4&route=gurjaras-camel-elephant-archer', { ready: '[data-testid="fm-gold-panel"]' });
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);
  await expectGoldSliderState(page, { activeTier: 'high', availableTiers: ['balanced', 'high'] });
  await expect(page.getByTestId('fm-gold-gap-note')).toContainText('缺金档不可用');
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.locator('#fm-unique-tech-835')).toHaveAttribute('href', '#/tech/835?civ=Gurjaras');
  await expect(page.locator('#fm-unique-tech-836')).toHaveAttribute('href', '#/tech/836?civ=Gurjaras');
});

test('多宽双主题零溢出、数字单行、44x44 热区与 Axe WCAG 0 违规', async ({ page, openHash }) => {
  test.setTimeout(240_000);

  // 360 / 390 续升费用数字+单位严格单行
  for (const width of [360, 390] as const) {
    await openHash(`/formations?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}&pick=567`, {
      ready: `#formation-${ARMENIAN_ROUTE}`,
      viewport: { width, height: 844 },
      theme: 'light',
      waitFonts: true,
    });
    const toggle = page.getByTestId('fm-details-toggle');
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await expect(page.getByTestId('fm-details-body')).toBeVisible();
    await expectContinuationSingleLine(page, ['650 食', '600 木', '850 金'], `${width}px 亚美尼亚帝王`);
  }

  // 1280 / 390 / 360 浅深双主题代表态（含展开明细）
  for (const viewport of [DESKTOP, MOBILE, { width: 360, height: 800 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/formations?civ=Turks&age=4&route=turks-hussar-handcannon', {
        ready: '[data-testid="fm-gold-panel"]',
        viewport,
        theme,
        waitFonts: true,
      });
      const detailsToggle = page.getByTestId('fm-details-toggle');
      if ((await detailsToggle.getAttribute('aria-expanded')) !== 'true') await detailsToggle.click();
      await expect(page.getByTestId('fm-details-body')).toBeVisible();
      await applyTheme(page, theme);
      const label = `${viewport.width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 无横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字零折行`);
      await expectTouchTargets(page, '[data-testid="formations-result"]', `${label} 44px 热区`);
      await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
      await expectAxeClean(page, { include: '[data-testid="formations-page"]', tags: [...AXE_TAGS], label: `${label} Axe` });
    }
  }
});

test('低兵量直达无空节、键盘一步恢复回焦、复合解锁双顺序与队列保留', async ({ page, openHash }) => {
  test.setTimeout(240_000);

  // 法兰克帝王 n=1 直达展开（无空标题/无假 0/保留有依据信息）-> 键盘 Tab/Enter 一步恢复 2 名并核对跨工具与三宽双主题
  await openHash('/formations?civ=Franks&age=4&n=1', { ready: '[data-testid="fm-low-count-price-note"]', viewport: DESKTOP, theme: 'light' });
  const totalInput = page.getByTestId('fm-total-input');
  await expect(totalInput).toHaveValue('1');
  await expect(totalInput).toHaveAttribute('aria-invalid', 'true');
  await expect(totalInput).toHaveAttribute('aria-describedby', 'fm-total-error');
  await expect(page.getByTestId('fm-total-error')).toContainText('至少需 2 人口');
  await expect(page.getByTestId('fm-fix-total')).toContainText('恢复 2 人口');
  await expect(page.getByTestId('fm-roster-qty-569')).toHaveText('—');
  await expect(page.getByTestId('fm-roster-qty-6')).toHaveText('—');
  await expect(page.getByTestId('fm-total-prices')).toHaveCount(0);
  await expect(page.getByTestId('fm-low-count-price-note')).toHaveText('人口预算不足，请在上方调整或恢复人口预算后再核对。');
  await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
  await expect(page.locator('#fm-duel')).toBeDisabled();
  await expect(page.locator('#fm-production-confirm')).toBeDisabled();
  await expect(page.locator('#fm-train-total')).toBeDisabled();

  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-unit-price-breakdown')).toHaveCount(0);
  await expect(page.getByTestId('fm-details-body').locator('h3', { hasText: '单价与配比' })).toHaveCount(0);
  await expect(page.getByTestId('formation-upgrade-cost')).toContainText('1,600 食 230 木 1,180 金');
  await expect(page.getByTestId('formation-upgrade-continuation')).toContainText('1,300 食 230 木 880 金');
  await expect(page.getByTestId('formation-sustain-cost')).toContainText('188.182 食 95.455 木 150 金');
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('人口不足，暂不比较');
  await expect(page.getByTestId('fm-gold-delta-high')).toContainText('人口不足，暂不比较');
  await expect(page.getByTestId('formation-basis-note')).toBeVisible();

  for (const preset of [30, 70, 100]) await expect(page.getByTestId(`fm-pop-preset-${preset}`)).toBeDisabled();
  await totalInput.focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('fm-total-plus')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('fm-fix-total')).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(/route=franks-paladin-skirmisher&n=2/);
  await expect(totalInput).toHaveValue('2');
  await expect(totalInput).toBeFocused();
  await expect(totalInput).not.toHaveAttribute('aria-invalid', 'true');
  await expect(totalInput).not.toHaveAttribute('aria-describedby', 'fm-total-error');
  await expect(page.getByTestId('fm-total-error')).toHaveCount(0);
  await expect(page.getByTestId('fm-roster-qty-569')).toContainText('1 只');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('1 只');
  await expect(page.getByTestId('fm-total-food')).toHaveText('85');
  await expect(page.getByTestId('fm-total-wood')).toHaveText('35');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('75');
  await expect(page.getByTestId('fm-unit-price-breakdown')).toHaveCount(1);
  expect(await page.evaluate(() => {
    const a = document.querySelector('[data-testid="fm-unit-price-breakdown"]');
    const b = document.querySelector('[data-testid="fm-gold-delta-list"]');
    return Boolean(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
  })).toBe(true);
  await expect(page.getByTestId('fm-breakdown-row-569')).toContainText('50.0%');
  await expect(page.getByTestId('fm-breakdown-row-6')).toContainText('50.0%');
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('少用 75 金');
  await expect(page.getByTestId('fm-gold-delta-high')).toContainText('多用 25 金');
  await expect(page.getByTestId('formation-copy-link')).toBeEnabled();
  await expectSingleSideMixDuelHref(page);
  await expect(page.locator('#fm-production-confirm')).toHaveAttribute('data-production-href', /rows=569(?:%3A|:)101(?:%3A|:)1(?:%2C|,)6(?:%3A|:)87(?:%3A|:)1/);
  await expect(page.locator('#fm-train-total')).toHaveAttribute('href', /units=569(?:%3A|:)1(?:%2C|,)6(?:%3A|:)1/);

  // 三宽双主题直达低兵量与恢复态零横溢、数字不换行
  for (const vp of [DESKTOP, MOBILE, { width: 360, height: 800 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/formations?civ=Franks&age=4&n=1', { ready: '[data-testid="fm-low-count-price-note"]', viewport: vp, theme, waitFonts: true });
      await page.getByTestId('fm-details-toggle').click();
      await expect(page.getByTestId('fm-unit-price-breakdown')).toHaveCount(0);
      await expectNoHorizontalOverflow(page, `low-count ${vp.width}px ${theme}`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `low-count num ${vp.width}px ${theme}`);
    }
  }

  // 三条复合路线两种操作顺序终值一致
  await page.setViewportSize(DESKTOP);
  await applyTheme(page, 'light');
  for (const c of [
    { path: '/formations?civ=Spanish&age=4&route=handcannon-halberdier&n=1', unlock: 47, target: '2', known: '35 食 25 木', food: '80', wood: '25', gold: '50' },
    { path: '/formations?civ=Goths&age=4&route=goths-huskarl-halberdier&n=1', unlock: 16, target: '2', known: '24.5 食 17.5 木', food: '77', wood: '17.5', gold: '24.5' },
    { path: '/formations?civ=Hindustanis&age=4&route=hindustani-handcannon-hussar&n=2', unlock: 47, target: '3', known: '80 食', food: '125', wood: '225', gold: '275' },
  ]) {
    // 顺序 A：先确认解锁 -> 改显人数不足 -> 再恢复
    await openHash(c.path, { ready: '[data-testid="fm-unlock-required-note"]' });
    await page.getByTestId('fm-details-toggle').click();
    await expect(page.getByTestId('fm-unit-price-breakdown')).toHaveCount(0);
    await page.getByTestId(`fm-assume-unlock-${c.unlock}`).click();
    await expect(page.getByTestId('fm-low-count-price-note')).toHaveText('人口预算不足，请在上方调整或恢复人口预算后再核对。');
    await expect(page.getByTestId('fm-unit-price-breakdown')).toHaveCount(0);
    await page.getByTestId('fm-fix-total').click();
    await expect(totalInput).toHaveValue(c.target);
    await expect(page.getByTestId('fm-total-food')).toHaveText(c.food);
    await expect(page.getByTestId('fm-total-wood')).toHaveText(c.wood);
    await expect(page.getByTestId('fm-total-gold')).toHaveText(c.gold);

    // 顺序 B：先恢复人数 -> 单价区出现（含已知单价与待确认解锁）、可复制、三工具仍禁用 -> 再确认解锁
    await openHash(c.path, { ready: '[data-testid="fm-unlock-required-note"]' });
    await page.getByTestId('fm-details-toggle').click();
    await page.getByTestId('fm-fix-total').click();
    await expect(totalInput).toHaveValue(c.target);
    await expect(page.getByTestId('fm-unlock-required-note')).toBeVisible();
    await expect(page.getByTestId('fm-unit-price-breakdown')).toContainText('待确认解锁');
    await expect(page.getByTestId('fm-unit-price-breakdown')).toContainText(c.known);
    await expect(page.getByTestId('formation-copy-link')).toBeEnabled();
    await expect(page.locator('#fm-duel')).toBeDisabled();
    await expect(page.locator('#fm-production-confirm')).toBeDisabled();
    await expect(page.locator('#fm-train-total')).toBeDisabled();
    await page.getByTestId(`fm-assume-unlock-${c.unlock}`).click();
    await expect(page.getByTestId('fm-total-food')).toHaveText(c.food);
    await expect(page.getByTestId('fm-total-wood')).toHaveText(c.wood);
    await expect(page.getByTestId('fm-total-gold')).toHaveText(c.gold);
  }

  // 连续非法编辑（有效 2/30 vs 直达 1/2）、波斯科技保留与撒克逊/法兰克合法/非法队列校验
  for (const cfg of [
    { path: '/formations?civ=Franks&age=4&n=2', hasValid: true, target: '2', min: 2 },
    { path: '/formations?civ=Franks&age=4&n=30', hasValid: true, target: '30', min: 2 },
    { path: '/formations?civ=Franks&age=4&n=1', hasValid: false, target: '2', min: 2 },
    { path: '/formations?civ=Turks&age=4&route=turks-hussar-handcannon&n=2', hasValid: false, target: '3', min: 3 },
  ]) {
    for (const bad of ['1', '0', '201', '', '-5']) {
      await openHash(cfg.path, { ready: '[data-testid="fm-total-input"]' });
      if (bad === '1') await totalInput.fill('');
      await totalInput.fill(bad);
      const err = page.getByTestId('fm-total-error');
      await expect(err).toContainText(`请输入 ${cfg.min} 至 200 的整数人口。`);
      if (cfg.hasValid) await expect(err).toContainText(`仍按 ${cfg.target} 人口计算。`);
      else await expect(err).not.toContainText('仍按');
      await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
      if (await page.getByTestId('fm-alt-trigger').count()) await expect(page.getByTestId('fm-alt-trigger')).toBeDisabled();
      await page.getByTestId('fm-fix-total').click();
      await expect(totalInput).toHaveValue(cfg.target);
      await expect(totalInput).toBeFocused();
      await expect(page.getByTestId('fm-total-error')).toHaveCount(0);
    }
  }

  await openHash('/formations?civ=Persians&age=4&route=persian-savar-crossbow-bombard&n=2&unlock=47&ctech=488', { ready: '[data-testid="fm-fix-total"]' });
  await page.getByTestId('fm-fix-total').click();
  await expect(page).toHaveURL(/n=3/);
  await expect(page).toHaveURL(/unlock=47/);
  await expect(page).toHaveURL(/ctech=488/);

  for (const qCase of [
    { path: '/formations?civ=Saxons&age=4&route=saxons-retainer-tower&n=1&queue=2706:82:1,331:82:0', min: '3', ids: [2706, 331] as const, expected: ['1', '0'] as const },
    { path: '/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&n=1&queue=569:101:2,6:87:1', min: '2', ids: [569, 6] as const, expected: ['2', '1'] as const },
    { path: '/formations?civ=Saxons&age=4&route=saxons-retainer-tower&n=1&queue=331:82:0,2706:82:1', min: '3', ids: [2706, 331] as const, expected: ['1', '1'] as const },
    { path: '/formations?civ=Saxons&age=4&route=saxons-retainer-tower&n=1&queue=2706:82:0,331:82:0', min: '3', ids: [2706, 331] as const, expected: ['1', '1'] as const },
  ]) {
    await openHash(qCase.path, { ready: '[data-testid="fm-fix-total"]' });
    await page.getByTestId('fm-fix-total').click();
    await expect(totalInput).toHaveValue(qCase.min);
    await page.locator('#fm-production-confirm').click();
    const modal = page.getByTestId('fm-production-modal');
    await expect(modal.getByTestId(`fm-prod-count-${qCase.ids[0]}`)).toHaveValue(qCase.expected[0]);
    await expect(modal.getByTestId(`fm-prod-count-${qCase.ids[1]}`)).toHaveValue(qCase.expected[1]);
    await page.keyboard.press('Escape');
  }
});
