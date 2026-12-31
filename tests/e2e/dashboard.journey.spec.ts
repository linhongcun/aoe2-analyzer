/**
 * Dashboard journey: age windows rankings, lazy naval slice loading, 390px Top-5 fold/expand,
 * ceilings & dominance filters, economy 6 sections & calculator handoffs, combat breakpoints &
 * Saxons/team bonuses, nogold/early tabs, plain-language jargon check & WCAG AA hygiene.
 */
import { summarizeCombatBreakpointLinks, verifyCombatBreakpointAuditRoundTrip } from './helpers/dashboardCombatAudit';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectResponsiveClean,
  nextFrames,
  openRoute,
  test,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const BANNED_JARGON = ['剪刀差', '权力窗口', '极化度', '破阈值', '天花板', 'combatAbility', '属性 24', '裸 DPS', '。；'] as const;

test('age windows, lazy naval slice loading, 390px Top-5 expand & zero retired compare links', async ({ page }) => {
  const evalUrls: string[] = [];
  page.on('request', (req) => {
    if (/civ_evaluation[^/]*\.json/.test(req.url())) evalUrls.push(req.url());
  });

  await openRoute(page, '/dashboards/civ-model', '#dash-age-windows', { viewport: { width: 1280, height: 900 } });
  const subTabs = page.getByTestId('dash-sub-tabs');
  await expect(subTabs.locator('[role="tab"]')).toHaveCount(2);
  await expect(subTabs.getByRole('tab', { name: '各时代强势' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.dash-scope-brief')).toContainText('模型评分 · 1v1 无贸易启发式模型，不代表实战胜率');
  expect(evalUrls.some((u) => u.includes('naval') || u.includes('_none'))).toBe(false);
  await expect(page.locator('a[href*="/compare"]')).toHaveCount(0);

  // Feudal ranking expand/collapse & polarization toggle
  const feudal = page.locator('#dash-age-windows .dash-subcard').first();
  await expect(feudal.locator('.dash-mini-ranking > li').first().getByRole('link', { name: '库曼，文明详情' })).toHaveAttribute('href', '#/civ/Cumans');
  await feudal.getByRole('button', { name: /展开全部/ }).click();
  await expect(feudal.getByRole('button', { name: /收起至前 \d+ 国/ })).toBeVisible();

  await page.locator('#dash-polarization').getByRole('button', { name: /含无骑兵全/ }).click();
  await expect(page.locator('#dash-polarization')).toContainText('无骑兵线');

  // Naval slice lazy-loads on demand and returns to clean URL
  await page.getByRole('button', { name: '海战 6 项' }).click();
  await expect(page.locator('#dash-naval')).toBeVisible();
  await expect.poll(() => evalUrls.some((u) => u.includes('naval_a4'))).toBe(true);
  await page.getByRole('button', { name: '陆战 7 项' }).click();
  await expect(page).toHaveURL(/#\/dashboards\/civ-model$/);

  await openRoute(page, '/dashboards/civ-model', '#dash-age-windows', { viewport: { width: 390, height: 844 } });
  await page.reload();
  await expect(page.locator('#dash-age-windows')).toBeVisible({ timeout: 15_000 });
  const visibleRows = () =>
    feudal.locator('.dash-mini-ranking > li').evaluateAll((nodes) => nodes.filter((n) => n.getBoundingClientRect().height > 0).length);
  expect(await visibleRows()).toBe(5);
  await feudal.locator('.dash-expand-btn').click();
  expect(await visibleRows()).toBe(56);
  await expectNoHorizontalOverflow(page);
});

test('ceilings, economy handoffs, combat breakpoints, plain-language audit & WCAG AA', async ({ page }) => {
  // Ceilings & dominance (2 sub-tabs)
  await openRoute(page, '/dashboards/ceilings', '#thresholds-range', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.dash-scope-brief')).toContainText('科技树资料 · DE');
  await expect(page.getByTestId('dash-sub-tabs').locator('[role="tab"]')).toHaveCount(2);
  const range = page.locator('#thresholds-range');
  await expect(range).toContainText('巨型投石机');
  await range.getByRole('radio', { name: '城堡', exact: true }).click();
  await range.getByRole('button', { name: /^海军/ }).click();
  await expect(range).toContainText('战船');

  await page.getByTestId('dash-sub-tabs').getByRole('tab', { name: '单项第一' }).click();
  await expect(page).toHaveURL(/\/dashboards\/ceilings\?sub=dominance/);
  const dom = page.locator('#thresholds-dominance');
  await dom.getByRole('button', { name: '建筑', exact: true }).click();
  await expect(dom).toContainText('城堡');

  await openRoute(page, '/dashboards/gold-and-cost?sub=resources', '#dash-econ-resources');
  await expect(page.locator('.dash-scope-brief')).toContainText('条件实算 · DE');
  await page.locator('#dash-econ-resources').getByRole('radio', { name: '封建', exact: true }).click();
  await expect(page.locator('#dash-econ-resources')).toContainText('高丽掷矛手');
  await openRoute(page, '/dashboards/eco-benchmarks', '#dash-econ-payoff');
  await expect(page.locator('#dash-econ-payoff').getByRole('link', { name: '回本验算' }).first()).toHaveAttribute('href', /eco-payoff\?/);
  await page.getByTestId('dash-sub-tabs').getByRole('tab', { name: '建城与血量' }).click();
  await expect(page.locator('#dash-econ-construction').getByRole('link', { name: '施工验算' }).first()).toHaveAttribute('href', /construction\?/);

  await openRoute(page, '/dashboards/breakpoints', '#dash-combat-breakpoints');
  const bp = page.locator('#dash-combat-breakpoints');
  await bp.getByRole('radio', { name: '帝王', exact: true }).click();
  await bp.getByRole('button', { name: '少打至少 1 下', exact: true }).click();
  await expect(bp).toContainText('精锐火矛兵换为契丹，获得本方团队加成');
  await openRoute(page, '/dashboards/mechanisms', '#dash-combat-special');
  await expect(page.locator('#dash-combat-special')).toContainText('撒克逊人');
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboards\/breakpoints\?age=4&effect=crossed/);
  await expect(bp).toBeVisible();

  for (const route of ['/dashboards/civ-model?sub=nogold', '/dashboards/early-unlocks', '/dashboards/breakpoints'] as const) {
    await openRoute(page, route, 'main section[id]', { viewport: { width: 360, height: 800 } });
    const text = await page.locator('main').innerText();
    for (const term of BANNED_JARGON) expect(text, `${route} banned jargon ${term}`).not.toContain(term);
    await expectNoHorizontalOverflow(page);
  }

  await openRoute(page, '/dashboards/civ-model', '#dash-age-windows', { viewport: { width: 1280, height: 900 } });
  await expectResponsiveClean(page, { scope: '#dashboard', widths: [360, 1280], themes: ['light', 'dark'], label: 'dashboard' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#dashboard', tags: AXE_TAGS, label: 'dashboard axe' });
});

test('combat breakpoints cards: 3 core cases, 3 widths x 2 themes, 1101/1100 & 521/520 container, a11y order & focus', async ({ page }) => {
  await openRoute(page, '/dashboards/breakpoints', '#dash-combat-breakpoints', { viewport: { width: 1280, height: 900 } });
  const bp = page.locator('#dash-combat-breakpoints');
  const pkNote = '期望出手对应单位 PK 的「击杀所需次数」。这是模型估算，单局实际出手可能不同。';
  await expect(bp.locator('.combat-breakpoint-card')).toHaveCount(17);
  await expect(bp.locator('.combat-breakpoint-card[data-metric-layout="shared"]')).toHaveCount(12);
  await expect(bp.locator('.combat-breakpoint-card[data-metric-layout="split"]')).toHaveCount(5);
  await expect(bp.locator('.combat-bp-guide')).toHaveCount(1);
  await expect(bp.locator('.combat-bp-guide')).toContainText(pkNote);
  expect((await bp.innerText()).split(pkNote)).toHaveLength(2);

  // Core card 1: Persians team bonus knight vs 35 HP Britons crossbow (shared 2 rows, inline evidence link kept)
  const persians = bp.locator('[data-breakpoint-id="persian-team-knight-crossbow"]');
  await expect(persians).toHaveAttribute('data-metric-layout', 'shared');
  await expect(persians.locator('.combat-bp-era')).toHaveText('城堡');
  await expect(persians).toContainText('骑士换为波斯，获得本方团队加成');
  await expect(persians).toContainText('攻击 波斯骑士');
  await expect(persians).toContainText('对 不列颠弩手 35 血');
  await expect(persians).toContainText('攻击少打 1 次');
  await expect(persians).toContainText('命中率 100%');
  await expect(persians).toContainText('近战必中，全命中（击）与期望出手（次）一致。');
  await expect(persians.locator('.combat-bp-shared-row')).toHaveCount(2);
  await expect(persians).toContainText('10');
  await expect(persians).toContainText('12 点');
  await expect(persians.locator('.combat-bp-cond-table tbody tr').nth(1)).toContainText('0 / 0');
  await expect(persians).not.toContainText(pkNote);
  await expect(persians.locator('.combat-bp-actions a')).toHaveCount(5);
  await expect(persians.getByRole('link', { name: '加成证据' })).toHaveAttribute('href', '#/civ/Persians/bonus/team');

  // Core card 2: Huns forging vs same 35 HP Britons crossbow (shared 2 rows, damage up hits unchanged)
  const forge = bp.locator('[data-breakpoint-id="knight-crossbow-no-cross"]');
  await expect(forge).toHaveAttribute('data-metric-layout', 'shared');
  await expect(forge).toContainText('骑士只补锻造');
  await expect(forge).toContainText('攻击 匈奴骑士');
  await expect(forge).toContainText('对 不列颠弩手 35 血');
  await expect(forge).toContainText('伤害增加，次数不变');
  await expect(forge.locator('.combat-bp-shared-row')).toHaveCount(2);
  await expect(forge.locator('.combat-bp-delta')).toHaveCount(0);
  await expect(forge).toContainText('10');
  await expect(forge).toContainText('11 点');
  await expect(forge).not.toContainText(pkNote);
  await expect(forge.locator('.combat-bp-actions a')).toHaveCount(5);

  // Core card 3: 85% Britons crossbow vs 70 HP Persians CA with Parthian Tactics (split 4 items)
  const parthian = bp.locator('[data-breakpoint-id="persians-castle-parthian-ca"]');
  await expect(parthian).toHaveAttribute('data-metric-layout', 'split');
  await expect(parthian).toContainText('骑射手只补帕提亚战术');
  await expect(parthian).toContainText('攻击 不列颠弩手');
  await expect(parthian).toContainText('对 波斯骑射手 70 血');
  await expect(parthian).toContainText('防守更耐打');
  await expect(parthian).toContainText('命中率 85%');
  await expect(parthian).not.toContainText('全命中（击）与期望出手（次）一致');
  await expect(parthian).toContainText('期望出手与平均伤害均计入命中率。');
  await expect(parthian.locator('.combat-bp-split-item')).toHaveCount(4);
  for (const snippet of ['14', '24', '多 10 箭', '17', '28', '多出手 11 次', '5', '3', '4.25', '2.55', '2 / 2 变为 3 / 4']) {
    await expect(parthian).toContainText(snippet);
  }
  await expect(parthian.locator('.combat-bp-cond-table tbody tr').nth(1)).toContainText('3 / 4');
  await expect(parthian.locator('.combat-bp-cond-table tbody tr').nth(1)).toContainText('7 项');
  await expect(parthian.locator('.combat-bp-cond-table tbody tr').nth(1)).toContainText('8 项');

  // Accessible reading order & zero duplicate visual readout (shared + split)
  const assertOrder = (aria: string, lines: readonly string[], label: string) => {
    let prev = -1;
    for (const line of lines) {
      const idx = aria.indexOf(line);
      expect(idx, `${label} missing "${line}"`).toBeGreaterThan(prev);
      prev = idx;
    }
  };
  const sharedAria = await persians.ariaSnapshot();
  assertOrder(sharedAria, ['城堡', '骑士换为波斯，获得本方团队加成', '攻击', '波斯骑士', '命中率 100%', '对', '不列颠弩手', '35 血', '攻击少打 1 次',
    '全命中，变化前 4 击，变化后 3 击，少 1 击', '计入命中率的期望出手，变化前 4 次，变化后 3 次，少出手 1 次',
    '每次伤害，变化前 10 点，变化后 12 点', '含命中率平均伤害，变化前 10 点，变化后 12 点'], 'shared aria');
  expect(sharedAria).not.toContain('骑士少出手 1 次');
  expect(sharedAria).toContain('加成证据');

  const splitAria = await parthian.ariaSnapshot();
  assertOrder(splitAria, ['城堡', '骑射手只补帕提亚战术', '攻击', '不列颠弩手', '命中率 85%', '对', '波斯骑射手', '70 血', '防守更耐打',
    '全命中，变化前 14 箭，变化后 24 箭，多 10 箭', '计入命中率的期望出手，变化前 17 次，变化后 28 次，多出手 11 次',
    '每次伤害，变化前 5 点，变化后 3 点', '含命中率平均伤害，变化前 4.25 点，变化后 2.55 点'], 'split aria');
  expect(splitAria).not.toContain('弩手全命中多 10 箭');
  expect(splitAria).not.toContain('弩手期望多出手 11 次');
  expect(splitAria).toContain('变化后单位单挑 PK');

  // Breakpoint transitions: 1101/1100 (2 vs 1 card col) and card content width 521/520px container query
  const colCount = async (sel: string) =>
    bp.locator(sel).first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);
  await page.setViewportSize({ width: 1101, height: 900 });
  await nextFrames(page, 2);
  expect(await colCount('.combat-breakpoint-grid')).toBe(2);
  await page.setViewportSize({ width: 1100, height: 900 });
  await nextFrames(page, 2);
  expect(await colCount('.combat-breakpoint-grid')).toBe(1);

  const probeContainer = async (card: typeof persians, contentW: number) =>
    card.evaluate((el, target) => {
      const node = el as HTMLElement;
      const cs = getComputedStyle(node);
      const extra = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
      node.style.width = `${target + extra}px`;
      const mainLeft = node.querySelector<HTMLElement>('.combat-bp-main-left')!;
      const acts = [...node.querySelectorAll<HTMLElement>('.combat-bp-actions a')];
      const byRow = new Map<number, number>();
      for (const a of acts) { const y = Math.round(a.getBoundingClientRect().top); byRow.set(y, (byRow.get(y) ?? 0) + 1); }
      const split = node.querySelector<HTMLElement>('.combat-bp-split');
      const icons = node.querySelector<HTMLElement>('.combat-bp-icons')!;
      const res = {
        contentW: Math.round(node.getBoundingClientRect().width - extra),
        mainDir: getComputedStyle(mainLeft).flexDirection,
        actionRows: [...byRow.values()],
        splitCols: split ? getComputedStyle(split).gridTemplateColumns.trim().split(/\s+/).length : null,
        iconsShown: getComputedStyle(icons).display !== 'none',
      };
      node.style.width = '';
      return res;
    }, contentW);
  expect(await probeContainer(persians, 521)).toEqual({ contentW: 521, mainDir: 'row', actionRows: [5], splitCols: null, iconsShown: true });
  expect(await probeContainer(persians, 520)).toEqual({ contentW: 520, mainDir: 'column', actionRows: [2, 3], splitCols: null, iconsShown: true });
  expect((await probeContainer(parthian, 521)).splitCols).toBe(2);
  expect((await probeContainer(parthian, 520)).splitCols).toBe(2);

  // 1280, 390, 360 x light & dark: zero overflow, zero wrapped nums, >= 44x44 touch targets, zero clipping
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [1280, 390, 360] as const) {
      await page.setViewportSize({ width, height: 900 });
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `breakpoints ${theme}@${width}`);
      await expectNoWrappedNums(page, '#dash-combat-breakpoints', `breakpoints ${theme}@${width}`);
      const badTargets = await bp.locator('.combat-bp-actions a').evaluateAll((els) =>
        els
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { text: el.textContent?.trim(), w: r.width, h: r.height, clip: el.scrollWidth > el.clientWidth + 1 };
          })
          .filter((x) => x.w < 43.5 || x.h < 43.5 || x.clip),
      );
      expect(badTargets, `breakpoints targets ${theme}@${width}`).toEqual([]);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectAxeClean(page, { include: '#dash-combat-breakpoints', tags: AXE_TAGS, label: `breakpoints axe ${theme}` });
  }

  // Keyboard focus ring on action link (3px outline, 2px offset)
  await applyTheme(page, 'light');
  await page.setViewportSize({ width: 390, height: 844 });
  const firstAction = persians.getByRole('link', { name: /变化前单位单挑 PK/ });
  await firstAction.focus();
  await page.keyboard.press('Tab');
  const focusedStyle = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { text: el.textContent?.trim(), outlineWidth: cs.outlineWidth, outlineOffset: cs.outlineOffset };
  });
  expect(focusedStyle).toEqual({ text: '变化后单位单挑 PK', outlineWidth: '3px', outlineOffset: '2px' });
});

