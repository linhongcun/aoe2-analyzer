import AxeBuilder from '@axe-core/playwright';
import { toolMatrix } from './helpers/toolMatrix1686';
import { expect, test } from '@playwright/test';

for (const q of ['target=no', 'age=no', 'known=bad', 'age=2&age=3'])
  toolMatrix(`科研坏链 ${q}`, { route: `/eco-payoff?${q}`, ready: '.eco-errors', target: 'eco-result', copy: 'disabled' });
for (const wood of ['17', '0', '-1', '201'])
  toolMatrix(`科研木材人数 ${wood}`, {
    route: '/eco-payoff',
    ready: '#eco-result',
    target: 'eco-result',
    // Only structural decode errors lock sharing; an editable invalid draft can still be copied.
    copy: 'enabled',
    prepare: async (page) => {
      await page.getByLabel('木材村民数', { exact: true }).fill(wood);
      await page.getByLabel('观察时长', { exact: true }).fill('8.5');
      await page.getByLabel('已有独轮推车', { exact: true }).check();
      if (wood === '-1' || wood === '201') {
        await expect(page.getByLabel('木材村民数', { exact: true })).toHaveAttribute('aria-invalid', 'true');
        await expect(page.getByTestId('eco-balance')).toHaveCount(0);
      }
    },
  });

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark'])
    test(`#214 ${theme} @${width} 科研收益、分享、边界与布局`, async ({ page, context }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), theme);
      await page.goto('./#/eco-payoff');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByTestId('eco-balance')).toContainText('从现在起约');
      await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('17');
      await page.getByRole('textbox', { name: '观察时长', exact: true }).fill('8.5');
      await page.getByRole('checkbox', { name: '已有独轮推车', exact: true }).check();
      const gain = await page.getByTestId('eco-gain-Wood').textContent();
      await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
      await expect(page.getByRole('status')).toContainText('方案链接已复制');
      const link = await page.evaluate(() => navigator.clipboard.readText());
      expect(link).toContain('/eco-payoff?');
      await page.goto(link);
      await expect(page.getByRole('textbox', { name: '木材村民数', exact: true })).toHaveValue('17');
      await expect(page.getByRole('checkbox', { name: '已有独轮推车', exact: true })).toBeChecked();
      await expect(page.getByTestId('eco-gain-Wood')).toHaveText(gain!);
      await page.reload();
      await expect(page.getByTestId('eco-gain-Wood')).toHaveText(gain!);
      await page.screenshot({ path: info.outputPath(`eco-payoff214-${theme}-${width}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByRole('textbox', { name: '观察时长', exact: true }).fill('0.1');
      await expect(page.getByTestId('eco-gain-Wood')).toHaveText('0');
      await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('0');
      await expect(page.getByTestId('eco-balance')).toContainText('无有限平衡时间');
      await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('-1');
      await expect(page.getByRole('alert')).toContainText('村民数须为');
      await expect(page.getByTestId('eco-balance')).toHaveCount(0);
      await expect(page.getByRole('textbox', { name: '木材村民数', exact: true })).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByRole('textbox', { name: '木材村民数', exact: true })).toHaveAccessibleDescription(/木材村民数须/);
      await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('10');
      for (const [label, bad, good] of [
        ['观察时长', '0', '10'],
        ['收益单程距离', '-1', '3'],
        ['食物村民数', '-1', '0'],
        ['黄金村民数', '201', '0'],
        ['石料村民数', '1.5', '0'],
      ]) {
        const field = page.getByRole('textbox', { name: label!, exact: true });
        await field.fill(bad!);
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        await expect(field).toHaveAccessibleDescription(/须/);
        const errorId = await field.getAttribute('aria-describedby');
        await expect(page.locator(`#${errorId}`)).toBeVisible();
        if (label === '观察时长') {
          const duration = page.locator(`#${errorId} .num.nw`).filter({ hasText: '120 分钟' });
          await expect(duration).toHaveText('120 分钟');
          const bounds = await duration.boundingBox();
          expect(bounds!.height).toBeLessThanOrEqual(20);
        }
        await field.fill(good!);
        await expect(field).not.toHaveAttribute('aria-invalid', 'true');
        await expect(field).not.toHaveAttribute('aria-describedby');
        await expect(page.locator(`#${errorId}`)).toHaveCount(0);
      }
      await page.goto('./#/eco-payoff?target=no&age=2&age=3');
      await expect(page.getByRole('alert')).toContainText('链接参数');
      await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
      await expect(page.getByRole('textbox', { name: '木材村民数', exact: true })).toBeDisabled();
      await page.getByRole('button', { name: '重置', exact: true }).click();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText('Infinity');
      expect(errors).toEqual([]);
    });

