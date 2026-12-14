import { readFileSync } from 'node:fs';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectUnobscured44Targets,
  hashParams,
  test,
  type Page,
} from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

const modeButton = (page: Page, mode: '1' | 'n' | 'r' | 'mix') => page.locator(`#duel [role="radiogroup"][aria-label="模式"] [data-mode="${mode}"]`);
const compareMetric = (page: Page, side: 'a' | 'b', metric: 'count' | 'investment' | 'techs') => page.locator(`[data-t="duel-compare-${side}"] .metric-${metric} dd`);

function mixedLink(a: unknown, b: unknown): string {
  const q = new URLSearchParams({ m: 'mix', rule: MIXED_RULE, data: CURRENT_DATA, ma: JSON.stringify(a), mb: JSON.stringify(b) });
  return `/duel?${q}`;
}

const simpleMixedA = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] };
const simpleMixedB = { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }] };
const FRANK12 = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'];

async function expectMatrixClean(page: Page, label: string): Promise<void> {
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [360, 390, 720, 721, 780, 781, 900, 901, 1100, 1101, 1280, 1440] as const) {
      await page.setViewportSize({ width, height: 844 });
      await expectNoHorizontalOverflow(page, `${label} ${theme}@${width} 横向溢出`);
      await expectNoWrappedNums(page, '#duel', `${label} ${theme}@${width} 数字折行`);
      await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: `${label} ${theme}@${width} Axe` });
    }
  }
}

test('四模式页内记忆完整往返、等采集时间口径恢复与裸混编默认首行', async ({ page, openHash }) => {
  await openHash('/duel', { ready: '[data-t="duel-compare-a"]', viewport: { width: 1280, height: 900 } });
  await modeButton(page, 'n').click();
  await expect(page.locator('#duel-na')).toHaveValue('10');
  await page.locator('#duel-na').fill('7');
  await page.locator('#duel-nb').fill('10');
  await expect(page.locator('[data-t="duel-na-source"]')).toContainText('手填人数');

  await modeButton(page, 'r').click();
  await page.locator('#duel-bud').fill('1500');
  await expect(compareMetric(page, 'a', 'count')).toHaveText('11 名');
  await expect(compareMetric(page, 'b', 'count')).toHaveText('25 名');
  await modeButton(page, 'n').click();
  await expect(page.locator('#duel-na')).toHaveValue('7');
  await expect(page.locator('#duel-nb')).toHaveValue('10');
  await expect(page.locator('[data-t="duel-na-source"]')).toContainText('手填人数');

  await modeButton(page, 'r').click();
  await expect(page.locator('#duel-bud')).toHaveValue('1500');
  await expect(compareMetric(page, 'a', 'count')).toHaveText('11 名');
  await modeButton(page, 'mix').click();
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('11');
  await expect(page.locator('#mix-b-qty-0')).toHaveValue('25');
  await expect(page.locator('[data-t="mix-a-qty-source-0"]')).toContainText('预算换算');

  await page.locator('#mix-a-qty-0').fill('12');
  await expect(page.locator('[data-t="mix-a-qty-source-0"]')).toContainText('手填人数');
  await modeButton(page, '1').click();
  await expect(page.locator('#duel-a-unit')).toBeVisible();
  await modeButton(page, 'n').click();
  await expect(page.locator('#duel-na')).toHaveValue('12');
  await expect(page.locator('#duel-nb')).toHaveValue('25');
  await expect(page.locator('[data-t="duel-na-source"]')).toContainText('混编首行');

  await modeButton(page, 'r').click();
  await expect(page.locator('#duel-bud')).toHaveValue('1500');
  await expect(compareMetric(page, 'a', 'count')).toHaveText('11 名');
  await expect(compareMetric(page, 'b', 'count')).toHaveText('25 名');

  await page.locator('#duel-eq-mode-t').click();
  await page.locator('#duel-vil').fill('9');
  await expect(page.locator('#duel-vil')).toHaveValue('9');
  await modeButton(page, 'n').click();
  await modeButton(page, 'r').click();
  await expect(page.locator('#duel-vil')).toHaveValue('9');
  await expect(page.locator('#duel-eq-mode-t')).toHaveAttribute('aria-checked', 'true');

  await openHash('/duel?m=mix', { ready: '#mix-a-qty-0' });
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
  await expect(page.locator('#mix-b-qty-0')).toHaveValue('10');
  await expect(page.locator('[data-t="mix-a-qty-source-0"]')).toContainText('默认人数');
  expect(hashParams(page.url()).get('bud')).toBeNull();

  await openHash('/duel?m=n&na=18&nb=12', { ready: '#duel-na' });
  await expect(page.locator('#duel-na')).toHaveValue('18');
  await expect(page.locator('#duel-nb')).toHaveValue('12');
  await expect(page.locator('[data-t="duel-na-source"]')).toContainText('链接人数');
  await openHash('/duel?m=r&bud=1500', { ready: '#duel-bud' });
  await expect(page.locator('#duel-bud')).toHaveValue('1500');
  await expect(page.locator('[data-t="duel-eq-source"]')).toContainText('链接预算');
  await page.goBack();
  await expect(page.locator('#duel-na')).toHaveValue('18');
  await expect(page.locator('#duel-nb')).toHaveValue('12');
  await expect(page.locator('[data-t="duel-na-source"]')).toContainText('链接人数');
  await page.goForward();
  await expect(page.locator('#duel-bud')).toHaveValue('1500');
  await expect(page.locator('[data-t="duel-eq-source"]')).toContainText('链接预算');

  await openHash('/duel?m=n&na=0&nb=201', { ready: '#duel-na' });
  await expect(page.locator('#duel-na')).toHaveValue('10');
  await expect(page.locator('#duel-nb')).toHaveValue('200');
  await expect(page.locator('[data-t="duel-param-adjusted"]')).toContainText('链接中的数值参数无效或越界，已调整为 A 数量 10、B 数量 200');
  expect(hashParams(page.url()).get('na')).toBe('10');
  expect(hashParams(page.url()).get('nb')).toBe('200');
});

