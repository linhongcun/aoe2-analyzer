import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import civs from '../../data/game/civs.json' with { type: 'json' };

const errors = new WeakMap<Page, string[]>();

type Theme = 'light' | 'dark';

test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on('pageerror', (error) => messages.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') messages.push(message.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function openList(page: Page, width: number, height = 800, hash = './#/civs') {
  await page.setViewportSize({ width, height });
  const targetHash = hash.slice(hash.indexOf('#'));
  const currentHash = await page.evaluate(() => window.location.hash).catch(() => '');
  if (currentHash === targetHash) await page.reload({ waitUntil: 'networkidle' });
  else await page.goto(hash, { waitUntil: 'networkidle' });
  await expect(page.locator('#grid .card').first()).toBeVisible();
  await settle(page);
}

async function openColdList(page: Page, width: number, height: number, theme: Theme, hash = './#/civs') {
  await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
  await openList(page, width, height, hash);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

function expectedIds(ty: string) {
  return civs.filter((civ) => (civ.ty as string[]).includes(ty)).map((civ) => civ.en);
}

async function measureCard(page: Page, en: string) {
  return page.locator(`#grid .card[data-civ="${en}"]`).evaluate((card) => {
    const rect = (selector: string) => card.querySelector<HTMLElement>(selector)!.getBoundingClientRect();
    const top = rect('.civ-card-top');
    const meta = rect('.civ-identity-meta');
    const play = rect('.civ-card-playstyle');
    const bonus = rect('.civ-bonus-preview');
    const unique = rect('.civ-unique');
    const cardBox = card.getBoundingClientRect();
    const uniqueStyle = getComputedStyle(card.querySelector<HTMLElement>('.civ-unique')!);
    return {
      idGap: meta.top - top.bottom,
      groupGap: bonus.top - meta.bottom,
      playGap: unique.top - bonus.bottom,
      metaHeight: meta.height,
      bottomSpace: cardBox.bottom - play.bottom,
      uniqueMarginTop: uniqueStyle.marginTop,
      uniquePaddingTop: uniqueStyle.paddingTop,
      uniqueBorderTop: uniqueStyle.borderTopWidth,
    };
  });
}

async function expectZoneRhythm(page: Page, en: string) {
  const metrics = await measureCard(page, en);
  expect(Math.abs(metrics.idGap - 8), en).toBeLessThanOrEqual(0.6);
  expect(Math.abs(metrics.groupGap - 25), en).toBeLessThanOrEqual(0.6);
  expect(Math.abs(metrics.playGap - 8), en).toBeLessThanOrEqual(0.6);
  expect(Math.abs(metrics.metaHeight - 22), en).toBeLessThanOrEqual(0.6);
  expect(metrics.uniqueMarginTop).toBe('0px');
  expect(metrics.uniquePaddingTop).toBe('0px');
  expect(metrics.uniqueBorderTop).toBe('0px');
  return metrics;
}

test('issue 1831 全 56 国补充标签分布 32/18/6/0、零空盒与代表卡逐字内容', async ({ page }) => {
  test.setTimeout(90_000);
  const expected: Record<string, { desc: string; badges: string[] }> = {
    Armenians: { desc: '步兵和海军文明', badges: [] },
    Aztecs: { desc: '步兵和僧侣文明', badges: [] },
    Bulgarians: { desc: '步兵和骑兵文明', badges: [] },
    Celts: { desc: '步兵和攻城武器文明', badges: [] },
    Britons: { desc: '步弓手文明', badges: [] },
    Mapuche: { desc: '骑兵与反制单位文明', badges: [] },
    Poles: { desc: '骑兵文明', badges: ['经济'] },
    Bohemians: { desc: '火药和僧侣文明', badges: ['步兵', '攻城'] },
    Byzantines: { desc: '防御文明', badges: ['弓手', '海军'] },
    Mongols: { desc: '骑射手文明', badges: ['骑兵'] },
  };

  for (const width of [1280, 390] as const) {
    await openList(page, width, width === 390 ? 844 : 800);
    const stats = await page.locator('#grid .card').evaluateAll((cards) =>
      cards.map((card) => ({
        en: card.getAttribute('data-civ'),
        badges: card.querySelectorAll('.civ-type-badge').length,
        emptyBadgeBox: [...card.querySelectorAll('.civ-type-badges')].some((box) => box.children.length === 0),
        identity: card.querySelectorAll('.civ-card-identity').length,
        meta: card.querySelectorAll('.civ-identity-meta').length,
        playstyle: card.querySelectorAll('.civ-card-playstyle').length,
      })),
    );
    expect(stats).toHaveLength(56);
    const counts = new Map<number, number>();
    for (const item of stats) counts.set(item.badges, (counts.get(item.badges) ?? 0) + 1);
    expect(counts.get(0)).toBe(32);
    expect(counts.get(1)).toBe(18);
    expect(counts.get(2)).toBe(6);
    expect([...counts.keys()].filter((count) => count >= 3).reduce((sum, count) => sum + (counts.get(count) ?? 0), 0)).toBe(0);
    expect(stats.some((item) => item.emptyBadgeBox)).toBe(false);
    expect(stats.every((item) => item.identity === 1 && item.meta === 1 && item.playstyle === 1)).toBe(true);

    for (const [en, item] of Object.entries(expected)) {
      const card = page.locator(`#grid .card[data-civ="${en}"]`);
      await expect(card.locator('.civ-type'), `${width}/${en}`).toHaveText(item.desc);
      await expect(card.locator('.civ-type-badge'), `${width}/${en}`).toHaveCount(item.badges.length);
      await expect(card.locator('.civ-type-badges'), `${width}/${en}`).toHaveCount(item.badges.length ? 1 : 0);
      if (item.badges.length) await expect(card.locator('.civ-type-badge'), `${width}/${en}`).toHaveText(item.badges);
    }
  }
});

test('issue 1831 桌面 19 排分隔线 0.0px 齐平、间距梯度与等高余高沉底', async ({ page }) => {
  test.setTimeout(90_000);
  await openList(page, 1280, 800);
  for (const en of ['Armenians', 'Aztecs', 'Bohemians']) await expectZoneRhythm(page, en);

  const rows = await page.locator('#grid .card').evaluateAll((cards) => {
    const groups: { diff: number; tops: number[] }[] = [];
    for (let start = 0; start < cards.length; start += 3) {
      const tops = cards.slice(start, start + 3).map((card) => card.querySelector<HTMLElement>('.civ-card-playstyle')!.getBoundingClientRect().top);
      groups.push({ diff: Math.max(...tops) - Math.min(...tops), tops });
    }
    return groups;
  });
  expect(rows).toHaveLength(19);
  for (const [index, row] of rows.entries()) {
    expect(Number(row.diff.toFixed(1)), `row ${index + 1}: ${row.tops.join(',')}`).toBe(0);
  }

  const metaHeights = await page.locator('#grid .card .civ-identity-meta').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height));
  expect(metaHeights.every((height) => Math.abs(height - 22) <= 0.6)).toBe(true);

  const shortCards = await page.locator('#grid .card').evaluateAll(
    (cards, targets) => {
      return targets.map((en) => {
        const card = cards.find((item) => item.getAttribute('data-civ') === en)!;
        const play = card.querySelector<HTMLElement>('.civ-card-playstyle')!.getBoundingClientRect();
        const bonus = card.querySelector<HTMLElement>('.civ-bonus-preview')!.getBoundingClientRect();
        const unique = card.querySelector<HTMLElement>('.civ-unique')!.getBoundingClientRect();
        return { en, bottomSpace: card.getBoundingClientRect().bottom - play.bottom, playGap: unique.top - bonus.bottom };
      });
    },
    ['Britons', 'Goths', 'Aztecs'],
  );
  expect(
    shortCards.every((item) => Math.abs(item.playGap - 8) <= 0.6),
    JSON.stringify(shortCards),
  ).toBe(true);
  expect(Math.max(...shortCards.map((item) => item.bottomSpace)), JSON.stringify(shortCards)).toBeGreaterThan(20);

  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  for (const en of ['Armenians', 'Aztecs', 'Bohemians']) await expectZoneRhythm(page, en);
});

