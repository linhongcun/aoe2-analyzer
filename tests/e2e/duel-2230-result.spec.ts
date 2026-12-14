import { readFileSync } from 'node:fs';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import {
  expect,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectUnobscured44Targets,
  openHash as openHashOnPage,
  test,
  type Page,
} from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);
const CASTLE_TECHS = ['602', '215', '67', '74', '68', '76', '75', '77'];

function mixedCastleLink(qty: string): string {
  const q = new URLSearchParams({
    m: 'mix',
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    ma: JSON.stringify({ civ: 'Japanese', age: '4', techs: CASTLE_TECHS, rows: [{ uid: '359', qty }] }),
    mb: JSON.stringify({
      civ: 'Aztecs',
      age: '4',
      techs: [],
      rows: [],
      buildings: [{ bid: '82', pos: 'rear', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }],
    }),
  });
  return `/duel?${q}`;
}

async function scrollReplayToTop(page: Page): Promise<void> {
  await page.locator('[data-t="battle-replay"]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
}

test('单局结果头、首帧/终局读数、伤害原因展开与命中点键盘跳转', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', {
    ready: '[data-t="battle-replay"]',
    viewport: { width: 1280, height: 900 },
  });

  const head = page.locator('[data-t="duel-outcome-head"]');
  await expect(head).toContainText('A · 游侠 获胜');
  await expect(head).toContainText('2D 逐单位仿真');
  await expect(head).toContainText('含接近 6.2 游戏秒');
  await expect(head).toContainText('剩余生命 81 / 192');
  await expect(head).toContainText('近战接敌 0.45 秒');
  await expect(page.locator('[data-t="replay-duration"]')).toHaveText('6.2 秒');
  await expect(page.locator('[data-t="duel-compute-ms"]')).toContainText('本机计算耗时（毫秒）');
  await expect(page.locator('[data-t="duel-compute-ms"]')).toContainText('不属于对局战报');

  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('192');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('60');
  await expect(page.locator('[data-t="replay-live-lost-breakdown-b"]')).toHaveCount(0);

  const range = page.getByRole('slider', { name: '回放时间进度' });
  await range.focus();
  await range.press('End');
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('81');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('0');
  await expect(page.locator('[data-t="replay-live-lost-b"]')).toHaveText('60');

  const damage = page.locator('[data-t="duel-damage-analysis"]');
  await expect(damage).toContainText('每击伤害');
  await expect(damage).toContainText('15');
  await expect(damage).toContainText('37');
  const detailSummary = damage.getByText('查看逐击伤害与加成来源', { exact: true });
  await detailSummary.focus();
  await detailSummary.press('Enter');
  await expect(damage).toContainText('骑兵');
  await expect(damage).toContainText('+32');
  await expect(damage).toContainText('4 击');
  await expect(damage).toContainText('6 击');
  await expect(damage).toContainText('5.7');
  await expect(damage).toContainText('11.3');
  await expect(damage).toContainText('游侠第 4 击打完对方 60 生命');
  await expect(damage).toContainText('游侠还剩 81 生命');

  const firstHit = page.locator('[data-t="duel-hit-point-ab-a-0"]');
  await firstHit.focus();
  await firstHit.press('Enter');
  await expect(page.locator('[data-t="replay-time"]')).toHaveText('0.5 秒');
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('155');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('45');
});

