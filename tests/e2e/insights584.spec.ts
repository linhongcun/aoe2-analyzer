// Issue 584 / 1649：单位页固定洞察槽（insight-slot）与文明页精准内联轻注（civ-inline-note）E2E 验收。
// 单位页保留固定洞察槽与空态「暂无」；文明页移除 #insights 独立章节，5 国通用短句精准内联至对应加成/套件挂点。
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const AMBER = 'rgb(117, 90, 31)';
const RANGE = `\u2192`;
const RATHA_FOODLESS = '无粮骑兵 UU（对照骑士线）。';
const RATHA_TRAINING_NOTE = '训练不消耗食物。';
const SAXONS_STONE_NOTE = '资源点建成得石，利于早塔/防塔爆。石矿挖尽后，每 100 木建点固定换 10 石、35 食，不受市场涨价影响，支撑前线塔堡推进与修防。';
const SEVEN_CHAPTERS = ['身份', '加成', '套件', '科技树', '更新日志', '推荐阵容', '工具'];

async function openDetail(page: Page, hash: string, title: RegExp, width = 1280) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`./#${hash}`);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}

function slot(page: Page) {
  return page.getByTestId('insight-slot');
}

async function expectFixedSlot(page: Page) {
  const region = slot(page);
  await expect(region).toHaveCount(1);
  await expect(region).toBeVisible();
  await expect(page.locator('aside.dside').getByTestId('insight-slot')).toHaveCount(0);
  await expect(region.getByRole('heading', { level: 2, name: '鲜为人知' })).toBeVisible();
  const facts = await region.evaluate((el) => {
    const labelId = el.getAttribute('aria-labelledby');
    const heading = labelId ? el.querySelector(`#${CSS.escape(labelId)}`) : null;
    const title = el.querySelector('h2');
    const border = getComputedStyle(el).borderTopColor;
    return {
      tag: el.tagName,
      inMain: !!el.closest('.dmain'),
      inSide: !!el.closest('aside.dside'),
      inDetails: !!el.closest('details'),
      inDesc: !!el.closest('p.desc'),
      labelled: heading?.textContent?.trim() ?? '',
      titlePx: title ? Number.parseFloat(getComputedStyle(title).fontSize) : 0,
      border,
      links: el.querySelectorAll('a').length,
    };
  });
  expect(facts).toMatchObject({
    tag: 'SECTION',
    inMain: true,
    inSide: false,
    inDetails: false,
    inDesc: false,
    labelled: '鲜为人知',
    links: 0,
  });
  expect(facts.titlePx).toBeGreaterThanOrEqual(18);
  expect(facts.border).not.toBe(AMBER);
  return region;
}

async function expectEmpty(region: Locator) {
  const empty = region.getByTestId('insight-empty');
  await expect(empty).toBeVisible();
  await expect(empty).toHaveText('暂无');
  await expect(region.getByTestId('insight-item')).toHaveCount(0);
  await expect(region).not.toContainText('敬请期待');
  const px = await empty.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  expect(px).toBeGreaterThanOrEqual(15);
}

