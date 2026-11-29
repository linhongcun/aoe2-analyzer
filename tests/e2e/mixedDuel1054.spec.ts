import { expect, test, type Page } from '@playwright/test';

async function enter(page: Page) {
  await page.goto('./#/duel?m=n&a=359.Japanese.4..&b=567.Japanese.4..&na=20&nb=10');
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible();
  await expect(page.locator('[data-t="duel-contact-boundary"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
}
function query(url: string) {
  return new URLSearchParams(url.split('?')[1]);
}
async function replace(page: Page, modify: (q: URLSearchParams) => void) {
  const q = query(page.url());
  modify(q);
  await page.goto('./#/duel?' + q);
}
async function add(page: Page, uid: number, name: string) {
  await page.locator('#mix-a-add').click();
  await expect(page.locator('#mix-a-unit-1')).toBeFocused();
  await page.locator('#mix-a-unit-1').click();
  const picker = page.getByRole('dialog', { name: 'A 方第 2 行单位', exact: true });
  await picker.getByRole('combobox').fill(name);
  await picker.locator(`[data-unit="${uid}"]`).click();
}

test('#1054 编辑、行序、计算、结果失效、完整链接恢复和模式确认', async ({ page, context }) => {
  await enter(page);
  await add(page, 567, 'Champion');
  await page.locator('#mix-a-qty-1').fill('15');
  await expect(page.getByTestId('mix-a-row-0')).toContainText('57.1%');
  await expect(page.getByTestId('mix-a-row-1')).toContainText('42.9%');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await expect(page.locator('[data-t="duel-contact-boundary"]')).toHaveCount(0);
  await expect(page.getByTestId('mixed-result')).toContainText('本场接触面与接敌摘要');
  await expect(page.getByTestId('mixed-result').getByRole('table')).toHaveCount(2);
  await expect(page.getByTestId('mixed-result')).toContainText('本方合计');
  await expect(page.getByRole('heading', { name: /方在此规则下获胜|双方同刻全部阵亡|达到模拟时限/ })).toBeFocused();
  await page.locator('#mix-a-qty-1').fill('14');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(page.getByText('配置已变化，请重新计算。', { exact: true })).toBeVisible();
  const shared = page.url();
  const tab = await context.newPage();
  await tab.goto(shared);
  await expect(tab.locator('#mix-a-qty-1')).toHaveValue('14');
  await expect(tab.getByTestId('mixed-result')).toBeVisible();
  expect(JSON.parse(query(tab.url()).get('ma')!).rows.map((r: { uid: string }) => r.uid)).toEqual(['359', '567']);
  await tab.reload();
  await expect(tab.locator('#mix-a-qty-1')).toHaveValue('14');
  await tab.close();
  await page.getByRole('button', { name: 'A 方第 2 行上移', exact: true }).click();
  await expect(page.getByRole('button', { name: 'A 方第 1 行下移', exact: true })).toBeFocused();
  expect(JSON.parse(query(page.url()).get('ma')!).rows[0].uid).toBe('567');
  await page.getByRole('radio', { name: 'N vs M', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: '切回单兵种？' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: '取消，继续混编' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'N vs M', exact: true })).toBeFocused();
  await page.getByRole('radio', { name: 'N vs M', exact: true }).click();
  await confirm.getByRole('button', { name: '确认，仅保留各第一行' }).click();
  await expect(page.getByTestId('mixed-duel')).toHaveCount(0);
  expect(query(page.url()).get('a')?.split('.')[0]).toBe('567');
  expect(query(page.url()).get('na')).toBe('14');
  await page.goBack();
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('14');
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await page.goForward();
  await expect(page.getByTestId('mixed-duel')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('14');
  await expect(page.getByTestId('mixed-result')).toBeVisible();
});

test('#1054 字段错误保留原值，三行上限与超额坏行可修正', async ({ page }) => {
  await enter(page);
  for (const qty of ['', '1.5', '-2', '201']) {
    await page.locator('#mix-a-qty-0').fill(qty);
    await expect(page.locator('#mix-a-qty-0')).toHaveValue(qty);
    await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
    await expect(page.locator('#mix-a-qty-0')).toHaveAttribute('aria-invalid', 'true');
  }
  await page.locator('#mix-a-qty-0').fill('20');
  await replace(page, (q) => {
    const a = JSON.parse(q.get('ma')!);
    a.rows = [
      { uid: '359', qty: '20' },
      { uid: '567', qty: '1' },
      { uid: '542', qty: '1' },
      { uid: '9999999', qty: '1' },
    ];
    q.set('ma', JSON.stringify(a));
  });
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(4);
  await expect(page.locator('#mix-a-add')).toBeDisabled();
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '删除A 方第 4 行', exact: true }).click();
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(3);
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '删除A 方第 3 行', exact: true }).click();
  await page.getByRole('button', { name: '删除A 方第 2 行', exact: true }).click();
  await page.getByRole('button', { name: '删除A 方第 1 行', exact: true }).click();
  await expect(page.locator('#mix-a-add')).toBeFocused();
  await page.getByRole('radio', { name: 'N vs M', exact: true }).click();
  await expect(page.getByText('无法恢复单兵种：空军队没有可保留的第一行，请先添加单位。')).toBeVisible();
});

