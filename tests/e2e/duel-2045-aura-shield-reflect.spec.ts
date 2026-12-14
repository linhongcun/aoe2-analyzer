/**
 * issue 2045：编队与英雄光环、铁浮屠近战格挡盾、契丹札甲近战反伤端到端回归测试。
 * 覆盖 AC-1～AC-5：绿/黄卡分流与按行分计、未触发 0 次诚实态、唯一英雄边界提示、动态图例与时间轴落帧、超限降级、站内入口与双宽双主题无障碍。
 */
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { SIM2D_MAX_PER_SIDE } from '../../src/domain/sim2d/types';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

function mixUrl(a: MixedDuelInput['a'], b: MixedDuelInput['b']) {
  return `/duel?${encodeMixedDuel({ rule: MIXED_RULE, data: CURRENT_DATA, a, b }).toString()}`;
}

async function expectAxeZero(page: Page, label: string) {
  const res = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(res.violations, `${label} Axe violations`).toEqual([]);
}

test('AC-2 & AC-3: 莫纳斯帕翻盘/1v1 未触发、铁浮屠破盾节点、契丹札甲绿黄共存、撒克逊盾墙与超限降级', async ({ page, openHash }) => {
  // 1. 莫纳斯帕 28 vs 22 法兰克游侠：翻盘 A 胜、绿卡 2 项全生效、黄卡隐藏、动态图例含编队实时增益
  await openHash('/duel?a=1805.Georgians.4.f.&b=569.Franks.4.f.&m=r&bud=3000', {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('#duel-res .duel-win')).toContainText('A · 精锐莫纳斯帕 获胜');
  const greenMon = page.locator('[data-t="pk-modeled-card"]');
  await expect(greenMon).toBeVisible();
  await expect(greenMon).toContainText('编队加攻 · 莫纳斯帕');
  await expect(greenMon).toContainText('+3 近战攻击');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-formation-aura"]')).toBeVisible();

  // 2. 1v1 精锐莫纳斯帕：绿卡显未触发 0 次诚实态，动态图例隐藏编队实时增益
  await openHash('/duel?a=1805.Georgians.4.f.&b=569.Franks.4.f.&m=1', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('编队加攻 · 莫纳斯帕 · 未触发');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('触发 0 次');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-formation-aura"]')).toHaveCount(0);

  // 3. 女真 22 精锐铁浮屠 vs 22 法兰克游侠：绿卡实算格挡、点击首次近战格挡节点精准落帧显示实时胶囊
  await openHash('/duel?a=1910.Jurchens.4.f.&b=569.Franks.4.f.&m=r&bud=3000', { ready: '#duel-res' });
  const greenIp = page.locator('[data-t="pk-modeled-card"]');
  await expect(greenIp).toContainText('充能近战格挡盾');
  await expect(greenIp).toContainText('累计格挡');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-melee-shield"]')).toBeVisible();
  await page.locator('[data-t="replay-marker-more"]').click();
  const breakMarker = page.getByRole('dialog', { name: '关键节点' }).locator('button', { hasText: 'A 首次近战格挡' }).first();
  await expect(breakMarker).toBeVisible();
  await breakMarker.click();
  await expect(page.locator('[data-t="replay-special-pill-a-melee-shield"]')).toContainText('近战格挡');

  // 铁浮屠 vs 纯远程不列颠劲弩：未触发 0 次诚实态
  await openHash('/duel?a=1910.Jurchens.4.f.&b=492.Britons.4.f.&m=r&bud=3000', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('充能近战格挡盾 · 未触发');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('触发 0 次');

  // 4. 契丹 37 精锐辽刀 vs 22 法兰克游侠：札甲与命中流血双双入绿卡、零黄卡（issue 2045 + issue 2046）
  await openHash('/duel?a=1922.Khitans.4.f.&b=569.Franks.4.f.&m=r&bud=3000', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('近战伤害反弹 · 札甲');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('命中后持续伤害');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('累计触发');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-melee-reflection"]')).toBeVisible();

  // 契丹掷矛 vs 纯远程劲弩：未触发 0 次且隐藏反伤图例
  await openHash('/duel?a=6.Khitans.4.f.&b=492.Britons.4.f.&m=r&bud=3000', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('近战伤害反弹 · 札甲 · 未触发');
  await expect(page.locator('[data-t="replay-legend-melee-reflection"]')).toHaveCount(0);

  // 5. 撒克逊盾墙：45 冠军满层 +3/+3 vs 12 冠军未触发 0 次
  await openHash('/duel?a=567.Saxons.4.f.&b=569.Franks.4.f.&m=n&na=45&nb=22', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('成群额外护甲 · 盾墙');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('+3/+3 护甲');
  await openHash('/duel?a=567.Saxons.4.f.&b=569.Franks.4.f.&m=n&na=12&nb=12', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('成群额外护甲 · 盾墙 · 未触发');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('不足首档 15 名');

  // 6. 超 SIM2D_MAX_PER_SIDE 降级回落快速解析：绿卡撤下，黄卡恢复并标「2D 可实算 · 降级未计入」
  const overCap = SIM2D_MAX_PER_SIDE + 5;
  await openHash(`/duel?a=1805.Georgians.4.f.&b=569.Franks.4.f.&m=n&na=${overCap}&nb=50`, { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toHaveCount(0);
  const yellowFb = page.locator('[data-t="pk-unmodeled"]');
  await expect(yellowFb).toBeVisible();
  await expect(yellowFb).toContainText('光环 / 编队增益');
  await expect(yellowFb.locator('[data-t="pk-unmodeled-recoverable-badge"]').first()).toHaveText('2D 可实算 · 降级未计入');
});

test('AC-3 & AC-4: 混编按行分计、罗马光环源阵亡落帧、唯一英雄超配提示与站内入口/文案自洽', async ({ page, openHash }) => {
  // 1. 蜀盘蛇阵混编 20 长戟 + 15 精锐白毦 + 1 刘备 vs 25 游侠
  const shuUrl = mixUrl(
    {
      civ: 'Shu',
      age: '4',
      techs: ['1070'],
      rows: [
        { uid: '359', qty: '20' },
        { uid: '1961', qty: '15' },
        { uid: '1966', qty: '1' },
      ],
    },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '25' }] },
  );
  await openHash(shuUrl, { ready: '[data-testid="mixed-duel"]', viewport: { width: 1280, height: 900 } });
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  const mixRes = page.getByTestId('mixed-result');
  await expect(mixRes).toBeVisible();
  const mixGreen = mixRes.locator('[data-t="pk-modeled-card"]');
  await expect(mixGreen).toBeVisible();
  await expect(mixGreen).toContainText('相邻额外生命 · 盘蛇阵');
  await expect(mixGreen).toContainText('+9 点');
  await expect(mixGreen).toContainText('+15 点');
  await expect(mixGreen).toContainText('英雄回血光环');
  await expect(mixGreen).toContainText('覆盖 35 名友军');
  await expect(mixRes.locator('[data-t="pk-hero-limit-note"]')).toHaveCount(0);
  // 盘蛇阵、英雄光环与白毦命中减速全部入绿卡、零黄卡（issue 2045 + issue 2046）
  await expect(mixGreen).toContainText('命中减速');
  await expect(mixRes.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(mixRes.locator('[data-t="replay-legend-unit-aura"]')).toBeVisible();
  await expect(mixRes.locator('[data-t="replay-legend-formation-aura"]')).toBeVisible();

  // 2. 罗马混编 2 精锐百夫长（前排）+ 20 罗马军（后排）vs 25 游侠：点击「A 光环源阵亡」精准落帧切「百夫长光环已失效」
  const romanUrl = mixUrl(
    {
      civ: 'Romans',
      age: '4',
      techs: ['884'],
      rows: [
        { uid: '1792', qty: '2' },
        { uid: '1793', qty: '20' },
      ],
    },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '25' }] },
  );
  await openHash(romanUrl, { ready: '[data-testid="mixed-duel"]' });
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(mixRes).toBeVisible();
  await mixRes.locator('[data-t="replay-marker-more"]').click();
  const lostMarker = page.getByRole('dialog', { name: '关键节点' }).locator('button', { hasText: 'A 光环源阵亡' }).first();
  await expect(lostMarker).toBeVisible();
  await lostMarker.click();
  await expect(mixRes.locator('[data-t="replay-special-pill-a-unit-aura"]')).toContainText('百夫长光环已失效');

  // 3. 魏混编 20 重装黑光 + 3 曹操：渲染琥珀非阻断唯一英雄提示条（无 role="alert"）
  const wei3Url = mixUrl(
    {
      civ: 'Wei',
      age: '4',
      techs: [],
      rows: [
        { uid: '1946', qty: '20' },
        { uid: '1954', qty: '3' },
      ],
    },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '25' }] },
  );
  await openHash(wei3Url, { ready: '[data-testid="mixed-duel"]' });
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  const heroNotice = mixRes.locator('[data-t="pk-hero-limit-note"]');
  await expect(heroNotice).toBeVisible();
  await expect(heroNotice).toContainText('全局限造 1 名');
  await expect(heroNotice).toContainText('同源光环严格不叠加');
  await expect(heroNotice).not.toHaveAttribute('role', 'alert');

  // 4. 站内入口与口径文案：曹操详情页一键 PK 1v1、精锐铁浮屠清除未核实、日本武士保留暂未计入
  await openHash('/unit/1954', { ready: '[data-t="peers-pk"]' });
  const pkBar = page.locator('[data-t="peers-pk"]');
  await expect(pkBar).toContainText('1v1 单挑');
  const pkHref = await pkBar.locator('[data-t="peers-duel-cta"]').getAttribute('href');
  expect(pkHref).toContain('m=1');
  expect(pkHref).not.toContain('bud=');

  await openHash('/unit/1910', { ready: '[data-t="unit-charge"]' });
  const charge1910 = page.locator('[data-t="unit-charge"]');
  await expect(charge1910).not.toContainText('未核实');
  await expect(charge1910).toContainText('不消耗敌方蓄力槽');
  await expect(charge1910).toContainText('单位 PK 2D 逐单位仿真已计入该充能机制');

  await openHash('/unit/291', { ready: '[data-t="unit-charge"]' });
  await expect(page.locator('[data-t="unit-charge"]')).toContainText('当前单位 PK 暂未计入该蓄力／充能机制');

  // 5. #/duel 口径折叠卡与页底模型说明同时保留 issue 2047 高地/窄口与本单特色机制实算文案
  await openHash('/duel?a=1910.Jurchens.4.f.&b=569.Franks.4.f.&m=r&bud=3000', { ready: '#duel-res' });
  const disclosure = page.locator('[data-t="contact-disclosure"]');
  await disclosure.locator('summary').click();
  await expect(disclosure).toContainText('特色机制实算');
  await expect(disclosure).toContainText('契丹札甲近战反伤');
  await expect(disclosure).toContainText('高地不模拟战中上下坡移位');
  await expect(page.locator('#duel-model')).toContainText('编队与英雄光环、充能近战格挡盾与近战伤害反弹');
});

test('AC-5: 1280px / 390px × 浅/深双主题零溢出、数字不折行与 Axe WCAG AA 零违规', async ({ page, openHash }) => {
  await openHash('/duel?a=1922.Khitans.4.f.&b=569.Franks.4.f.&m=r&bud=3000', {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toBeVisible();
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);

  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [1280, 390] as const) {
      await page.setViewportSize({ width, height: 900 });
      await expectNoHorizontalOverflow(page, `khitans ${theme} ${width}px overflow`);
      await expectNoWrappedNums(page, 'main', `khitans ${theme} ${width}px wrapped nums`);
      await expectAxeZero(page, `khitans ${theme} ${width}px`);
    }
  }
});
