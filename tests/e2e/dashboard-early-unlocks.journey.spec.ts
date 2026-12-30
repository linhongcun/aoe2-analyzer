/**
 * Dedicated E2E journey for early unlocks layout redesign (issue 2690):
 * 16-combo filter matrix, single shared guide, 31 items / 62 exact hrefs, container-query
 * side-by-side age readouts, mobile top-3 first-screen visibility, Double-Bit Axe round-trip
 * without .ds-grid spacing drift, dual empty-state resets, 4x2 Axe & touch targets, and
 * Ceilings two sub-tabs zero regression.
 */
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectUnobscured44Targets,
  nextFrames,
  openRoute,
  test,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const SHARED_GUIDE = '通用词条显示常规时代，实际解锁位置请查文明科技树。常规时代取全部可用文明中最常见的解锁时代，并列第一时不收录。';
const OLD_CARD_GUIDE = '通用词条显示常规时代，提前解锁请查文明科技树。';
const OLD_TECH_HINT = '点「看文明科技树」可核对提前解锁位置。';

const AGE_OPTS = [
  { value: 'all', label: '全部 31' },
  { value: '1', label: '黑暗 7' },
  { value: '2', label: '封建 11' },
  { value: '3', label: '城堡 13' },
] as const;
const KIND_OPTS = [
  { value: 'all', label: '全部 31' },
  { value: 'building', label: '建筑 1' },
  { value: 'unit', label: '单位 11' },
  { value: 'tech', label: '科技 19' },
] as const;
const MATRIX: Record<string, Record<string, number>> = {
  all: { all: 31, building: 1, unit: 11, tech: 19 },
  '1': { all: 7, building: 0, unit: 1, tech: 6 },
  '2': { all: 11, building: 1, unit: 3, tech: 7 },
  '3': { all: 13, building: 0, unit: 7, tech: 6 },
};