async function leaveAndReturn(page: Page, otherTab: string) {
  await page.getByRole('tab', { name: otherTab, exact: true }).click();
  await expect(page.getByRole('tab', { name: '概览', exact: true })).toHaveAttribute('aria-selected', 'false');
  await page.getByRole('tab', { name: '概览', exact: true }).click();
  await expect(page.getByRole('tab', { name: '概览', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(slot(page)).toBeVisible();
  await expect(slot(page).locator('details')).toHaveCount(0);
}

async function expectList(region: Locator, minimumItems = 2) {
  await expect(region.getByTestId('insight-empty')).toHaveCount(0);
  await expect(region).not.toContainText('暂无');
  const items = region.getByTestId('insight-item');
  const count = await items.count();
  expect(count).toBeGreaterThanOrEqual(minimumItems);
  const texts: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const item = items.nth(index);
    await expect(item).toBeVisible();
    const facts = await item.evaluate((el) => ({
      tag: el.tagName,
      parent: el.parentElement?.tagName ?? '',
      px: Number.parseFloat(getComputedStyle(el).fontSize),
    }));
    expect(facts.tag).toBe('LI');
    expect(facts.parent).toBe('UL');
    expect(facts.px).toBeGreaterThanOrEqual(15);
    texts.push((await item.innerText()).replace(/\s+/g, ' ').trim());
  }
  await expect(region.locator('ul')).toHaveCount(1);
  return texts;
}

async function expectNoHScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function slotShell(page: Page) {
  return slot(page).evaluate((el) => {
    const style = getComputedStyle(el);
    const heading = el.querySelector('h2');
    const list = el.querySelector(':scope > ul');
    const listStyle = list ? getComputedStyle(list) : null;
    return {
      className: el.className,
      pad: style.padding,
      radius: style.borderRadius,
      borderWidth: style.borderTopWidth,
      marginBottom: style.marginBottom,
      heading: heading?.textContent?.trim() ?? '',
      headingPx: heading ? Number.parseFloat(getComputedStyle(heading).fontSize) : 0,
      childTags: [...el.children].map((child) => child.tagName).join(','),
      listDisplay: listStyle?.display ?? '',
      listGap: listStyle?.gap ?? '',
    };
  });
}

async function unitNeighbors(page: Page) {
  return page.evaluate(() => {
    const cost = document.querySelector('section[aria-label="造价与生产"]');
    const insight = document.querySelector('[data-testid="insight-slot"]');
    const stats = document.querySelector('section[aria-label="基础属性"]');
    return { underCost: !!cost && cost.nextElementSibling === insight, aboveStats: !!insight && insight.nextElementSibling === stats };
  });
}

async function expectNowrap(region: Locator, pattern: RegExp) {
  const host = region.locator('.nw').filter({ hasText: pattern }).first();
  await expect(host).toBeVisible();
  const metrics = await host.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
    const style = getComputedStyle(el);
    return { lines: lines.size, nowrap: style.whiteSpace === 'nowrap' || style.whiteSpace === 'pre' };
  });
  expect(metrics.lines).toBeLessThanOrEqual(1);
  expect(metrics.nowrap).toBe(true);
}

async function expectRathaTrainingCost(page: Page) {
  const cost = page.locator('section[aria-label="造价与生产"]');
  for (const resource of ['木材', '黄金']) {
    await expect(cost.locator('.res').filter({ has: page.getByRole('img', { name: resource, exact: true }) })).toHaveText('60');
  }
  await expect(cost.getByRole('img', { name: '食物', exact: true })).toHaveCount(0);
  await expectEmpty(slot(page));
  expect(await unitNeighbors(page)).toEqual({ underCost: true, aboveStats: true });
  return cost;
}

test('unit 38 骑士：造价与生产正下方有空槽「暂无」', async ({ page }) => {
  await openDetail(page, '/unit/38', /骑士/);
  const region = await expectFixedSlot(page);
  await expectEmpty(region);
  expect(await unitNeighbors(page)).toEqual({ underCost: true, aboveStats: true });
  await expectNoHScroll(page);
  await leaveAndReturn(page, '相关');
  await expectEmpty(slot(page));
});

test('civ Franks 法兰克：统一 7 章节，无独立洞察章节与内联轻注', async ({ page }) => {
  await openDetail(page, '/civ/Franks', /法兰克/);
  await expect(slot(page)).toHaveCount(0);
  await expect(page.getByTestId('insight-empty')).toHaveCount(0);
  await expect(page.locator('#insights')).toHaveCount(0);
  await expect(page.getByTestId('civ-inline-note')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '本页章节' }).locator('a')).toHaveText(SEVEN_CHAPTERS);
  await expectNoHScroll(page);
});

