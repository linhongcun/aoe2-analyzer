import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
export const TOTAL_STEPS = 46;

type PracticeClockWindow = Window & {
  __setPracticeClockMs: (ms: number) => void;
  __jumpPracticeClockMs: (ms: number) => void;
  __advancePracticeClockMs: (ms: number) => void;
};

/** 冻结浏览器单调时钟；测试只经显式增量推进，绝不把测试时钟写入产品代码。 */
export async function installFrozenPracticeClock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const originalNow = performance.now.bind(performance);
    const base = originalNow();
    let offset = 0;
    const resetWatchdogBaseline = () => document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(window, '__setPracticeClockMs', {
      value: (ms: number) => {
        offset = Math.max(0, ms);
        resetWatchdogBaseline();
      },
    });
    Object.defineProperty(window, '__jumpPracticeClockMs', {
      value: (ms: number) => {
        offset = Math.max(0, ms);
      },
    });
    Object.defineProperty(window, '__advancePracticeClockMs', {
      value: (ms: number) => {
        offset = Math.max(0, offset + ms);
        resetWatchdogBaseline();
      },
    });
    performance.now = () => base + offset;
  });
}

export async function setPracticeTenth(page: Page, tenth: number, rate: 1 | 4 | 12): Promise<void> {
  const ms = (tenth * 100 + 50) / rate;
  await page.evaluate((value) => (window as PracticeClockWindow).__setPracticeClockMs(value), ms);
}

export async function advancePracticeMs(page: Page, ms: number): Promise<void> {
  await page.evaluate((value) => (window as PracticeClockWindow).__advancePracticeClockMs(value), ms);
}

export async function jumpPracticeMsWithoutWatchdogReset(page: Page, ms: number): Promise<void> {
  await page.evaluate((value) => (window as PracticeClockWindow).__jumpPracticeClockMs(value), ms);
}

export async function startPractice(page: Page, rate: 1 | 4 | 12 = 1): Promise<void> {
  await page.getByTestId('sbx-practice-start').click();
  await expect(page.getByTestId('sbx-practice-panel')).toBeVisible();
  if (rate !== 1) {
    await page.getByTestId(`sbx-practice-rate-${rate}`).click();
    await expect(page.getByTestId(`sbx-practice-rate-${rate}`)).toHaveAttribute('aria-pressed', 'true');
  }
}

export async function confirmCurrentStep(page: Page, displayStepNo: number, total = TOTAL_STEPS, nextDisplayStepNo = displayStepNo + 1): Promise<void> {
  const button = page.getByTestId('sbx-practice-confirm');
  await expect(button).toContainText(`确认第 ${displayStepNo} 步`);
  await button.click();
  if (displayStepNo < total) await expect(button).toContainText(`确认第 ${nextDisplayStepNo} 步`);
}

export async function confirmThrough(page: Page, lastDisplayStepNo: number): Promise<void> {
  for (let step = 1; step <= lastDisplayStepNo; step += 1) await confirmCurrentStep(page, step);
}

export async function setSimulatedVisibility(page: Page, hidden: boolean): Promise<void> {
  await page.locator(':root').evaluate((root, value) => {
    const doc = root.ownerDocument;
    Object.defineProperty(doc, 'visibilityState', { configurable: true, value: value ? 'hidden' : 'visible' });
    Object.defineProperty(doc, 'hidden', { configurable: true, value });
    doc.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  }, hidden);
}


