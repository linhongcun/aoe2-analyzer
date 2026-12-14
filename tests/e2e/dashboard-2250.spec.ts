import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const visibleCount = async (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((nodes) => nodes.filter((node) => node.getBoundingClientRect().height > 0).length);

function watchEvaluationRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (request) => {
    if (/civ_evaluation[^/]*\.json/.test(request.url())) urls.push(request.url());
  });
  return urls;
}

test('Issue 2250 陆战基线、波斯缺金依据、56 国展开与玛雅回程恢复', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const evalUrls = watchEvaluationRequests(page);
  await openHash('/dashboard', { ready: '#dash-age-windows', viewport: { width: 1280, height: 900 } });
  const feudal = page.locator('#dash-age-windows .dash-subcard').first();
  await expect(feudal.locator('.dash-mini-ranking > li').first()).toContainText('库曼');
  await expect(feudal.locator('.dash-mini-ranking > li').first()).toContainText('5.60');
  expect(
    evalUrls.some((url) => url.includes('naval') || url.includes('_none')),
    '默认陆战不得提前请求海战或缺金切片',
  ).toBe(false);

  await openHash('/dashboard?tab=nogold', { ready: '#dash-scissors tbody tr[data-en]', viewport: { width: 1280, height: 900 } });
  expect(await visibleCount(page, '#dash-scissors tbody tr[data-en]'), '帝王落差首组保留第八名并列组').toBe(9);
  await expect(page.locator('#dash-scissors tbody tr[data-en="Hindustanis"]')).toContainText('−3.70');
  await expect(page.locator('#dash-scissors tbody tr[data-en="Teutons"]')).toContainText('−3.70');
  await expect(page.locator('#dash-scissors tbody tr[data-en="Turks"]')).toContainText('第 3');
  await expect(page.locator('#dash-scissors tbody tr[data-en="Chinese"]')).toContainText('第 8');
  await expect(page.locator('#dash-scissors tbody tr[data-en="Muisca"]')).toContainText('第 8');

  await page.locator('#dash-scissors').getByRole('radio', { name: '城堡', exact: true }).click();
  await page.locator('#dash-scissors thead').getByRole('button', { name: '缺金均分', exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard\?tab=nogold&age=3&sort=noneAvg/);
  const persians = page.locator('#dash-scissors tbody tr[data-en="Persians"]');
  await expect(persians).toContainText('6.11');
  await expect(persians).toContainText('4.89');
  await expect(persians).toContainText('−1.23');
  await expect(persians).toContainText('9.4');
  await expect(persians).toContainText('弩手');
  await persians.getByRole('button', { name: '波斯查看依据' }).click();
  const persianEvidence = page.locator('#dash-scissors tr[data-evidence-for="Persians"]');
  await expect(persianEvidence).toBeVisible();
  await expect(persianEvidence).toContainText('有金 / 缺金分项');
  await expect(persianEvidence).toContainText('无免金单位 · 0.0 分');

  await page.locator('#dash-scissors .dash-expand-btn').click();
  expect(await visibleCount(page, '#dash-scissors tbody tr[data-en]')).toBe(56);
  const mayaRow = page.locator('#dash-scissors tbody tr[data-en="Mayans"]');
  await expect(mayaRow).toContainText('玛雅');
  expect(
    await page.locator('#dash-scissors tbody tr[data-en]').evaluateAll((rows) => rows.findIndex((row) => row.getAttribute('data-en') === 'Mayans') + 1),
    '玛雅应仍在第 45 行',
  ).toBe(45);

  await mayaRow.locator('a.dash-civ-link').click();
  await expect(page.locator('#detail h1')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#dash-scissors tbody tr[data-en]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-dash-civ-key="nogold:Mayans"]').first()).toBeFocused({ timeout: 10_000 });
  expect(await visibleCount(page, '#dash-scissors tbody tr[data-en]'), '后退后仍保留 56 国展开').toBe(56);
  await expect(page.locator('#dash-scissors tr[data-evidence-for="Persians"]')).toBeVisible();
  expect(hashParams(page).get('age')).toBe('3');
  expect(hashParams(page).get('sort')).toBe('noneAvg');
});

test('Issue 2250 后退自动回焦让位于用户立即移焦', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard?tab=nogold&age=3&sort=noneAvg', { ready: '#dash-scissors tbody tr[data-en]', viewport: { width: 1280, height: 900 } });
  await page.locator('#dash-scissors .dash-expand-btn').click();
  const maya = page.locator('#dash-scissors tbody tr[data-en="Mayans"] a.dash-civ-link');
  await maya.click();
  await expect(page.locator('#detail h1')).toBeVisible();
  await page.goBack();
  await page.waitForSelector('#dashboard');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(800);
  await expect(page.locator('[data-dash-civ-key="nogold:Mayans"]').first()).not.toBeFocused();
});

