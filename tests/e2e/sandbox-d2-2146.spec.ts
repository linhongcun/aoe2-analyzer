import AxeBuilder from '@axe-core/playwright';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const SUMMARY_ARROW = String.fromCharCode(0x2192);

const RESULT_HASH = '/sandbox?v=1&civ=Franks&age=3&bld=101:2&prod=83:109:1,38:101:2';
const EXPECTED_SHARE_QUERY = 'v=1&civ=Franks&bld=101%3A2&prod=83%3A109%3A1%2C38%3A101%3A2';
const EXPECTED_DUEL_HASH = '#/duel?m=n&a=38.Franks.3.&b=38.Franks.3.39-67-68-81-82&na=6&nb=6';
const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1100, 1101, 1280, 1440] as const;
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

function baseHref(page: Page): string {
  return new URL('./', page.url()).href;
}

function hexToRgb(color: string): string {
  const hex = color.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return color.trim();
  const n = Number.parseInt(hex, 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

async function expectTokenColor(page: Page, selector: string, property: string, token: string, label: string): Promise<void> {
  const [rawToken, actual] = await Promise.all([
    page.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), token),
    page.locator(selector).first().evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property),
  ]);
  expect(actual, label).toBe(hexToRgb(rawToken));
}

async function expectCommonTouchTargets(page: Page, label: string): Promise<void> {
  const bad = await page.locator('#builds button, #builds summary, #builds [role="radio"]').evaluateAll((els) =>
    els
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) return false;
        return rect.width < 43.5 || rect.height < 43.5;
      })
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return `${(el.textContent ?? '').trim().slice(0, 40)} ${Math.round(rect.width)}x${Math.round(rect.height)}`;
      })
      .slice(0, 12),
  );
  expect(bad, label).toEqual([]);
}

const KNOWN_LABEL_MISMATCH_TARGETS = new Set([
  '#bociv',
  '.tl-step[aria-label="20 约 10:26 达到点封人口后立即点击封建时代。"]',
  '.tl-step[aria-label="23 约 10:01 升封途中补建过渡农田衔接自然粮。"]',
  '.tl-step[aria-label="24 约 10:21 升封途中补建过渡农田衔接自然粮。"]',
  '.tl-step[aria-label="27 约 13:26 封建期按城堡配比补充村民。"]',
  '.tl-step[aria-label="28 约 13:51 封建期按城堡配比补充村民。"]',
  '.tl-step[aria-label="51 约 21:06 产地就绪后启动首轮稳态军事训练。"]',
]);

function isKnownLabelMismatch(target: string, html: string): boolean {
  if (target === 'li[data-step="24"] > .tl-step') {
    return html.includes('aria-label="25 约 12:36 到达封建时代，建造核心建筑并推进封建经济。"');
  }
  return KNOWN_LABEL_MISMATCH_TARGETS.has(target);
}

async function collectUnexpectedAxe(page: Page): Promise<{ id: string; target: string }[]> {
  const result = await new AxeBuilder({ page }).include('#builds').withTags(AXE_TAGS).analyze();
  const unexpected: { id: string; target: string }[] = [];
  for (const violation of result.violations) {
    for (const node of violation.nodes) {
      const target = node.target.join(' ');
      if (!(violation.id === 'label-content-name-mismatch' && isKnownLabelMismatch(target, node.html))) {
        unexpected.push({ id: violation.id, target });
      }
    }
  }
  return unexpected;
}

async function expectSandboxAxeOnlyKnown(page: Page, label: string): Promise<void> {
  const unexpected = await collectUnexpectedAxe(page);
  expect(unexpected, `${label}：除现网 CivPicker 与既有带卡点原因步骤的精确节点外不应新增 Axe 违规`).toEqual([]);
}

