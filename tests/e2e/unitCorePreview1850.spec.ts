import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function openAt(page: Page, hash: string, theme: 'light' | 'dark' = 'light') {
  if (!page.url().startsWith('http')) await page.goto('./#/');
  await page.evaluate((mode) => {
    window.localStorage.setItem('aoe2-theme', mode);
    document.documentElement.setAttribute('data-theme', mode);
  }, theme);
  await page.goto(`./#${hash}`);
  await expect(page.locator('#unit h1')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

function mode(page: Page, name: '基础属性' | '文明加成' | '帝王满科技') {
  return page.locator('#unit-core [role="radiogroup"][aria-label="属性视图模式"]').getByRole('radio', { name, exact: true });
}
function stat(page: Page, key: string) {
  return page.locator(`#unit-core [data-stat="${key}"]`);
}
async function selectMode(page: Page, name: '文明加成' | '帝王满科技') {
  await mode(page, name).click();
  await expect(mode(page, name)).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-t="unit-core-footer"]')).toBeVisible();
}
type DeltaSource = 'age-auto' | 'civ' | 'own-team' | 'tech';

async function expectDelta(page: Page, key: string, value: string, expected: readonly { source: DeltaSource; text: string }[]) {
  const tile = stat(page, key);
  await expect(tile.locator('.ud-stat-val .num').first()).toHaveText(value);
  await expect(tile.locator('.ud-stat-val .ud-core-delta')).toHaveCount(0);
  const pills = tile.locator('.ud-core-deltas .ud-core-delta');
  await expect(pills).toHaveCount(expected.length);
  for (let i = 0; i < expected.length; i++) {
    await expect(pills.nth(i)).toHaveAttribute('data-source', expected[i]!.source);
    await expect(pills.nth(i)).toHaveText(expected[i]!.text);
  }
}
async function assertDeltasInsideTile(page: Page) {
  const overflow = await page.locator('#unit-core .ud-stat').evaluateAll((tiles) => {
    const bad: { stat: string; text: string; deltaRight: number; tileRight: number }[] = [];
    for (const tile of tiles) {
      const tileRight = tile.getBoundingClientRect().right;
      for (const delta of tile.querySelectorAll('.ud-core-delta')) {
        const deltaRight = delta.getBoundingClientRect().right;
        if (deltaRight > tileRight + 1) {
          bad.push({
            stat: tile.getAttribute('data-stat') ?? '',
            text: delta.textContent?.trim() ?? '',
            deltaRight: Math.round(deltaRight * 10) / 10,
            tileRight: Math.round(tileRight * 10) / 10,
          });
        }
      }
    }
    return bad;
  });
  expect(overflow).toEqual([]);
}
async function assertNoNwWrap(page: Page) {
  const wrapped = await page.locator('#unit-core .nw, aside.ds-aside .nw').evaluateAll((els) =>
    els
      .filter((el) => {
        const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        if (!rects.length) return false;
        const tops = rects.map((r) => r.top);
        return Math.max(...tops) - Math.min(...tops) > 6;
      })
      .map((el) => el.textContent?.trim()),
  );
  expect(wrapped).toEqual([]);
}
async function expectCoreTargets(page: Page) {
  const small = await page.locator('#unit-core button, #unit-core a, aside.ds-aside button, aside.ds-aside a').evaluateAll((els) =>
    els
      .filter((el) => {
        if (el.tagName === 'A' && el.closest('.ud-rof-diff, .ud-charge-source')) return false;
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden' && (r.width < 43.5 || r.height < 43.5);
      })
      .map((el) => ({ text: el.textContent?.trim().slice(0, 40), w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height })),
  );
  expect(small).toEqual([]);
}

test.describe('issue 1850 核心属性三态切换', () => {
  test('AC01 长弓兵三态、精锐保留、键盘 roving tabindex 与满科技来源', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/unit/8', 'light');
    await expect(page.locator('#unit-core h2')).toHaveText('实时战力画像');
    await expect(page.locator('[data-t="unit-core-civ-badge"]')).toContainText('不列颠');
    await expect(mode(page, '基础属性')).toHaveAttribute('aria-checked', 'true');
    await expect(stat(page, 'hp').locator('.ud-stat-val')).toContainText('35');
    await expect(stat(page, 'hp').locator('.ud-core-delta')).toHaveCount(0);
    await expect(page.locator('#unit-core .ud-attack-timing')).toHaveAttribute('aria-label', '目录基础攻击计时');
    await expect(page.locator('[data-t="unit-core-footer"]')).toHaveCount(0);

    await mode(page, '基础属性').focus();
    await page.keyboard.press('ArrowRight');
    await expect(mode(page, '文明加成')).toBeFocused();
    await expect(mode(page, '文明加成')).toHaveAttribute('aria-checked', 'true');
    await expect(mode(page, '文明加成')).toHaveAttribute('tabindex', '0');
    await expect(mode(page, '基础属性')).toHaveAttribute('tabindex', '-1');
    await expect(page.locator('[data-t="unit-core-agebar"]')).toBeVisible();
    await expectDelta(page, 'rng', '6', [{ source: 'civ', text: '文明被动 +1' }]);
    await expectDelta(page, 'los', '8', [{ source: 'civ', text: '文明被动 +1' }]);
    await expect(page.locator('[data-t="unit-core-sources"]')).toContainText('步弓手在城堡/帝王时代的射程 +1/+2');

    await page.locator('[data-t="unit-core-config"] [data-age="4"]').click();
    await expectDelta(page, 'rng', '7', [{ source: 'civ', text: '文明被动 +2' }]);
    await expectDelta(page, 'los', '9', [{ source: 'civ', text: '文明被动 +2' }]);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('[data-t="unit-core-config"] [data-age="3"]')).toBeFocused();
    await expectDelta(page, 'rng', '6', [{ source: 'civ', text: '文明被动 +1' }]);

    await selectMode(page, '帝王满科技');
    await expect(page.locator('[data-t="unit-core-full-bar"]')).toContainText('帝王时代 · 已计入不列颠全部 8 项生效科技（不含征招与未建模机制）');
    await expectDelta(page, 'atk', '10', [{ source: 'tech', text: '科技 +4' }]);
    await expectDelta(page, 'ma', '3', [{ source: 'tech', text: '科技 +3' }]);
    await expectDelta(page, 'pa', '4', [{ source: 'tech', text: '科技 +4' }]);
    await expectDelta(page, 'rng', '11', [
      { source: 'civ', text: '文明被动 +2' },
      { source: 'tech', text: '科技 +4' },
    ]);
    await expectDelta(page, 'los', '13', [
      { source: 'civ', text: '文明被动 +2' },
      { source: 'tech', text: '科技 +4' },
    ]);
    await expect(page.locator('.ud-core-tech-chip')).toHaveCount(8);
    for (const name of ['箭羽', '射手软甲', '锥子箭', '射手皮甲', '英皇侍卫', '化学', '护腕', '射手锁甲']) {
      await expect(page.locator('.ud-core-tech-chip', { hasText: name })).toHaveCount(1);
    }
    await expect(page.locator('.ud-timing-head')).toHaveText('攻击节奏（帝王满科技）');
    await expect(page.locator('#unit-core .ud-attack-timing')).toHaveAttribute('aria-label', '攻击节奏（帝王满科技）');

    await page.locator('[role="radiogroup"][aria-label="普通或精锐"]').getByRole('radio', { name: '精锐' }).click();
    await expect(page).toHaveURL(/#\/unit\/530/);
    await expect(mode(page, '帝王满科技')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-t="unit-core-agebar"]')).toHaveCount(0);
    await expectDelta(page, 'atk', '11', [{ source: 'tech', text: '科技 +4' }]);
    await expectDelta(page, 'rng', '12', [
      { source: 'civ', text: '文明被动 +2' },
      { source: 'tech', text: '科技 +4' },
    ]);
    await expect(stat(page, 'hp').locator('.ud-stat-val')).toContainText('40');
    await page.locator('[role="radiogroup"][aria-label="普通或精锐"]').getByRole('radio', { name: '普通' }).click();
    await expect(page).toHaveURL(/#\/unit\/8/);
    await expect(mode(page, '帝王满科技')).toHaveAttribute('aria-checked', 'true');
    await expectDelta(page, 'rng', '11', [
      { source: 'civ', text: '文明被动 +2' },
      { source: 'tech', text: '科技 +4' },
    ]);
  });

  test('AC02 多文明引导、地址同步、不可训练拦截与一键切回', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/unit/38', 'light');
    await mode(page, '文明加成').click();
    await expect(page.locator('[data-t="unit-core-guide"]')).toContainText('请先选择可训练骑士的文明（共 41 个可用文明）');
    await expect(page.locator('[data-t="unit-core-guide"]')).toContainText('本站不构造无归属文明的通用满科技');
    await expect(stat(page, 'hp').locator('.ud-stat-val')).toContainText('100');
    await expect(page.locator('#unit-core-civ')).toHaveCount(0);
    await page.locator('[data-t="unit-core-civ-guide"]', { hasText: '选择文明' }).click();
    await expect(page.locator('#unitciv')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.cp-panel')).toBeVisible();
    await expect(page.locator('.cp-panel [role="option"][data-civ="Aztecs"]')).toHaveCount(0);
    await page.locator('.cp-panel .cp-q').fill('Franks');
    await page.locator('.cp-panel [role="option"][data-civ="Franks"]').click();
    await expect(page).toHaveURL(/#\/unit\/38\?civ=Franks/);
    await expect(page.locator('#unitciv')).toHaveAttribute('data-value', 'Franks');
    await expect(page.locator('[data-t="unit-core-civ-badge"]')).toContainText('法兰克');
    await expect(page.locator('#unit-core-title')).toBeFocused();
    await expect(page.locator('[data-t="unit-core-footer"]')).toBeVisible();
    await expectDelta(page, 'hp', '120', [{ source: 'civ', text: '文明被动 +20' }]);
    await expectDelta(page, 'los', '6', [{ source: 'own-team', text: '本方团队 +2' }]);
    await expect(page.locator('[data-t="unit-core-sources"]')).toContainText('骑乘单位从封建时代开始生命值 +20%');
    await expect(page.locator('[data-t="unit-core-sources"]')).toContainText('骑士系视野 +2');

    await openAt(page, '/unit/38?civ=Aztecs', 'light');
    await expect(mode(page, '文明加成')).toHaveAttribute('aria-checked', 'true');
    await mode(page, '文明加成').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(mode(page, '基础属性')).toBeFocused();
    await expect(mode(page, '基础属性')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(mode(page, '文明加成')).toBeFocused();
    await expect(mode(page, '文明加成')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(mode(page, '帝王满科技')).toBeFocused();
    await expect(mode(page, '帝王满科技')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-t="unit-core-cannot-train"]')).toContainText('阿兹特克无法训练骑士，当前维持目录基础属性');
    await expect(stat(page, 'hp').locator('.ud-stat-val')).toContainText('100');
    await expect(page.locator('[data-t="unit-core-footer"]')).toHaveCount(0);
    await page.locator('[data-t="unit-core-civ-fix"]', { hasText: '切换可用文明' }).click();
    await expect(page.locator('#unitciv')).toHaveAttribute('aria-expanded', 'true');
    await page.locator('.cp-panel .cp-q').fill('Franks');
    await page.locator('.cp-panel [role="option"][data-civ="Franks"]').click();
    await expect(page).toHaveURL(/#\/unit\/38\?civ=Franks/);
    await expect(page.locator('[data-t="unit-core-cannot-train"]')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-core-civ-badge"]')).toContainText('法兰克');
    await expect(page.locator('#unit-core-title')).toBeFocused();
    await expect(mode(page, '帝王满科技')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-t="unit-core-full-bar"]')).toContainText('已计入法兰克全部 7 项生效科技');

    await openAt(page, '/unit/8?civ=Franks', 'light');
    await mode(page, '帝王满科技').click();
    await expect(page.locator('[data-t="unit-core-cannot-train"]')).toContainText('法兰克无法训练长弓兵，当前维持目录基础属性');
    await page.locator('[data-t="unit-core-cannot-train"]').getByRole('button', { name: '切回不列颠' }).click();
    await expect(page).toHaveURL(/#\/unit\/8\?civ=Britons/);
    await expect(page.locator('[data-t="unit-core-cannot-train"]')).toHaveCount(0);
    await expect(mode(page, '帝王满科技')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-t="unit-core-full-bar"]')).toContainText('已计入不列颠全部 8 项生效科技');
    await expectDelta(page, 'rng', '11', [
      { source: 'civ', text: '文明被动 +2' },
      { source: 'tech', text: '科技 +4' },
    ]);
  });

  test('AC02 minr 实时投影：印加归零且罗马团队加成文明态不为空', async ({ page }) => {
    await openAt(page, '/unit/6?civ=Incas', 'light');
    await selectMode(page, '帝王满科技');
    await expect(page.locator('.ud-core-extended')).toContainText('最小射程 0 科技 -1 基础 1');
    await expect(stat(page, 'rng').locator('.ud-stat-sub')).not.toContainText('最小射程 1');
    await expect(page.locator('[data-t="unit-core-sources"]')).toContainText('安第斯弹弓');

    await openAt(page, '/unit/279?civ=Romans', 'light');
    await selectMode(page, '文明加成');
    await expect(stat(page, 'rng').locator('.ud-stat-sub')).toContainText('最小射程 1');
    await expect(page.locator('.ud-core-extended')).toContainText('最小射程 1 本方团队 -1 基础 2');
    await expect(page.locator('[data-t="unit-core-empty"]')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-core-age-auto-note"]')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-core-sources"]')).toContainText('降低蝎式弩的最小射程');
    await expect(page.locator('.ud-core-warn-pill', { hasText: '直线穿透' })).toBeVisible();
    await selectMode(page, '帝王满科技');
    await expect(stat(page, 'rng').locator('.ud-stat-sub')).toContainText('最小射程 1 · 基础 7');
    await expectDelta(page, 'rof', '2.70 秒', [{ source: 'tech', text: '科技 -0.90 秒' }]);
    await expect(page.locator('#unit-core [data-stat="rof"] .ud-stat-sub')).toContainText('基础 3.60 秒');
  });

  test('AC03 子形态、零变化空态、仅升时代自动提示、造价隔离、运输载量与圣物基线', async ({ page }) => {
    await openAt(page, '/unit/1738', 'light');
    await selectMode(page, '帝王满科技');
    await expect(stat(page, 'atk').locator('.ud-stat-sub')).toContainText('近战攻击 · 基础 10');
    await expect(page.locator('.ud-core-extended')).not.toContainText('有效训练价');
    await expect(page.locator('.ud-core-extended')).not.toContainText('训练时间');
    await expect(page.locator('[data-t="catalog-cost"]')).toHaveCount(0);

    await openAt(page, '/unit/1252', 'light');
    await selectMode(page, '文明加成');
    await expect(page.locator('.ud-core-footer')).toBeVisible();
    await expect(page.locator('.ud-core-footer')).not.toContainText('有效训练价');
    await expect(page.locator('.ud-core-footer')).not.toContainText('训练时间');

    await openAt(page, '/unit/1759', 'light');
    await selectMode(page, '文明加成');
    await expect(page.locator('[data-t="unit-core-empty"]')).toContainText('孟加拉在城堡时代对本单位无已建模的被动属性或造价加成，面板维持基础值。');

    await openAt(page, '/unit/1974', 'light');
    await selectMode(page, '文明加成');
    await expect(page.locator('[data-t="unit-core-age-auto-note"]')).toContainText(
      '吴在城堡时代对本单位无额外文明被动或造价加成（以上仅含全文明通用升时代自动变化）。',
    );
    await expect(page.locator('[data-t="unit-core-age-auto-note"]')).toContainText('可在「交互配置」切换「帝王」查看高时代被动');
    await page.locator('[data-t="unit-core-config"] [data-age="4"]').click();
    await expectDelta(page, 'atk', '10', [{ source: 'civ', text: '文明被动 +2' }]);

    await openAt(page, '/unit/763', 'light');
    const baseCost = await page.locator('[data-t="catalog-cost"]').innerText();
    await selectMode(page, '帝王满科技');
    await expect(page.locator('[data-t="catalog-cost"]')).toHaveText(baseCost, { useInnerText: true });
    await expectDelta(page, 'rof', '1.61 秒', [{ source: 'tech', text: '科技 -0.29 秒' }]);
    await expect(page.locator('#unit-core [data-stat="rof"] .ud-core-delta.is-good')).toHaveText('科技 -0.29 秒');
    await expect(page.locator('.ud-core-extended')).toContainText('准确度 100% 科技 +20% 基础 80%');
    await expect(page.locator('.ud-core-extended')).toContainText('单兵有效训练价');
    await expect(page.locator('.ud-core-extended')).toContainText('39 木材');
    await expect(page.locator('.ud-core-extended')).toContainText('39 黄金');
    await expect(page.locator('.ud-core-extended')).toContainText('口径：单兵有效训练价，不含一次性研究费；训练时间不含征招与建筑加速。');

    await openAt(page, '/unit/545?civ=Saracens', 'light');
    await selectMode(page, '文明加成');
    await page.locator('[data-t="unit-core-config"] [data-age="1"]').click();
    await expect(page.locator('.ud-core-extended')).toContainText('运输载量 40 文明被动 +20 基础 20');
    await page.locator('[data-t="unit-core-config"] [data-age="4"]').click();
    await expect(page.locator('.ud-core-extended')).toContainText('运输载量 55 通用升时代 +15 文明被动 +20 基础 20');

    await openAt(page, '/unit/1234', 'light');
    await selectMode(page, '帝王满科技');
    await expect(page.locator('.ud-core-warn-pill', { hasText: '立陶宛圣物加攻：当前按 0 件基线计算' })).toBeVisible();
  });

  test('AC04 一键承接 #unit-sim 精确路由并且不重复推历史', async ({ page }) => {
    await openAt(page, '/unit/8', 'light');
    await selectMode(page, '帝王满科技');
    const before = await page.evaluate(() => history.length);
    await page.locator('[data-t="unit-core-open-sim"]').click();
    await expect(page).toHaveURL(/#\/unit\/8\/Britons\/4\/3,47,199,200,201,211,212,219\?tab=sim/);
    await expect(page.locator('#unit-sim')).toBeInViewport();
    await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Britons');
    await expect(page.locator('#simage')).toHaveAttribute('data-value', '4');
    for (const name of ['箭羽', '锥子箭', '护腕', '化学', '英皇侍卫']) {
      await expect(page.locator('#sim')).toContainText(name);
    }
    await expect(page.locator('#sim input[type="checkbox"]:checked')).toHaveCount(8);
    const afterOne = await page.evaluate(() => history.length);
    expect(afterOne).toBeGreaterThanOrEqual(before);
    await page.locator('[data-t="unit-core-open-sim"]').click();
    expect(await page.evaluate(() => history.length)).toBe(afterOne);
  });

  test('AC04 科技树加载中与失败重试均维持基础值并可恢复', async ({ page }) => {
    let fail = false;
    let hold = true;
    await page.route('**/assets/*trees*.js', async (route) => {
      if (fail) return route.abort();
      if (hold) await new Promise((resolve) => setTimeout(resolve, 1200));
      return route.continue();
    });
    await openAt(page, '/unit/8', 'light');
    await mode(page, '文明加成').click();
    await expect(page.locator('[data-t="unit-core-trees-loading"]')).toContainText('正在加载文明科技树，稍后自动显示计算结果');
    await expect(stat(page, 'rng').locator('.ud-stat-val')).toContainText('5');
    hold = false;
    await expect(page.locator('[data-t="unit-core-footer"]')).toBeVisible({ timeout: 5000 });
    await expectDelta(page, 'rng', '6', [{ source: 'civ', text: '文明被动 +1' }]);

    fail = true;
    await page.goto('about:blank');
    await page.goto('./#/unit/38?civ=Franks');
    await expect(page.locator('#unit h1')).toContainText('骑士');
    await mode(page, '文明加成').click();
    await expect(page.locator('[data-t="unit-core-trees-error"]')).toContainText('科技树资料加载失败，暂无法计算加成与满科技', { timeout: 8000 });
    fail = false;
    await page.locator('[data-t="unit-core-trees-error"] button').click();
    await expect(page.locator('[data-t="unit-core-footer"]')).toBeVisible();
    await expectDelta(page, 'hp', '120', [{ source: 'civ', text: '文明被动 +20' }]);
  });

  test('AC01/AC04 1280、390、360 × 浅深主题零溢出、数字零折行、44px 热区与 Axe', async ({ page }) => {
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
      [360, 760],
    ] as const) {
      for (const theme of ['light', 'dark'] as const) {
        await page.setViewportSize({ width, height });
        await openAt(page, '/unit/8', theme);
        await selectMode(page, '帝王满科技');
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${width}/${theme}`).toBeLessThanOrEqual(0);
        await assertNoNwWrap(page);
        await expectCoreTargets(page);
      }
    }

    await page.setViewportSize({ width: 360, height: 760 });
    await openAt(page, '/unit/74?civ=Burmese', 'dark');
    await selectMode(page, '文明加成');
    await expect(page.locator('[data-t="unit-core-config"] [data-age]')).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), '360/dark/74').toBeLessThanOrEqual(0);
    await assertNoNwWrap(page);
    await expectCoreTargets(page);
    const mobileAxe = await new AxeBuilder({ page }).include('#unit-core').include('aside.ds-aside').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(mobileAxe.violations, JSON.stringify(mobileAxe.violations)).toEqual([]);

    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/unit/8', 'light');
    await selectMode(page, '帝王满科技');
    const lightAxe = await new AxeBuilder({ page }).include('#unit-core').include('aside.ds-aside').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(lightAxe.violations, JSON.stringify(lightAxe.violations)).toEqual([]);
    await openAt(page, '/unit/8', 'dark');
    await selectMode(page, '帝王满科技');
    const darkAxe = await new AxeBuilder({ page }).include('#unit-core').include('aside.ds-aside').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(darkAxe.violations, JSON.stringify(darkAxe.violations)).toEqual([]);
  });

  test('既有红线：390×844 /unit/11 hp/atk 底边不超过首屏', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openAt(page, '/unit/11', 'light');
    for (const key of ['hp', 'atk']) {
      const bottom = await stat(page, key).evaluate((el) => el.getBoundingClientRect().bottom);
      expect(bottom, key).toBeLessThanOrEqual(844);
    }
  });
});

test.describe('issue 1932 核心属性通用升时代与文明加成来源拆解', () => {
  test('AC1–AC3 撒克逊扈从部队、缅甸民兵与蒙古斥候骑兵原位来源拆解', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    // AC1：撒克逊普通扈从部队（2705）
    await openAt(page, '/unit/2705', 'light');
    await expect(page.locator('#unit-core .ud-core-delta')).toHaveCount(0);
    await selectMode(page, '文明加成');
    await expectDelta(page, 'los', '9', [{ source: 'age-auto', text: '通用升时代 +2' }]);
    await expect(stat(page, 'los').locator('.ud-stat-sub')).toContainText('基础 7');
    await expect(stat(page, 'los').locator('.ud-core-delta.is-src-civ')).toHaveCount(0);
    for (const key of ['hp', 'atk', 'ma', 'pa', 'spd', 'rng'] as const) {
      await expect(stat(page, key).locator('.ud-core-delta'), key).toHaveCount(0);
    }
    await expect(page.locator('[data-t="unit-core-age-auto-note"]')).toBeVisible();
    await expect(page.locator('[data-t="unit-core-sources"]')).toContainText('视野 +2');

    // AC2：缅甸民兵（74）
    await openAt(page, '/unit/74?civ=Burmese', 'light');
    await selectMode(page, '文明加成');
    await page.locator('[data-t="unit-core-config"] [data-age="2"]').click();
    await expectDelta(page, 'atk', '5', [{ source: 'civ', text: '文明被动 +1' }]);
    await expectDelta(page, 'los', '6', [{ source: 'age-auto', text: '通用升时代 +2' }]);
    await page.locator('[data-t="unit-core-config"] [data-age="1"]').click();
    await expect(page.locator('#unit-core .ud-core-delta')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-core-empty"]')).toBeVisible();

    // AC3：蒙古斥候骑兵（448）
    await openAt(page, '/unit/448?civ=Mongols', 'light');
    await selectMode(page, '文明加成');
    await page.locator('[data-t="unit-core-config"] [data-age="2"]').click();
    await expectDelta(page, 'los', '8', [
      { source: 'age-auto', text: '通用升时代 +2' },
      { source: 'own-team', text: '本方团队 +2' },
    ]);
    await expect(stat(page, 'los').locator('.ud-stat-sub')).toContainText('基础 4');
    await expectDelta(page, 'atk', '5', [{ source: 'age-auto', text: '通用升时代 +2' }]);
    await expectDelta(page, 'spd', '1.55', [{ source: 'age-auto', text: '通用升时代 +0.35' }]);
    await page.locator('[data-t="unit-core-config"] [data-age="3"]').click();
    await expectDelta(page, 'los', '10', [
      { source: 'age-auto', text: '通用升时代 +4' },
      { source: 'own-team', text: '本方团队 +2' },
    ]);
    await page.locator('[data-t="unit-core-config"] [data-age="4"]').click();
    await expectDelta(page, 'los', '12', [
      { source: 'age-auto', text: '通用升时代 +6' },
      { source: 'own-team', text: '本方团队 +2' },
    ]);
  });

  test('AC4–AC5 帝王满科技四类来源同屏、无时代条单位、延伸双源与减益红标', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    // AC4：撒克逊扈从部队满科技
    await openAt(page, '/unit/2705', 'light');
    await selectMode(page, '帝王满科技');
    await expectDelta(page, 'los', '12', [
      { source: 'age-auto', text: '通用升时代 +2' },
      { source: 'tech', text: '科技 +3' },
    ]);

    // AC4：蒙古斥候骑兵满科技同屏覆盖四类来源
    await openAt(page, '/unit/448?civ=Mongols', 'light');
    await selectMode(page, '帝王满科技');
    await expectDelta(page, 'hp', '78.54', [
      { source: 'civ', text: '文明被动 +13.54' },
      { source: 'tech', text: '科技 +20' },
    ]);
    await expectDelta(page, 'atk', '9', [
      { source: 'age-auto', text: '通用升时代 +2' },
      { source: 'tech', text: '科技 +4' },
    ]);
    await expectDelta(page, 'spd', '1.7', [
      { source: 'age-auto', text: '通用升时代 +0.35' },
      { source: 'tech', text: '科技 +0.15' },
    ]);
    await expectDelta(page, 'los', '12', [
      { source: 'age-auto', text: '通用升时代 +6' },
      { source: 'own-team', text: '本方团队 +2' },
    ]);

    // AC4：蒙古突骑满科技攻击间隔双源
    await openAt(page, '/unit/11', 'light');
    await selectMode(page, '帝王满科技');
    await expectDelta(page, 'rof', '1.43 秒', [
      { source: 'civ', text: '文明被动 -0.42 秒' },
      { source: 'tech', text: '科技 -0.25 秒' },
    ]);

    // AC5：帝王原生无时代条单位（蒙古翼骑兵 441）
    await openAt(page, '/unit/441?civ=Mongols', 'light');
    await selectMode(page, '文明加成');
    await expect(page.locator('[data-t="unit-core-agebar"]')).toHaveCount(0);
    await expectDelta(page, 'los', '12', [
      { source: 'age-auto', text: '通用升时代 +6' },
      { source: 'own-team', text: '本方团队 +2' },
    ]);

    // AC5：阿兹特克鹰斥候城堡训练时间双源延伸行
    await openAt(page, '/unit/751?civ=Aztecs', 'light');
    await selectMode(page, '文明加成');
    await page.locator('[data-t="unit-core-config"] [data-age="3"]').click();
    await expect(page.locator('.ud-core-extended')).toContainText('训练时间 30.4 秒 通用升时代 -9.6 秒 文明被动 -6 秒 基础 46 秒');

    // AC5：马普切长矛兵封建训练时间减益红标
    await openAt(page, '/unit/93?civ=Mapuche', 'light');
    await selectMode(page, '文明加成');
    await page.locator('[data-t="unit-core-config"] [data-age="2"]').click();
    const badPill = page.locator('.ud-core-extended .ud-core-delta[data-source="civ"][data-tone="bad"]');
    await expect(badPill).toHaveCount(1);
    await expect(badPill).toHaveText('文明被动 +25.3 秒');
  });

  test('AC6 四宽 × 浅深双主题零溢出、格内不超宽、零折行、热区与 Axe WCAG AA', async ({ page }) => {
    const scenarios = [
      { route: '/unit/2705', modeName: '文明加成' as const },
      { route: '/unit/448?civ=Mongols', modeName: '帝王满科技' as const },
    ];
    for (const [width, height] of [
      [1280, 800],
      [768, 1024],
      [390, 844],
      [360, 760],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const theme of ['light', 'dark'] as const) {
        for (const item of scenarios) {
          await openAt(page, item.route, theme);
          await expect(page.locator('#unit-core .ud-core-delta')).toHaveCount(0);
          await selectMode(page, item.modeName);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${item.route}@${width}/${theme}`).toBeLessThanOrEqual(0);
          await assertDeltasInsideTile(page);
          await assertNoNwWrap(page);
          await expectCoreTargets(page);
          const axe = await new AxeBuilder({ page }).include('#unit-core').include('aside.ds-aside').withTags(['wcag2a', 'wcag2aa']).analyze();
          expect(axe.violations, `${item.route}@${width}/${theme}: ${JSON.stringify(axe.violations)}`).toEqual([]);
        }
      }
    }
  });
});