test('Issue 2250 键盘展开回焦、内部条件保留、新历史首组与断点焦点救援', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard', { ready: '#dash-age-windows .dash-subcard', viewport: { width: 1280, height: 900 } });
  const feudal = page.locator('#dash-age-windows .dash-subcard').first();
  const rows = feudal.locator('.dash-mini-ranking > li');
  const countRows = () => rows.evaluateAll((nodes) => nodes.filter((node) => node.getBoundingClientRect().height > 0).length);
  const firstCount = await countRows();
  expect(firstCount).toBe(8);
  const castleCard = page.locator('#dash-age-windows .dash-subcard').nth(1);
  const castleRows = castleCard.locator('.dash-mini-ranking > li');
  const castleFirstCount = await castleRows.evaluateAll((nodes) => nodes.filter((node) => node.getBoundingClientRect().height > 0).length);
  const castleExpand = castleCard.locator('.dash-expand-btn');
  await castleExpand.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(120);
  await expect(castleRows.nth(castleFirstCount).locator('a.dash-civ-link')).not.toBeFocused();
  await castleCard.locator('.dash-expand-btn').click();

  const expand = feudal.locator('.dash-expand-btn');
  await expand.focus();
  await page.keyboard.press('Enter');
  expect(await countRows()).toBe(56);
  const firstNewLink = rows.nth(firstCount).locator('a.dash-civ-link');
  await expect(firstNewLink).toBeFocused({ timeout: 10_000 });

  const evidenceButton = rows.first().locator('.dash-evidence-toggle');
  await evidenceButton.focus();
  await page.keyboard.press('Enter');
  await expect(evidenceButton).toHaveAttribute('aria-expanded', 'true');
  await expect(evidenceButton).toBeFocused();

  const collapse = feudal.locator('.dash-expand-btn');
  await collapse.focus();
  await page.keyboard.press('Enter');
  expect(await countRows()).toBe(firstCount);
  await expect(collapse).toBeFocused();
  await collapse.press('Enter');
  expect(await countRows()).toBe(56);

  await page.locator('#dash-windows-eco-cliff').getByRole('button', { name: '封建至帝王' }).click();
  await expect(page).toHaveURL(/#\/dashboard\?span=24/);
  expect(await countRows(), '改互不影响的经济分跨度时保留既有展开').toBe(56);

  await page.goto('./#/');
  await page.goto('./#/dashboard');
  await expect(page.locator('#dash-age-windows .dash-subcard').first().locator('.dash-mini-ranking > li').first()).toBeVisible({ timeout: 15_000 });
  expect(await countRows(), '全新历史条目不得继承上一入口的临时展开').toBe(firstCount);

  await openHash('/dashboard?tab=nogold', { ready: '#dash-scissors tbody tr[data-en]', viewport: { width: 1280, height: 900 } });
  await page.locator('#dash-scissors tbody tr[data-en]').first().locator('a.dash-civ-link').focus();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#dash-scissors .dash-expand-btn')).toBeFocused({ timeout: 10_000 });
  const geometry = await page.locator('#dash-scissors').evaluate((root) => {
    const top = (selector: string) => root.querySelector(selector)?.getBoundingClientRect().top ?? 0;
    return {
      heading: top('#dash-scissors-title'),
      warning: top('.dash-warning-strip'),
      kpi: top('.dash-kpi-grid'),
      sort: top('.dash-mobile-sort'),
      note: top('.dash-list-note'),
      list: top('.dash-mobile-list'),
      kpiWidths: Array.from(root.querySelectorAll('.dash-kpi-card'), (node) => node.getBoundingClientRect().width),
      iconWidth: root.querySelector('.dash-kpi-card .dash-civ-name .ico')?.getBoundingClientRect().width ?? 0,
    };
  });
  expect(geometry.heading).toBeLessThan(geometry.warning);
  expect(geometry.warning).toBeLessThan(geometry.kpi);
  expect(geometry.kpi).toBeLessThan(geometry.sort);
  expect(geometry.sort).toBeLessThan(geometry.note);
  expect(geometry.note).toBeLessThan(geometry.list);
  expect(geometry.kpiWidths.length).toBe(3);
  expect(new Set(geometry.kpiWidths.map((width) => Math.round(width))).size, '390px 缺金 KPI 卡全宽单列').toBe(1);
  expect(geometry.kpiWidths[0]).toBeGreaterThan(300);
  expect(Math.round(geometry.iconWidth), 'KPI 文明徽记约束为 24px').toBe(24);
});

