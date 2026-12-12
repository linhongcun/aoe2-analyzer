import { expect, expectAxeClean, test } from './fixtures';

test('文明目录快速筛选芯片与复制按钮可访问名称包含可见文字（issue 2086）', async ({ page, context, openHash }) => {
  const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 900 } });

  const requirementChips = page.locator('[data-testid="civ-quick-filters"] .civ-qchip.is-req');
  await expect(requirementChips).toHaveCount(5);
  await expect(requirementChips.filter({ hasText: '骑士' })).toHaveAccessibleName(/骑士\s*单位/);
  for (const chip of await requirementChips.all()) await expect(chip).not.toHaveAttribute('aria-label');
  await expectAxeClean(page, { include: '#list', tags, label: '文明目录默认态 WCAG 2.1 名称一致性' });

  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const copyButton = page.locator('.civ-copy-filter .detail-copy-button');
  await expect(copyButton).toHaveAccessibleName('复制筛选链接');
  await copyButton.click();
  await expect(copyButton).toHaveAccessibleName('链接已复制');
  await expectAxeClean(page, { include: '#list', tags, label: '复制筛选链接成功态 WCAG 2.1 名称一致性' });
});
