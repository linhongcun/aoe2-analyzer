import { expect, expectNoHorizontalOverflow, hashParams, pickInlineAge, test } from './fixtures';

test('文明对比陆战交互与客观 7 轴证据（#403/#1563/#1564）：缺金/时代切换、A/B 互换、空轴与经济三段', async ({ page, openHash }) => {
  await openHash('/compare?a=Turks&b=Byzantines', { ready: '#ctab', viewport: { width: 1280, height: 800 } });
  await expect(page.locator('#ca')).toHaveAttribute('data-value', 'Turks');
  await expect(page.locator('#cb')).toHaveAttribute('data-value', 'Byzantines');
  await expect(page.locator('#cpos')).toHaveCount(0);
  await expect(page.locator('#compare')).not.toContainText(/团战位置适配|主观团战参考/);

  // 1. 真实点击「后期缺金（无贸易线）」与时代按钮，验证 URL、切片徽章与负落差更新
  await page.getByRole('button', { name: '后期缺金（无贸易线）' }).click();
  await expect.poll(() => hashParams(page).get('gold')).toBe('none');
  await expect(page.getByTestId('compare-slice-badge')).toHaveText('帝王 · 后期缺金');
  await expect(page.locator('#ctab tr[data-axis="ranged"] .compare-delta').first()).toContainText('−6.8');

  await page.getByRole('button', { name: '黄金充足' }).click();
  await pickInlineAge(page.getByRole('radiogroup', { name: '评估时代' }), '城堡');
  await expect.poll(() => [hashParams(page).get('age'), hashParams(page).get('gold')]).toEqual(['3', null]);
  await expect(page.getByTestId('compare-slice-badge')).toHaveText('城堡 · 黄金充足');

  // 真实点击 A/B 互换按钮：同步互换文明并保留切片参数
  await page.getByRole('button', { name: '互换 A、B 两个对比文明' }).click();
  await expect.poll(() => [hashParams(page).get('a'), hashParams(page).get('b'), hashParams(page).get('age')]).toEqual(['Byzantines', 'Turks', '3']);
  await expect(page.locator('#ca')).toHaveAttribute('data-value', 'Byzantines');
  await expect(page.locator('#cb')).toHaveAttribute('data-value', 'Turks');

  // 2. 展开远程、步兵与僧侣证据卡（僧侣保持中性措辞）
  await openHash('/compare?a=Turks&b=Franks', { ready: '#ctab' });
  const rangedBtn = page.locator('#ctab tr[data-axis="ranged"] .compare-axis-btn');
  await rangedBtn.click();
  await expect(rangedBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('compare-ev-card-ranged-a')).toContainText('重装骑射手');
  await expect(page.getByTestId('compare-ev-card-ranged-a')).toContainText('缺劲弩手');

  await page.locator('#ctab tr[data-axis="monk"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-monk')).toContainText('持有修道院科技');
  await expect(page.getByTestId('compare-ev-monk')).not.toContainText('关键缺口');

  // 3. 高棉 vs 玛雅：玛雅 0.0 无骑兵支线 + 高棉经济三段分列
  await openHash('/compare?a=Khmer&b=Mayans', { ready: '#ctab' });
  await expect(page.locator('#ctab tr[data-axis="cavalry"] .compare-score').nth(1)).toHaveText('0.0');
  await page.locator('#ctab tr[data-axis="cavalry"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-cavalry-b')).toContainText('本文明无可用骑兵支线');

  await page.locator('#ctab tr[data-axis="economy"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-economy-a')).toContainText('免交付农田结构设施');
  await expect(page.getByTestId('compare-ev-card-economy-b')).toContainText('资源持续时间 +15%');
});

test('海战 6 维对比模式（#1565）：陆战冷载零海战请求、点击切海战/刷新复现、独特区域战船、互换保参与缺金纠正', async ({ page, openHash }) => {
  const navalRequests: string[] = [];
  page.on('request', (req) => {
    if (/civ_evaluation_naval|civ-evaluation-naval|CompareNavalBoard/.test(req.url())) navalRequests.push(req.url());
  });

  await openHash('/compare?a=Vikings&b=Koreans', { ready: '#ctab', viewport: { width: 1280, height: 800 } });
  expect(navalRequests).toEqual([]);
  await expect(page.locator('#compare-eval-title')).toHaveText('客观能力评估（陆战 7 维）');

  // 点击切换海战能力并核验 6 维面板、黄金提示、缺爆破船空轴与区域/独特战船胶囊
  await page.getByRole('button', { name: '海战能力' }).click();
  await expect.poll(() => hashParams(page).get('theater')).toBe('naval');
  await expect(page.getByTestId('compare-naval-board')).toBeVisible();
  await expect(page.locator('#compare-eval-title')).toHaveText('客观能力评估（海战 6 维）');
  await expect(page.getByTestId('compare-slice-badge')).toHaveText('海战 · 帝王');
  await expect(page.getByTestId('compare-naval-gold-hint')).toContainText('全部战斗舰船均耗黄金');
  await expect(page.getByRole('button', { name: '后期缺金（无贸易线）' })).toHaveCount(0);

  const demoRow = page.locator('#ctab tr[data-axis="demo"]');
  await expect(demoRow).toContainText('—（无此舰种）');
  await expect(demoRow.locator('.compare-higher')).toHaveCount(0);

  await page.locator('#ctab tr[data-axis="galley"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-galley-a').locator('.ev-regional-tag')).toHaveText('区域战船');
  await page.locator('#ctab tr[data-axis="hulk"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-hulk-b').locator('.ev-unique-tag')).toHaveText('独特战船');

  // 切城堡海战后点击 A/B 互换按钮，完整保留 theater=naval&age=3
  await pickInlineAge(page.getByRole('radiogroup', { name: '评估时代' }), '城堡');
  await expect(page.getByTestId('compare-slice-badge')).toHaveText('海战 · 城堡');
  await page.getByRole('button', { name: '互换 A、B 两个对比文明' }).click();
  await expect
    .poll(() => [hashParams(page).get('a'), hashParams(page).get('b'), hashParams(page).get('theater'), hashParams(page).get('age')])
    .toEqual(['Koreans', 'Vikings', 'naval', '3']);

  // ?theater=naval&gold=none 深链展示缺金忽略提示并清理 gold 参数
  await openHash('/compare?a=Vikings&b=Koreans&theater=naval&gold=none', { ready: '[data-testid="compare-naval-board"]' });
  await expect(page.getByTestId('compare-naval-gold-ignored-note')).toHaveText('海战全部战斗舰船均耗黄金，已忽略链接中的缺金筛选并展示当前时代海战评估。');
  await expect.poll(() => [hashParams(page).get('theater'), hashParams(page).get('gold')]).toEqual(['naval', null]);
});