const EXPECTED_ALL_LINKS: readonly (readonly [string, string, string, readonly string[]])[] = [
  ['early:unit:93:Armenians', '长矛兵', '55 / 56', ['#/simulator?u=93&civ=Armenians&age=1&techs=', '#/unit/93']],
  ['early:tech:14:Burgundians', '马轭', '54 / 55', ['#/civ/Burgundians?tab=techtree', '#/tech/14?civ=Burgundians']],
  ['early:tech:55:Burgundians', '金矿开采', '55 / 56', ['#/civ/Burgundians?tab=techtree', '#/tech/55?civ=Burgundians']],
  ['early:tech:202:Burgundians', '双刃斧', '55 / 56', ['#/civ/Burgundians?tab=techtree', '#/tech/202?civ=Burgundians']],
  ['early:tech:213:Burgundians', '独轮推车', '55 / 56', ['#/civ/Burgundians?tab=techtree', '#/tech/213?civ=Burgundians']],
  ['early:tech:278:Burgundians', '石矿开采', '55 / 56', ['#/civ/Burgundians?tab=techtree', '#/tech/278?civ=Burgundians']],
  ['early:tech:906:Burgundians', '钓线', '55 / 56', ['#/civ/Burgundians?tab=techtree', '#/tech/906?civ=Burgundians']],
  ['early:building:49:Cumans', '攻城武器厂', '55 / 56', ['#/building/49?tab=sim&civ=Cumans&age=2&techs=8', '#/building/49']],
  ['early:unit:77:Armenians', '长剑士', '50 / 51', ['#/simulator?u=77&civ=Armenians&age=2&techs=67,74,602', '#/unit/77']],
  ['early:unit:358:Armenians', '长枪兵', '53 / 54', ['#/simulator?u=358&civ=Armenians&age=2&techs=67,74,602', '#/unit/358']],
  ['early:unit:1258:Cumans', '攻城锤', '51 / 52', ['#/simulator?u=1258&civ=Cumans&age=2&techs=', '#/unit/1258']],
  ['early:tech:13:Burgundians', '重犁', '54 / 55', ['#/civ/Burgundians?tab=techtree', '#/tech/13?civ=Burgundians']],
  ['early:tech:48:Burgundians', '篷车', '55 / 56', ['#/civ/Burgundians?tab=techtree', '#/tech/48?civ=Burgundians']],
  ['early:tech:65:Burgundians', '刺网', '55 / 56', ['#/civ/Burgundians?tab=techtree', '#/tech/65?civ=Burgundians']],
  ['early:tech:182:Burgundians', '钻井采金法', '42 / 43', ['#/civ/Burgundians?tab=techtree', '#/tech/182?civ=Burgundians']],
  ['early:tech:203:Burgundians', '弓锯', '55 / 56', ['#/civ/Burgundians?tab=techtree', '#/tech/203?civ=Burgundians']],
  ['early:tech:249:Burgundians', '手推车', '55 / 56', ['#/civ/Burgundians?tab=techtree', '#/tech/249?civ=Burgundians']],
  ['early:tech:279:Burgundians', '钻井采石法', '36 / 37', ['#/civ/Burgundians?tab=techtree', '#/tech/279?civ=Burgundians']],
  ['early:unit:359:Armenians', '长戟兵', '42 / 43', ['#/simulator?u=359&civ=Armenians&age=3&techs=67,68,74,76,215,602', '#/unit/359']],
  ['early:unit:473:Armenians', '双手剑士', '48 / 49', ['#/simulator?u=473&civ=Armenians&age=3&techs=67,68,74,76,215,602,875', '#/unit/473']],
  ['early:unit:567:Armenians', '冠军剑士', '38 / 39', ['#/simulator?u=567&civ=Armenians&age=3&techs=67,68,74,76,215,602,875', '#/unit/567']],
  ['early:unit:5:Bohemians', '火枪手', '22 / 23', ['#/simulator?u=5&civ=Bohemians&age=3&techs=211,212,784', '#/unit/5']],
  ['early:unit:283:Burgundians', '重装骑士', '38 / 39', ['#/simulator?u=283&civ=Burgundians&age=3&techs=39,67,68,81,82', '#/unit/283']],
  ['early:unit:422:Cumans', '中型冲车', '50 / 51', ['#/simulator?u=422&civ=Cumans&age=3&techs=', '#/unit/422']],
  ['early:unit:474:Khitans', '重装骑射手', '26 / 27', ['#/simulator?u=474&civ=Khitans&age=3&techs=39,199,200,211,212,437', '#/unit/474']],
  ['early:tech:47:Bohemians', '化学', '55 / 56', ['#/civ/Bohemians?tab=techtree', '#/tech/47?civ=Bohemians']],
  ['early:tech:12:Burgundians', '轮作', '35 / 36', ['#/civ/Burgundians?tab=techtree', '#/tech/12?civ=Burgundians']],
  ['early:tech:15:Burgundians', '行会', '38 / 39', ['#/civ/Burgundians?tab=techtree', '#/tech/15?civ=Burgundians']],
  ['early:tech:221:Burgundians', '双人锯', '35 / 36', ['#/civ/Burgundians?tab=techtree', '#/tech/221?civ=Burgundians']],
  ['early:tech:377:Jurchens', '攻城技师', '36 / 37', ['#/civ/Jurchens?tab=techtree', '#/tech/377?civ=Jurchens']],
  ['early:tech:436:Persians', '帕提亚战术', '14 / 15', ['#/civ/Persians?tab=techtree', '#/tech/436?civ=Persians']],
];

async function settleAnimations(page: import('@playwright/test').Page) {
  await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
}