test('unit 2705 扈从部队：种子标枪 + 无粮步兵，不留驻扎句', async ({ page }) => {
  await openDetail(page, '/unit/2705', /扈从部队/);
  const region = await expectFixedSlot(page);
  const texts = await expectList(region);
  const body = texts.join('\n');
  expect(texts.some((text) => text.includes('近战前自带投掷标枪') && text.includes('无粮') && /80\s*木/.test(text) && /35\s*金/.test(text))).toBe(true);
  expect(texts).toHaveLength(2);
  expect(body).not.toMatch(/驻扎|基础箭|\+100%/);
  expect(texts.some((text) => text.includes('无粮步兵（对照火矛兵）'))).toBe(true);
  expect(body).not.toContain('等同步弓单兵必加');
  expect(body).not.toMatch(/第一个|第二个|全游戏第一个/);
  await expect(region.locator('.num').filter({ hasText: /^80$/ })).toHaveCount(1);
  await expect(region.locator('.num').filter({ hasText: /^35$/ })).toHaveCount(1);
  await expectNowrap(region, /80\s*木/);
  await expectNowrap(region, /35\s*金/);
  expect(await unitNeighbors(page)).toEqual({ underCost: true, aboveStats: true });
  await leaveAndReturn(page, '相关');
  await expect(slot(page).getByTestId('insight-item').filter({ hasText: '无粮步兵（对照火矛兵）' })).toBeVisible();
});

for (const [id, title] of [
  [2705, /扈从部队/],
  [2706, /精锐扈从部队/],
] as const) {
  test(`unit ${id} 概览明确基础标枪无需先研远程科技`, async ({ page }) => {
    await openDetail(page, `/unit/${id}`, title);
    const region = await expectFixedSlot(page);
    const texts = await expectList(region);
    expect(texts).toHaveLength(2);
    expect(texts[0]).toContain('近战前自带投掷标枪');
    expect(texts[1]).toBe('无粮步兵（对照火矛兵）。');
    expect(texts.join('\n')).not.toMatch(/驻扎|基础箭|第一个|第二个/);
    expect(await unitNeighbors(page)).toEqual({ underCost: true, aboveStats: true });
    await expectNowrap(region, /80\s*木/);
    await expectNowrap(region, /35\s*金/);
    await expect(region.getByTestId('insight-item').first()).toContainText('无需先研远程科技');
    await leaveAndReturn(page, '相关');
    await expect(slot(page)).toContainText('无需先研远程科技');
    expect((await new AxeBuilder({ page }).include('[data-testid="insight-slot"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
    await expectNoHScroll(page);
  });
}

test('unit 73 / 559 诸葛弩：多箭与 0 近战，不成攻城克制', async ({ page }) => {
  await openDetail(page, '/unit/73', /^诸葛弩/);
  const region = await expectFixedSlot(page);
  const texts = await expectList(region);
  expect(texts).toEqual(['非精锐每轮 3 箭、精锐 5 箭；次级弹含 0 近战，对负甲冲车有额外咬伤。', '成群可远程磨掉冲车突袭。']);
  expect(texts.join('\n')).not.toMatch(/攻城加成|克制冲车|不怕冲车|绝对反制/);
  await expect(region.locator('.num').filter({ hasText: /^3$/ })).toHaveCount(1);
  await expect(region.locator('.num').filter({ hasText: /^5$/ })).toHaveCount(1);
  await expect(region.locator('.num').filter({ hasText: /^0$/ })).toHaveCount(1);
  await expectNowrap(region, /3\s*箭/);
  await expectNowrap(region, /5\s*箭/);
  await expectNowrap(region, /0\s*近战/);
  expect(await unitNeighbors(page)).toEqual({ underCost: true, aboveStats: true });
  await leaveAndReturn(page, '相关');
  await expect(slot(page).getByTestId('insight-item').filter({ hasText: '成群可远程磨掉冲车突袭。' })).toBeVisible();

  await openDetail(page, '/unit/559', /精锐诸葛弩/);
  const eliteTexts = await expectList(await expectFixedSlot(page));
  expect(eliteTexts).toEqual(['非精锐每轮 3 箭、精锐 5 箭；次级弹含 0 近战，对负甲冲车有额外咬伤。', '成群可远程磨掉冲车突袭。']);
  expect(eliteTexts.join('\n')).not.toMatch(/攻城加成|克制冲车|不怕冲车|绝对反制/);
});

test('civ Persians 波斯：城镇中心血量轻注精准内联至对应加成行，无独立洞察章节', async ({ page }) => {
  await openDetail(page, '/civ/Persians', /波斯/);
  await expect(page.locator('#insights')).toHaveCount(0);
  await expect(slot(page)).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '本页章节' }).locator('a')).toHaveText(SEVEN_CHAPTERS);
  const note = page.locator('#bonuses li[data-bonus="1"] [data-testid="civ-inline-note"]');
  await expect(note).toHaveCount(1);
  await expect(note).toHaveAttribute('data-anchor-kind', 'bonus');
  await expect(note.getByTestId('civ-inline-note-item')).toHaveText([`城镇中心 2400${RANGE}4800 血（同砌体与城堡基础齐），可当前线伪城堡。`]);
  await expect(note).not.toContainText(/火力等于城堡|绝对反制|免黄金|免费弓/);
  await expect(note.locator('.num').filter({ hasText: /^2400$/ })).toHaveCount(1);
  await expect(note.locator('.num').filter({ hasText: /^4800$/ })).toHaveCount(1);
  await expectNowrap(note, new RegExp(`2400${RANGE}4800\\s*血`));
  expect(await note.evaluate((el) => !el.closest('a'))).toBe(true);
});