test('整数草稿原位保留、步进器、预算不足留空与超 200 原样带入混编', async ({ page, openHash }) => {
  await openHash('/duel?m=n', { ready: '#duel-na', viewport: { width: 1280, height: 900 } });
  await page.locator('#duel-na').fill('0');
  await expect(page.locator('#duel-na')).toHaveValue('0');
  await expect(page.locator('#duel-na')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#duel-na-error')).toContainText('A 数量须为 1–200 的整数。');
  await expect(page.locator('[role="alert"]')).toHaveCount(1);
  await expect(page.locator('[data-t="duel-input-invalid"]')).toContainText('输入有误，暂不计算');
  expect(hashParams(page.url()).get('na')).not.toBe('0');

  await page.locator('#duel-na').fill('7');
  await page.getByRole('button', { name: '增加A 数量', exact: true }).click();
  await expect(page.locator('#duel-na')).toHaveValue('8');
  await page.getByRole('button', { name: '减少A 数量', exact: true }).click();
  await expect(page.locator('#duel-na')).toHaveValue('7');

  await modeButton(page, 'r').click();
  await page.locator('#duel-bud').fill('100');
  await expect(compareMetric(page, 'a', 'count')).toHaveText('0 名');
  await modeButton(page, 'mix').click();
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('');
  await expect(page.locator('[data-t="mix-a-qty-convert-0"]')).toContainText('A 方当前预算无法换算出兵力，请填写首行数量。');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
  await expect(page.getByTestId('mix-share')).toBeDisabled();
  await page.locator('#mix-a-qty-0').fill('1');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await expect(page.getByTestId('mix-share')).toBeEnabled();
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);

  await openHash('/duel?m=r', { ready: '#duel-bud', viewport: { width: 1280, height: 900 } });
  await page.locator('#duel-bud').fill('12060');
  await expect(compareMetric(page, 'a', 'count')).toHaveText('89 名');
  await expect(compareMetric(page, 'b', 'count')).toHaveText('201 名');
  await modeButton(page, 'mix').click();
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('89');
  await expect(page.locator('#mix-b-qty-0')).toHaveValue('201');
  await expect(page.locator('[data-t="mix-b-qty-convert-0"]')).toContainText('B 方换算为 201 名，超过 200 名。请修改首行数量。');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
  await expect(page.getByTestId('mix-share')).toBeDisabled();
  await page.locator('#mix-b-qty-0').fill('200');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);

  await openHash('/duel?m=t&vil=1&min=1', { ready: '#duel-vil', viewport: { width: 1280, height: 900 } });
  await modeButton(page, 'mix').click();
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('');
  await expect(page.locator('[data-t="mix-a-qty-convert-0"]')).toContainText('A 方当前采集时间不足一批，请填写首行数量。');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
});