async function auditReadoutsAligned(page: import('@playwright/test').Page, label: string) {
  const issues = await page.evaluate(() => {
    const problems: string[] = [];
    const cards = [...document.querySelectorAll<HTMLElement>('#thresholds-early li.ceil-early-card')];
    for (const card of cards) {
      const scope = card.dataset.dashReturnScope ?? '';
      if (card.classList.contains('ds-grid')) problems.push(`${scope}:has-ds-grid`);
      const items = [...card.querySelectorAll<HTMLElement>('.ceil-early-age-item')];
      if (items.length !== 3) {
        problems.push(`${scope}:items-${items.length}`);
        continue;
      }
      const dts = items.map((x) => x.querySelector('dt')!);
      const dds = items.map((x) => x.querySelector('dd')!);
      const ddTops = dds.map((el) => Math.round(el.getBoundingClientRect().top));
      const dtTops = dts.map((el) => Math.round(el.getBoundingClientRect().top));
      if (Math.max(...ddTops) - Math.min(...ddTops) > 2) problems.push(`${scope}:dd-row-drift-${ddTops.join('/')}`);
      if (Math.max(...dtTops) - Math.min(...dtTops) > 2) problems.push(`${scope}:dt-row-drift-${dtTops.join('/')}`);
      for (const el of [...dts, ...dds]) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top))).size;
        if (lines > 1) problems.push(`${scope}:wrapped:${el.textContent?.trim()}`);
        if (parseFloat(getComputedStyle(el).fontSize) < 12) problems.push(`${scope}:font-small:${el.textContent?.trim()}`);
      }
      const cardRect = card.getBoundingClientRect();
      if (card.scrollWidth > card.clientWidth + 1) problems.push(`${scope}:card-overflow`);
      const agesRect = card.querySelector<HTMLElement>('.ceil-early-ages')!.getBoundingClientRect();
      if (agesRect.right > cardRect.right + 1) problems.push(`${scope}:ages-clip`);
    }
    return problems;
  });
  expect(issues, label).toEqual([]);
}

