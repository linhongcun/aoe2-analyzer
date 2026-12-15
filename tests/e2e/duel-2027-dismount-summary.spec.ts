/**
 * issue 2027：保加利亚骑兵下马战损主副双口径与全 9 处骑乘/下马拆解展示 E2E 回归（360/390/1280 × 浅/深双主题 + Axe WCAG AA）。
 */
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

async function expectAxeZero(page: Page, label: string) {
  const res = await new AxeBuilder({ page })
    .include('main')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(res.violations, `${label} Axe violations`).toEqual([]);
}

test('AC-1 & AC-4: 17v41 失马零彻底阵亡——全 9 处同源拆解、双口径参照、10 局均值、存活双线、分享图与 390px 定位条', async ({
  page,
  openHash,
}) => {
  await openHash('/duel?a=1225.Bulgarians.3.f&b=358.Franks.3.f&m=w&bud=2400', {
    ready: '[data-t="pk-trade-ref"]',
    viewport: { width: 1280, height: 900 },
  });

  // ① 主横幅
  const headline = page.locator('[data-t="duel-outcome-head"]');
  await expect(headline).toContainText('1 骑乘 + 16 下马');

  // ③ 2D 回放终局帧：纯数字节点保护 + 0 彻底阵亡 + 失马提醒
  const replay = page.locator('[data-t="battle-replay"]');
  await replay.locator('[data-t="replay-marker-end"]').click();
  const aAliveText = (await replay.locator('[data-t="replay-live-alive-a"]').textContent())?.trim() ?? '';
  const aLostText = (await replay.locator('[data-t="replay-live-lost-a"]').textContent())?.trim() ?? '';
  expect(aAliveText).toBe('17');
  expect(aLostText).toBe('0');
  await expect(replay.locator('[data-t="replay-live-dismount-a"]')).toHaveText('1骑+16下马');
  await expect(replay.locator('[data-t="replay-live-dismount-lost-a"]')).toHaveText('失马 16 骑');
  await expect(replay.locator('.br-side-card.is-a')).toContainText('0 彻底阵亡');
  await expect(replay.locator('.br-side-card.is-a')).not.toContainText('无阵亡');

  // ④ 2D 仿真摘要
  await expect(page.locator('[data-t="contact-dismount-a"]')).toHaveText('1 骑乘 + 16 下马');

  // ⑤ 数量表 + 双口径交换比（禁裸 A 无阵亡、禁 ∞、禁英文 total）
  await expect(page.locator('#duel-res table.duel-tab-dismount')).toContainText('（1 骑 + 16 下马）');
  await expect(page.locator('[data-t="pk-trade-value"]')).toHaveText('A 无彻底阵亡（16 骑失马）');
  await expect(page.locator('[data-t="pk-trade"]')).not.toContainText('∞');
  await expect(page.locator('[data-t="pk-trade"]')).not.toContainText('total');
  await expect(page.locator('[data-t="pk-trade-loss-a"]')).toContainText('另 16 骑已下马失马');
  await expect(page.locator('[data-t="pk-trade-ref-value"]')).toHaveText('1 : 1.08');
  await expect(page.locator('[data-t="pk-trade-ref-raw-ratio"]')).toHaveText('原始 1:1:1 参照 1 : 1.18');
  await expect(page.locator('[data-t="pk-trade-ref"]')).toContainText(`DE ${DATA_SOURCES.patch.build}`);

  // ⑧ 存活双线折线图：图例位于 svg 前，护 .duel-chart + .tl-axis
  await expect(page.locator('[data-t="duel-chart-legend"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-chart-mounted-a"]')).toBeVisible();
  await expect(page.locator('#duel-res .duel-chart + .tl-axis')).toBeVisible();

  // ⑨ 分享图生成
  await page.getByRole('button', { name: '生成分享图', exact: true }).click();
  await expect(page.locator('.share-preview img')).toBeVisible();

  // ② 390px 浮底定位条
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId('duel-sticky-result')).toContainText('剩余 17 个（1骑+16下马）');

  // ⑦ 随机弹道场景的 10 局下马拆解 + .br-link-btn >= 44x44
  await openHash('/duel?a=1225.Bulgarians.3.f&b=24.Britons.3.f&m=n&na=17&nb=30', {
    ready: '[data-t="replay-multi-run"]',
    viewport: { width: 1280, height: 900 },
  });
  const stochasticReplay = page.locator('[data-t="battle-replay"]');
  await stochasticReplay.locator('[data-t="replay-multi-run"]').click();
  await expect(stochasticReplay.locator('[data-t="replay-multi-panel"]')).toBeVisible({ timeout: 15_000 });
  await expect(stochasticReplay.locator('[data-t="replay-multi-panel"]')).toContainText('有效返回 10 / 10 局');
  await expect(stochasticReplay.locator('[data-t="replay-multi-dismount-a"]')).toContainText('下马');
  await expect(stochasticReplay.locator('[data-t="replay-multi-mounted-lost-a"]')).toContainText('失马全损均损');
  const collapseBox = await stochasticReplay.locator('[data-t="replay-multi-panel"] .br-link-btn').boundingBox();
  expect(collapseBox!.width).toBeGreaterThanOrEqual(44);
  expect(collapseBox!.height).toBeGreaterThanOrEqual(44);
});

