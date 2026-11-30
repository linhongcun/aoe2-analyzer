import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const EMOJI = /\p{Extended_Pictographic}/u;

function hashParams(url: string): URLSearchParams {
  const hash = new URL(url).hash;
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  return new URLSearchParams(query);
}

async function expectMetrics(page: Page, hits: string, game: string, real: string) {
  await expect(page.getByTestId('siege-hits')).toHaveText(hits);
  await expect(page.getByTestId('siege-game-seconds')).toHaveText(game);
  await expect(page.getByTestId('siege-real-seconds')).toHaveText(real);
  await expect(page.getByTestId('siege-unverified')).toHaveCount(0);
}

async function expectSingleLine(locator: Locator, label: string) {
  const lines = await locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top))).size;
  });
  expect(lines, label).toBeLessThanOrEqual(1);
}

test.describe('Issue 1629: 手推炮攻城技师开关、目标建筑四时代切换与竞技场深链闭环', () => {
  test('手推炮（36）接入攻城技师（377）：葡萄牙开关/刷新/对照表/全甲箭塔，土耳其空态裁剪与不列颠阻断', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/siege?unit=36&n=1&bldg=82&civ=Portuguese');
    await expectMetrics(page, '22', '136.5', '80.3');
    await expect(page.getByTestId('siege-cond-target')).toHaveText('目标：帝王时代 · 4800 HP');
    await expect(page.getByTestId('siege-target-age').getByRole('button', { name: '帝王', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('siege-target-age-note')).toHaveText('当前建筑基础生命不随时代变化；此项仅影响跨时代成长建筑与下方对照表。');

    const techsBox = page.getByTestId('siege-attacker-techs');
    const fullBtn = techsBox.getByRole('button', { name: '攻方满科技', exact: true });
    const clearBtn = techsBox.getByRole('button', { name: '清空', exact: true });
    await expect(techsBox).toContainText('已选 0/1');
    await expect(fullBtn).toBeEnabled();
    await expect(clearBtn).toBeDisabled();

    // 勾选攻城技师（377）
    await techsBox.getByRole('checkbox', { name: '攻城技师', exact: true }).check();
    await expect(techsBox).toContainText('已选 1/1');
    await expect(fullBtn).toBeDisabled();
    await expect(clearBtn).toBeEnabled();
    await expectMetrics(page, '19', '117', '68.8');
    expect(hashParams(page.url()).get('techs')).toBe('377');
    await expect(page.getByTestId('siege-conditions')).toContainText('含攻方科技：攻城技师');
    await expect(page.getByTestId('siege-compare-conditions')).toHaveText('攻方：葡萄牙；含攻方科技：攻城技师；目标：帝王时代');

    // 对照表同步：石墙 7/39/22.9、城门 10/58.5/34.4
    const compare = page.getByTestId('siege-compare');
    const wallRow = compare.getByRole('row', { name: /石墙/ });
    await expect(wallRow).toContainText('7');
    await expect(wallRow).toContainText('39');
    await expect(wallRow).toContainText('22.9');
    const gateRow = compare.getByRole('row', { name: /城门/ });
    await expect(gateRow).toContainText('10');
    await expect(gateRow).toContainText('58.5');
    await expect(gateRow).toContainText('34.4');

    // 刷新保留
    await page.reload();
    await expectMetrics(page, '19', '117', '68.8');
    await expect(techsBox.getByRole('checkbox', { name: '攻城技师', exact: true })).toBeChecked();

    // 切换至全甲瞭望箭塔：1234 HP，4 击 / 19.5s / 11.5s，目标严格位于守方之前
    await page.getByLabel('目标建筑', { exact: true }).selectOption('79');
    await page.getByRole('checkbox', { name: '石工术', exact: true }).check();
    await page.getByRole('checkbox', { name: '建筑学', exact: true }).check();
    await expectMetrics(page, '4', '19.5', '11.5');
    await expect(page.getByTestId('siege-cond-target')).toHaveText('目标：帝王时代 · 1234 HP');
    await expect(page.getByTestId('siege-target-age-note')).toHaveText('瞭望箭塔基础生命随时代成长：黑暗/封建 850 HP，城堡/帝王 1020 HP。');
    await expect(page.getByTestId('siege-compare-conditions')).toHaveText('攻方：葡萄牙；含攻方科技：攻城技师；目标：帝王时代；守方：石工术、建筑学');

    // 清空回到无科技状态
    await clearBtn.click();
    expect(hashParams(page.url()).get('techs')).toBeNull();
    await expect(techsBox).toContainText('已选 0/1');

    // 土耳其无 377：统一空态 + 地址栏 techs=377 自动裁剪
    await page.goto('./#/siege?unit=36&n=4&bldg=82&civ=Turks&techs=377');
    await expectMetrics(page, '6', '32.5', '19.1');
    expect(hashParams(page.url()).get('techs')).toBeNull();
    await expect(techsBox).toContainText('当前文明对该单位没有已编码的攻方攻城科技。');
    await expect(techsBox.locator('input[type="checkbox"]')).toHaveCount(0);
    await expect(page.getByTestId('siege-conditions')).toContainText('无适用攻方科技（基础值）');

    // 不列颠不可训练手推炮：统一阻断与空态文案
    await page.getByLabel('攻方文明', { exact: true }).selectOption('Britons');
    await expect(page.locator('.siege-civ-note')).toHaveText('所选文明无法训练当前单位，暂不计算。');
    await expect(techsBox).toContainText('所选文明无法训练当前单位，未提供攻方科技选项。');
    await expect(page.getByTestId('siege-unverified')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('目标建筑时代切换联动：默认跟随单位时代、显式保留、点回默认省略与非法参数回落', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/siege?unit=1258&n=1&bldg=117');
    const ageGroup = page.getByTestId('siege-target-age');
    const targetChip = page.getByTestId('siege-cond-target');

    // 攻城锤默认城堡 1800 HP，URL 不写 bage
    await expectMetrics(page, '14', '65', '38.2');
    expect(hashParams(page.url()).get('bage')).toBeNull();
    await expect(ageGroup.getByRole('button', { name: '城堡', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(targetChip).toHaveText('目标：城堡时代 · 1800 HP');
    await expect(targetChip).not.toHaveClass(/\bsiege-cond-active\b/);
    await expect(page.getByTestId('siege-target-age-note')).toHaveText('石墙基础生命随时代成长：黑暗/封建 1080 HP，城堡/帝王 1800 HP。');

    // 默认态切手推炮（36）自动跟随帝王时代，URL 不残留 bage=3
    await page.getByLabel('攻城单位', { exact: true }).selectOption('36');
    await expect(ageGroup.getByRole('button', { name: '帝王', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(hashParams(page.url()).get('bage')).toBeNull();
    await expectMetrics(page, '8', '45.5', '26.8');

    // 默认态切回攻城锤（1258）自动跟随城堡时代
    await page.getByLabel('攻城单位', { exact: true }).selectOption('1258');
    await expect(ageGroup.getByRole('button', { name: '城堡', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(hashParams(page.url()).get('bage')).toBeNull();

    // 选库曼并显式点「封建」-> bage=2，1080 HP，芯片高亮
    await page.getByLabel('攻方文明', { exact: true }).selectOption('Cumans');
    await ageGroup.getByRole('button', { name: '封建', exact: true }).click();
    expect(hashParams(page.url()).get('bage')).toBe('2');
    await expectMetrics(page, '9', '40', '23.5');
    await expect(targetChip).toHaveText('目标：封建时代 · 1080 HP');
    await expect(targetChip).toHaveClass(/\bsiege-cond-active\b/);
    await expect(page.getByTestId('siege-compare-conditions')).toHaveText('攻方：库曼；无适用攻方科技（基础值）；目标：封建时代');

    // 显式非默认态下切换数量与建筑保持 bage=2，刷新后完整复现
    await page.getByLabel('数量', { exact: true }).fill('4');
    await page.getByLabel('目标建筑', { exact: true }).selectOption('487');
    expect(hashParams(page.url()).get('bage')).toBe('2');
    await expect(targetChip).toHaveText('目标：封建时代 · 1650 HP');
    await page.reload();
    expect(hashParams(page.url()).get('bage')).toBe('2');
    await expect(ageGroup.getByRole('button', { name: '封建', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(targetChip).toHaveText('目标：封建时代 · 1650 HP');

    // 点回默认「城堡」-> URL 省略 bage，恢复默认非高亮芯片
    await ageGroup.getByRole('button', { name: '城堡', exact: true }).click();
    expect(hashParams(page.url()).get('bage')).toBeNull();
    await expect(targetChip).toHaveText('目标：城堡时代 · 2750 HP');
    await expect(targetChip).not.toHaveClass(/\bsiege-cond-active\b/);

    // 非法 bage=9 静默回落默认时代
    await page.goto('./#/siege?unit=1258&n=1&bldg=117&bage=9');
    await expect.poll(() => hashParams(page.url()).get('bage')).toBeNull();
    await expectMetrics(page, '14', '65', '38.2');

    expect(errors).toEqual([]);
  });

  test('竞技场战术库双深链直达：封建破墙（bage=2 1080 HP）与石墙围圣物（默认城堡 1800 HP）', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/maps?map=arena');
    const tactics = page.getByTestId('map-tactics');
    await expect(tactics).toBeVisible();

    // 封建破墙深链 -> bage=2，9 击 / 40s / 23.5s
    const feudalCard = tactics.locator('[data-tactic-id="arena-feudal-breach"]');
    await feudalCard.getByRole('button', { name: /展开详情/ }).click();
    await feudalCard.getByRole('link', { name: '用此示例计算 · 1 台攻城锤拆封建石墙', exact: true }).click();
    await expect(page).toHaveURL(/#\/siege\?unit=1258&n=1&bldg=117&bage=2$/);
    await expectMetrics(page, '9', '40', '23.5');
    await expect(page.getByTestId('siege-cond-target')).toHaveText('目标：封建时代 · 1080 HP');

    // 石墙围圣物深链 -> 默认城堡，14 击 / 65s / 38.2s
    await page.goto('./#/maps?map=arena');
    const relicCard = page.getByTestId('map-tactics').locator('[data-tactic-id="arena-relic-wall"]');
    await relicCard.getByRole('button', { name: /展开详情/ }).click();
    await expect(relicCard.getByTestId('map-tactic-callout')).toHaveClass(/\bis-info\b/);
    await expect(relicCard.getByTestId('map-tactic-callout')).toContainText('已默认按城堡 1800 HP 结算城堡攻城器拆石墙');
    await relicCard.getByRole('link', { name: '用此示例计算 · 1 台攻城锤拆城堡石墙', exact: true }).click();
    await expect(page).toHaveURL(/#\/siege\?unit=1258&n=1&bldg=117$/);
    await expectMetrics(page, '14', '65', '38.2');
    await expect(page.getByTestId('siege-cond-target')).toHaveText('目标：城堡时代 · 1800 HP');

    expect(errors).toEqual([]);
  });

  for (const [width, theme, query] of [
    [1280, 'light', './#/siege?unit=36&n=1&bldg=82&civ=Portuguese&techs=377'],
    [1280, 'dark', './#/siege?unit=36&n=1&bldg=79&civ=Portuguese&armor=50,51&techs=377'],
    [390, 'light', './#/siege?unit=1258&n=1&bldg=117&civ=Cumans&bage=2'],
    [360, 'light', './#/siege?unit=1746&n=4&bldg=82&civ=Bengalis&techs=67,68,75,377,833'],
    [360, 'dark', './#/siege?unit=36&n=1&bldg=79&civ=Portuguese&armor=50,51&techs=377'],
  ] as const) {
    test(`布局与无障碍 @${width} ${theme}（${query}）`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });

      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto(query);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const root = page.getByTestId('siege-page');
      await expect(page.getByTestId('siege-result')).toBeVisible();

      // 零横向溢出
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      // 零 emoji，全部 SVG 为 Lucide
      expect(await root.innerText()).not.toMatch(EMOJI);
      const icons = root.locator('svg');
      const iconCount = await icons.count();
      expect(iconCount).toBeGreaterThan(0);
      for (let i = 0; i < iconCount; i++) await expect(icons.nth(i)).toHaveClass(/lucide/);

      // 所有 .num:not(input) 与 .nw 单行不折行
      for (const sel of ['.num:not(input)', '.nw'] as const) {
        const nodes = root.locator(sel);
        const count = await nodes.count();
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) await expectSingleLine(nodes.nth(i), `${sel}[${i}]`);
      }

      // 4 枚目标时代按钮单行 4 列且每枚触控区 >= 44x44
      const ageButtons = await page
        .getByTestId('siege-target-age')
        .locator('button.siege-age-btn')
        .evaluateAll((els) =>
          els.map((el) => {
            const rect = el.getBoundingClientRect();
            return { text: (el.textContent ?? '').trim(), top: Math.round(rect.top), width: rect.width, height: rect.height };
          }),
        );
      expect(ageButtons).toHaveLength(4);
      expect(new Set(ageButtons.map((b) => b.top)).size).toBe(1);
      for (const btn of ageButtons) {
        expect(btn.width, btn.text).toBeGreaterThanOrEqual(44);
        expect(btn.height, btn.text).toBeGreaterThanOrEqual(44);
      }

      // Axe WCAG 2A/2AA 零违规
      const violations = (await new AxeBuilder({ page }).include('[data-testid="siege-page"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations;
      expect(violations).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});
