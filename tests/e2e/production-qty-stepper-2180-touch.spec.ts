import { expect, normalizeHashUrl, test, watchPageErrors, type Page } from './fixtures';
import { qtyStepperInput, readQtyStepperRects, scrollQtyStepperIntoView, type QtyStepperRects } from './production-qty-stepper-2180-hit';
import { SCENARIOS, type EntryDef, type ScenarioDef } from './production-qty-stepper-2180-scenarios';
import { expectedValue, resetScenarioEntry } from './production-qty-stepper-2180-shared';

type TouchTarget = 'decrement' | 'input' | 'increment' | 'group' | 'inert-or-other';
type TouchPointKind = 'input-edge' | 'gap' | 'dec-center' | 'input-center' | 'inc-center';
type TouchPoint = { name: string; kind: TouchPointKind; x: number; y: number };
type TouchProbeEvent = {
  type: string;
  trusted: boolean;
  x: number | null;
  y: number | null;
  target: { aria: string | null; id: string; cls?: string; control?: { aria: string | null; id: string; cls?: string } | null } | null;
  active: { aria: string | null; id: string; cls?: string } | null;
};
type TouchRow = {
  dpr: number;
  scenario: string;
  entry: string;
  inputId: string;
  point: TouchPoint;
  before: { value: string; url: string };
  after: { value: string; url: string };
  changed: boolean;
  target: TouchTarget;
  active: TouchProbeEvent['active'];
  events: TouchProbeEvent[];
};

const baseURL = () => process.env.BASE_URL ?? 'http://localhost:4173/';

async function installTouchProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const win = window as unknown as { __qty2180TouchEvents?: unknown[] };
    win.__qty2180TouchEvents = [];
    const one = (el: Element | null) =>
      el
        ? {
            tag: el.tagName,
            id: el.id || '',
            cls: typeof el.className === 'string' ? el.className : String(el.className ?? ''),
            aria: el.getAttribute('aria-label'),
          }
        : null;
    const describe = (el: Element | null) => {
      if (!el) return null;
      const control = el.closest('.qty-stepper-btn,.qty-stepper-input,.qty-stepper');
      return { ...one(el), control: control ? one(control) : null };
    };
    for (const type of ['pointerdown', 'touchstart', 'mousedown', 'click', 'focusin']) {
      document.addEventListener(
        type,
        (event) => {
          const touch = type.startsWith('touch') ? (event as TouchEvent).touches[0] : undefined;
          const mouse = event instanceof MouseEvent ? event : touch;
          win.__qty2180TouchEvents?.push({
            type: event.type,
            trusted: event.isTrusted,
            x: mouse?.clientX ?? null,
            y: mouse?.clientY ?? null,
            target: describe(event.target instanceof Element ? event.target : null),
            active: one(document.activeElement),
          });
        },
        true,
      );
    }
  });
}

async function openTouchScenario(page: Page, scenario: ScenarioDef): Promise<void> {
  await page.goto(normalizeHashUrl(scenario.hash));
  await expect(page.getByTestId('production-total')).toBeVisible({ timeout: 15_000 });
  if (scenario.waitForRelicLedger) await expect(page.getByTestId('production-resource-Food')).toContainText('圣物抵扣', { timeout: 15_000 });
  for (const item of scenario.entries) {
    const input = qtyStepperInput(page, scenario.pageTestId, item.inputId);
    await expect(input).toBeVisible();
    await expect(input).toHaveValue(item.initial);
  }
}

function touchPoints(rects: QtyStepperRects): TouchPoint[] {
  const y = (rects.input.top + rects.input.bottom) / 2;
  const points: TouchPoint[] = [];
  for (const side of ['left', 'right'] as const) {
    for (const inset of [0.125, 0.5, 0.875, 1] as const) {
      points.push({
        name: `input-${side}-${inset}`,
        kind: 'input-edge',
        x: side === 'left' ? rects.input.left + inset : rects.input.right - inset,
        y,
      });
    }
  }
  for (const [gap, start, end] of [
    ['gap1', rects.dec.right, rects.input.left],
    ['gap2', rects.input.right, rects.inc.left],
  ] as const) {
    for (const [name, x] of [
      ['left-end', start],
      ['middle', (start + end) / 2],
      ['right-end', end],
    ] as const) {
      points.push({ name: `${gap}-${name}`, kind: 'gap', x, y });
    }
  }
  points.push(
    { name: 'dec-center', kind: 'dec-center', x: (rects.dec.left + rects.dec.right) / 2, y },
    { name: 'input-center', kind: 'input-center', x: (rects.input.left + rects.input.right) / 2, y },
    { name: 'inc-center', kind: 'inc-center', x: (rects.inc.left + rects.inc.right) / 2, y },
  );
  return points;
}

function classifyTouch(events: TouchProbeEvent[], active: TouchProbeEvent['active'], item: EntryDef): TouchTarget {
  const click = [...events].reverse().find((event) => event.type === 'click');
  const control = click?.target?.control;
  const aria = control?.aria ?? active?.aria ?? '';
  const id = control?.id ?? active?.id ?? '';
  if (id === item.inputId || aria === item.inputLabel) return 'input';
  if (aria === item.decrementLabel) return 'decrement';
  if (aria === item.incrementLabel) return 'increment';
  if ((control?.cls ?? '').startsWith('qty-stepper')) return 'group';
  return 'inert-or-other';
}