for (const [id, name] of [
  [1759, /^战车/],
  [1761, /精锐战车/],
] as const) {
  test(`unit ${id} 战车：固定槽为空，造价区明确训练不消耗食物`, async ({ page }) => {
    await openDetail(page, `/unit/${id}`, name);
    const region = await expectFixedSlot(page);
    await expectEmpty(region);
    await expect(region).not.toContainText(RATHA_FOODLESS);
    const cost = await expectRathaTrainingCost(page);
    await expect(cost.getByText(RATHA_TRAINING_NOTE, { exact: true })).toBeVisible();
    await page.getByRole('radio', { name: id === 1759 ? '精锐' : '普通', exact: true }).click();
    const swapped = await expectRathaTrainingCost(page);
    await expect(swapped.getByText(RATHA_TRAINING_NOTE, { exact: true })).toBeVisible();
    await leaveAndReturn(page, '相关');
    await expect(page.locator('section[aria-label="造价与生产"]').getByText(RATHA_TRAINING_NOTE, { exact: true })).toBeVisible();
    await expectNoHScroll(page);
  });
}

for (const [id, name] of [
  [38, /^骑士/],
  [1962, /^战车/],
  [39, /^骑射手/],
] as const) {
  test(`unit ${id} 不误显示战车无粮训练提示`, async ({ page }) => {
    await openDetail(page, `/unit/${id}`, name);
    await expect(page.locator('section[aria-label="造价与生产"]')).toBeVisible();
    await expect(page.getByText(RATHA_TRAINING_NOTE, { exact: true })).toHaveCount(0);
  });
}

test('unit 1761 精锐战车升级研究仍显示800食物、800木材与45秒', async ({ page }) => {
  await openDetail(page, '/unit/1761', /精锐战车/);
  await expectRathaTrainingCost(page);
  const upgrade = page.locator('section#ediff[aria-label="精锐升级"]');
  for (const resource of ['食物', '木材']) {
    await expect(upgrade.locator('.res').filter({ has: page.getByRole('img', { name: resource, exact: true }) })).toHaveText('800');
  }
  await expect(upgrade).toContainText('45s');
});

