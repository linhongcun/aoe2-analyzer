import { readFileSync } from 'node:fs';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';
import { ensureBatchUnlocked, expectSingleSideMixDuelHref, openLineupModalAndSelect, queryFromHref, readConfirmedProductionHref, selectGoldTier } from './helpers/formationUi';

interface CivFormationRouteData {
  readonly id: string; readonly age: 2 | 3 | 4; readonly candidate?: true; readonly techs?: readonly number[];
  readonly units: { readonly core: readonly number[]; readonly choices?: readonly (readonly number[])[] }; readonly weakness: string;
}
interface CivFormationEntryData { readonly civ: string; readonly routes: readonly CivFormationRouteData[]; }

const CIVS = JSON.parse(readFileSync(new URL('../../data/game/civs.json', import.meta.url), 'utf8')) as { en: string; zh: string }[];
const FORMATIONS = JSON.parse(readFileSync(new URL('../../data/content/civ-formations.json', import.meta.url), 'utf8')) as CivFormationEntryData[];
const UNITS = JSON.parse(readFileSync(new URL('../../data/game/units.json', import.meta.url), 'utf8')) as { id: number; zh: string }[];

const ROUTE_MAP = new Map(FORMATIONS.map((entry) => [entry.civ, entry.routes] as const));
const UNIT_ZH = new Map(UNITS.map((unit) => [unit.id, unit.zh] as const));
const DESKTOP = { width: 1280, height: 900 };
const TREBUCHET_ID = 331;
const SHARD_SIZE = 14;

const defaultRouteUnits = (route: CivFormationRouteData): number[] => [...new Set([...route.units.core, ...(route.units.choices?.[0] ?? [])])];
const SHARDS = Array.from({ length: Math.ceil(CIVS.length / SHARD_SIZE) }, (_, idx) => ({ index: idx + 1, civs: CIVS.slice(idx * SHARD_SIZE, (idx + 1) * SHARD_SIZE) }));

for (const shard of SHARDS) {
  test(`全量文明逐路线落地与页面绑定对账（分片 ${shard.index}/${SHARDS.length}，${shard.civs.length} 国）`, async ({ page, openHash }) => {
    test.setTimeout(240_000);
    await openHash('/formations', { ready: '[data-testid="formations-page"]', viewport: DESKTOP, theme: 'light' });

    for (const civ of shard.civs) {
      const routes = ROUTE_MAP.get(civ.en) ?? [];
      expect(routes.length, `${civ.en} routes`).toBeGreaterThan(0);
      const firstImperial = routes.find((r) => r.age === 4 && r.candidate !== true)!;
      for (const legacy of [`./#/civ/${civ.en}#formations`, `./#/civ/${civ.en}?tab=formations`]) {
        await page.goto(legacy);
        await expect.poll(() => new URL(page.url()).hash).toBe(`#/formations?civ=${civ.en}`);
        await expect(page.locator(`#formation-${firstImperial.id}`)).toBeVisible({ timeout: 10_000 });
        await expect(page.locator('[role="tab"]')).toHaveCount(0);
      }
      for (const route of routes) {
        await page.goto(`./#/civ/${civ.en}#formation-${route.id}`);
        await expect.poll(() => new URL(page.url()).hash).toBe(`#/formations?civ=${civ.en}&route=${route.id}`);
        await expect(page.locator(`#formation-${route.id}`)).toBeVisible({ timeout: 10_000 });
        await expect(page.locator('[role="tab"]')).toHaveCount(0);
        await expect(page.getByTestId('fm-weakness-bar')).toContainText(route.weakness);
        await expect(page.getByTestId('formation-route-panel').locator('.fm-pill-candidate')).toHaveCount(route.candidate === true ? 1 : 0);
        const defaultUnits = defaultRouteUnits(route);
        const actualLinks = await page.getByTestId('formation-route-panel').locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => ({ id: el.id, href: el.getAttribute('href'), text: el.textContent ?? '' })));
        expect(actualLinks.map((item) => item.id), `${civ.en}/${route.id} 兵种行序`).toEqual(defaultUnits.map((uid) => `formation-${route.id}-unit-${uid}`));
        for (let i = 0; i < defaultUnits.length; i++) {
          const uid = defaultUnits[i]!; const item = actualLinks[i]!;
          expect(item.href, `${civ.en}/${route.id} unit ${uid} href`).toBe(`#/unit/${uid}?civ=${civ.en}`);
          const zh = UNIT_ZH.get(uid);
          if (zh) expect(item.text, `${civ.en}/${route.id} unit ${uid} zh`).toContain(zh);
        }

        if (route.techs?.length) {
          const toggle = page.getByTestId('fm-details-toggle');
          if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
          for (const techId of route.techs) {
            await expect(page.locator(`#fm-unique-tech-${techId}`)).toHaveAttribute('href', `#/tech/${techId}?civ=${civ.en}`);
          }
        }

        await ensureBatchUnlocked(page);

        const { params: duelParams } = await expectSingleSideMixDuelHref(page);
        const decodedDuel = decodeMixedDuel(duelParams);
        expect(decodedDuel.errors, `${civ.en}/${route.id} 单侧 PK 解码`).toEqual([]);
        expect(decodedDuel.bPending, `${civ.en}/${route.id} bPending`).toBe(true);
        expect(decodedDuel.input.a.civ, `${civ.en}/${route.id} duel civ`).toBe(civ.en);
        expect(decodedDuel.input.a.age, `${civ.en}/${route.id} duel age`).toBe(String(route.age));
        expect(decodedDuel.input.a.rows.map((r) => Number(r.uid)), `${civ.en}/${route.id} duel units`).toEqual(
          defaultUnits.filter((uid) => uid !== TREBUCHET_ID),
        );

        const prodHref = await readConfirmedProductionHref(page);
        const prodParams = queryFromHref(prodHref);
        expect(prodParams.get('civ'), `${civ.en}/${route.id} prod civ`).toBe(civ.en);
        expect(prodParams.get('age'), `${civ.en}/${route.id} prod age`).toBe(String(route.age));
        const prodUnitIds = (prodParams.get('rows') ?? '').split(',').map((row) => Number(row.split(':')[0]));
        expect(prodUnitIds, `${civ.en}/${route.id} prod units`).toEqual(defaultUnits);
      }
    }
  });
}