async function expectStepRowsKeepBaselineGeometry(page: Page, label: string): Promise<void> {
  const bad = await page.locator('.tl-step').evaluateAll((els) =>
    els.flatMap((el, index) => {
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const time = el.querySelector('.t');
      const note = el.querySelector('.n');
      if (!time || !note) return [];
      const timeRect = time.getBoundingClientRect();
      const noteRect = note.getBoundingClientRect();
      const gap = parseFloat(cs.gap);
      const paddingY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const minHeight = parseFloat(cs.minHeight);
      const naturalFloor = Math.max(minHeight, noteRect.height + paddingY);
      const issues: string[] = [];
      if (Math.abs(noteRect.left - timeRect.right - gap) > 1.5) issues.push('说明离开时间列首行');
      if (noteRect.top > timeRect.top + 6) issues.push('说明落入下一 flex 行');
      if (!el.querySelector('.r') && rect.height > naturalFloor + 1.5) issues.push('无卡点行高于自然行盒');
      return issues.length ? [`${index + 1}:${issues.join('/')}`] : [];
    }),
  );
  expect(bad, `${label}：51 个步骤说明不得被序号/时间装饰挤到下一行`).toEqual([]);
}

const BASELINE_STEP_ICON_WIDTH = 20;
const BASELINE_STEP_TIME_WIDTH = 56;
const FIRST_REASON_LINE_STEPS = [20, 23, 24, 25, 27, 28, 51] as const;
const MULTIPLE_REASON_LINE_STEPS = [25] as const;

interface ReasonLineReference {
  plainLineHeight: number;
  iconLineHeight: number;
  firstLineEnvironmentDelta: number;
}

async function measureReasonLineReference(page: Page): Promise<ReasonLineReference> {
  return page.evaluate(() => {
    const makeLine = (withIcon: boolean) => {
      const line = document.createElement('div');
      line.style.display = 'flex';
      line.style.alignItems = 'baseline';
      line.style.gap = '2px';
      line.style.fontSize = '12px';
      line.style.lineHeight = 'inherit';
      if (withIcon) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', '14');
        svg.setAttribute('height', '14');
        svg.setAttribute('aria-hidden', 'true');
        line.appendChild(svg);
      }
      const text = document.createElement('span');
      text.textContent = '独立参照 abc 123';
      line.appendChild(text);
      return { row: line, line };
    };
    const host = document.createElement('div');
    host.setAttribute('data-t', 'd2-reason-line-reference');
    host.style.cssText = 'position:absolute;left:-10000px;top:0;width:800px;visibility:hidden;';
    const plain = makeLine(false);
    const icon = makeLine(true);
    host.append(plain.row, icon.row);
    document.body.appendChild(host);
    const plainLineHeight = plain.line.getBoundingClientRect().height;
    const iconLineHeight = icon.line.getBoundingClientRect().height;
    host.remove();
    return { plainLineHeight, iconLineHeight, firstLineEnvironmentDelta: iconLineHeight - plainLineHeight };
  });
}

function expectPxNear(actual: number, expected: number, message: string, tolerance = 0.8): void {
  expect(Math.abs(actual - expected), `${message}：期望 ${expected}px，实测 ${actual}px`).toBeLessThanOrEqual(tolerance);
}