test('AC-1 补充分支：23v50（有死全失马）、23v35（部分失马零死）、21v52（全灭隐参照保虚线）与 23v22 百科直达', async ({
  page,
  openHash,
}) => {
  // 23v50：有彻底阵亡 + 有下马存活 -> 主副双交换比同现
  await openHash('/duel?a=1227.Bulgarians.4.f&b=359.Franks.4.f&m=r&bud=3000', { ready: '[data-t="pk-trade-ref"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="pk-trade-value"]')).toHaveText(/^1 : \d+\.\d{2}$/);
  await expect(page.locator('[data-t="pk-trade-ref-value"]')).toHaveText(/^1 : \d+\.\d{2}$/);
  await expect(page.locator('[data-t="pk-trade-ref-loss-a"]')).toContainText('彻底阵亡');
  await expect(page.locator('[data-t="pk-trade-ref"]')).not.toContainText('total');

  // 23v35：部分骑乘 + 部分下马 + 0 彻底阵亡 -> 「A 无彻底阵亡（N 骑失马）」
  await openHash('/duel?a=1227.Bulgarians.4.f&b=359.Franks.4.f&m=n&na=23&nb=35', { ready: '[data-t="pk-trade-ref"]' });
  await expect(page.locator('[data-t="pk-trade-value"]')).toHaveText(/^A 无彻底阵亡（\d+ 骑失马）$/);
  await expect(page.locator('[data-t="pk-trade-ref-value"]')).toHaveText(/^1 : \d+\.\d{2}$/);

  // 21v52：v0.198.3 全灭局（dismountedAlive === 0, dismountedTotal > 0）-> 隐副卡、折线图保虚线
  await openHash('/duel?a=1227.Bulgarians.4.f&b=359.Japanese.4.f&m=w&bud=3000', { ready: '[data-t="pk-trade"]' });
  await expect(page.locator('[data-t="pk-trade-ref"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-chart-mounted-a"]')).toBeVisible();

  // 百科直达 23v22
  await openHash('/duel?a=1225.Bulgarians.3.c&b=38.Bulgarians.3.c&m=r&bud=3000', { ready: '[data-t="pk-trade-ref"]' });
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('骑乘 + ');
  await expect(page.locator('[data-t="pk-trade-ref-value"]')).toHaveText(/^1 : \d+\.\d{2}$/);
});

