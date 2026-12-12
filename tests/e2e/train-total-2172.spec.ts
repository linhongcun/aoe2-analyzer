import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, test, type Page } from './fixtures';
import { measureStepper, type ElementDesc, type ScanDirection } from './train-total-2172-hit';

const ROUTE = '/production?mode=train-total&civ=Chinese&age=4&units=83:2';
const PAIR_ROUTE = '/production?mode=train-total&civ=Tupi&age=4&units=2579:3';
const MULTI_ROUTE = '/production?mode=train-total&civ=Chinese&age=4&units=83:2,83:3';
const HIT_WIDTHS = [900, 901, 899, 902, 390, 1280] as const;
const HIT_THEMES = ['light', 'dark'] as const;
const CLICK_WIDTHS = [900, 901] as const;

type ThemeName = (typeof HIT_THEMES)[number];
type TapEvent = { type: string; x: number; y: number; target: ElementDesc | null; active: ElementDesc | null };
type TapWindow = Window & { __trainTotal2172Events?: TapEvent[]; __trainTotal2172DenyClipboard?: boolean };

async function prepareHitScenario(page: Page, openHash: (hash: string, opts?: object) => Promise<void>, width: number, theme: ThemeName) {
  await openHash(ROUTE, { ready: '[data-testid="train-total-result"]', viewport: { width, height: 900 }, theme, waitFonts: true });
  if (width <= 720)
    await page
      .locator('.train-total-page .train-total-row .qty-stepper')
      .first()
      .evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  else await page.evaluate(() => window.scrollTo(0, 0));
}

function expectScan(scan: ScanDirection, label: string) {
  expect(scan.error, `${label} 扫描完成`).toBeUndefined();
  expect(scan.adjacentRepresentable, `${label} 最后命中与首个未命中相邻可表示`).toBe(true);
  expect(scan.rehitAfterMiss, `${label} 未命中后不得再次命中`).toBe(false);
  expect(scan.verifyLastHitHit, `${label} 最后命中复验`).toBe(true);
  expect(scan.verifyFirstMissHit, `${label} 首个未命中复验`).toBe(false);
}

test('2172 连续命中：六个宽度双主题的减号、输入框、加号下界均不少于 44 CSS px', async ({ page, openHash }, testInfo) => {
  test.setTimeout(180_000);
  const report: unknown[] = [];
  for (const width of HIT_WIDTHS) {
    for (const theme of HIT_THEMES) {
      await prepareHitScenario(page, openHash, width, theme);
      const measured = await measureStepper(page);
      const label = `${width}px ${theme}`;
      report.push({ width, theme, ...measured });
      expect(measured.devicePixelRatio, `${label} DPR`).toBe(1);
      expect(measured.visualViewportScale, `${label} 缩放`).toBe(1);
      expect(measured.styles.overflow, `${label} 解除组内裁切`).toBe('visible');
      expect(measured.styles.columnGap, `${label} 两侧 1px 间隔`).toBe('1px');
      expect(measured.styles.decrementBorderRight, `${label} 减号内侧边线移除`).toBe('0px');
      expect(measured.styles.incrementBorderLeft, `${label} 加号内侧边线移除`).toBe('0px');
      expect(measured.styles.inputBoxShadow, `${label} 输入框两侧分隔线`).not.toBe('none');
      expect(measured.targets.map((target) => target.key)).toEqual(['decrement', 'input', 'increment']);
      for (const target of measured.targets) {
        const item = `${label} ${target.key}`;
        expect(target.rect.width, `${item} 布局宽`).toBeGreaterThanOrEqual(44);
        expect(target.rect.height, `${item} 布局高`).toBeGreaterThanOrEqual(44);
        expect(target.horizontal.widthLower, `${item} 未舍入连续命中宽下界`).toBeGreaterThanOrEqual(44);
        expect(target.vertical.heightLower, `${item} 未舍入连续命中高下界`).toBeGreaterThanOrEqual(44);
        expect(target.horizontal.thresholdCrossed, `${item} 横向不得跨 44 阈值`).toBe(false);
        expect(target.vertical.thresholdCrossed, `${item} 纵向不得跨 44 阈值`).toBe(false);
        for (const scan of [target.horizontal.negative, target.horizontal.positive]) {
          expectScan(scan, `${item} 水平`);
          expect(scan.firstMissTarget?.className ?? '', `${item} 水平首个未命中不得落到相邻子控件`).not.toMatch(/qty-stepper-(btn|input)/);
        }
        for (const scan of [target.vertical.negative, target.vertical.positive]) expectScan(scan, `${item} 垂直`);
      }
    }
  }
  await testInfo.attach('2172-hit-measurements.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
});

const ABSOLUTE_POINTS: Record<(typeof CLICK_WIDTHS)[number], { y: number; entries: [string, number][] }> = {
  900: {
    y: 738,
    entries: [
      ['abs-left-edge', 522],
      ['abs-middle', 544],
      ['abs-left-neighbor', 564],
      ['abs-old-failure', 565],
      ['abs-input-neighbor', 566],
    ],
  },
  901: {
    y: 789,
    entries: [
      ['abs-left-edge', 297],
      ['abs-middle', 319],
      ['abs-left-neighbor', 339],
      ['abs-old-failure', 340],
      ['abs-input-neighbor', 341],
    ],
  },
};

async function resetPointerScenario(page: Page, openHash: (hash: string, opts?: object) => Promise<void>, width: number, theme: ThemeName) {
  await openHash(ROUTE, { ready: '[data-testid="train-total-result"]', viewport: { width, height: 900 }, theme, waitFonts: true });
  await expect(page.locator('#train-total-qty-0')).toHaveValue('2');
  await expect(page.getByTestId('train-total-resource-Food')).toContainText('100');
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    (window as TapWindow).__trainTotal2172Events = [];
    window.scrollTo(0, 0);
  });
}