async function expectStepRowsBaselineBox(page: Page, width: number, label: string): Promise<void> {
  const metrics = await page.locator('.tl-steps').evaluate((steps) => {
    const round = (value: number) => Math.round(value * 100) / 100;
    const unique = (values: number[]) => [...new Set(values.map(round))];
    const result = steps.closest('.cbo-result');
    const rows = [...steps.querySelectorAll('.tl-step')];
    const first = rows[0];
    if (!result || !first) return null;
    const resultRect = result.getBoundingClientRect();
    const resultStyle = getComputedStyle(result);
    const rootStyle = getComputedStyle(document.documentElement);
    const li = first.closest('li');
    const numberAt = (value: string) => parseFloat(value) || 0;
    return {
      rowCount: rows.length,
      rowWidths: unique(rows.map((row) => row.getBoundingClientRect().width)),
      noteLefts: unique(rows.map((row) => row.querySelector('.n')?.getBoundingClientRect().left ?? Number.NaN)),
      timeTextLefts: unique(
        rows.map((row) => {
          const time = row.querySelector('.t');
          if (!time) return Number.NaN;
          return time.getBoundingClientRect().left + numberAt(getComputedStyle(time).paddingLeft);
        }),
      ),
      resultX: resultRect.x,
      resultWidth: resultRect.width,
      resultBorderLeft: numberAt(resultStyle.borderLeftWidth),
      resultBorderRight: numberAt(resultStyle.borderRightWidth),
      liBorderLeft: li ? numberAt(getComputedStyle(li).borderLeftWidth) : 0,
      space2: numberAt(rootStyle.getPropertyValue('--space-2')),
      space3: numberAt(rootStyle.getPropertyValue('--space-3')),
      space4: numberAt(rootStyle.getPropertyValue('--space-4')),
    };
  });
  expect(metrics, `${label}：结果步骤区必须存在`).not.toBeNull();
  if (!metrics) return;
  expect(metrics.rowCount, `${label}：固定样本必须有 51 个步骤`).toBe(51);
  expect(metrics.rowWidths, `${label}：51 个步骤行宽必须一致`).toHaveLength(1);
  expect(metrics.noteLefts, `${label}：51 个说明文字起点必须一致`).toHaveLength(1);
  expect(metrics.timeTextLefts, `${label}：51 个时间文字起点必须一致`).toHaveLength(1);

  const baselineResultPad = width <= 380 ? metrics.space2 : width <= 720 ? metrics.space3 : metrics.space4;
  const baselineStepPad = width <= 720 ? metrics.space3 : metrics.space4;
  const baselineGap = metrics.space3;
  const expectedRowWidth = metrics.resultWidth - metrics.resultBorderLeft - metrics.resultBorderRight - baselineResultPad * 2 - metrics.liBorderLeft;
  const expectedTimeTextLeft =
    metrics.resultX + metrics.resultBorderLeft + baselineResultPad + metrics.liBorderLeft + baselineStepPad + BASELINE_STEP_ICON_WIDTH + baselineGap;
  const expectedNoteLeft = expectedTimeTextLeft + BASELINE_STEP_TIME_WIDTH + baselineGap;

  expectPxNear(metrics.rowWidths[0] ?? 0, expectedRowWidth, `${label}：步骤行可用宽度必须恢复主干预算`);
  expectPxNear(metrics.timeTextLefts[0] ?? 0, expectedTimeTextLeft, `${label}：时间文字起点必须保持主干位置`);
  expectPxNear(metrics.noteLefts[0] ?? 0, expectedNoteLeft, `${label}：说明文字起点必须保持主干位置`);
}

async function expectFixedSampleStepLineContract(page: Page, width: number, label: string, reasonReference: ReasonLineReference): Promise<void> {
  const rows = await page.locator('.tl-step').evaluateAll((els) =>
    els.map((el) => {
      const note = el.querySelector('.n');
      return {
        height: el.getBoundingClientRect().height,
        noteHeight: note?.getBoundingClientRect().height ?? 0,
      };
    }),
  );
  expect(rows, `${label}：固定样本必须有 51 个步骤`).toHaveLength(51);
  const total = rows.reduce((sum, row) => sum + row.height, 0);
  const expectedTotals = new Map([
    [360, 3264.39],
    [375, 2956.89],
    [379, 2956.89],
    [380, 2956.89],
    [381, 2956.89],
    [389, 2956.89],
    [390, 2956.89],
    [720, 2467.64],
    [721, 2508.09],
    [900, 2508.09],
    [901, 2508.09],
    [1100, 2508.09],
    [1101, 2508.09],
    [1280, 2508.09],
    [1440, 2508.09],
  ]);
  const expectedTotal = expectedTotals.get(width);
  expect(expectedTotal, `${label}：该宽度必须有固定样本主干高度基线`).toBeDefined();
  const narrowWidths = [375, 379, 380, 381, 389, 390];
  const sensitive = width === 360 ? [3, 50] : narrowWidths.includes(width) ? [26, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39] : [];
  for (const index of sensitive) {
    const row = rows[index - 1];
    expectPxNear(row?.height ?? 0, 44, `${label}：第 ${index} 步不得因宽度缩减额外换行`, 0.35);
    expectPxNear(row?.noteHeight ?? 0, 24.75, `${label}：第 ${index} 步说明必须保持一行`, 0.35);
  }
  if (narrowWidths.includes(width)) {
    for (const index of [27, 28]) {
      const row = rows[index - 1];
      expectPxNear(row?.height ?? 0, 72.55 + reasonReference.firstLineEnvironmentDelta, `${label}：第 ${index} 步卡点行不得额外换行`, 0.35);
      expectPxNear(row?.noteHeight ?? 0, 24.75, `${label}：第 ${index} 步说明必须保持一行`, 0.35);
    }
  }

  const contributingFirstReasonLines = width <= 720 ? FIRST_REASON_LINE_STEPS.length : MULTIPLE_REASON_LINE_STEPS.length;
  const environmentAdjustedTotal = (expectedTotal ?? 0) + contributingFirstReasonLines * reasonReference.firstLineEnvironmentDelta;
  expectPxNear(total, environmentAdjustedTotal, `${label}：51 行累计高度必须保持主干结构`, 1);
}