test('Issue 2250 城堡海战同分依据、手机维京回程与历史条目隔离', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard?theater=naval&age=3', { ready: '#dash-naval tbody tr[data-en]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#dash-naval tbody tr[data-en="Malay"]')).toContainText('5.60');
  await expect(page.locator('#dash-naval tbody tr[data-en="Vikings"]')).toContainText('第 3');
  await expect(page.locator('#dash-naval tbody tr[data-en="Vikings"]')).toContainText('5.30');
  await expect(page.locator('#dash-naval tbody tr[data-en="Italians"]')).toContainText('第 3');
  await expect(page.locator('#dash-naval tbody tr[data-en="Italians"]')).toContainText('5.30');
  await expect(page.locator('#dash-naval tbody tr[data-en="Berbers"]')).toContainText('第 5');
  await expect(page.locator('#dash-naval tbody tr[data-en="Vikings"]')).toContainText('缺线 · 0.0 分');
  await expect(page.locator('#dash-naval tbody tr[data-en="Vikings"]')).toContainText('本时代未解锁 · 0.0 分');
  await expect(page.locator('#dash-naval')).toContainText('均分仍除以 6');

  await openHash('/dashboard?theater=naval&age=3', { ready: '#dash-naval .dash-mobile-list li[data-en]', viewport: { width: 390, height: 844 } });
  await page.reload();
  await expect(page.locator('#dash-naval .dash-mobile-list li[data-en]').first()).toBeVisible({ timeout: 15_000 });
  expect(await visibleCount(page, '#dash-naval .dash-mobile-list li[data-en]'), '窄屏海战首组为 5 国').toBe(5);
  await page.locator('#dash-naval .dash-expand-btn').click();
  expect(await visibleCount(page, '#dash-naval .dash-mobile-list li[data-en]')).toBe(56);
  const vikingsCard = page.locator('#dash-naval .dash-mobile-list li[data-en="Vikings"]');
  await expect(vikingsCard).toContainText('爆破船线 缺线 · 0.0 分');
  await expect(vikingsCard).toContainText('攻城舰船线 本时代未解锁 · 0.0 分');
  await vikingsCard.getByRole('button', { name: '维京查看依据' }).click();
  await expect(vikingsCard).toContainText('爆破船');
  await expect(vikingsCard).toContainText('缺线 · 0.0 分');
  await expect(vikingsCard).toContainText('本时代未解锁 · 0.0 分');
  await vikingsCard.locator('a.dash-civ-link').click();
  await expect(page.locator('#detail h1')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#dash-naval .dash-mobile-list li[data-en]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-dash-civ-key="naval:Vikings"]:visible')).toBeFocused({ timeout: 10_000 });
  expect(await visibleCount(page, '#dash-naval .dash-mobile-list li[data-en]')).toBe(56);
  await expect(page.locator('#dash-naval .dash-mobile-list li[data-en="Vikings"]')).toContainText('缺线 · 0.0 分');

  await page.locator('.dash-age-control').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page.locator('#dash-naval .dash-mobile-list li[data-en]').first()).toBeVisible({ timeout: 15_000 });
  expect(await visibleCount(page, '#dash-naval .dash-mobile-list li[data-en]'), '帝王新历史条目折回首组').toBe(5);
  await page.goBack();
  await expect(page.locator('#dash-naval .dash-mobile-list li[data-en]').first()).toBeVisible({ timeout: 15_000 });
  expect(await visibleCount(page, '#dash-naval .dash-mobile-list li[data-en]'), '后退回城堡海战恢复 56 国').toBe(56);
  await expect(page.locator('#dash-naval .dash-mobile-list li[data-en="Vikings"]')).toContainText('爆破船');
  await expectNoHorizontalOverflow(page);
});

