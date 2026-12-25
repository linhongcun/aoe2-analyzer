/**
 * 工具页表单表面、禁用/无效/焦点状态、步骤徽标与四类步进器命中核验辅助函数。
 */
import { expect, type Page } from '../fixtures';

export interface ThemePalette {
  surface: string;
  surface2: string;
  controlBorder: string;
  border: string;
  muted: string;
  text: string;
  bad: string;
  badSoft: string;
  accent: string;
}

export async function readThemePalette(page: Page): Promise<ThemePalette> {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    const read = (token: string, prop: 'color' | 'backgroundColor' = 'color') => {
      probe.style[prop] = '';
      probe.style[prop] = `var(${token})`;
      return getComputedStyle(probe)[prop];
    };
    const palette = {
      surface: read('--color-surface', 'backgroundColor'),
      surface2: read('--color-surface-2', 'backgroundColor'),
      controlBorder: read('--color-control-border'),
      border: read('--color-border'),
      muted: read('--color-muted'),
      text: read('--color-text'),
      bad: read('--color-bad'),
      badSoft: read('--color-bad-soft', 'backgroundColor'),
      accent: read('--color-accent'),
    };
    probe.remove();
    return palette;
  });
}

export async function expectEditableFormFields(page: Page, selector: string, label: string): Promise<void> {
  await page.mouse.move(0, 0);
  const palette = await readThemePalette(page);
  const rows = await page.evaluate((sel) => {
    return [...document.querySelectorAll<HTMLElement>(sel)]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const disabled = el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('readonly');
        const invalid = el.getAttribute('aria-invalid') === 'true' || el.classList.contains('is-invalid');
        return !disabled && !invalid;
      })
      .map((el) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          id: el.id || el.className,
          tag: el.tagName,
          bg: cs.backgroundColor,
          radius: cs.borderTopLeftRadius,
          borderColor: cs.borderTopColor,
          fontSize: cs.fontSize,
          height: r.height,
        };
      });
  }, selector);
  expect(rows.length, `${label} should inspect at least one editable field`).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row.bg, `${label} ${row.id} bg`).toBe(palette.surface);
    expect(row.radius, `${label} ${row.id} radius`).toBe('8px');
    expect(row.borderColor, `${label} ${row.id} border`).toBe(palette.controlBorder);
    expect(row.fontSize, `${label} ${row.id} fontSize`).toBe('13px');
    expect(row.height, `${label} ${row.id} height`).toBeGreaterThanOrEqual(43.5);
  }
}

export async function expectStepBadges(page: Page, expected: readonly string[], label: string): Promise<void> {
  const state = await page.evaluate(() => {
    const badges = [...document.querySelectorAll<HTMLElement>('main .ds-step-badge')].map((el) => ({
      text: el.textContent?.trim() ?? '',
      hidden: el.getAttribute('aria-hidden'),
      h: Math.round(el.getBoundingClientRect().height),
    }));
    const legacyCount = document.querySelectorAll('.siege-step-num, .simw-step-num, .cbo-step-no, .relic-input-group > h3 > span:not(.ds-step-badge)').length;
    return { badges, legacyCount };
  });
  expect(state.legacyCount, `${label} legacy step elements`).toBe(0);
  expect(state.badges.map((b) => b.text), `${label} step texts`).toEqual([...expected]);
  for (const b of state.badges) {
    expect(b.hidden, `${label} aria-hidden`).toBe('true');
    expect(b.h, `${label} badge height`).toBe(24);
  }
}

export async function expectDisabledFieldStyle(page: Page, selector: string, label: string): Promise<void> {
  const palette = await readThemePalette(page);
  const st = await page.locator(selector).evaluate((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, color: cs.color, border: cs.borderTopColor, opacity: cs.opacity, cursor: cs.cursor };
  });
  expect(st.bg, `${label} disabled bg`).toBe(palette.surface2);
  expect(st.color, `${label} disabled color`).toBe(palette.muted);
  expect(st.border, `${label} disabled border`).toBe(palette.border);
  expect(st.opacity, `${label} disabled opacity`).toBe('1');
  expect(st.cursor, `${label} disabled cursor`).toBe('not-allowed');
}