test('issue 1831 波希米亚速览激活态徽标与独特单位标浅深双主题同步切色', async ({ page }) => {
  test.setTimeout(90_000);
  const readColors = async () =>
    page.locator('#grid .card[data-civ="Bohemians"]').evaluate((card) => {
      const token = (name: string) => {
        const probe = document.createElement('span');
        probe.style.color = `var(${name})`;
        document.body.append(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      };
      const badges = [...card.querySelectorAll<HTMLElement>('.civ-type-badge')].map((badge) => {
        const style = getComputedStyle(badge);
        return { background: style.backgroundColor, border: style.borderColor };
      });
      const label = getComputedStyle(card.querySelector<HTMLElement>('.civ-unique-label')!);
      return {
        surface: token('--color-surface'),
        surface2: token('--color-surface-2'),
        tag: token('--color-tag'),
        border: token('--color-border'),
        cardBg: getComputedStyle(card).backgroundColor,
        badges,
        labelBg: label.backgroundColor,
        labelBorder: label.borderColor,
      };
    });

  for (const theme of ['light', 'dark'] as const) {
    await openColdList(page, 1280, 800, theme);
    const before = await readColors();
    expect(before.cardBg).toBe(before.surface);
    expect(before.badges).toHaveLength(2);
    expect(before.badges.every((badge) => badge.background === before.tag)).toBe(true);

    const card = page.locator('#grid .card[data-civ="Bohemians"]');
    await card.locator('.civ-preview-btn').click();
    await expect(card).toHaveClass(/\bis-previewing\b/);
    await expect(page.locator('#civ-preview')).toBeVisible();
    await page.waitForTimeout(220);
    await settle(page);
    const after = await readColors();
    expect(after.cardBg).toBe(after.surface2);
    expect(
      after.badges.every((badge) => badge.background === after.surface && badge.border === after.border),
      theme,
    ).toBe(true);
    expect(after.labelBg).toBe(after.surface);
    expect(after.labelBorder).toBe(after.border);
    await page.keyboard.press('Escape');
  }
});

test('issue 1831 双宽 8 类筛选逐 ID 顺序不变且攻城海军命中原因卡面可见', async ({ page }) => {
  test.setTimeout(120_000);
  const expectedCounts = { cav: 28, inf: 23, arch: 17, monk: 7, naval: 14, siege: 9, eco: 1, def: 5 };
  for (const width of [1280, 390] as const) {
    for (const [ty, count] of Object.entries(expectedCounts)) {
      await openList(page, width, width === 390 ? 844 : 800, `./#/civs?ty=${ty}`);
      const cards = page.locator('#grid .card');
      await expect(cards, `${width}/${ty}`).toHaveCount(count);
      expect(await cards.evaluateAll((items) => items.map((item) => item.getAttribute('data-civ'))), `${width}/${ty}`).toEqual(expectedIds(ty));
      if (ty === 'siege') {
        const bohemians = page.locator('#grid .card[data-civ="Bohemians"]');
        await expect(bohemians.locator('.civ-type-badge')).toContainText(['步兵', '攻城']);
      }
      if (ty === 'naval') {
        const byzantines = page.locator('#grid .card[data-civ="Byzantines"]');
        await expect(byzantines.locator('.civ-type-badge')).toContainText(['弓手', '海军']);
        await expect(page.locator('#grid .card[data-civ="Dravidians"] .civ-type')).toContainText('海军');
        await expect(page.locator('#grid .card[data-civ="Koreans"] .civ-type')).toContainText('海军');
      }
    }
  }
});

test('issue 1831 移动网格完整、360 紧凑前 8 行密度与网格字段零泄漏', async ({ page }) => {
  test.setTimeout(90_000);
  for (const width of [390, 360] as const) {
    await openList(page, width, 844);
    const metrics = await page.locator('#grid .card').evaluateAll((cards) =>
      cards.map((card) => ({
        en: card.getAttribute('data-civ'),
        metaHeight: card.querySelector<HTMLElement>('.civ-identity-meta')?.getBoundingClientRect().height ?? 0,
        overflow: card.scrollWidth > card.clientWidth + 1,
        text: (card.querySelector<HTMLElement>('[data-testid="civ-unique"]')?.textContent ?? '').length,
      })),
    );
    expect(metrics).toHaveLength(56);
    expect(metrics.every((item) => Math.abs(item.metaHeight - 22) <= 0.6 && !item.overflow && item.text > 0)).toBe(true);
  }

  await openList(page, 360, 800);
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await expect(page.locator('#grid')).toHaveAttribute('data-view', 'compact');
  for (const selector of ['.civ-card-identity', '.civ-identity-meta', '.civ-type', '.civ-type-badges', '.civ-card-playstyle', '.civ-bonus-preview']) {
    await expect(page.locator(`#grid ${selector}`), selector).toHaveCount(0);
  }
  const compact = await page.locator('#grid .card').evaluateAll((cards) => {
    const boxes = cards.map((card) => card.getBoundingClientRect());
    return {
      heights: boxes.map((box) => box.height),
      firstEight: boxes[7]!.bottom - boxes[0]!.top,
      count600: boxes.filter((box) => box.bottom <= boxes[0]!.top + 600).length,
    };
  });
  expect(compact.heights.every((height) => height >= 44 && height <= 72)).toBe(true);
  expect(compact.firstEight).toBeLessThanOrEqual(600);
  expect(compact.count600).toBeGreaterThanOrEqual(8);

  await openList(page, 600, 800);
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  for (const en of ['Wei', 'Wu', 'Shu', 'Bohemians', 'Gurjaras']) {
    const uu = page.locator(`#grid .card[data-civ="${en}"] .civ-uu`);
    expect(await uu.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), en).toBe(true);
    expect(await uu.evaluate((element) => getComputedStyle(element).textAlign), en).toBe('right');
  }
});