for (const query of ['target=no', 'age=no', 'known=bad', 'age=2&age=3'])
  test(`#214 非法链接 ${query} 不会因无关编辑回落成默认方案`, async ({ page }) => {
    await page.goto('./#/eco-payoff?' + query);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('textbox', { name: '木材村民数', exact: true })).toBeDisabled();
    await expect(page.getByRole('combobox', { name: '待研究科技', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
    await expect(page.getByTestId('eco-balance')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(query.replace(/[?&]/g, '\\$&') + '$'));
    await page.getByRole('button', { name: '重置', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByTestId('eco-balance')).toContainText('从现在起约');
    await expect(page.getByRole('textbox', { name: '木材村民数', exact: true })).toBeEnabled();
  });

test('#214 前置、文明修正、免费与不完整机制状态', async ({ page }) => {
  await page.goto('./#/eco-payoff?age=3&target=203');
  await expect(page.getByRole('alert')).toContainText('缺少前置：双刃斧');
  await page.getByRole('checkbox', { name: '已有双刃斧', exact: true }).check();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('eco-balance')).toContainText('从现在起约');
  await page.getByRole('checkbox', { name: '已有弓锯', exact: true }).check();
  await expect(page.getByTestId('eco-already')).toBeVisible();
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText('0');
  await page.goto('./#/eco-payoff?civ=Vietnamese&target=202&age=2');
  await expect(page.getByTestId('eco-cost-Wood')).toHaveText('0');
  await expect(page.getByTestId('eco-cost-Food')).not.toHaveText('0');
  await expect(page.getByTestId('eco-research-time')).toHaveText('12.5 秒');
  await page.goto('./#/eco-payoff?civ=Burmese&target=202&age=2');
  await expect(page.getByTestId('eco-already')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: '已有双刃斧', exact: true })).toBeDisabled();
  await page.goto('./#/eco-payoff?civ=Wei&target=202&age=2');
  await expect(page.getByTestId('eco-incomplete')).toBeVisible();
  await expect(page.getByTestId('eco-balance')).toContainText('暂不提供');
  await expect(page.locator('body')).toContainText('赠送村民未计入');
  await page.goto('./#/eco-payoff?civ=Franks&target=221&age=4');
  await expect(page.getByRole('alert')).toContainText('不可用');
});