test('combat breakpoints deep links, 75 entry params, duel expectedHits & browser back restore', async ({ page }) => {
  // Deep links: Castle x crossed = 5/17, Castle x unchanged = 4/17, clear -> 9/17 -> 17/17
  await openRoute(page, '/dashboards/breakpoints?age=3&effect=crossed', '#dash-combat-breakpoints', { viewport: { width: 1280, height: 900 } });
  const bp = page.locator('#dash-combat-breakpoints');
  await expect(bp.locator('.combat-count')).toContainText('5 / 17');
  await expect(bp.locator('.combat-breakpoint-card')).toHaveCount(5);

  await openRoute(page, '/dashboards/breakpoints?age=3&effect=unchanged', '#dash-combat-breakpoints', { viewport: { width: 1280, height: 900 } });
  await expect(bp.locator('.combat-count')).toContainText('4 / 17');
  await expect(bp.locator('.combat-breakpoint-card')).toHaveCount(4);

  await bp.getByRole('button', { name: '全部 17', exact: true }).click();
  await expect(bp.locator('.combat-count')).toContainText('9 / 17');
  await bp.getByRole('radio', { name: '全部', exact: true }).click();
  await expect(bp.locator('.combat-count')).toContainText('17 / 17');
  await verifyCombatBreakpointAuditRoundTrip(page, bp);

  // Verify all 90 links across 17 cards (34 PK + 17 5v5 + 17 budget + 17 audit + 5 inline evidence)
  const linkSummary = await summarizeCombatBreakpointLinks(bp);
  expect(linkSummary).toEqual({
    beforePk: 17, afterPk: 17, fiveV5: 17, budget: 17, audit: 17, evidence: 5, total: 90,
    evidenceHrefs: ['#/civ/Persians/bonus/team', '#/civ/Sicilians/bonus/2', '#/civ/Sicilians/bonus/2', '#/civ/Varangians/bonus/team', '#/civ/Khitans/bonus/team'],
  });

  // Parthian Tactics before/after PK match expectedHits 17 / 28 & Back restores focus
  const parthian = bp.locator('[data-breakpoint-id="persians-castle-parthian-ca"]');
  for (const [label, expectedCell] of [['变化前单位单挑 PK', '17 击'], ['变化后单位单挑 PK', '28 击']] as const) {
    const link = parthian.getByRole('link', { name: new RegExp(label) });
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page.locator('table.duel-tab')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('table.duel-tab tbody tr', { hasText: '击杀所需次数' }).locator('td').first()).toHaveText(expectedCell);
    await page.goBack();
    await expect(bp).toBeVisible({ timeout: 15_000 });
    await expect(parthian.getByRole('link', { name: new RegExp(label) })).toBeFocused();
  }

  await openRoute(page, '/dashboards/breakpoints?age=3&effect=crossed', '#dash-combat-breakpoints', { viewport: { width: 1280, height: 900 } });
  const persians = bp.locator('[data-breakpoint-id="persian-team-knight-crossbow"]');
  for (const check of [
    { label: '变化前单位单挑 PK', ready: 'table.duel-tab', hits: '4 击' },
    { label: '变化后单位单挑 PK', ready: 'table.duel-tab', hits: '3 击' },
    { label: '5v5', ready: '#duel', urlRe: /m=n&na=5&nb=5/ },
    { label: '资源 1000', ready: '#duel', urlRe: /m=r&bud=1000/ },
    { label: '科技体检', ready: '#sim-tech-audit', urlRe: /#\/simulator\?u=38&civ=Persians&age=3&techs=&opp=24\.Britons\.3\./ },
    { label: '加成证据', ready: 'main', urlRe: /#\/civ\/Persians\/bonus\/team/ },
  ]) {
    const link = persians.getByRole('link', { name: new RegExp(check.label) });
    await link.scrollIntoViewIfNeeded();
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await link.click();
    await expect(page.locator(check.ready)).toBeVisible({ timeout: 15_000 });
    if (check.hits) await expect(page.locator('table.duel-tab tbody tr', { hasText: '击杀所需次数' }).locator('td').first()).toHaveText(check.hits);
    if (check.urlRe) await expect(page).toHaveURL(check.urlRe);
    await page.goBack();
    await expect(bp.locator('.combat-count')).toContainText('5 / 17', { timeout: 15_000 });
    await expect(persians.getByRole('link', { name: new RegExp(check.label) })).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(Math.max(0, scrollBefore - 120));
  }

  await openRoute(page, '/dashboards/breakpoints', '#dash-combat-breakpoints', { viewport: { width: 1280, height: 900 } });
  for (const [cardId, urlRe] of [
    ['sicilians-bdr-camel-knight', /#\/civ\/Sicilians\/bonus\/2/],
    ['varangians-team-knight-longsword', /#\/civ\/Varangians\/bonus\/team/],
    ['khitans-team-firelancer-hca', /#\/civ\/Khitans\/bonus\/team/],
  ] as const) {
    const evLink = bp.locator(`[data-breakpoint-id="${cardId}"]`).getByRole('link', { name: '加成证据' });
    await evLink.scrollIntoViewIfNeeded();
    await evLink.click();
    await expect(page).toHaveURL(urlRe);
    await expect(page.locator('main')).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(bp).toBeVisible({ timeout: 15_000 });
    await expect(evLink).toBeFocused();
  }
});

test('时代窗口三卡：360/390 默认与全榜箭头同行且热区达标、长名不折、萨拉森依据开合回焦与桌面对照', async ({ page }) => {
  for (const vp of [{ width: 360, height: 800 }, { width: 390, height: 844 }] as const) {
    await openRoute(page, '/dashboards/civ-model', '#dash-age-windows', { viewport: vp, theme: vp.width === 360 ? 'light' : 'dark' });
    if (vp.width === 390) {
      await page.reload();
      await expect(page.locator('#dash-age-windows')).toBeVisible({ timeout: 15_000 });
    }
    const checkCards = async (label: string) => {
      const issues = await page.evaluate(() => {
        const cards = [...document.querySelectorAll<HTMLElement>('#dash-age-windows .dash-subcard')];
        const problems: string[] = [];
        for (const [ci, card] of cards.entries()) {
          for (const li of card.querySelectorAll<HTMLElement>('.dash-mini-ranking > li')) {
            const main = li.querySelector<HTMLElement>('.dash-mini-main')!;
            const rank = main.querySelector<HTMLElement>('.dash-rank-badge')!.getBoundingClientRect();
            const link = main.querySelector<HTMLElement>('.dash-civ-link')!;
            const linkRect = link.getBoundingClientRect();
            const nameSpan = link.querySelector('span')!;
            const r = document.createRange();
            r.selectNodeContents(nameSpan);
            const nameLines = new Set([...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0).map((x) => Math.round(x.top))).size;
            const metrics = main.querySelector<HTMLElement>('.dash-mini-metrics')!.getBoundingClientRect();
            const btn = main.querySelector<HTMLButtonElement>('.dash-evidence-toggle')!;
            const br = btn.getBoundingClientRect();
            const name = nameSpan.textContent ?? '';
            if (br.width < 44 || br.height < 44) problems.push(`c${ci}:${name}:btn-size ${br.width}x${br.height}`);
            const midLink = linkRect.top + linkRect.height / 2;
            const midBtn = br.top + br.height / 2;
            if (Math.abs(midLink - midBtn) > 4) problems.push(`c${ci}:${name}:btn-row-diff ${Math.round(midLink - midBtn)}`);
            if (rank.right > linkRect.left + 1) problems.push(`c${ci}:${name}:rank-overlap`);
            if (linkRect.right > metrics.left + 1) problems.push(`c${ci}:${name}:metrics-overlap`);
            if (metrics.right > br.left + 1) problems.push(`c${ci}:${name}:btn-overlap`);
            if (name === '埃塞俄比亚' && nameLines !== 1) problems.push(`c${ci}:${name}:wrapped-${nameLines}`);
            if (nameLines > 1) problems.push(`c${ci}:${name}:lines-${nameLines}`);
          }
        }
        return problems;
      });
      expect(issues, `${label}@${vp.width}`).toEqual([]);
    };

    // 默认收起态（三张卡同时检查）
    await checkCards('collapsed');
    await expectNoHorizontalOverflow(page);

    // 展开升帝王增幅全榜，核查埃塞俄比亚与萨拉森依据开合回焦
    const lateBloom = page.locator('#dash-age-windows [data-dash-board="lateBloom"]');
    await lateBloom.locator('.dash-expand-btn').click();
    await expect(lateBloom.locator('.dash-mini-ranking > li')).toHaveCount(33);
    await checkCards('lateBloom-expanded');

    const saracensBtn = lateBloom.locator('li[data-en="Saracens"] .dash-evidence-toggle');
    const beforeRect = await saracensBtn.boundingBox();
    await saracensBtn.click();
    await expect(lateBloom.locator('.dash-row-evidence')).toHaveCount(1);
    await expect(lateBloom.locator('[data-evidence-for="Saracens"]')).toContainText('萨拉森 · 7 项等权平均');
    const evScrollOverflow = await lateBloom.locator('[data-evidence-for="Saracens"] .dash-evidence-scroll').evaluate(
      (el) => el.scrollWidth > el.clientWidth + 1,
    );
    expect(evScrollOverflow, `Saracens evidence scroll@${vp.width}`).toBe(false);
    await expectNoHorizontalOverflow(page);

    await saracensBtn.click();
    await expect(lateBloom.locator('.dash-row-evidence')).toHaveCount(0);
    await expect(saracensBtn).toBeFocused();
    const afterRect = await saracensBtn.boundingBox();
    expect(Math.abs((afterRect?.y ?? 0) - (beforeRect?.y ?? 0))).toBeLessThanOrEqual(2);
    expect(Math.abs((afterRect?.height ?? 0) - (beforeRect?.height ?? 0))).toBeLessThanOrEqual(1);
  }

  // 1280 桌面对照：三卡并排、按钮同行 >= 44px
  await openRoute(page, '/dashboards/civ-model', '#dash-age-windows', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.reload();
  await expect(page.locator('#dash-age-windows')).toBeVisible({ timeout: 15_000 });
  const desk = await page.evaluate(() => {
    const cards = [...document.querySelectorAll<HTMLElement>('#dash-age-windows .dash-subcard')];
    const tops = cards.map((c) => Math.round(c.getBoundingClientRect().top));
    const tiedBtn = document.querySelector<HTMLElement>('#dash-age-windows [data-dash-board="lateBloom"] li[data-en="Saracens"] .dash-evidence-toggle')!;
    const tiedLink = document.querySelector<HTMLElement>('#dash-age-windows [data-dash-board="lateBloom"] li[data-en="Saracens"] .dash-civ-link')!;
    return {
      cardCount: cards.length,
      sameTop: tops.every((t) => Math.abs(t - tops[0]!) <= 2),
      diffY: Math.abs((tiedBtn.getBoundingClientRect().top + tiedBtn.getBoundingClientRect().height / 2) - (tiedLink.getBoundingClientRect().top + tiedLink.getBoundingClientRect().height / 2)),
    };
  });
  expect(desk.cardCount).toBe(3);
  expect(desk.sameTop).toBe(true);
  expect(desk.diffY).toBeLessThanOrEqual(4);
});

test('issue 2572 三榜桌面与中屏对齐、轨道公式、长名与双栏、481/720 防跳动及依据零横溢', async ({ page }) => {
  const auditAgeWindows = (label: string, expBoard?: string) =>
    page.evaluate(async ({ lbl, eb }) => {
      await document.fonts.ready;
      const problems: string[] = [];
      const spread = (xs: number[]) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0);
      const textLines = (el: Element) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        const rects = [...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0);
        return { n: new Set(rects.map((x) => Math.round(x.top))).size, right: rects.length ? Math.max(...rects.map((x) => x.right)) : el.getBoundingClientRect().right };
      };
      for (const card of document.querySelectorAll<HTMLElement>('#dash-age-windows [data-dash-board]')) {
        const board = card.dataset.dashBoard ?? '';
        if (eb && board !== eb) continue;
        const cols = new Map<number, HTMLElement[]>();
        const allFills = new Map<string, { l: number; r: number; w: number; z: number }>();
        for (const li of card.querySelectorAll<HTMLElement>('ol.dash-mini-ranking > li')) {
          const k = Math.round(li.getBoundingClientRect().left / 20);
          cols.set(k, [...(cols.get(k) ?? []), li]);
        }
        for (const [ck, items] of cols) {
          const icoL: number[] = [], nameL: number[] = [], anchorX: number[] = [], scoreR: number[] = [], btnL: number[] = [];
          for (const li of items) {
            const en = li.dataset.en ?? '', w = li.getBoundingClientRect().width;
            const expTr = w < 320 ? w - 188 : w < 384 ? w - 212 : w - 288;
            const main = li.querySelector<HTMLElement>('.dash-mini-main')!;
            const rank = main.querySelector<HTMLElement>('.dash-rank-badge')!.getBoundingClientRect();
            const link = main.querySelector<HTMLElement>('.dash-civ-link')!, span = link.querySelector<HTMLElement>('span')!;
            const ico = link.querySelector<HTMLElement>('.ico')!.getBoundingClientRect(), lr = link.getBoundingClientRect();
            const metrics = main.querySelector<HTMLElement>('.dash-mini-metrics')!;
            const track = metrics.querySelector<HTMLElement>('.dash-score-track, .dash-delta-track')!, tr = track.getBoundingClientRect();
            const zero = track.querySelector<HTMLElement>('.win-bar-zero'), fill = track.querySelector<HTMLElement>('.dash-bar-fill');
            const scoreEl = metrics.querySelector<HTMLElement>(':scope > span > .num')!;
            const br = main.querySelector<HTMLButtonElement>('.dash-evidence-toggle')!.getBoundingClientRect();
            const nm = textLines(span), sc = textLines(scoreEl), st = scoreEl.textContent ?? '';
            if (Math.abs(tr.width - expTr) > 1.5) problems.push(`${lbl}:${board}:${en}:tr ${tr.width.toFixed(1)}!=${expTr.toFixed(1)}`);
            if (nm.n !== 1 || sc.n !== 1) problems.push(`${lbl}:${board}:${en}:wrap ${nm.n}/${sc.n}`);
            if (span.getBoundingClientRect().right > metrics.getBoundingClientRect().left + 0.5 || rank.right > lr.left + 0.5 || metrics.getBoundingClientRect().right > br.left + 0.5) problems.push(`${lbl}:${board}:${en}:overlap`);
            if (br.width < 44 || br.height < 44 || parseFloat(getComputedStyle(span).fontSize) < 12 || parseFloat(getComputedStyle(scoreEl).fontSize) < 12) problems.push(`${lbl}:${board}:${en}:size`);
            if ((board === 'feudal' && /[+−]/.test(st)) || (board === 'castlePeak' && !st.startsWith('−')) || (board === 'lateBloom' && !st.startsWith('+'))) problems.push(`${lbl}:${board}:${en}:sign:${st}`);
            const zc = zero ? zero.getBoundingClientRect().left + zero.getBoundingClientRect().width / 2 : tr.left;
            icoL.push(ico.left); nameL.push(span.getBoundingClientRect().left); anchorX.push(zc); scoreR.push(sc.right); btnL.push(br.left);
            if (fill) { const fr = fill.getBoundingClientRect(); allFills.set(en, { l: fr.left - tr.left, r: fr.right - tr.left, w: fr.width, z: zc - tr.left }); }
          }
          for (const [k, arr] of [['ico', icoL], ['name', nameL], ['anchor', anchorX], ['scoreR', scoreR], ['btn', btnL]] as const) {
            if (spread(arr) > 1) problems.push(`${lbl}:${board}:c${ck}:${k} ${spread(arr).toFixed(2)}`);
          }
        }
        if (board === 'feudal' && (eb === 'feudal' || allFills.size >= 8)) {
          const cu = allFills.get('Cumans'), si = allFills.get('Sicilians'), ar = allFills.get('Armenians');
          if (!cu || !si || !ar || !(cu.w > si.w && si.w > ar.w)) problems.push(`${lbl}:feudal-order`);
        }
        if (board === 'castlePeak' && (eb === 'castlePeak' || allFills.size >= 8)) {
          const ar = allFills.get('Armenians'), kh = allFills.get('Khitans');
          if (!ar || !kh || ar.r > ar.z + 0.5 || kh.r > kh.z + 0.5 || ar.w < kh.w - 0.5) problems.push(`${lbl}:castle-dir`);
        }
        if (board === 'lateBloom' && (eb === 'lateBloom' || allFills.size >= 8)) {
          const bu = allFills.get('Burgundians'), sa = allFills.get('Saracens'), sp = allFills.get('Spanish'), tu = allFills.get('Turks');
          if (!bu || !sa || !sp || !tu || bu.l < bu.z - 0.5 || bu.w < sa.w - 0.5 || spread([sa.r, sp.r, tu.r]) > 1) problems.push(`${lbl}:late-dir`);
        }
      }
      return problems;
    }, { lbl: label, eb: expBoard });

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1440, 1280, 1101, 900, 720, 481] as const) {
      await openRoute(page, '/dashboard', '#dash-age-windows', { viewport: { width, height: 900 }, theme });
      await nextFrames(page, 2);
      expect(await auditAgeWindows(`${theme}@${width}`), `default ${theme}@${width}`).toEqual([]);
      await expectNoHorizontalOverflow(page, `default ${theme}@${width}`);
    }
  }

  for (const width of [1101, 1280] as const) {
    await openRoute(page, '/dashboard', '#dash-age-windows', { viewport: { width, height: 900 }, theme: 'light' });
    const feudal = page.locator('#dash-age-windows [data-dash-board="feudal"]');
    await feudal.locator('.dash-expand-btn').click();
    await nextFrames(page, 2);
    await expect(feudal.locator('ol.dash-mini-ranking > li')).toHaveCount(56);
    expect(await auditAgeWindows(`exp-feudal@${width}`, 'feudal')).toEqual([]);
    await expect(feudal.locator('li[data-en="Ethiopians"] .dash-civ-link')).toContainText('埃塞俄比亚');
    await expect(feudal.locator('li[data-en="Lithuanians"] .dash-tied-badge')).toHaveText('并列');
    expect(await feudal.evaluate((el) => { const [a, b] = el.querySelectorAll<HTMLElement>('ol.dash-mini-ranking > li'); return Math.abs(a!.getBoundingClientRect().top - b!.getBoundingClientRect().top); })).toBeLessThanOrEqual(1);
    const firstBtn = feudal.locator('li').first().locator('.dash-evidence-toggle');
    const nb = await feudal.locator('li').nth(1).boundingBox(), fb = await firstBtn.boundingBox();
    await page.mouse.click(fb!.x + 1, fb!.y + fb!.height / 2);
    await expect(feudal.locator('.dash-row-evidence')).toHaveCount(1);
    expect(Math.abs(((await feudal.locator('li').nth(1).boundingBox())?.height ?? 0) - (nb?.height ?? 0))).toBeLessThanOrEqual(1);
    await firstBtn.press('Enter');
    await expect(feudal.locator('.dash-row-evidence')).toHaveCount(0);
    await expect(firstBtn).toBeFocused();
    await feudal.locator('[data-dash-rank-bar]').getByRole('button', { name: '切换到城堡达峰后回落' }).press('Enter');
    const castle = page.locator('#dash-age-windows [data-dash-board="castlePeak"]');
    await expect(castle.locator('[data-dash-rank-title]')).toBeFocused();
    await expect(castle.locator('ol.dash-mini-ranking > li')).toHaveCount(22);
    expect(await auditAgeWindows(`exp-castle@${width}`, 'castlePeak')).toEqual([]);
    await castle.locator('[data-dash-rank-bar]').getByRole('button', { name: '切换到升帝王增幅' }).press('Enter');
    const late = page.locator('#dash-age-windows [data-dash-board="lateBloom"]');
    await expect(late.locator('[data-dash-rank-title]')).toBeFocused();
    await expect(late.locator('ol.dash-mini-ranking > li')).toHaveCount(33);
    expect(await auditAgeWindows(`exp-late@${width}`, 'lateBloom')).toEqual([]);
    await late.locator('[data-dash-rank-bar]').getByRole('button', { name: '收起升帝王增幅' }).press('Enter');
    await expect(late.locator('[data-dash-collapsed-title]')).toBeFocused();
  }
  for (const theme of ['light', 'dark'] as const) {
    await openRoute(page, '/dashboard', '#dash-age-windows', { viewport: { width: 481, height: 900 }, theme });
    const feudal = page.locator('#dash-age-windows [data-dash-board="feudal"]');
    await feudal.locator('.dash-expand-btn').click();
    await expect(feudal.locator('ol.dash-mini-ranking > li')).toHaveCount(56);
    expect(await auditAgeWindows(`exp-feudal-${theme}@481`, 'feudal')).toEqual([]);
    await feudal.locator('li[data-en="Aztecs"] .dash-evidence-toggle').click();
    const azScroll = feudal.locator('[data-evidence-for="Aztecs"] .dash-evidence-scroll');
    await expect(azScroll).toBeVisible();
    for (const w of [481, 539, 540] as const) {
      await page.setViewportSize({ width: w, height: 900 });
      await nextFrames(page, 2);
      const ov = await azScroll.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
      expect(ov.sw, `Aztecs ${theme}@${w} (${ov.sw}/${ov.cw})`).toBeLessThanOrEqual(ov.cw);
      await expectNoHorizontalOverflow(page, `Aztecs ${theme}@${w}`);
    }
  }
  for (const width of [481, 720] as const) {
    await openRoute(page, '/dashboard', '#dash-age-windows', { viewport: { width, height: 900 }, theme: width === 481 ? 'light' : 'dark' });
    const btn = page.locator('#dash-age-windows [data-dash-board="lateBloom"] li[data-en="Saracens"] .dash-evidence-toggle');
    await btn.scrollIntoViewIfNeeded();
    await btn.focus();
    const beforeTop = await btn.evaluate((el) => el.getBoundingClientRect().top);
    await btn.press('Enter'); await nextFrames(page, 3);
    await expect(page.locator('#dash-age-windows [data-evidence-for="Saracens"]')).toBeVisible(); await expect(btn).toBeFocused();
    expect(Math.abs((await btn.evaluate((el) => el.getBoundingClientRect().top)) - beforeTop), `open jump@${width}`).toBeLessThanOrEqual(1);
    await btn.press('Enter'); await nextFrames(page, 3); await expect(btn).toBeFocused();
    expect(Math.abs((await btn.evaluate((el) => el.getBoundingClientRect().top)) - beforeTop), `close jump@${width}`).toBeLessThanOrEqual(1);
  }
  await openRoute(page, '/dashboards/civ-model', '#dash-age-windows', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.reload();
  await expect(page.locator('#dash-age-windows')).toBeVisible({ timeout: 15_000 });
  expect(await page.locator('#dash-polarization ol.dash-mini-ranking > li').first().evaluate((el) => getComputedStyle(el).containerName)).toBe('none');
  await expectNoHorizontalOverflow(page, 'polarization/eco-cliff@1280');
  await page.setViewportSize({ width: 480, height: 900 }); await nextFrames(page, 2);
  expect(await page.locator('#dash-age-windows ol.dash-mini-ranking > li').first().evaluate((el) => getComputedStyle(el).containerName)).toBe('none');
});