test('#1054 损坏模式及JSON不会触发旧canonical，数据版本需显式确认', async ({ page }) => {
  await enter(page);
  const valid = query(page.url());
  for (const mode of ['n', 'Mix', 'missing', 'duplicate']) {
    const q = new URLSearchParams(valid);
    q.delete('m');
    if (mode === 'duplicate') {
      q.append('m', 'n');
      q.append('m', 'mix');
    } else if (mode !== 'missing') q.set('m', mode);
    await page.goto('./#/duel?' + q);
    await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
    expect(query(page.url()).toString()).toBe(q.toString());
    await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
  }
  const broken = new URLSearchParams(valid);
  broken.set('ma', '{');
  await page.goto('./#/duel?' + broken);
  await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
  await page.getByRole('button', { name: '重新配置双方（清空损坏方案）' }).click();
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(0);
  const old = new URLSearchParams(valid);
  old.set('data', 'old-fixed-data');
  await page.goto('./#/duel?' + old);
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '确认使用当前数据重新校验' }).click();
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  expect(query(page.url()).get('data')).not.toBe('old-fixed-data');
});

test('#1054 窄屏编辑与逐行战果不溢出，数字和单位不折行', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await enter(page);
  await add(page, 567, 'Champion');
  await page.locator('#mix-a-qty-1').fill('15');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const side of ['A', 'B']) {
    const table = page.getByRole('table', { name: `${side} 方逐兵种损失及合计` });
    await expect(table).toBeVisible();
    await expect(table.locator('caption')).toHaveCSS('position', 'absolute');
    await expect(table.locator('caption')).toHaveCSS('width', '1px');
    await expect(table.locator('caption')).toHaveCSS('height', '1px');
  }
  const broken = await page
    .locator('.mixed-duel .num.nw')
    .evaluateAll((els) => els.filter((el) => getComputedStyle(el).whiteSpace !== 'nowrap').map((el) => el.textContent));
  expect(broken).toEqual([]);
  const controls = await page
    .locator('.mixed-duel button:visible, .mixed-duel summary:visible, .mixed-duel input:not([type="checkbox"]):visible')
    .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43).map((el) => el.textContent));
  expect(controls).toEqual([]);
});