test('Issue 2250 缺金排序与时代切换的新条目折叠且后退完整恢复', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard?tab=nogold&age=3&sort=noneAvg', {
    ready: '#dash-scissors .dash-mobile-list li[data-en]',
    viewport: { width: 390, height: 844 },
  });
  await page.locator('#dash-scissors .dash-expand-btn').click();
  expect(await visibleCount(page, '#dash-scissors .dash-mobile-list li[data-en]')).toBe(56);
  const persians = page.locator('#dash-scissors .dash-mobile-list li[data-en="Persians"]');
  await persians.getByRole('button', { name: '波斯查看依据' }).click();
  await expect(page.locator('#nogold-Persians-evidence-mobile')).toBeVisible();

  await page.locator('.dash-mobile-sort').getByRole('button', { name: '落差升序', exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard\?tab=nogold&age=3/);
  await expect(page.locator('#dash-scissors .dash-mobile-list li[data-en]').first()).toBeVisible({ timeout: 15_000 });
  expect(await visibleCount(page, '#dash-scissors .dash-mobile-list li[data-en]'), '切排序新条目折回首组').toBeLessThan(56);
  await page.goBack();
  await expect(page.locator('#dash-scissors .dash-mobile-list li[data-en]').first()).toBeVisible({ timeout: 15_000 });
  expect(await visibleCount(page, '#dash-scissors .dash-mobile-list li[data-en]'), '后退恢复排序前 56 国').toBe(56);
  await expect(page.locator('#nogold-Persians-evidence-mobile')).toBeVisible();

  await page.locator('#dash-scissors').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page.locator('#dash-scissors .dash-mobile-list li[data-en]').first()).toBeVisible({ timeout: 15_000 });
  expect(await visibleCount(page, '#dash-scissors .dash-mobile-list li[data-en]'), '切时代新条目折回首组').toBeLessThan(56);
  await page.goBack();
  await expect(page.locator('#dash-scissors .dash-mobile-list li[data-en]').first()).toBeVisible({ timeout: 15_000 });
  expect(await visibleCount(page, '#dash-scissors .dash-mobile-list li[data-en]'), '后退恢复时代切换前 56 国').toBe(56);
  await expect(page.locator('#nogold-Persians-evidence-mobile')).toBeVisible();
  expect(hashParams(page).get('age')).toBe('3');
  expect(hashParams(page).get('sort')).toBe('noneAvg');
});

