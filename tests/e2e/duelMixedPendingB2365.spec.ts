import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, pickCiv, test } from './fixtures';

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;

test('孟加拉双象与中国巨投从 #/formations 直达 #/duel?m=mix 单侧 bPending 完整状态机闭环', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-elephant-elephant-archer', {
    ready: '#fm-duel',
    viewport: DESKTOP,
    theme: 'light',
  });
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });

  // URL 省略 mb，单一 role="status" 提示，无红框
  expect(hashParams(page).has('mb')).toBe(false);
  expect(decodeMixedDuel(hashParams(page)).bPending).toBe(true);
  await expect(page.getByTestId('mix-b-pending-banner')).toHaveAttribute('role', 'status');
  await expect(page.getByTestId('mix-b-pending-banner')).toContainText('A 方已带入');
  await expect(page.locator('[role="alert"]')).toHaveCount(0);

  // B 摘要卡「待配置对手」+ 继承时代（无悬空圆点）+ 编辑聚焦 mix-b-civ
  const bCard = page.locator('.duel-compare-card.side-b');
  await expect(bCard).toContainText('待配置对手');
  await expect(bCard).toContainText('帝王时代');
  await expect(bCard).not.toContainText('·');
  await expect(bCard).toContainText('配置完成后可核对双方投入');
  await page.locator('#mix-compare-edit-b').click();
  await expect(page.locator('#mix-b-civ')).toBeFocused({ timeout: 5_000 });

  // 互换置灰，提交区「等待配置 B 方」，计算与复制禁用；B 侧无重复空部队提示也无 mix-training-pure-bldg
  await expect(page.locator('#mix-swap')).toBeDisabled();
  await expect(page.locator('.mix-calculate')).toContainText('等待配置 B 方');
  await expect(page.locator('.mix-calculate button.pri')).toBeDisabled();
  await expect(page.getByTestId('mix-share')).toBeDisabled();
  await expect(page.locator('.mix-side.side-b [data-t="mix-training-pure-bldg"]')).toHaveCount(0);

  // 1) 修改 A 方数量 -> 保持无 mb
  await page.locator('#mix-a-qty-0').fill('12');
  await page.locator('#mix-a-qty-0').press('Enter');
  await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.rows[0]?.qty).toBe('12');
  expect(hashParams(page).has('mb')).toBe(false);
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();

  // 2) 打开 B 文明选择器后按 Esc 取消 -> 保持无 mb
  await page.locator('#mix-b-civ').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  expect(hashParams(page).has('mb')).toBe(false);
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();

  // 3) 首次实质选定 B 文明 -> 立即写出双侧 mb，退出 bPending 并启用字段校验
  await pickCiv(page, '#mix-b-civ', 'Franks');
  await expect.poll(() => hashParams(page).has('mb')).toBe(true);
  await expect(page.getByTestId('mix-b-pending-banner')).toHaveCount(0);
  await expect(page.locator('#mix-swap')).toBeEnabled();

  // 添加 B 兵种并成功计算
  await page.locator('#mix-b-add').click();
  await page.locator('#mix-b-unit-0').click();
  const unitPicker = page.getByRole('dialog', { name: 'B 方第 1 行单位', exact: true });
  await unitPicker.locator('.cp-q').fill('游侠');
  await unitPicker.locator('[role="option"][data-unit="569"]').click();
  await page.locator('#mix-b-qty-0').fill('15');
  await page.locator('#mix-b-qty-0').press('Enter');
  await expect(page.locator('.mix-calculate button.pri')).toBeEnabled({ timeout: 10_000 });
  await page.locator('.mix-calculate button.pri').click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  // 中国巨投路线直达单侧 PK：剥离 2 台巨投只带 28 名野战单位
  await openHash('/formations?civ=Chinese&age=4&route=china-chu-ko-nu', { ready: '#fm-duel', viewport: DESKTOP, theme: 'light' });
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible({ timeout: 15_000 });
  const chinaDecoded = decodeMixedDuel(hashParams(page));
  expect(chinaDecoded.bPending).toBe(true);
  expect(chinaDecoded.input.a.rows.map((r) => r.uid)).not.toContain('331');
  expect(chinaDecoded.input.a.rows.reduce((sum, r) => sum + Number(r.qty), 0)).toBe(28);
});

test('负例 mb=/mb={ 仍弹红框锁表，纯 ?m=mix 与双宽双主题 bPending Axe 0 违规', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  // 抓一条合法单侧链接作底板，验证损坏 mb 负例
  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-light-cav-ratha', { ready: '#fm-duel', viewport: DESKTOP, theme: 'light' });
  const pendingHref = (await page.locator('#fm-duel').getAttribute('href'))!;
  const pendingPath = pendingHref.slice(1); // '/duel?...'

  for (const badSuffix of ['&mb=', '&mb=%7B']) {
    await openHash(`${pendingPath}${badSuffix}`, { ready: '[data-testid="mixed-duel"]', viewport: DESKTOP, theme: 'light' });
    await expect(page.locator('[role="alert"]').first()).toContainText('混编链接失效');
    await expect(page.locator('[data-testid="mixed-duel"] fieldset')).toHaveAttribute('disabled', '');
    await expect(page.locator('#mix-a-civ')).toBeDisabled();
    await expect(page.getByTestId('mix-b-pending-banner')).toHaveCount(0);
  }

  // 纯 ?m=mix 零回归（默认双侧可计算，非 bPending）
  await openHash('/duel?m=mix', { ready: '[data-testid="mixed-duel"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('mix-b-pending-banner')).toHaveCount(0);
  await expect(page.locator('#mix-swap')).toBeEnabled();

  // 双宽双主题 bPending Axe 0 违规 + 无横溢 + 数字不折行
  for (const viewport of [DESKTOP, MOBILE]) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(pendingPath, { ready: '[data-testid="mix-b-pending-banner"]', viewport, theme, waitFonts: true });
      const label = `duel bPending ${viewport.width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 无横溢`);
      await expectNoWrappedNums(page, '#duel', `${label} 数字不折行`);
      await expectAxeClean(page, {
        include: '#duel',
        tags: [...AXE_TAGS],
        label: `${label} Axe`,
      });
    }
  }
});
