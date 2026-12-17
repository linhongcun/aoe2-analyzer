import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Locator, type Page } from '@playwright/test';

export const WIDTHS = [360, 375, 390, 1280] as const;
export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export interface OpenHashOptions {
  ready?: string;
  theme?: Theme;
  viewport?: { width: number; height: number };
  waitFonts?: boolean;
}

export interface ReadAgeOption {
  value: string;
  text: string;
  disabled: boolean;
  selected: boolean;
}

/** 将 hash 统一规范为 `./#...` 相对地址。 */
export function normalizeHashUrl(hash: string): string {
  if (!hash || hash === '/' || hash === '#/' || hash === '#') return './#/';
  if (hash.startsWith('./')) return hash;
  if (hash.startsWith('#')) return `./${hash}`;
  return `./#${hash.startsWith('/') ? hash : `/${hash}`}`;
}

/** 预设页面初始主题（须在首次 page.goto 前调用）。 */
export async function setTheme(page: Page, theme: Theme): Promise<void> {
  await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
}

/** 在已加载页面上立即切换主题并等待 data-theme 生效。 */
export async function applyTheme(page: Page, theme: Theme): Promise<void> {
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

/** 打开指定 hash 路由，支持可选视口、主题、就绪选择器与字体等待。 */
export async function openHash(page: Page, hash: string, opts: OpenHashOptions = {}): Promise<void> {
  if (opts.viewport) await page.setViewportSize(opts.viewport);
  if (opts.theme && !page.url().startsWith('http')) await setTheme(page, opts.theme);
  await page.goto(normalizeHashUrl(hash));
  if (opts.theme) await applyTheme(page, opts.theme);
  if (opts.ready) await expect(page.locator(opts.ready).first()).toBeVisible({ timeout: 15_000 });
  if (opts.waitFonts) await page.evaluate(() => document.fonts.ready);
}

/** 为手工 browser.newContext() 创建的隔离页面挂载 pageerror/console.error 守卫，返回断言函数。 */
export function watchPageErrors(page: Page): () => void {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  return () => expect(errors, '隔离页面不应出现运行时或控制台错误').toEqual([]);
}

/** 确保方案核对详情已展开；同页 hash/主题切换复用 React 树时不会误把已展开详情再次收起。 */
export async function ensureSandboxSummaryOpen(page: Page): Promise<void> {
  const toggle = page.getByTestId('sbx-summary-toggle');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(page.getByTestId('sbx-plan-audit')).toBeVisible();
}


/** 切到经济曲线页签；默认先证明动画/步骤内容中不再常驻图表，再等待唯一图表挂载。 */
export async function activateSandboxChart(page: Page, opts: { expectAbsent?: boolean } = {}): Promise<void> {
  if (opts.expectAbsent !== false) await expect(page.getByTestId('timeline-chart')).toHaveCount(0);
  await page.getByTestId('sbx-tab-chart').click();
  await expect(page.getByTestId('sbx-tab-chart')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('timeline-chart')).toBeVisible();
  await expect(page.locator('#sbx-panel-chart')).not.toHaveAttribute('hidden', '');
}

/** 切到步骤清单页签并等待唯一步骤清单挂载。 */
export async function activateSandboxSteps(page: Page): Promise<void> {
  await page.getByTestId('sbx-tab-steps').click();
  await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#sbx-panel-steps .sbx-steps-wrap')).toBeVisible();
  await expect(page.locator('#sbx-panel-steps')).not.toHaveAttribute('hidden', '');
}

/** 切回沙盘动画页签并等待主播放器挂载。 */
export async function activateSandboxAnimation(page: Page): Promise<void> {
  await page.getByTestId('sbx-tab-animation').click();
  await expect(page.getByTestId('sbx-tab-animation')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('sbx-time-player')).toBeVisible();
  await expect(page.locator('#sbx-panel-animation')).not.toHaveAttribute('hidden', '');
}

/** 提取 HashRouter URL 中 `?` 后的查询参数（支持传入 URL 字符串或 Playwright Page）。 */
export function hashParams(target: Page | string): URLSearchParams {
  const raw = typeof target === 'string' ? target : target.url();
  const hash = new URL(raw).hash;
  const idx = hash.indexOf('?');
  return new URLSearchParams(idx >= 0 ? hash.slice(idx + 1) : '');
}

/** 断言当前视口无水平滚动溢出。 */
export async function expectNoHorizontalOverflow(page: Page, label = '无横向滚动'): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), label).toBe(true);
}

