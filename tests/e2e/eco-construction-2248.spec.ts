import AxeBuilder from '@axe-core/playwright';
import { expectCriticalThreshold } from './calcDock';
import {
  applyTheme,
  expect,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  pickAge,
  test,
  type Page,
} from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function assertStrictA11y(page: Page, label: string) {
  await expect(page.locator('ul[role="status"], ol[role="status"]'), `${label} 禁止 ul/ol[role=status]`).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).include('main .pane').withTags(AXE_TAGS).analyze();
  expect(
    axe.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })),
    `${label} WCAG 2A/2AA/2.1A/2.1AA 零违规`,
  ).toEqual([]);
}

async function expectInteractiveTargetsAtLeast44(page: Page, scope: string, label: string) {
  const undersized = await page.locator(scope).evaluate((root) => {
    const bad: string[] = [];
    const selector =
      'button, a[href], input:not([type="checkbox"]), textarea, select, summary, label.eco-check, label.construction-check';
    root.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      if (rect.width < 44 || rect.height < 44) {
        const text = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        bad.push(`${el.tagName}:${text}(${rect.width.toFixed(2)}x${rect.height.toFixed(2)})`);
      }
    });
    return bad;
  });
  expect(undersized, label).toEqual([]);
}

async function expectEcoSourceLinkSingleLine44(page: Page, label: string) {
  const link = page.getByRole('link', { name: '查看数据来源', exact: true });
  await expect(link).toBeVisible();
  const metrics = await link.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    const lines: { top: number; bottom: number }[] = [];
    for (const r of rects) {
      if (!lines.some((line) => r.top < line.bottom - 2 && r.bottom > line.top + 2)) lines.push({ top: r.top, bottom: r.bottom });
    }
    return {
      width: rect.width,
      height: rect.height,
      lineCount: lines.length,
      whiteSpace: getComputedStyle(el).whiteSpace,
      horizontalOverflow: el.scrollWidth - el.clientWidth,
    };
  });
  expect(metrics.width, `${label} 查看数据来源宽度`).toBeGreaterThanOrEqual(44);
  expect(metrics.height, `${label} 查看数据来源高度`).toBeGreaterThanOrEqual(44);
  expect(metrics.lineCount, `${label} 查看数据来源单行`).toBe(1);
  expect(metrics.whiteSpace, `${label} 查看数据来源 white-space`).toBe('nowrap');
  expect(metrics.horizontalOverflow, `${label} 查看数据来源无内部横溢`).toBeLessThanOrEqual(1);
}