test('AC-2: 1v1 下马反杀（1227 vs 330）初帧 140/140 -> 终局 46/50 切换与 390px 定位条', async ({ page, openHash }) => {
  await openHash('/duel?a=1227.Bulgarians.4.f&b=330.Byzantines.4.f&m=1', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-dismount-badge"]')).toHaveText('下马形态存活');
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('46 / 50');
  await expect(page.locator('[data-t="duel-outcome-head"]')).not.toContainText('46 / 140');

  const replay = page.locator('[data-t="battle-replay"]');
  await expect(replay.locator('[data-t="replay-A"]')).toContainText('140 / 140 生命');
  await replay.locator('[data-t="replay-marker-end"]').click();
  await expect(replay.locator('[data-t="replay-dismount-chip-a"]')).toHaveText('下马存活');
  await expect(replay.locator('[data-t="replay-A"]')).toContainText('46 / 50 生命');
  await expect(replay.locator('.br-side-card.is-a')).toContainText('下马满血');

  // 拖回首帧恢复 140/140
  await replay.locator('[data-t="replay-marker-start"]').click();
  await expect(replay.locator('[data-t="replay-A"]')).toContainText('140 / 140 生命');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const sticky = page.getByTestId('duel-sticky-result');
  await expect(sticky).toContainText('下马存活');
  await expect(sticky).toContainText('46 / 50');
});

test('AC-3: 混编分层拆解与「含 Y 下马」防误标（骑兵行拆解、掷矛手零标注、总计绝不标骑乘）', async ({ page, openHash }) => {
  const ma = encodeURIComponent(JSON.stringify({ civ: 'Bulgarians', age: '4', techs: ['67', '81', '199', '211', '435', '39', '68', '82', '93', '200', '212', '437', '685', '47', '75', '80', '201'], rows: [{ uid: '1227', qty: '20' }, { uid: '6', qty: '10' }] }));
  const mb = encodeURIComponent(JSON.stringify({ civ: 'Franks', age: '4', techs: ['67', '74', '602', '68', '76', '215', '75', '77'], rows: [{ uid: '359', qty: '40' }] }));
  const url = `/duel?m=mix&rule=${MIXED_RULE}&data=${encodeURIComponent(CURRENT_DATA)}&ma=${ma}&mb=${mb}`;
  await openHash(url, { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });

  const head = page.locator('[data-t="duel-outcome-head"]');
  await expect(head).toContainText(/含 \d+ 下马/);
  await expect(head).not.toContainText('骑乘');

  // 逐兵种表：第 1 行骑兵有拆解，第 2 行掷矛手零下马标注，合计行仅写「含 N 下马」
  const armyA = page.locator('.mix-army-result').first();
  await expect(armyA.locator('[data-t="mix-dismount-pill-a"]')).toHaveText(/^含 \d+ 下马$/);
  const bodyRows = armyA.locator('tbody tr');
  await expect(bodyRows.nth(0)).toContainText(/\d+ 骑 \+ \d+ 下马/);
  await expect(bodyRows.nth(0)).toContainText(/失马 \d+ 骑/);
  await expect(bodyRows.nth(1)).not.toContainText('下马');
  await expect(bodyRows.nth(1)).not.toContainText('失马');
  const foot = armyA.locator('tfoot tr');
  await expect(foot).toContainText(/含 \d+ 下马/);
  await expect(foot).not.toContainText(/\d+ 骑 \+/);

  // 回放终局逐行与总卡
  const replay = page.locator('[data-t="battle-replay"]');
  await replay.locator('[data-t="replay-marker-end"]').click();
  await expect(replay.locator('[data-t="replay-live-dismount-a"]')).toHaveText(/^含 \d+ 下马$/);
  await expect(replay.locator('.br-side-card.is-a .br-mix-row').nth(0)).toContainText(/\d+ 骑 \+ \d+ 下马/);
  await expect(replay.locator('.br-side-card.is-a .br-mix-row').nth(1)).not.toContainText('下马');

  // 390px 浮底定位条
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const sticky = page.getByTestId('duel-sticky-result');
  await expect(sticky).toContainText(/含 \d+ 下马/);
  await expect(sticky).not.toContainText('骑');
});

test('AC-5: 镜像双虚线、非下马/单形态 1252/71v23 恢复 2D 下马绿卡/超 120 回落零噪音 + 360/390/1280 双主题零溢出零折行 Axe 0 违规', async ({
  page,
  openHash,
}) => {
  // 10v10 镜像双虚线
  await openHash('/duel?a=1227.Bulgarians.4.f&b=1227.Bulgarians.4.f&m=n&na=10&nb=10', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-chart-mounted-a"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-chart-mounted-b"]')).toBeVisible();

  // 非下马对照 17v27 零噪音
  await openHash('/duel?a=569.Franks.4.c&b=359.Bulgarians.4.c&m=n&na=17&nb=27', { ready: '[data-t="pk-trade"]' });
  await expect(page.locator('[data-t="pk-trade-ref"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-chart-mounted-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-chart-legend"]')).not.toContainText('下马');

  // 单形态 1252 零噪音
  await openHash('/duel?a=1252.Bulgarians.3.f&b=358.Franks.3.f&m=n&na=10&nb=10', { ready: '[data-t="pk-trade"]' });
  await expect(page.locator('[data-t="pk-trade-ref"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-chart-mounted-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-chart-legend"]')).not.toContainText('下马');

  // 71v23 哥特长戟 vs 保加利亚精锐骑兵（issue 2044：不再因 A 超 60 连带抹除 B 下马二阶段）
  await openHash('/duel?a=359.Goths.4.f&b=1227.Bulgarians.4.f&m=n&na=71&nb=23', { ready: '[data-t="pk-modeled-card"]' });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('阵亡下马二阶段');

  // 超 120 人回落零噪音
  await openHash('/duel?a=1225.Bulgarians.3.f&b=358.Franks.3.f&m=n&na=130&nb=130', { ready: '[data-t="replay-fallback"]' });
  await expect(page.locator('[data-t="pk-trade-ref"]')).toHaveCount(0);

  // 360 / 390 / 1280 × 浅/深双主题压测（17v41 回放切至终局态）
  await openHash('/duel?a=1225.Bulgarians.3.f&b=358.Franks.3.f&m=w&bud=2400', { ready: '[data-t="pk-trade-ref"]', viewport: { width: 1280, height: 900 } });
  await page.locator('[data-t="replay-marker-end"]').click();
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [360, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expectNoHorizontalOverflow(page);
      await expectNoWrappedNums(page, 'main', `${theme}@${width}`);
      if (width === 360) {
        // 360px 三格标题单行 + 数量表首列「数量」文本节点单行（不测 td 行高，td 随同行两行单元格拉高）
        const dtHeights = await page.locator('.br-side-card.is-a .br-live-cell dt').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
        for (const h of dtHeights) expect(h, `dt height ${theme}@360`).toBeLessThanOrEqual(20);
        const qtyLines = await page.locator('#duel-res table.duel-tab-dismount td:first-child').evaluate((el) => {
          const r = document.createRange();
          r.selectNodeContents(el);
          return [...r.getClientRects()].filter((b) => b.width > 0 && b.height > 0).length;
        });
        expect(qtyLines, `qty label text lines ${theme}@360`).toBe(1);
      }
      await expectAxeZero(page, `17v41 ${theme}@${width}`);
    }
  }
});