export const noOverflow = expectNoHorizontalOverflow;

/** 返回指定范围内折行的 `.num` / `.nw` 元素文本。 */
export async function wrappedNums(page: Page, scope = 'body', selector = '.num, .nw'): Promise<string[]> {
  return page
    .locator(scope)
    .first()
    .evaluate((root, sel) => {
      const out: string[] = [];
      root.querySelectorAll(sel).forEach((el) => {
        if (!(el as HTMLElement).offsetParent && getComputedStyle(el).position !== 'fixed') return;
        const rects: DOMRect[] = [];
        const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = tw.nextNode(); n; n = tw.nextNode()) {
          if (!n.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          rects.push(...[...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0));
        }
        const lines: { top: number; bottom: number }[] = [];
        for (const r of rects) if (!lines.some((l) => r.top < l.bottom - 2 && r.bottom > l.top + 2)) lines.push({ top: r.top, bottom: r.bottom });
        if (lines.length > 1) out.push((el.textContent ?? '').trim());
      });
      return out;
    }, selector);
}

/** 断言范围内 `.num` / `.nw` 均单行不折行。 */
export async function expectNoWrappedNums(page: Page, scope = 'main', label?: string): Promise<void> {
  expect(await wrappedNums(page, scope), label).toEqual([]);
}

/** 断言独立链接/按钮沿中心线的实际连续命中区域达到 44×44，且未被其他控件抢占。 */
export async function expectUnobscured44Targets(targets: Locator, label = '独立控件命中区'): Promise<void> {
  const bad = await targets.evaluateAll((els) =>
    els.flatMap((el, index) => {
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return [];
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const hitAt = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit && (hit === el || el.contains(hit) || hit.closest('a,button') === el));
      };
      const centerHit = hitAt(cx, cy);
      const reach = (dx: -1 | 0 | 1, dy: -1 | 0 | 1) => {
        if (!centerHit) return 0;
        let steps = 0;
        while (steps < 120 && hitAt(cx + dx * (steps + 1), cy + dy * (steps + 1))) steps++;
        if (steps >= 120) return 120;
        let low = steps,
          high = steps + 1;
        for (let i = 0; i < 8; i++) {
          const mid = (low + high) / 2;
          if (hitAt(cx + dx * mid, cy + dy * mid)) low = mid;
          else high = mid;
        }
        return low;
      };
      const left = reach(-1, 0),
        right = reach(1, 0),
        top = reach(0, -1),
        bottom = reach(0, 1);
      const hitWidth = Math.round((left + right) * 100) / 100;
      const hitHeight = Math.round((top + bottom) * 100) / 100;
      return hitWidth >= 44 && hitHeight >= 44
        ? []
        : [
            {
              index,
              text: (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
              hitWidth,
              hitHeight,
              centerHit,
              boxWidth: Math.round(rect.width * 10) / 10,
              boxHeight: Math.round(rect.height * 10) / 10,
            },
          ];
    }),
  );
  expect(bad, label).toEqual([]);
}

