import units from '../../data/game/units.json' with { type: 'json' };
import { expect, expectNoHorizontalOverflow, pickCiv, test } from './fixtures';

const mangudai = units.find((u) => u.id === 11)!;
const paladin = units.find((u) => u.id === 569)!;

test('单位目录总数、帮助口径折叠、兵种/文明/拼音筛选、精锐标记与会话保持（#14/#879/#196）', async ({ page, openHash }) => {
  await openHash('/units', { ready: '#ugrid .unit-row', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#ucnt')).toHaveText('共 163 个系列');

  // 帮助折叠口径（按升级系列折叠计数、近战护甲/穿刺护甲、无旧称远程护甲）
  const help = page.locator('#units .unit-help');
  await expect(help).not.toHaveAttribute('open');
  await page.locator('#units .unit-help > summary').click();
  const helpList = page.locator('#units .unit-help-list');
  await expect(helpList).toContainText('按升级系列折叠计数');
  await expect(helpList).toContainText('近战护甲');
  await expect(helpList).toContainText('穿刺护甲');
  await expect(helpList).not.toContainText('远程护甲');
  await page.locator('#units .unit-help > summary').click();

  // 兵种筛选 + 清空
  await page.locator('#urole').selectOption('cavalry');
  await expect(page.locator('#ucnt')).toHaveText('57 / 163 个系列');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#ucnt')).toHaveText('共 163 个系列');

  // 中文/拼音/首字母/俗称检索 + 精锐精确命中 + 空态重置
  for (const query of ['蒙古突骑', 'menggutuqi', 'mgtq']) {
    await page.locator('#uq').fill(query);
    const row = page.locator('#ugrid .unit-row');
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute('data-unit-id', '11');
    await expect(row.locator('.elite-mark')).toHaveText('含精锐');
  }
  await page.locator('#uq').fill('精锐蒙古突骑');
  await expect(page.locator('#ugrid .unit-row')).toHaveAttribute('data-unit-id', '561');
  await page.locator('#uq').fill('圣骑士');
  await expect(page.locator('#ugrid .unit-row')).toHaveAttribute('data-unit-id', '569');
  await expect(page.locator('.unit-zh')).toHaveText(paladin.zh);
  await page.locator('#uq').fill('tuqi');
  await expect(page.locator('#ucnt')).toHaveText('0 / 163 个系列');
  await page.locator('.unit-filter-empty button').click();
  await expect(page.locator('#ucnt')).toHaveText('共 163 个系列');

  // 选文明 Mongols -> 卡面速览不导航、名称链携带 ?civ=Mongols -> 返回目录保留筛选状态
  await pickCiv(page, '#uciv', 'Mongols');
  await expect(page.locator('#units .unit-civ-note')).toBeVisible();
  await page.locator('#uq').fill('蒙古突骑');
  const row = page.locator('#ugrid .unit-row');
  const nameLink = row.locator('.unit-name-link');
  await expect(nameLink).toHaveAttribute('href', '#/unit/11?civ=Mongols');
  await expect(row.locator('[data-stat="hp"] dd')).toHaveText(String(mangudai.hp));
  await row.locator('.unit-preview-btn').click();
  await expect(page).toHaveURL(/#\/units/);
  await expect(page.locator('#unit-preview')).toBeVisible();
  await nameLink.click();
  await expect(page).toHaveURL(/#\/unit\/11\?civ=Mongols$/);
  await expect(page.locator('#unit h1')).toContainText(mangudai.zh);
  await page.getByRole('link', { name: '单位', exact: true }).first().click();
  await expect(page.locator('#uciv')).toHaveAttribute('data-value', 'Mongols');
  await expect(page.locator('#uq')).toHaveValue('蒙古突骑');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
});

test('同名单位互链、易混淆单位辨名提示（#44）与区域单位/翼骑兵归属（#460）', async ({ page, openHash }) => {
  // 同名单位：楼船（1750 / 1948）与战车（1759 / 1962）
  for (const [id, other, note, otherNote] of [
    [1750, 1948, '达罗毗荼', '中国等 5 个文明'],
    [1759, 1962, '孟加拉', '蜀'],
  ] as const) {
    await openHash(`/unit/${id}`, { ready: '#unit h1' });
    await expect(page.locator('#unit h1 .civnote')).toHaveText(note);
    const dupLink = page.locator('#unit [data-t="rel-first"] [data-t="dup-link"]');
    await expect(dupLink).toContainText('同名单位：');
    await expect(dupLink.locator('.civnote')).toHaveText(otherNote);
    await dupLink.click();
    await expect(page).toHaveURL(new RegExp(`unit/${other}`));
  }

  // 易混淆：翼骑兵 441 <-> 波兰翼骑兵 1707
  for (const [id, other, name] of [
    [441, 1707, '波兰翼骑兵'],
    [1707, 441, '翼骑兵'],
  ] as const) {
    await openHash(`/unit/${id}`, { ready: '#unit-peers [data-t="peers-confusable"]' });
    const notice = page.locator('#unit-peers [data-t="peers-confusable"]');
    await expect(notice).toContainText(`别和 ${name}`);
    await notice.locator('[data-t="peers-confusable-link"]').click();
    await expect(page).toHaveURL(new RegExp(`unit/${other}`));
  }

  // 单位目录同时列出两个楼船且带文明小字
  await openHash('/units', { ready: '#ugrid .unit-row' });
  await page.locator('#uq').fill('楼船');
  await expect(page.locator('#ugrid .unit-row')).toHaveCount(2);
  await expect(page.locator('#ugrid .unit-row .civnote')).toHaveText(['中国等 5 个文明', '达罗毗荼']);
});

test('单位详情页头、首发版本筛选、民兵文案层级与窄屏零溢出（#190/#921/#1283）', async ({ page, openHash }) => {
  await openHash('/units', { ready: '#ugrid .unit-row', viewport: { width: 1280, height: 900 } });
  await page.locator('#udlc').selectOption({ label: '国王时代' });
  expect(await page.locator('#ugrid .unit-row').count()).toBeGreaterThan(20);
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();

  // 民兵（74）基础生命 40、基础档说明与折扣说明完整
  await openHash('/unit/74', { ready: '#unit h1' });
  await expect(page.locator('#unit h1')).toContainText('民兵');
  await expect(page.locator('#unit-core [data-stat="hp"] .ud-stat-val .num')).toHaveText('40');
  const body = await page.locator('#unit').innerText();
  expect(body).toContain('基础属性 · 未计文明加成');
  expect(body).toContain('目录造价，未计文明折扣，不含交互配置与模拟器科技改价。');

  // 390px 窄屏单位详情零溢出
  await openHash('/unit/569', { ready: '#unit h1', viewport: { width: 390, height: 844 } });
  await expectNoHorizontalOverflow(page);
});