test('civ Bengalis 孟加拉：战车轻注精准内联于独特单位行下方兄弟位，不嵌进链接', async ({ page }) => {
  await openDetail(page, '/civ/Bengalis', /孟加拉/);
  await expect(page.locator('#insights')).toHaveCount(0);
  await expect(slot(page)).toHaveCount(0);
  await expect(page.getByTestId('insight-empty')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '本页章节' }).locator('a')).toHaveText(SEVEN_CHAPTERS);
  const note = page.locator('#kit [data-testid="civ-unique-units"] [data-testid="civ-inline-note"]');
  await expect(note).toHaveCount(1);
  await expect(note).toHaveAttribute('data-anchor-kind', 'kit');
  await expect(note.getByTestId('civ-inline-note-item')).toHaveText(['战车造价无粮（60 木 + 60 金）。', RATHA_FOODLESS]);
  await expect(note).not.toContainText('第一个');
  await expectNowrap(note, /60\s*木/);
  await expectNowrap(note, /60\s*金/);
  expect(await note.evaluate((el) => !el.closest('a') && el.previousElementSibling?.tagName === 'A')).toBe(true);
  await expectNoHScroll(page);
});

test('单位页有内容洞察共用外壳，空槽收敛为紧凑状态行', async ({ page }) => {
  await openDetail(page, '/unit/73', /^诸葛弩/);
  const chuKoNu = await slotShell(page);
  await expect(slot(page).getByTestId('insight-item')).toHaveCount(2);
  await openDetail(page, '/unit/2705', /扈从部队/);
  const hearth = await slotShell(page);
  await expect(slot(page).getByTestId('insight-item')).toHaveCount(2);
  expect(hearth.childTags).toBe('H2,UL');
  expect(hearth.listDisplay).toBe('flex');
  expect(hearth).toEqual(chuKoNu);
  expect(await unitNeighbors(page)).toEqual({ underCost: true, aboveStats: true });
  await openDetail(page, '/unit/1759', /^战车/);
  const empty = await slotShell(page);
  await expectEmpty(slot(page));
  expect(empty.childTags).toBe('H2,P');
  expect(empty.heading).toBe(hearth.heading);
  expect(empty.headingPx).toBe(hearth.headingPx);
  const compact = await slot(page).evaluate((el) => ({ height: el.getBoundingClientRect().height, shadow: getComputedStyle(el).boxShadow }));
  expect(compact.height).toBeLessThanOrEqual(56);
  expect(compact.shadow).toBe('none');
  expect(empty.borderWidth).toBe('0px');
  await expectNoHScroll(page);
});

test('civ Saxons 与 Vietnamese：均统一 7 章节且无 #insights；撒克逊内联轻注、越南无游牧地图机制导流', async ({ page }) => {
  await openDetail(page, '/civ/Saxons', /撒克逊/);
  await expect(page.locator('#insights')).toHaveCount(0);
  await expect(slot(page)).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '本页章节' }).locator('a')).toHaveText(SEVEN_CHAPTERS);
  const saxonBonus = page.locator('#bonuses li[data-bonus="0"]');
  await expect(saxonBonus).toContainText('+35');
  await expect(saxonBonus).toContainText('+10');
  await expect(saxonBonus).not.toContainText('+50');
  const saxonNote = saxonBonus.locator('[data-testid="civ-inline-note"]');
  await expect(saxonNote).toHaveCount(1);
  await expect(saxonNote.getByTestId('civ-inline-note-item')).toHaveText([SAXONS_STONE_NOTE]);
  await expectNowrap(saxonNote, /100\s*木/);
  await expectNowrap(saxonNote, /10\s*石/);
  await expectNowrap(saxonNote, /35\s*食/);
  expect(await saxonNote.evaluate((el) => !el.closest('a'))).toBe(true);

  await openDetail(page, '/civ/Vietnamese', /越南/);
  await expect(page.locator('#insights')).toHaveCount(0);
  await expect(slot(page)).toHaveCount(0);
  await expect(page.getByTestId('nomad-reveal')).toHaveCount(0);
  await expect(page.getByTestId('civ-inline-note')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '本页章节' }).locator('a')).toHaveText(SEVEN_CHAPTERS);
  await expect(page.getByTestId('civ-tool-map-nomad')).toHaveCount(0);
});

