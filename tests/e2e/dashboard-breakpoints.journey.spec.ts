/**
 * 升级断点看板专项 E2E（issue 2691）：
 * 1) 顶部去重公用说明仅出现一次、390/360 首屏可读首卡结论与 4 -> 4、第 2 卡结论到例外行距实测。
 * 2) 4×3 筛选矩阵、无效参数忽略与回焦、12 shared / 5 split 双口径及四项 sr-only 语义不复读。
 * 3) 90 + 1 条原始 href 逐字节守恒（含表序 10、14 圣物参数）及第 2 卡往返科技体检焦点/滚位恢复。
 * 4) 容器查询 <= 520px 动作布局切换、四宽双主题 44×44 命中、最小字号 >= 13px、零横溢、零折行与局部 Axe 0 违规。
 */
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, nextFrames, openRoute, test, withIsolatedPage } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const VIEWPORTS = [
  { width: 1440, height: 980 },
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 800 },
] as const;

const FILTER_COUNTS: ReadonlyArray<readonly [0 | 2 | 3 | 4, 'all' | 'crossed' | 'unchanged', number]> = [
  [0, 'all', 17], [0, 'crossed', 7], [0, 'unchanged', 10],
  [2, 'all', 2], [2, 'crossed', 1], [2, 'unchanged', 1],
  [3, 'all', 9], [3, 'crossed', 5], [3, 'unchanged', 4],
  [4, 'all', 6], [4, 'crossed', 1], [4, 'unchanged', 5],
];

const EXPECTED_CARD_IDS = [
  'halberdier-plate-mail-franks-paladin', 'halberdier-blast-furnace-franks-paladin', 'hand-cannoneer-ring-armor-champion',
  'knight-forge', 'knight-crossbow-no-cross', 'persian-team-knight-crossbow',
  'loom-villager-defense', 'fletching-loom-villager', 'bohemians-chemistry-crossbow',
  'lithuanians-relic-knight', 'sicilians-bdr-pikeman-knight', 'sicilians-bdr-camel-knight',
  'persians-castle-parthian-ca', 'ethiopians-royal-heirs-leitis', 'ethiopians-royal-heirs-ratha-shotel',
  'varangians-team-knight-longsword', 'khitans-team-firelancer-hca',
] as const;

const IMPERIAL_UNCHANGED_IDS = [
  'halberdier-plate-mail-franks-paladin', 'halberdier-blast-furnace-franks-paladin', 'hand-cannoneer-ring-armor-champion',
  'ethiopians-royal-heirs-leitis', 'ethiopians-royal-heirs-ratha-shotel',
] as const;

const EXPECTED_EVIDENCE_HREFS = [
  '#/civ/Persians/bonus/team', '#/civ/Sicilians/bonus/2', '#/civ/Sicilians/bonus/2',
  '#/civ/Varangians/bonus/team', '#/civ/Khitans/bonus/team',
] as const;