test('16-combo filter matrix, single guide copy, 31 items & 62 exact hrefs', async ({ page }) => {
  await openRoute(page, '/dashboards/early-unlocks', '#thresholds-early', { viewport: { width: 1280, height: 900 } });
  const section = page.locator('#thresholds-early');
  const status = section.locator('[role="status"][aria-atomic="true"]').first();

  // Check group-top copy once & zero card-internal duplicates
  const secText = await section.innerText();
  expect(secText.split(SHARED_GUIDE).length - 1).toBe(1);
  expect(secText).not.toContain(OLD_CARD_GUIDE);
  expect(secText).not.toContain(OLD_TECH_HINT);
  await expect(status).toHaveText('命中 31 / 31 项同时符合时代和类型');
  await expect(section.locator('.ceil-early-counts')).toHaveText('选项按全库 31 项计数1 建筑11 单位19 科技');
  await expect(section.locator('.ceil-early-guide')).toHaveText(SHARED_GUIDE);

  // Verify 31 items, sole-civ sr-only, no-duel hints, and 62 exact hrefs
  const cards = section.locator('li.ceil-early-card');
  await expect(cards).toHaveCount(31);
  const summary = await cards.evaluateAll((els) => {
    const links: { scope: string; text: string; title: string; href: string }[] = [];
    let noDuelCount = 0;
    let pkCount = 0;
    let soleSrCount = 0;
    let badIcons = 0;
    for (const el of els) {
      const scope = el.getAttribute('data-dash-return-scope') ?? '';
      if (el.querySelector('.ceil-early-ahead .sr-only')?.textContent === '仅该文明') soleSrCount++;
      if (el.querySelector('.ceil-early-no-duel')?.textContent === '无合适单挑对照') noDuelCount++;
      for (const ico of el.querySelectorAll('img')) {
        if (ico.getAttribute('alt') !== '') badIcons++;
      }
      for (const a of el.querySelectorAll<HTMLAnchorElement>('.ceil-actions a')) {
        const text = a.textContent?.trim() ?? '';
        if (text.includes('单挑 PK')) pkCount++;
        links.push({ scope, text, title: a.getAttribute('title') ?? '', href: a.getAttribute('href') ?? '' });
      }
    }
    return { totalLinks: links.length, noDuelCount, pkCount, soleSrCount, badIcons, links };
  });
  expect(summary.totalLinks).toBe(62);
  expect(summary.noDuelCount).toBe(12);
  expect(summary.pkCount).toBe(0);
  expect(summary.soleSrCount).toBe(31);
  expect(summary.badIcons).toBe(0);
  expect(summary.links.filter((l) => l.text === '看文明科技树')).toHaveLength(19);
  expect(summary.links.filter((l) => l.text === '科技详情')).toHaveLength(19);
  expect(summary.links.filter((l) => l.text === '提前时代满科模拟')).toHaveLength(12);
  expect(summary.links.filter((l) => l.text === '单位详情')).toHaveLength(11);
  expect(summary.links.filter((l) => l.text === '建筑详情')).toHaveLength(1);
  for (const l of summary.links) {
    if (l.text === '看文明科技树') expect(l.title).toMatch(/^看文明科技树（.+，核对.+的提前解锁位置）$/);
    if (l.text === '科技详情') expect(l.title).toMatch(/^科技详情（.+的效果与费用）$/);
    if (l.text === '提前时代满科模拟') expect(l.title).toMatch(/^提前时代满科模拟（.+，.+）$/);
    if (l.text === '单位详情' || l.text === '建筑详情') expect(l.title).toMatch(/^(?:单位|建筑)详情（.+）$/);
  }

  const actualAll = await cards.evaluateAll((els) =>
    els.map((el) => [
      el.getAttribute('data-dash-return-scope') ?? '',
      el.querySelector('h3')?.textContent?.trim() ?? '',
      el.querySelector('.ceil-early-age-ratio')?.textContent?.trim() ?? '',
      [...el.querySelectorAll('.ceil-actions a')].map((a) => a.getAttribute('href') ?? ''),
    ]),
  );
  expect(actualAll, 'all 31 items and 62 exact hrefs').toEqual(EXPECTED_ALL_LINKS);

  // Check all 16 combinations preserve full-catalog option counts
  for (const age of AGE_OPTS) {
    await section.locator(`[role="radiogroup"][aria-label="解锁时代"] [data-value="${age.value}"]`).click();
    for (const kind of KIND_OPTS) {
      await section.locator('[role="group"][aria-label="类型"]').getByRole('button', { name: kind.label, exact: true }).click();
      const expected = MATRIX[age.value]![kind.value]!;
      await expect(status).toHaveText(`命中 ${expected} / 31 项同时符合时代和类型`);
      await expect(cards).toHaveCount(expected);
      if (expected === 0) await expect(section.locator('.ceil-empty')).toBeVisible();
      // Option labels always show full catalog numbers
      for (const a of AGE_OPTS) {
        await expect(section.locator(`[role="radiogroup"][aria-label="解锁时代"] [data-value="${a.value}"]`)).toContainText(a.label);
      }
      for (const k of KIND_OPTS) {
        await expect(section.locator('[role="group"][aria-label="类型"]').getByRole('button', { name: k.label, exact: true })).toBeVisible();
      }
    }
  }
});

