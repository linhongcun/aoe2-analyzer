import { expect, expectNoHorizontalOverflow, test } from './fixtures';

const BANNED_JARGON = ['剪刀差', '权力窗口', '极化度', '破阈值', '天花板', 'combatAbility', '属性 24', '裸 DPS', '。；'] as const;

test('数据看板各时代强势、海战懒加载、390px Top 5 键盘展开与零冗余切片（#1794/#1915）', async ({ page, openHash }) => {
  const evalUrls: string[] = [];
  page.on('request', (req) => {
    if (/civ_evaluation[^/]*\.json/.test(req.url())) evalUrls.push(req.url());
  });

  await openHash('/dashboard', { ready: '#dash-age-windows', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[role="tab"]')).toHaveCount(6);
  await expect(page.getByRole('tab', { name: '各时代强势' })).toHaveAttribute('aria-selected', 'true');
  expect(evalUrls.some((u) => u.includes('naval') || u.includes('_none'))).toBe(false);

  // 封建榜链接、展开收起与极化筛选
  const feudal = page.locator('#dash-age-windows .dash-subcard').first();
  await expect(feudal.locator('.dash-mini-ranking > li').first().getByRole('link', { name: '库曼，文明详情' })).toHaveAttribute('href', '#/civ/Cumans');
  await feudal.getByRole('button', { name: /展开全部/ }).click();
  await expect(feudal.getByRole('button', { name: /收起至前 \d+ 国/ })).toBeVisible();

  await page
    .locator('#dash-polarization')
    .getByRole('button', { name: /含无骑兵全/ })
    .click();
  await expect(page.locator('#dash-polarization')).toContainText('无骑兵线');

  // 切海战按需拉取 naval 切片，再切回陆战恢复默认 URL
  await page.getByRole('button', { name: '海战 6 项' }).click();
  await expect(page.locator('#dash-naval')).toBeVisible();
  await expect.poll(() => evalUrls.some((u) => u.includes('naval_a4'))).toBe(true);
  await page.getByRole('button', { name: '陆战 7 项' }).click();
  await expect(page).toHaveURL(/#\/dashboard$/);

  // 390px 移动端 Top 5 折叠 + Tab 跳过隐藏行
  await openHash('/dashboard', { ready: '#dash-age-windows', viewport: { width: 390, height: 844 } });
  await page.reload();
  await expect(page.locator('#dash-age-windows')).toBeVisible({ timeout: 15_000 });
  const visibleRows = () => feudal.locator('.dash-mini-ranking > li').evaluateAll((nodes) => nodes.filter((n) => n.getBoundingClientRect().height > 0).length);
  expect(await visibleRows()).toBe(5);
  await feudal.locator('.dash-expand-btn').click();
  expect(await visibleRows()).toBe(56);
  await expectNoHorizontalOverflow(page);
});

test('数据看板满科之最（#1795）与经济与爆兵（#1796）筛选切换与验算外链', async ({ page, openHash }) => {
  // 满科之最：射程与满科第一筛选
  await openHash('/dashboard?tab=ceilings', { ready: '#thresholds-range', viewport: { width: 1280, height: 900 } });
  const range = page.locator('#thresholds-range');
  await expect(range).toContainText('巨型投石机');
  await range.getByRole('radio', { name: '城堡', exact: true }).click();
  await range.getByRole('button', { name: /^海军/ }).click();
  await expect(range).toContainText('战船');
  await range.getByLabel('显示同兵线低阶形态').check();
  await expect(range).toContainText('当前展开');

  const dom = page.locator('#thresholds-dominance');
  await expect(dom).toContainText('253 项');
  await dom.getByRole('button', { name: '建筑', exact: true }).click();
  await expect(dom).toContainText('城堡');

  // 经济与爆兵：6 节齐全、回本切换与持续生产验算入口
  await openHash('/dashboard?tab=economy', { ready: '#dash-econ-resources' });
  await expect(page.locator('.econ-anchor-nav button')).toHaveCount(6);
  await page.locator('#dash-econ-resources').getByRole('radio', { name: '封建', exact: true }).click();
  await expect(page.locator('#dash-econ-resources')).toContainText('高丽掷矛手');
  await page.locator('#dash-econ-payoff').getByRole('button', { name: '弓锯', exact: true }).click();
  await expect(page.locator('#dash-econ-payoff').getByRole('link', { name: '回本验算' }).first()).toHaveAttribute('href', /eco-payoff\?/);
  await expect(page.locator('#dash-econ-construction').getByRole('link', { name: '施工验算' }).first()).toHaveAttribute('href', /construction\?/);
});

test('数据看板实战冷知识（#1797/#1936）与全 6 个页签通俗措辞巡检（#1807）', async ({ page, openHash }) => {
  await openHash('/dashboard?tab=combat', { ready: '#dash-combat-breakpoints', viewport: { width: 1280, height: 900 } });
  const bp = page.locator('#dash-combat-breakpoints');
  await bp.getByRole('radio', { name: '帝王', exact: true }).click();
  await bp.getByRole('button', { name: '少打至少 1 下', exact: true }).click();
  await expect(bp).toContainText('契丹队加 +2 对弓 · 精锐火矛打重骑射');

  // 撒克逊人专项洞察卡片与团队加成筛选
  const saxonCard = page.locator('#dash-combat-special .combat-insight-card').filter({ has: page.locator('h4', { hasText: /^撒克逊人$/ }) });
  await expect(saxonCard).toContainText('资源点建成得石');
  await expect(saxonCard.getByRole('link', { name: '撒克逊人' })).toHaveAttribute('href', '#/civ/Saxons');

  await page
    .locator('#dash-combat-team-bonuses')
    .getByRole('button', { name: /^侦察与视野优势/ })
    .click();
  await expect(page.locator('#dash-combat-team-bonuses')).toContainText('侦察');

  // 后期缺金与提前解锁页签可见且全 6 页签不含工程黑话
  for (const route of ['/dashboard?tab=nogold', '/dashboard?tab=early', '/dashboard?tab=combat'] as const) {
    await openHash(route, { ready: 'main section[id]', viewport: { width: 360, height: 800 } });
    const text = await page.locator('main').innerText();
    for (const term of BANNED_JARGON) expect(text, `${route} 不应含黑话「${term}」`).not.toContain(term);
    await expectNoHorizontalOverflow(page);
  }
});
