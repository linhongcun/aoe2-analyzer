import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, test } from './fixtures';
import { expectQtyScan, measureQtyStepper, qtyStepperInput, readQtyStepperRects, scrollQtyStepperIntoView } from './production-qty-stepper-2180-hit';
import { GEOMETRY_WIDTHS, SCENARIOS, THEMES, viewportFor, type ScenarioDef } from './production-qty-stepper-2180-scenarios';
import {
  buildClickPoints,
  expectedValue,
  installPointerProbe,
  openScenario,
  readTotal,
  resetScenarioEntry,
  type ProbeEvent,
} from './production-qty-stepper-2180-shared';

test.describe.configure({ mode: 'parallel' });

for (const scenario of SCENARIOS) {
  test(`2180 geometry ${scenario.key}`, async ({ page, openHash }, testInfo) => {
    test.setTimeout(300_000);
    const report: unknown[] = [];
    for (const width of GEOMETRY_WIDTHS) {
      for (const theme of THEMES) {
        await openScenario(page, openHash, scenario, width, theme);
        for (const item of scenario.entries) {
          const scrollBefore = await page.evaluate(() => ({ scrollX, scrollY }));
          await scrollQtyStepperIntoView(page, scenario.pageTestId, item.inputId);
          const scrollAfter = await page.evaluate(() => ({ scrollX, scrollY }));
          const measured = await measureQtyStepper(page, scenario.pageTestId, item.inputId);
          const label = `${scenario.key}/${item.key} ${width}px ${theme}`;
          report.push({ width, theme, entry: item.key, scrollBefore, scrollAfter, ...measured });
          expect(measured.devicePixelRatio, `${label} DPR`).toBe(1);
          expect(measured.visualViewportScale, `${label} 缩放`).toBe(1);
          expect(measured.styles.overflow, `${label} 解除组内裁切`).toBe('visible');
          expect(measured.styles.columnGap, `${label} 两侧 2px 间隔`).toBe('2px');
          expect(measured.styles.minWidth, `${label} 最小组宽`).toBe('141px');
          expect(measured.styles.minHeight, `${label} 最小组高`).toBe('47px');
          expect(measured.styles.beforeContent, `${label} 第一分隔线`).not.toBe('none');
          expect(measured.styles.afterContent, `${label} 第二分隔线`).not.toBe('none');
          expect(measured.styles.beforeWidth, `${label} 第一分隔线宽`).toBe('1px');
          expect(measured.styles.afterWidth, `${label} 第二分隔线宽`).toBe('1px');
          expect(measured.styles.beforeZIndex, `${label} 第一分隔线层级`).toBe('2');
          expect(measured.styles.afterZIndex, `${label} 第二分隔线层级`).toBe('2');
          expect(measured.styles.decrementBorderRight, `${label} 减号内侧边线移除`).toBe('0px');
          expect(measured.styles.incrementBorderLeft, `${label} 加号内侧边线移除`).toBe('0px');
          expect(measured.styles.buttonBeforeWidth, `${label} 32px 圆底宽`).toBe('32px');
          expect(measured.styles.buttonBeforeHeight, `${label} 32px 圆底高`).toBe('32px');
          expect(measured.styles.buttonBeforePointerEvents, `${label} 圆底不接收指针`).toBe('none');
          expect(measured.styles.buttonBeforeBorderRadius, `${label} 圆底保持圆角`).not.toBe('0px');
          expect(measured.styles.iconWidth, `${label} 18px 图标宽`).toBe('18px');
          expect(measured.styles.iconHeight, `${label} 18px 图标高`).toBe('18px');
          expect(measured.styles.iconPointerEvents, `${label} 图标不接收指针`).toBe('none');
          expect(measured.styles.inputPosition, `${label} 输入框层叠定位`).toBe('relative');
          expect(measured.styles.inputZIndex, `${label} 输入框触控等分优先层级`).toBe('1');
          expect(measured.styles.inputPaddingLeft, `${label} 输入框左内边距对齐触控候选边界`).toBe('0px');
          expect(measured.styles.inputPaddingRight, `${label} 输入框右内边距对齐触控候选边界`).toBe('0px');
          expect(measured.targets.map((target) => target.key)).toEqual(['decrement', 'input', 'increment']);
          for (const target of measured.targets) {
            const targetLabel = `${label} ${target.key}`;
            expect(target.rect.width, `${targetLabel} 布局宽`).toBeGreaterThanOrEqual(44);
            expect(target.rect.height, `${targetLabel} 布局高`).toBeGreaterThanOrEqual(44);
            expect(target.horizontal.widthLower, `${targetLabel} 未舍入连续命中宽下界`).toBeGreaterThanOrEqual(44);
            expect(target.vertical.heightLower, `${targetLabel} 未舍入连续命中高下界`).toBeGreaterThanOrEqual(44);
            expect(target.horizontal.thresholdCrossed, `${targetLabel} 横向不得跨 44 阈值`).toBe(false);
            expect(target.vertical.thresholdCrossed, `${targetLabel} 纵向不得跨 44 阈值`).toBe(false);
            for (const scan of [target.horizontal.negative, target.horizontal.positive]) {
              expectQtyScan(scan, `${targetLabel} 水平`);
              expect(scan.firstMissTarget?.control?.className ?? '', `${targetLabel} 水平首个未命中须归外框`).toMatch(/^qty-stepper(?:\s|$)/);
              expect(scan.firstMissTarget?.control?.className ?? '', `${targetLabel} 水平首个未命中不得落到相邻子控件`).not.toMatch(/qty-stepper-(btn|input)/);
            }
            for (const scan of [target.vertical.negative, target.vertical.positive]) expectQtyScan(scan, `${targetLabel} 垂直`);
          }
        }
      }
    }
    await testInfo.attach(`2180-geometry-${scenario.key}.json`, { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  });
}

for (const scenario of SCENARIOS) {
  test(`2180 mouse matrix ${scenario.key}`, async ({ page, openHash }, testInfo) => {
    test.setTimeout(420_000);
    await installPointerProbe(page);
    const report: unknown[] = [];
    for (const width of GEOMETRY_WIDTHS) {
      for (const theme of THEMES) {
        await openScenario(page, openHash, scenario, width, theme);
        for (const item of scenario.entries) {
          await scrollQtyStepperIntoView(page, scenario.pageTestId, item.inputId);
          const rects = await readQtyStepperRects(page, scenario.pageTestId, item.inputId);
          const points = buildClickPoints(rects);
          expect(points.slice(0, 33), `${scenario.key}/${item.key} 三十三个分界与三段点`).toHaveLength(33);
          expect(points).toHaveLength(47);
          for (const point of points) {
            const label = `${scenario.key}/${item.key} ${width}px ${theme} ${point.name}`;
            await resetScenarioEntry(page, scenario, item);
            const scrollBeforeClick = await page.evaluate(() => ({ scrollX, scrollY }));
            const beforeUrl = page.url();
            const beforeTotal = await readTotal(page);
            expect(point.x, `${label} 横坐标在视口内`).toBeGreaterThanOrEqual(0);
            expect(point.x, `${label} 横坐标在视口内`).toBeLessThan(width);
            expect(point.y, `${label} 纵坐标在视口内`).toBeGreaterThanOrEqual(0);
            expect(point.y, `${label} 纵坐标在视口内`).toBeLessThan(viewportFor(width).height);
            await page.mouse.click(point.x, point.y);
            const value = expectedValue(item, point.expect);
            await expect(qtyStepperInput(page, scenario.pageTestId, item.inputId), `${label} 数量`).toHaveValue(value);
            if (point.expect === 'decrement' || point.expect === 'increment') {
              expect(page.url(), `${label} 有效步进应改写地址`).not.toBe(beforeUrl);
              await expect(page.getByTestId('production-total'), `${label} 合计`).toHaveText(
                point.expect === 'decrement' ? item.totals.decrement : item.totals.increment,
              );
            } else {
              expect(page.url(), `${label} 非步进不得改写地址`).toBe(beforeUrl);
              expect(await readTotal(page), `${label} 非步进合计不动`).toBe(beforeTotal);
            }
            for (const other of scenario.entries.filter((candidate) => candidate !== item)) {
              await expect(qtyStepperInput(page, scenario.pageTestId, other.inputId), `${label} 非目标 ${other.key} 不动`).toHaveValue(other.initial);
            }
            const outcome = await page.evaluate(() => {
              const active = document.activeElement;
              const one = (item: Element | null) =>
                item
                  ? {
                      tag: item.tagName,
                      id: item.id || '',
                      className: typeof item.className === 'string' ? item.className : String(item.className ?? ''),
                      aria: item.getAttribute('aria-label'),
                    }
                  : null;
              return { events: ((window as unknown as { __qty2180Events?: ProbeEvent[] }).__qty2180Events ?? []) as ProbeEvent[], active: one(active) };
            });
            const downs = outcome.events.filter((event) => event.type === 'pointerdown');
            const clicks = outcome.events.filter((event) => event.type === 'click');
            expect(downs, `${label} pointerdown 恰好一次`).toHaveLength(1);
            expect(clicks, `${label} click 恰好一次`).toHaveLength(1);
            const down = downs[0]!;
            const click = clicks[0]!;
            expect(down.isTrusted, `${label} pointerdown 可信`).toBe(true);
            expect(click.isTrusted, `${label} click 可信`).toBe(true);
            expect(Math.abs(down.x - point.x), `${label} pointerdown 横坐标`).toBeLessThan(0.02);
            expect(Math.abs(down.y - point.y), `${label} pointerdown 纵坐标`).toBeLessThan(0.02);
            const expectedControl =
              point.expect === 'decrement'
                ? item.decrementLabel
                : point.expect === 'input'
                  ? item.inputLabel
                  : point.expect === 'increment'
                    ? item.incrementLabel
                    : null;
            if (expectedControl) {
              expect(down.target?.control?.aria ?? null, `${label} pointerdown 接收者`).toBe(expectedControl);
              expect(click.target?.control?.aria ?? null, `${label} click 接收者`).toBe(expectedControl);
            }
            if (point.expect === 'group') {
              expect(down.target?.control?.className ?? '', `${label} 间隔 pointerdown 归外框`).toMatch(/^qty-stepper(?:\s|$)/);
              expect(click.target?.control?.className ?? '', `${label} 间隔 click 归外框`).toMatch(/^qty-stepper(?:\s|$)/);
              expect(outcome.active?.tag, `${label} 间隔不聚焦`).toBe('BODY');
            }
            if (point.expect === 'outside') {
              expect(down.target?.control?.aria ?? '', `${label} 组外不得归减输加`).not.toMatch(/减 1|加 1|数量|座数|存量/);
              expect(click.target?.control?.aria ?? '', `${label} 组外不得归减输加`).not.toMatch(/减 1|加 1|数量|座数|存量/);
            }
            if (point.expect === 'input') expect(outcome.active?.id, `${label} 输入框焦点`).toBe(item.inputId);
            if (point.expect === 'decrement') expect(outcome.active?.aria, `${label} 减号焦点`).toBe(item.decrementLabel);
            if (point.expect === 'increment') expect(outcome.active?.aria, `${label} 加号焦点`).toBe(item.incrementLabel);
            report.push({
              width,
              theme,
              entry: item.key,
              point,
              rects,
              scrollBeforeClick,
              scrollAfterClick: await page.evaluate(() => ({ scrollX, scrollY })),
              beforeUrl,
              afterUrl: page.url(),
              events: outcome.events,
              active: outcome.active,
            });
          }
        }
      }
    }
    await testInfo.attach(`2180-pointer-${scenario.key}.json`, { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  });
}

test('2180 container breakpoints keep supply grids in the designed column mode without overflow', async ({ page, openHash }) => {
  const production = SCENARIOS.find((scenario) => scenario.key === 'production-gurjaras-mill')!;
  const army = SCENARIOS.find((scenario) => scenario.key === 'army-gurjaras-mill')!;
  const readMode = async (scenario: ScenarioDef) =>
    qtyStepperInput(page, scenario.pageTestId, 'production-supply-mill-sheep').evaluate((input) => {
      const grid = input.closest('.supply-grid-2');
      const section = input.closest('.supply-section');
      if (!grid || !section) throw new Error('missing supply grid');
      return {
        columns: getComputedStyle(grid).gridTemplateColumns,
        sectionWidth: section.getBoundingClientRect().width,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth,
      };
    });
  for (const [width, expectedSingle, expectedSectionWidth] of [
    [720, true, 654],
    [721, false, 591],
    [899, false, 769],
    [900, false, 770],
    [901, false, 410.1875],
    [902, false, 410.765625],
    [1011, false, 477],
    [1012, false, 478],
    [1280, false, 690],
  ] as const) {
    await openScenario(page, openHash, production, width, 'light');
    const mode = await readMode(production);
    const columns = mode.columns.split(/\s+/).filter(Boolean).length;
    expect(columns, `持续生产 ${width} 栅格列数`).toBe(expectedSingle ? 1 : 2);
    expect(Math.abs(mode.sectionWidth - expectedSectionWidth), `持续生产 ${width} 供给区宽度`).toBeLessThanOrEqual(0.51);
    expect(mode.scrollWidth, `持续生产 ${width} 无横溢`).toBeLessThanOrEqual(mode.innerWidth);
  }
  await openScenario(page, openHash, army, 901, 'dark');
  const armyMode = await readMode(army);
  expect(armyMode.columns.split(/\s+/).filter(Boolean), '阵容补给 901 保持双列').toHaveLength(2);
  expect(Math.abs(armyMode.sectionWidth - 378.171875), '阵容补给 901 供给区宽度').toBeLessThanOrEqual(0.51);
  await expectNoHorizontalOverflow(page, '阵容补给 901 无横溢');
  await openScenario(page, openHash, army, 390, 'light');
  const narrowMode = await readMode(army);
  expect(narrowMode.columns.split(/\s+/).filter(Boolean), '阵容补给 390 单列').toHaveLength(1);
  expect(Math.abs(narrowMode.sectionWidth - 324), '阵容补给 390 供给区宽度').toBeLessThanOrEqual(0.51);
  await expectNoHorizontalOverflow(page, '阵容补给 390 无横溢');
  await expectNoWrappedNums(page, 'main', '阵容补给 390 数字不折行');
});
