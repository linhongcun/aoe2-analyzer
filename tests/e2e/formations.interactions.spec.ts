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
  await expect(body).toContainText('每路 1 座的每分钟消耗');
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
  await openHash('/formations?civ=Spanish&age=4&route=handcannon-halberdier&n=70', {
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
  await expect(page.getByTestId('fm-gold-delta-low')).toHaveCount(0);

  await page.getByTestId('fm-assume-unlock-47').click();
  await expect(page).toHaveURL(/unlock=47/);
  await expect(page.getByTestId('fm-trial-gold')).toHaveText('1,750');
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('少用');
  const { params } = await expectSingleSideMixDuelHref(page);
  const decoded = decodeMixedDuel(params);
  expect(decoded.bPending).toBe(true);
  expect(decoded.input.a.techs).not.toContain('47');

  // 马普切 1380 估算开关、空格撤销与切档清理临时估算
  await openHash('/formations?civ=Mapuche&age=4&route=mapuche-imperial-bolas-hold&n=70', { ready: '[data-testid="fm-cost-tech-1380"]' });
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
  await expect(page.getByTestId('fm-trial-gold')).toHaveText('3,325');

  // 特科免金实时联动（波斯 488 / 马来 625 / 马扎尔 514）
  const freeGoldCases = [
    { path: '/formations?civ=Persians&age=4&route=persian-savar-crossbow-bombard&unlock=47&n=70', tech: 488, before: '5,040', after: '3,600' },
    { path: '/formations?civ=Malay&age=4&route=malay-two-handed-swordsman-sustain&n=70', tech: 625, before: '1,400', after: '0' },
    { path: '/formations?civ=Magyars&age=4&route=magyars-huszar-hca&n=70', tech: 514, before: '4,405', after: '2,920' },
  ] as const;
  for (const item of freeGoldCases) {
    await openHash(item.path, { ready: `[data-testid="fm-cost-tech-${item.tech}"]`, viewport: DESKTOP });
    await expect(page.getByTestId('fm-trial-gold')).toHaveText(item.before);
    await page.getByTestId(`fm-cost-tech-${item.tech}`).click();
    await expect(page).toHaveURL(new RegExp(`ctech=${item.tech}`));
    await expect(page.getByTestId('fm-trial-gold')).toHaveText(item.after);
  }
});