test('2172 实点序列：900/901 双主题旧误点改回减号，输入两侧不改量，加号正常计费', async ({ page, openHash }, testInfo) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const win = window as TapWindow;
    win.__trainTotal2172Events = [];
    const describe = (el: Element | null): ElementDesc | null => {
      if (!el) return null;
      const control = el.closest('.qty-stepper-btn,.qty-stepper-input,.qty-stepper');
      const one = (item: Element): ElementDesc => ({
        tag: item.tagName,
        id: item.id || '',
        className: typeof item.className === 'string' ? item.className : String(item.className ?? ''),
        aria: item.getAttribute('aria-label'),
      });
      return { ...one(el), control: control ? one(control) : null };
    };
    for (const type of ['pointerdown', 'pointerup', 'click', 'focusin', 'focusout']) {
      document.addEventListener(
        type,
        (event) => {
          const mouse = event as MouseEvent;
          win.__trainTotal2172Events?.push({
            type,
            x: mouse.clientX ?? 0,
            y: mouse.clientY ?? 0,
            target: describe(event.target instanceof Element ? event.target : null),
            active: describe(document.activeElement),
          });
        },
        true,
      );
    }
  });
  const report: unknown[] = [];
  for (const width of CLICK_WIDTHS) {
    for (const theme of HIT_THEMES) {
      await resetPointerScenario(page, openHash, width, theme);
      const rects = await page
        .locator('.train-total-page .train-total-row .qty-stepper')
        .first()
        .evaluate((group) => {
          const read = (el: Element) => {
            const rect = el.getBoundingClientRect();
            return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
          };
          return { dec: read(group.children[0]!), input: read(group.children[1]!), inc: read(group.children[2]!) };
        });
      const decY = (rects.dec.top + rects.dec.bottom) / 2;
      const inputY = (rects.input.top + rects.input.bottom) / 2;
      const incY = (rects.inc.top + rects.inc.bottom) / 2;
      type ExpectedTarget = 'decrement' | 'input' | 'increment' | 'group';
      type ClickPoint = { name: string; x: number; y: number; expect: ExpectedTarget; preset?: 'one' };
      const controlPoint = (key: 'dec' | 'input' | 'inc', name: string, x: number, y: number, expect: ExpectedTarget, preset?: 'one'): ClickPoint => ({
        name: `${key}-${name}`,
        x,
        y,
        expect,
        preset,
      });
      const points: ClickPoint[] = [
        ...ABSOLUTE_POINTS[width].entries.map(([name, x]) => ({
          name,
          x,
          y: ABSOLUTE_POINTS[width].y,
          expect: name === 'abs-input-neighbor' ? ('input' as const) : ('decrement' as const),
        })),
        controlPoint('dec', 'center', (rects.dec.left + rects.dec.right) / 2, decY, 'decrement'),
        controlPoint('dec', 'left-inner-0.125', rects.dec.left + 0.125, decY, 'decrement'),
        controlPoint('dec', 'right-inner-0.125', rects.dec.right - 0.125, decY, 'decrement'),
        controlPoint('dec', 'right-inner-0.5', rects.dec.right - 0.5, decY, 'decrement'),
        controlPoint('dec', 'right-inner-0.75', rects.dec.right - 0.75, decY, 'decrement'),
        controlPoint('dec', 'top-inner-0.0625', (rects.dec.left + rects.dec.right) / 2, rects.dec.top + 0.0625, 'decrement'),
        controlPoint('dec', 'bottom-inner-0.0625', (rects.dec.left + rects.dec.right) / 2, rects.dec.bottom - 0.0625, 'decrement'),
        controlPoint('input', 'center', (rects.input.left + rects.input.right) / 2, inputY, 'input'),
        controlPoint('input', 'left-inner-0.125', rects.input.left + 0.125, inputY, 'input'),
        controlPoint('input', 'right-inner-0.125', rects.input.right - 0.125, inputY, 'input'),
        controlPoint('input', 'top-inner-0.0625', (rects.input.left + rects.input.right) / 2, rects.input.top + 0.0625, 'input'),
        controlPoint('input', 'bottom-inner-0.0625', (rects.input.left + rects.input.right) / 2, rects.input.bottom - 0.0625, 'input'),
        controlPoint('inc', 'center', (rects.inc.left + rects.inc.right) / 2, incY, 'increment'),
        controlPoint('inc', 'left-inner-0.125-from-one', rects.inc.left + 0.125, incY, 'increment', 'one'),
        controlPoint('inc', 'center-from-one', (rects.inc.left + rects.inc.right) / 2, incY, 'increment', 'one'),
        controlPoint('inc', 'right-inner-0.125', rects.inc.right - 0.125, incY, 'increment'),
        controlPoint('inc', 'top-inner-0.0625', (rects.inc.left + rects.inc.right) / 2, rects.inc.top + 0.0625, 'increment'),
        controlPoint('inc', 'bottom-inner-0.0625', (rects.inc.left + rects.inc.right) / 2, rects.inc.bottom - 0.0625, 'increment'),
        controlPoint('dec', 'right-boundary-minus-0.0625', rects.dec.right - 0.0625, decY, 'decrement'),
        controlPoint('dec', 'right-boundary-exact', rects.dec.right, decY, 'group'),
        controlPoint('dec', 'right-boundary-plus-0.0625', rects.dec.right + 0.0625, decY, 'input'),
        controlPoint('input', 'right-boundary-minus-0.0625', rects.input.right - 0.0625, inputY, 'input'),
        controlPoint('input', 'right-boundary-exact', rects.input.right, inputY, 'group'),
        controlPoint('input', 'right-boundary-plus-0.0625', rects.input.right + 0.0625, inputY, 'increment'),
      ];
      for (const point of points) {
        await resetPointerScenario(page, openHash, width, theme);
        if (point.preset === 'one') {
          await page.getByRole('button', { name: '兵种 1 数量减 1', exact: true }).click();
          await expect(page.locator('#train-total-qty-0')).toHaveValue('1');
          await page.evaluate(() => {
            (window as TapWindow).__trainTotal2172Events = [];
          });
        }
        await page.mouse.click(point.x, point.y);
        const expectedQty = point.expect === 'decrement' ? '1' : point.expect === 'increment' ? (point.preset === 'one' ? '2' : '3') : '2';
        const expectedFood = expectedQty === '1' ? '50' : expectedQty === '2' ? '100' : '150';
        await expect(page.locator('#train-total-qty-0'), `${width} ${theme} ${point.name} 数量`).toHaveValue(expectedQty);
        await expect(page.locator('.train-total-mini').first()).toContainText(new RegExp(`小计\\s*${expectedFood}`));
        await expect(page.getByTestId('train-total-resource-Food')).toContainText(expectedFood);
        if (point.expect === 'decrement') {
          await expect
            .poll(async () => page.evaluate(() => document.activeElement?.tagName), { message: `${width} ${theme} ${point.name} 禁用焦点退出` })
            .toBe('BODY');
        }
        const outcome = await page.evaluate(() => {
          const active = document.activeElement;
          const mini = document.querySelector('.train-total-mini');
          return {
            events: (window as TapWindow).__trainTotal2172Events ?? [],
            active: active ? { tag: active.tagName, id: active.id, aria: active.getAttribute('aria-label') } : null,
            mini: mini?.textContent ?? '',
          };
        });
        const down = outcome.events.find((event) => event.type === 'pointerdown');
        const click = outcome.events.find((event) => event.type === 'click');
        const expectedControl =
          point.expect === 'input'
            ? '兵种 1 训练数量'
            : point.expect === 'increment'
              ? '兵种 1 数量加 1'
              : point.expect === 'decrement'
                ? '兵种 1 数量减 1'
                : null;
        expect(down?.target?.control?.aria ?? null, `${width} ${theme} ${point.name} pointerdown 目标`).toBe(expectedControl);
        expect(click?.target?.control?.aria ?? null, `${width} ${theme} ${point.name} click 目标`).toBe(expectedControl);
        expect(
          outcome.events.filter((event) => event.type === 'click'),
          `${width} ${theme} ${point.name} 最多一次 click`,
        ).toHaveLength(1);
        if (point.expect === 'group') {
          expect(down?.target?.control?.className, `${width} ${theme} ${point.name} 分隔归属`).toBe('qty-stepper');
          expect(outcome.active?.tag, `${width} ${theme} ${point.name} 分隔不聚焦`).toBe('BODY');
        }
        if (point.expect === 'input') expect(outcome.active?.id, `${width} ${theme} ${point.name} 输入框焦点`).toBe('train-total-qty-0');
        if (point.expect === 'increment') expect(outcome.active?.aria, `${width} ${theme} ${point.name} 加号焦点`).toBe('兵种 1 数量加 1');
        if (point.expect === 'decrement') {
          expect(outcome.active?.tag, `${width} ${theme} ${point.name} 禁用后失焦`).toBe('BODY');
          expect(
            outcome.events.some((event) => event.type === 'focusin' && event.target?.control?.aria === '兵种 1 数量减 1'),
            `${width} ${theme} ${point.name} 减号先获焦`,
          ).toBe(true);
        }
        report.push({ width, theme, point, rects, outcome });
      }
    }
  }
  await testInfo.attach('2172-pointer-events.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
});

