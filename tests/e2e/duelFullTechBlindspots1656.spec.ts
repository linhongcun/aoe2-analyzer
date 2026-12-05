import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../src/domain/mixedDuelParams';

const source = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8')) as Parameters<typeof mixedDataVersion>[0];
const DATA_VER = mixedDataVersion(source);

function attachErrorGuard(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function openHash(page: Page, hash: string, width = 1280, height = 800, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height });
  if (!page.url().startsWith('http')) {
    await page.goto('./', { waitUntil: 'domcontentloaded' });
  }
  await page.evaluate((t) => {
    window.localStorage.setItem('aoe2-theme', t);
    document.documentElement.setAttribute('data-theme', t);
  }, theme);
  await page.goto('about:blank');
  await page.goto(`./#${hash}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function checkNoOverflowOrWrap(page: Page, rootSel: string, selector: string, vw: number) {
  const res = await page.evaluate(
    ({ rootSel, selector, vw }) => {
      const root = document.querySelector(rootSel);
      if (!root) return { found: false, overflow: 999, wrapped: [] as string[] };
      const overflow = document.documentElement.scrollWidth - vw;
      const wrapped: string[] = [];
      for (const el of root.querySelectorAll(selector)) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const textRects: DOMRect[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          if (node.textContent && node.textContent.trim().length > 0) {
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const r of range.getClientRects()) {
              if (r.width > 0 && r.height > 0) textRects.push(r);
            }
          }
          node = walker.nextNode();
        }
        const tops = new Set(textRects.map((r) => Math.round(r.top / 4)));
        if (tops.size > 1) wrapped.push((el.textContent ?? '').trim());
      }
      return { found: true, overflow, wrapped };
    },
    { rootSel, selector, vw },
  );
  expect(res.found, `${rootSel} visible`).toBe(true);
  expect(res.overflow, `overflow at ${vw}px`).toBeLessThanOrEqual(1);
  expect(res.wrapped, `wrapped (${selector}) at ${vw}px`).toEqual([]);
}

test('issue 1656: 单兵满科技自动纳入未建模科技、马普切 1380 双态与 9 处盲区正反例', async ({ page }) => {
  test.setTimeout(90000);
  const errors = attachErrorGuard(page);

  // 1) 斯拉夫 567 冠军 vs 日本 567 冠军 30v30 帝王满科技：皇家卫队自动勾选并计入近战践踏，取消后践踏说明消失、研究费降低且战果变化，再勾选恢复
  await openHash(page, '/duel?a=567.Slavs.4.f.&b=567.Japanese.4.f.&m=n&na=30&nb=30');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="trample-note-a"]')).toContainText('来自皇家卫队');
  await expect(page.locator('[data-t="contact-trample-a"]')).toContainText('已计入');
  const winBefore = await page.locator('#duel-res h2.duel-win').innerText();
  await page.locator('#duel-a details.duel-tech summary').click();
  const druzBox = page.locator('#duel-a label.simt').filter({ has: page.getByRole('link', { name: '皇家卫队', exact: true }) });
  await expect(druzBox.locator('input')).toBeChecked();
  const researchBefore = await page.locator('#duel-a details.duel-tech').innerText();
  await druzBox.locator('input').uncheck();
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="trample-note-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="contact-trample-a"]')).toHaveCount(0);
  const researchAfter = await page.locator('#duel-a details.duel-tech').innerText();
  const winAfter = await page.locator('#duel-res h2.duel-win').innerText();
  expect(researchAfter).not.toBe(researchBefore);
  expect(winAfter).not.toBe(winBefore);
  await druzBox.locator('input').check();
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="trample-note-a"]')).toContainText('来自皇家卫队');
  await expect(page.locator('[data-t="contact-trample-a"]')).toContainText('已计入');
  await expect(page.locator('#duel-res h2.duel-win')).toHaveText(winBefore);

  // 2) 图皮 2581 帝王满科技等资源：箭毒自动触发
  await openHash(page, '/duel?a=2581.Tupi.4.f.&b=492.Britons.4.f.&m=r&bud=3000');
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toContainText(['命中后持续伤害 · 箭毒']);

  // 3) 意大利 vs 西班牙 532 快速喷火船 10v10：A 有虹吸管+燃烧弹，B 仅有虹吸管（零燃烧弹）
  await openHash(page, '/duel?a=532.Italians.4.f.&b=532.Spanish.4.f.&m=n&na=10&nb=10');
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText(['充能远程攻击 · 虹吸管', '沉没爆炸 · 燃烧弹']);
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="b"] .pk-unm-pill')).toHaveText(['充能远程攻击 · 虹吸管']);

  // 4) 马普切精锐科那 2568 等资源 3000：默认勾选布图马普（55/34，33 名，2937），取消后还原（65/40，28 名，新版文案无过时字样）
  await openHash(page, '/duel?a=2568.Mapuche.4.f.&b=359.Britons.4.f.&m=r&bud=3000');
  const cardA = page.locator('#duel-a');
  await expect(cardA.locator('[data-t="pk-price"]')).toContainText('55');
  await expect(cardA.locator('[data-t="pk-price"]')).toContainText('34');
  await expect(cardA.locator('[data-t="pk-count"] b')).toHaveText('33');
  await expect(cardA.locator('[data-t="pk-spent"]')).toHaveText('2937 / 3000');
  await expect(cardA.locator('[data-t="pk-accounted"][data-partial="true"]')).toContainText('另含未解码效果，当前价格非完整最终价');
  await cardA.locator('details.duel-tech summary').click();
  const butalBox = cardA.locator('label.simt').filter({ has: page.getByRole('link', { name: '布图马普', exact: true }) });
  await expect(butalBox.locator('input')).toBeChecked();
  await butalBox.locator('input').uncheck();
  await expect(cardA.locator('[data-t="pk-price"]')).toContainText('65');
  await expect(cardA.locator('[data-t="pk-price"]')).toContainText('40');
  await expect(cardA.locator('[data-t="pk-count"] b')).toHaveText('28');
  await expect(cardA.locator('[data-t="pk-available"][data-partial="true"]')).toHaveText('可计入未勾选：布图马普（另含未解码效果，勾选后计入已解码折扣）');
  await expect(cardA).not.toContainText('满科技不自动勾选');

  // 5) 魏虎豹骑 1951 vs 阿兹特克豹勇士 726 无科技：双固有机制触发，且已选 0 项科技零误报
  await openHash(page, '/duel?a=1951.Wei.4..&b=726.Aztecs.4..&m=1');
  await expect(page.locator('#duel-a details.duel-tech summary')).toContainText('已选 0 项');
  await expect(page.locator('#duel-b details.duel-tech summary')).toContainText('已选 0 项');
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText(['击杀属性成长']);
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="b"] .pk-unm-pill')).toHaveText(['击杀攻击成长']);

  // 6) 吴火弓手 1970 vs 442 船只触发赤壁战术，vs 567 陆军零误报（仅保留固有充能齐射与固有溅射）
  await openHash(page, '/duel?a=1970.Wu.4.f.&b=442.Spanish.4.f.&m=n&na=10&nb=10');
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText([
    '充能多箭齐射',
    '固有溅射伤害',
    '对船火焰伤害 · 赤壁战术',
  ]);
  await openHash(page, '/duel?a=1970.Wu.4.f.&b=567.Spanish.4.f.&m=n&na=10&nb=10');
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText(['充能多箭齐射', '固有溅射伤害']);
  await expect(page.locator('[data-t="pk-unmodeled"]')).not.toContainText('赤壁战术');

  expect(errors).toEqual([]);
});

test('issue 1656: 混编胡斯派后排远程减伤条件触发、零误报与马普切部分费用文案及带入', async ({ page }) => {
  test.setTimeout(60000);
  const errors = attachErrorGuard(page);

  const hussiteVsRanged: MixedDuelInput = {
    rule: 'frontline-v2',
    data: DATA_VER,
    a: {
      civ: 'Bohemians',
      age: '4',
      techs: [],
      rows: [
        { uid: '1706', qty: '5' },
        { uid: '5', qty: '15' },
      ],
    },
    b: { civ: 'Britons', age: '4', techs: [], rows: [{ uid: '492', qty: '25' }] },
  };
  await openHash(page, '/duel?' + encodeMixedDuel(hussiteVsRanged));
  await page.locator('section.mix-side.side-a').getByRole('button', { name: '满科技', exact: true }).click();
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"][data-unit="1706"] .pk-unm-pill')).toHaveText(['多弹丸 / 副弹丸', '后排远程减伤']);
  await expect(page.getByRole('link', { name: '计算 A 方训练费用', exact: true })).toBeVisible();

  // 对纯近战对手时胡斯派后排远程减伤静默
  const hussiteVsMelee: MixedDuelInput = {
    ...hussiteVsRanged,
    b: { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '567', qty: '20' }] },
  };
  await openHash(page, '/duel?' + encodeMixedDuel(hussiteVsMelee));
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"][data-unit="1706"] .pk-unm-pill')).toHaveText(['多弹丸 / 副弹丸']);

  // 马普切混编满科技：部分费用科技新版文案 + 带入训练总价零拦截
  const mapucheMix: MixedDuelInput = {
    rule: 'frontline-v2',
    data: DATA_VER,
    a: { civ: 'Mapuche', age: '4', techs: [], rows: [{ uid: '2568', qty: '10' }] },
    b: { civ: 'Britons', age: '4', techs: [], rows: [{ uid: '359', qty: '15' }] },
  };
  await openHash(page, '/duel?' + encodeMixedDuel(mapucheMix));
  const sideA = page.locator('section.mix-side.side-a');
  await sideA.getByRole('button', { name: '满科技', exact: true }).click();
  await sideA.locator('summary').filter({ hasText: '自选科技' }).click();
  await expect(sideA).toContainText('部分费用已解码，另含未解码效果（不影响混编战果；带入训练费用按估算折算）');
  const linkA = page.getByRole('link', { name: '计算 A 方训练费用', exact: true });
  await expect(linkA).toBeVisible();
  await linkA.click();
  await expect(page.getByTestId('train-total-result')).toContainText('估算，未完整计入');

  expect(errors).toEqual([]);
});

test('issue 1656: 三宽（1280/390/360）× 双主题 0 溢出、胶囊与数字 0 折行、UnitCivRankTable 与 WCAG AA', async ({ page }) => {
  test.setTimeout(90000);
  const errors = attachErrorGuard(page);

  for (const [width, height] of [
    [1280, 800],
    [390, 844],
    [360, 760],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(page, '/duel?a=532.Italians.4.f.&b=726.Aztecs.4..&m=n&na=10&nb=10', width, height, theme);
      await expect(page.locator('[data-t="pk-unmodeled"]')).toBeVisible();
      await checkNoOverflowOrWrap(page, '#duel', '.pk-unm-pill, .num.nw', width);
      const duelAxe = await new AxeBuilder({ page }).include('[data-t="pk-unmodeled"]').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(duelAxe.violations, `duel axe ${width} ${theme}`).toEqual([]);
    }
  }

  // UnitCivRankTable 360px 浅/深主题：长戟兵 359（蜀盘蛇阵/丹麦哈马思克/撒克逊盾墙）0 溢出与 .nw 0 折行
  for (const theme of ['light', 'dark'] as const) {
    await openHash(page, '/unit/359', 360, 760, theme);
    const rankSec = page.locator('.ucr-table-wrap');
    await expect(rankSec).toBeVisible();
    const moreBtn = page.locator('.ucr-more-btn');
    if (await moreBtn.isVisible()) await moreBtn.click();
    await expect(rankSec.locator('tr[data-civ="Shu"]')).toContainText('未计入：相邻额外生命 · 盘蛇阵');
    await expect(rankSec.locator('tr[data-civ="Danes"]')).toContainText('未计入：失血提高攻击 · 哈马思克');
    await expect(rankSec.locator('tr[data-civ="Saxons"]')).toContainText('未计入：成群额外护甲 · 盾墙');
    await checkNoOverflowOrWrap(page, '.ucr-table-wrap', '.ucr-tag.is-mech .nw, .num.nw', 360);
    const rankAxe = await new AxeBuilder({ page }).include('.ucr-table-wrap').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(rankAxe.violations, `unitCivRank axe 360 ${theme}`).toEqual([]);
  }

  expect(errors).toEqual([]);
});
