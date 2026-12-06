import { expect, expectNoHorizontalOverflow, test } from './fixtures';

test('文明对比（#403/#1563）：双文明切换、客观 7 轴证据展开、0.0 骑兵空轴与经济三段证据', async ({ page, openHash }) => {
  await openHash('/compare?a=Turks&b=Franks', { ready: '#ctab', viewport: { width: 1280, height: 800 } });
  await expect(page.locator('#ca')).toHaveAttribute('data-value', 'Turks');
  await expect(page.locator('#cb')).toHaveAttribute('data-value', 'Franks');
  await expect(page.locator('#cpos')).toHaveCount(0);
  await expect(page.locator('#compare')).not.toContainText(/团战位置适配|主观团战参考/);

  // 展开远程、步兵与僧侣证据卡（僧侣保持中性措辞）
  const rangedBtn = page.locator('#ctab tr[data-axis="ranged"] .compare-axis-btn');
  await rangedBtn.click();
  await expect(rangedBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('compare-ev-card-ranged-a')).toContainText('重装骑射手');
  await expect(page.getByTestId('compare-ev-card-ranged-a')).toContainText('缺劲弩手');

  await page.locator('#ctab tr[data-axis="infantry"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-infantry-a')).toContainText('缺长枪兵、长戟兵');

  await page.locator('#ctab tr[data-axis="monk"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-monk')).toContainText('持有修道院科技');
  await expect(page.getByTestId('compare-ev-monk')).not.toContainText('关键缺口');

  // 高棉 vs 玛雅：玛雅 0.0 无骑兵支线 + 高棉经济三段分列
  await openHash('/compare?a=Khmer&b=Mayans', { ready: '#ctab' });
  await expect(page.locator('#ctab tr[data-axis="cavalry"] .compare-score').nth(1)).toHaveText('0.0');
  await page.locator('#ctab tr[data-axis="cavalry"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-cavalry-b')).toContainText('本文明无可用骑兵支线');

  await page.locator('#ctab tr[data-axis="economy"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-economy-a')).toContainText('已计入客观因子');
  await expect(page.getByTestId('compare-ev-card-economy-a')).toContainText('免交付农田结构设施');
  await expect(page.getByTestId('compare-ev-card-economy-b')).toContainText('资源持续时间 +15%');
});

test('缺金三态变化胶囊、非贸易金流绿标与口径 Rubric 4 卡（#1628）', async ({ page, openHash }) => {
  await openHash('/compare?a=Persians&b=Malay&gold=none', { ready: '#ctab', viewport: { width: 1280, height: 800 } });
  await expect(page.locator('#ctab tr[data-axis="ranged"] td').nth(1).locator('.compare-delta.is-pos')).toContainText('+5.0');
  await expect(page.locator('#ctab tr[data-axis="infantry"] td').nth(2).locator('.compare-delta.is-pos')).toContainText('+5.3');

  // 展开验证正/负/持平三态双胶囊
  await page.locator('#ctab tr[data-axis="ranged"] .compare-axis-btn').click();
  await page.locator('#ctab tr[data-axis="defense"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-ranged-a').locator('.ev-card-delta.is-pos')).toHaveText('+5.0');
  await expect(page.getByTestId('compare-ev-card-ranged-b').locator('.ev-card-delta.is-neg')).toBeVisible();
  await expect(page.getByTestId('compare-ev-card-defense-a').locator('.ev-card-delta.is-zero')).toHaveText('0.0');

  // Rubric 4 卡完整口径
  await page.getByRole('button', { name: '查看完整计算口径' }).click();
  const rubric = page.locator('#compare-basis-full');
  await expect(rubric).toContainText('1. 数据来源与非胜率声明');
  await expect(rubric).toContainText('4. 空轴标注与非贸易金流边界');

  // 葡萄牙 vs 西班牙与阿兹特克 39.9 金/分 + 契丹骑兵校准
  await openHash('/compare?a=Portuguese&b=Spanish&gold=none', { ready: '#ctab' });
  await page.locator('#ctab tr[data-axis="economy"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-economy-a').locator('.ev-nontrade-pill')).toContainText('已按定性档位计入缺金经济分');
  await expect(page.getByTestId('compare-ev-card-economy-b').getByTestId('compare-ev-non-trade-gold')).toContainText('一次性上限');

  await openHash('/compare?a=Aztecs&b=Portuguese&gold=none', { ready: '#ctab' });
  const ecoBtn = page.locator('#ctab tr[data-axis="economy"] .compare-axis-btn');
  if ((await ecoBtn.getAttribute('aria-expanded')) !== 'true') await ecoBtn.click();
  await expect(page.getByTestId('compare-ev-card-economy-a').getByTestId('compare-ev-non-trade-gold')).toContainText('39.9 金/分');

  await openHash('/compare?a=Khitans&b=Vikings', { ready: '#ctab' });
  await expect(page.locator('#ctab tr[data-axis="cavalry"] .compare-higher-a')).toBeVisible();
});

test('缺金动态 6/5/4 轴有效雷达、A/B 互换镜像与黄金充足 7 轴回归（#1804）', async ({ page, openHash }) => {
  // 6 轴（单边僧侣空态）与 A/B 互换
  await openHash('/compare?a=Bohemians&b=Spanish&gold=none', { ready: '#crd', viewport: { width: 1280, height: 800 } });
  await expect(page.locator('.compare-radar-title')).toHaveText('陆战 6 轴有效雷达');
  await expect(page.locator('#ctab tr[data-axis]')).toHaveCount(7);
  await expect(page.getByTestId('compare-radar-hidden-note')).toContainText('单边空态：西班牙「僧侣」无免金单位');

  await openHash('/compare?a=Spanish&b=Bohemians&gold=none', { ready: '#crd' });
  await expect(page.locator('.compare-radar-title')).toHaveText('陆战 6 轴有效雷达');
  await expect(page.locator('#ctab tr[data-axis="monk"] td').nth(1).locator('.compare-empty-state')).toHaveCount(1);

  // 5 轴与 4 轴，及黄金充足固定 7 轴
  await openHash('/compare?a=Bengalis&b=Armenians&gold=none', { ready: '#crd' });
  await expect(page.locator('.compare-radar-title')).toHaveText('陆战 5 轴有效雷达');

  await openHash('/compare?a=Aztecs&b=Mayans&gold=none', { ready: '#crd', viewport: { width: 360, height: 760 } });
  await expect(page.locator('.compare-radar-title')).toHaveText('陆战 4 轴有效雷达');
  await expect(page.getByTestId('compare-radar-hidden-note')).toContainText('已暂隐双方均无免金单位的 3 轴：骑兵、攻城、僧侣');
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