async function stepChromeMetrics(page: Page, index: number): Promise<{ height: number; paddingTop: number; prefixWidth: number; circleWidth: number; circleHeight: number }> {
  return page.locator(`[data-step="${index}"] .tl-step`).evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const num = el.querySelector('.i');
    const time = el.querySelector('.t');
    const before = num ? getComputedStyle(num, '::before') : null;
    return {
      height: rect.height,
      paddingTop: parseFloat(cs.paddingTop),
      prefixWidth: (num?.getBoundingClientRect().width ?? 0) + (time?.getBoundingClientRect().width ?? 0),
      circleWidth: parseFloat(before?.width ?? '0'),
      circleHeight: parseFloat(before?.height ?? '0'),
    };
  });
}

async function expectResponsivePass(page: Page, ready: string, label: string): Promise<void> {
  for (const width of MATRIX_WIDTHS) {
    await page.setViewportSize({ width, height: width <= 720 ? 844 : 900 });
    await expect(page.locator(ready).first()).toBeVisible();
    await expectNoHorizontalOverflow(page, `${label} ${width}px 无横向溢出`);
    await expectNoWrappedNums(page, '#builds', `${label} ${width}px 数字与单位不折行`);
    await expectCommonTouchTargets(page, `${label} ${width}px 常用触控目标至少 44×44`);
    await expectSandboxAxeOnlyKnown(page, `${label} ${width}px`);
  }
}