async function readTouchOutcome(page: Page): Promise<{ events: TouchProbeEvent[]; active: TouchProbeEvent['active'] }> {
  return page.evaluate(() => {
    const active = document.activeElement;
    return {
      events: ((window as unknown as { __qty2180TouchEvents?: TouchProbeEvent[] }).__qty2180TouchEvents ?? []) as TouchProbeEvent[],
      active: active
        ? {
            tag: active.tagName,
            id: active.id || '',
            cls: typeof active.className === 'string' ? active.className : String(active.className ?? ''),
            aria: active.getAttribute('aria-label'),
          }
        : null,
    };
  });
}

async function clearTouchProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __qty2180TouchEvents?: unknown[] }).__qty2180TouchEvents = [];
  });
}

test.describe.configure({ mode: 'parallel' });

for (const scenario of SCENARIOS) {
  test(`2180 Chromium touch input edges fixed and gap residuals bounded ${scenario.key}`, async ({ browser }, testInfo) => {
    test.setTimeout(360_000);
    const rows: TouchRow[] = [];
    const failures: string[] = [];
    for (const dpr of [1, 3] as const) {
      const context = await browser.newContext({
        baseURL: baseURL(),
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: dpr,
        isMobile: true,
        hasTouch: true,
      });
      const page = await context.newPage();
      const assertNoPageErrors = watchPageErrors(page);
      await installTouchProbe(page);
      await openTouchScenario(page, scenario);
      for (const item of scenario.entries) {
        await scrollQtyStepperIntoView(page, scenario.pageTestId, item.inputId);
        const rects = await readQtyStepperRects(page, scenario.pageTestId, item.inputId);
        const input = qtyStepperInput(page, scenario.pageTestId, item.inputId);
        for (const point of touchPoints(rects)) {
          const label = `${scenario.key}/${item.key} DPR${dpr} ${point.name}`;
          await resetScenarioEntry(page, scenario, item);
          await clearTouchProbe(page);
          const before = { value: await input.inputValue(), url: page.url() };
          await page.touchscreen.tap(point.x, point.y);
          await page.waitForTimeout(70);
          const after = { value: await input.inputValue(), url: page.url() };
          const outcome = await readTouchOutcome(page);
          const target = classifyTouch(outcome.events, outcome.active, item);
          const changed = before.value !== after.value || before.url !== after.url;
          rows.push({
            dpr,
            scenario: scenario.key,
            entry: item.key,
            inputId: item.inputId,
            point,
            before,
            after,
            changed,
            target,
            active: outcome.active,
            events: outcome.events,
          });

          if (point.kind === 'input-edge' || point.kind === 'input-center') {
            if (target !== 'input' || changed || outcome.active?.id !== item.inputId) {
              failures.push(
                `${label}: 输入区应为仅聚焦 input，实际 target=${target} active=${outcome.active?.id || outcome.active?.aria || 'none'} changed=${changed}`,
              );
            }
          }
          if (point.kind === 'dec-center' || point.kind === 'inc-center') {
            const expectedTarget = point.kind === 'dec-center' ? 'decrement' : 'increment';
            const value = expectedValue(item, expectedTarget);
            if (target !== expectedTarget || !changed || after.value !== value) {
              failures.push(`${label}: 按钮中心应为 ${expectedTarget}/${value}，实际 target=${target} value=${after.value} changed=${changed}`);
            }
          }
        }

        const entryRows = rows.filter((row) => row.dpr === dpr && row.entry === item.key);
        const gapRows = entryRows.filter((row) => row.point.kind === 'gap');
        const gapMutations = gapRows.filter((row) => row.changed);
        if (gapMutations.length > 2)
          failures.push(`${scenario.key}/${item.key} DPR${dpr}: 六处间隔点误改 ${gapMutations.length}/6，超过 Blink 物理边界记录上限 2/6`);
        for (const row of gapRows) {
          const label = `${scenario.key}/${item.key} DPR${dpr} ${row.point.name}`;
          if (row.point.name.startsWith('gap1') && row.target === 'increment') failures.push(`${label}: 第一间隔不得跨到加号`);
          if (row.point.name.startsWith('gap2') && row.target === 'decrement') failures.push(`${label}: 第二间隔不得跨到减号`);
          if (row.changed && row.point.name !== 'gap1-left-end' && row.point.name !== 'gap2-right-end') {
            failures.push(`${label}: 只有紧邻按钮的间隔端点允许保留 Blink 模糊半径残余改值`);
          }
        }
      }
      assertNoPageErrors();
      await context.close();
    }

    const summary = [...new Set(rows.map((row) => `${row.dpr}|${row.entry}`))].map((key) => {
      const [dprText, entry] = key.split('|');
      const selected = rows.filter((row) => row.dpr === Number(dprText) && row.entry === entry);
      const inputEdges = selected.filter((row) => row.point.kind === 'input-edge');
      const gaps = selected.filter((row) => row.point.kind === 'gap');
      return {
        dpr: Number(dprText),
        entry,
        inputEdgeMutations: inputEdges.filter((row) => row.changed).length,
        inputEdgeWrongTargets: inputEdges.filter((row) => row.target !== 'input').length,
        gapMutations: gaps.filter((row) => row.changed).length,
        gapInputSideEndMutations: gaps.filter((row) => (row.point.name === 'gap1-right-end' || row.point.name === 'gap2-left-end') && row.changed).length,
      };
    });
    await testInfo.attach(`2180-touch-${scenario.key}.json`, { body: JSON.stringify({ summary, rows }, null, 2), contentType: 'application/json' });
    expect(failures, 'Chromium 触控矩阵').toEqual([]);
  });
}
