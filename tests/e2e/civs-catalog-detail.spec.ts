import civs from '../../data/game/civs.json' with { type: 'json' };
import { expect, expectNoHorizontalOverflow, pickCiv, test } from './fixtures';

test('文明目录筛选、必备条件、速览抽屉、紧凑视图与名称/拼音检索（#206/#857/#1828/#1685）', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  await expect(page.locator('#filter-panel')).toBeHidden();

  // 按条件筛选：DLC 西方霸主 + 单位骑士 -> Burgundians & Sicilians -> 单项移除 + 清空
  await page.getByRole('button', { name: '按条件筛选', exact: true }).click();
  await page.locator('#dlc').selectOption({ label: '西方霸主' });
  await page.locator('#option-search').fill('骑士');
  await page.getByRole('checkbox', { name: '添加单位 骑士', exact: true }).check();
  await expect
    .poll(() => page.locator('#grid .card').evaluateAll((els) => els.map((e) => e.getAttribute('data-civ')).sort()))
    .toEqual(['Burgundians', 'Sicilians']);
  await page.getByRole('button', { name: '移除 DLC 西方霸主', exact: true }).click();
  await expect(page.locator('#dlc')).toHaveValue('');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);

  // 速览使用真实加成并可进入完整文明详情
  const franks = civs.find((c) => c.en === 'Franks')!;
  await page.locator('#grid .card[data-civ="Franks"] .civ-preview-btn').click();
  const preview = page.getByRole('complementary', { name: '文明速览' });
  await expect(preview).toContainText(franks.bon[0]!);
  await preview.getByRole('link', { name: '打开完整文明资料' }).click();
  await expect(page.locator('#detail h1')).toContainText('法兰克');

  // 360px 紧凑视图与中/英/拼音检索
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 360, height: 800 } });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  const search = page.getByRole('searchbox', { name: '搜索文明', exact: true });
  for (const q of ['亚美尼亚', 'Armenians', 'yameiniya', 'ymny']) {
    await search.fill(q);
    await expect(page.locator('#grid .card')).toHaveCount(1);
    await expect(page.locator('#grid .card').first()).toHaveAttribute('data-civ', 'Armenians');
  }
  await expectNoHorizontalOverflow(page);
});

test('文明详情页头切换、查看科技树主 CTA、大小写规范化、空态回退与情境工具入口（#77/#974/#477/#1829）', async ({ page, openHash }) => {
  await openHash('/civ/Franks', { ready: '#detail h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#detail h1')).toContainText('法兰克');

  // 点击查看科技树 CTA 聚焦科技树章节
  await page.getByTestId('civ-head-techtree').click();
  await expect(page).toHaveURL(/#\/civ\/Franks#techtree$/);
  await expect(page.locator('#techtree')).toBeFocused();
  await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('科技树');

  // 页头文明选择器切换至日本
  await pickCiv(page, '#civ-head-switch', 'Japanese');
  await expect(page).toHaveURL(/#\/civ\/Japanese$/);
  await expect(page.locator('#detail h1')).toContainText('日本');

  // 小写/全大写路径规范化（replace）
  await openHash('/civ/franks', { ready: '#detail h1' });
  await expect(page).toHaveURL(/#\/civ\/Franks$/);
  await openHash('/civ/BRITONS?tab=techtree', { ready: '#detail h1' });
  await expect(page).toHaveURL(/#\/civ\/Britons/);

  // 未知文明优雅提示而非白屏崩溃
  await openHash('/civ/AtlantisUnknown', { ready: 'main h1' });
  await expect(page.locator('main')).toContainText(/找不到|未找到/);

  // 底部「关于与反馈」默认收起，键盘可展开
  await openHash('/civ/Franks', { ready: '.civ-about-toggle' });
  const toggle = page.locator('.civ-about-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.civ-about-content')).toBeVisible();
});

test('文明特色/区域单位与建筑、独特科技、背景艺术、推荐阵容骨架与文本校准（#450/#456/#463/#1758/#1440）', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 独特建筑（西西里城楼 / 保加利亚营垒）与区域单位（阿兹特克鹰勇士）保留详情文明上下文
  await openHash('/civ/Sicilians', { ready: '#detail h1' });
  await expect(page.locator('#detail')).toContainText('城楼');
  await openHash('/civ/Aztecs', { ready: '#detail h1' });
  await expect(page.locator('#detail')).toContainText('鹰勇士');

  // 魏推荐阵容骨架（4 路线、核心短板与双实算入口 #1758）+ 蜀中文名称统一 + 女真强化堡垒 + 丝护甲校准
  await openHash('/civ/Wei#formations', { ready: '#formations' });
  const formations = page.locator('#formations');
  await expect(formations.locator('h2')).toHaveText('推荐阵容');
  await expect(formations.getByRole('tab')).toHaveCount(4);
  await expect(formations).toContainText('核心短板');
  await expect(formations.locator('.formation-action')).toHaveCount(2);
  await formations.getByRole('tab').nth(1).click();
  await expect(formations).toContainText(/主力兵种|必配主力/);
  await openHash('/civ/Shu', { ready: '#detail h1' });
  await expect(page.locator('#detail h1')).toContainText('蜀');
  await openHash('/civ/Jurchens', { ready: '#detail h1' });
  await expect(page.locator('#detail')).toContainText('强化堡垒');
  await openHash('/civ/Tatars', { ready: '#detail h1' });
  await expect(page.locator('#detail')).toContainText('丝护甲');

  // 文明详情进入单边对比与持续生产预填当前文明
  await openHash('/civ/Franks', { ready: '#detail h1' });
  await expect(page.locator('#detail a[href*="/compare?a=Franks"]').first()).toBeVisible();
  await expect(page.locator('#detail a[href*="/production?civ=Franks"]').first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