test('D2-1 页头、两段配置、起点到目标摘要与双端生成入口完成态', async ({ page, openHash }) => {
  await openHash('/sandbox', { ready: '[data-testid="cbo-goal-summary"]', viewport: { width: 1280, height: 900 }, waitFonts: true });

  const h1 = page.locator('#builds h1');
  await expect(h1).toHaveText('沙盘');
  await expect(h1).toHaveCSS('font-size', '48px');
  await expect(page.locator('#builds')).toContainText('选好文明与地图，按目标自由推演开局流程与经济曲线。');

  const stepNos = page.locator('.cbo-step-no');
  await expect(stepNos).toHaveText(['1', '2']);
  await expect(stepNos.nth(0)).toHaveAttribute('aria-hidden', 'true');
  await expect(stepNos.nth(0)).toHaveCSS('width', '36px');
  await expect(stepNos.nth(0)).toHaveCSS('height', '36px');
  await expect(page.locator('#cbo-initial-title')).toHaveText('初始情况');
  await expect(page.locator('#cbo-goal-title')).toHaveText('目标情况');
  await expect(page.locator('#cbo-age-title')).toHaveText('目标时代');
  await expect(page.locator('#cbo-prod-title')).toHaveText('持续生产');
  await expect(page.locator('#cbo-buildings-title')).toHaveText('其他目标建筑');
  await expect(page.locator('.cbo-standard-pill')).toHaveText('标准开局');
  await expect(page.locator('.cbo-initial-section')).toContainText('开局时已有的单位、建筑和库存');
  await expect(page.locator('.cbo-goal-section')).toContainText('选择目标时代、持续生产的单位和需要的建筑');

  await expect(page.locator('[data-testid="cbo-goal-summary"] h3').first()).toHaveText(`起点 ${SUMMARY_ARROW} 目标`);
  await expect(page.getByTestId('cbo-time-card')).toContainText('生成后查看');
  await expect(page.getByTestId('cbo-start-target')).toContainText(`3 人 ${SUMMARY_ARROW} 9 人`);
  await expect(page.getByTestId('cbo-start-target')).toContainText(`1 座 ${SUMMARY_ARROW} 1 座`);
  await expect(page.getByTestId('cbo-steady-allocation')).toContainText('稳态分民');
  await expect(page.getByTestId('cbo-steady-allocation')).toContainText('9 人');
  await expect(page.locator('.cbo-manual-cost')).toContainText('未手选');
  await expectTokenColor(page, '.cbo-time-card', 'background-color', '--color-bento-teal', '时间卡使用青色 Bento 令牌');
  await expect(page.locator('.cbo-steady')).toHaveCSS('position', 'sticky');
  const generateBox = await page.locator('.cbo-steady .cbo-generate').boundingBox();
  expect(generateBox?.height).toBe(52);
  await expect(page.locator('.cbo-steady .cbo-generate')).toBeEnabled();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(h1).toHaveCSS('font-size', '32px');
  await expect(page.locator('.bo-catalog-lede')).toBeHidden();
  await expect(stepNos.nth(0)).toHaveCSS('width', '28px');
  await expect(page.locator('.cbo-inline-summary')).toBeVisible();
  await expect(page.getByTestId('cbo-mobile-summary-open')).toBeVisible();
  await expect(page.getByTestId('cbo-mobile-generate')).toBeVisible();
  const mobileGenerateBox = await page.getByTestId('cbo-mobile-generate').boundingBox();
  expect(mobileGenerateBox?.height).toBe(50);
  expect(mobileGenerateBox!.y).toBeLessThanOrEqual(790);
  await expectNoHorizontalOverflow(page, '390px 两段表单无横向溢出');
});