test('2248-1：经济科技收益单变量、同钟异值、双向极小差额、零采集、缺前置与三种特殊态', async ({ page, openHash }) => {
  await openHash('/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('eco-net')).toHaveText('+496.84 村民秒');
  await expect(page.getByTestId('eco-verdict')).toContainText('已超过投入');
  await expect(page.getByTestId('eco-balance')).toContainText('4:24');
  await expect(page.getByTestId('eco-investment')).toHaveText('354.38 村民秒');
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText('256.85');
  await expect(page.getByTestId('eco-return-btn')).toHaveText('返回采集人数');

  // 单变量 10 到 12 人
  await page.locator('#eco-worker-Wood').fill('12');
  await expect(page.getByTestId('eco-net')).toHaveText('+667.08 村民秒');
  await expect(page.getByTestId('eco-balance')).toContainText('3:44');
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText('308.22');
  await expect(page.getByTestId('eco-resource-Wood')).toContainText('217.25');
  await expect(page.getByTestId('eco-resource-Wood')).toContainText('249.42');
  await expect(page.getByTestId('eco-return-btn')).toHaveText('返回刚改的条件');

  // 回到 10 人测 4 / 4.4 / 5 / 0.25 分钟与双向极小差额
  await page.locator('#eco-worker-Wood').fill('10');
  await page.locator('#eco-minutes').fill('4');
  await expect(page.getByTestId('eco-net')).toHaveText('\u221236.10 村民秒');
  await expect(page.getByTestId('eco-verdict')).toContainText('尚未抵平');
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText('96.04');
  await expect(page.getByTestId('eco-balance')).toContainText('4:24');

  await page.locator('#eco-minutes').fill('4.4');
  await expect(page.getByTestId('eco-net')).toHaveText('\u22120.57 村民秒');
  await expect(page.getByTestId('eco-same-clock-note')).toContainText('264 秒');
  await expect(page.getByTestId('eco-same-clock-note')).toContainText('264.386644 秒');
  await page.getByTestId('eco-method-details').locator('summary').click();
  await expect(page.getByTestId('eco-exact-balance')).toContainText('264.386644 秒');

  await page.locator('#eco-minutes').fill('5');
  await expect(page.getByTestId('eco-net')).toHaveText('+52.72 村民秒');
  await expect(page.getByTestId('eco-verdict')).toContainText('已超过投入');
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText('122.84');

  await page.locator('#eco-minutes').fill('0.25');
  await expect(page.getByTestId('eco-verdict')).toContainText('研究尚未完成');
  await expect(page.getByTestId('eco-window-short')).toContainText('观察期结束时仍在研究');
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText('0.00');
  await expect(page.getByTestId('eco-net')).toHaveText('\u2212354.38 村民秒');
  await expect(page.getByTestId('eco-balance')).toContainText('4:24');

  await page.locator('#eco-minutes').fill('4.40644');
  await expect(page.getByTestId('eco-net')).toHaveText('还差不足 0.01 村民秒');
  await page.locator('#eco-minutes').fill('4.40645');
  await expect(page.getByTestId('eco-net')).toHaveText('多出不足 0.01 村民秒');

  // 返回刚改的条件聚焦观察时长
  await page.getByTestId('eco-return-btn').click();
  await expect(page.locator('#eco-minutes')).toBeFocused();

  // 全 0 无人采集
  await page.locator('#eco-worker-Wood').fill('0');
  await expect(page.getByTestId('eco-verdict')).toContainText('无人采集');
  await expect(page.getByTestId('eco-balance')).toContainText('无有限平衡时间');

  // 城堡时代 12 人伐木观察 2 分钟选弓锯缺双刃斧：拦截且禁复制，点去勾选并手勾恢复
  await page.locator('#eco-worker-Wood').fill('12');
  await page.locator('#eco-minutes').fill('2');
  await pickAge(page, '#eco-age', '3');
  await page.locator('#eco-target').selectOption('203');
  await expect(page.getByRole('alert')).toContainText('双刃斧');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '去勾选双刃斧', exact: true }).click();
  await expect(page.locator('#eco-known-202')).toBeFocused();
  await expect(page.locator('#eco-known-202')).toHaveAttribute('aria-invalid', 'true');
  await page.locator('#eco-known-202').check();
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText('40.95');
  await expect(page.getByTestId('eco-window-labour')).toHaveText('118.21 村民秒');
  await expect(page.getByTestId('eco-investment')).toHaveText('571.69 村民秒');
  await expect(page.getByTestId('eco-balance')).toContainText('6:28');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeEnabled();

  // 已研究、缅甸自动免费、西班牙部分计入
  await openHash('/eco-payoff?civ=Franks&age=2&target=202&known=202&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0', {
    ready: '[data-testid="eco-verdict"]',
  });
  await expect(page.getByTestId('eco-verdict')).toContainText('已研究');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeEnabled();

  await openHash('/eco-payoff?civ=Burmese&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0', {
    ready: '[data-testid="eco-verdict"]',
  });
  await expect(page.getByTestId('eco-verdict')).toContainText('自动免费');

  await openHash('/eco-payoff?civ=Spanish&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0', {
    ready: '[data-testid="eco-verdict"]',
  });
  await expect(page.getByTestId('eco-verdict')).toContainText('仅部分计入');
  await expect(page.getByTestId('eco-net')).toHaveCount(0);
  await expect(page.getByTestId('eco-warnings')).toContainText('西班牙研究科技获得黄金的奖励未计入。');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeEnabled();
});