test('Issue 2250 满科独立线并列、分批明细、鞑靼回程与提前解锁筛空重置', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard?tab=ceilings&dc=naval', { ready: '#thresholds-dominance .ceil-civ-card', viewport: { width: 1280, height: 900 } });
  expect(await visibleCount(page, '#thresholds-dominance .ceil-civ-card'), '帝王海军首组保留 6–13 名并列').toBe(13);
  await expect(page.locator('#thresholds-dominance .ceil-subhead').first()).toContainText('当前 23 国上榜');
  await expect(page.locator('#thresholds-dominance .ceil-subhead.detail')).toContainText('全量 129 项 · 命中 129 项 · 按线合并 66 项 · 已显示 20 项');
  expect(await visibleCount(page, '#thresholds-dominance .ceil-dom-row')).toBe(20);
  await page.getByRole('button', { name: /显示更多（剩余 46 项）/ }).click();
  expect(await visibleCount(page, '#thresholds-dominance .ceil-dom-row')).toBe(40);

  await page.locator('#thresholds-dominance .ceil-civ-card').filter({ hasText: '维京' }).first().getByRole('button').click();
  await expect(page.locator('#thresholds-dominance .ceil-subhead.detail')).toContainText('命中 17 项 · 按线合并 9 项 · 已显示 9 项');
  await page.getByRole('button', { name: '清除文明筛选' }).click();
  await expect(page.locator('#thresholds-dominance .ceil-subhead.detail')).toContainText('命中 129 项');
  await page.locator('#thresholds-dominance select.ceil-select').selectOption('spd');
  await expect(page).toHaveURL(/metric=spd/);
  await page.locator('#thresholds-dominance').getByRole('button', { name: /建筑/ }).click();
  await expect(page).toHaveURL(/#\/dashboard\?tab=ceilings&dc=building/);
  expect(hashParams(page).get('metric'), '切到不适用类别时清除旧指标').toBeNull();
  await page.locator('#thresholds-dominance').getByRole('button', { name: '海军单位', exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard\?tab=ceilings&dc=naval/);
  expect(await visibleCount(page, '#thresholds-dominance .ceil-dom-row'), '回到海军筛选时恢复已加载批数').toBe(40);

  const trebuchet = page.locator('#thresholds-range .ceil-range-row').filter({ hasText: '巨型投石机' }).first();
  await expect(trebuchet).toContainText('19');
  await expect(trebuchet).toContainText('常见射程 17 · 白板射程 16');
  const sim = trebuchet.getByRole('link', { name: /满科模拟/ }).first();
  await expect(sim).toHaveAttribute('href', '#/unit/331/Tatars/4/47,377,688?tab=sim');
  await sim.click();
  await expect(page).toHaveURL(/#\/unit\/331\/Tatars\/4\/47,377,688\?tab=sim/);
  await page.goBack();
  await expect(page.locator('#thresholds-range .ceil-range-row').first()).toBeVisible({ timeout: 15_000 });
  expect(await visibleCount(page, '#thresholds-dominance .ceil-dom-row'), '回程保留已加载的 40 条明细').toBe(40);
  await expect(
    page
      .locator('#thresholds-range .ceil-range-row')
      .filter({ hasText: '巨型投石机' })
      .getByRole('link', { name: /满科模拟/ })
      .first(),
  ).toBeFocused({
    timeout: 10_000,
  });
  await expect(page.locator('#thresholds-dominance .ceil-subhead').first()).toContainText('当前 23 国上榜');

  await openHash('/dashboard?tab=early&age=1&kind=building', { ready: '#thresholds-early', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#thresholds-early .ceil-list-note')).toContainText('命中 0 / 31 项');
  expect(await visibleCount(page, '#thresholds-early .ceil-early-card')).toBe(0);
  await expect(page.locator('#thresholds-early .ceil-empty')).toContainText('当前筛选暂无提前解锁条目');
  await page.getByRole('button', { name: '重置筛选' }).click();
  await expect(page.locator('#thresholds-early .ceil-list-note')).toContainText('命中 31 / 31 项');
  await expect(page.locator('#thresholds-early [role="radiogroup"][aria-label="解锁时代"] [data-value="all"]')).toBeFocused({ timeout: 10_000 });
});

test('Issue 2250 实战冷知识 PK 回程、团队筛选清空与回本边界', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard?tab=combat', { ready: '#dash-combat-breakpoints [data-breakpoint-id]', viewport: { width: 1280, height: 900 } });
  const knight = page.locator('[data-breakpoint-id="knight-forge"]');
  await expect(knight).toContainText('全命中所需次数（100% 命中）');
  await expect(knight).toContainText('13 击');
  await expect(knight).toContainText('12 击');
  await expect(knight).toContainText('计入命中率的期望出手（对齐 PK 结果表）');
  const beforePk = knight.getByRole('link', { name: '变化前 PK' });
  await expect(beforePk).toHaveAttribute('href', '#/duel?a=38.Huns.3.&b=38.Persians.3.&m=1');
  await beforePk.click();
  await expect(page.locator('main h1')).toContainText('单位 PK');
  await page.goBack();
  await expect(knight).toBeVisible({ timeout: 15_000 });
  await expect(knight.getByRole('link', { name: '变化前 PK' })).toBeFocused({ timeout: 10_000 });
  await expect(page.locator('#dashboard')).toContainText('单挑次数不能直接推演成群胜负');
  await expect(page.getByRole('link', { name: '阵容推荐（需另选文明）' }).first()).toHaveAttribute('href', '#/formations');

  const team = page.locator('#dash-combat-team-bonuses');
  await expect(team.locator('.combat-team-summary')).toContainText('命中 54 / 54 条 · 已显示 12 条');
  await team.getByPlaceholder('例如：视野、波斯、水图').fill('不存在文明');
  await expect(team.locator('.combat-empty-card')).toContainText('未找到匹配「不存在文明」的 1v1 本方团队加成', { timeout: 10_000 });
  expect(await visibleCount(page, '#dash-combat-team-bonuses .combat-team-card')).toBe(0);
  await team.getByRole('button', { name: '清除筛选' }).click();
  await expect(team.locator('.combat-team-summary')).toContainText('命中 54 / 54 条 · 已显示 12 条');
  await team.getByLabel(/只看水图/).check();
  await expect(team.locator('.combat-team-summary')).toContainText('命中 5 / 54 条');
  await team.getByLabel(/只看水图/).uncheck();
  await team.getByLabel(/只看有时代限制/).check();
  await expect(team.locator('.combat-team-summary')).toContainText('命中 3 / 54 条');
  await team.getByLabel(/只看有时代限制/).uncheck();
  const search = team.getByPlaceholder('例如：视野、波斯、水图');
  await search.focus();
  await search.dispatchEvent('compositionstart');
  await search.pressSequentially('shi', { delay: 20 });
  expect(hashParams(page).get('q'), '输入法组字期间不得写入半个词').toBeNull();
  await search.dispatchEvent('compositionend');
  await expect(page).toHaveURL(/q=shi/, { timeout: 10_000 });

  await openHash('/dashboard?tab=economy', { ready: '#dash-econ-payoff', viewport: { width: 1280, height: 900 } });
  const payoff = page.locator('#dash-econ-payoff');
  await expect(payoff).toContainText('免费获得 1');
  await expect(payoff).toContainText('可算回本 42');
  await expect(payoff).toContainText('收益未算全 13');
  await expect(payoff).toContainText('不能研究 0');
  await expect(payoff).toContainText('越南');
  await expect(payoff).toContainText('139.95 秒');
  await payoff.getByRole('button', { name: '回本最慢', exact: true }).click();
  await expect(payoff).toContainText('33 文明 并列常规基线');
  await expect(payoff).toContainText('264.39 秒');
  await expect(payoff).toContainText('收益未算全');
});

test('Issue 2250 经济分全榜末行波希米亚回程恢复', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard?tab=nogold', { ready: '#dash-nogold-eco tbody tr[data-en]', viewport: { width: 1280, height: 900 } });
  await page.locator('#dash-nogold-eco .dash-expand-btn').click();
  expect(await visibleCount(page, '#dash-nogold-eco tbody tr[data-en]')).toBe(56);
  const lastRow = page.locator('#dash-nogold-eco tbody tr[data-en]').last();
  await expect(lastRow).toContainText('波希米亚');
  await lastRow.locator('a.dash-civ-link').click();
  await expect(page.locator('#detail h1')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#dash-nogold-eco tbody tr[data-en]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-dash-civ-key="nogold-eco-all:Bohemians"]').first()).toBeFocused({ timeout: 10_000 });
  expect(await visibleCount(page, '#dash-nogold-eco tbody tr[data-en]')).toBe(56);
});

test('Issue 2250 分享无哈希链接、刷新复现、非法参数一次清洗与剪贴板失败手选', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/dashboard?tab=nogold&age=3&sort=noneAvg', { ready: '#dash-scissors tbody tr[data-en]', viewport: { width: 1280, height: 900 } });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: '复制当前链接' }).click();
  await expect(page.locator('.dash-copy-status')).toContainText('已复制链接，打开后按设备显示首组。');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('/dashboard/?tab=nogold&age=3&sort=noneAvg');
  expect(copied).not.toContain('#');
  await page.goto(copied);
  await expect(page.locator('#dash-scissors tbody tr[data-en]').first()).toBeVisible({ timeout: 15_000 });
  expect(hashParams(page).get('tab')).toBe('nogold');
  expect(hashParams(page).get('age')).toBe('3');
  expect(hashParams(page).get('sort')).toBe('noneAvg');
  await expect(page.locator('#dash-scissors tbody tr[data-en="Persians"]')).toContainText('−1.23');
  await page.reload();
  await expect(page.locator('#dash-scissors tbody tr[data-en="Persians"]')).toContainText('−1.23');

  await page.goto('./#/');
  await page.goto('./#/dashboard?tab=nogold&age=3&age=4&sort=bogus&theater=naval');
  await expect(page.locator('.dash-fallback-banner')).toContainText('链接里有无效或冲突的条件，已忽略。当前查看「后期缺金榜」。');
  await expect(page).toHaveURL(/#\/dashboard\?tab=nogold$/);
  await page.getByRole('button', { name: '关闭提示' }).click();
  await expect(page.getByRole('tab', { name: '后期缺金榜' })).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/#\/$/);

  await openHash('/dashboard', { ready: '#dash-age-windows', viewport: { width: 1280, height: 900 } });
  await page.evaluate(() => {
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('clipboard denied')) } });
  });
  await page.getByRole('button', { name: '复制当前链接' }).click();
  await expect(page.locator('.dash-copy-status')).toContainText('自动复制失败，请手动复制下方完整链接。');
  const manual = page.locator('.dash-copy-fallback textarea');
  await expect(manual).toBeFocused();
  expect(await manual.evaluate((node) => (node as HTMLTextAreaElement).selectionStart)).toBe(0);
  expect(await manual.evaluate((node) => (node as HTMLTextAreaElement).selectionEnd)).toBe((await manual.inputValue()).length);
});