test('越界校验、坏链/损坏队列隔离、生产弹层与单侧 PK/总价往返保态', async ({ page, openHash }) => {
  test.setTimeout(240_000);

  // 帝王试算区原位越界 n=201、主区稳态保持可用、恢复回焦；sm=bldg 缺队列冲突仍由顶栏拦截
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=40', { ready: '[data-testid="fm-trial-input"]', viewport: DESKTOP });
  const trialInput = page.getByTestId('fm-trial-input');
  await trialInput.fill('201');
  await expect(trialInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('fm-trial-error')).toBeVisible();
  const copyBtn = page.getByTestId('formation-copy-link');
  await expect(copyBtn).toBeEnabled();
  await page.getByTestId('fm-trial-restore').click();
  await expect(trialInput).toHaveValue('40');
  await expect(trialInput).toBeFocused();

  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=0', { ready: '[data-testid="fm-trial-error"]' });
  await expect(page.getByTestId('fm-trial-train-total')).toBeDisabled();
  await page.getByTestId('fm-trial-restore').click();
  await expect(page.getByTestId('fm-trial-error')).toHaveCount(0);
  await expect(trialInput).toHaveValue('40');
  await expect(trialInput).toBeFocused();

  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&queue=531:82:0,546:101:0', { ready: '[data-testid="fm-queue-error"]' });
  await expect(page.getByTestId('fm-queue-error')).toBeVisible();
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&sm=bldg', { ready: '[data-testid="fm-invalid-batch-banner"]' });
  await expect(page.getByTestId('fm-reset-batch-link')).toContainText('重设为常规 3 分');

  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=121', { ready: '[data-testid="fm-trial-duel"]' });
  await expect(page.getByTestId('fm-trial-duel')).toContainText('快速解析');

  // 撒克逊巨投单次提示 + 帝王直接带入持续生产（携带 fm= 来源快照）
  await openHash('/formations?civ=Saxons&age=4&route=saxons-retainer-tower', { ready: '#fm-duel' });
  await expect(page.getByTestId('fm-trebuchet-note')).toHaveCount(1);
  await expect(page.getByTestId('fm-trebuchet-note')).toContainText('巨型投石机');
  const { href: saxonDuel } = await expectSingleSideMixDuelHref(page);
  expect(decodeURIComponent(saxonDuel)).not.toContain('"uid":"331"');

  await page.getByTestId('fm-details-toggle').click();
  await page.locator('#fm-production-confirm').click();
  await expect(page).toHaveURL(/#\/production\?.*fm=/);
  await expect(page.getByTestId('production-origin-banner')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeFocused({ timeout: 10_000 });
  await expect(page.getByTestId('fm-details-body')).toBeVisible();

  // 土耳其单侧 PK 与生产原位改数返回保态 + 法兰克训练总价直达返回
  await openHash('/formations?civ=Turks&age=4&route=turks-hussar-handcannon', { ready: '#fm-duel' });
  await page.getByTestId('fm-details-toggle').click();
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();
  await expect(page.locator('#mix-compare-edit-a')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#mix-compare-edit-a')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#mix-form-a')).toBeVisible();
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('37');
  await page.locator('#mix-a-qty-0').fill('12');
  await page.locator('#mix-a-qty-0').press('Enter');
  await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.rows[0]?.qty).toBe('12');
  await page.goBack();
  await expect(page.locator('#fm-duel')).toBeFocused({ timeout: 10_000 });
  await expect(page.locator('#fm-duel')).toHaveAttribute('data-return-focus', '1');
  await page.getByTestId('fm-help-toggle').focus();
  await expect(page.locator('#fm-duel')).not.toHaveAttribute('data-return-focus', '1');
  await page.locator('#fm-production-confirm').click();
  await expect(page).toHaveURL(/#\/production\?.*fm=/);
  await page.locator('#production-count-0').fill('2');
  await page.locator('#production-count-0').press('Enter');
  await expect.poll(() => hashParams(page).get('rows') ?? '').toContain(':2');
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeFocused({ timeout: 10_000 });
  await expect(page.getByTestId('fm-details-body')).toBeVisible();

  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&pick=531&n=70', { ready: '#fm-trial-train-total' });
  await page.getByTestId('fm-trial-train-total').click();
  await expect(page).toHaveURL(/#\/production\?.*mode=train-total/);
  expect(hashParams(page).get('units')).toBe('569:35,531:35');
  await page.goBack();
  await expect(page.getByTestId('fm-trial-train-total')).toBeFocused({ timeout: 10_000 });
});

test('代表文明职责配比、零留余提示、禁用单位与独科展示核对', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // 图皮帝王显式 70 人口试算偶数对齐零留余（主区保持稳态 156 实体 / 2,340 金）
  await openHash('/formations?civ=Tupi&age=4&route=tupi-blackwood-halberdier&n=70', { ready: '[data-testid="fm-trial-gold"]', viewport: DESKTOP });
  await expect(page.getByTestId('fm-trial-gold')).toHaveText('1,575');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('2,340');
  await expect(page.getByTestId('fm-trial-unit-2581')).toContainText('70 只');
  await expect(page.getByTestId('fm-trial-unit-359')).toContainText('35 只');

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

  // 柏柏尔 & 吴 32/7/31 试算配比 + 马来换搭配 + 瞿折罗缺档转正
  await openHash('/formations?civ=Berbers&age=4&route=berbers-heavy-camel-camel-archer-high-gold&n=70', { ready: '[data-testid="fm-gold-panel"]' });
  await openLineupModalAndSelect(page, { routeId: 'berbers-heavy-camel-camel-archer-high-gold', pick: '330.550.1009' });
  await expect(page.getByTestId('fm-trial-unit-330')).toContainText('32 只');
  await expect(page.getByTestId('fm-trial-unit-550')).toContainText('7 只');
  await expect(page.getByTestId('fm-trial-unit-1009')).toContainText('31 只');
  await expect(page.getByTestId('fm-trial-gold')).toHaveText('4,341');

  await openHash('/formations?civ=Wu&age=4&route=wu-halberdier-onager-ranged&n=70', { ready: '[data-testid="fm-gold-panel"]' });
  await expect(page.getByTestId('fm-trial-unit-550')).toContainText('7 只');
  await openLineupModalAndSelect(page, { routeId: 'wu-halberdier-onager-ranged', pick: '1970' });
  await expect(page.getByTestId('fm-trial-unit-1970')).toContainText('31 只');

  await openHash('/formations?civ=Malay&age=4&route=malay-elephant-skirmisher-halb-arb&n=70', { ready: '[data-testid="fm-gold-panel"]' });
  await expect(page.getByTestId('fm-trial-unit-1134')).toContainText('23 只');
  await openLineupModalAndSelect(page, { routeId: 'malay-elephant-skirmisher-halb-arb', pick: '359.492' });
  await expect(page.getByTestId('fm-trial-gold')).toHaveText('1,575');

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

  // 法兰克帝王 n=1 直达展开试算区（主区稳态不受影响）-> 一键恢复 2 人口并核对试算工具与三宽双主题
  await openHash('/formations?civ=Franks&age=4&n=1', { ready: '[data-testid="fm-trial-error"]', viewport: DESKTOP, theme: 'light' });
  const totalInput = page.getByTestId('fm-trial-input');
  await expect(totalInput).toHaveValue('1');
  await expect(totalInput).toHaveAttribute('aria-invalid', 'true');
  await expect(totalInput).toHaveAttribute('aria-describedby', 'fm-trial-error');
  await expect(page.getByTestId('fm-trial-error')).toContainText('请输入 2 至 200 的整数人口。');
  await expect(page.getByTestId('fm-trial-restore')).toContainText('恢复 30 人口');
  await expect(page.getByTestId('fm-trial-train-total')).toBeDisabled();
  await expect(page.getByTestId('fm-trial-duel')).toBeDisabled();
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('112 名');

  await page.getByTestId('fm-trial-restore').click();
  await expect(page).toHaveURL(/route=franks-paladin-skirmisher&n=30/);
  await expect(totalInput).toHaveValue('30');
  await expect(totalInput).toBeFocused();
  await totalInput.fill('2');
  await expect(totalInput).toHaveValue('2');
  await expect(totalInput).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('fm-trial-error')).toHaveCount(0);
  await expect(page.getByTestId('fm-trial-food')).toHaveText('85');
  await expect(page.getByTestId('fm-trial-wood')).toHaveText('35');
  await expect(page.getByTestId('fm-trial-gold')).toHaveText('75');
  await expect(page.getByTestId('fm-trial-train-total')).toHaveAttribute('href', /units=569(?:%3A|:)1(?:%2C|,)6(?:%3A|:)1/);
  await expect(page.getByTestId('fm-trial-duel')).toBeEnabled();

  // 三宽双主题直达低兵量与恢复态零横溢、数字不换行
  for (const vp of [DESKTOP, MOBILE, { width: 360, height: 800 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/formations?civ=Franks&age=4&n=1', { ready: '[data-testid="fm-trial-error"]', viewport: vp, theme, waitFonts: true });
      await expectNoHorizontalOverflow(page, `low-count ${vp.width}px ${theme}`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `low-count num ${vp.width}px ${theme}`);
    }
  }

  // 三条复合路线解锁与试算区隔离：未解锁时试算区提示先确认，解锁后恢复 30 或手动输入最小人数
  await page.setViewportSize(DESKTOP);
  await applyTheme(page, 'light');
  for (const c of [
    { path: '/formations?civ=Spanish&age=4&route=handcannon-halberdier&n=1', unlock: 47, target: '2', food: '80', wood: '25', gold: '50' },
    { path: '/formations?civ=Goths&age=4&route=goths-huskarl-halberdier&n=1', unlock: 16, target: '2', food: '77', wood: '17.5', gold: '24.5' },
    { path: '/formations?civ=Hindustanis&age=4&route=hindustani-handcannon-hussar&n=2', unlock: 47, target: '3', food: '125', wood: '225', gold: '275' },
  ]) {
    await openHash(c.path, { ready: '[data-testid="fm-trial-unlock-note"]' });
    await page.getByTestId(`fm-assume-unlock-${c.unlock}`).click();
    await expect(page.getByTestId('fm-trial-error')).toBeVisible();
    await page.getByTestId('fm-trial-restore').click();
    await expect(totalInput).toHaveValue('30');
    await totalInput.fill(c.target);
    await expect(totalInput).toHaveValue(c.target);
    await expect(page.getByTestId('fm-trial-food')).toHaveText(c.food);
    await expect(page.getByTestId('fm-trial-wood')).toHaveText(c.wood);
    await expect(page.getByTestId('fm-trial-gold')).toHaveText(c.gold);
  }

  // 连续非法编辑（试算区）+ 波斯科技保留
  for (const cfg of [
    { path: '/formations?civ=Franks&age=4&n=2', target: '2', min: 2 },
    { path: '/formations?civ=Franks&age=4&n=30', target: '30', min: 2 },
    { path: '/formations?civ=Franks&age=4&n=1', target: '30', min: 2 },
    { path: '/formations?civ=Turks&age=4&route=turks-hussar-handcannon&n=2', target: '30', min: 3 },
  ]) {
    for (const bad of ['1', '0', '201', '', '-5']) {
      await openHash(cfg.path, { ready: '[data-testid="fm-trial-input"]' });
      if (bad === '1') await totalInput.fill('');
      await totalInput.fill(bad);
      await expect(page.getByTestId('fm-trial-error')).toContainText(`请输入 ${cfg.min} 至 200 的整数人口。`);
      await page.getByTestId('fm-trial-restore').click();
      await expect(totalInput).toHaveValue(cfg.target);
      await expect(totalInput).toBeFocused();
      await expect(page.getByTestId('fm-trial-error')).toHaveCount(0);
    }
  }

  await openHash('/formations?civ=Persians&age=4&route=persian-savar-crossbow-bombard&n=2&unlock=47&ctech=488', { ready: '[data-testid="fm-trial-restore"]' });
  await page.getByTestId('fm-trial-restore').click();
  await expect(page).toHaveURL(/n=30/);
  await expect(page).toHaveURL(/unlock=47/);
  await expect(page).toHaveURL(/ctech=488/);

  // 帝王稳态下直接进入持续生产（不再弹旧弹窗），携带 fm= 来源快照与默认稳态队列；非帝王仍保留旧弹窗
  await openHash('/formations?civ=Saxons&age=4&route=saxons-retainer-tower&n=3&queue=2706:82:1,331:82:0', { ready: '[data-testid="fm-steady-workspace"]' });
  await page.locator('#fm-production-confirm').click();
  await expect(page).toHaveURL(/#\/production\?.*fm=/);
  expect(hashParams(page).get('rows')).toBe('2706:82:1,331:82:0');
  await expect(page.getByTestId('production-origin-banner')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('fm-steady-workspace')).toBeVisible();

  await openHash('/formations?civ=Franks&age=3&route=franks-castle-knights', { ready: '#fm-production-confirm' });
  await page.locator('#fm-production-confirm').click();
  await expect(page.getByTestId('fm-production-modal')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('issue 2635: 趣味玩法版双轨、合集筛选与 POP 焦点恢复、未收录兜底、缩放/越界、一键带建筑进 PK 与预设撤销', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const formationsReqUrls: string[] = [];
  page.on('request', (req) => { if (/\/assets\/(?:civFormations|core|trees)-/i.test(req.url())) formationsReqUrls.push(req.url()); });

  // 非法 mode 零加载恢复
  await page.goto('./#/formations?mode=invalid');
  await expect(page.getByTestId('formations-invalid-mode')).toBeVisible();
  expect(formationsReqUrls).toHaveLength(0);

  // 合集 4 线索筛选与 POP 焦点恢复
  await page.getByTestId('fm-recover-fun').click();
  await expect(page.getByTestId('fm-fun-collection-view')).toBeVisible();
  await expect(page.locator('[data-testid^="fm-fun-card-"]')).toHaveCount(10);
  await page.getByTestId('fm-fun-filter-tower-push').click();
  await expect(page.locator('[data-testid^="fm-fun-card-"]')).toHaveCount(4);
  const krCard = page.getByTestId('fm-fun-card-koreans-fun-fire-lancer-keep');
  await krCard.click();
  await expect(page.getByTestId('fm-fun-detail-view')).toBeVisible();
  await expect(page.getByTestId('fm-fun-entity-readout')).toContainText('37 / 120');
  await page.goBack();
  await expect(page.getByTestId('fm-fun-collection-view')).toBeVisible();
  await expect(krCard).toBeFocused();

  // 未收录文明保留来路 + 内联合集
  await page.goto('./#/formations?civ=Franks&mode=fun');
  await expect(page.getByTestId('fm-fun-uncollected-empty')).toContainText('法兰克暂未收录趣味玩法');
  await expect(page.getByTestId('fm-fun-go-standard')).toBeVisible();
  await expect(page.locator('[data-testid^="fm-fun-card-"]')).toHaveCount(10);

  // 格鲁吉亚圣物不计实体上限 + 波希米亚纯野战化学说明 + 保加利亚城堡同题互链
  await page.goto('./#/formations?civ=Georgians&mode=fun&route=georgians-fun-church-svan-monaspa');
  await expect(page.getByTestId('fm-fun-entity-readout')).toContainText('27 / 120');
  await page.goto('./#/formations?civ=Bohemians&mode=fun&route=bohemians-fun-hussite-fortress');
  await expect(page.getByTestId('fm-fun-no-buildings')).toBeVisible();
  await expect(page.getByTestId('fm-fun-chem-note')).toBeVisible();
  await page.goto('./#/formations?civ=Bulgarians&mode=fun&route=bulgarians-fun-krepost-konnik');
  await expect(page.getByTestId('fm-fun-same-topic-link')).toHaveAttribute('href', /age=3.*bulgarians-krepost-konnik/);

  // 高丽 108=120 / 109=121 超限警示与缩编预览 / 201 越界草稿阻断 / 一键带建筑进 PK & bPending 预设覆盖撤销
  await page.goto('./#/formations?civ=Koreans&mode=fun&route=koreans-fun-fire-lancer-keep');
  const countInput = page.getByTestId('fm-fun-count-input');
  await countInput.fill('108');
  await expect(page.getByTestId('fm-fun-entity-readout')).toContainText('120 / 120');
  await countInput.fill('109');
  await expect(page.getByTestId('fm-fun-over-cap-warn')).toContainText('快速解析不模拟建筑');
  await page.getByTestId('fm-fun-scale-preview-btn').click();
  await expect(page.getByTestId('fm-fun-scale-preview-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-fun-scale-preview-btn')).toBeFocused();
  await countInput.fill('201');
  await expect(page.getByTestId('fm-fun-count-error')).toBeVisible();
  await expect(page.getByTestId('fm-fun-duel-analytic-link')).toHaveCount(0);
  await page.getByTestId('fm-fun-reset-count').click();
  await expect(page.getByTestId('fm-fun-duel-link')).toBeVisible();

  // 一键带建筑进 PK 零清理横幅 + 预设 bPending 覆盖提醒与撤销还原
  await page.getByTestId('fm-fun-duel-link').click();
  await expect(page).toHaveURL(/#\/duel\?.*m=mix/);
  await expect(page.locator('[data-t="duel-buildings-cleaned"]')).toHaveCount(0);
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await expect(page.locator('[data-t="mix-presets-bpending-warn"]')).toContainText('将覆盖刚带入的 A 方阵地');
  await page.locator('[data-t="mix-preset-load-malians-tigui-tc-push"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toContainText('蛮王前线城镇中心');
  await page.locator('[data-t="mix-preset-undo"]').click();
  await expect(page).toHaveURL(/Koreans/);

  // 360 宽浅深双主题零溢出
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/formations?mode=fun');
  await expect(page.getByTestId('fm-fun-collection-view')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