test('2172 键盘、禁用、占位与手填纠错保持原语义', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const theme of HIT_THEMES) {
    await openHash(ROUTE, { ready: '[data-testid="train-total-result"]', viewport: { width: 901, height: 900 }, theme, waitFonts: true });
    const input = page.locator('#train-total-qty-0');
    const dec = page.getByRole('button', { name: '兵种 1 数量减 1', exact: true });
    const inc = page.getByRole('button', { name: '兵种 1 数量加 1', exact: true });
    const food = page.getByTestId('train-total-resource-Food');
    await expect(input).toHaveAttribute('placeholder', '1–1000');
    const placeholderStyle = await input.evaluate((el) => {
      const style = getComputedStyle(el, '::placeholder');
      return { fontSize: style.fontSize, fontWeight: style.fontWeight, color: style.color };
    });
    expect(placeholderStyle.fontSize, `${theme} 占位字号`).toBe('13px');
    expect(placeholderStyle.fontWeight, `${theme} 占位字重`).toBe('400');
    await expect(input).toHaveAttribute('inputmode', 'numeric');
    await expect(input).toHaveAttribute('aria-label', '兵种 1 训练数量');

    await dec.focus();
    await expect(dec).toBeFocused();
    const focusStyle = await dec.evaluate((el) => {
      const style = getComputedStyle(el);
      return { outlineWidth: style.outlineWidth, outlineOffset: style.outlineOffset, groupShadow: getComputedStyle(el.parentElement!).boxShadow };
    });
    expect(focusStyle).toMatchObject({ outlineWidth: '2px', outlineOffset: '-3px' });
    expect(focusStyle.groupShadow).not.toBe('none');
    await page.keyboard.press('Tab');
    await expect(input).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(inc).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(input).toBeFocused();

    await dec.focus();
    await page.keyboard.press('Enter');
    await expect(input).toHaveValue('1');
    await expect(dec).toBeDisabled();
    await expect(food).toContainText('50');
    await inc.focus();
    await page.keyboard.press('Space');
    await expect(input).toHaveValue('2');
    await expect(food).toContainText('100');

    for (const raw of ['', 'abc']) {
      await input.fill(raw);
      await expect(input).toHaveValue(raw);
      if (raw === '') await expect(dec).toBeDisabled();
      else await expect(dec).toBeEnabled();
      await inc.click();
      await expect(input, `${theme} ${JSON.stringify(raw)} 加号纠错`).toHaveValue('1');
      await expect(food).toContainText('50');
    }
    await input.fill('1e2');
    await inc.click();
    await expect(input, `${theme} 科学计数法加号纠错`).toHaveValue('1');
    await input.fill('1.5');
    await inc.click();
    await expect(input).toHaveValue('2');
    await dec.click();
    await expect(input).toHaveValue('1');
    await input.fill('1001');
    await expect(inc).toBeDisabled();
    await dec.click();
    await expect(input).toHaveValue('1000');
    await expect(inc).toBeDisabled();
    await expect(food).toContainText('50,000');
    await input.fill('0');
    await inc.click();
    await expect(input).toHaveValue('1');

    await input.fill('1,5');
    await expect(input).toHaveAttribute('aria-describedby', 'train-total-row-error-0');
    await expect(page.locator('#train-total-row-error-0')).toContainText('训练数量须为 1–1000 的整数');
    await input.fill('');
    await expect(page.locator('#train-total-row-error-0')).toContainText('请填写训练数量');
    await input.fill('abc');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAttribute('aria-describedby', 'train-total-row-error-0');
    await expect(page.locator('#train-total-row-error-0')).toContainText('训练数量须为 1–1000 的整数');
    await input.fill('2');
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('train-total-result')).toContainText('1 行计入');
  }
});

