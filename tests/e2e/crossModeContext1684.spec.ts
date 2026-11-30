import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import sources from '../../data/sources/data_sources.json' with { type: 'json' };

const mode = (p: Page, name: string) => p.getByRole('navigation', { name: '生产模式' }).getByRole('link', { name, exact: true });
const team = (p: Page, name: string) => p.getByTestId('team-sections').getByRole('link', { name, exact: true });
const banner = (p: Page) => p.getByTestId('production-transfer');
const panel = (p: Page) => p.getByTestId('team-plan-import-confirm');
const fit = (civs: string[]) => './#/team-fit?' + new URLSearchParams({ v: '1', mates: civs.slice(1).join(','), candidate: civs[0] || '' });
const army =
  './#/production?' +
  new URLSearchParams({
    mode: 'army-cost',
    civ: 'Franks',
    age: '4',
    acv: '1',
    acdata: String(sources.patch.build),
    acunits: JSON.stringify([{ unit: 569, qty: '10' }]),
    acdone: '["t:67"]',
    actargets: '["t:68"]',
  });
const compare = './#/production?mode=train-compare&v=1&unit=283&age=3&n=18&civs=Burgundians%2CFranks';
const title = (p: Page) => p.getByRole('textbox', { name: '计划名称', exact: true });
const runtime = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  runtime.set(page, errors);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
});
test.afterEach(async ({ page }) => {
  expect(runtime.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
async function pending(page: Page, incoming = ['Mayans', 'Chinese', 'Mayans']) {
  await page.goto(fit(['Franks', 'Britons']));
  await team(page, '团战分工').click();
  await expect(page.getByText(/已从文明搭配带入/)).toBeVisible();
  await title(page).fill('周五');
  await page.goto(fit(incoming));
  const top = team(page, '团战分工'),
    cta = page.getByRole('link', { name: '带入团战分工', exact: true });
  await expect(cta).toHaveAttribute('href', (await top.getAttribute('href'))!);
  await cta.click();
  await expect(panel(page).getByRole('heading', { level: 2 })).toBeFocused();
}
test('T1–T9: pending edits retain focus, import pushes, back restores exactly the edited plan', async ({ page }) => {
  await pending(page);
  await expect(page.getByTestId('team-current-roster')).toContainText('法兰克');
  await expect(page.getByTestId('team-current-roster')).not.toContainText('玛雅');
  await team(page, '团战分工').click();
  await page.reload();
  await expect(panel(page).getByRole('heading', { level: 2 })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: '使用这组文明' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: '取消 / 保留原草稿' })).toBeFocused();
  await title(page).focus();
  for (const ch of ['A', 'B', 'C']) {
    await title(page).press('End');
    await title(page).pressSequentially(ch);
    await expect(title(page)).toBeFocused();
    await expect(panel(page)).toContainText(await title(page).inputValue());
  }
  const original = page.url(),
    originalTitle = await title(page).inputValue();
  await panel(page).getByRole('button', { name: '使用这组文明' }).click();
  await expect(page.getByRole('combobox', { name: 'P3 文明', exact: true })).toHaveValue('Mayans');
  await expect(title(page)).toHaveValue(originalTitle);
  await page.goBack();
  await expect(page).toHaveURL(original);
  await expect(page.getByText(/已恢复导入前的计划/)).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await page.reload();
  await expect(panel(page)).toHaveCount(0);
  await title(page).fill('继续原计划');
  await page.goForward();
  await expect(page.getByText(/已使用这组文明/)).toBeVisible();
  await expect(title(page)).toHaveValue(originalTitle);
});
test('cancel replaces only state, preserves edits and returns keyboard focus; equal roster resolves without import', async ({ page }) => {
  await pending(page, ['Mayans', 'Chinese']);
  await title(page).fill('保留当前修改');
  const before = page.url();
  await page.getByRole('button', { name: '取消 / 保留原草稿' }).press('Enter');
  await expect(team(page, '团战分工')).toBeFocused();
  await expect(page).toHaveURL(before);
  await expect(page.getByText(/已保留原草稿/)).toContainText('保留当前修改');
  expect(await page.evaluate(() => sessionStorage.getItem('aoe2-team-plan-entry-consumed-v1'))).toBeNull();
  await page.goto(fit(['Mayans', 'Chinese']));
  await team(page, '团战分工').click();
  for (const [label, civ] of [
    ['P1 文明', 'Mayans'],
    ['P2 文明', 'Chinese'],
  ])
    await page.getByRole('combobox', { name: label, exact: true }).selectOption(civ);
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByText('当前分工草稿已使用这组文明，已直接恢复原草稿。')).toBeVisible();
});
test('team 1–4/15–17: ordered repeated slots, shared destinations, and one-time same/return notices', async ({ page }) => {
  await page.goto(fit([]));
  await expect(page.getByTestId('team-current-roster')).toHaveText('尚未选择文明。');
  await expect(page.locator('.team-workflow-step')).toHaveText(['选队友', '查加成', '定分工']);
  const roster = ['Franks', 'Britons', 'Britons'];
  await page.goto(fit(roster));
  await expect(page.getByTestId('team-current-roster')).toHaveText('当前阵容：P1 法兰克 · P2 不列颠 · P3 不列颠');
  await expect(page.getByRole('link', { name: '查看完整团队加成' })).toHaveAttribute('href', (await team(page, '团队加成').getAttribute('href'))!);
  await team(page, '团战分工').click();
  await expect(page.getByText(/已从文明搭配带入/)).toBeVisible();
  await title(page).fill('保留分工');
  await expect(page.getByText(/已从文明搭配带入/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: '查看团队加成来源' })).toHaveAttribute('href', (await team(page, '团队加成').getAttribute('href'))!);
  for (const [players, text] of [
    [roster, '当前分工草稿已使用这组文明，已直接恢复原草稿。'],
    [[], '已恢复上次的分工草稿。'],
  ] as const) {
    await page.goto(fit([...players]));
    await team(page, '团战分工').click();
    await team(page, '团战分工').click();
    await page.reload();
    await expect(page.getByText(text, { exact: true })).toBeVisible();
    await title(page).fill('编辑' + text);
    await expect(page.getByText(text, { exact: true })).toHaveCount(0);
  }
  await page.getByRole('combobox', { name: 'P1 文明', exact: true }).selectOption('');
  await expect(team(page, '团队加成')).toHaveAttribute('href', '#/team-bonuses');
  await expect(team(page, '文明搭配')).toHaveAttribute('href', /mates=Britons&candidate=Britons$/);
  await page.goto('./#/compare');
  await page.getByRole('link', { name: '查看这两个文明的团队加成来源' }).click();
  const players = new URLSearchParams(page.url().split('?')[1]).get('players')!.split(',');
  await team(page, '文明搭配').click();
  const params = new URLSearchParams(page.url().split('?')[1]);
  expect([params.get('candidate'), params.get('mates')]).toEqual(players);
});
test('team 7: shrinking removes only departing owners, preserves shared task notes and remaining claims on screen', async ({ page }) => {
  await page.goto(fit(['Franks', 'Britons', 'Mayans']));
  await team(page, '团战分工').click();
  await expect(title(page)).toBeVisible();
  const query = new URLSearchParams(page.url().split('?')[1]);
  const plan = JSON.parse(Buffer.from(query.get('plan')!, 'base64url').toString('utf8'));
  plan.phases[1].tasks = [{ kind: 'screen', owners: ['p2', 'p3'], intentionalGap: false, gapReason: '', note: '木线' }];
  query.set('plan', Buffer.from(JSON.stringify(plan)).toString('base64url'));
  await page.goto('./#/team-plan?' + query);
  await expect(title(page)).toBeVisible();
  await page.goto(fit(['Franks', 'Britons']));
  await team(page, '团战分工').click();
  await expect(panel(page)).toContainText('仍由 P2 承担');
  await expect(panel(page)).toContainText('任务备注「木线」已保留');
  await panel(page).getByRole('button', { name: '使用这组文明' }).click();
  await expect(page.locator('.tp-entry-note')).toContainText('已移除 P3（玛雅）');
  await expect(page.locator('.tp-entry-note')).toContainText('仍由 P2 承担');
  await expect(page.locator('.tp-entry-note')).toContainText('木线');
});
test('non-roster edits, reload, reset and history never turn the Franks placeholder into a choice', async ({ page }) => {
  await page.goto('./#/team-bonuses');
  await page.getByRole('combobox', { name: '当前时代' }).selectOption('3');
  await page.reload();
  await expect(team(page, '文明搭配')).toHaveAttribute('href', '#/team-fit');
  await expect(page.getByTestId('team-current-roster')).toHaveText('当前显示默认法兰克，尚未选定阵容。');
  await team(page, '文明搭配').click();
  await page.goBack();
  await expect(team(page, '文明搭配')).toHaveAttribute('href', '#/team-fit');
  await page.goto(fit(['Franks']));
  await team(page, '团队加成').click();
  await expect(team(page, '文明搭配')).toHaveAttribute('href', /candidate=Franks/);
  await page.goto('./#/team-bonuses?tv=broken');
  await page.getByRole('button', { name: '重置队伍方案' }).click();
  await expect(team(page, '文明搭配')).toHaveAttribute('href', '#/team-fit');
});
test('T11–T14: examples and reset start new history items, broken or explicit links cannot overwrite the old plan', async ({ page, context }) => {
  await pending(page);
  const original = page.url();
  await page.getByRole('button', { name: '载入开放陆地4v4范例' }).click();
  await expect(panel(page)).toHaveCount(0);
  const example = page.url();
  await page.goBack();
  await expect(panel(page)).toBeVisible();
  await page.goto('./#/team-plan?version=0&plan=broken');
  await expect(page.getByRole('heading', { name: '计划链接无法完整恢复' })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await page.goto(fit([]));
  await expect(team(page, '团战分工')).toHaveAttribute('href', new URL(original).hash);
  await page.goto(example);
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByTestId('team-plan-example-note')).toBeVisible();
  const fresh = await context.newPage();
  await fresh.goto(original);
  await expect(title(fresh)).toHaveValue('周五');
  await expect(panel(fresh)).toHaveCount(0);
  await fresh.close();
  await page.goto(fit(['Mayans', 'Mayans']));
  await team(page, '团战分工').click();
  await expect(panel(page)).toBeVisible();
  await page.getByRole('button', { name: '更多', exact: true }).click();
  await page.getByRole('menuitem', { name: '重置计划' }).click();
  await expect(panel(page)).toHaveCount(0);
  await team(page, '文明搭配').click();
  await expect(team(page, '团战分工')).toHaveAttribute('href', '#/team-plan');
});
test('T4 failure and T15: unencodable import and dangling owner never consume or navigate', async ({ page }) => {
  await pending(page);
  const original = page.url();
  await page.evaluate(() => {
    const encode = TextEncoder.prototype.encode;
    TextEncoder.prototype.encode = function () {
      TextEncoder.prototype.encode = encode;
      throw Error('导入结果无法完整编码。');
    };
  });
  await panel(page).getByRole('button', { name: '使用这组文明' }).click();
  await expect(page.getByRole('alert')).toContainText('无法完整编码');
  await expect(page).toHaveURL(original);
  expect(await page.evaluate(() => sessionStorage.getItem('aoe2-team-plan-entry-consumed-v1'))).toBeNull();
  const query = new URLSearchParams(original.split('?')[1]);
  const plan = JSON.parse(Buffer.from(query.get('plan')!, 'base64url').toString('utf8'));
  plan.phases[1].tasks = [{ kind: 'screen', owners: ['p3'], intentionalGap: false, gapReason: '', note: '木线' }];
  query.set('plan', Buffer.from(JSON.stringify(plan)).toString('base64url'));
  await page.goto('./#/team-plan?' + query);
  await expect(page.getByRole('alert', { name: '计划引用与确认问题' })).toContainText('已移除的负责人');
  await page.goto(fit(['Mayans', 'Chinese', 'Mayans']));
  await team(page, '团战分工').click();
  const submit = panel(page).getByRole('button', { name: '使用这组文明' });
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveAccessibleDescription(/城堡阶段「掩护」仍由已移除的 P3 认领/);
  await page.keyboard.press('Tab');
  await expect(panel(page).getByRole('button', { name: '取消 / 保留原草稿' })).toBeFocused();
});
test('P7/13/14/16: controlled age edit retains provenance, direct URL suppresses it, reset deletes both contexts', async ({ page }) => {
  await page.goto('./#/production?civ=Franks&age=3&rows=38:101:2&walk=4');
  await page.getByRole('combobox', { name: '生产时代' }).selectOption('4');
  await page.locator('#production-count-0').fill('3');
  await mode(page, '训练总价').click();
  await expect(banner(page)).toContainText('时代已从城堡时代改为帝王时代');
  await page.goto('./#/production?civ=Britons&age=3&rows=38:101:1');
  await mode(page, '训练总价').click();
  await expect(banner(page)).not.toContainText('已从');
  await page.goto('./#/production?civ=Franks&age=3&rows=38:101:2&walk=4');
  await page.getByRole('combobox', { name: '生产时代' }).selectOption('2');
  await page.getByRole('button', { name: '重置方案' }).click();
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect(mode(page, '训练总价')).toHaveAttribute('href', '#/production?mode=train-total&civ=Franks&age=4');
  const slots = await page.evaluate(() => Object.keys(JSON.parse(sessionStorage.getItem('aoe2-production-drafts-v1')!).production));
  expect(slots).not.toContain('Franks:2');
  expect(slots).not.toContain('Franks:3');
  expect(slots).toContain('Britons:3');
});
test('P8/15/17/18/22: compare retains original selection; current item and dismiss preserve unrelated state', async ({ page }) => {
  await page.goto(compare);
  await expect(page.getByText('固定城堡时代 1 座马厩，比较各文明的训练间隔与单价。')).toBeVisible();
  await mode(page, '持续生产').click();
  await expect(page.getByText('按专用生产建筑座数，估算每分钟资源用量和所需村民。')).toBeVisible();
  await page.locator('#production-count-0').fill('7');
  await mode(page, '跨文明训练对照').click();
  await expect(banner(page)).toContainText('目标 18 个');
  await page.evaluate(() => history.replaceState({ ...history.state, usr: { ...history.state.usr, unrelated: 'keep' } }, ''));
  await page.reload();
  const before = page.url();
  await mode(page, '跨文明训练对照').click();
  await expect(page).toHaveURL(before);
  const dismiss = banner(page).getByRole('button', { name: '知道了' });
  await expect(banner(page).locator('[role=status] button')).toHaveCount(0);
  await mode(page, '阵容新增费用').focus();
  for (let i = 0; i < 10 && !(await dismiss.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(dismiss).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(mode(page, '跨文明训练对照')).toBeFocused();
  expect(await page.evaluate(() => history.state.usr)).toEqual({ unrelated: 'keep' });
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await mode(page, '持续生产').click();
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await mode(page, '跨文明训练对照').click();
  await expect(page.getByRole('textbox', { name: '目标数量' })).toHaveValue('10');
  await expect(banner(page)).toHaveCount(0);
});
test('P9/19/20: sanitize quantities, restore intact ledger, then physically clear all three collections', async ({ page }) => {
  await page.goto(army);
  const qty = page.getByRole('textbox', { name: '兵种 1 数量' });
  await expect(page.getByText('从已完成科技出发，计算补齐阵容还要投入的训练费与研究费。')).toBeVisible();
  for (const input of ['abc', '-1', '0', '1001', '1', '1000', '']) {
    await qty.fill(input);
    await mode(page, '跨文明训练对照').click();
    await mode(page, '阵容新增费用').click();
    await expect(qty).toHaveValue(['1', '1000'].includes(input) ? input : '');
    await expect(qty).not.toHaveAttribute('aria-invalid', 'true');
    expect(new URLSearchParams(page.url().split('?')[1]).get('acdone')).toBe('["t:67"]');
    await expect(banner(page)).toContainText('目标研究铸铁');
  }
  await page.getByRole('button', { name: '编辑研究' }).click();
  await page.getByRole('group', { name: '本次目标' }).getByRole('checkbox', { name: /铸铁/ }).uncheck();
  await page.getByRole('group', { name: '已完成' }).getByRole('checkbox', { name: /锻造/ }).uncheck();
  await page.getByRole('button', { name: '完成编辑' }).click();
  await page.getByRole('button', { name: '删除兵种 1' }).click();
  await mode(page, '持续生产').click();
  await mode(page, '阵容新增费用').click();
  await expect(qty).toHaveCount(0);
  await expect(banner(page)).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('aoe2-production-drafts-v1')!).armyCost)).toBeUndefined();
});
async function pickTrainingUnit(page: Page, field: string, name: string, id: number) {
  await page.locator(field).click();
  const picker = page.getByRole('dialog');
  await picker.locator('.cp-q').fill(name);
  await picker.locator(`[role="option"][data-unit="${id}"]`).click();
}
test('P1/2: training quantities and building counts round-trip independently; reordered and new units match by ID', async ({ page }) => {
  await page.goto('./#/production?mode=train-total');
  await page.getByTestId('train-total-example').click();
  await mode(page, '持续生产').click();
  await expect(banner(page)).toContainText('已带入训练总价的兵种');
  await expect(page.getByLabel('需求 1 建筑数量')).toHaveValue('1');
  await expect(page.getByLabel('需求 2 建筑数量')).toHaveValue('1');
  await page.getByLabel('需求 1 建筑数量').fill('2');
  await page.getByLabel('需求 2 建筑数量').fill('0');
  await page.getByLabel('木金石单程距离').selectOption('4');
  await mode(page, '训练总价').click();
  await expect(banner(page)).toContainText('已恢复离开前的训练数量');
  for (const i of [1, 2]) await expect(page.getByLabel(`兵种 ${i} 训练数量`)).toHaveValue('10');
  for (const [res, amount] of Object.entries({ Food: '950', Wood: '250', Gold: '750', Stone: '0' })) {
    await expect(page.getByTestId(`train-total-resource-${res}`).locator('strong')).toHaveText(amount);
  }
  await mode(page, '持续生产').click();
  await expect(banner(page)).toContainText('骑士：马厩 2 座');
  await expect(banner(page)).toContainText('长枪兵：兵营 0 座（已暂停）');
  await expect(page.getByLabel('木金石单程距离')).toHaveValue('4');
  await expect(page.getByLabel('需求 2 建筑数量')).toHaveValue('0');
  // Replace the first unit, then move the knight to the second slot: neither quantity can be looked up by position.
  await pickTrainingUnit(page, '#production-unit-0', '步弓手', 4);
  await pickTrainingUnit(page, '#production-unit-1', '骑士', 38);
  await mode(page, '训练总价').click();
  await expect(banner(page)).toContainText('部分训练数量已恢复');
  await expect(page.locator('#train-total-unit-0')).toHaveAttribute('data-value', '4');
  await expect(page.getByLabel('兵种 1 训练数量')).toHaveValue('');
  await expect(page.locator('#train-total-unit-1')).toHaveAttribute('data-value', '38');
  await expect(page.getByLabel('兵种 2 训练数量')).toHaveValue('10');
});
test('P3/4/5: explicit same-context default consumes the whole training draft; damaged links, invalid edits and deletion do not revive quantities', async ({
  page,
}) => {
  const defaultProduction = './#/production?age=3';
  await page.goto('./#/production?mode=train-total');
  await page.getByTestId('train-total-example').click();
  await page.getByLabel('兵种 1 训练数量').fill('23');
  const original = page.url();
  await page.goto('./#/production?mode=train-total&civ=Franks&age=3&units=38:7');
  await expect(page.getByTestId('train-total-row')).toHaveCount(1);
  await expect(page.getByLabel('兵种 1 训练数量')).toHaveValue('7');
  await expect(banner(page)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(original);
  await expect(page.getByLabel('兵种 1 训练数量')).toHaveValue('23');
  await expect(page.getByLabel('兵种 2 训练数量')).toHaveValue('10');
  await page.goto('./#/production?mode=train-total&civ=Franks&age=bad');
  await expect(page.getByLabel('训练总价时代')).toHaveValue('');
  await page.goto('./#/production?mode=train-total&age=3&units=broken');
  await expect(page.getByText(/单位参数「broken」/)).toBeVisible();
  await page.goto(defaultProduction);
  await mode(page, '训练总价').click();
  await expect(page.getByLabel('兵种 1 训练数量')).toHaveValue('23');
  await expect(page.locator('#train-total-unit-1')).toHaveAttribute('data-value', '358');
  await page.getByLabel('兵种 1 训练数量').fill('9,9');
  await page.getByLabel('兵种 2 训练数量').fill('abc');
  await mode(page, '持续生产').click();
  await mode(page, '训练总价').click();
  for (const i of [1, 2]) {
    const qty = page.getByLabel(`兵种 ${i} 训练数量`);
    await expect(qty).toHaveValue('');
    await expect(qty).not.toHaveAttribute('aria-invalid', 'true');
  }
  for (const i of [2, 1]) await page.getByRole('button', { name: `删除兵种 ${i}`, exact: true }).click();
  await page.goto(defaultProduction);
  await mode(page, '训练总价').click();
  await expect(page.getByLabel('训练总价时代')).toHaveValue('4');
  await expect(page.getByTestId('train-total-example')).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
});
test('P3/6/7: changing context never borrows another age; replacing every unit restores only the matching distances', async ({ page }) => {
  await page.goto('./#/production?mode=train-total');
  await page.getByTestId('train-total-example').click();
  await mode(page, '持续生产').click();
  await page.getByLabel('木金石单程距离').selectOption('4');
  await page.getByLabel('农田单程距离').selectOption('0.5');
  await page.getByLabel('需求 1 建筑数量').fill('9');
  await mode(page, '训练总价').click();
  await page.getByLabel('训练总价时代').selectOption('4');
  await mode(page, '持续生产').click();
  await expect(page.getByLabel('需求 1 建筑数量')).toHaveValue('1');
  await expect(page.getByLabel('木金石单程距离')).toHaveValue('3');
  await expect(banner(page)).toContainText('时代已从城堡时代改为帝王时代');
  await mode(page, '训练总价').click();
  await page.getByLabel('训练总价时代').selectOption('3');
  await page.getByRole('button', { name: '删除兵种 2', exact: true }).click();
  await pickTrainingUnit(page, '#train-total-unit-0', '步弓手', 4);
  await mode(page, '持续生产').click();
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '4');
  await expect(page.getByLabel('需求 1 建筑数量')).toHaveValue('1');
  await expect(page.getByLabel('木金石单程距离')).toHaveValue('4');
  await expect(page.getByLabel('农田单程距离')).toHaveValue('0.5');
  await expect(banner(page)).not.toContainText('部分建筑数量已恢复');
  await expect(banner(page)).toContainText('农田单程 0.5 格');
});
test('P21: army links restore matching slots only; no ledger fields ever become training inputs', async ({ page }) => {
  await page.goto('./#/production?civ=Franks&age=4&rows=38:101:6');
  await expect(page.locator('#production-count-0')).toHaveValue('6');
  await page.goto(army);
  await expect(mode(page, '持续生产')).toHaveAttribute('href', /38%3A101%3A6/);
  await expect(mode(page, '训练总价')).toHaveAttribute('href', '#/production?mode=train-total&civ=Franks&age=4');
  await mode(page, '训练总价').click();
  await expect(page.getByTestId('train-total-row')).toHaveCount(0);
  await page.getByRole('button', { name: '添加兵种', exact: true }).click();
  await pickTrainingUnit(page, '#train-total-unit-0', '步弓手', 4);
  await page.getByLabel('兵种 1 训练数量').fill('12');
  await mode(page, '阵容新增费用').click();
  await expect(mode(page, '训练总价')).toHaveAttribute('href', /units=4%3A12$/);
  await mode(page, '持续生产').click();
  await expect(page.locator('#production-count-0')).toHaveValue('6');
});
for (const width of [1280, 390, 360])
  for (const theme of ['light', 'dark'])
    test(`pending and restored banner: ${width}px ${theme}, keyboard targets and AA`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 360 ? 760 : width === 390 ? 844 : 800 });
      await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), theme);
      await pending(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const check = async (selector: string) => {
        const root = page.locator(selector);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect(await root.locator('[role=status] button').count()).toBe(0);
        for (const btn of await root.getByRole('button').all()) {
          const box = await btn.boundingBox();
          expect(box!.height).toBeGreaterThanOrEqual(44);
          expect(box!.width).toBeGreaterThanOrEqual(44);
        }
        expect((await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
      };
      await check('.tp-import');
      const tops = await page
        .getByTestId('team-sections')
        .getByRole('link')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
      expect(new Set(tops).size).toBe(1);
      await page.goto(army);
      await mode(page, '持续生产').click();
      await mode(page, '阵容新增费用').click();
      await expect(banner(page)).toBeVisible();
      await check('.production-transfer');
    });