test('缺金三态变化胶囊、非贸易金流绿标与动态 6/5/4 轴有效雷达（#1628/#1804）', async ({ page, openHash }) => {
  await openHash('/compare?a=Persians&b=Malay&gold=none', { ready: '#ctab', viewport: { width: 1280, height: 800 } });
  await expect(page.locator('#ctab tr[data-axis="ranged"] td').nth(1).locator('.compare-delta.is-pos')).toContainText('+5.0');
  await expect(page.locator('#ctab tr[data-axis="infantry"] td').nth(2).locator('.compare-delta.is-pos')).toContainText('+5.3');

  await page.locator('#ctab tr[data-axis="ranged"] .compare-axis-btn').click();
  await page.locator('#ctab tr[data-axis="defense"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-ranged-a').locator('.ev-card-delta.is-pos')).toHaveText('+5.0');
  await expect(page.getByTestId('compare-ev-card-ranged-b').locator('.ev-card-delta.is-neg')).toBeVisible();
  await expect(page.getByTestId('compare-ev-card-defense-a').locator('.ev-card-delta.is-zero')).toHaveText('0.0');

  await page.getByRole('button', { name: '查看完整计算口径' }).click();
  await expect(page.locator('#compare-basis-full')).toContainText('1. 数据来源与非胜率声明');

  await openHash('/compare?a=Portuguese&b=Spanish&gold=none', { ready: '#ctab' });
  await page.locator('#ctab tr[data-axis="economy"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-economy-a').locator('.ev-nontrade-pill')).toContainText('已按定性档位计入缺金经济分');
  await expect(page.getByTestId('compare-ev-card-economy-b').getByTestId('compare-ev-non-trade-gold')).toContainText('一次性上限');

  // 缺金动态 6/5/4 轴雷达与黄金充足 7 轴回归
  await openHash('/compare?a=Bohemians&b=Spanish&gold=none', { ready: '#crd' });
  await expect(page.locator('.compare-radar-title')).toHaveText('陆战 6 轴有效雷达');
  await expect(page.getByTestId('compare-radar-hidden-note')).toContainText('单边空态：西班牙「僧侣」无免金单位');
  await page.getByRole('button', { name: '互换 A、B 两个对比文明' }).click();
  await expect(page.locator('#ctab tr[data-axis="monk"] td').nth(1).locator('.compare-empty-state')).toHaveCount(1);

  await openHash('/compare?a=Aztecs&b=Mayans&gold=none', { ready: '#crd', viewport: { width: 360, height: 760 } });
  await expect(page.locator('.compare-radar-title')).toHaveText('陆战 4 轴有效雷达');
  await expectNoHorizontalOverflow(page);

  await openHash('/compare?a=Bohemians&b=Spanish', { ready: '#crd' });
  await expect(page.locator('.compare-radar-title')).toHaveText('陆战 7 轴雷达');
});

test.describe('评估切片失败降级重试（容忍预期 500 控制台错误）', () => {
  test.use({ allowConsoleErrors: true });

  test('切片加载骨架与 500 降级不阻塞资料对照，重试后恢复雷达与 7 维表（#1563）', async ({ page, openHash }) => {
    let hits = 0;
    await page.route('**/civ_evaluation*.json', async (route) => {
      hits += 1;
      if (hits === 1) {
        await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
        return;
      }
      await route.continue();
    });

    await openHash('/compare?a=Turks&b=Franks', { ready: '[data-testid="compare-eval-error"]', viewport: { width: 1280, height: 800 } });
    await expect(page.locator('#compare-facts')).toBeVisible();
    await expect(page.getByTestId('compare-openings')).toBeVisible();
    await page.getByTestId('compare-eval-error').getByRole('button', { name: '重新加载当前切片' }).click();
    await expect(page.locator('#ctab')).toBeVisible();
    await expect(page.locator('#crd')).toBeVisible();
  });
});