test('D2-2 结果总览带三时代、成功态、键盘步骤与完整复制/PK URL', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash(RESULT_HASH, { ready: '.cbo-result-head', viewport: { width: 1280, height: 900 }, waitFonts: true });

  await expect(page.locator('.cbo-result-head h3')).toHaveText('法兰克 · 城堡 · 标准开局');
  await expect(page.locator('.cbo-result-head .cbo-status')).toHaveText('实算可行');
  await expect(page.locator('.cbo-summary-grid section').nth(0).locator('h4')).toHaveText('到达城堡');
  await expectTokenColor(page, '.cbo-result-head', 'background-color', '--color-bento-dark', '成功态结果总览带为深色令牌底');
  await expectTokenColor(page, '#cbo-result-heading', 'color', '--color-bento-dark-text', '成功态结果标题为深色带白字');

  await expectStepRowsKeepBaselineGeometry(page, '1280 桌面结果');
  const desktopNormalStep = await stepChromeMetrics(page, 2);
  expect(desktopNormalStep.height, '普通步骤行不能退化成 min-height 44px').toBeGreaterThan(44.5);
  expect(desktopNormalStep.paddingTop).toBe(12);
  expect(desktopNormalStep.prefixWidth, '序号布局盒加 64px 时间列不得挤占原说明宽度预算').toBeLessThanOrEqual(76);
  expect(desktopNormalStep.circleWidth).toBe(28);
  expect(desktopNormalStep.circleHeight).toBe(28);
  const desktopBottleneckStep = await stepChromeMetrics(page, 24);
  expect(desktopBottleneckStep.height).toBeGreaterThan(desktopNormalStep.height);

  const reasonReference = await measureReasonLineReference(page);
  for (const width of [360, 375, 379, 380, 381, 389, 390, 720, 721, 900, 901, 1100, 1101, 1280, 1440] as const) {
    await page.setViewportSize({ width, height: width <= 720 ? 844 : 900 });
    await expectStepRowsKeepBaselineGeometry(page, `${width}px 边界结果`);
    await expectFixedSampleStepLineContract(page, width, `${width}px 边界结果`, reasonReference);
    await expectStepRowsBaselineBox(page, width, `${width}px 边界结果`);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expectStepRowsKeepBaselineGeometry(page, '390 移动结果');
  const mobileNormalStep = await stepChromeMetrics(page, 2);
  expect(mobileNormalStep.paddingTop).toBe(8);
  expect(mobileNormalStep.prefixWidth).toBeLessThanOrEqual(76);
  expect(mobileNormalStep.circleWidth).toBe(28);
  expect(mobileNormalStep.height, '390 普通短步骤不得高于桌面自然行高').toBeLessThanOrEqual(desktopNormalStep.height + 1);

  await page.setViewportSize({ width: 1280, height: 900 });
  const expectedShare = `${baseHref(page)}#/sandbox?${EXPECTED_SHARE_QUERY}`;
  await page.locator('.cbo-result-head .cbo-copy').click();
  await expect(page.locator('.cbo-share-status')).toHaveText('已复制方案链接。');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText()), '复制链接必须与现网 canonical URL 逐字一致').toBe(expectedShare);

  const badStep = page.locator('.tl-steps li.is-bad .tl-step').first();
  const badIndex = Number(await badStep.evaluate((el) => el.closest('[data-step]')?.getAttribute('data-step')));
  await badStep.click();
  await expect(badStep).toHaveAttribute('aria-expanded', 'true');
  await badStep.click();
  await expect(badStep).toHaveAttribute('aria-expanded', 'false');
  await badStep.focus();
  await page.keyboard.press('Enter');
  await expect(badStep).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(`[data-step="${badIndex + 1}"] .tl-step`)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(badStep).toHaveAttribute('aria-expanded', 'false');

  await page.getByTestId('cbo-steady-duel-btn').click();
  const goDuel = page.getByTestId('sde-go-duel');
  await expect(goDuel).toBeEnabled();
  await expect(goDuel).toHaveAttribute('href', EXPECTED_DUEL_HASH);
  await goDuel.click();
  await expect(page).toHaveURL(`${baseHref(page)}${EXPECTED_DUEL_HASH}`);

  const ages = [
    { hash: '/sandbox?v=1&civ=Franks&age=2&bld=101:2&prod=83:109:1,38:101:2', title: '法兰克 · 封建 · 标准开局', first: '到达封建' },
    { hash: '/sandbox?v=1&civ=Franks&age=4&bld=101:2&prod=83:109:1,38:101:2', title: '法兰克 · 帝王 · 标准开局', first: '到达帝王' },
  ] as const;
  for (const item of ages) {
    await openHash(item.hash, { ready: '.cbo-result-head', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('.cbo-result-head h3')).toHaveText(item.title);
    await expect(page.locator('.cbo-summary-grid section').nth(0).locator('h4')).toHaveText(item.first);
    await expect(page.locator('.cbo-result-head .cbo-status')).toHaveText('实算可行');
  }
});

