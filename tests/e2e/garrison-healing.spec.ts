import { expect, expectNoHorizontalOverflow, test } from './fixtures';

const healHash = (patch: Record<string, string> = {}) =>
  '/garrison-healing?' +
  new URLSearchParams({
    hv: '1',
    b: '109',
    civ: 'Britons',
    age: '3',
    u: '83',
    entry: 'enter',
    techs: '',
    current: '10',
    target: '25',
    ...patch,
  }).toString();

test('驻军回血（#229）：默认 150s、草药 6 倍 25s、条顿免费锁定、土耳其无草药、已达目标与草稿不串位', async ({ page, openHash }) => {
  // 空链默认方案与 6 倍草药切换
  await openHash('/garrison-healing', { ready: '[data-testid="healing-result"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('healing-seconds')).toHaveText('150 游戏秒');
  await expect(page.getByTestId('healing-rate')).toHaveText('6 HP / 分钟');

  await openHash(healHash(), { ready: '[data-testid="healing-before"]' });
  await expect(page.getByTestId('healing-multiplier')).toContainText('6 倍');
  const herbal = page.getByRole('checkbox', { name: /^草药/ });
  await herbal.check();
  await expect(page.getByTestId('healing-seconds')).toHaveText('25 游戏秒');
  await expect(page.getByTestId('healing-rate')).toHaveText('36 HP / 分钟');

  // 条顿免费草药锁定、土耳其无草药、满血无需恢复
  await openHash(healHash({ civ: 'Teutons' }), { ready: '[data-testid="healing-seconds"]' });
  await expect(herbal).toBeChecked();
  await expect(herbal).toBeDisabled();
  await expect(page.getByTestId('healing-seconds')).toHaveText('25 游戏秒');
  await expect(page.getByTestId('healing-before')).toContainText('不能构造未研究状态');

  await openHash(healHash({ civ: 'Turks' }), { ready: '[data-testid="healing-after"]' });
  await expect(herbal).toHaveCount(0);
  await expect(page.getByTestId('healing-after')).toContainText('尚不能研究草药');

  await openHash(healHash({ current: '25', target: '25' }), { ready: '[data-testid="healing-result"]' });
  await expect(page.getByTestId('healing-result')).toHaveAttribute('data-status', 'complete');
  await expect(page.getByTestId('healing-result')).toContainText('无需恢复');

  // 切 URL 不把非法草稿带到新方案（390 窄屏先展开条件编辑）
  await openHash(healHash(), { ready: '[data-testid="healing-conditions-toggle"]', viewport: { width: 390, height: 844 } });
  await page.getByTestId('healing-conditions-toggle').click();
  await page.getByRole('textbox', { name: '当前 HP', exact: true }).fill('-1');
  await expect(page.getByTestId('healing-result')).toHaveAttribute('data-status', 'invalid');
  await openHash(healHash({ target: '20' }), { ready: '[data-testid="healing-result"]' });
  await expect(page.getByRole('textbox', { name: '当前 HP', exact: true })).toHaveValue('10');
  await expect(page.getByTestId('healing-result')).toHaveAttribute('data-status', 'valid');
  await expectNoHorizontalOverflow(page);
});

test('勃艮第兵营弗拉芒民兵全时代留驻回血与旧 755 链接移除恢复（#1459）', async ({ page, openHash }) => {
  const preview = page.getByTestId('garrison-preview');
  await openHash('/building/12?tab=garrison&gv=2&civ=Burgundians&age=4&gtechs=755&army=1699%3A1%3Ac', {
    ready: '[data-testid="garrison-preview"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(preview.getByRole('alert')).toContainText('弗拉芒革命不可用或不影响驻军预览');
  await preview.getByRole('button', { name: '移除 弗拉芒革命' }).click();
  await expect(preview.getByRole('alert')).toHaveCount(0);

  await openHash(healHash({ b: '12', civ: 'Burgundians', age: '3', u: '1699', entry: 'created', current: '10', target: '55' }), {
    ready: '[data-testid="healing-seconds"]',
  });
  await expect(page.getByTestId('healing-seconds')).toHaveText('90 游戏秒');
});