for (const theme of ['light', 'dark']) {
  for (const width of [360, 375, 390, 1280]) {
    test(`Issue 1649 / 1936 civ ${theme} @${width} 孟加拉、波斯与撒克逊内联轻注可读、不折行且 Axe 零违规`, async ({ page }, testInfo) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await openDetail(page, '/civ/Bengalis', /孟加拉/, width);
      await expect(page.locator('#insights')).toHaveCount(0);
      const note = page.locator('#kit [data-testid="civ-unique-units"] [data-testid="civ-inline-note"]');
      await expect(note).toBeVisible();
      await expect(note.getByTestId('civ-inline-note-item')).toHaveCount(2);
      await expectNowrap(note, /60\s*木/);
      await expectNowrap(note, /60\s*金/);
      expect(await note.evaluate((el) => !el.closest('a'))).toBe(true);
      await expectNoHScroll(page);
      if (width === 1280) {
        expect((await new AxeBuilder({ page }).include('[data-testid="civ-inline-note"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath(`bengalis-${theme}-${width}.png`), fullPage: true });
      }
      await openDetail(page, '/civ/Persians', /波斯/, width);
      const persianNote = page.locator('#bonuses li[data-bonus="1"] [data-testid="civ-inline-note"]');
      await expect(persianNote).toBeVisible();
      await expectNowrap(persianNote, new RegExp(`2400${RANGE}4800\\s*血`));
      await expectNoHScroll(page);
      if (width === 1280) {
        expect((await new AxeBuilder({ page }).include('[data-testid="civ-inline-note"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
      }
      await openDetail(page, '/civ/Saxons', /撒克逊/, width);
      const saxonNote = page.locator('#bonuses li[data-bonus="0"] [data-testid="civ-inline-note"]');
      await expect(saxonNote).toBeVisible();
      await expect(saxonNote.getByTestId('civ-inline-note-item')).toHaveCount(1);
      await expect(saxonNote.getByTestId('civ-inline-note-item')).toHaveText([SAXONS_STONE_NOTE]);
      await expectNowrap(saxonNote, /100\s*木/);
      await expectNowrap(saxonNote, /10\s*石/);
      await expectNowrap(saxonNote, /35\s*食/);
      const saxonLineCount = await saxonNote.getByTestId('civ-inline-note-item').evaluate((el) => {
        const lh = Number.parseFloat(getComputedStyle(el).lineHeight);
        return Math.round(el.getBoundingClientRect().height / lh);
      });
      expect(saxonLineCount).toBeLessThanOrEqual(4);
      await expectNoHScroll(page);
      if (width === 1280 || width === 360) {
        expect((await new AxeBuilder({ page }).include('[data-testid="civ-inline-note"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
      }
      expect(errors).toEqual([]);
    });

    test(`Issue 584 unit ${theme} @${width} 单位槽位与战车无粮提示可读`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await openDetail(page, '/unit/2705', /扈从部队/, width);
      await expect(slot(page).getByTestId('insight-item')).toHaveCount(2);
      await expectNowrap(slot(page), /80\s*木/);
      await expectNowrap(slot(page), /35\s*金/);
      await expectNoHScroll(page);

      await openDetail(page, '/unit/1759', /^战车/, width);
      const cost = await expectRathaTrainingCost(page);
      await expect(cost.getByText(RATHA_TRAINING_NOTE, { exact: true })).toBeVisible();
      await expectNoHScroll(page);
      if (width === 1280) {
        expect((await new AxeBuilder({ page }).include('section[aria-label="造价与生产"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
      }
      expect(errors).toEqual([]);
    });
  }
}