test('D2-3 未通过门槛与过期态共用深色总览带，390px 固定条不越界', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/sandbox?v=1&age=2&bld=101:2&prod=83:109:1,448:101:2&ov=fv:14', {
    ready: '.cbo-banner.is-alert',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.locator('.cbo-result-head .cbo-status')).toHaveText('未通过可行性门槛');
  await expectTokenColor(page, '.cbo-result-head', 'background-color', '--color-bento-dark', '未通过门槛结果总览带仍为深色令牌底');
  await expect(page.locator('.cbo-banner.is-alert li')).toHaveCount(5);
  await expect(page.locator('.cbo-result-head .cbo-copy')).toBeDisabled();
  await expect(page.getByTestId('cbo-steady-duel-btn')).toBeDisabled();

  await openHash(RESULT_HASH, { ready: '.cbo-result-head', viewport: { width: 390, height: 844 } });
  await page.locator('.cbo-age-seg .agep-radio').nth(2).click();
  await expect(page.locator('.cbo-result')).toHaveClass(/is-stale/);
  await expect(page.getByTestId('cbo-stale-badge')).toHaveText('方案已过期');
  await expect(page.getByTestId('cbo-stale-banner')).toBeVisible();
  await expectTokenColor(page, '.cbo-result', 'border-top-color', '--color-warn', '过期结果卡保留警示色外框');
  await expectTokenColor(page, '.cbo-result-head', 'border-bottom-color', '--color-warn', '过期总览带底部警示线使用警示令牌');
  await expect(page.locator('.cbo-result-head')).toHaveCSS('border-bottom-width', '3px');
  await expect(page.locator('.cbo-result-head .cbo-copy')).toBeDisabled();
  await expect(page.getByTestId('cbo-steady-duel-btn')).toBeDisabled();

  const staleBar = page.getByTestId('cbo-mobile-stale-bar');
  await expect(staleBar).toBeVisible();
  await expect(staleBar).toHaveCSS('position', 'fixed');
  const barBox = await staleBar.boundingBox();
  expect(barBox).not.toBeNull();
  expect(barBox!.x).toBeGreaterThanOrEqual(0);
  expect(barBox!.x + barBox!.width).toBeLessThanOrEqual(390);
  expect(Math.abs(barBox!.y + barBox!.height - 844)).toBeLessThanOrEqual(1);
  await expectNoHorizontalOverflow(page, '390px 过期态无横向溢出');
});

test.describe('D2-4 加载失败边界', () => {
  test.use({ allowConsoleErrors: true });

  test('逐字文案与 390px 不换行重试胶囊', async ({ page, openHash }) => {
    await page.route(/CustomBuildPlanner(?:-.*\.js|\.tsx)/, (route) => route.abort());
    await openHash('/sandbox', { ready: '.cbo-load-error', viewport: { width: 390, height: 844 } });
    await expect(page.locator('.cbo-load-error span')).toHaveText('自定义开局规划器加载失败，请检查网络后重试。');
    await expect(page.locator('.cbo-load-error')).toHaveAttribute('data-sandbox-replay-state', 'error');
    const retry = page.locator('.cbo-load-error button');
    await expect(retry).toHaveText('重试');
    await expect(retry).toHaveCSS('white-space', 'nowrap');
    const retryBox = await retry.boundingBox();
    expect(retryBox!.height).toBeGreaterThanOrEqual(44);
    expect(retryBox!.x + retryBox!.width).toBeLessThanOrEqual(390);
    await expectNoHorizontalOverflow(page, '390px 加载失败无横向溢出');
  });
});

test('D2-5 十档断点浅深表单与结果：零横溢、数字单行、44px 触控与 Axe', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const theme of ['light', 'dark'] as const) {
    await openHash('/sandbox', { ready: '[data-testid="cbo-adv-toggle"]', viewport: { width: 360, height: 844 }, theme, waitFonts: true });
    await expectResponsivePass(page, '[data-testid="cbo-adv-toggle"]', `${theme} 表单`);
    await openHash(RESULT_HASH, { ready: '.cbo-result-head', viewport: { width: 360, height: 844 }, theme });
    await expectResponsivePass(page, '.cbo-result-head', `${theme} 结果`);
  }

  const firstStep = page.locator('[data-step="0"] .tl-step');
  const originalLabel = await firstStep.getAttribute('aria-label');
  await firstStep.evaluate((el) => el.setAttribute('aria-label', '注入的不匹配名称'));
  const injected = await collectUnexpectedAxe(page);
  if (originalLabel !== null) await firstStep.evaluate((el, label) => el.setAttribute('aria-label', label), originalLabel);
  expect(
    injected.some((x) => x.id === 'label-content-name-mismatch' && (x.target.includes('data-step="0"') || x.target.includes('注入的不匹配名称'))),
    '精确白名单必须能拦住新增步骤行 label-content-name-mismatch',
  ).toBe(true);
});
