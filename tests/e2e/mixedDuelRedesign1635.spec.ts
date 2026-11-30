import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { toolMatrix } from './helpers/toolMatrix1686';
import { expect, test, type Page } from '@playwright/test';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE, MIXED_RULE_LABEL } from '../../src/domain/mixedFight';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);
const MULTI_PROJ_RULE_SNIPPET = '同型满额多弹丸单位按单发保底 1 伤害后再乘以每轮发数结算；含独立副弹丸、散射或溅射的多弹丸单位仍按单发主攻击估算。';

function mixUrl(a: MixedDuelInput['a'], b: MixedDuelInput['b'], overrides?: Partial<Pick<MixedDuelInput, 'rule' | 'data'>>) {
  return (
    './#/duel?' +
    encodeMixedDuel({
      rule: overrides?.rule ?? MIXED_RULE,
      data: overrides?.data ?? CURRENT_DATA,
      a,
      b,
    })
  );
}

async function assertNoOverflowAndNowrap(page: Page, label: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label}: overflow`).toBe(true);
  const wrapped = await page.locator('#duel .num.nw:visible').evaluateAll((els) =>
    els
      .filter((el) => {
        const s = getComputedStyle(el);
        const tops = new Set([...el.getClientRects()].map((r) => Math.round(r.top)));
        return tops.size > 1 || s.whiteSpace !== 'nowrap';
      })
      .map((el) => el.textContent),
  );
  expect(wrapped, `${label}: wrapped .num.nw`).toEqual([]);
}

async function assertAxeClean(page: Page, label: string) {
  const axe = await new AxeBuilder({ page }).include('#duel').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations, `${label}: axe`).toEqual([]);
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}

toolMatrix('混编计算错误', {
  route: mixUrl(
    { civ: 'Franks', age: '4', techs: [], team: [], rows: [{ uid: '569', qty: '10' }] },
    { civ: 'Japanese', age: '4', techs: [], team: [], rows: [{ uid: '359', qty: '10' }] },
  ).slice(3),
  ready: '#mix-result-title',
  regions: ['.mix-error', '.mix-calculate', '.mix-footer'],
  prepare: async (page) => {
    // Both otherwise legal fronts are immobile: exercise the engine's error result, not URL validation.
    await page.route(/\/assets\/core-[^/]+\.js$/, async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      let edits = 0;
      const body = source.replace(/("id":(?:569|359),"en":"[^"]+"[^]*?"spd":)[\d.]+/g, (_value, prefix: string) => {
        edits++;
        return prefix + '0';
      });
      expect(edits).toBe(2);
      await route.fulfill({ response, body });
    });
    await page.reload();
    await expect(page.locator('.mix-error')).toContainText('无法移动接敌');
    await expect(page.getByTestId('duel-sticky-result')).toHaveCount(0);
  },
});

for (const state of ['result', 'ready', 'stale', 'invalid'] as const) {
  const route =
    state === 'ready'
      ? mixUrl(
          { civ: 'Franks', age: '4', techs: [], team: [], rows: [{ uid: '569', qty: '10' }] },
          { civ: 'Japanese', age: '4', techs: [], team: [], rows: [{ uid: '359', qty: '10' }] },
          { data: 'old-fixed-data' },
        ).slice(3)
      : state === 'invalid'
        ? '/duel?m=mix&ma={bad'
        : '/duel?m=mix';
  toolMatrix(`混编 ${state}`, {
    route,
    ready: state === 'result' || state === 'stale' ? '#mix-result-title' : '.mix-calculate',
    sticky: state === 'invalid' ? undefined : state,
    regions: ['.mix-calculate', '.mix-footer'],
    prepare: async (page) => {
      if (state === 'ready') await page.getByRole('button', { name: '确认使用当前数据重新校验' }).click();
      if (state === 'stale') await page.locator('#mix-a-qty-0').fill('17');
    },
    check: async (page) => {
      await expect(page.locator('.mix-calculate')).not.toContainText('占比由数量派生');
      await expect(page.locator('.mix-footer')).toHaveText(
        `固定数据 DE ${DATA_SOURCES.patch.build} · ${MIXED_RULE_LABEL} · 拐点、盈亏平衡可在单兵种模式查看。`,
      );
      if (state === 'invalid') await expect(page.getByTestId('duel-sticky-result')).toHaveCount(0);
    },
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`issue 1635 桌面 1280x800 (${theme}) 首屏双军首行完整露出、规则折叠保留多弹丸第 6 条、select 箭头与无桌面浮底条`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), theme);

    await page.goto('./#/duel?m=1');
    await page.getByRole('radio', { name: '混编', exact: true }).click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByTestId('mixed-result')).toBeVisible();

    // 桌面不渲染窄屏浮底条
    await expect(page.getByTestId('duel-sticky-result')).toHaveCount(0);

    // 规则条默认单行折叠（44–52px），且 toggle 保持 flex 对齐与 4px 间距（P2-1，未被 #duel span.nw 压回 block）
    const rules = page.locator('aside.mix-rules');
    const rulesBox = (await rules.boundingBox())!;
    expect(rulesBox.height).toBeGreaterThanOrEqual(44);
    expect(rulesBox.height).toBeLessThanOrEqual(52);
    const toggleStyle = await rules.locator('.mix-rules-toggle').evaluate((el) => {
      const s = getComputedStyle(el);
      return { display: s.display, alignItems: s.alignItems, gap: s.gap, whiteSpace: s.whiteSpace };
    });
    expect(toggleStyle.display).toMatch(/^(inline-)?flex$/);
    expect(toggleStyle.alignItems).toBe('center');
    expect(toggleStyle.gap).toBe('4px');
    expect(toggleStyle.whiteSpace).toBe('nowrap');

    // 展开规则条完整包含 issue 1654 第 6 条原文并可收起
    const rulesSummary = rules.locator('> details > summary');
    await rulesSummary.click();
    await expect(rules.locator('> details')).toHaveAttribute('open', '');
    await expect(rules.locator('.mix-rules-body')).toContainText(MULTI_PROJ_RULE_SNIPPET);
    await rulesSummary.click();
    await expect(rules.locator('> details')).not.toHaveAttribute('open', '');

    // 首屏 1280x800 下双军首条兵种行完整露出且顶边水平严齐
    const rowABox = (await page.getByTestId('mix-a-row-0').boundingBox())!;
    const rowBBox = (await page.getByTestId('mix-b-row-0').boundingBox())!;
    expect(rowABox.y + rowABox.height).toBeLessThan(800);
    expect(rowBBox.y + rowBBox.height).toBeLessThan(800);
    expect(Math.abs(rowABox.y - rowBBox.y)).toBeLessThanOrEqual(2);

    // .mix-context select 完整保留 issue 1632 双主题自定义箭头与 36px 右留白
    const strokeToken = theme === 'light' ? '%23636366' : '%23a1a1a6';
    const selStyle = await page.locator('#mix-a-age').evaluate((el) => {
      const s = getComputedStyle(el);
      return { appearance: s.appearance, bgImg: s.backgroundImage, padRight: s.paddingRight };
    });
    expect(selStyle.appearance).toBe('none');
    expect(selStyle.bgImg).toContain('data:image/svg+xml');
    expect(selStyle.bgImg).toContain(strokeToken);
    expect(selStyle.padRight).toBe('36px');

    await assertNoOverflowAndNowrap(page, `desktop-${theme}`);
    await assertAxeClean(page, `desktop-${theme}`);
    expect(errors).toEqual([]);
  });
}

test('issue 1635 静默首算无滚屏无焦点劫持、改参过期态、手动重算聚焦与裸链 fail-closed', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/duel?m=1');
  const mode = page.getByRole('radiogroup', { name: '模式', exact: true });
  await mode.getByRole('radio', { name: '1v1', exact: true }).focus();
  await page.keyboard.press('End');

  // 键盘切入混编：同步出果、无滚屏、混编 radio 保持焦点（不劫持焦点到结果标题）
  await expect(page.getByTestId('mixed-duel')).toBeVisible();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: '模式', exact: true }).getByRole('radio', { name: '混编', exact: true })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // 直接打开有效分享 URL：同步出果且无滚屏/无聚焦结果标题
  const validUrl = page.url();
  await page.goto(validUrl);
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator('#mix-result-title')).not.toBeFocused();

  // 改参立即进入过期态，手动点击主按钮同步出果并移焦结果标题
  await page.locator('#mix-a-qty-0').fill('15');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(page.getByText('配置已变化，请重新计算。', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await expect(page.locator('#mix-result-title')).toBeFocused();

  // issue 1682：裸 ?m=mix 纯模式直达规范化为与「混编」Tab 相同的完整链并静默首算
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.goto('./#/duel?m=mix');
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  expect(page.url()).toBe(validUrl);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator('#mix-result-title')).not.toBeFocused();
  await expect(page.getByTestId('duel-sticky-result')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toHaveCount(0);

  // issue 1682：显式坏链仍 fail-closed，保留原 URL、无结果无浮底条
  await page.goto('./#/duel?m=mix&ma={bad');
  await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
  expect(new URLSearchParams(page.url().split('?')[1]).toString()).toBe(new URLSearchParams('m=mix&ma={bad').toString());
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(page.getByTestId('duel-sticky-result')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('issue 1635 科技预设派生激活态 (.on + aria-pressed) 与空科技集不双高亮', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/duel?m=1');
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  const presets = page.locator('.side-a .mix-presets');
  const noneBtn = presets.getByRole('button', { name: '无科技', exact: true });
  const curBtn = presets.getByRole('button', { name: '当前时代科技', exact: true });
  const fullBtn = presets.getByRole('button', { name: '满科技', exact: true });

  // 默认帝王满科技仅「满科技」高亮
  await expect(fullBtn).toHaveClass(/\bon\b/);
  await expect(fullBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(curBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(noneBtn).toHaveAttribute('aria-pressed', 'false');

  // 切城堡（先换为骑士 38）点「当前时代科技」仅该钮高亮
  await page.goto(
    mixUrl(
      { civ: 'Franks', age: '3', techs: [], team: [], rows: [{ uid: '38', qty: '10' }] },
      { civ: 'Japanese', age: '3', techs: [], team: [], rows: [{ uid: '358', qty: '15' }] },
    ),
  );
  await expect(noneBtn).toHaveAttribute('aria-pressed', 'true');
  await curBtn.click();
  await expect(curBtn).toHaveClass(/\bon\b/);
  await expect(curBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(fullBtn).toHaveAttribute('aria-pressed', 'false');

  // 手动取消一项科技后全部不亮
  await page.locator('.side-a details.mix-techs > summary').click();
  await page.locator('#mix-a-techs input[type="checkbox"]:checked:not(:disabled)').first().uncheck();
  await expect(presets.locator('button.on')).toHaveCount(0);
  await expect(presets.locator('button[aria-pressed="true"]')).toHaveCount(0);

  // 黑暗时代零科技单位仅「无科技」高亮，绝不双高亮
  await page.goto(
    mixUrl(
      { civ: 'Franks', age: '1', techs: [], team: [], rows: [{ uid: '74', qty: '10' }] },
      { civ: 'Japanese', age: '1', techs: [], team: [], rows: [{ uid: '74', qty: '10' }] },
    ),
  );
  await expect(noneBtn).toHaveClass(/\bon\b/);
  await expect(noneBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(presets.locator('button.on')).toHaveCount(1);
});

for (const [width, height] of [
  [390, 844],
  [360, 760],
] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`issue 1635 手机 ${width}x${height} (${theme}) 首屏与三态浮底条、退场、层级与 Axe AA`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setViewportSize({ width, height });
      await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), theme);

      await page.goto('./#/duel?m=1');
      await page.getByRole('radio', { name: '混编', exact: true }).click();
      await expect(page.getByTestId('mixed-result')).toBeVisible();

      const sticky = page.getByTestId('duel-sticky-result');
      await expect(sticky).toBeVisible();
      await expect(sticky).toHaveAttribute('data-state', 'result');
      await expect(sticky.getByRole('button', { name: '看结果', exact: true })).toBeVisible();
      // 严禁含「计算混编结果」5 字防 strict-mode 冲突
      expect(await sticky.textContent()).not.toContain('计算混编结果');
      expect(await sticky.getAttribute('aria-label')).not.toContain('计算混编结果');

      // 首屏 A 方首行单位选择器与数量框位于浮底条上方可见
      const stickyBox = (await sticky.boundingBox())!;
      const unitBox = (await page.locator('#mix-a-unit-0').boundingBox())!;
      const qtyBox = (await page.locator('#mix-a-qty-0').boundingBox())!;
      expect(unitBox.y + unitBox.height).toBeLessThanOrEqual(stickyBox.y + 1);
      expect(qtyBox.y + qtyBox.height).toBeLessThanOrEqual(stickyBox.y + 1);

      // UnitPicker 弹层 z-index 严格高于浮底条（19）
      await page.locator('#mix-a-unit-0').click();
      await expect(page.locator('.up-panel')).toBeVisible();
      const zCheck = await page.evaluate(() => {
        const panel = document.querySelector('.up-panel');
        const bar = document.querySelector('[data-testid="duel-sticky-result"]');
        return {
          panelZ: panel ? Number(getComputedStyle(panel).zIndex) : 0,
          barZ: bar ? Number(getComputedStyle(bar).zIndex) : 0,
        };
      });
      expect(zCheck.panelZ).toBeGreaterThan(zCheck.barZ);
      await page.keyboard.press('Escape');

      // 点击「看结果」滚至 .mix-result（清开 60px 顶栏）、移焦结果标题并退场
      await sticky.getByRole('button', { name: '看结果', exact: true }).click();
      await expect(sticky).toHaveCount(0);
      await expect(page.locator('#mix-result-title')).toBeFocused();
      await expect.poll(() => page.locator('.mix-result').evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(56);

      // 滚回顶部改参进入 stale 态（重新计算），滚至 .mix-calculate 自动退场防双主按钮
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.locator('#mix-a-qty-0').fill('18');
      await expect(sticky).toBeVisible();
      await expect(sticky).toHaveAttribute('data-state', 'stale');
      await expect(sticky.getByRole('button', { name: '重新计算', exact: true })).toBeVisible();
      expect(await sticky.textContent()).not.toContain('计算混编结果');

      await page.locator('.mix-calculate').scrollIntoViewIfNeeded();
      await expect(sticky).toHaveCount(0);

      // 滚回顶部点浮底「重新计算」同步出果、定位结果区并退场
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(sticky).toHaveAttribute('data-state', 'stale');
      await sticky.getByRole('button', { name: '重新计算', exact: true }).click();
      await expect(page.getByTestId('mixed-result')).toBeVisible();
      await expect(page.locator('#mix-result-title')).toBeFocused();
      await expect(sticky).toHaveCount(0);

      // 旧 data 确认重校进入 ready 态（计算）
      const oldUrl = mixUrl(
        { civ: 'Franks', age: '4', techs: [], team: [], rows: [{ uid: '569', qty: '10' }] },
        { civ: 'Japanese', age: '4', techs: [], team: [], rows: [{ uid: '359', qty: '10' }] },
        { data: 'old-fixed-data' },
      );
      await page.goto(oldUrl);
      await expect(sticky).toHaveCount(0);
      await page.getByRole('button', { name: '确认使用当前数据重新校验', exact: true }).click();
      await expect(sticky).toBeVisible();
      await expect(sticky).toHaveAttribute('data-state', 'ready');
      await expect(sticky.getByRole('button', { name: '计算', exact: true })).toBeVisible();
      expect(await sticky.textContent()).not.toContain('计算混编结果');
      await sticky.getByRole('button', { name: '计算', exact: true }).click();
      await expect(page.getByTestId('mixed-result')).toBeVisible();
      await expect(page.locator('#mix-result-title')).toBeFocused();

      await assertNoOverflowAndNowrap(page, `mobile-${width}-${theme}`);
      await assertAxeClean(page, `mobile-${width}-${theme}`);
      expect(errors).toEqual([]);
    });
  }
}

test('issue 1635 去内部 ID 单源消歧与卡脚同源双形态禁带态双主题 Axe AA', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 双建筑同名（近卫军 41/759）+ 跨文明重名（战车 1962、楼船 1948）
  await page.goto(
    mixUrl(
      {
        civ: 'Goths',
        age: '4',
        techs: [],
        team: [],
        rows: [
          { uid: '41', qty: '10' },
          { uid: '759', qty: '10' },
        ],
      },
      {
        civ: 'Shu',
        age: '4',
        techs: [],
        team: [],
        rows: [
          { uid: '1962', qty: '8' },
          { uid: '1948', qty: '4' },
        ],
      },
    ),
  );
  await expect(page.getByTestId('mixed-result')).toBeVisible();

  // 行身份副标节点存在且被 aria-describedby 指向，无 ID、有单源消歧
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('aria-describedby', 'mix-a-identity-0');
  await expect(page.locator('#mix-a-identity-0')).toHaveText('Huskarl · 城堡 · 帝王时代 · 哥特');
  await expect(page.locator('#mix-a-identity-1')).toHaveText('Huskarl · 兵营 · 帝王时代 · 哥特');
  await expect(page.locator('#mix-b-identity-0')).toHaveText('War Chariot · 攻城武器厂 · 帝王时代 · 蜀');
  await expect(page.locator('#mix-b-identity-1')).toHaveText('Lou Chuan · 帝王时代 · 蜀');

  // 战果明细表与展开快照 0 处内部 ID、0 处双括号且消歧清晰
  const result = page.getByTestId('mixed-result');
  await result.locator('details.mix-input-snapshot > summary').click();
  const tableText = (await result.locator('.mix-results-table').allInnerTexts()).join('\n');
  const snapshotText = await result.locator('details.mix-input-snapshot').innerText();
  for (const label of ['近卫军（城堡）', '近卫军（兵营）', '战车（攻城武器厂）', '楼船（Lou Chuan）']) {
    expect(tableText).toContain(label);
    expect(snapshotText).toContain(label);
  }
  expect(tableText).not.toMatch(/具体 ID|\bID\s*\d+/);
  expect(snapshotText).not.toMatch(/具体 ID|\bID\s*\d+/);
  expect(tableText).not.toMatch(/（[^）]*（/);
  expect(snapshotText).not.toMatch(/（[^）]*（/);

  // 2. 同源双形态禁带态（1740 + 1761）子形态零双括号 + 360 浅深双主题 Axe AA（含 .mix-training.is-blocked 对比度）
  const dualFormUrl = mixUrl(
    {
      civ: 'Bengalis',
      age: '4',
      techs: [],
      team: [],
      rows: [
        { uid: '1740', qty: '10' },
        { uid: '1761', qty: '10' },
      ],
    },
    { civ: 'Japanese', age: '4', techs: [], team: [], rows: [{ uid: '359', qty: '20' }] },
  );
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto(dualFormUrl);
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => localStorage.setItem('aoe2-theme', t), theme);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.locator('#mix-a-identity-0')).toHaveText('Elite Ratha (Melee) · 帝王时代 · 孟加拉');
    await expect(page.locator('.side-a .mix-card-foot .mix-training.is-blocked')).toBeVisible();
    await assertNoOverflowAndNowrap(page, `blocked-360-${theme}`);
    await assertAxeClean(page, `blocked-360-${theme}`);
  }
  expect(errors).toEqual([]);
});

test('issue 1682 纯模式直达：规范化 replace、单步后退、刷新还原、复制完整链、改参过期态、手机浮底', async ({ page, context }) => {
  const errors = watchErrors(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/duel?m=1');
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  const validUrl = page.url();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await page.goto('./#/');
  await page.goto('./#/duel?m=mix');
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  expect(page.url()).toBe(validUrl);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator('#mix-result-title')).not.toBeFocused();
  await expect(page.getByTestId('duel-sticky-result')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByTestId('mixed-duel')).toHaveCount(0);
  await page.goForward();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  expect(page.url()).toBe(validUrl);
  await page.getByTestId('mix-share').click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(validUrl);
  await page.locator('#mix-a-qty-0').fill('15');
  await expect(page.getByText('配置已变化，请重新计算。', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await expect(page.locator('#mix-result-title')).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/duel?m=mix');
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await expect(page.getByTestId('duel-sticky-result')).toHaveAttribute('data-state', 'result');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('issue 1682 纯模式直达：资料加载失败保原链不闪红，重试后完成规范化与首算', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on(
    'console',
    (m) => m.type() === 'error' && !/trees|Failed to load resource|net::ERR/i.test(`${m.text()} ${m.location().url}`) && errors.push(m.text()),
  );
  const trees = (url: URL) => /\/assets\/trees-[^/]+\.js$/.test(url.pathname) || url.pathname.endsWith('/data/game/trees.json');
  await page.route(trees, (route) => route.abort());
  await page.goto('./#/duel?m=mix');
  await expect(page.getByText('资料加载失败，链接与输入均保留。')).toBeVisible();
  expect(page.url()).toMatch(/#\/duel\?m=mix$/);
  await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toHaveCount(0);
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await page.unroute(trees);
  await page.getByRole('button', { name: '重试资料', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  const q = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  expect(q.get('m')).toBe('mix');
  expect(q.get('rule')).toBe('frontline-v2');
  expect(errors).toEqual([]);
});

test('issue 1682 非纯模式入口全部 fail-closed：损坏/空值/重复/未知参数保留原链、无结果无浮底', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/duel?m=1');
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  const valid = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  const cur = () => new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  const bad = [
    'm=mix&ma={bad',
    'm=mix&ma=',
    'm=mix&mb=',
    'm=mix&data=',
    'm=mix&rule=',
    'm=mix&m=mix',
    'm=n&m=mix',
    'm=mix&m=n',
    'm=mix&x=1',
    'm=mix&me=Franks',
  ];
  for (const q of bad) {
    await page.goto('./#/duel?' + q);
    await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
    expect(cur().toString()).toBe(new URLSearchParams(q).toString());
    await expect(page.getByTestId('mixed-result')).toHaveCount(0);
    await expect(page.getByTestId('duel-sticky-result')).toHaveCount(0);
    await expect(page.locator('.mix-calculate button:disabled')).toHaveCount(2);
  }
  for (const mutate of [(q: URLSearchParams) => q.set('mb', '{'), (q: URLSearchParams) => q.delete('rule'), (q: URLSearchParams) => q.set('m', 'Mix')]) {
    const q = new URLSearchParams(valid);
    mutate(q);
    await page.goto('./#/duel?' + q);
    await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
    expect(cur().toString()).toBe(q.toString());
    await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  }
  const qMb = new URLSearchParams(valid);
  qMb.set('mb', '{');
  await page.goto('./#/duel?' + qMb);
  await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
  await page.getByRole('button', { name: '重新配置双方（清空损坏方案）' }).click();
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(0);
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await page.goto('./#/duel?m=Mix');
  await expect(page.getByTestId('mixed-duel')).toHaveCount(0);
  await expect.poll(() => cur().get('m')).toBe('1');
  expect(errors).toEqual([]);
});

test('issue 1682 自定义单兵切混编仍迁移当前双方，不被裸链默认覆盖', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./#/duel?m=n&a=359.Japanese.4..&b=567.Japanese.4..&na=20&nb=10');
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  const q = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  expect(JSON.parse(q.get('ma')!).rows[0]).toMatchObject({ uid: '359', qty: '20' });
  expect(JSON.parse(q.get('mb')!).rows[0]).toMatchObject({ uid: '567', qty: '10' });
  expect(errors).toEqual([]);
});