test('守城倒塌事件、首个可见帧、分项战损与驻军阵亡逐帧跳准', async ({ page, openHash }) => {
  await openHash(mixedCastleLink('25'), {
    ready: '[data-testid="mixed-result"] [data-t="battle-replay"]',
    viewport: { width: 1280, height: 900 },
  });

  const result = page.getByTestId('mixed-result');
  await expect(result.locator('[data-t="duel-outcome-head"]')).toContainText('A 方 · 日本获胜');
  await expect(result.locator('[data-t="duel-outcome-head"]')).toContainText('含接近 107.65 游戏秒');
  await expect(result.locator('[data-t="duel-outcome-head"]')).toContainText('终局存活 23 / 25');
  await expect(result.locator('[data-t="duel-collapse-notes"]')).toContainText('倒塌事件 100.8 秒');
  await expect(result.locator('[data-t="duel-collapse-notes"]')).toContainText('首个可见帧 100.85 秒');

  await page.locator('[data-t="replay-marker-more"]').click();
  await expect(page.getByRole('dialog', { name: '关键节点' })).toBeVisible();
  await expect(page.locator('.br-marker-dialog-note')).toContainText('按画面时间跳转，选择后暂停');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-t="replay-marker-more"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.locator('[data-t="replay-marker-dialog-building-collapsed"]').click();
  await expect(page.locator('[data-t="replay-time"]')).toHaveText('100.85 秒');
  await expect(page.locator('[data-t="replay-live-alive-b"]')).toHaveText('5');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('150');
  await expect(page.locator('[data-t="replay-live-lost-b"]')).toHaveText('650');
  await expect(page.locator('[data-t="replay-live-lost-breakdown-b"]')).toContainText('650 石');
  await expect(page.locator('[data-t="replay-live-lost-breakdown-b"]')).not.toContainText('125 木');

  const finalLosses = page.locator('[data-t="duel-final-losses"]');
  await expect(finalLosses.locator('[data-t="duel-final-lost-b"]')).toContainText('1000');
  await expect(finalLosses).toContainText('125 木');
  await expect(finalLosses).toContainText('225 金');
  await expect(finalLosses).toContainText('650 石');
  await expect(finalLosses.locator('[data-t="duel-loss-row-b-building-0"]')).toContainText('154.50');
  await expect(finalLosses.locator('[data-t="duel-loss-row-b-garrison-0-4"]')).toContainText('31');
  await expect(finalLosses.locator('[data-t="duel-garrison-losses"] button')).toHaveCount(5);
  await expect(finalLosses.locator('[data-t="duel-garrison-death-0"]')).toContainText('105.4 秒');

  await finalLosses.locator('[data-t="duel-garrison-death-0"]').click();
  await expect(page.locator('[data-t="replay-time"]')).toHaveText('105.4 秒');
  await expect(page.locator('[data-t="replay-live-alive-b"]')).toHaveText('4');
  await expect(page.locator('[data-t="replay-live-lost-b"]')).toHaveText('720');
  await expect(page.locator('[data-t="replay-live-lost-breakdown-b"]')).toContainText('650 石');
  await expect(page.locator('[data-t="replay-live-lost-breakdown-b"]')).toContainText('25 木');
  await expect(page.locator('[data-t="replay-live-lost-breakdown-b"]')).toContainText('45 金');
});

test('混编 25 改 24 未提交即撤旧结果，重算后首帧、终局与冷开分享同场一致', async ({ page, context, openHash }) => {
  await openHash(mixedCastleLink('25'), { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });
  const shareHash = new URL(page.url()).hash;

  await page.locator('#mix-a-qty-0').fill('24');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(page.locator('.mix-result-anchor')).toContainText('配置已变化，请重新计算');
  await expect(page.getByTestId('mix-share')).toBeEnabled();

  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('含接近 121.25 游戏秒');
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('终局存活 22 / 24');
  await expect(page.locator('[data-t="replay-live-alive-a"]')).toHaveText('24');

  const cold = await context.newPage();
  await openHashOnPage(cold, shareHash, { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });
  await expect(cold.locator('[data-t="duel-outcome-head"]')).toContainText('含接近 107.65 游戏秒');
  await expect(cold.locator('[data-t="duel-outcome-head"]')).toContainText('终局存活 23 / 25');
  await cold.close();
});