test('顶部公用说明去重、首屏可读性与第 2 卡纵距、容器查询与双口径读屏语义', async ({ page }) => {
  await openRoute(page, '/dashboards/breakpoints', '#dash-combat-breakpoints', { viewport: { width: 1440, height: 980 }, theme: 'light' });
  const bp = page.locator('#dash-combat-breakpoints');
  await expect(bp.locator('.combat-breakpoint-card')).toHaveCount(17);
  await expect(bp.locator('.combat-breakpoint-card[data-metric-layout="shared"]')).toHaveCount(12);
  await expect(bp.locator('.combat-breakpoint-card[data-metric-layout="split"]')).toHaveCount(5);

  const ids = await bp.locator('.combat-breakpoint-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-breakpoint-id')));
  expect(ids).toEqual(EXPECTED_CARD_IDS);

  // Top shared guide appears strictly once; zero per-card repetition or yellow redline block
  const bodyText = await bp.innerText();
  expect(bodyText.split('单挑次数不能预测群战胜负。')).toHaveLength(2);
  expect(bodyText.split('期望出手对应单位 PK 的「击杀所需次数」。这是模型估算，单局实际出手可能不同。')).toHaveLength(2);
  expect(bodyText.split('节省的费用按总资源折算，不代表实际可训练的数量。')).toHaveLength(2);
  await expect(bp.locator('.combat-redline')).toHaveCount(0);

  // Shared & split exact sr-only reading order without duplicate visual readouts
  const persians = bp.locator('[data-breakpoint-id="persian-team-knight-crossbow"]');
  const sharedAria = await persians.ariaSnapshot();
  for (const line of [
    '攻击少打 1 次',
    '全命中，变化前 4 击，变化后 3 击，少 1 击',
    '计入命中率的期望出手，变化前 4 次，变化后 3 次，少出手 1 次',
    '每次伤害，变化前 10 点，变化后 12 点',
    '含命中率平均伤害，变化前 10 点，变化后 12 点',
    '加成证据',
  ]) {
    expect(sharedAria).toContain(line);
  }
  expect(sharedAria).not.toContain('骑士少出手 1 次');

  const parthian = bp.locator('[data-breakpoint-id="persians-castle-parthian-ca"]');
  const splitAria = await parthian.ariaSnapshot();
  for (const line of [
    '命中率 85%',
    '全命中，变化前 14 箭，变化后 24 箭，多 10 箭',
    '计入命中率的期望出手，变化前 17 次，变化后 28 次，多出手 11 次',
    '每次伤害，变化前 5 点，变化后 3 点',
    '含命中率平均伤害，变化前 4.25 点，变化后 2.55 点',
  ]) {
    expect(splitAria).toContain(line);
  }
  expect(splitAria).not.toContain('弩手全命中多 10 箭');
  expect(splitAria).not.toContain('弩手期望多出手 11 次');

  // Card 2 & Card 3 secondary comparison rows are static (zero interactive links/buttons)
  const card2 = bp.locator('[data-breakpoint-id="halberdier-blast-furnace-franks-paladin"]');
  await expect(card2.locator('.combat-bp-alt-row')).toContainText('通用游侠（西班牙）');
  await expect(card2.locator('.combat-bp-alt-row')).toContainText('180 血');
  await expect(card2.locator('.combat-bp-alt-row')).toContainText('补鼓风炉少 1 戳');
  await expect(card2.locator('.combat-bp-alt-row')).toContainText('6');
  await expect(card2.locator('.combat-bp-alt-row')).toContainText('5 戳');
  await expect(card2.locator('.combat-bp-alt-row a, .combat-bp-alt-row button')).toHaveCount(0);
  const card3 = bp.locator('[data-breakpoint-id="hand-cannoneer-ring-armor-champion"]');
  await expect(card3.locator('.combat-bp-alt-row')).toContainText('改打西班牙火枪手');
  await expect(card3.locator('.combat-bp-alt-row')).toContainText('免金后只付 250 食');
  await expect(card3.locator('.combat-bp-alt-row a, .combat-bp-alt-row button')).toHaveCount(0);

  // Measure first-screen visibility & Card 2 conclusion->alt distance across 4 viewports x 2 themes
  const metrics: Array<Record<string, unknown>> = [];
  for (const vp of VIEWPORTS) {
    for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize(vp);
      await openRoute(page, '/dashboards/breakpoints', '#dash-combat-breakpoints', { viewport: vp, theme });
      await page.evaluate(() => window.scrollTo(0, 0));
      await nextFrames(page, 2);
      const firstGeo = await page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('.combat-breakpoint-card')!;
        const hitRow = card.querySelector<HTMLElement>('.combat-bp-main-row')!;
        const acts = [...card.querySelectorAll<HTMLElement>('.combat-bp-actions a')].map((el) => Math.round(el.getBoundingClientRect().top));
        return {
          cardTop: Number((card.getBoundingClientRect().top + window.scrollY).toFixed(1)),
          hitRowBottom: Number((hitRow.getBoundingClientRect().bottom + window.scrollY).toFixed(1)),
          actionRows: new Set(acts).size,
        };
      });
      expect(firstGeo.hitRowBottom, `first card 4->4 above fold ${theme}@${vp.width}`).toBeLessThanOrEqual(vp.height);
      if (vp.width >= 1280) expect(firstGeo.actionRows, `single row actions ${vp.width}`).toBe(1);
      else expect(firstGeo.actionRows, `2+3 actions ${vp.width}`).toBe(2);

      await openRoute(page, '/dashboards/breakpoints?age=4&effect=unchanged', '#dash-combat-breakpoints', { viewport: vp, theme });
      await nextFrames(page, 2);
      const c2Geo = await page.evaluate(() => {
        const c2 = document.querySelector<HTMLElement>('[data-breakpoint-id="halberdier-blast-furnace-franks-paladin"]')!;
        const concl = c2.querySelector<HTMLElement>('.combat-bp-conclusion')!.getBoundingClientRect();
        const alt = c2.querySelector<HTMLElement>('.combat-bp-alt-row')!.getBoundingClientRect();
        const cr = c2.getBoundingClientRect();
        return { height: Number(cr.height.toFixed(1)), gap: Number((alt.top - concl.top).toFixed(1)) };
      });
      expect(c2Geo.gap, `card2 conclusion->alt gap ${theme}@${vp.width}`).toBeGreaterThan(15);
      expect(c2Geo.gap, `card2 conclusion->alt gap ${theme}@${vp.width}`).toBeLessThanOrEqual(52);
      metrics.push({ vp: `${vp.width}x${vp.height}`, theme, ...firstGeo, c2Height: c2Geo.height, c2Gap: c2Geo.gap });
    }
  }
  console.log('BREAKPOINTS_METRICS=' + JSON.stringify(metrics));
});