test('#1054 未计算及合法修改均可分享，复制失败提供完整可选链接，非法摘要不误导', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await enter(page);
  const copy = page.getByTestId('mix-share');
  await expect(copy).toBeEnabled();
  await copy.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  const row = page.getByTestId('mix-a-row-0');
  await row.getByText('生效属性与未计入效果', { exact: true }).click();
  const attacks = row.locator('dl[aria-label="实际攻击类别（含附加攻击）"]');
  await expect(attacks).toContainText('骑兵');
  await expect(attacks).toContainText('32');
  await expect(row.locator('dl[aria-label="实际护甲类别"]')).toContainText('步兵');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await page.locator('#mix-a-qty-0').fill('21');
  await expect(copy).toBeEnabled();
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: () => Promise.reject(new Error('denied')) }));
  await copy.click();
  const fallback = page.getByRole('textbox', { name: '完整混编配置链接（可选择复制）' });
  await expect(fallback).toHaveValue(page.url());
  await fallback.focus();
  expect(await fallback.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart)).toBe((await fallback.inputValue()).length);
  for (const rows of [
    [{ uid: '9999999', qty: '20' }],
    [{ uid: '359', qty: '201' }],
    [
      { uid: '359', qty: '20' },
      { uid: '359', qty: '1' },
    ],
    [{ uid: '359', qty: '20' }],
  ]) {
    await replace(page, (q) => {
      const a = JSON.parse(q.get('ma')!);
      a.rows = rows;
      if (rows.length === 1 && rows[0]!.qty === '20' && rows[0]!.uid === '359') a.age = '1';
      q.set('ma', JSON.stringify(a));
    });
    await expect(page.getByTestId('mix-share')).toBeDisabled();
    await expect(page.locator('.side-a .mix-side-head')).toContainText('数量待修正');
    await expect(page.getByTestId('mix-a-row-0').locator('.mix-ratio')).toContainText('—');
  }
});

test('#1054 分享反馈使用status，同标签坏模式和JSON不保留旧确认', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await enter(page);
  const valid = page.url();
  const notice = page.getByText('混编配置链接已复制；按当前数据打开将自动计算。', { exact: true });
  for (const field of ['m', 'ma']) {
    await page.goto(valid);
    await page.getByTestId('mix-share').click();
    await expect(notice).toHaveAttribute('role', 'status');
    await expect(notice).toHaveClass('mix-info');
    const bad = new URL(valid);
    const q = query(valid);
    q.set(field, field === 'm' ? 'broken' : '{');
    bad.hash = '/duel?' + q;
    await page.evaluate((url) => {
      location.href = url;
    }, bad.href);
    await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
    await expect(notice).toHaveCount(0);
    await expect(page.getByTestId('mix-share')).toBeDisabled();
    await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
    expect(page.url()).toBe(bad.href);
  }
});

test('#1054 导航后的旧剪贴板成功或失败回调不能回写提示或链接', async ({ page }) => {
  await enter(page);
  const valid = page.url();
  await page.evaluate(() =>
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: () =>
        new Promise<void>((resolve, reject) => {
          (window as unknown as { finishCopy: (fail: boolean) => void }).finishCopy = (fail) => (fail ? reject(new Error('denied')) : resolve());
        }),
    }),
  );
  for (const returnToValid of [false, true]) {
    for (const fail of [false, true]) {
      await page.goto(valid);
      await expect(page.getByTestId('mix-share')).toBeEnabled();
      await page.getByTestId('mix-share').click();
      await replace(page, (q) => q.set('ma', '{'));
      await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
      if (returnToValid) {
        await page.goto(valid);
        await expect(page.getByTestId('mix-share')).toBeEnabled();
      }
      await page.evaluate((failed) => (window as unknown as { finishCopy: (fail: boolean) => void }).finishCopy(failed), fail);
      await expect(page.getByText('混编配置链接已复制；按当前数据打开将自动计算。', { exact: true })).toHaveCount(0);
      await expect(page.getByText('复制失败，请选择下方完整链接后手动复制。', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('textbox', { name: '完整混编配置链接（可选择复制）' })).toHaveCount(0);
    }
  }
});