test('成对训练投入、预算与采集时间读数、整方互换两次恢复规范地址', async ({ page, openHash }) => {
  await openHash('/duel?a=2581.Tupi.4.f&b=359.Japanese.4.f&m=1', { ready: '[data-t="duel-compare-a"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-compare-a"]')).toContainText('每批 2 名');
  await expect(compareMetric(page, 'a', 'investment')).toHaveText('85');
  await expect(page.locator('[data-t="duel-compare-a"] .duel-compare-breakdown')).toContainText('1 批计费');

  await modeButton(page, 'n').click();
  await page.locator('#duel-na').fill('5');
  await expect(compareMetric(page, 'a', 'investment')).toHaveText('255');
  await expect(page.locator('[data-t="duel-compare-a"] .duel-compare-breakdown')).toContainText('3 批计费');
  const before = page.url();
  await page.locator('.duel-swap').click();
  await expect.poll(() => page.url()).not.toBe(before);
  await page.locator('.duel-swap').click();
  await expect.poll(() => page.url()).toBe(before);

  await openHash('/duel?m=w&bud=1500', { ready: '[data-t="duel-compare-a"]' });
  await expect(compareMetric(page, 'a', 'investment')).toHaveText('1425 加权');
  await expect(compareMetric(page, 'b', 'investment')).toHaveText('1495 加权');
  await expect(page.locator('[data-t="duel-compare-a"] .duel-compare-breakdown')).toContainText('原资源 1350');
  await expect(page.locator('[data-t="duel-compare-b"] .duel-compare-breakdown')).toContainText('原资源 1560');

  await openHash('/duel?m=t', { ready: '[data-t="duel-compare-a"]' });
  await expect(compareMetric(page, 'a', 'count')).toHaveText('20 名');
  await expect(compareMetric(page, 'b', 'count')).toHaveText('52 名');
  await expect(page.locator('[data-t="duel-compare-a"] .duel-compare-breakdown')).toContainText('折算用时 9:33');
  await expect(page.locator('[data-t="duel-compare-b"] .duel-compare-breakdown')).toContainText('折算用时 9:56');
});

test('法兰克五项失效科技去重、逐项回焦、保留有效科技与另一方且清理后不代提交', async ({ page, openHash }) => {
  const a = { civ: 'Franks', age: '4', techs: FRANK12, rows: [{ uid: '569', qty: '10' }, { uid: '531', qty: '10' }] };
  const b = { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }] };
  await openHash(mixedLink(a, b), { ready: '[data-t="mix-a-invalid-tech-group"]', viewport: { width: 1280, height: 900 } });
  const beforeMb = hashParams(page.url()).get('mb');
  const group = page.locator('[data-t="mix-a-invalid-tech-group"]');
  await expect(group.locator('summary')).toContainText('A 方有 5 项科技不再适用');
  await expect(page.locator('[data-t="mix-a-tech-clear-invalid"]')).toContainText('仅移除本方失效项（5）');
  await expect(group).toContainText('移除后，锥子箭仍待修正。');
  await page.setViewportSize({ width: 390, height: 844 });
  const rows390 = await group.locator('.mix-tech-issue-list li').evaluateAll((items) =>
    items.map((li) => ({ textH: li.querySelector('.mix-tech-issue-text')!.getBoundingClientRect().height, cardH: li.getBoundingClientRect().height, btnW: li.querySelector('button')!.getBoundingClientRect().width, btnH: li.querySelector('button')!.getBoundingClientRect().height })),
  );
  expect(rows390).toHaveLength(5);
  for (const row of rows390) {
    expect(row.textH).toBeLessThan(140); expect(row.cardH).toBeLessThan(200);
    expect(row.btnW).toBeGreaterThanOrEqual(44); expect(row.btnH).toBeGreaterThanOrEqual(44);
  }
  await expectNoHorizontalOverflow(page, '法兰克 531 失效科技 390 零横向滚动');
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.locator('[data-t="mix-a-tech-remove-47"]').click();
  for (const id of [199, 200, 211, 212] as const) {
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe(`mix-a-tech-remove-${id}`);
    await page.keyboard.press('Enter');
  }
  await expect.poll(() => page.evaluate(() => document.activeElement?.id), { timeout: 300 }).toBe('mix-a-tech-summary');
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('mix-a-tech-summary');

  const ma = JSON.parse(hashParams(page.url()).get('ma')!);
  expect(ma.techs).toEqual(['39', '67', '68', '75', '80', '81', '82']);
  expect(ma.rows).toEqual([
    { uid: '569', qty: '10' },
    { uid: '531', qty: '10' },
  ]);
  expect(hashParams(page.url()).get('mb')).toBe(beforeMb);
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
});