test('动态说明随搭配与免金科技切换、隐藏播报零滞留、三宽双主题可读性与三工具传参', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  // 1. 法兰克三档：常规（单金）/ 充裕（双金）/ 缺金（零金），并验证隐藏播报零滞留
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&n=70', {
    ready: '#formation-franks-paladin-skirmisher',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-weakness-bar')).toContainText('只有主攻的游侠耗金');
  await expect(page.getByTestId('fm-weakness-bar')).not.toContainText('双线耗金');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('2,625');
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-details-body')).not.toContainText('枪阵厚');
  await expect(page.getByTestId('fm-details-body')).toContainText('遇冠军剑士等强步兵护弓');

  await selectGoldTier(page, 'high');
  await expect(page.getByTestId('fm-weakness-bar')).toContainText('双线耗金又争食');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('3,500');
  await expect(page.getByTestId('fm-details-body')).toContainText('退回常规，换精锐掷矛手');
  await expect(page.getByTestId('fm-gold-announcement')).toContainText('充裕');
  await expect(page.getByTestId('fm-gold-announcement')).toContainText('3,500 金');

  await selectGoldTier(page, 'low');
  await expect(page.getByTestId('fm-weakness-bar')).toContainText('免金仅指训练 0 金，升级费另计');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('0');
  await expect(page.getByTestId('fm-gold-announcement')).toContainText('缺金');

  await selectGoldTier(page, 'balanced');
  await expect(page.getByTestId('fm-gold-announcement')).toContainText('2,625 金');
  // 同页 hash 直达充裕档：隐藏播报不得残留常规 2,625 金
  await page.evaluate(() => {
    window.location.hash = '#/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&pick=531&n=70';
  });
  await expect(page.getByTestId('fm-total-gold')).toHaveText('3,500');
  await expect(page.getByTestId('fm-gold-announcement')).toHaveText('');
  await expect(page.getByTestId('fm-batch-announcement')).toHaveText('');

  // 主动切充裕后再加人口到 71：旧 70 人口 / 3,500 金播报必须立即清空
  await selectGoldTier(page, 'balanced');
  await selectGoldTier(page, 'high');
  await expect(page.getByTestId('fm-gold-announcement')).toContainText('3,500 金');
  await page.getByTestId('fm-total-plus').click();
  await expect(page.getByTestId('fm-total-gold')).toHaveText('3,575');
  await expect(page.getByTestId('fm-gold-announcement')).toHaveText('');

  // 法兰克常规与充裕下游三工具传参回归
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&n=70', { ready: '#fm-train-total', viewport: DESKTOP, theme: 'light' });
  await expect(page.locator('#fm-train-total')).toHaveAttribute('href', /units=569(?:%3A|:)35(?:%2C|,)6(?:%3A|:)35/);
  await expect(await readConfirmedProductionHref(page)).toContain('rows=569%3A101%3A4%2C6%3A87%3A5');
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&pick=531&n=70', { ready: '#fm-train-total', viewport: DESKTOP, theme: 'light' });
  await expect(page.locator('#fm-train-total')).toHaveAttribute('href', /units=569(?:%3A|:)35(?:%2C|,)531(?:%3A|:)35/);
  await expect(await readConfirmedProductionHref(page)).toMatch(/rows=569%3A101%3A\d+%2C531%3A82%3A\d+/);

  // 2. 同档换搭配：凯尔特重投 ↔ 重型弩炮
  await openHash('/formations?civ=Celts&age=4&route=celts-halberdier-siege-deathball&n=70', { ready: '#formation-celts-halberdier-siege-deathball', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-weakness-bar')).toContainText('重投可能误伤长戟兵');
  await openLineupModalAndSelect(page, { routeId: 'celts-halberdier-siege-deathball', pick: '542' });
  await expect(page.getByTestId('fm-weakness-bar')).toContainText('沿直线打穿密集队列');
  await expect(page.getByTestId('fm-weakness-bar')).not.toContainText('误伤长戟兵');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,050');

  // 3. 波斯 ctech=488 与马扎尔 ctech=514 两态切换 + 隐藏科技播报零滞留
  await openHash('/formations?civ=Persians&age=4&route=persians-halberdier-crossbow-zero-gold&n=70', { ready: '[data-testid="fm-cost-tech-488"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-lineup-title')).toHaveText('长戟兵＋弩手');
  await expect(page.getByTestId('fm-weakness-bar')).toContainText('未研波斯步弓手，弩手仍耗金');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,575');
  await page.getByTestId('fm-cost-tech-488').click();
  await expect(page.getByTestId('fm-total-gold')).toHaveText('0');
  await expect(page.getByTestId('fm-weakness-bar')).toContainText('已计入波斯步弓手，训练 0 金');
  await expect(page.getByTestId('fm-batch-announcement')).toHaveText('已计入波斯步弓手');
  // 波斯开科技后同页直达法兰克：隐藏播报不得残留波斯步弓手
  await page.evaluate(() => {
    window.location.hash = '#/formations?civ=Franks&age=4&route=franks-paladin-skirmisher';
  });
  await expect(page.locator('#formation-franks-paladin-skirmisher')).toBeVisible();
  await expect(page.getByTestId('fm-batch-announcement')).toHaveText('');

  await openHash('/formations?civ=Magyars&age=4&route=magyars-huszar-trash-zero-gold&n=70', { ready: '[data-testid="fm-cost-tech-514"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-weakness-bar')).toContainText('未研科维尼安军队');
  await expect(page.getByTestId('fm-weakness-bar')).not.toContainText('514');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,575');
  await page.getByTestId('fm-cost-tech-514').click();
  await expect(page.getByTestId('fm-weakness-bar')).toContainText('已计入科维尼安军队，训练 0 金');
  await expect(page.getByTestId('fm-batch-announcement')).toHaveText('已计入科维尼安军队');
  // 马扎尔精矛组开科技后「换搭配」选长戟组：开关清空、1,575 金、播报不得残留已计入科维尼安军队
  await openLineupModalAndSelect(page, { routeId: 'magyars-huszar-trash-zero-gold', pick: '359.871' });
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,575');
  await expect(page.getByTestId('fm-weakness-bar')).toContainText('未研科维尼安军队，马扎尔骠骑仍耗金');
  await expect(page.getByTestId('fm-batch-announcement')).toHaveText('');

  // 4. 三宽双主题零横向溢出与数字不换行
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }]) {
    await page.setViewportSize(vp);
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&n=70', { ready: '#formation-franks-paladin-skirmisher', viewport: vp, theme });
      await expectNoHorizontalOverflow(page, `Franks ${vp.width} ${theme}`);
      await expectNoWrappedNums(page, '[data-testid="fm-weakness-bar"]');
    }
  }
});

