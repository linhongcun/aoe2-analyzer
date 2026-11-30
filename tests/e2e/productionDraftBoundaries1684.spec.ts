import { expect, test, type Page } from '@playwright/test';

const mode = (page: Page, name: string) => page.getByRole('navigation', { name: '生产模式' }).getByRole('link', { name, exact: true });
const savedLedger = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('aoe2-production-drafts-v1') ?? '{}').armyCost?.search ?? null);
const record = (type: string, values: object) => test.info().annotations.push({ type, description: JSON.stringify(values) });

async function fillLedger(page: Page, qty: string) {
  await page.goto('./#/production?mode=army-cost');
  await page.getByTestId('army-cost-example').click();
  await page.getByLabel('兵种 1 数量').fill(qty);
  await page.getByRole('button', { name: '编辑研究' }).click();
  for (const [group, tech] of [
    ['已完成', '锻造'],
    ['本次目标', '铸铁'],
  ] as const) {
    const field = page.getByRole('group', { name: group, exact: true });
    await field.getByRole('searchbox').fill(tech);
    await field.getByRole('checkbox', { name: new RegExp(`^${tech}`) }).check();
  }
  await page.getByRole('button', { name: '完成编辑' }).click();
  const search = page.url().split('?')[1]!;
  const params = new URLSearchParams(search);
  expect(JSON.parse(params.get('acunits')!)).toEqual([{ unit: 569, qty }]);
  expect(JSON.parse(params.get('acdone')!)).toEqual(['t:67']);
  expect(JSON.parse(params.get('actargets')!)).toEqual(['t:68']);
  await expect.poll(() => savedLedger(page)).toBe(search);
  return search;
}

for (const source of ['loading', 'invalid compare'] as const) {
  test(`#1684 ledger survives top navigation from ${source}`, async ({ page }) => {
    const qty = source === 'loading' ? '26' : '21';
    const ledger = await fillLedger(page, qty);
    const link = mode(page, '阵容新增费用');
    let release: (() => void) | undefined;
    try {
      if (source === 'loading') {
        await mode(page, '持续生产').click();
        await expect(page.getByLabel('需求 1 建筑数量')).toBeVisible();
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route(/\/assets\/trees-[^/]+\.js$/, async (route) => {
          await gate;
          await route.continue();
        });
        const request = page.waitForRequest(/\/assets\/trees-[^/]+\.js$/);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await request;
        await expect(page.getByText('正在加载文明、单位与生产资料。')).toBeVisible();
      } else {
        await page.goto('./#/production?mode=train-compare&v=2&unit=38&age=3&n=10');
        await expect(page.getByRole('alert')).toContainText('对照链接无法完整恢复');
      }
      await expect(link).toBeVisible();
      record('departure', { source: page.url(), href: await link.getAttribute('href'), slot: await savedLedger(page) });
      await link.click();
    } finally {
      release?.();
    }
    const edit = page.getByRole('button', { name: '编辑研究' });
    await expect(edit).toBeVisible();
    const rows = page.locator('.army-unit-row');
    const slot = await savedLedger(page);
    record('arrival', { url: page.url(), rows: await rows.count(), slot });
    expect(slot).toBe(ledger);
    await expect(rows).toHaveCount(1);
    await expect(rows.getByRole('button', { name: /游侠/ })).toBeVisible();
    await expect(page.getByLabel('兵种 1 数量')).toHaveValue(qty);
    await edit.click();
    for (const [group, tech] of [
      ['已完成', '锻造'],
      ['本次目标', '铸铁'],
    ] as const) {
      const field = page.getByRole('group', { name: group, exact: true });
      await field.getByRole('searchbox').fill(tech);
      await expect(field.getByRole('checkbox', { name: new RegExp(`^${tech}`) })).toBeChecked();
    }
  });
}

test('#1684 an explicit edit back to one town center supersedes four; a passive visit to the default does not', async ({ page }) => {
  const buildings = page.getByLabel('需求 1 建筑数量');
  const qty = page.getByLabel('兵种 1 训练数量');
  const budget = page.getByTestId('production-total');
  await page.goto('./#/production?mode=train-total&civ=Franks&age=3&units=83:10');
  await qty.fill('17');
  await mode(page, '持续生产').click();
  await expect(buildings).toHaveValue('1');
  await buildings.fill('4');
  await expect(budget).toHaveText('合计 17 人');

  await page.goto('./#/production');
  await expect(buildings).toHaveValue('1');
  await mode(page, '训练总价').click();
  await expect(qty).toHaveValue('17');
  await mode(page, '持续生产').click();
  await expect(buildings).toHaveValue('4');
  await expect(budget).toHaveText('合计 17 人');

  await buildings.fill('1');
  await expect(budget).toHaveText('合计 5 人');
  await mode(page, '训练总价').click();
  await expect(qty).toHaveValue('17');
  const units = await qty.inputValue();
  await mode(page, '持续生产').click();
  await expect(budget).toBeVisible();
  const actual = { buildings: await buildings.inputValue(), units, budget: await budget.innerText() };
  record('round trip', actual);
  expect(actual).toEqual({ buildings: '1', units: '17', budget: '合计 5 人' });
});