test('side-by-side readouts across breakpoints, compact heights, mobile top-3 visibility & 320px hygiene', async ({ page }) => {
  // Desktop height & 2-col layout checks
  await openRoute(page, '/dashboards/early-unlocks', '#thresholds-early', { viewport: { width: 1440, height: 980 } });
  const listHeight = () =>
    page.locator('#thresholds-early .ceil-early-grid').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.height;
    });
  const d31 = await listHeight();
  expect(d31).toBeLessThan(3752);
  await auditReadoutsAligned(page, 'default@1440');

  await openRoute(page, '/dashboards/early-unlocks?age=1&kind=tech', '#thresholds-early', { viewport: { width: 1440, height: 980 } });
  const d6 = await listHeight();
  expect(d6).toBeLessThan(694);
  await auditReadoutsAligned(page, 'dark-tech@1440');

  // Container query transition around 425px (901px 2-col cards <= 425px inner, 900px 1-col > 425px inner)
  await page.setViewportSize({ width: 901, height: 900 });
  await nextFrames(page, 2);
  expect(await page.locator('.ceil-early-age-item').first().evaluate((el) => getComputedStyle(el).display)).toBe('grid');
  await auditReadoutsAligned(page, 'dark-tech@901');
  await expectNoHorizontalOverflow(page, 'dark-tech@901');

  await page.setViewportSize({ width: 900, height: 900 });
  await nextFrames(page, 2);
  expect(await page.locator('.ceil-early-age-item').first().evaluate((el) => getComputedStyle(el).display)).toBe('flex');
  await auditReadoutsAligned(page, 'dark-tech@900');

  await page.setViewportSize({ width: 480, height: 900 });
  await nextFrames(page, 2);
  expect(await page.locator('.ceil-early-age-item').first().evaluate((el) => getComputedStyle(el).display)).toBe('grid');
  await auditReadoutsAligned(page, 'dark-tech@480');
  await expectNoHorizontalOverflow(page, 'dark-tech@480');

  // Mobile 390, 360 & ultra-narrow 320 checks
  for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    await openRoute(page, '/dashboards/early-unlocks', '#thresholds-early', { viewport: vp });
    const m31 = await listHeight();
    expect(m31, `default31@${vp.width}`).toBeLessThan(11387);
    await auditReadoutsAligned(page, `default@${vp.width}`);

    await openRoute(page, '/dashboards/early-unlocks?age=1&kind=tech', '#thresholds-early', { viewport: vp });
    const m6 = await listHeight();
    expect(m6, `tech6@${vp.width}`).toBeLessThan(2195);
    await auditReadoutsAligned(page, `tech6@${vp.width}`);

    // Align Yoke card top to y=78 and assert all top 3 cards (including Double-Bit Axe primary link) fit in viewport
    await page.evaluate(() => {
      const first = document.querySelector<HTMLElement>('li.ceil-early-card');
      if (first) window.scrollBy(0, first.getBoundingClientRect().top - 78);
    });
    await nextFrames(page, 2);
    const top3 = await page.locator('#thresholds-early li.ceil-early-card').evaluateAll((els) =>
      els.slice(0, 3).map((el) => {
        const r = el.getBoundingClientRect();
        const mode = el.querySelector<HTMLElement>('.ceil-early-age-mode')!.getBoundingClientRect();
        const primary = el.querySelector<HTMLElement>('.ceil-action.primary')!.getBoundingClientRect();
        return {
          zh: el.querySelector('h3')?.textContent?.trim(),
          top: r.top,
          bottom: r.bottom,
          modeBottom: mode.bottom,
          primaryBottom: primary.bottom,
        };
      }),
    );
    expect(top3.map((x) => x.zh)).toEqual(['马轭', '金矿开采', '双刃斧']);
    for (const c of top3) {
      expect(c.bottom, `${c.zh}@${vp.width}`).toBeLessThanOrEqual(vp.height);
      expect(c.modeBottom, `${c.zh} mode@${vp.width}`).toBeLessThanOrEqual(vp.height);
      expect(c.primaryBottom, `${c.zh} primary@${vp.width}`).toBeLessThanOrEqual(vp.height);
    }
  }

  await openRoute(page, '/dashboards/early-unlocks?age=1&kind=tech', '#thresholds-early', { viewport: { width: 320, height: 800 } });
  await expectNoHorizontalOverflow(page, 'dark-tech@320');
  await expectNoWrappedNums(page, '#thresholds-early', 'dark-tech@320');
  await auditReadoutsAligned(page, 'dark-tech@320');
});