test('有损退出按当前首行转换并按实际差额列出舍弃科技中文名', async ({ page, openHash }) => {
  const a = {
    civ: 'Franks',
    age: '4',
    techs: FRANK12,
    rows: [{ uid: '569', qty: '12' }, { uid: '6', qty: '8' }],
  };
  await openHash(mixedLink(a, simpleMixedB), { ready: '[data-testid="mixed-duel"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await modeButton(page, 'n').click();
  const dialog = page.getByRole('dialog', { name: '切回单兵种？' });
  await expect(dialog).toContainText('A 方保留　游侠 × 12');
  await expect(dialog).toContainText('第 2 行 精锐掷矛手 × 8');
  // 原序实际丢 5：必须逐项列出中文名，绝不出现泛称占位
  await expect(dialog.locator('[data-t="mix-exit-a-dropped-techs"]')).toHaveText('不再适用于首行的科技：化学、箭羽、锥子箭、射手软甲、射手皮甲');
  await expect(dialog).not.toContainText('仅适用于被舍弃对象的专属科技');
  // B 方无科技无额外行：零差额省略，无任何舍弃清单
  await expect(dialog.locator('[data-t="mix-exit-b-dropped-techs"]')).toHaveCount(0);
  await expect(dialog.locator('.mix-exit-side').nth(1)).toContainText('无额外配置');
  await dialog.getByRole('button', { name: '确认，仅保留各第一行', exact: true }).click();
  await expect(page.locator('#duel-na')).toHaveValue('12');
  await expect(page.locator('#duel-nb')).toHaveValue('10');
  expect(hashParams(page.url()).get('a')).toBe('569.Franks.4.39-67-68-75-80-81-82');
  await expect(page.locator('[data-t="duel-na-source"]')).toContainText('混编首行');
});

test('退出确认换序丢 7 与全保留零差额省略舍弃科技清单', async ({ page, openHash }) => {
  // 换序（精锐掷矛手在首行）实际丢 7：骑兵适用链整套舍弃、射手适用科技保留
  const swapped = {
    civ: 'Franks',
    age: '4',
    techs: FRANK12,
    rows: [{ uid: '6', qty: '8' }, { uid: '569', qty: '12' }],
  };
  await openHash(mixedLink(swapped, simpleMixedB), { ready: '[data-testid="mixed-duel"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await modeButton(page, 'n').click();
  const dialog = page.getByRole('dialog', { name: '切回单兵种？' });
  await expect(dialog.locator('[data-t="mix-exit-a-dropped-techs"]')).toHaveText('不再适用于首行的科技：畜牧、锻造、铸铁、鼓风炉、骑兵钢甲、骑兵鳞甲、骑兵锁甲');
  await dialog.getByRole('button', { name: '取消，继续混编', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(hashParams(page.url()).get('m')).toBe('mix');

  // 仅选游侠适用科技且游侠在首行：零差额省略舍弃科技行，其余行仍列舍弃
  const keptOnly = {
    civ: 'Franks',
    age: '4',
    techs: ['39', '67', '68', '75', '80', '81', '82'],
    rows: [{ uid: '569', qty: '12' }, { uid: '6', qty: '8' }],
  };
  await openHash(mixedLink(keptOnly, simpleMixedB), { ready: '[data-testid="mixed-duel"]' });
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await modeButton(page, 'n').click();
  const dialog2 = page.getByRole('dialog', { name: '切回单兵种？' });
  await expect(dialog2.locator('[data-t="mix-exit-a-dropped-techs"]')).toHaveCount(0);
  await expect(dialog2).not.toContainText('不再适用于首行的科技');
  await expect(dialog2).toContainText('第 2 行 精锐掷矛手 × 8');
  await dialog2.getByRole('button', { name: '确认，仅保留各第一行', exact: true }).click();
  expect(hashParams(page.url()).get('a')).toBe('569.Franks.4.39-67-68-75-80-81-82');
});

test('科技条件分组补齐前置、调整时代入口、去重与未知项移除并按组回焦', async ({ page, openHash }) => {
  const a = {
    civ: 'Franks',
    age: '3',
    techs: ['68', '75', '81', '81', '999', ''],
    rows: [{ uid: '38', qty: '10' }],
  };
  await openHash(mixedLink(a, simpleMixedB), { ready: '[data-t="mix-a-tech-condition-group"]', viewport: { width: 1280, height: 900 } });
  const group = page.locator('[data-t="mix-a-tech-condition-group"]');
  await expect(group.locator('summary')).toContainText('A 方有 5 项科技条件待核对');
  await expect(group).toContainText('铸铁缺少锻造');
  await expect(group).toContainText('鼓风炉需要帝王时代');
  await expect(group).toContainText('骑兵鳞甲重复选择');
  await expect(group).toContainText('未知科技（编号 999）');
  await expect(group).toContainText('未知科技（空值）');

  await group.locator('li', { hasText: '骑兵鳞甲' }).getByRole('button', { name: '只保留一项', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('mix-a-tech-conditions-summary');
  expect(JSON.parse(hashParams(page.url()).get('ma')!).techs).toEqual(['68', '75', '81', '999', '']);
  await group.locator('li', { hasText: '未知科技（编号 999）' }).getByRole('button', { name: '移除未知项', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('mix-a-tech-conditions-summary');
  await group.locator('li', { hasText: '未知科技（空值）' }).getByRole('button', { name: '移除未知项', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('mix-a-tech-conditions-summary');
  expect(JSON.parse(hashParams(page.url()).get('ma')!).techs).toEqual(['68', '75', '81']);

  await group.locator('li', { hasText: '铸铁缺少锻造' }).getByRole('button', { name: '补齐前置', exact: true }).click();
  expect(JSON.parse(hashParams(page.url()).get('ma')!).techs).toEqual(['68', '75', '81', '67']);
  await expect(group.locator('summary')).toContainText('A 方有 1 项科技条件待核对');
  await group.getByRole('button', { name: '调整时代', exact: true }).click();
  await expect(page.locator('#mix-a-age')).toBeFocused();
  await group.locator('li', { hasText: '鼓风炉需要帝王时代' }).getByRole('button', { name: '移除此科技', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('mix-a-tech-summary');
  expect(JSON.parse(hashParams(page.url()).get('ma')!).techs).toEqual(['68', '81', '67']);
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
});

test('纯建筑失效科技定向清理与建筑驻军分项投入、圣物不计费', async ({ page, openHash }) => {
  const pureTechSide = {
    civ: 'Japanese',
    age: '4',
    techs: ['67', '322'],
    rows: [],
    buildings: [{ bid: '82', pos: 'front' }],
  };
  const attacker = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] };
  await openHash(mixedLink(pureTechSide, attacker), { ready: '[data-t="mix-a-invalid-tech-group"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="mix-a-invalid-tech-group"] summary')).toContainText('A 方有 1 项科技不再适用');
  await page.locator('[data-t="mix-a-tech-clear-invalid"]').click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('mix-a-tech-summary');
  expect(JSON.parse(hashParams(page.url()).get('ma')!).techs).toEqual(['322']);
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await expect(page.locator('[data-t="mix-compare-a"]')).toContainText('纯建筑');
  await expect(page.locator('[data-t="mix-compare-a"]')).toContainText('0 野战 · 1 建筑 · 0 驻军');

  const garrisonSide = {
    civ: 'Japanese',
    age: '4',
    techs: [],
    rows: [],
    buildings: [{ bid: '82', pos: 'rear', garrison: [{ uid: '492', qty: '5', entry: 'enter' }] }],
  };
  await openHash(mixedLink(garrisonSide, attacker), { ready: '[data-t="mix-compare-a"]' });
  await expect(page.locator('[data-t="mix-compare-a"]')).toContainText('0 野战 · 1 建筑 · 5 驻军');
  await expect(page.locator('[data-t="mix-compare-a"] .metric-investment dd')).toHaveText('1000');
  await expect(page.locator('[data-t="mix-compare-a"] .duel-compare-breakdown')).toContainText('建筑 650石');
  await expect(page.locator('[data-t="mix-compare-a"] .duel-compare-breakdown')).toContainText('驻军 350（125木 + 225金）');
});

test('配置链接与结果分享分区、改参撤下旧结果、过期复制回调不覆盖当前状态且失败可全选手动复制', async ({ page, context, openHash }) => {
  const a = { ...simpleMixedA, rows: [{ uid: '569', qty: '16' }] };
  const b = { ...simpleMixedB, rows: [{ uid: '359', qty: '25' }] };
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash(mixedLink(a, b), { ready: '[data-testid="mixed-result"]', viewport: { width: 390, height: 844 } });
  await expect(page.getByRole('button', { name: '复制结果分享链接', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '复制结果分享链接', exact: true }).click();
  await expect(page.getByText('已复制结果分享链接。打开后按本次提交的配置重新计算并核对战果。', { exact: true })).toBeVisible();

  await page.locator('#mix-a-qty-0').fill('12');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制结果分享链接', exact: true })).toHaveCount(0);
  await expect(page.getByText('配置已变化，请重新计算。', { exact: true })).toBeVisible();
  await expect(page.getByTestId('mix-share')).toBeEnabled();
  await page.getByTestId('mix-share').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  await expect(page.getByText('已复制当前配置链接。打开后按该配置重新计算。', { exact: true })).toBeVisible();

  await page.evaluate(() => {
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: () =>
          new Promise<void>((resolve) => {
            (window as unknown as { resolveCopy: () => void }).resolveCopy = resolve;
          }),
      },
    });
  });
  await page.getByTestId('mix-share').click();
  await page.locator('#mix-a-qty-0').fill('13');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('13');
  await page.evaluate(() => (window as unknown as { resolveCopy: () => void }).resolveCopy());
  await page.waitForTimeout(120);
  await expect(page.getByText('已复制当前配置链接。打开后按该配置重新计算。', { exact: true })).toHaveCount(0);

  await page.evaluate(() => {
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
    });
  });
  await page.getByTestId('mix-share').click();
  await expect(page.getByText('复制失败。请选择完整的当前配置链接，手动复制。', { exact: true })).toBeVisible();
  const fallback = page.locator('.mix-share-fallback textarea');
  await expect(fallback).toBeFocused();
  expect(await fallback.evaluate((el) => {
    const area = el as HTMLTextAreaElement;
    return area.selectionStart === 0 && area.selectionEnd === area.value.length && area.value === window.location.href;
  })).toBe(true);

  await page.locator('.mix-calculate button.pri').click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await page.getByRole('button', { name: '修改配置', exact: true }).click();
  await expect(page.locator('#mix-a-qty-0')).toBeFocused();
});

test('预算 1500 改 1501 同人数时撤下旧摘要并按新预算重算投入与结果', async ({ page, openHash }) => {
  await openHash('/duel?m=r&bud=1500', { ready: '[data-t="duel-compare-a"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#duel-res')).toBeVisible();
  await page.locator('#duel-bud').fill('1501');
  await expect(compareMetric(page, 'a', 'count')).toHaveText('11 名');
  await expect(compareMetric(page, 'b', 'count')).toHaveText('25 名');
  await expect(page.locator('#duel-res')).toBeVisible();
  expect(hashParams(page.url()).get('bud')).toBe('1501');
  await expect(page.locator('[data-t="pk-budget-summary"]').first()).toContainText('预算 1501');
  await expect(page.locator('[data-t="pk-budget-summary"]').first()).not.toContainText('预算 1500');
});

test('360/390/720/780 真实 44×44 命中、混编修正控件与有损退出键盘回焦', async ({ page, openHash }) => {
  for (const width of [360, 390, 720, 780] as const) {
    await openHash('/duel?m=n', { ready: '#duel-na', viewport: { width, height: 844 } });
    await expectUnobscured44Targets(
      page.locator('#duel [aria-label="模式"] button, #duel .duel-swap, #duel .duel-compare-edit, #duel .duel-step-btn'),
      `单兵群战 ${width} 命中`,
    );
  }

  const invalidA = {
    civ: 'Franks',
    age: '4',
    techs: FRANK12,
    rows: [{ uid: '569', qty: '10' }, { uid: '531', qty: '10' }],
  };
  await openHash(mixedLink(invalidA, simpleMixedB), { ready: '[data-t="mix-a-invalid-tech-group"]', viewport: { width: 390, height: 844 } });
  await expectUnobscured44Targets(
    page.locator('#mix-swap, [data-t="mix-a-tech-remove-47"], [data-t="mix-a-tech-clear-invalid"], .mix-calculate button'),
    '混编科技修正与底栏 390 命中',
  );

  const multiA = { ...simpleMixedA, rows: [{ uid: '569', qty: '10' }, { uid: '531', qty: '5' }] };
  await openHash(mixedLink(multiA, simpleMixedB), { ready: '[data-testid="mixed-duel"]', viewport: { width: 390, height: 844 } });
  await modeButton(page, 'n').click();
  const dialog = page.getByRole('dialog', { name: '切回单兵种？' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: '取消，继续混编', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: '确认，仅保留各第一行', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.mode)).toBe('n');

  await modeButton(page, 'n').click();
  await dialog.getByRole('button', { name: '确认，仅保留各第一行', exact: true }).click();
  await expect(page.getByTestId('mixed-duel')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.mode)).toBe('n');
  expect(hashParams(page.url()).get('m')).toBe('n');
});

test('整方互换同步翻转页内群战记忆：中间模式互换后群战与混编首行跟随双方', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=7&nb=10', { ready: '#duel-na', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#duel-na')).toHaveValue('7');
  await modeButton(page, '1').click();
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  await modeButton(page, 'n').click();
  await expect(page.locator('#duel-na')).toHaveValue('10');
  await expect(page.locator('#duel-nb')).toHaveValue('7');
  await modeButton(page, 'mix').click();
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
  await expect(page.locator('#mix-b-qty-0')).toHaveValue('7');

  await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=1500', { ready: '#duel-bud' });
  await modeButton(page, 'n').click();
  await page.locator('#duel-na').fill('7');
  await page.locator('#duel-nb').fill('10');
  await modeButton(page, 'r').click();
  await page.locator('#duel-eq-mode-t').click();
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  await modeButton(page, 'n').click();
  await expect(page.locator('#duel-na')).toHaveValue('10');
  await expect(page.locator('#duel-nb')).toHaveValue('7');
  // 连续两次互换恢复原始记忆方向
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  await modeButton(page, '1').click();
  await modeButton(page, 'n').click();
  await expect(page.locator('#duel-na')).toHaveValue('7');
  await expect(page.locator('#duel-nb')).toHaveValue('10');
});

test('后退前进跨局按目标地址重建：页内手填人数村民绝不串入上一局', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.f&b=531.Britons.4.f&m=n', { ready: '#duel-na', viewport: { width: 1280, height: 900 } });
  await page.locator('#duel-na').fill('7');
  await page.locator('#duel-nb').fill('10');
  await modeButton(page, 'r').click();
  await page.locator('#duel-bud').fill('1500');
  await page.locator('#duel-eq-mode-t').click();
  await page.locator('#duel-vil').fill('9');
  await modeButton(page, '1').click();
  // 当前条目地址已规整为 1v1：人数、预算、村民仅存于页内记忆、不在任何地址中
  expect(hashParams(page.url()).get('m')).toBe('1');
  expect(hashParams(page.url()).get('na')).toBeNull();
  expect(hashParams(page.url()).get('vil')).toBeNull();
  expect(hashParams(page.url()).get('bud')).toBeNull();

  // 外部带入新局（同文档 hash 导航产生独立历史条目）后后退：记忆必须按目标地址重建，绝不残留 7/10 与 9
  await openHash('/duel?a=531.Britons.4.f&b=359.Japanese.4.f&m=n&na=18&nb=12', { ready: '#duel-na' });
  await expect(page.locator('#duel-na')).toHaveValue('18');
  await page.goBack();
  await expect(page.locator('#duel-a-unit')).toBeVisible();
  await modeButton(page, 'n').click();
  await expect(page.locator('#duel-na')).toHaveValue('10');
  await expect(page.locator('#duel-nb')).toHaveValue('10');
  await expect(page.locator('[data-t="duel-na-source"]')).toContainText('默认人数');
  await modeButton(page, 'r').click();
  await expect(page.locator('#duel-bud')).toHaveValue('3000');
  await page.locator('#duel-eq-mode-t').click();
  await expect(page.locator('#duel-vil')).toHaveValue('10');

  await page.goForward();
  await expect(page.locator('#duel-na')).toHaveValue('18');
  await expect(page.locator('#duel-nb')).toHaveValue('12');
  await expect(page.locator('[data-t="duel-na-source"]')).toContainText('链接人数');
});

test('多局均值批次参数往返绝不复活旧运行旧统计且取消后立即可重跑出全新统计', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=60&nb=60', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="replay-multi-run"]')).toBeVisible();
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(page.locator('[data-t="replay-multi-running"]')).toBeVisible();

  // 人数 60 -> 59 自动收起取消；59 -> 60 改回原参数绝不复活旧「运行中」
  await page.locator('#duel-na').fill('59');
  await expect(page.locator('[data-t="replay-multi-running"]')).toHaveCount(0);
  await page.locator('#duel-na').fill('60');
  await expect(page.locator('[data-t="replay-multi-running"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-multi-panel"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-multi-cancelled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-multi-run"]')).toBeEnabled();

  // 重跑立即可用：再次启动出现全新运行态，用户取消后可再跑并出全新统计
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(page.locator('[data-t="replay-multi-running"]')).toBeVisible();
  await page.locator('[data-t="replay-multi-cancel"]').click();
  await expect(page.locator('[data-t="replay-multi-cancelled"]')).toBeVisible();
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(page.locator('[data-t="replay-multi-panel"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-t="replay-multi-panel"]')).toContainText('有效返回 10 / 10 局');
});

test('失效科技逐项移除回焦绝不抢回用户主动移焦', async ({ page, openHash }) => {
  const a = { civ: 'Franks', age: '4', techs: FRANK12, rows: [{ uid: '569', qty: '10' }, { uid: '531', qty: '10' }] };
  await openHash(mixedLink(a, simpleMixedB), { ready: '[data-t="mix-a-invalid-tech-group"]', viewport: { width: 1280, height: 900 } });

  // 删除首项后立即主动移焦到数量输入框：任何延迟回调都不得把焦点抢回
  await page.locator('[data-t="mix-a-tech-remove-47"]').click();
  await page.evaluate(() => (document.getElementById('mix-a-qty-0') as HTMLInputElement | null)?.focus());
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('mix-a-qty-0');
  expect(JSON.parse(hashParams(page.url()).get('ma')!).techs).not.toContain('47');
});

test('单兵种等资源结果页十二档宽度双主题零溢出零数字折行且 Axe 零违规', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash('/duel?m=r&bud=1500', { ready: '#duel-res', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectMatrixClean(page, 'duel-equal');
});

test('混编多行建筑结果页十二档宽度双主题零溢出零数字折行且 Axe 零违规', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const a = {
    civ: 'Japanese',
    age: '4',
    techs: [],
    rows: [{ uid: '492', qty: '10' }],
    buildings: [{ bid: '82', pos: 'rear', garrison: [{ uid: '492', qty: '5', entry: 'enter' }] }],
  };
  const b = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '531', qty: '5' }] };
  await openHash(mixedLink(a, b), { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectMatrixClean(page, 'duel-mixed');
});