test('异常链接禁用快捷档并回焦、逐行核账汇总、360 顺序与 390 实体不换行', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // P1-1: 全局冲突链接禁用快捷档与输入/步进/开关，仅横幅重设可恢复并省略 n 且回焦输入
  for (const cfg of [
    { path: '/formations?civ=Franks&age=3&n=201', presets: [16, 24, 40], expected: '24', expectN: false },
    { path: '/formations?civ=Franks&age=4&ctech=924&n=100', presets: [30, 70, 100], expected: '70', expectN: true },
  ]) {
    await openHash(cfg.path, { ready: '[data-testid="fm-invalid-batch-banner"]', viewport: DESKTOP, theme: 'light' });
    const beforeUrl = page.url();
    const totalInput = page.getByTestId('fm-total-input');
    await expect(totalInput).toBeDisabled();
    await expect(page.getByTestId('fm-total-minus')).toBeDisabled();
    await expect(page.getByTestId('fm-total-plus')).toBeDisabled();
    for (const p of cfg.presets) await expect(page.getByTestId(`fm-pop-preset-${p}`)).toBeDisabled();
    await expect(page.locator('#fm-duel')).toBeDisabled();
    await expect(page.locator('#fm-production-confirm')).toBeDisabled();
    await expect(page.locator('#fm-train-total')).toBeDisabled();
    expect(page.url()).toBe(beforeUrl);

    await page.getByTestId('fm-reset-batch-link').click();
    await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
    expect(hashParams(page).has('n')).toBe(cfg.expectN);
    expect(hashParams(page).has('ctech')).toBe(false);
    await expect(totalInput).toHaveValue(cfg.expected);
    await expect(totalInput).toBeEnabled();
    await expect(totalInput).toBeFocused();
    for (const p of cfg.presets) await expect(page.getByTestId(`fm-pop-preset-${p}`)).toBeEnabled();
    await expect(page.locator('#fm-train-total')).toBeEnabled();
  }

  // P1-1: 低预算链接禁用快捷档但保留步进与恢复（含合法队列保留与回焦）
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&n=1&queue=569:101:2,6:87:1', { ready: '[data-testid="fm-fix-total"]', viewport: DESKTOP, theme: 'light' });
  for (const p of [30, 70, 100]) await expect(page.getByTestId(`fm-pop-preset-${p}`)).toBeDisabled();
  await expect(page.getByTestId('fm-total-plus')).toBeEnabled();
  await page.getByTestId('fm-total-plus').click();
  await expect(page.getByTestId('fm-total-input')).toHaveValue('2');
  expect(hashParams(page).get('queue')).toBe('569:101:2,6:87:1');
  await expect(page.getByTestId('fm-pop-preset-30')).toBeEnabled();

  // P1-2 + P2-1 + P2-2: 格鲁吉亚双骑 100（开 924）与图皮 70 逐行小计、全队汇总、零未用、924 aria-describedby 与 360 阅读顺序
  await openHash('/formations?civ=Georgians&age=4&route=georgians-monaspa-field&pick=441.474&n=100&ctech=924', {
    ready: '[data-testid="fm-cost-tech-924"]',
    viewport: { width: 360, height: 800 },
    theme: 'light',
    waitFonts: true,
  });
  await expect(page.getByTestId('fm-cost-tech-924')).toHaveAttribute('aria-describedby', 'fm-pop-tech-hint-924');
  await expect(page.locator('#fm-pop-tech-hint-924')).toBeVisible();
  await expect(page.getByTestId('fm-population-summary')).toContainText('实编');
  await expect(page.getByTestId('fm-population-summary')).not.toContainText('未用 0 人口');
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-batch-subbox-441')).toContainText('63 批');
  await expect(page.getByTestId('fm-batch-subbox-441')).toContainText('5,040 食');
  await expect(page.getByTestId('fm-batch-subbox-474')).toContainText('62 批');
  await expect(page.getByTestId('fm-batch-subbox-474')).toContainText('2,480 木');
  await expect(page.getByTestId('fm-batch-subbox-474')).toContainText('3,720 金');
  await expect(page.getByTestId('fm-breakdown-summary')).toContainText('未用 0 人口');
  await expect(page.getByTestId('fm-breakdown-total-cost')).toContainText('5,040 食');
  const order360 = await page.evaluate(() => {
    const top = (sel: string) => {
      const el = document.querySelector(sel);
      return el ? el.getBoundingClientRect().top + window.scrollY : -1;
    };
    return {
      costTop: top('[data-testid="fm-cost-panel"]'),
      rosterTop: top('[data-testid="fm-lineup-card"]'),
      breakdownTop: top('[data-testid="fm-unit-price-breakdown"]'),
      readinessTop: top('[data-testid="formation-readiness"]'),
      supportTop: top('[data-testid="formation-support-buildings"]'),
    };
  });
  expect(order360.costTop).toBeGreaterThanOrEqual(0);
  expect(order360.costTop).toBeLessThan(order360.rosterTop);
  expect(order360.breakdownTop).toBeLessThan(order360.readinessTop);
  expect(order360.breakdownTop).toBeLessThan(order360.supportTop);
  await expectNoHorizontalOverflow(page, 'Georgians 360 order');

  await openHash('/formations?civ=Tupi&age=4&route=tupi-blackwood-halberdier&n=70', { ready: '[data-testid="fm-population-summary"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-population-summary')).toContainText('实编');
  await expect(page.getByTestId('fm-population-summary')).not.toContainText('未用 0 人口');
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-batch-subbox-359')).toContainText('35 批');
  await expect(page.getByTestId('fm-batch-subbox-359')).toContainText('1,225 食');
  await expect(page.getByTestId('fm-batch-subbox-359')).toContainText('875 木');
  await expect(page.getByTestId('fm-breakdown-summary')).toContainText('留余 0 只');
  await expect(page.getByTestId('fm-breakdown-summary')).toContainText('未用 0 人口');

  // P2-2: 390 宽下「200 实体」严格单行不折行（Range.getClientRects）
  await openHash('/formations?civ=Tupi&age=4&route=tupi-blackwood-halberdier&n=150', {
    ready: '[data-testid="fm-duel-cap-note"]',
    viewport: { width: 390, height: 844 },
    theme: 'light',
    waitFonts: true,
  });
  const rectCount = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="fm-duel-cap-note"]');
    if (!el) return -1;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const idx = (node.textContent ?? '').indexOf('200 实体');
      if (idx !== -1) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + '200 实体'.length);
        return range.getClientRects().length;
      }
    }
    return -1;
  });
  expect(rectCount).toBe(1);
});