export async function expectPracticeNextLineHealthy(page: Page, label: string): Promise<void> {
  const metrics = await page.locator('.sbx-practice-next').evaluate((el) => {
    const labelEl = el.querySelector('.sbx-practice-next-label');
    const bodyEl = el.querySelector('.sbx-practice-next-body');
    const timeEl = el.querySelector('.sbx-practice-next-time');
    const lr = labelEl?.getBoundingClientRect();
    const br = bodyEl?.getBoundingClientRect();
    const tr = timeEl?.getBoundingClientRect();
    return {
      bodyCount: el.querySelectorAll('.sbx-practice-next-body').length,
      labelWhiteSpace: labelEl ? getComputedStyle(labelEl).whiteSpace : '',
      labelWidth: lr?.width ?? 0,
      labelHeight: lr?.height ?? 999,
      bodyWidth: br?.width ?? 0,
      timeWidth: tr?.width ?? 0,
    };
  });
  expect(metrics, `${label} 接下来行必须保持单一正文 flex 项`).toMatchObject({ bodyCount: 1, labelWhiteSpace: 'nowrap' });
  expect(metrics.labelWidth, `${label} 接下来标签不得竖排成单字列`).toBeGreaterThan(30);
  expect(metrics.labelHeight, `${label} 接下来标签必须为单行`).toBeLessThan(30);
  expect(metrics.bodyWidth, `${label} 接下来正文必须参与横向布局`).toBeGreaterThan(20);
  expect(metrics.timeWidth, `${label} 接下来时刻必须保留`).toBeGreaterThan(20);
}

export async function expectPracticeTextParts(
  page: Page,
  selector: string,
  expected: readonly (readonly [string, string])[],
  label: string,
): Promise<void> {
  const parts = await page.locator(selector).first().evaluate((el) =>
    Array.from(el.children).map((child) => [child.textContent ?? '', child.getAttribute('class') ?? ''] as const),
  );
  expect(parts, `${label} 数字必须准确归属 .num.nw，中文不得误标`).toEqual(expected);
}

export async function expectCurrentPracticeRowHighlight(page: Page, label: string): Promise<void> {
  const style = await page.locator('li.is-practice-current > .tl-step').first().evaluate((el) => {
    const cs = getComputedStyle(el);
    return { backgroundColor: cs.backgroundColor, borderColor: cs.borderColor, boxShadow: cs.boxShadow };
  });
  expect(style.backgroundColor, `${label} 当前行必须有高亮底色`).not.toBe('rgba(0, 0, 0, 0)');
  expect(style.boxShadow, `${label} 当前行必须有左侧高亮指示条`).not.toBe('none');
}


export async function expectPracticeStep20NumericParts(page: Page): Promise<void> {
  await expectPracticeTextParts(
    page,
    '.sbx-practice-eventline',
    [
      ['2 项', 'num nw'],
      ['扣费 ', ''],
      ['10:01.1', 'num nw'],
      [' · 点封建 ', ''],
      ['10:26.1', 'num nw'],
      [' · 到达 ', ''],
      ['12:36.1', 'num nw'],
    ],
    '第 20 步扣费与时刻',
  );
}

export async function expectPracticeStep42GuidanceParts(page: Page): Promise<void> {
  await expectPracticeTextParts(
    page,
    '.sbx-practice-guidance p',
    [
      ['1 人', 'num nw'],
      ['从伐木转去种田。每块用木材 ', ''],
      ['60', 'num nw'],
      ['。', ''],
    ],
    '第 42 步操作提示',
  );
}

export async function expectResultAxeZero(page: Page, label: string): Promise<void> {
  const axe = await new AxeBuilder({ page }).include('.cbo-result').withTags(AXE_TAGS).analyze();
  expect(axe.violations, `${label} .cbo-result Axe WCAG 2A/2AA/2.1A/2.1AA 必须 0 违规`).toEqual([]);
  expect(await page.locator('ul[role="status"], ol[role="status"]').count(), `${label} 严禁 ul/ol role=status`).toBe(0);
}

export async function expectClearDialogAxeZero(page: Page, label: string): Promise<void> {
  const axe = await new AxeBuilder({ page }).include('[data-practice-clear-dialog]').withTags(AXE_TAGS).analyze();
  expect(axe.violations, `${label} 清空弹层 Axe WCAG 2A/2AA/2.1A/2.1AA 必须 0 违规`).toEqual([]);
}

export async function cancelClearAndExpectPreserved(page: Page, countText: string): Promise<void> {
  await page.getByTestId('sbx-practice-clear-cancel').click();
  await expect(page.getByTestId('sbx-practice-clear-dialog')).toHaveCount(0);
  await expect(page.locator('.sbx-practice-progress')).toContainText(countText);
  await expect(page.locator('.sbx-practice-status')).toContainText('已暂停');
}