test('#1054 资料失败保留严格链接，局部重试恢复后不复活旧战果', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  const before = page.url();
  let hits = 0;
  const trees = (url: URL) => /\/assets\/trees-[^/]+\.js$/.test(url.pathname) || url.pathname.endsWith('/data/game/trees.json');
  await page.route(trees, (route) => {
    hits++;
    return route.abort();
  });
  await page.reload();
  await expect(page.getByText('资料加载失败，链接与输入均保留。')).toBeVisible();
  expect(hits).toBeGreaterThan(0);
  expect(page.url()).toBe(before);
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
  await page.unroute(trees);
  await page.getByRole('button', { name: '重试资料', exact: true }).click();
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  expect(page.url()).toBe(before);
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('20');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
});

test('旧混编规则同版本显式重算、键盘聚焦结果，复制新链接完整复算', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.addInitScript(() => localStorage.setItem('aoe2-theme', 'dark'));
  await enter(page);
  const original = query(page.url());
  await replace(page, (q) => q.set('rule', 'queue-v1'));
  const legacy = page.getByRole('region', { name: '旧混编规则已停用' });
  await expect(legacy).toBeVisible();
  await expect(legacy).not.toContainText('也会使用当前游戏数据');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
  await expect(page.getByTestId('mix-share')).toBeDisabled();
  await expect(page.getByText('按新规则计算后，结果会显示在这里。', { exact: true })).toBeVisible();
  const upgrade = legacy.getByRole('button', { name: '按新规则载入并计算' });
  expect((await upgrade.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const rule = page.locator('.mix-rules summary');
  await rule.press('Enter');
  await expect(page.locator('.mix-rules details')).toHaveAttribute('open', '');
  await upgrade.press('Enter');
  const result = page.getByTestId('mixed-result');
  await expect(result.getByRole('heading', { level: 2 })).toBeFocused();
  await expect(legacy).toHaveCount(0);
  for (const field of ['ma', 'mb', 'data']) expect(query(page.url()).get(field)).toBe(original.get(field));
  expect(query(page.url()).get('rule')).toBe('frontline-v2');

  await page.getByTestId('mix-share').click();
  await expect(page.getByText('混编配置链接已复制；按当前数据打开将自动计算。')).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(page.url());
  const output = await result.innerText();
  const tab = await context.newPage();
  await tab.goto(copied);
  await expect(tab.getByTestId('mixed-result')).toBeVisible();
  await tab.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(tab.getByTestId('mixed-result')).toHaveText(output, { useInnerText: true });
  await tab.close();
});

test('旧规则与旧数据并存且配置无效时保留字段，升级后聚焦可纠错提示', async ({ page }) => {
  await enter(page);
  const expected = query(page.url());
  const invalid = JSON.parse(expected.get('ma')!);
  invalid.rows[0].qty = '201';
  invalid.techs.push('9999999');
  await replace(page, (q) => {
    q.set('rule', 'queue-v1');
    q.set('data', 'older-pinned-data');
    q.set('ma', JSON.stringify(invalid));
  });
  const legacy = page.getByRole('region', { name: '旧混编规则已停用' });
  await expect(legacy).toContainText('这次也会使用当前游戏数据');
  await legacy.getByRole('button', { name: '按新规则载入并计算' }).click();
  expect(query(page.url()).get('rule')).toBe('frontline-v2');
  expect(query(page.url()).get('data')).toBe(expected.get('data'));
  expect(JSON.parse(query(page.url()).get('ma')!)).toEqual(invalid);
  const errors = page.getByRole('alert', { name: '配置错误' });
  await expect(errors).toBeFocused();
  await expect(errors).toContainText('9999999');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('201');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(page.getByTestId('mix-share')).toBeDisabled();
  await replace(page, (q) => q.set('rule', 'unknown-rule'));
  await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
  await expect(legacy).toHaveCount(0);
});