test('2248-2：多人施工基准与下一人、12/13 滑块隔离、37 人停采回焦、199/200/201、养鱼场与脚踏起重机', async ({
  page,
  openHash,
}) => {
  await openHash('/construction', { ready: '[data-testid="construction-seconds"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('construction-seconds')).toHaveText('12.5 秒');
  await expect(page.getByTestId('construction-work')).toHaveText('50 村民秒');
  await expect(page.getByTestId('construction-saved')).toContainText('早 12.5 秒');
  await expect(page.getByTestId('construction-work-diff')).toContainText('多占 25 村民秒');
  await expect(page.getByTestId('construction-marginal')).toContainText('第 5 人');
  await expect(page.getByTestId('construction-marginal')).toContainText('省 1.79 秒');
  await expect(page.getByTestId('construction-marginal')).toContainText('多占 3.57 村民秒');

  // 5 对 1
  await page.locator('#construction-builders').fill('5');
  await expect(page.getByTestId('construction-seconds')).toHaveText('10.71 秒');
  await expect(page.getByTestId('construction-work')).toHaveText('53.57 村民秒');
  await expect(page.getByTestId('construction-saved')).toContainText('早 14.29 秒');
  await expect(page.getByTestId('construction-work-diff')).toContainText('多占 28.57 村民秒');
  await expect(page.getByTestId('construction-marginal')).toContainText('第 6 人');
  await expect(page.getByTestId('construction-marginal')).toContainText('省 1.34 秒');
  await expect(page.getByTestId('construction-marginal')).toContainText('多占 2.68 村民秒');

  // 4 对 5 与 4 对 4
  await page.locator('#construction-builders').fill('4');
  await page.locator('#construction-baseline').fill('5');
  await expect(page.getByTestId('construction-saved')).toContainText('晚 1.79 秒');
  await expect(page.getByTestId('construction-work-diff')).toContainText('少占 3.57 村民秒');
  await page.locator('#construction-baseline').fill('4');
  await expect(page.getByTestId('construction-saved')).toContainText('持平');
  await expect(page.getByTestId('construction-work-diff')).toContainText('持平');
  await expect(page.getByTestId('construction-row-4')).toContainText('当前');
  await expect(page.getByTestId('construction-row-4')).toContainText('基准');

  // 12 与 13 滑块显隐切换
  await page.locator('#construction-baseline').fill('1');
  await page.locator('#construction-builders').fill('12');
  await expect(page.getByTestId('construction-quick-value')).toHaveText('当前 12 人');
  await expect(page.locator('.construction-quick-slider')).toBeVisible();
  await expect(page.getByTestId('construction-seconds')).toHaveText('5.36 秒');

  await page.locator('#construction-builders').fill('13');
  await expect(page.getByTestId('construction-quick-value')).toHaveText('当前 13 人，超出快捷范围');
  await expect(page.locator('.construction-quick-slider')).toHaveCount(0);
  await expect(page.getByTestId('construction-seconds')).toHaveText('5 秒');

  // 37 人伐木停采与 10 行对照末行回焦
  await page.locator('#construction-builders').fill('37');
  await page.locator('#construction-task').selectOption('wood');
  await expect(page.getByTestId('construction-seconds')).toHaveText('1.92 秒');
  await expect(page.getByTestId('construction-work')).toHaveText('71.15 村民秒');
  await expect(page.getByTestId('construction-forgone-total')).toHaveText('21.47 木材');
  await expect(page.getByTestId('construction-forgone-diff')).toContainText('多停采 13.93 木材');
  await expect(page.locator('[data-testid="construction-rows"] > article')).toHaveCount(10);
  await expect(page.locator('[data-testid="construction-rows"] > article').last()).toContainText('37 人');
  const urlBeforeReturn = page.url();
  await page.getByTestId('construction-return-builders').click();
  await expect(page.locator('#construction-builders')).toBeFocused();
  expect(page.url()).toBe(urlBeforeReturn);

  // 199 极小边际差额、200 上限、201 手填草稿拦截（URL 不提交）vs 冷开 201 坏链锁定
  await page.locator('#construction-task').selectOption('');
  await expect(page.getByTestId('construction-forgone-card')).toHaveCount(0);
  await page.locator('#construction-builders').fill('199');
  await expect(page.getByTestId('construction-seconds')).toHaveText('0.37 秒');
  await expect(page.getByTestId('construction-marginal')).toContainText('省不足 0.01 秒');
  await expect(page.getByTestId('construction-marginal')).toContainText('多占不足 0.01 村民秒');

  await page.locator('#construction-builders').fill('200');
  await expect(page.getByTestId('construction-seconds')).toHaveText('0.37 秒');
  await expect(page.getByTestId('construction-marginal')).toContainText('已达 200 人上限，无法再加人。');

  const urlAt200 = page.url();
  await page.locator('#construction-builders').fill('201');
  await expect(page.locator('#construction-builders')).toHaveValue('201');
  await expect(page.getByTestId('construction-quick-value')).toHaveText('待修正输入');
  await expect(page.locator('.construction-quick-slider')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '施工人数减少一人', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '施工人数增加一人', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  expect(page.url()).toBe(urlAt200);
  await page.locator('#construction-builders').fill('4');
  await expect(page.getByTestId('construction-seconds')).toHaveText('12.5 秒');

  await openHash('/construction?cv=1&building=70&civ=Franks&age=3&techs=&builders=201&baseline=1&tc=1&task=&walk=3&farm=0', {
    ready: '[data-testid="construction-locked-banner"]',
  });
  await expect(page.getByTestId('construction-locked-banner')).toContainText('链接有误，编辑和复制已锁定');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '重置为默认方案', exact: true }).click();
  await expect(page.locator('#construction-builders')).toBeFocused();
  await expect(page.getByTestId('construction-seconds')).toHaveText('12.5 秒');

  // 养鱼场阻断、脚踏起重机实算、黑暗首座 37 人与库曼封建额外城镇中心
  await page.locator('#construction-building').selectOption('199');
  await expect(page.getByRole('alert')).toContainText('养鱼场由渔船建造，无法计算村民工时。');
  await expect(page.getByRole('alert')).not.toContainText('渔栅');
  await page.getByRole('button', { name: '改选建筑', exact: true }).click();
  await expect(page.locator('#construction-building')).toBeFocused();
  await page.locator('#construction-building').selectOption('70');
  await expect(page.getByTestId('construction-seconds')).toHaveText('12.5 秒');

  await page.getByLabel('脚踏起重机', { exact: true }).check();
  await expect(page.getByTestId('construction-single-basis')).toContainText('25 秒');
  await expect(page.getByTestId('construction-single-basis')).toContainText('1.2');
  await expect(page.getByTestId('construction-single-basis')).toContainText('实际单人 20.83 秒');
  await expect(page.getByTestId('construction-seconds')).toHaveText('10.42 秒');

  await openHash('/construction?cv=1&building=109&civ=Franks&age=1&techs=&builders=37&baseline=1&tc=0&task=&walk=3&farm=0', {
    ready: '[data-testid="construction-seconds"]',
  });
  await expect(page.getByTestId('construction-seconds')).toHaveText('11.54 秒');
  await expect(page.getByTestId('construction-tc-note')).toContainText('150 秒');
  await expect(page.getByTestId('construction-tc-note')).toContainText('100 秒');

  await openHash('/construction?cv=1&building=109&civ=Cumans&age=2&techs=&builders=1&baseline=1&tc=1&task=&walk=3&farm=0', {
    ready: '[data-testid="construction-seconds"]',
  });
  await expect(page.getByTestId('construction-seconds')).toHaveText('270 秒');
});

test('2248-3：复制复开（1280 浅 / 390 深）、剪贴板拒绝与迟到异步回执隔离、历史往返', async ({
  page,
  context,
  openHash,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  // 收益页 1280 浅复制并在 390 深复开
  await openHash('/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.locator('#eco-worker-Wood').fill('12');
  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  await expect(page.locator('.calc-dock-note')).toHaveText('方案链接已复制。');
  const ecoLink = await page.evaluate(() => navigator.clipboard.readText());
  await page.setViewportSize({ width: 390, height: 844 });
  await applyTheme(page, 'dark');
  await page.goto(ecoLink);
  await expect(page.locator('#eco-worker-Wood')).toHaveValue('12');
  await expect(page.getByTestId('eco-net')).toHaveText('+667.08 村民秒');
  await expect(page.getByTestId('eco-balance')).toContainText('3:44');

  // 施工页 390 深复制并在 1280 浅复开
  await openHash('/construction', { ready: '[data-testid="construction-seconds"]', viewport: { width: 390, height: 844 }, theme: 'dark' });
  await page.locator('#construction-builders').fill('5');
  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  await expect(page.locator('.calc-dock-note')).toHaveText('方案链接已复制。');
  const conLink = await page.evaluate(() => navigator.clipboard.readText());
  await page.setViewportSize({ width: 1280, height: 900 });
  await applyTheme(page, 'light');
  await page.goto(conLink);
  await expect(page.locator('#construction-builders')).toHaveValue('5');
  await expect(page.getByTestId('construction-seconds')).toHaveText('10.71 秒');

  // 剪贴板拒写手选回退 + 迟到异步回执隔离
  await page.evaluate(() => {
    const win = window as unknown as { __resolveLate?: () => void };
    let callCount = 0;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: () => {
          callCount += 1;
          if (callCount === 1) return Promise.reject(new Error('denied'));
          return new Promise<void>((resolve) => {
            win.__resolveLate = resolve;
          });
        },
      },
    });
  });

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  await expect(page.locator('.calc-dock-note')).toHaveText('自动复制失败，请手动复制完整链接。');
  const manualArea = page.getByRole('textbox', { name: '方案链接', exact: true });
  await expect(manualArea).toBeVisible();
  await expect(manualArea).toBeFocused();

  // 修改输入清空旧反馈与手选框
  await page.locator('#construction-builders').fill('6');
  await expect(page.locator('.calc-dock-note')).toHaveCount(0);
  await expect(manualArea).toHaveCount(0);

  // 触发迟到回执并在其 resolve 前改输入，resolve 后不得覆盖新状态
  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  await page.locator('#construction-builders').fill('7');
  await page.evaluate(() => {
    (window as unknown as { __resolveLate?: () => void }).__resolveLate?.();
  });
  await page.waitForTimeout(50);
  await expect(page.locator('.calc-dock-note')).toHaveCount(0);
});

