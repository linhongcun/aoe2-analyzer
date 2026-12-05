import { expect, test, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (error) => list.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') list.push(`console.error: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) list.push(`http ${response.status()}: ${response.url()}`);
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function openEconomy(page: Page, viewport = { width: 1280, height: 900 }) {
  await page.setViewportSize(viewport);
  await page.goto('./#/dashboard?tab=economy', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: '1v1 数据看板' })).toBeVisible();
  await expect(page.locator('#dash-econ-resources')).toBeVisible();
}

test('issue 1796 economy: six plain-language quick jumps and all six sections render without overview duplication', async ({ page }) => {
  await openEconomy(page);
  await expect(page.getByRole('tab', { name: '经济与爆兵' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.econ-overview')).toHaveCount(0);
  await expect(page.locator('.econ-anchor-nav button')).toHaveText([
    '01 省钱与免金',
    '02 科技回本',
    '03 双建筑爆兵',
    '04 建城与血量',
    '05 产金与圣物',
    '06 人口与混合图',
  ]);
  await expect(page.locator('#dash-econ-resources')).toContainText('无粮兵、免金科技与造价折扣');
  await expect(page.locator('#dash-econ-a2')).toContainText('4 项免金转化科技');
  await expect(page.locator('#dash-econ-payoff')).toContainText('经济科技回本排行');
  await expect(page.locator('#dash-econ-production')).toContainText('双建筑不停产爆兵对比');
  await expect(page.locator('#dash-econ-construction')).toContainText('建城速度、省石与建筑血量');
  await expect(page.locator('#dash-econ-relic')).toContainText('非金矿产金与圣物杠杆');
  await expect(page.locator('#dash-econ-pop-hybrid')).toContainText('200 人口空间效率与混合图食物木耗');
});

test('issue 1796 economy: resource filters, expansions and calculator links remain parameterized', async ({ page }) => {
  await openEconomy(page);
  const resources = page.locator('#dash-econ-resources');
  await expect(resources).toContainText('战车 / 精锐战车');
  await expect(resources).toContainText('波斯步弓手');
  await resources.getByRole('button', { name: '封建', exact: true }).click();
  await expect(resources).toContainText('高丽掷矛手');
  await resources.getByRole('button', { name: '单项资源最省', exact: true }).click();
  await expect(resources).toContainText('造价省最多的单位');
  await expect(resources.getByRole('link', { name: '生产验算' }).first()).toHaveAttribute('href', /production\?/);
  await expect(resources.getByRole('link', { name: '科技详情' }).first()).toHaveAttribute('href', /tech\//);
});

test('issue 1796 economy: payoff target switching and production perspectives stay deterministic', async ({ page }) => {
  await openEconomy(page);
  const payoff = page.locator('#dash-econ-payoff');
  await expect(payoff).toContainText('双刃斧');
  await payoff.getByRole('button', { name: '弓锯', exact: true }).click();
  await expect(payoff).toContainText('回本最快');
  await payoff.getByRole('button', { name: '回本最慢', exact: true }).click();
  await expect(payoff).toContainText('回本验算');
  await expect(payoff.getByRole('link', { name: '回本验算' }).first()).toHaveAttribute('href', /eco-payoff\?/);

  const production = page.locator('#dash-econ-production');
  await expect(production).toContainText('2 马厩');
  await expect(production).toContainText('匈奴');
  await production.getByRole('button', { name: '不停产最少村民', exact: true }).first().click();
  await expect(production).toContainText('村民');
  await expect(production.getByRole('link', { name: '生产验算' }).first()).toHaveAttribute('href', /production\?/);
});

test('issue 1796 economy: construction independent channel and relic plain-language cards render at 390px', async ({ page }) => {
  await openEconomy(page, { width: 390, height: 844 });
  const construction = page.locator('#dash-econ-construction');
  await expect(construction).toContainText('城堡期 · 城堡');
  await expect(construction).toContainText('西西里');
  await expect(construction).toContainText('石料减免建筑');
  await expect(construction).toContainText('建筑血量排行');
  await expect(construction.getByRole('link', { name: '施工验算' }).first()).toHaveAttribute('href', /construction\?/);

  const relic = page.locator('#dash-econ-relic');
  await expect(relic).toContainText('常规圣物与特殊文明（占 0 人口）');
  await expect(relic).toContainText('立陶宛圣物加攻档位');
  await expect(relic).not.toContainText('atheism=none');
  await expect(relic).not.toContainText('。；');
});