test('快速解析、静态对照与同人数预算失效恢复严格分态', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&el=a&na=121&nb=10', {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toContainText('快速解析');
  await expect(page.locator('[data-t="replay-fallback"]')).toContainText('A 方 121 人，超过每侧 120 个实体的上限');
  await expect(page.locator('[data-t="replay-fallback"]')).toContainText('本局未取得 2D 轨迹');
  await expect(page.locator('[data-t="replay-fallback-env"]')).toContainText('A 占高地');
  await expect(page.locator('[data-t="replay-stage-canvas"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-retry-seed"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-multi-run"]')).toHaveCount(0);
  await expect(page.locator('.share-image-note')).toHaveText('图片记录本局估算结果及未计入的条件。');

  const oldFallbackRes = await page.locator('#duel-res').elementHandle();
  expect(oldFallbackRes).not.toBeNull();
  await page.locator('#duel-na').fill('120');
  await expect(page.locator('[data-t="battle-replay"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真');
  expect(await oldFallbackRes!.evaluate((el) => el.isConnected)).toBe(false);

  await openHash('/duel?a=125.Franks.4.f&b=359.Japanese.4.f&m=1', { ready: '#duel-res' });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('静态对照');
  await expect(page.locator('[data-t="pk-no-attack"]')).toContainText('A 方僧侣没有普通攻击');
  await expect(page.locator('[data-t="pk-no-attack"]')).toContainText('更换为有普通攻击的常规单位可重新尝试 2D');
  await expect(page.locator('[data-t="pk-no-attack"]')).toContainText('招降与治疗未计入');
  await expect(page.locator('[data-t="replay-stage-canvas"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-multi-run"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '生成对照图', exact: true })).toBeVisible();
  await expect(page.locator('.share-image-note')).toHaveText('图片只记录静态对照。');
});

test('多局样本按实际返回分母展示，1500 改 1501 同人数也立即撤下旧结果与旧统计', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=1500', {
    ready: '[data-t="battle-replay"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('终局存活');
  await expect(page.locator('[data-t="replay-multi-panel"]')).toHaveCount(0);
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(page.locator('[data-t="replay-multi-panel"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-t="replay-multi-panel"]')).toContainText('有效返回 10 / 10 局');
  const countsText = (await page.locator('[data-t="replay-multi-counts"]').textContent()) ?? '';
  expect(countsText).toContain('模型样本 10 局');
  const outcomeCounts = [...countsText.matchAll(/(?:A 胜|B 胜|平局|未分) (\d+)（(\d+)%）/g)].map((m) => ({ count: Number(m[1]), pct: Number(m[2]) }));
  expect(outcomeCounts.reduce((sum, x) => sum + x.count, 0)).toBe(10);
  expect(outcomeCounts.reduce((sum, x) => sum + x.pct, 0)).toBe(100);
  await expect(page.locator('[data-t="replay-multi-panel"]')).toContainText('不能推断实战胜率');
  await expect(page.locator('[data-t="replay-multi-compute-ms"]')).toContainText('本机计算耗时（毫秒）');

  const oldBudgetRes = await page.locator('#duel-res').elementHandle();
  expect(oldBudgetRes).not.toBeNull();
  await page.locator('#duel-bud').fill('1501');
  await expect(page.locator('[data-t="replay-multi-panel"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-budget-summary"]')).toContainText('预算 1501', { timeout: 15_000 });
  expect(await oldBudgetRes!.evaluate((el) => el.isConnected)).toBe(false);
  await expect(page.locator('[data-t="battle-replay"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('终局存活');
});

test('390×844 双主题同屏战场、双方读数、进度和播放控件；明细按钮键盘展开且无横向溢出', async ({ page, openHash }) => {
  for (const theme of ['light', 'dark'] as const) {
    await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', {
      ready: '[data-t="battle-replay"]',
      viewport: { width: 390, height: 844 },
      theme,
    });
    const range = page.getByRole('slider', { name: '回放时间进度' });
    await range.focus();
    await range.press('End');
    await scrollReplayToTop(page);

    const boxes = await page.evaluate(() => {
      const pick = (selector: string) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, height: r.height };
      };
      return {
        canvas: pick('[data-t="replay-stage-canvas"]'),
        a: pick('[data-t="replay-live-hp-a"]'),
        b: pick('[data-t="replay-live-hp-b"]'),
        range: pick('.br-range'),
        play: pick('.br-btn-pri'),
        viewport: innerHeight,
      };
    });
    for (const [key, box] of Object.entries(boxes)) {
      if (key === 'viewport') continue;
      expect(box, `${theme} ${key} exists`).not.toBeNull();
      expect(box!.bottom, `${theme} ${key} bottom in viewport`).toBeLessThanOrEqual(boxes.viewport + 1);
      expect(box!.top, `${theme} ${key} top in viewport`).toBeGreaterThanOrEqual(-1);
    }
    await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('81');
    await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('0');

    const details = page.locator('[data-t="replay-details-toggle"]');
    await details.focus();
    await details.press('Enter');
    await expect(details).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-t="replay-live-lost-breakdown-b"]')).toBeVisible();
    await details.press('Enter');
    await expect(details).toHaveAttribute('aria-expanded', 'false');

    await scrollReplayToTop(page);
    await expectUnobscured44Targets(
      page.locator('[data-t="replay-details-toggle"], .br-btn, .br-speed [role="radio"], [data-t="replay-marker-more"]'),
      `${theme} 390 回放控件命中`,
    );
    await expectNoHorizontalOverflow(page, `${theme} 390 横向溢出`);
    await expectNoWrappedNums(page, '#duel', `${theme} 390 数字折行`);

    if (theme === 'light') {
      await openHash(mixedCastleLink('25'), {
        ready: '[data-testid="mixed-result"] [data-t="battle-replay"]',
        viewport: { width: 390, height: 844 },
        theme,
      });
      const castleRange = page.getByRole('slider', { name: '回放时间进度' });
      await castleRange.focus();
      await castleRange.press('End');
      await scrollReplayToTop(page);
      const castleBoxes = await page.evaluate(() => {
        const pick = (selector: string) => {
          const el = document.querySelector(selector);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom };
        };
        return {
          canvas: pick('[data-t="replay-stage-canvas"]'),
          a: pick('[data-t="replay-live-hp-a"]'),
          b: pick('[data-t="replay-live-hp-b"]'),
          range: pick('.br-range'),
          play: pick('.br-btn-pri'),
          viewport: innerHeight,
        };
      });
      for (const key of ['canvas', 'a', 'b', 'range', 'play'] as const) {
        expect(castleBoxes[key], `castle ${key} exists`).not.toBeNull();
        expect(castleBoxes[key]!.bottom, `castle ${key} bottom in viewport`).toBeLessThanOrEqual(castleBoxes.viewport + 1);
        expect(castleBoxes[key]!.top, `castle ${key} top in viewport`).toBeGreaterThanOrEqual(-1);
      }
      await expect(page.locator('[data-t="replay-live-alive-a"]')).toHaveText('23');
      await expect(page.locator('[data-t="replay-live-alive-b"]')).toHaveText('0');
      await expectNoHorizontalOverflow(page, 'castle 390 横向溢出');
    }
  }
});