test('帝王 200 人口稳态三态切换、孟加拉大乘、主动回填往返、逐键错误留存与 PK 双档缩编', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  // 1. 法兰克三态切换 + 跳持续生产主动回填
  await openHash('/formations?civ=Franks&age=4', { ready: '[data-testid="fm-steady-workspace"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('112 名');
  await expect(page.getByTestId('fm-steady-remaining')).toContainText('88 人口');
  await page.getByTestId('fm-steady-pace-2').click();
  await expect(page).toHaveURL(/pace=2/);
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('130 名');
  await page.getByTestId('fm-steady-mode-split').click();
  await page.getByTestId('fm-steady-split-120').click();
  await expect(page).toHaveURL(/sm=split.*sv=120|sv=120.*sm=split/);

  await page.getByTestId('fm-steady-mode-pace').click();
  await page.getByTestId('fm-steady-pace-3').click();
  await expect(page.getByTestId('fm-action-production')).toHaveCount(1);
  await page.getByTestId('fm-action-production').click();
  await expect(page).toHaveURL(/#\/production\?.*fm=/);
  await expect(page.getByTestId('production-origin-banner')).toBeVisible();
  await expect(page.getByTestId('production-apply-backfill')).toBeVisible();
  await page.locator('#production-count-0').fill('5');
  await page.locator('#production-count-0').press('Enter');
  await expect.poll(() => hashParams(page).get('rows') ?? '').toContain('569:101:5');
  await page.getByTestId('production-apply-backfill').click();
  await expect(page).toHaveURL(/#\/formations\?.*sm=bldg/);
  await expect(page.getByTestId('fm-steady-count-569')).toHaveValue('5');

  // 2. 孟加拉大乘开/关与返回原案
  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-halberdier-trash-zero-gold', { ready: '[data-testid="fm-steady-supply-toggle"]', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('fm-steady-supply-toggle').click();
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('78.3 人口');
  await page.getByTestId('fm-steady-maha').uncheck();
  await expect(page).toHaveURL(/maha=0/);
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('80 名村民');
  await expect(page.getByTestId('fm-steady-villagers')).not.toContainText('占 ');
  await page.getByTestId('fm-action-production').click();
  await expect(page.getByTestId('production-return-original')).toBeVisible();
  await page.getByTestId('production-return-original').click();
  await expect(page).toHaveURL(/#\/formations\?.*maha=0/);

  // 3. 逐键供给错误留存：孟加拉从真实入口带入，附加 maha=bad&ftech=bad，改捕鱼船并刷新仍双错误阻断
  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-halberdier-trash-zero-gold', { ready: '[data-testid="fm-action-production"]', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('fm-action-production').click();
  await expect(page).toHaveURL(/#\/production\?.*fm=/);
  const benBaseUrl = new URL(page.url());
  const benParams = new URLSearchParams(benBaseUrl.hash.split('?')[1] ?? '');
  benParams.set('sup', '1');
  benParams.set('maha', 'bad');
  benParams.set('ftech', 'bad');
  await openHash(`/production?${benParams.toString()}`, {
    ready: '[data-testid="production-origin-banner"]', viewport: DESKTOP, theme: 'light',
  });
  await expect(page.getByTestId('production-origin-blocked')).toBeVisible();
  await expect(page.getByTestId('production-apply-backfill')).toBeDisabled();
  await page.locator('#production-supply-ships').fill('1');
  await page.locator('#production-supply-ships').press('Enter');
  await expect.poll(() => page.url()).toContain('maha=bad');
  await expect.poll(() => page.url()).toContain('ftech=bad');
  await page.reload();
  await expect(page.getByTestId('production-origin-blocked')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('production-apply-backfill')).toBeDisabled();

  // 4. rows=...,broken 经过加座与刷新持续阻断，显式忽略后放行
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', { ready: '[data-testid="fm-action-production"]', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('fm-action-production').click();
  await expect(page).toHaveURL(/#\/production\?.*fm=/);
  const frBaseUrl = new URL(page.url());
  const frParams = new URLSearchParams(frBaseUrl.hash.split('?')[1] ?? '');
  frParams.set('rows', '569:101:4,broken');
  await openHash(`/production?${frParams.toString()}`, {
    ready: '[data-testid="production-origin-discard-rows"]', viewport: DESKTOP, theme: 'light',
  });
  await page.getByRole('button', { name: '需求 1 建筑数加 1', exact: true }).click();
  await expect.poll(() => page.url()).toContain('broken');
  await page.reload();
  await expect(page.getByTestId('production-origin-blocked')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('production-origin-discard-rows').click();
  await expect.poll(() => page.url()).not.toContain('broken');

  // 5. PK 双档无损缩编原位预览（图皮 n=150 -> 225 实体）
  await openHash('/formations?civ=Tupi&age=4&route=tupi-blackwood-halberdier&n=150', { ready: '[data-testid="fm-duel-scale"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-duel-over-200-note')).toContainText('手动本批');
  await page.getByTestId('fm-duel-scale-120').click();
  await expect(page.getByTestId('fm-duel-scale-preview')).toBeVisible();
  await expect(page.getByTestId('fm-duel-scale-preview')).toContainText('120 名');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-duel-scale-preview')).toHaveCount(0);
});

test('R1 回归：恢复解锁保留队列、余军 0/1 阻断报价、无效稳态草稿阻断跳转与主动回填摘要/重置', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // P1-1: 西班牙火枪+长戟（化学 47，含刷新与 0 座暂停受限行）与哥特近卫+长戟（无政府 16）恢复解锁后保留完整队列
  await openHash('/formations?civ=Spanish&age=4&route=handcannon-halberdier&sm=bldg&queue=5:87:7,359:12:5', {
    ready: '[data-testid="fm-assume-unlock-47"]', viewport: DESKTOP, theme: 'light',
  });
  await page.reload();
  await expect(page.getByTestId('fm-assume-unlock-47')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('fm-queue-error')).toHaveCount(0);
  await page.getByTestId('fm-assume-unlock-47').click();
  await expect.poll(() => hashParams(page).get('unlock')).toBe('47');
  expect(hashParams(page).get('queue')).toBe('5:87:7,359:12:5');
  await expect(page.getByTestId('fm-queue-error')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-count-5')).toHaveValue('7');
  await expect(page.getByTestId('fm-steady-count-359')).toHaveValue('5');

  await openHash('/formations?civ=Spanish&age=4&route=handcannon-halberdier&sm=bldg&queue=5:87:0,359:12:5', {
    ready: '[data-testid="fm-assume-unlock-47"]', viewport: DESKTOP, theme: 'light',
  });
  await page.getByTestId('fm-assume-unlock-47').click();
  await expect.poll(() => hashParams(page).get('queue')).toBe('5:87:0,359:12:5');
  await expect(page.getByTestId('fm-queue-error')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-count-5')).toHaveValue('0');

  await openHash('/formations?civ=Goths&age=4&route=goths-huskarl-halberdier&sm=bldg&queue=761:12:2,359:12:2', {
    ready: '[data-testid="fm-assume-unlock-16"]', viewport: DESKTOP, theme: 'light',
  });
  await page.getByTestId('fm-assume-unlock-16').click();
  await expect.poll(() => hashParams(page).get('unlock')).toBe('16');
  expect(hashParams(page).get('queue')).toBe('761:12:2,359:12:2');
  await expect(page.getByTestId('fm-queue-error')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-count-761')).toHaveValue('2');

  // P1-2: 法兰克 100+100（余军 0）与波斯 13+14（余军 1）无手动 n 时无 70 人口报价，保留持续生产入口，手动 n=70 恢复
  for (const url of [
    '/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&sm=bldg&queue=569:101:100,6:87:100',
    '/formations?civ=Persians&age=4&route=persians-halberdier-crossbow-zero-gold&sm=bldg&queue=359:12:13,24:87:14',
  ]) {
    await openHash(url, { ready: '[data-testid="fm-steady-cost-blocked-note"]', viewport: DESKTOP, theme: 'light' });
    await expect(page.getByTestId('fm-total-prices')).toHaveCount(0);
    await expect(page.getByTestId('fm-action-train-total')).toBeDisabled();
    await expect(page.getByTestId('fm-action-duel')).toBeDisabled();
    await expect(page.getByTestId('fm-action-production')).toBeEnabled();
    await page.getByTestId('fm-details-toggle').click();
    await expect(page.getByTestId('fm-unit-price-breakdown')).toHaveCount(0);
    await openHash(`${url}&n=70`, { ready: '[data-testid="fm-total-prices"]', viewport: DESKTOP, theme: 'light' });
    await expect(page.getByTestId('fm-action-train-total')).toBeEnabled();
  }

  // P1-3 + P2-1: 无效稳态草稿（101 / 空 / 全零 / split 19）阻断全部下游跳转与分享，合法修正后恢复，并显示逐路产速与农军对照
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&sm=bldg&queue=569:101:5,6:87:4', {
    ready: '[data-testid="fm-steady-rate-569"]', viewport: DESKTOP, theme: 'light',
  });
  await expect(page.getByTestId('fm-steady-rate-569')).toContainText('产速');
  const expectDownstreamDisabled = async (disabled: boolean) => {
    for (const tid of ['fm-action-duel', 'fm-action-production', 'fm-action-train-total', 'formation-copy-link']) {
      if (disabled) await expect(page.getByTestId(tid)).toBeDisabled();
      else await expect(page.getByTestId(tid)).toBeEnabled();
    }
  };
  await page.getByTestId('fm-steady-count-569').fill('101');
  await expect(page.getByTestId('fm-steady-draft-error')).toBeVisible();
  await expectDownstreamDisabled(true);
  await page.getByTestId('fm-steady-count-6').fill('3');
  await expect(page.getByTestId('fm-steady-draft-error')).toBeVisible();
  await expectDownstreamDisabled(true);
  await page.getByTestId('fm-steady-count-569').fill('');
  await expectDownstreamDisabled(true);
  await page.getByTestId('fm-steady-count-569').fill('0');
  await expect.poll(() => hashParams(page).get('queue')).toBe('569:101:0,6:87:3');
  await expect(page.getByTestId('fm-steady-rate-569')).toContainText('暂停产出');
  await page.getByTestId('fm-steady-count-6').fill('0');
  await expect(page.getByTestId('fm-steady-draft-error')).toContainText('大于 0 座');
  await expectDownstreamDisabled(true);
  await page.getByTestId('fm-steady-count-569').fill('6');
  await expect(page.getByTestId('fm-steady-draft-error')).toHaveCount(0);
  await expectDownstreamDisabled(false);
  await expect.poll(() => hashParams(page).get('queue')).toBe('569:101:6,6:87:0');
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('110 名');
  await page.getByTestId('fm-action-production').click();
  await expect(page).toHaveURL(/#\/production\?.*rows=569%3A101%3A6%2C6%3A87%3A0|rows=569:101:6,6:87:0/);
  await page.getByTestId('production-return-original').click();
  await expect(page.getByTestId('fm-steady-mode-split')).toBeVisible();

  await page.getByTestId('fm-steady-mode-split').click();
  await expect(page.getByTestId('fm-steady-split-compare')).toContainText('已选目标');
  await page.getByTestId('fm-steady-split-input').fill('19');
  await expect(page.getByTestId('fm-steady-split-error')).toBeVisible();
  await expectDownstreamDisabled(true);
  await page.getByTestId('fm-steady-split-input').fill('120');
  await expect(page.getByTestId('fm-steady-split-error')).toHaveCount(0);
  await expectDownstreamDisabled(false);
  await expect.poll(() => hashParams(page).get('sv')).toBe('120');

  // P1-4: 法兰克 112 村 -> 生产页改 5+5、取消征招、加捕鱼船 -> 回填落地聚焦变更摘要 -> 一键恢复默认帝王假设回 112 村
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', {
    ready: '[data-testid="fm-steady-villagers"]', viewport: DESKTOP, theme: 'light',
  });
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('112 名');
  await page.getByTestId('fm-action-production').click();
  await expect(page).toHaveURL(/#\/production\?.*fm=/);
  await page.locator('#production-count-0').fill('5');
  await page.locator('#production-count-0').press('Enter');
  await page.getByRole('checkbox', { name: /征招/ }).uncheck();
  await page.locator('#production-supply-toggle').click();
  await page.locator('#production-supply-ships').fill('1');
  await page.locator('#production-supply-ships').press('Enter');
  await page.getByTestId('production-apply-backfill').click();
  const summary = page.getByTestId('fm-backfill-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toBeFocused();
  await expect(summary).toContainText('5 座');
  await expect(summary).toContainText('征招');
  await expect(summary).toContainText('捕鱼船');
  // R2 P1-2: 保留摘要前提下逐键输入 1 -> 300ms -> 0，不得抢焦丢第二键
  const count569 = page.getByTestId('fm-steady-count-569');
  await count569.click();
  await count569.selectText();
  await page.keyboard.press('1');
  await page.waitForTimeout(300);
  await page.keyboard.press('0');
  await expect(count569).toHaveValue('10');
  await expect(count569).toBeFocused();
  await expect.poll(() => hashParams(page).get('queue')).toBe('569:101:10,6:87:5');
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('167 名');
  await page.getByTestId('fm-steady-techs').locator('summary').click();
  await page.getByTestId('fm-steady-tech-315').click();
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('221 名');
  await expect(page.getByTestId('fm-steady-unreachable')).toBeVisible();
  await page.getByTestId('fm-action-production').click();
  await expect(page.locator('#production-count-0')).toHaveValue('10');
  await expect(page.locator('#production-count-1')).toHaveValue('5');
  await page.getByTestId('production-return-original').click();
  await expect(page.getByTestId('fm-reset-default-imperial')).toBeVisible();
  await page.getByTestId('fm-reset-default-imperial').click();
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('112 名');
  expect(hashParams(page).get('stech')).toBeNull();
  expect(hashParams(page).get('queue')).toBeNull();

  // R2 P2-1 + P2-2: 解锁恢复后清除过期未确认提示；390 窄屏回填首次聚焦滚入视口
  await openHash('/formations?civ=Spanish&age=4&route=handcannon-halberdier&unlock=47&sm=bldg&queue=5:87:7,359:12:5', {
    ready: '[data-testid="fm-action-production"]', viewport: { width: 390, height: 844 }, theme: 'light',
  });
  await page.getByTestId('fm-action-production').click();
  await page.getByRole('checkbox', { name: /化学/ }).uncheck();
  await page.getByTestId('production-apply-backfill').click();
  await page.getByTestId('fm-assume-unlock-47').click();
  await expect(page.getByTestId('fm-backfill-summary')).toBeVisible();
  await expect(page.getByTestId('fm-backfill-summary')).toBeFocused();
  await expect(page.getByTestId('fm-backfill-summary')).not.toContainText('尚未确认解锁科技');
  const box = await page.getByTestId('fm-backfill-summary').boundingBox();
  const topbarBottom = await page.evaluate(() => document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0);
  expect(box && box.y >= topbarBottom && box.y < 844).toBe(true);

  // R3 P1: 异步重算完成前快速连按 1、0 不退回旧值 5 导致提交 50+4
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&sm=bldg&queue=569:101:5,6:87:4', { ready: '[data-testid="fm-steady-count-569"]', viewport: { width: 390, height: 844 }, theme: 'light' });
  const rapidInput = page.getByTestId('fm-steady-count-569');
  await rapidInput.click(); await rapidInput.selectText();
  await page.keyboard.press('1'); await page.keyboard.press('0');
  await expect(rapidInput).toHaveValue('10'); await expect(rapidInput).toBeFocused();
  await expect.poll(() => hashParams(page).get('queue')).toBe('569:101:10,6:87:4');
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('213 名');
  await page.getByTestId('fm-action-production').click();
  await expect(page.locator('#production-count-0')).toHaveValue('10'); await expect(page.locator('#production-count-1')).toHaveValue('4');
  // R3 P2-1: 同文明跨路线后退不串草稿
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&sm=split&sv=120', { ready: '[data-testid="fm-steady-split-input"]', viewport: DESKTOP, theme: 'light' });
  await page.evaluate(() => { window.location.hash = '#/formations?civ=Franks&age=4&route=franks-halberdier-light-cavalry-zero-gold&sm=split&sv=120'; });
  await expect(page.getByTestId('fm-steady-split-input')).toHaveValue('120');
  await page.getByTestId('fm-steady-split-input').fill('19');
  await expect(page.getByTestId('fm-steady-split-error')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('fm-steady-split-input')).toHaveValue('120');
  await expect(page.getByTestId('fm-steady-split-error')).toHaveCount(0);
  await expect(page.getByTestId('fm-action-production')).toBeEnabled();

  // 普通持续生产入口无来源条
  await openHash('/production', { ready: '[data-testid="production-page"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('production-origin-banner')).toHaveCount(0);
});

test('issue 2615: 法兰克三时代一键进 PK 带满战斗科技及无科技重开保 0', async ({ page, openHash }) => {
  for (const [path, count, label] of [
    ['/formations', 13, '稳态 88 名'],
    ['/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&n=30', 13, '手动 30 名'],
    ['/formations?age=2', 2, '推荐 10 名'],
    ['/formations?age=3', 5, '推荐 24 名'],
  ] as const) {
    await openHash(path, { ready: '#fm-duel', viewport: DESKTOP, theme: 'light' });
    await expect(page.locator('#fm-duel')).toContainText(label);
    await expect(page.getByTestId('fm-duel-roster-strip')).toContainText('本次参战');
    await page.locator('#fm-duel').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    const ma = JSON.parse(hashParams(page).get('ma') ?? '{}') as { techs?: string[] };
    expect(ma.techs?.length, path).toBe(count);
  }
  await page.locator('.mix-side.side-a .mix-presets button', { hasText: '无科技' }).click();
  const zeroUrl = new URL(page.url()).hash.slice(1);
  await page.goto(`./#${zeroUrl}`);
  await expect(page.locator('.mix-side.side-a .mix-presets')).toBeVisible();
  expect((JSON.parse(hashParams(page).get('ma') ?? '{}') as { techs?: string[] }).techs).toEqual([]);
});