test('issue 1791 四宽双主题 448 实例独特单位零断行零溢出且文本不变', async ({ page }) => {
  test.setTimeout(180_000);
  const expected = Object.fromEntries(civs.map((civ) => [civ.en, (civ.uu.split('（')[0] ?? civ.uu).trim()]));
  let instances = 0;
  const failures: string[] = [];
  for (const width of [1440, 1280, 390, 360] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openColdList(page, width, width > 500 ? 900 : 844, theme);
      const result = await page.locator('#grid .card').evaluateAll((cards, expectedText) => {
        const problems: string[] = [];
        let count = 0;
        for (const card of cards) {
          const en = card.getAttribute('data-civ') ?? '?';
          const uu = card.querySelector<HTMLElement>('[data-testid="civ-unique"]');
          if (!uu) {
            problems.push(`${en}:missing`);
            continue;
          }
          count += 1;
          if ((uu.textContent ?? '') !== expectedText[en]) problems.push(`${en}:text`);
          if (uu.scrollWidth > uu.clientWidth + 1) problems.push(`${en}:overflow`);
          for (const entry of [...uu.querySelectorAll<HTMLElement>('.civ-uu-entry')]) {
            const entryBox = entry.getBoundingClientRect();
            const uuBox = uu.getBoundingClientRect();
            if (entryBox.width > uuBox.width + 1 || entryBox.right > uuBox.right + 1) problems.push(`${en}:entry-overflow`);
            for (const part of [...entry.querySelectorAll<HTMLElement>('.civ-uu-name,.civ-uu-type')]) {
              const rows = new Set([...part.getClientRects()].map((box) => Math.round(box.top)));
              if (rows.size !== 1) problems.push(`${en}:split:${part.textContent ?? ''}`);
            }
          }
        }
        return { count, problems };
      }, expected);
      instances += result.count;
      failures.push(...result.problems.map((problem) => `${width}/${theme}/${problem}`));
    }
  }
  expect(instances).toBe(448);
  expect(failures).toEqual([]);
});

