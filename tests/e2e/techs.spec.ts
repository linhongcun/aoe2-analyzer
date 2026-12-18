import civs from '../../data/game/civs.json' with { type: 'json' };
import techs from '../../data/game/techs.json' with { type: 'json' };
import { expect, expectNoHorizontalOverflow, pickCiv, test } from './fixtures';

const total = techs.length;
const uniqueCount = techs.filter((t) => t.type === 'UniqueTech').length;

test('科技目录：总数、类别/时代/首发筛选、拼音与同名消歧（堡垒）、会话保持（#883/#972）', async ({ page, openHash }) => {
  await openHash('/techs', { ready: '#tgrid .tech-row', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#techs h1')).toHaveText('科技');
  await expect(page.locator('#tcnt')).toHaveText(`共 ${total} 项科技`);
  const defaultSortBtn = page.getByRole('button', { name: '默认排序：按首发版本顺序', exact: true });
  await expect(defaultSortBtn).toHaveText('默认');
  await expect(defaultSortBtn).toHaveAttribute('title', '默认排序：按首发版本顺序');

  // 独特科技筛选与清空
  await page.locator('#tt button[data-v="UniqueTech"]').click();
  await expect(page.locator('#tcnt')).toHaveText(`${uniqueCount} / ${total} 项科技`);
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#tcnt')).toHaveText(`共 ${total} 项科技`);

  // 拼音检索 -> 卡面速览不导航、名称进详情 -> 返回保留筛选
  await page.locator('#tq').fill('yhsw');
  await expect(page.locator('#tgrid .tech-row')).toHaveCount(1);
  await expect(page.locator('#tgrid .tech-row')).toHaveAttribute('data-tech-id', '3');
  await page.locator('#tgrid .tech-row .tech-preview-btn').click();
  await expect(page).toHaveURL(/#\/techs/);
  await expect(page.locator('#tech-preview')).toBeVisible();
  await page.locator('#tgrid .tech-row .tech-name-link').click();
  await expect(page).toHaveURL(/#\/tech\/3$/);
  await page.locator('nav.crumbs a', { hasText: '科技' }).click();
  await expect(page.locator('#tq')).toHaveValue('yhsw');

  // 同名「堡垒」列出 4 项并以英文消歧
  await page.locator('#tq').fill('堡垒');
  const forts = page.locator('#tgrid .tech-row');
  await expect(forts).toHaveCount(4);
  await expect(forts.nth(0)).toHaveAttribute('data-tech-id', '482');
  await expect(forts.nth(0).locator('.tech-en')).toHaveText('Stronghold');
});

test('科技详情概览、效果摘要、区域科技与按文明筛选受影响对象（#902/#13/#195）', async ({ page, openHash }) => {
  // 英皇侍卫（3）两条分离效果、中型战船（34）无效果摘要、1452 区域科技别名
  await openHash('/tech/3', { ready: '#tech h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#tech h1')).toContainText('英皇侍卫');
  await expect(page.locator('[data-t="effect-summary"]')).toHaveCount(2);
  await expect(page.locator('[data-t="affect-rule"][data-rule="building-0"] a[href*="building/"]')).toHaveCount(5);

  await openHash('/tech/34', { ready: '#tech h1' });
  await expect(page.locator('#tech h1')).toContainText('中型战船');
  await expect(page.locator('[data-t="effect-summary"]')).toHaveCount(0);

  await openHash('/tech/1452', { ready: '#tech h1' });
  await expect(page.locator('[data-t="catalog-type"]')).toHaveText('区域科技');
  await expect(page.locator('#tech')).toContainText('又名：绞盘弩');

  // 血统（435）：新版结构化效果（生命值 / 加法 +20 点 / 全目录 45 组）、目录恒定、按文明筛选与不可研究态、静态 /tech/435/ 入口
  await openHash('/tech/435', { ready: '#tech h1' });
  const hl = page.locator('[data-t="effect-highlights"]');
  await expect(hl.locator('[data-hl="attr"]')).toContainText('生命值');
  await expect(hl.locator('[data-hl="op"]')).toContainText('加法 +20 点');
  await expect(hl.locator('[data-hl="scope"]')).toContainText('全目录 45 组');
  await expect(page.locator('[data-t="catalog-cost"]')).toContainText('150');
  await expect(page.locator('[data-t="catalog-cost"]')).toContainText('100');
  await expect(page.locator('[data-t="catalog-time"]')).toHaveText(/50\s*秒/);

  await expect(page.locator('[data-t="affects-count"]')).toContainText('45 / 45 组');
  const costBefore = await page.locator('[data-t="catalog-cost"]').innerText();
  await pickCiv(page, '#affciv', 'Mongols');
  await expect(page.locator('[data-t="affects-count"]')).toContainText('6 / 6 组');
  expect(await page.locator('[data-t="catalog-cost"]').innerText()).toBe(costBefore);

  const blocked = civs.find((c) => !techs.find((t) => t.id === 435)!.civs.includes(c.en))!;
  await pickCiv(page, '#affciv', blocked.en);
  await expect(page.locator('#affects [data-t="affect-objects"] a')).toHaveCount(0);
  await expect(page.locator('[data-t="cond-unavailable"]')).toBeVisible();

  // 正式静态入口 /tech/435/ 等价直达
  await page.goto('./tech/435/?tab=affects&civ=Chinese&age=3');
  await expect(page.locator('#tech h1')).toContainText('血统');
  await expect(page.locator('[data-t="affects-count"]')).toContainText('3 / 3 组');
  await expect(page.locator('[data-t="cond-price-bands"]')).toContainText('135');
  await expect(page.locator('[data-t="cond-price-bands"]')).toContainText('90');
});

test('科技结构化费用变化（#1448）与人口空间变化（#1499）及直达阵容账本试算', async ({ page, openHash }) => {
  // 514 科维尼安军队：费用变化 + 跳转阵容账本
  await openHash('/tech/514?civ=Magyars', { ready: '#tech-cost-changes', viewport: { width: 1280, height: 900 } });
  const costSec = page.locator('#tech-cost-changes');
  await expect(costSec.locator('[data-t="cost-change-row"]')).toHaveCount(2);
  await expect(costSec).toContainText('+45食');
  await expect(costSec).toContainText('-45金');
  await costSec.locator('[data-action="army-cost"]').click();
  await expect(page.locator('[data-testid="army-cost-page"]')).toBeVisible();
  await expect(page.locator('[data-testid="army-cost-page"]')).toContainText('马扎尔骠骑');

  // 834 大乘佛教：每名 0.9 人口、2 单位卡、零横向溢出、直达阵容账本
  await openHash('/tech/834', { ready: '#tech-population-changes', viewport: { width: 390, height: 844 } });
  const popSec = page.locator('#tech-population-changes');
  await expect(popSec.locator('[data-t="pop-summary-pills"]')).toContainText('每名占 0.9 人口');
  await expect(popSec.locator('[data-t="pop-delta"]')).toHaveText('相对 1 人口 -10%');
  await expect(popSec.locator('[data-t="pop-unit-card"]')).toHaveCount(2);
  await expectNoHorizontalOverflow(page);
  await popSec.locator('[data-action="army-cost"]').click();
  await expect(page.locator('[data-testid="army-cost-page"]')).toBeVisible();
});

test('专项科技规则：扳指精确攻击间隔（#709）与罗马野战军蓄力参数（#710）', async ({ page, openHash }) => {
  // 扳指（437）：近似说明 -> 精确 DE 来源 -> 模拟器实际 rof 差值
  await openHash('/tech/437', { ready: '#tech h1', viewport: { width: 1280, height: 900 } });
  const game = page.getByRole('region', { name: '游戏内说明（近似）', exact: true });
  await game.getByRole('link', { name: '查看精确间隔与DE来源', exact: true }).click();
  await expect(page).toHaveURL(/tab=affects/);
  const source = page.locator('[data-t="effect-source"]');
  if ((await source.getAttribute('open')) === null) await source.locator('summary').click();
  await expect(source).toContainText('v:0.176471');
  await expect(source).toContainText('s:rof');

  await openHash('/unit/24/Chinese/4/437/?tab=sim', { ready: '[data-t="thumb-ring-interval"]' });
  await expect(page.locator('[data-t="thumb-ring-interval"]')).toContainText('1.70s');
  await expect(page.locator('[data-t="thumb-ring-interval"]')).toContainText('-0.30s');

  // 罗马野战军（884）：3 个受影响单位蓄力参数与训练速度措辞
  await openHash('/tech/884', { ready: '#tech h1' });
  const charge = page.getByRole('region', { name: '攻击类蓄力参数', exact: true });
  await expect(charge.locator('[data-charge-unit]')).toHaveCount(3);
  await expect(charge.locator('[data-charge-unit="283"] [data-charge-field="capacity"]')).toHaveText('5');
  await expect(charge.locator('[data-charge-unit="283"] [data-charge-field="duration"]')).toHaveText('20秒');
  await expect(page.locator('[data-t="effect-summary"]')).toContainText('+50% 训练速度');
  await expect(page.locator('[data-t="effect-summary"]')).not.toContainText('建造速度');
});