/** 「数字 + 单位」片段跨行检查（逐个匹配片段按文本节点建 Range）。 */
export async function wrappedFragments(page: Page, scope: string, pattern: RegExp): Promise<string[]> {
  return page.locator(scope).evaluateAll(
    (roots, [source, flags]) => {
      const out: string[] = [];
      const re = new RegExp(source, flags);
      for (const root of roots) {
        if (!(root as HTMLElement).offsetParent) continue;
        const INLINE = ['inline', 'inline-block', 'inline-flex', 'contents'];
        const groups: Text[][] = [];
        let lastBlock: Element | null = null;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          let block = n.parentElement!;
          while (block !== root && INLINE.includes(getComputedStyle(block).display)) block = block.parentElement!;
          if (block !== lastBlock || !groups.length) groups.push([]);
          lastBlock = block;
          groups[groups.length - 1]!.push(n as Text);
        }
        for (const nodes of groups) {
          const text = nodes.map((n) => n.data).join('');
          const locate = (offset: number, end: boolean): [Text, number] => {
            let acc = 0;
            for (const n of nodes) {
              const len = n.data.length;
              if (end ? offset <= acc + len : offset < acc + len) return [n, offset - acc];
              acc += len;
            }
            const last = nodes[nodes.length - 1]!;
            return [last, last.data.length];
          };
          for (const m of text.matchAll(re)) {
            const range = document.createRange();
            const [sn, so] = locate(m.index!, false);
            const [en, eo] = locate(m.index! + m[0].length, true);
            range.setStart(sn, so);
            range.setEnd(en, eo);
            const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
            const lines: { top: number; bottom: number }[] = [];
            for (const r of rects) if (!lines.some((l) => r.top < l.bottom - 2 && r.bottom > l.top + 2)) lines.push({ top: r.top, bottom: r.bottom });
            if (lines.length > 1) out.push(m[0]);
          }
        }
      }
      return out;
    },
    [pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'] as const,
  );
}

/** 共享 CivPicker 选择助手（传 '' 时选置顶空值项）。 */
export async function pickCiv(page: Page, trigger: string | Locator, civEn: string, options?: { assertValue?: boolean }): Promise<void> {
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.cp-panel');
  await expect(panel).toBeVisible();
  if (civEn === '') {
    await panel.locator('[role="option"][data-civ="__none"]').click();
  } else {
    await panel.locator('.cp-q').fill(civEn);
    await panel.locator(`[role="option"][data-civ="${civEn}"]`).click();
  }
  await expect(panel).toHaveCount(0);
  if (options?.assertValue !== false) await expect(button).toHaveAttribute('data-value', civEn);
}

/** 共享 AgePicker 选择助手。 */
export async function pickAge(page: Page, trigger: string | Locator, value: string | number, options?: { assertValue?: boolean }): Promise<void> {
  const val = String(value);
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.agep-panel');
  await expect(panel).toBeVisible();
  const opt = panel.locator(`[role="option"][data-option-value="${val}"]`);
  await opt.scrollIntoViewIfNeeded();
  await opt.click();
  await expect(panel).toHaveCount(0);
  if (options?.assertValue !== false) await expect(button).toHaveAttribute('data-value', val);
}

export async function expectAgeValue(trigger: Locator, value: string | number): Promise<void> {
  await expect(trigger).toHaveAttribute('data-value', String(value));
}

export async function readAgeOptions(page: Page, trigger: string | Locator): Promise<ReadAgeOption[]> {
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.agep-panel');
  await expect(panel).toBeVisible();
  const rows = await panel.locator('[role="option"]').evaluateAll((els) =>
    els.map((el) => ({
      value: el.getAttribute('data-option-value') ?? '',
      text: (el.textContent ?? '').trim(),
      disabled: el.getAttribute('aria-disabled') === 'true',
      selected: el.getAttribute('aria-selected') === 'true',
    })),
  );
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  return rows;
}

export async function pickInlineAge(group: Locator, name: string | RegExp): Promise<void> {
  const radio = group.getByRole('radio', typeof name === 'string' ? { name, exact: true } : { name });
  await radio.click();
  await expect(radio).toHaveAttribute('aria-checked', 'true');
}

/** 共享 UnitOptionPicker 选择助手。 */
export async function pickUnitOption(
  page: Page,
  trigger: string | Locator,
  value: string,
  options?: { assertValue?: boolean; search?: string },
): Promise<void> {
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.uop-panel');
  await expect(panel).toBeVisible();
  if (options?.search) await panel.locator('.cp-q').fill(options.search);
  const opt = panel.locator(`[role="option"][data-option-value="${value}"]`);
  await opt.scrollIntoViewIfNeeded();
  await opt.click();
  await expect(panel).toHaveCount(0);
  if (options?.assertValue !== false) await expect(button).toHaveAttribute('data-value', value);
}