test('2172 成对计费、多行独立、复制重开、拒写回退与局部无障碍', async ({ page, context, openHash }) => {
  test.setTimeout(120_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    const original = navigator.clipboard.writeText.bind(navigator.clipboard);
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: (text: string) => {
        if ((window as TapWindow).__trainTotal2172DenyClipboard) return Promise.reject(new DOMException('denied by test', 'NotAllowedError'));
        return original(text);
      },
    });
  });

  await openHash(PAIR_ROUTE, { ready: '[data-testid="train-total-result"]', viewport: { width: 901, height: 900 }, theme: 'light', waitFonts: true });
  const pairInput = page.locator('#train-total-qty-0');
  const pairDec = page.getByRole('button', { name: '兵种 1 数量减 2', exact: true });
  const pairInc = page.getByRole('button', { name: '兵种 1 数量加 2', exact: true });
  await expect(pairInput).toHaveAttribute('placeholder', '2–1000');
  await expect(page.locator('[data-t="train-total-pair-hint"]')).toContainText('填了 3 只：按 2 对计费，实得 4 只');
  await expect(page.getByTestId('train-total-resource-Wood')).toContainText('80');
  await expect(page.getByTestId('train-total-resource-Gold')).toContainText('90');
  await pairDec.click();
  await expect(pairInput).toHaveValue('2');
  await expect(page.getByTestId('train-total-resource-Wood')).toContainText('40');
  await openHash(PAIR_ROUTE, { ready: '[data-testid="train-total-result"]' });
  await pairInc.click();
  await expect(pairInput).toHaveValue('4');
  await expect(page.getByTestId('train-total-resource-Wood')).toContainText('80');
  await pairInput.fill('5');
  await expect(page.locator('[data-t="train-total-pair-hint"]')).toContainText('填了 5 只：按 3 对计费，实得 6 只');
  await expect(page.getByTestId('train-total-resource-Wood')).toContainText('120');
  await expect(page.getByTestId('train-total-resource-Gold')).toContainText('135');

  await openHash(MULTI_ROUTE, { ready: '[data-testid="train-total-result"]', viewport: { width: 901, height: 900 }, theme: 'dark', waitFonts: true });
  await expect(page.getByTestId('train-total-row')).toHaveCount(2);
  await expect(page.getByTestId('train-total-resource-Food')).toContainText('250');
  await expect(page.locator('#train-total-qty-0')).toHaveAttribute('placeholder', '1–1000');
  await page.getByRole('button', { name: '兵种 2 数量减 1', exact: true }).click();
  await expect(page.locator('#train-total-qty-0')).toHaveValue('2');
  await expect(page.locator('#train-total-qty-1')).toHaveValue('2');
  await expect(page.getByTestId('train-total-resource-Food')).toContainText('200');
  await page.locator('#train-total-qty-1').fill('abc');
  await expect(page.getByTestId('train-total-resource-Food')).toContainText('100');
  await expect(page.getByTestId('train-total-result')).toContainText('已计入 1 / 2 行');
  await page.locator('#train-total-qty-1').fill('2');
  await expect(page.getByTestId('train-total-resource-Food')).toContainText('200');

  const copy = page.getByRole('button', { name: '复制方案链接', exact: true });
  await copy.click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(decodeURIComponent(copied)).toContain('units=83:2,83:2');
  await page.goto(copied);
  await expect(page.locator('#train-total-qty-0')).toHaveValue('2');
  await expect(page.locator('#train-total-qty-1')).toHaveValue('2');
  await expect(page.getByTestId('train-total-resource-Food')).toContainText('200');

  await page.evaluate(() => {
    (window as TapWindow).__trainTotal2172DenyClipboard = true;
  });
  await copy.click();
  const manual = page.locator('.train-total-manual input');
  await expect(page.locator('.calc-dock-note')).toContainText('自动复制失败');
  await expect(manual).toBeVisible();
  await expect(manual).toBeFocused();
  const manualValue = await manual.inputValue();
  expect(decodeURIComponent(manualValue)).toContain('units=83:2,83:2');
  const selection = await manual.evaluate((el: HTMLInputElement) => ({ start: el.selectionStart, end: el.selectionEnd, length: el.value.length }));
  expect(selection.start).toBe(0);
  expect(selection.end).toBe(selection.length);
  await page.evaluate(() => {
    (window as TapWindow).__trainTotal2172DenyClipboard = false;
  });
  await copy.click();
  await expect(manual).toHaveCount(0);
  await expect(page.locator('.calc-dock-note')).toContainText('链接已复制');

  await openHash(ROUTE, { ready: '[data-testid="train-total-result"]' });
  for (const qty of ['3', '2']) {
    const singleInput = page.locator('#train-total-qty-0');
    const expectedFood = qty === '3' ? '150' : '100';
    await singleInput.fill(qty);
    await expect(page.getByTestId('train-total-resource-Food')).toContainText(expectedFood);
    await copy.click();
    const copiedSingle = await page.evaluate(() => navigator.clipboard.readText());
    expect(decodeURIComponent(copiedSingle)).toContain(`units=83:${qty}`);
    const reopened = await context.newPage();
    await reopened.goto(copiedSingle);
    await expect(reopened.locator('#train-total-civ')).toHaveAttribute('data-value', 'Chinese');
    await expect(reopened.locator('#train-total-age')).toHaveAttribute('data-value', '4');
    await expect(reopened.locator('#train-total-qty-0')).toHaveValue(qty);
    await expect(reopened.locator('.train-total-mini').first()).toContainText(new RegExp(`小计\\s*${expectedFood}`));
    await expect(reopened.getByTestId('train-total-resource-Food')).toContainText(expectedFood);
    await reopened.close();
  }

  await expectAxeClean(page, { include: '.train-total-row .qty-stepper', label: '2172 数量步进器局部 Axe' });
  await expectUnobscured44Targets(page.locator('.train-total-row .qty-stepper > *'), '2172 步进器未遮挡连续热区');
  await expectNoHorizontalOverflow(page, '2172 901px 深色零横溢');
  await expectNoWrappedNums(page, 'main', '2172 数字不折行');
});