test('4x3 筛选矩阵、无效参数恢复与 90+1 条原链字节守恒及第 2 卡往返焦点滚位恢复', async ({ page, browser }) => {
  await openRoute(page, '/dashboards/breakpoints', '#dash-combat-breakpoints', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const bp = page.locator('#dash-combat-breakpoints');

  // Verify 4x3 filter matrix via real clicks
  for (const [era, eff, count] of FILTER_COUNTS) {
    const eraLabel = era === 0 ? '全部' : era === 2 ? '封建' : era === 3 ? '城堡' : '帝王';
    const effLabel = eff === 'all' ? '全部 17' : eff === 'crossed' ? '少打至少 1 下' : '没少打 / 防守更耐打';
    await bp.getByRole('radio', { name: eraLabel, exact: true }).click();
    await bp.getByRole('button', { name: effLabel, exact: true }).click();
    await expect(bp.locator('.combat-count')).toContainText(`${count} / 17`);
    await expect(bp.locator('.combat-breakpoint-card')).toHaveCount(count);
    const params = new URLSearchParams();
    if (era !== 0) params.set('age', String(era));
    if (eff !== 'all') params.set('effect', eff);
    const suffix = params.toString() ? `?${params.toString()}` : '';
    await expect(page).toHaveURL(new RegExp(`#/dashboards/breakpoints${suffix.replace('?', '\\?')}$`));
  }

  // Invalid query params ignored, notice dismissed returns focus to #dashboard-title
  await openRoute(page, '/dashboards/breakpoints?age=4&effect=unchanged&bad=1', '#dash-combat-breakpoints', { viewport: { width: 1280, height: 900 } });
  await expect(bp.locator('.combat-count')).toContainText('5 / 17');
  await expect(page.locator('.dash-fallback-banner')).toBeVisible();
  await page.getByRole('button', { name: '关闭提示' }).click();
  await expect(page.locator('#dashboard-title')).toBeFocused();

  // Verify 90 + 1 original hrefs byte-for-byte (including relic params on cards 10 & 14)
  await openRoute(page, '/dashboards/breakpoints', '#dash-combat-breakpoints', { viewport: { width: 1280, height: 900 } });
  await expect(bp.locator('.combat-bp-cta')).toHaveAttribute('href', '#/simulator');
  const linkAudit = await bp.locator('.combat-breakpoint-card').evaluateAll((cards) => {
    const all: Record<string, string[]> = {};
    const evidence: string[] = [];
    for (const card of cards) {
      const id = card.getAttribute('data-breakpoint-id')!;
      const actionHrefs = [...card.querySelectorAll<HTMLAnchorElement>('.combat-bp-actions a')].map((a) => a.getAttribute('href') ?? '');
      all[id] = actionHrefs;
      for (const a of card.querySelectorAll<HTMLAnchorElement>('.combat-bp-control-note a.combat-bp-evidence-link')) {
        evidence.push(a.getAttribute('href') ?? '');
      }
    }
    return { all, evidence };
  });
  expect(Object.keys(linkAudit.all)).toHaveLength(17);
  expect(Object.values(linkAudit.all).reduce((s, xs) => s + xs.length, 0) + linkAudit.evidence.length).toBe(90);
  expect(linkAudit.evidence).toEqual(EXPECTED_EVIDENCE_HREFS);
  expect(linkAudit.all['halberdier-blast-furnace-franks-paladin']?.[4]).toBe(
    '#/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=569.Franks.4.f',
  );
  expect(linkAudit.all['lithuanians-relic-knight']?.every((h) => h.includes('ra=2') || h.includes('relics=2') || h === '#/duel?a=38.Lithuanians.3.&b=38.Persians.3.&m=1')).toBe(true);
  expect(linkAudit.all['ethiopians-royal-heirs-leitis']?.every((h) => h.includes('ra=2') || h.includes('relics=2'))).toBe(true);

  // Round-trip focus & scroll restore on ?age=4&effect=unchanged Card 2 across 4 viewports x 2 themes
  const rootUrl = page.url().split('#')[0]!;
  for (const vp of VIEWPORTS) {
    for (const theme of ['light', 'dark'] as const) {
      await withIsolatedPage(browser, async (p) => {
        await p.addInitScript((val) => localStorage.setItem('aoe2-theme', val), theme);
        await p.goto(`${rootUrl}#/dashboards/breakpoints?age=4&effect=unchanged`);
        const pBp = p.locator('#dash-combat-breakpoints');
        await expect(pBp).toBeVisible({ timeout: 15_000 });
        await applyTheme(p, theme);
        const c2 = pBp.locator('[data-breakpoint-id="halberdier-blast-furnace-franks-paladin"]');
        const auditLink = c2.getByRole('link', { name: '科技体检' });
        await auditLink.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior }));
        await nextFrames(p, 2);
        const scrollBefore = await p.evaluate(() => window.scrollY);
        await auditLink.click();
        await expect(p).toHaveURL(/#\/simulator\?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=569\.Franks\.4\.f&tab=audit$/);
        await expect(p.locator('#sim-tech-audit')).toBeVisible({ timeout: 15_000 });
        await expect(p.locator('#sim-tech-audit')).toContainText('192');
        await p.goBack();
        await expect(p).toHaveURL(/#\/dashboards\/breakpoints\?age=4&effect=unchanged$/);
        await expect(pBp.locator('.combat-count')).toContainText('5 / 17', { timeout: 15_000 });
        const backIds = await pBp.locator('.combat-breakpoint-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-breakpoint-id')));
        expect(backIds).toEqual(IMPERIAL_UNCHANGED_IDS);
        await expect(c2).toHaveAttribute('data-dash-return-scope', 'breakpoint:halberdier-blast-furnace-franks-paladin');
        await expect(auditLink, `focus restore ${theme}@${vp.width}`).toBeFocused();
        await expect.poll(async () => Math.abs((await p.evaluate(() => window.scrollY)) - scrollBefore), { message: `scroll restore ${theme}@${vp.width}` }).toBeLessThanOrEqual(4);
      }, vp);
    }
  }
});