test('Issue 2250 900px 中宽表格读数置于条形上方且经济分全榜显式四列', async ({ page, openHash }) => {
  await openHash('/dashboard?tab=nogold', { ready: '#dash-scissors tbody tr[data-en]', viewport: { width: 900, height: 900 }, waitFonts: true });

  const positions = await page
    .locator('#dash-scissors tbody tr[data-en] .dash-score-visual')
    .first()
    .evaluate((visual) => {
      const track = visual.querySelector('.dash-score-track')!.getBoundingClientRect();
      const num = visual.querySelector('.num')!.getBoundingClientRect();
      return { numBottom: num.bottom, trackTop: track.top };
    });
  expect(positions.numBottom, '900px 表格数值应位于条形上方').toBeLessThanOrEqual(positions.trackTop + 2);
  await expect(page.locator('#dash-nogold-eco thead th:visible')).toHaveText(['排名', '文明', '两期经济分', '经济轴差值']);
  await expectNoHorizontalOverflow(page, '900px 缺金榜零横溢');
  await expectNoWrappedNums(page, '#dashboard', '900px 数字不应折行');
});

test.describe('Issue 2250 构建态懒加载、数据完整性与迟到响应', () => {
  test.use({ allowConsoleErrors: true });

  test('帝王陆战缺波斯记录时偏科分区同报数据不完整且重试恢复', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    let corruptPersians = true;
    await page.route(/civ_evaluation-[^/]*\.json(?:\?.*)?$/, async (route) => {
      if (!corruptPersians) return route.continue();
      const response = await route.fetch();
      const json = await response.json();
      delete json.civs.Persians;
      return route.fulfill({ response, json });
    });
    await openHash('/dashboard', { ready: '#dash-age-windows [role="alert"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#dash-age-windows [role="alert"]').first()).toContainText('波斯的数据不完整');
    await expect(page.locator('#dash-polarization [role="alert"]')).toContainText('波斯的数据不完整');
    await expect(page.locator('#dash-polarization [role="alert"]')).not.toContainText('读取失败');
    corruptPersians = false;
    await page.locator('#dash-polarization').getByRole('button', { name: '重新加载' }).click();
    await expect(page.locator('#dash-age-windows')).toContainText('已显示 8 / 56 国', { timeout: 15_000 });
    await expect(page.locator('#dash-polarization')).toContainText('已显示 8 / 56 国', { timeout: 15_000 });
    await page.unroute(/civ_evaluation-[^/]*\.json(?:\?.*)?$/);
  });

  test('删维京记录与单侧 503 均阻断且不补零，原地重试恢复焦点', async ({ page, openHash }) => {
    test.setTimeout(140_000);
    let corruptVikings = true;
    await page.route(/civ_evaluation_naval_a3-[^/]*\.json(?:\?.*)?$/, async (route) => {
      if (!corruptVikings) return route.continue();
      const response = await route.fetch();
      const json = await response.json();
      delete json.civs.Vikings;
      return route.fulfill({ response, json });
    });
    await openHash('/dashboard?theater=naval&age=3', { ready: '#dash-naval', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#dash-naval [role="alert"]')).toContainText('城堡海战 · 维京的数据不完整', { timeout: 15_000 });
    expect(await visibleCount(page, '#dash-naval tbody tr[data-en]')).toBe(0);
    await expect(page.locator('#dash-naval')).not.toContainText('55 国');
    corruptVikings = false;
    await page.locator('#dash-naval').getByRole('button', { name: '重新加载' }).click();
    await expect(page.locator('#dash-naval tbody tr[data-en="Vikings"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#dash-naval-title')).toBeFocused({ timeout: 10_000 });
    await page.unroute(/civ_evaluation_naval_a3-[^/]*\.json(?:\?.*)?$/);

    let failNone = true;
    await page.route(/civ_evaluation_a3_none-[^/]*\.json(?:\?.*)?$/, async (route) => {
      if (failNone) return route.fulfill({ status: 503, contentType: 'text/plain', body: 'unavailable' });
      return route.continue();
    });
    await openHash('/dashboard?tab=nogold&age=3&sort=noneAvg', { ready: '#dash-scissors', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#dash-scissors [role="alert"]')).toContainText('读取失败', { timeout: 15_000 });
    expect(await visibleCount(page, '#dash-scissors tbody tr[data-en]')).toBe(0);
    failNone = false;
    await page.locator('#dash-scissors').getByRole('button', { name: '重新加载' }).click();
    await expect(page.locator('#dash-scissors tbody tr[data-en="Persians"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#dash-scissors-title')).toBeFocused({ timeout: 10_000 });
  });

  test('封建单侧失败保留可用分区，重试期间用户移焦不抢回标题', async ({ page, openHash }) => {
    test.setTimeout(140_000);
    let corruptA2 = true;
    await page.route(/civ_evaluation_a2_full-[^/]*\.json(?:\?.*)?$/, async (route) => {
      if (!corruptA2) return route.continue();
      const response = await route.fetch();
      const json = await response.json();
      delete json.civs.Vikings;
      return route.fulfill({ response, json });
    });
    await openHash('/dashboard', { ready: '#dash-age-windows', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#dash-age-windows [role="alert"]')).toContainText('维京的数据不完整', { timeout: 15_000 });
    await expect(page.locator('#dash-windows-eco-cliff tbody tr[data-en]').first()).toBeVisible({ timeout: 15_000 });
    expect(await visibleCount(page, '#dash-windows-eco-cliff tbody tr[data-en]'), '城堡至帝王经济分首组保留并列 6 国').toBe(6);
    await expect(page.locator('#dash-polarization .dash-subcard').first()).toBeVisible();
    corruptA2 = false;
    await page.unroute(/civ_evaluation_a2_full-[^/]*\.json(?:\?.*)?$/);

    let holdRetry: import('@playwright/test').Route | null = null;
    let failNone = true;
    await page.route(/civ_evaluation_a3_none-[^/]*\.json(?:\?.*)?$/, async (route) => {
      if (failNone) return route.fulfill({ status: 503, contentType: 'text/plain', body: 'unavailable' });
      if (holdRetry === null) {
        holdRetry = route;
        return;
      }
      return route.continue();
    });
    await openHash('/dashboard?tab=nogold&age=3', { ready: '#dash-scissors', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#dash-scissors [role="alert"]')).toContainText('读取失败', { timeout: 15_000 });
    failNone = false;
    await page.locator('#dash-scissors').getByRole('button', { name: '重新加载' }).click();
    await page.keyboard.press('Tab');
    const pending = holdRetry as import('@playwright/test').Route | null;
    expect(pending, '重试应只重新请求失败的缺金切片').not.toBeNull();
    holdRetry = null;
    await pending!.continue();
    await expect(page.locator('#dash-scissors tbody tr[data-en]').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#dash-scissors-title')).not.toBeFocused();
    await page.unroute(/civ_evaluation_a3_none-[^/]*\.json(?:\?.*)?$/);
  });

  test('删波斯远程必要分项报错，快速切换丢弃迟到旧时代响应', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    await page.route(/civ_evaluation_a3_full-[^/]*\.json(?:\?.*)?$/, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      delete json.civs.Persians.axes.ranged;
      await route.fulfill({ response, json });
    });
    await openHash('/dashboard?tab=nogold&age=3', { ready: '#dash-scissors', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#dash-scissors [role="alert"]')).toContainText('波斯的数据不完整', { timeout: 15_000 });
    expect(await visibleCount(page, '#dash-scissors tbody tr[data-en]')).toBe(0);
    await expect(page.locator('#dash-scissors')).not.toContainText('55 国');
    await page.unroute(/civ_evaluation_a3_full-[^/]*\.json(?:\?.*)?$/);

    const held: import('@playwright/test').Route[] = [];
    await page.route(/civ_evaluation_naval_a3-[^/]*\.json(?:\?.*)?$/, (route) => {
      held.push(route);
    });
    await openHash('/dashboard?theater=naval&age=3', { ready: '#dash-naval', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#dash-naval .dash-skeleton')).toBeVisible();
    await page.getByRole('radio', { name: '帝王', exact: true }).click();
    await expect(page.locator('#dash-naval')).toContainText('帝王海战 · 固定有金', { timeout: 15_000 });
    await expect(page.locator('#dash-naval tbody tr[data-en="Berbers"]')).toContainText('8.72', { timeout: 15_000 });
    expect(held.length).toBeGreaterThan(0);
    await held[0]!.continue();
    await page.waitForTimeout(500);
    await expect(page.locator('#dash-naval')).toContainText('帝王海战 · 固定有金');
    await expect(page.locator('#dash-naval tbody tr[data-en]').first()).toContainText('柏柏尔');
  });
});

test('Issue 2250 双宽双主题 Axe、role=status 结构、44px 目标与零折行横溢', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const width of [1280, 390, 360] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/dashboard', {
        ready: '#dash-age-windows .dash-mini-ranking li',
        viewport: { width, height: width === 360 ? 800 : 900 },
        theme,
        waitFonts: true,
      });
      await expectAxeClean(page, {
        include: '#dashboard',
        tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        label: `#dashboard axe ${width} ${theme}`,
      });
      expect(await page.locator('#dashboard ul[role="status"], #dashboard ol[role="status"]').count()).toBe(0);
      await expectNoHorizontalOverflow(page, `#dashboard ${width} ${theme} 零横溢`);
      await expectNoWrappedNums(page, '#dashboard', `#dashboard ${width} ${theme} 数字不折行`);
    }
  }

  await openHash('/dashboard?theater=naval&age=3', {
    ready: '#dash-naval .dash-mobile-list li[data-en]',
    viewport: { width: 390, height: 844 },
    theme: 'light',
  });
  const badTargets = await page
    .locator('#dashboard button:visible, #dashboard a:visible, #dashboard select:visible, #dashboard input:visible, #dashboard textarea:visible')
    .evaluateAll((els) =>
      els.flatMap((el) => {
        const label = el instanceof HTMLInputElement && el.type === 'checkbox' ? (el.closest('label') ?? el) : el;
        const rect = label.getBoundingClientRect();
        return rect.width >= 44 && rect.height >= 44
          ? []
          : [
              {
                text: (el.textContent ?? el.getAttribute('aria-label') ?? el.getAttribute('value') ?? '').trim().slice(0, 60),
                width: rect.width,
                height: rect.height,
                tag: el.tagName,
              },
            ];
      }),
    );
  expect(badTargets, '窄屏全部可交互控件或标签不小于 44×44').toEqual([]);
});
