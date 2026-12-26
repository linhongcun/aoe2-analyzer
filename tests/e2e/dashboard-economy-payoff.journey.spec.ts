/**
 * 经济看板 02 五桶分流、估算参考往返一致与边界直达验证（issue 2614）。
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('dashboard economy 02: five buckets sum to 56, estimated round-trip matches & boundary CTA works', async ({ page }) => {
  await openRoute(page, '/dashboards/eco-benchmarks?tech=55', '#dash-econ-payoff', { viewport: { width: 1280, height: 900 } });
  const section = page.locator('#dash-econ-payoff');
  const counts = await section.getByTestId('econ-payoff-bucket-counts').innerText();
  const nums = [...counts.matchAll(/(\d+)/g)].map((m) => Number(m[1]));
  expect(nums).toHaveLength(5);
  expect(nums.reduce((a, b) => a + b, 0)).toBe(56);

  // 马里已进入精确排行；契丹仍在「估算参考（不入精确排行）」内，点「回本验算」落收益页同为 7:19
  const estCard = section.getByTestId('econ-payoff-estimated');
  await expect(estCard).not.toContainText('马里');
  await expect(estCard).toContainText('契丹');
  await expect(estCard).toContainText('7:19');
  await section.getByRole('button', { name: /展开全部 49 文明/ }).click();
  await expect(section).toContainText('马里');
  const khitansLink = estCard.locator('.econ-est-item', { hasText: '契丹' }).getByRole('link', { name: '回本验算' });
  await khitansLink.click();
  await expect(page.getByTestId('eco-precision-badge')).toBeVisible();
  await expect(page.getByTestId('eco-balance')).toContainText('7:19');

  // 边界卡直达自定义测算推车与农田科技
  await openRoute(page, '/dashboards/eco-benchmarks?tech=279', '#dash-econ-payoff', { viewport: { width: 390, height: 844 } });
  await expect(section.getByTestId('econ-payoff-blocked')).toContainText('波兰');
  await expect(section.getByTestId('econ-payoff-blocked')).toContainText('魏');
  const customLink = section.getByTestId('econ-payoff-boundary').getByRole('link', { name: '自定义测算推车与农田科技' });
  await expect(customLink).toBeVisible();
  await expectNoHorizontalOverflow(page, 'dashboard-economy-02@390');
  await expectAxeClean(page, { include: '#dash-econ-payoff', tags: AXE_TAGS, label: 'dashboard economy 02 axe' });
  await customLink.click();
  await expect(page.getByTestId('eco-tc-occupancy')).toBeVisible();
});