test('四宽双主题触控命中、最小字号、零横溢零折行与局部 Axe 0 违规', async ({ page }) => {
  for (const vp of VIEWPORTS) {
    for (const theme of ['light', 'dark'] as const) {
      await openRoute(page, '/dashboards/breakpoints', '#dash-combat-breakpoints', { viewport: vp, theme });
      await applyTheme(page, theme);
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `bp default ${theme}@${vp.width}`);
      await expectNoWrappedNums(page, '#dash-combat-breakpoints', `bp default ${theme}@${vp.width}`);

      const check = await page.locator('#dash-combat-breakpoints').evaluate((root) => {
        const problems: string[] = [];
        const controls = [...root.querySelectorAll<HTMLElement>('a, button')].filter((el) => el.getClientRects().length > 0);
        for (const el of controls) {
          const r = el.getBoundingClientRect();
          if (r.width < 43.5 || r.height < 43.5) problems.push(`small-hit:${el.textContent?.trim()}:${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
          if (el.scrollWidth > el.clientWidth + 1.5) problems.push(`clip:${el.textContent?.trim()}:${el.scrollWidth}>${el.clientWidth}`);
        }
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) {
          if (!node.textContent?.trim()) continue;
          const el = node.parentElement;
          if (!el || el.classList.contains('sr-only') || el.closest('.sr-only')) continue;
          const fs = parseFloat(getComputedStyle(el).fontSize);
          if (fs < 12.9) problems.push(`font<13:${el.textContent?.trim()}:${fs}`);
        }
        return problems;
      });
      expect(check, `hygiene ${theme}@${vp.width}`).toEqual([]);
      await expectAxeClean(page, { include: '#dash-combat-breakpoints', tags: AXE_TAGS, label: `bp axe ${theme}@${vp.width}` });
    }
  }
});
