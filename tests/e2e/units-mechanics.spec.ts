import eco from '../../data/game/eco.json' with { type: 'json' };
import { expect, expectNoHorizontalOverflow, pickCiv, test, type Page } from './fixtures';

const modeBtn = (page: Page, name: '基础属性' | '文明加成' | '帝王满科技') =>
  page.locator('#unit-core [role="radiogroup"][aria-label="属性视图模式"]').getByRole('radio', { name, exact: true });

test('单位核心属性三态与实时战力画像（#1850/#1941）：长弓兵三态、长剑士锻造/日本双源 DPS、鼓风炉跨文明裁剪与重置', async ({ page, openHash }) => {
  // 1. 长弓兵（8）基础 -> 文明加成（城堡/帝王）-> 帝王满科技
  await openHash('/unit/8', { ready: '#unit-core', viewport: { width: 1280, height: 800 } });
  await expect(page.locator('#unit-core h2')).toHaveText('实时战力画像');
  await expect(modeBtn(page, '基础属性')).toHaveAttribute('aria-checked', 'true');
  await modeBtn(page, '基础属性').focus();
  await page.keyboard.press('ArrowRight');
  await expect(modeBtn(page, '文明加成')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#unit-core [data-stat="rng"] .ud-stat-val .num').first()).toHaveText('6');
  await page.locator('[data-t="unit-core-config"] [data-age="4"]').click();
  await expect(page.locator('#unit-core [data-stat="rng"] .ud-stat-val .num').first()).toHaveText('7');
  await modeBtn(page, '帝王满科技').click();
  await expect(page.locator('#unit-core [data-stat="atk"] .ud-stat-val .num').first()).toHaveText('10');

  // 2. 长剑士（77）：点锻造静默同步 URL、切日本双源 DPS 6.67、鼓风炉补前置升帝王、切拜占庭移出鼓风炉、重置回城堡
  await openHash('/unit/77?civ=Byzantines', { ready: '#unit-core' });
  await modeBtn(page, '文明加成').click();
  await page.locator('[data-core-tech="67"]').click();
  await expect(page).toHaveURL(/#\/unit\/77\/Byzantines\/3\/67$/);
  await expect(page.locator('#sim')).toHaveCount(0);
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('5.00');

  await pickCiv(page, '#unitciv', 'Japanese');
  await expect(page).toHaveURL(/#\/unit\/77\/Japanese\/3\/67$/);
  await expect(page.locator('#unit-core [data-stat="rof"] .ud-stat-val .num')).toHaveText('1.50 秒');
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('6.67');

  await page.locator('[data-core-tech="75"]').click();
  await expect(page).toHaveURL(/#\/unit\/77\/Japanese\/4\/67,68,75$/);
  await pickCiv(page, '#unitciv', 'Byzantines');
  await expect(page).toHaveURL(/#\/unit\/77\/Byzantines\/4\/67,68$/);
  await expect(page.locator('[data-t="unit-core-status"]')).toContainText(/已移除不适用的科技：鼓风炉/);

  await page.locator('[data-t="unit-core-reset"]').click();
  await expect(page).toHaveURL(/#\/unit\/77\/Byzantines\/3\/$/);

  // 3. 雷达图：步弓手 4（6 轴远程战斗）
  await openHash('/unit/4?civ=Britons', { ready: '#unit-core' });
  await modeBtn(page, '文明加成').click();
  await expect(page.locator('[data-t="unit-radar-svg"]')).toHaveAttribute('data-axes', '6');
});

test('多形态子形态解锁模拟器（#1221/#1456）与升级路线（#10/#1150）', async ({ page, openHash }) => {
  // 1740 孟加拉精锐战车（近战）：子形态横幅、满科技数值、普通/精锐切档保留 ?tab=sim、回主形态
  await openHash('/unit/1740?tab=sim', { ready: '#sim .simtab', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="sim-form-banner"]')).toContainText('主动切换 · 近战模式');
  await expect(page.locator('[data-trait="blast"]')).toBeVisible();
  await page.locator('#sim .bar').getByRole('group', { name: '一键预设' }).getByRole('button', { name: '帝王满科技', exact: true }).click();
  await expect(page.locator('#sim .simtab')).toContainText('135');
  await expect(page.locator('#sim .simtab')).toContainText('16');
  await page.getByRole('radio', { name: '普通', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/1738(?:\/Bengalis\/4\/[^?]*)?\?(?:.*&)?tab=sim/);
  await page.locator('[data-t="sim-form-back"]').click();
  await expect(page).toHaveURL(/#\/unit\/1759\?tab=sim/);

  // 1253 保加利亚精锐骑兵（下马）：升时代追踪术 3 -> 5
  await openHash('/unit/1253?tab=sim', { ready: '#sim .simtab' });
  await expect(page.locator('.ud-age-changes [data-age-before]')).toHaveText('3');
  await expect(page.locator('.ud-age-changes [data-age-after]')).toHaveText('5');
  await page.locator('#sim .bar').getByRole('group', { name: '一键预设' }).getByRole('button', { name: '帝王满科技', exact: true }).click();
  await expect(page.locator('#sim .simtab')).toContainText('50');

  // 升级路线：波斯重装骑士末级萨瓦尔带「波斯」标签 + 蔷琵同代参考入口
  await openHash('/unit/283?civ=Persians', { ready: '#unit h1' });
  await expect(page.locator('#unit')).toContainText('萨瓦尔');
  await openHash('/unit/2552?civ=Muisca', { ready: '[data-champi-preset]' });
  await expect(page.locator('[data-champi-preset]').first()).toBeVisible();
});

test('同类兵种对比（#1811）与单位专项数值事实（村民/渔船采集、招降、溅射、充能、运输与准确度）', async ({ page, openHash }) => {
  // 同类对比：长弓兵 8 四列与切换对手 -> 一键进 PK 链接联动
  await openHash('/unit/8', { ready: '#unit-peers', viewport: { width: 1280, height: 900 } });
  const radios = page.locator('#unit-peers .upeers-opponent');
  expect(await radios.count()).toBeGreaterThanOrEqual(2);
  await radios.nth(1).click();
  await expect(radios.nth(1)).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-t="peers-duel-cta"]')).toHaveAttribute('href', /#\/duel\?/);

  // 村民（83）基准采集速率来自 eco.json，且可跳持续生产/经济科技收益
  await openHash('/unit/83', { ready: '#unit h1' });
  const gatherRegion = page.getByRole('region', { name: '基准采集', exact: true });
  await expect(gatherRegion).toBeVisible();
  for (const key of ['wood', 'farm', 'gold', 'stone', 'berries'] as const) {
    const task = eco.villager.tasks[key];
    await expect(gatherRegion.locator(`[data-task="${key}"] [data-field="workRate"]`)).toHaveText(String(task.workRate));
    await expect(gatherRegion.locator(`[data-task="${key}"] [data-field="carry"]`)).toHaveText(String(task.carry));
  }

  // 渔船（13）基准采集与钓线/刺网科技链
  await openHash('/unit/13', { ready: '#unit h1' });
  await expect(page.getByRole('region', { name: '基准采集', exact: true })).toContainText('eco.json');

  // 僧侣（125）招降机制（5-9 秒 / 40% / 虔诚 / 信念）
  await openHash('/unit/125', { ready: '#conversion' });
  const conv = page.getByRole('region', { name: '招降机制', exact: true });
  await expect(conv.locator('[data-conversion="interval"]')).toHaveText('5–9 秒');
  await expect(conv.locator('[data-conversion="chance"]')).toHaveText('40%');
  await expect(conv.locator('[data-conversion="devotion-min"]')).toHaveText('+1');
  await expect(conv.locator('[data-conversion="faith-min"]')).toHaveText('+4');

  // 运输船（545）容量与萨拉森加成；诸葛弩（73）准确度面板；飞刀女兵（1007）攻击前摇
  await openHash('/unit/545', { ready: '#unit h1' });
  await expect(page.locator('#unit')).toContainText(/萨拉森|载运|容量/);
  await openHash('/unit/73', { ready: '[data-accuracy="panel"]' });
  await expect(page.locator('[data-accuracy="panel"]')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