export async function expectUnitOptionValue(trigger: Locator, value: string): Promise<void> {
  await expect(trigger).toHaveAttribute('data-value', value);
}

export async function readUnitOptionTexts(page: Page, trigger: string | Locator): Promise<string[]> {
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.uop-panel');
  await expect(panel).toBeVisible();
  const texts = await panel.locator('[role="option"]').allInnerTexts();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  return texts;
}

export async function readUnitOptionValues(page: Page, trigger: string | Locator): Promise<string[]> {
  const button = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await button.click();
  const panel = page.locator('.uop-panel');
  await expect(panel).toBeVisible();
  const values = await panel.locator('[role="option"]').evaluateAll((els) => els.map((el) => el.getAttribute('data-option-value') ?? ''));
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  return values;
}

/** 展开单位详情页的克制明细折叠区（点击 toggle 按钮直至展开）。 */
export async function openCounterDetails(page: Page): Promise<void> {
  const toggle = page.locator('[data-t="counter-details-toggle"]');
  await expect(toggle).toBeVisible();
  for (let attempt = 0; attempt < 3 && (await toggle.getAttribute('aria-expanded')) !== 'true'; attempt += 1) {
    await toggle.click();
    await page.waitForTimeout(50);
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#unit-counter-details')).toBeVisible();
}

/** 运行 Axe 无障碍扫描并断言零违规。 */
export async function expectAxeClean(page: Page, opts: { include?: string | string[]; tags?: string[]; rules?: string[]; label?: string } = {}): Promise<void> {
  let builder = new AxeBuilder({ page });
  if (opts.include) {
    const selectors = Array.isArray(opts.include) ? opts.include : [opts.include];
    for (const sel of selectors) builder = builder.include(sel);
  }
  if (opts.rules) builder = builder.withRules(opts.rules);
  else builder = builder.withTags(opts.tags ?? ['wcag2a', 'wcag2aa']);
  const result = await builder.analyze();
  const summary = result.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => n.target.join(' ')),
  }));
  expect(summary, opts.label).toEqual([]);
}

/** 断言范围内所有可见交互控件的渲染热区均达到 44×44px。 */
export async function expectTouchTargets(page: Page, scope: string, label = '44×44 热区'): Promise<void> {
  const tooSmall = await page.locator(`${scope} :is(button, a, input)`).evaluateAll((els) =>
    els
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44);
      })
      .map((el) => (el.textContent ?? '').trim()),
  );
  expect(tooSmall, label).toEqual([]);
}

/** 兼容受保护旧 spec 的钩子：每条用例自动断言无错误且无横向溢出。 */
export function guardPage(): void {
  const errors = new WeakMap<Page, string[]>();
  base.beforeEach(({ page }) => {
    const list: string[] = [];
    errors.set(page, list);
    page.on('pageerror', (e) => list.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') list.push(m.text());
    });
  });
  base.afterEach(async ({ page }) => {
    expect(errors.get(page)).toEqual([]);
    await expectNoHorizontalOverflow(page);
  });
}

type TestFixtures = {
  allowConsoleErrors: boolean;
  pageErrors: string[];
  openHash: (hash: string, opts?: OpenHashOptions) => Promise<void>;
};

/** 统一 Playwright Fixture：自动拦截 pageerror 与 console.error。 */
export const test = base.extend<TestFixtures>({
  allowConsoleErrors: [false, { option: true }],
  pageErrors: [
    async ({ page, allowConsoleErrors }, provide) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
      });
      await provide(errors);
      if (!allowConsoleErrors) expect(errors, '页面不应出现运行时或控制台错误').toEqual([]);
    },
    { auto: true },
  ],
  openHash: async ({ page }, provide) => {
    await provide((hash, opts) => openHash(page, hash, opts));
  },
});

export { expect, type Locator, type Page };