test('issue 1831 四宽双主题冷加载波希米亚速览态 Axe WCAG AA 零违规', async ({ page }) => {
  test.setTimeout(180_000);
  for (const width of [1440, 1280, 390, 360] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openColdList(page, width, width > 500 ? 900 : 844, theme);
      const card = page.locator('#grid .card[data-civ="Bohemians"]');
      await card.locator('.civ-preview-btn').click();
      await expect(card).toHaveClass(/\bis-previewing\b/);
      await expect(page.locator('#civ-preview')).toBeVisible();
      await page.waitForTimeout(220);
      await settle(page);
      const violations = (await new AxeBuilder({ page }).include('#list').withTags(['wcag2a', 'wcag2aa']).analyze()).violations;
      expect(violations, `${width}/${theme}`).toEqual([]);
      const fontFloor = await page.evaluate(() => {
        const sizes = [...document.querySelectorAll<HTMLElement>('#list #grid .card *')]
          .filter((element) => {
            const style = getComputedStyle(element);
            const box = element.getBoundingClientRect();
            return style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0;
          })
          .map((element) => Number.parseFloat(getComputedStyle(element).fontSize))
          .filter((size) => Number.isFinite(size) && size > 0);
        return Math.min(...sizes);
      });
      expect(fontFloor, `${width}/${theme}`).toBeGreaterThanOrEqual(12);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
});