test('2248-4：跨页联验（短链、#1760 往返、不列颠 TC 与建筑/科技详情出发往返）', async ({ page, openHash }) => {
  // 拜占庭双刃斧短链与持续生产按 #1760 仅传 civ + age 往返
  await openHash('/eco-payoff?civ=Byzantines&target=202&age=2', {
    ready: '[data-testid="eco-net"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('#eco-target')).toHaveValue('202');
  const prodLink = page.getByRole('link', { name: '持续生产工具', exact: true });
  await expect(prodLink).toHaveAttribute('href', '#/production?civ=Byzantines&age=2');
  await prodLink.click();
  await expect(page.getByTestId('production-page')).toBeVisible();
  expect(hashParams(page).get('civ')).toBe('Byzantines');
  expect(hashParams(page).get('age')).toBe('2');
  expect(hashParams(page).get('target')).toBeNull();

  // 从持续生产返回经济科技收益
  const backEco = page.getByRole('link', { name: /经济科技收益/ }).first();
  await backEco.click();
  await expect(page.getByTestId('eco-payoff-page')).toBeVisible();
  expect(hashParams(page).get('civ')).toBe('Byzantines');
  expect(hashParams(page).get('age')).toBe('2');

  // 不列颠城堡城镇中心带 techs=54 与 tc=1：62.5 对 125 秒，返回建筑详情到 #/building/109
  await openHash('/construction?cv=1&building=109&civ=Britons&age=3&techs=54&builders=4&baseline=1&tc=1&task=&walk=3&farm=0', {
    ready: '[data-testid="construction-seconds"]',
  });
  await expect(page.getByTestId('construction-seconds')).toHaveText('62.5 秒');
  await expect(page.getByTestId('construction-saved')).toContainText('早 62.5 秒');
  await page.getByRole('link', { name: '返回建筑详情', exact: true }).click();
  await expect(page).toHaveURL(/#\/building\/109$/);

  // 从建筑详情 #/building/109（#2243）出发进施工再后退
  await openHash('/building/109?civ=Britons&age=3', { ready: '[data-testid="building-construction-entry"]' });
  await page.getByTestId('building-construction-entry').click();
  await expect(page.getByTestId('construction-page')).toBeVisible();
  await expect(page.getByTestId('construction-seconds')).toHaveText('75 秒');
  await page.goBack();
  await expect(page).toHaveURL(/#\/building\/109\?civ=Britons&age=3/);

  // 从科技详情 #/tech/202（#2244）出发进收益再后退
  await openHash('/tech/202', { ready: '#tech h1' });
  const ecoEntry = page.locator('#tech a[href*="/eco-payoff"]').first();
  await expect(ecoEntry).toBeVisible();
  await ecoEntry.click();
  await expect(page.getByTestId('eco-payoff-page')).toBeVisible();
  await expect(page.locator('#eco-target')).toHaveValue('202');
  await page.goBack();
  await expect(page).toHaveURL(/#\/tech\/202/);
});

test('2248-5：360px 步进器边缘不串框与 1280/390 双主题严格 Axe 零违规', async ({ page, openHash }) => {
  // 360px 窄屏步进器边缘点按与无横溢
  await openHash('/eco-payoff', { ready: '[data-testid="eco-net"]', viewport: { width: 360, height: 800 }, waitFonts: true });
  await expectNoHorizontalOverflow(page, 'eco-payoff 360 light');
  await expectNoWrappedNums(page, 'main', 'eco-payoff 360 light');
  const woodInc = page.getByRole('button', { name: '木材村民数增加一人', exact: true });
  await woodInc.scrollIntoViewIfNeeded();
  const incBox = (await woodInc.boundingBox())!;
  expect(incBox.width).toBeGreaterThanOrEqual(44);
  expect(incBox.height).toBeGreaterThanOrEqual(44);
  await woodInc.click({ position: { x: 2, y: 2 } });
  await expect(page.locator('#eco-worker-Wood')).toHaveValue('11');
  await expect(page.locator('#eco-worker-Wood')).not.toBeFocused();
  await expectCriticalThreshold(
    page,
    { title: '#eco-result-title', critical: '.eco-kpi-primary', scope: '#eco-result' },
    'eco 360 步进后临界阈值',
  );

  await openHash('/construction', { ready: '[data-testid="construction-seconds"]', viewport: { width: 360, height: 800 }, waitFonts: true });
  await expectNoHorizontalOverflow(page, 'construction 360 light');
  await expectNoWrappedNums(page, 'main', 'construction 360 light');
  const buildDec = page.getByRole('button', { name: '施工人数减少一人', exact: true });
  await buildDec.scrollIntoViewIfNeeded();
  const decBox = (await buildDec.boundingBox())!;
  expect(decBox.width).toBeGreaterThanOrEqual(44);
  expect(decBox.height).toBeGreaterThanOrEqual(44);
  await buildDec.click({ position: { x: Math.floor(decBox.width) - 2, y: Math.floor(decBox.height) - 2 } });
  await expect(page.locator('#construction-builders')).toHaveValue('3');
  await expect(page.locator('#construction-builders')).not.toBeFocused();

  // 1280 & 390 浅/深双主题严格 Axe 零违规
  const checks = [
    { name: '经济科技收益默认', hash: '/eco-payoff', ready: '[data-testid="eco-net"]' },
    {
      name: '经济科技收益缅甸自动免费',
      hash: '/eco-payoff?civ=Burmese&age=2&target=202&known=&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0',
      ready: '[data-testid="eco-verdict"]',
    },
    { name: '多人施工默认', hash: '/construction', ready: '[data-testid="construction-seconds"]' },
    {
      name: '多人施工 37 人停采',
      hash: '/construction?cv=1&building=70&civ=Franks&age=3&techs=&builders=37&baseline=1&tc=1&task=wood&walk=3&farm=0',
      ready: '[data-testid="construction-forgone-card"]',
    },
  ];
  for (const item of checks) {
    for (const vp of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await openHash(item.hash, { ready: item.ready, viewport: vp, theme: 'light', waitFonts: true });
      await expectNoHorizontalOverflow(page, `${item.name} ${vp.width} light`);
      await expectNoWrappedNums(page, 'main', `${item.name} ${vp.width} light`);
      await assertStrictA11y(page, `${item.name} ${vp.width} light`);
      await applyTheme(page, 'dark');
      await expectNoHorizontalOverflow(page, `${item.name} ${vp.width} dark`);
      await assertStrictA11y(page, `${item.name} ${vp.width} dark`);
    }
  }
});

test('2248-6：范围切换播报、不可用纠错与 360/390 全交互热区回归', async ({ page, openHash }) => {
  await openHash('/construction', { ready: '[data-testid="construction-seconds"]', viewport: { width: 1280, height: 900 } });
  await page.getByLabel('脚踏起重机', { exact: true }).check();
  await pickAge(page, '#construction-age', '2');
  await expect(page.getByTestId('construction-scope-notice')).toHaveText('已重置手选科技。');
  await page.locator('#construction-builders').fill('5');
  await expect(page.getByTestId('construction-scope-notice')).toHaveCount(0);

  await openHash('/construction?cv=1&building=82&civ=Franks&age=3&techs=&builders=4&baseline=1&tc=1&task=&walk=3&farm=0', {
    ready: '[data-testid="construction-seconds"]',
  });
  await pickAge(page, '#construction-age', '2');
  await expect(page.getByTestId('construction-scope-notice')).toHaveText('原建筑不可用，已改为兵营。');

  await openHash('/eco-payoff?civ=Franks&age=2&target=203&known=&distance=3&minutes=10&food=0&wood=10&gold=0&stone=0', {
    ready: '[role="alert"]',
  });
  const changeTarget = page.getByRole('button', { name: '改选科技', exact: true });
  await expect(changeTarget).toBeVisible();
  await changeTarget.click();
  await expect(page.locator('#eco-target')).toBeFocused();

  await openHash('/construction?cv=1&building=82&civ=Franks&age=1&techs=&builders=4&baseline=1&tc=1&task=&walk=3&farm=0', {
    ready: '[role="alert"]',
  });
  await expect(page.locator('#construction-building')).toHaveValue('82');
  const unavailableCastle = page.locator('#construction-building option[value="82"]');
  await expect(unavailableCastle).toHaveText('城堡（当前不可用）');
  await expect(unavailableCastle).toHaveAttribute('disabled', '');

  for (const viewport of [
    { width: 360, height: 844 },
    { width: 390, height: 844 },
  ]) {
    await openHash('/eco-payoff', { ready: '[data-testid="eco-net"]', viewport, waitFonts: true });
    await expectNoHorizontalOverflow(page, `eco-payoff ${viewport.width} source link`);
    await expectNoWrappedNums(page, 'main', `eco-payoff ${viewport.width} source link`);
    await expectInteractiveTargetsAtLeast44(page, 'main .pane', `eco-payoff ${viewport.width} 全交互控件 >= 44x44`);
    await expectEcoSourceLinkSingleLine44(page, `eco-payoff ${viewport.width}`);

    await openHash('/construction', { ready: '[data-testid="construction-seconds"]', viewport, waitFonts: true });
    await expectNoHorizontalOverflow(page, `construction ${viewport.width} touch targets`);
    await expectNoWrappedNums(page, 'main', `construction ${viewport.width} touch targets`);
    await expectInteractiveTargetsAtLeast44(page, 'main .pane', `construction ${viewport.width} 全交互控件 >= 44x44`);
  }
});