test('#214 生产页与科技详情入口，前后导航保持URL', async ({ page }) => {
  await page.goto('./#/production?civ=Franks&age=3&walk=5&farm=0.5&techs=202&rows=38:101:2');
  const ecoLink = page.getByRole('link', { name: '经济科技收益：固定村民对比研究投入与增量', exact: true });
  await expect(ecoLink).toHaveAttribute('href', '#/eco-payoff?civ=Franks&age=3');
  await expect(page.getByRole('navigation', { name: '相关工具' })).toContainText('沿用当前文明与时代（法兰克 · 城堡时代），不迁移科技与采集距离');
  await ecoLink.click();
  await expect(page.getByRole('heading', { level: 1, name: '经济科技收益' })).toBeVisible();
  await expect(page).toHaveURL(/#\/eco-payoff\?civ=Franks&age=3$/);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.goto('./#/tech/203');
  await page.getByRole('link', { name: '查看经济科技收益与研究投入', exact: true }).click();
  await expect(page.getByRole('combobox', { name: '待研究科技', exact: true })).toHaveValue('203');
  await page.getByRole('checkbox', { name: '已有双刃斧', exact: true }).check();
  const url = page.url();
  const prodLink = page.getByRole('link', { name: '持续生产工具', exact: true });
  await expect(prodLink).toHaveAttribute('href', /^#\/production\?civ=[^&]+&age=3$/);
  await prodLink.click();
  await expect(page.getByTestId('production-page')).toBeVisible();
  await expect(page).toHaveURL(/#\/production\?civ=[^&]+&age=3$/);
  await page.goBack();
  await expect(page).toHaveURL(url);
  await expect(page.getByRole('checkbox', { name: '已有双刃斧', exact: true })).toBeChecked();
  await expect(page.locator('nav.crumbs')).toContainText('经济科技收益');

  // 错误锁定态退回无参关联链接，不透传非法上下文
  await page.goto('./#/eco-payoff?target=no&civ=Franks&age=3');
  await expect(page.getByRole('link', { name: '持续生产工具', exact: true })).toHaveAttribute('href', '#/production');
  await page.goto('./#/production?civ=Franks&age=3&rows=38:101:-1');
  await expect(page.getByRole('link', { name: '经济科技收益：固定村民对比研究投入与增量', exact: true })).toHaveAttribute('href', '#/eco-payoff');

  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: '全局搜索', exact: true }).fill('jingjikejishouyi');
  await expect(page.locator('.cmdk-list [role="option"]').first()).toContainText('经济科技收益');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('eco-payoff-page')).toBeVisible();
});

test('#1473 亚美尼亚骡车科技与波希米亚未研狂热回本（1280 & 360 窄屏不折行无溢出）', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const checkLayout = async (width: number) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const wrapped = await page.locator('main .num, main .nw').evaluateAll((els) =>
      els.flatMap((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const tops = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.top);
        return tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 6 ? [el.textContent] : [];
      }),
    );
    expect(wrapped, `width=${width}`).toEqual([]);
  };

  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./#/eco-payoff?civ=Armenians&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0');
    await expect(page.getByTestId('eco-balance')).toHaveText('从现在起约 3:18');
    await expect(page.getByTestId('eco-gain-Wood')).toHaveText('353.47');
    await expect(page.locator('.eco-warnings')).toHaveCount(0);
    await checkLayout(width);

    await page.goto('./#/eco-payoff?civ=Armenians&age=3&target=203&known=202&distance=3&minutes=10&food=0&wood=12&gold=0&stone=0');
    await expect(page.getByTestId('eco-balance')).toHaveText('从现在起约 4:55');
    await expect(page.getByTestId('eco-gain-Wood')).toHaveText('453.77');
    await expect(page.locator('.eco-warnings')).toHaveCount(0);
    await checkLayout(width);

    await page.goto('./#/eco-payoff?civ=Armenians&age=4&target=182&known=55&distance=3&minutes=10&food=0&wood=0&gold=12&stone=0');
    await expect(page.getByTestId('eco-balance')).toHaveText('从现在起约 6:40');
    await expect(page.getByTestId('eco-gain-Gold')).toHaveText('319.15');
    await expect(page.locator('.eco-warnings')).toHaveCount(0);
    await checkLayout(width);

    await page.goto('./#/eco-payoff?civ=Bohemians&age=3&target=203&known=202&distance=3&minutes=10&food=0&wood=12&gold=0&stone=0');
    await expect(page.getByTestId('eco-balance')).toHaveText('从现在起约 6:28');
    await expect(page.locator('.eco-warnings')).toHaveCount(0);
    await checkLayout(width);
  }
  expect(errors).toEqual([]);
});