export async function expectSandboxStartSteppersUnclipped(page: Page): Promise<void> {
  const count = await page.locator('#builds.pane .cbo-start-field > .cbo-start-stepper').count();
  expect(count).toBeGreaterThanOrEqual(6);
  for (let i = 0; i < count; i++) {
    const stepper = page.locator('#builds.pane .cbo-start-field > .cbo-start-stepper').nth(i);
    await stepper.scrollIntoViewIfNeeded();
    const it = await stepper.evaluate((el) => {
      const field = el.closest<HTMLElement>('.cbo-start-field')!;
      const btn = el.querySelectorAll<HTMLButtonElement>('button')[1]!;
      const dec = el.querySelectorAll<HTMLButtonElement>('button')[0]!;
      const input = el.querySelector<HTMLInputElement>('input')!;
      const sr = el.getBoundingClientRect();
      const fr = field.getBoundingClientRect();
      const br = btn.getBoundingClientRect();
      const dr = dec.getBoundingClientRect();
      const ir = input.getBoundingClientRect();
      const hitAt = (x: number, y: number) => document.elementFromPoint(x, y);
      return {
        id: field.getAttribute('data-testid') ?? '',
        stepperWidth: sr.width,
        stepperRightOk: sr.right <= fr.right + 0.5,
        btnWidth: br.width,
        btnRightOk: br.right <= sr.right + 0.5 && br.right <= fr.right + 0.5,
        decHitOk: dec.contains(hitAt(dr.left + dr.width / 2, dr.top + dr.height / 2)),
        inpHitOk: input.contains(hitAt(ir.left + ir.width / 2, ir.top + ir.height / 2)),
        incHitOk: btn.contains(hitAt(br.right - 3, br.top + br.height / 2)),
        radius: getComputedStyle(el).borderTopLeftRadius,
      };
    });
    expect(it.radius, `${it.id} radius`).toBe('8px');
    expect(it.stepperWidth, `${it.id} stepper width`).toBeGreaterThanOrEqual(136);
    expect(it.stepperRightOk, `${it.id} stepper inside field`).toBe(true);
    expect(it.btnWidth, `${it.id} + button width`).toBeGreaterThanOrEqual(43.5);
    expect(it.btnRightOk, `${it.id} + button unclipped`).toBe(true);
    expect(it.decHitOk, `${it.id} - hit`).toBe(true);
    expect(it.inpHitOk, `${it.id} input hit`).toBe(true);
    expect(it.incHitOk, `${it.id} + right-edge hit`).toBe(true);
  }
}

export async function expectInvalidFieldStyle(page: Page, selector: string, label: string): Promise<void> {
  const palette = await readThemePalette(page);
  const st = await page.locator(selector).evaluate((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, border: cs.borderTopColor, color: cs.color };
  });
  expect(st.bg, `${label} invalid bg`).toBe(palette.badSoft);
  expect(st.border, `${label} invalid border`).toBe(palette.bad);
  expect(st.color, `${label} invalid text`).toBe(palette.text);
}

export async function expectCompoundShellStates(
  page: Page,
  inputSelector: string,
  shellSelector: string,
  recoverValue: string,
  label: string,
): Promise<void> {
  const palette = await readThemePalette(page);
  const input = page.locator(inputSelector);
  const shell = page.locator(shellSelector);
  await shell.scrollIntoViewIfNeeded();
  await shell.hover();
  expect(await shell.evaluate((el) => getComputedStyle(el).borderTopColor), `${label} valid hover border`).toBe(palette.accent);
  await page.mouse.move(0, 0);
  await input.fill('-1');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  for (const state of ['focused', 'blurred', 'hovered'] as const) {
    if (state === 'blurred') await input.blur();
    if (state === 'hovered') await shell.hover();
    const st = await shell.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, border: cs.borderTopColor };
    });
    expect(st.bg, `${label} invalid ${state} bg`).toBe(palette.badSoft);
    expect(st.border, `${label} invalid ${state} border`).toBe(palette.bad);
  }
  await page.mouse.move(0, 0);
  await input.fill(recoverValue);
  await expect(input).not.toHaveAttribute('aria-invalid');
  await input.blur();
  const ok = await shell.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, border: cs.borderTopColor };
  });
  expect(ok.bg, `${label} recovered bg`).toBe(palette.surface);
  expect(ok.border, `${label} recovered border`).toBe(palette.controlBorder);
}

export async function expectDisabledShellStyle(page: Page, shellSelector: string, label: string): Promise<void> {
  const palette = await readThemePalette(page);
  const st = await page.locator(shellSelector).evaluate((el) => {
    const cs = getComputedStyle(el);
    const inp = el.querySelector('input');
    return { bg: cs.backgroundColor, border: cs.borderTopColor, color: inp ? getComputedStyle(inp).color : cs.color };
  });
  expect(st.bg, `${label} locked shell bg`).toBe(palette.surface2);
  expect(st.border, `${label} locked shell border`).toBe(palette.border);
  expect(st.color, `${label} locked shell text`).toBe(palette.muted);
}