test('Double-Bit Axe tech-tree round-trip keeps 6 items, focus & zero spacing drift; empty states reset focus', async ({ page }) => {
  for (const [vp, theme] of [
    [{ width: 1280, height: 900 }, 'light'],
    [{ width: 360, height: 800 }, 'dark'],
  ] as const) {
    await openRoute(page, '/dashboards/early-unlocks', '#thresholds-early', { viewport: vp, theme });
    await page.locator('[role="radiogroup"][aria-label="解锁时代"] [data-value="1"]').click();
    await page.locator('[role="group"][aria-label="类型"]').getByRole('button', { name: '科技 19', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboards\/early-unlocks\?age=1&kind=tech$/);
    await expect(page.locator('#thresholds-early li.ceil-early-card')).toHaveCount(6);

    const axeLink = page.locator('li.ceil-early-card[data-dash-return-scope="early:tech:202:Burgundians"] .ceil-action.primary');
    await axeLink.scrollIntoViewIfNeeded();
    await nextFrames(page, 2);
    const before = await axeLink.evaluate((el) => {
      const card = el.closest<HTMLElement>('li.ceil-early-card')!;
      return { y: el.getBoundingClientRect().top, gap: parseFloat(getComputedStyle(card).rowGap), hasDsGrid: card.classList.contains('ds-grid') };
    });
    expect(before.hasDsGrid).toBe(false);

    await axeLink.click();
    await expect(page).toHaveURL(/#\/civ\/Burgundians#techtree$/);
    await expect(page.locator('#civ-techtree, .techtree, main')).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(150);

    await page.goBack();
    await expect(page).toHaveURL(/\/dashboards\/early-unlocks\?age=1&kind=tech$/);
    await expect(page.locator('#thresholds-early li.ceil-early-card')).toHaveCount(6);
    await expect(axeLink).toBeFocused();
    await nextFrames(page, 3);
    const after = await axeLink.evaluate((el) => {
      const card = el.closest<HTMLElement>('li.ceil-early-card')!;
      return { y: el.getBoundingClientRect().top, gap: parseFloat(getComputedStyle(card).rowGap), hasDsGrid: card.classList.contains('ds-grid') };
    });
    expect(after.hasDsGrid).toBe(false);
    expect(Math.abs(after.gap - before.gap), `gap drift ${theme}@${vp.width}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.y - before.y), `link y drift ${theme}@${vp.width}`).toBeLessThanOrEqual(1);
  }

  // Dual empty states: click & pure-keyboard reset keep 解锁时代 -> 全部 unobscured and hit-testable (issue 2690)
  const assertAgeAllUnobscured = async (label: string) => {
    await expect(page).toHaveURL(/#\/dashboards\/early-unlocks$/);
    await expect(page.locator('#thresholds-early li.ceil-early-card')).toHaveCount(31);
    const ageAll = page.locator('[role="radiogroup"][aria-label="解锁时代"] [data-value="all"]');
    await expect(ageAll).toBeFocused();
    await nextFrames(page, 3);
    const probe = await ageAll.evaluate((btn) => {
      const r = btn.getBoundingClientRect();
      const topbar = document.querySelector<HTMLElement>('header.topbar');
      const topbarBottom = topbar ? topbar.getBoundingClientRect().bottom : 0;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const checkHit = (y: number) => {
        const hit = document.elementFromPoint(cx, y);
        return {
          ok: Boolean(hit && (hit === btn || btn.contains(hit))),
          tag: hit ? `${hit.tagName.toLowerCase()}${hit.className ? `.${String(hit.className).trim().split(/\s+/)[0]}` : ''}` : 'null',
        };
      };
      return {
        isActive: document.activeElement === btn,
        scrollY: Math.round(window.scrollY * 10) / 10,
        top: Math.round(r.top * 100) / 100,
        bottom: Math.round(r.bottom * 100) / 100,
        topbarBottom: Math.round(topbarBottom * 100) / 100,
        innerHeight: window.innerHeight,
        topEdge: checkHit(r.top + 3),
        center: checkHit(cy),
        bottomEdge: checkHit(r.bottom - 3),
      };
    });
    expect(probe.isActive, `${label} activeElement`).toBe(true);
    expect(probe.top, `${label} top>${probe.topbarBottom + 2} (${JSON.stringify(probe)})`).toBeGreaterThan(probe.topbarBottom + 2);
    expect(probe.bottom, `${label} bottom<=${probe.innerHeight}`).toBeLessThanOrEqual(probe.innerHeight);
    expect(probe.topEdge.ok, `${label} topEdge hit=${probe.topEdge.tag}`).toBe(true);
    expect(probe.center.ok, `${label} center hit=${probe.center.tag}`).toBe(true);
    expect(probe.bottomEdge.ok, `${label} bottomEdge hit=${probe.bottomEdge.tag}`).toBe(true);
    console.log(`[reset-probe] ${label} scrollY=${probe.scrollY} topbar=${probe.topbarBottom} btn=${probe.top}..${probe.bottom} hits=${probe.topEdge.tag}/${probe.center.tag}/${probe.bottomEdge.tag}`);
  };

  for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    for (const ageSpec of [
      { ageVal: '1', key: 'ArrowRight', resetKey: 'Enter' },
      { ageVal: '3', key: 'End', resetKey: 'Space' },
    ] as const) {
      // Direct click reset (light)
      await openRoute(page, `/dashboards/early-unlocks?age=${ageSpec.ageVal}&kind=building`, '#thresholds-early', { viewport: vp, theme: 'light' });
      await expect(page.locator('#thresholds-early [role="status"][aria-atomic="true"]')).toHaveText('命中 0 / 31 项同时符合时代和类型');
      const emptyClick = page.locator('#thresholds-early .ceil-empty');
      await expect(emptyClick).toContainText('当前筛选暂无提前解锁条目');
      await expect(emptyClick).toContainText('请切换解锁时代或类型查看其他结果。');
      await emptyClick.getByRole('button', { name: '重置筛选' }).click();
      await assertAgeAllUnobscured(`click age=${ageSpec.ageVal} light@${vp.width}`);

      // Pure keyboard reset from top of page (dark)
      await openRoute(page, '/dashboards/early-unlocks', '#thresholds-early', { viewport: vp, theme: 'dark' });
      await page.evaluate(() => window.scrollTo(0, 0));
      const ageAll = page.locator('[role="radiogroup"][aria-label="解锁时代"] [data-value="all"]');
      for (let i = 0; i < 40; i++) {
        if (await ageAll.evaluate((el) => document.activeElement === el)) break;
        await page.keyboard.press('Tab');
      }
      await expect(ageAll).toBeFocused();
      await page.keyboard.press(ageSpec.key);
      await expect(page).toHaveURL(new RegExp(`\\/dashboards\\/early-unlocks\\?age=${ageSpec.ageVal}$`));
      const buildingBtn = page.locator('[role="group"][aria-label="类型"]').getByRole('button', { name: '建筑 1', exact: true });
      for (let i = 0; i < 8; i++) {
        if (await buildingBtn.evaluate((el) => document.activeElement === el)) break;
        await page.keyboard.press('Tab');
      }
      await expect(buildingBtn).toBeFocused();
      await page.keyboard.press('Space');
      await expect(page.locator('#thresholds-early [role="status"][aria-atomic="true"]')).toHaveText('命中 0 / 31 项同时符合时代和类型');
      const resetBtn = page.locator('#thresholds-early .ceil-empty').getByRole('button', { name: '重置筛选' });
      for (let i = 0; i < 10; i++) {
        if (await resetBtn.evaluate((el) => document.activeElement === el)) break;
        await page.keyboard.press('Tab');
      }
      await expect(resetBtn).toBeFocused();
      await page.keyboard.press(ageSpec.resetKey);
      await assertAgeAllUnobscured(`kbd(${ageSpec.resetKey}) age=${ageSpec.ageVal} dark@${vp.width}`);
    }
  }

  for (const vp of [{ width: 1440, height: 980 }, { width: 1280, height: 900 }] as const) {
    await openRoute(page, '/dashboards/early-unlocks?age=1&kind=building', '#thresholds-early', { viewport: vp, theme: 'light' });
    await page.locator('#thresholds-early .ceil-empty').getByRole('button', { name: '重置筛选' }).click();
    await assertAgeAllUnobscured(`click age=1 light@${vp.width}`);
    await openRoute(page, '/dashboards/early-unlocks?age=3&kind=building', '#thresholds-early', { viewport: vp, theme: 'dark' });
    const resetDesk = page.locator('#thresholds-early .ceil-empty').getByRole('button', { name: '重置筛选' });
    await resetDesk.focus();
    await page.keyboard.press('Enter');
    await assertAgeAllUnobscured(`kbd(Enter) age=3 dark@${vp.width}`);
  }
});

test('4x2 themes: zero overflow, no wrapped nums, 44px touch targets, Axe WCAG 2.1 AA & Ceilings zero regression', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    for (const vp of [
      { width: 1440, height: 980 },
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
      { width: 360, height: 800 },
    ] as const) {
      await openRoute(page, '/dashboards/early-unlocks', '#thresholds-early', { viewport: vp, theme });
      await settleAnimations(page);
      await expectNoHorizontalOverflow(page, `early31 ${theme}@${vp.width}`);
      await expectNoWrappedNums(page, '#thresholds-early', `early31 ${theme}@${vp.width}`);
      await expectUnobscured44Targets(page.locator('#thresholds-early .ceil-controls button, #thresholds-early .ceil-action'), `early31 targets ${theme}@${vp.width}`);
      if (vp.width === 1280 || vp.width === 360) {
        await expectAxeClean(page, { include: '#dashboard', tags: AXE_TAGS, label: `early31 axe ${theme}@${vp.width}` });
      }
      await openRoute(page, '/dashboards/early-unlocks?age=1&kind=tech', '#thresholds-early', { viewport: vp, theme });
      await settleAnimations(page);
      await expectNoHorizontalOverflow(page, `early6 ${theme}@${vp.width}`);
      await expectNoWrappedNums(page, '#thresholds-early', `early6 ${theme}@${vp.width}`);
      await expectUnobscured44Targets(page.locator('#thresholds-early .ceil-action'), `early6 targets ${theme}@${vp.width}`);
    }
  }

  // Ceilings two sub-tabs zero regression after splitting comma selectors in ceilings.css
  for (const theme of ['light', 'dark'] as const) {
    for (const vp of [{ width: 1280, height: 900 }, { width: 360, height: 800 }] as const) {
      await openRoute(page, '/dashboards/ceilings', '#thresholds-range', { viewport: vp, theme });
      await applyTheme(page, theme);
      await settleAnimations(page);
      await expectNoHorizontalOverflow(page, `ceilings-range ${theme}@${vp.width}`);
      await expectNoWrappedNums(page, '#thresholds-range', `ceilings-range ${theme}@${vp.width}`);
      if (vp.width === 1280) {
        await expectAxeClean(page, { include: '#dashboard', tags: AXE_TAGS, label: `ceilings-range axe ${theme}` });
      }

      await openRoute(page, '/dashboards/ceilings?sub=dominance', '#thresholds-dominance', { viewport: vp, theme });
      await applyTheme(page, theme);
      await settleAnimations(page);
      await expectNoHorizontalOverflow(page, `ceilings-dom ${theme}@${vp.width}`);
      await expectNoWrappedNums(page, '#thresholds-dominance', `ceilings-dom ${theme}@${vp.width}`);
      const civStatsCols = await page.locator('#thresholds-dominance .ceil-civ-stats').first().evaluate((el) =>
        getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length,
      );
      expect(civStatsCols, `ceil-civ-stats cols ${theme}@${vp.width}`).toBe(3);
      if (vp.width === 1280) {
        await expectAxeClean(page, { include: '#dashboard', tags: AXE_TAGS, label: `ceilings-dom axe ${theme}` });
      }
    }
  }
});