test.describe('Issue 1477 印度斯坦大干道纯采金回本评估、基准勾选与科技详情入口', () => {
  const EXTRA_NOTE = '额外未计入收益：圣物 +10%、商路 +10% 与市场交易税降至 10% 属于未计入本次纯采金劳动量回本的额外收益。';
  const GTR_URL = './#/eco-payoff?civ=Hindustanis&age=4&target=506&known=55,182,202,203,221,213,249&distance=3&minutes=10&food=0&wood=0&gold=28&stone=0';

  const checkLayout = async (page: import('@playwright/test').Page, label: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), label).toBe(true);
    const wrapped = await page.locator('main .num, main .nw').evaluateAll((els) =>
      els.flatMap((el) => {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return [];
        const range = document.createRange();
        range.selectNodeContents(el);
        const tops = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => r.top);
        return tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 6 ? [(el.textContent ?? '').trim()] : [];
      }),
    );
    expect(wrapped, label).toEqual([]);
  };

  for (const theme of ['light', 'dark'] as const) {
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
      [360, 760],
    ] as const) {
      test(`UX 图 1/2/5：${theme} @${width}×${height} 大干道完整态、非阻断蓝框对比度与 #/tech/506 入口`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text());
        });

        await page.setViewportSize({ width, height });
        await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), theme);
        await page.goto(GTR_URL);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.getByTestId('eco-payoff-page')).toBeVisible();

        // 下拉末尾第 8 项与基准区末尾「城堡」分组
        const targetSelect = page.getByRole('combobox', { name: '待研究科技', exact: true });
        await expect(targetSelect).toBeVisible();
        const targetOpts = await targetSelect.locator('option').allTextContents();
        expect(targetOpts).toHaveLength(8);
        expect(targetOpts.at(-1)).toBe('大干道（城堡独特科技）');
        const legends = await page.locator('.eco-tech-group legend').allTextContents();
        expect(legends).toEqual(['城镇中心', '伐木场', '采矿场', '城堡']);
        const gtrLabel = page.locator('.eco-tech-group').last().locator('.eco-check');
        await expect(gtrLabel).toContainText('大干道');
        await expect(gtrLabel).toContainText('城堡独特科技');
        expect((await gtrLabel.boundingBox())!.height).toBeGreaterThanOrEqual(44);

        // 完整结果态与蓝色非阻断说明（零橙色阻断）
        await expect(page.getByTestId('eco-lead')).toHaveText('大干道：从现在起约 6:42。');
        await expect(page.getByTestId('eco-balance')).toHaveText('从现在起约 6:42');
        await expect(page.getByTestId('eco-research-time')).toHaveText('40 秒');
        await expect(page.getByTestId('eco-resource-Gold')).toContainText('单村民：25.91 至 28.11 / 分钟');
        await expect(page.getByTestId('eco-gain-Gold')).toHaveText('573.94');
        await expect(page.getByTestId('eco-incomplete')).toHaveCount(0);
        await expect(page.locator('.eco-warnings')).toHaveCount(0);

        const extraNote = page.getByTestId('eco-extra-note');
        await expect(extraNote).toBeVisible();
        await expect(extraNote).toHaveAttribute('role', 'note');
        await expect(extraNote).toHaveText(EXTRA_NOTE);
        await expect(extraNote.locator('.num.nw')).toHaveCount(3);
        const contrastViolations = (await new AxeBuilder({ page }).include('[data-testid="eco-extra-note"]').withRules(['color-contrast']).analyze())
          .violations;
        expect(contrastViolations, `${theme}@${width}`).toEqual([]);
        await checkLayout(page, `gtr-${theme}-${width}`);

        // UX 图 5：#/tech/506 跳链入口、触控高度与落地态（DetailSource 保持原样）
        await page.goto('./#/tech/506');
        await expect(page.locator('#tech h1')).toBeVisible();
        const entry = page.getByRole('link', { name: '查看经济科技收益与研究投入', exact: true });
        await expect(entry).toBeVisible();
        await expect(entry).toHaveAttribute('href', '#/eco-payoff?civ=Hindustanis&target=506&age=3');
        expect((await entry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await expect(page.locator('.detail-source')).toContainText(
          '本页不逐条模拟属性；持续生产、市场与圣物收益工具已采用固定数据编码，其余效果以游戏说明为准',
        );
        await checkLayout(page, `tech506-${theme}-${width}`);

        await entry.click();
        await expect(page.getByTestId('eco-payoff-page')).toBeVisible();
        await expect(page.getByRole('alert')).toHaveCount(0);
        await expect(page.getByTestId('eco-extra-note')).toBeVisible();
        await expect(page.getByTestId('eco-resource-Gold')).toContainText('单村民：17.74 至 19.09 / 分钟');
        await expect(page.getByTestId('eco-balance')).toContainText('零人数或无增益，无有限平衡时间');
        await page.getByRole('textbox', { name: '黄金村民数', exact: true }).fill('28');
        await expect(page.getByTestId('eco-balance')).toContainText('从现在起约');
        await checkLayout(page, `tech506-landed-${theme}-${width}`);
        expect(errors).toEqual([]);
      });
    }
  }

  test('UX 图 3/4：对照魏阻断态、基准勾选 506 评估 182 与 already 态、非印度斯坦与封建时代不可用报错', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    // UX 图 3 上：魏橙色阻断对照
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('./#/eco-payoff?civ=Wei&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0');
    await expect(page.getByTestId('eco-incomplete')).toBeVisible();
    await expect(page.getByTestId('eco-balance')).toHaveText('机制未完整核实，暂不提供');
    await expect(page.getByTestId('eco-extra-note')).toHaveCount(0);

    // UX 图 3 下左：基准勾选大干道后评估钻井采金法 182
    await page.goto('./#/eco-payoff?civ=Hindustanis&age=4&target=182&known=55,202,203,221,213,249,506&distance=3&minutes=10&food=0&wood=0&gold=28&stone=0');
    await expect(page.getByRole('checkbox', { name: '已有大干道', exact: true })).toBeChecked();
    await expect(page.getByTestId('eco-balance')).toHaveText('从现在起约 3:28');
    await expect(page.getByTestId('eco-resource-Gold')).toContainText('单村民：24.94 至 28.11 / 分钟');
    await expect(page.getByTestId('eco-extra-note')).toHaveCount(0);

    // UX 图 3 下右：已研究 506 且目标切为 506 进入标准 already 态
    await page.getByRole('combobox', { name: '待研究科技', exact: true }).selectOption('506');
    await expect(page.getByTestId('eco-already')).toBeVisible();
    await expect(page.getByTestId('eco-lead')).toHaveText('大干道：已研究，无新增投入。');
    await expect(page.getByTestId('eco-extra-note')).toHaveCount(0);

    // UX 图 4：拜占庭帝王 & 印度斯坦封建携带 target=506&known=506（含 360 窄屏核对）
    for (const [width, height, query] of [
      [1280, 800, 'civ=Byzantines&age=4&target=506&known=506&distance=3&minutes=10&food=0&wood=0&gold=28&stone=0'],
      [360, 760, 'civ=Hindustanis&age=2&target=506&known=506&distance=3&minutes=10&food=0&wood=0&gold=28&stone=0'],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(`./#/eco-payoff?${query}`);
      const targetSelect = page.getByRole('combobox', { name: '待研究科技', exact: true });
      await expect(targetSelect).toBeVisible();
      const optTexts = await targetSelect.locator('option').allTextContents();
      expect(optTexts.at(-1)).toBe('大干道（当前不可用）');
      expect(optTexts.join('|')).not.toContain('无效科技：506');
      expect(await page.locator('.eco-tech-group legend').allTextContents()).not.toContain('城堡');
      const alert = page.getByRole('alert');
      await expect(alert).toContainText('大干道在当前文明或时代不可用。');
      await expect(alert).toContainText('已有科技「大干道」在当前文明或时代不可用。');
      await checkLayout(page, `unavail-${width}`);

      const clearBtn = page.getByRole('button', { name: '清除不可用的已有科技', exact: true });
      await expect(clearBtn).toBeVisible();
      await clearBtn.click();
      await expect(alert).not.toContainText('已有科技「大干道」');
      await expect(alert).toContainText('大干道在当前文明或时代不可用。');
    }

    // 真正非法科技号仍保留「无效科技：999999」
    await page.goto('./#/eco-payoff?civ=Byzantines&age=4&target=999999');
    await expect(page.getByRole('combobox', { name: '待研究科技', exact: true }).locator('option').first()).toHaveText('无效科技：999999');
    await expect(page.getByRole('alert')).toContainText('请选择支持的伐木、采金、采石或适用文明采集科技作为目标。');
    expect(errors).toEqual([]);
  });
});
