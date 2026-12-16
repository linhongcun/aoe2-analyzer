import AxeBuilder from '@axe-core/playwright';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const activeSelectors = {
  weapon: '.ud-weapon-card[aria-current="page"]',
  barrage: '.ud-form-pill[aria-current="page"]',
  dismount: '.ud-dismount-link',
  tier: '.ud-tier-eseg a[aria-checked="true"]',
} as const;

interface AnchorGeometry {
  hash: string;
  scrollY: number;
  innerHeight: number;
  switchTop: number;
  switchBottom: number;
  safeTop: number;
  activeTop: number;
  activeBottom: number;
  compareBoundary: number | null;
  focusMatches: boolean;
}

async function readGeometry(page: Page, activeSelector: string): Promise<AnchorGeometry> {
  return page.evaluate((selector) => {
    const switchEl = document.querySelector<HTMLElement>('[data-t="unit-form-archetype-switch"]');
    const active = switchEl?.querySelector<HTMLElement>(selector);
    const nav = document.querySelector<HTMLElement>('nav.detail-chapters')?.getBoundingClientRect();
    const topbar = document.querySelector<HTMLElement>('header.topbar')?.getBoundingClientRect();
    const stage = document.querySelector<HTMLElement>('#unit-core .ud-peer-stage');
    const radar = stage?.querySelector<HTMLElement>('#unit-core-radar');
    let compareBoundary: number | null;
    if (radar?.querySelector('[data-t="unit-radar-svg"]')) {
      const rect = radar.getBoundingClientRect();
      compareBoundary = rect.top + Math.min(180, rect.height);
    } else {
      const firstCell = stage?.querySelector<HTMLElement>('.ud-peer-cell');
      compareBoundary = firstCell?.getBoundingClientRect().bottom ?? null;
    }
    const sw = switchEl?.getBoundingClientRect();
    const ar = active?.getBoundingClientRect();
    return {
      hash: location.hash,
      scrollY: window.scrollY,
      innerHeight: window.innerHeight,
      switchTop: sw?.top ?? Number.NaN,
      switchBottom: sw?.bottom ?? Number.NaN,
      safeTop: Math.max(nav?.bottom ?? 0, topbar?.bottom ?? 0, 0) + 12,
      activeTop: ar?.top ?? Number.NaN,
      activeBottom: ar?.bottom ?? Number.NaN,
      compareBoundary,
      focusMatches: Boolean(active && document.activeElement === active),
    };
  }, activeSelector);
}

function expectSafeGeometry(g: AnchorGeometry, label: string): void {
  expect(g.scrollY, `${label}：页内切换不得回顶`).toBeGreaterThan(0);
  expect(g.switchTop, `${label}：切换区顶边须在双吸顶安全线以下`).toBeGreaterThanOrEqual(g.safeTop - 1);
  expect(g.activeTop, `${label}：激活控件顶边须在安全区`).toBeGreaterThanOrEqual(g.safeTop - 1);
  expect(g.activeBottom, `${label}：激活控件底边须完整可见`).toBeLessThanOrEqual(g.innerHeight - 11);
  expect(g.compareBoundary, `${label}：对比区开头须进入视口`).not.toBeNull();
  expect(g.compareBoundary!, `${label}：对比区开头须进入视口`).toBeLessThanOrEqual(g.innerHeight - 11);
  expect(g.focusMatches, `${label}：焦点须留在目标页激活控件`).toBe(true);
}

async function scrollSwitchTo(page: Page, top: number): Promise<void> {
  await page.evaluate((targetTop) => {
    const el = document.querySelector<HTMLElement>('[data-t="unit-form-archetype-switch"]');
    if (el) window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - targetTop);
  }, top);
  await expect(page.locator('[data-t="unit-form-archetype-switch"]')).toBeVisible();
}

async function clickAndExpectAnchored(
  page: Page,
  action: () => Promise<void>,
  url: RegExp,
  activeSelector: string,
  label: string,
): Promise<{ before: AnchorGeometry; after: AnchorGeometry }> {
  const before = await readGeometry(page, activeSelector);
  await action();
  await expect(page).toHaveURL(url);
  await expect(page.locator(activeSelector).first()).toBeVisible();
  const after = await readGeometry(page, activeSelector);
  expectSafeGeometry(after, label);
  return { before, after };
}

async function expectUnitAxeClean(page: Page, label: string): Promise<void> {
  const result = await new AxeBuilder({ page }).include('#unit').withTags(axeTags).analyze();
  const violations = result.violations
    .filter((v) => v.id !== 'label-content-name-mismatch')
    .map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 6) }));
  expect(violations, `${label} Axe 零违规`).toEqual([]);
}

test('孟加拉战车三档视口浅深主题锚定、双吸顶夹紧、满科技参数重算与无障碍', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const cases = [
    { width: 360, height: 800, startY: 560 },
    { width: 390, height: 844, startY: 547 },
    { width: 1280, height: 900, startY: 148 },
  ] as const;
  for (const viewport of cases) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${viewport.width}×${viewport.height} ${theme}`;
      await openHash('/unit/1759', { ready: '[data-t="unit-radar-svg"]', viewport, theme });
      await page.evaluate((y) => window.scrollTo(0, y), viewport.startY);
      const round = await clickAndExpectAnchored(
        page,
        () => page.locator('[data-weapon="melee"]').click(),
        /#\/unit\/1738/,
        activeSelectors.weapon,
        `${label} 远程切近战`,
      );
      expect(Math.abs(round.after.switchTop - round.before.switchTop), `${label} 舒适区相对顶距误差`).toBeLessThanOrEqual(2);
      const back = await clickAndExpectAnchored(
        page,
        () => page.locator('[data-weapon="ranged"]').click(),
        /#\/unit\/1759/,
        activeSelectors.weapon,
        `${label} 近战回远程`,
      );
      expect(Math.abs(back.after.switchTop - back.before.switchTop), `${label} 返程相对顶距误差`).toBeLessThanOrEqual(2);
      await expectNoHorizontalOverflow(page, `${label} 零水平溢出`);
      await expectNoWrappedNums(page, '#unit', `${label} 数字零折行`);
      await expectUnitAxeClean(page, label);
    }
  }

  await openHash('/unit/1759', { ready: '[data-t="unit-radar-svg"]', viewport: { width: 1280, height: 900 } });
  await page.evaluate(() => window.scrollTo(0, 420));
  const deep = await clickAndExpectAnchored(
    page,
    () => page.locator('[data-weapon="melee"]').click(),
    /#\/unit\/1738/,
    activeSelectors.weapon,
    '1280×900 深滚安全夹紧',
  );
  expect(deep.after.switchTop).toBeGreaterThanOrEqual(deep.after.safeTop - 1);

  await openHash('/unit/1759', { ready: '[data-t="unit-radar-svg"]', viewport: { width: 390, height: 844 } });
  await page.locator('#unit-core [role="radiogroup"][aria-label="属性视图模式"]').getByRole('radio', { name: '帝王满科技', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/1759\/Bengalis\/4\//);
  await page.evaluate(() => window.scrollTo(0, 547));
  await clickAndExpectAnchored(
    page,
    () => page.locator('[data-weapon="melee"]').click(),
    /#\/unit\/1738\/Bengalis\/4\//,
    activeSelectors.weapon,
    '390×844 帝王满科技近战',
  );
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num').first()).toHaveText('8.40');
  await clickAndExpectAnchored(
    page,
    () => page.locator('#unit-core .eseg').getByRole('radio', { name: '精锐', exact: true }).click(),
    /#\/unit\/1740\/Bengalis\/4\//,
    activeSelectors.tier,
    '390×844 满科技近战切精锐',
  );
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num').first()).toHaveText('9.60');
  await clickAndExpectAnchored(
    page,
    () => page.locator('[data-weapon="ranged"]').click(),
    /#\/unit\/1761\/Bengalis\/4\//,
    activeSelectors.weapon,
    '390×844 满科技精锐近战回远程',
  );
});

test('蜀战车、保加利亚骑兵、精英战车和普通精锐内联切换在三档视口统一锚定', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  type SwitchStep = {
    url: RegExp;
    selector: string;
    act: (page: Page) => Promise<void>;
  };
  const scenarios: readonly ({
    name: string;
    open: string;
    back?: SwitchStep;
  } & SwitchStep)[] = [
    {
      name: '精锐战车远程切近战',
      open: '/unit/1761',
      url: /#\/unit\/1740/,
      selector: activeSelectors.weapon,
      act: (page) => page.locator('[data-weapon="melee"]').click(),
      back: {
        url: /#\/unit\/1761/,
        selector: activeSelectors.weapon,
        act: (page) => page.locator('[data-weapon="ranged"]').click(),
      },
    },
    {
      name: '蜀战车集中射击切掩护',
      open: '/unit/1962',
      url: /#\/unit\/1980/,
      selector: activeSelectors.barrage,
      act: (page) => page.locator('.ud-form-pill', { hasText: '掩护' }).click(),
      back: {
        url: /#\/unit\/1962/,
        selector: activeSelectors.barrage,
        act: (page) => page.locator('.ud-form-pill', { hasText: '集中射击' }).click(),
      },
    },
    {
      name: '保加利亚城堡骑兵下马',
      open: '/unit/1225',
      url: /#\/unit\/1252/,
      selector: activeSelectors.dismount,
      act: (page) => page.locator('.ud-dismount-link').click(),
      back: {
        url: /#\/unit\/1225/,
        selector: activeSelectors.dismount,
        act: (page) => page.locator('.ud-dismount-link').click(),
      },
    },
    {
      name: '保加利亚精锐骑兵下马',
      open: '/unit/1227',
      url: /#\/unit\/1253/,
      selector: activeSelectors.dismount,
      act: (page) => page.locator('.ud-dismount-link').click(),
      back: {
        url: /#\/unit\/1227/,
        selector: activeSelectors.dismount,
        act: (page) => page.locator('.ud-dismount-link').click(),
      },
    },
    {
      name: '保加利亚营垒骑兵下马',
      open: '/unit/1254',
      url: /#\/unit\/1252/,
      selector: activeSelectors.dismount,
      act: (page) => page.locator('.ud-dismount-link').click(),
    },
    {
      name: '战车普通切精锐',
      open: '/unit/1759',
      url: /#\/unit\/1761/,
      selector: activeSelectors.tier,
      act: (page) => page.locator('#unit-core .eseg').getByRole('radio', { name: '精锐', exact: true }).click(),
      back: {
        url: /#\/unit\/1759/,
        selector: activeSelectors.tier,
        act: (page) => page.locator('#unit-core .eseg').getByRole('radio', { name: '普通', exact: true }).click(),
      },
    },
    {
      name: '近战战车普通切精锐',
      open: '/unit/1738',
      url: /#\/unit\/1740/,
      selector: activeSelectors.tier,
      act: (page) => page.locator('#unit-core .eseg').getByRole('radio', { name: '精锐', exact: true }).click(),
      back: {
        url: /#\/unit\/1738/,
        selector: activeSelectors.tier,
        act: (page) => page.locator('#unit-core .eseg').getByRole('radio', { name: '普通', exact: true }).click(),
      },
    },
    {
      name: '土耳其掷矛手切不可训练精锐',
      open: '/unit/7?civ=Turks',
      url: /#\/unit\/6(?:[/?]|$)/,
      selector: activeSelectors.tier,
      act: (page) => page.locator('#unit-core .eseg').getByRole('radio', { name: '精锐', exact: true }).click(),
      back: {
        url: /#\/unit\/7(?:[/?]|$)/,
        selector: activeSelectors.tier,
        act: (page) => page.locator('#unit-core .eseg').getByRole('radio', { name: '普通', exact: true }).click(),
      },
    },
    {
      name: '掷斧兵普通切精锐',
      open: '/unit/281',
      url: /#\/unit\/531/,
      selector: activeSelectors.tier,
      act: (page) => page.locator('#unit-core .eseg').getByRole('radio', { name: '精锐', exact: true }).click(),
      back: {
        url: /#\/unit\/281/,
        selector: activeSelectors.tier,
        act: (page) => page.locator('#unit-core .eseg').getByRole('radio', { name: '普通', exact: true }).click(),
      },
    },
  ];
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 1280, height: 900 },
  ] as const) {
    for (const scenario of scenarios) {
      const label = `${viewport.width}px ${scenario.name}`;
      await openHash(scenario.open, { ready: '[data-t="unit-form-archetype-switch"]', viewport });
      await scrollSwitchTo(page, 240);
      const round = await clickAndExpectAnchored(page, () => scenario.act(page), scenario.url, scenario.selector, label);
      expect(Math.abs(round.after.switchTop - round.before.switchTop), `${label} 相对顶距误差`).toBeLessThanOrEqual(2);
      if (scenario.back) {
        const back = await clickAndExpectAnchored(page, () => scenario.back!.act(page), scenario.back!.url, scenario.back!.selector, `${label} 返程`);
        expect(Math.abs(back.after.switchTop - back.before.switchTop), `${label} 返程相对顶距误差`).toBeLessThanOrEqual(2);
      }
    }
  }
});

test('键盘 Enter 与 Space 焦点连续、已激活自点零抖动且无冗余历史', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 900 },
  ] as const) {
    const label = `${viewport.width}px 键盘`;
    await openHash('/unit/1759', { ready: '[data-t="unit-form-archetype-switch"]', viewport });
    await scrollSwitchTo(page, 240);
    await page.locator('[data-weapon="melee"]').focus();
    await clickAndExpectAnchored(page, () => page.keyboard.press('Enter'), /#\/unit\/1738/, activeSelectors.weapon, `${label} 近战 Enter`);
    let tabReachedStage = false;
    for (let index = 0; index < 16 && !tabReachedStage; index++) {
      await page.keyboard.press('Tab');
      tabReachedStage = await page.evaluate(() => document.activeElement?.closest('#unit-core .ud-peer-stage') !== null);
    }
    expect(tabReachedStage, `${label} Tab 可顺畅进入雷达与数值区`).toBe(true);

    await openHash('/unit/1962', { ready: '[data-t="unit-form-archetype-switch"]', viewport });
    await scrollSwitchTo(page, 240);
    await page.locator('.ud-form-pill', { hasText: '掩护' }).focus();
    await clickAndExpectAnchored(page, () => page.keyboard.press('Enter'), /#\/unit\/1980/, activeSelectors.barrage, `${label} 蜀战车 Enter`);

    await openHash('/unit/1225', { ready: '[data-t="unit-form-archetype-switch"]', viewport });
    await scrollSwitchTo(page, 240);
    await page.locator('.ud-dismount-link').focus();
    await clickAndExpectAnchored(page, () => page.keyboard.press('Enter'), /#\/unit\/1252/, activeSelectors.dismount, `${label} 下马 Enter`);

    await openHash('/unit/281', { ready: '[data-t="unit-form-archetype-switch"]', viewport });
    await scrollSwitchTo(page, 240);
    await page.locator('#unit-core .eseg').getByRole('radio', { name: '精锐', exact: true }).focus();
    await clickAndExpectAnchored(page, () => page.keyboard.press('Space'), /#\/unit\/531/, activeSelectors.tier, `${label} 精锐 Space`);
    await page.locator('#unit-core .eseg').getByRole('radio', { name: '普通', exact: true }).focus();
    await clickAndExpectAnchored(page, () => page.keyboard.press('Enter'), /#\/unit\/281/, activeSelectors.tier, `${label} 普通 Enter`);

    await openHash('/unit/1759', { ready: '[data-t="unit-form-archetype-switch"]', viewport });
    await scrollSwitchTo(page, 240);
    const beforeWeapon = await readGeometry(page, activeSelectors.weapon);
    const historyBeforeWeapon = await page.evaluate(() => history.length);
    await page.locator('[data-weapon="ranged"]').click();
    await page.waitForTimeout(120);
    const afterWeapon = await readGeometry(page, activeSelectors.weapon);
    expect(await page.evaluate(() => history.length), `${label} 激活形态自点历史数`).toBe(historyBeforeWeapon);
    expect(afterWeapon.hash).toBe(beforeWeapon.hash);
    expect(Math.abs(afterWeapon.scrollY - beforeWeapon.scrollY), `${label} 激活形态自点零抖动`).toBeLessThanOrEqual(1);

    await openHash('/unit/281', { ready: '[data-t="unit-form-archetype-switch"]', viewport });
    await scrollSwitchTo(page, 240);
    const beforeTier = await readGeometry(page, activeSelectors.tier);
    const historyBeforeTier = await page.evaluate(() => history.length);
    await page.locator('#unit-core .eseg').getByRole('radio', { name: '普通', exact: true }).click();
    await page.waitForTimeout(120);
    const afterTier = await readGeometry(page, activeSelectors.tier);
    expect(await page.evaluate(() => history.length), `${label} 激活档位自点历史数`).toBe(historyBeforeTier);
    expect(afterTier.hash).toBe(beforeTier.hash);
    expect(Math.abs(afterTier.scrollY - beforeTier.scrollY), `${label} 激活档位自点零抖动`).toBeLessThanOrEqual(1);
  }
});

test('浏览器前进后退恢复滚动、外部冷开与跨兵种次级入口保持回顶、模拟器回归', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/unit/1759', { ready: '[data-t="unit-form-archetype-switch"]', viewport: { width: 390, height: 844 } });
  await scrollSwitchTo(page, 240);
  const initial = await readGeometry(page, activeSelectors.weapon);
  await page.locator('[data-weapon="melee"]').click();
  await expect(page).toHaveURL(/#\/unit\/1738/);
  await page.evaluate(() => window.scrollBy(0, 90));
  await page.waitForTimeout(80);
  const meleeScrolled = await page.evaluate(() => window.scrollY);
  await page.evaluate(() => {
    history.scrollRestoration = 'manual';
  });
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/1759/);
  await expect.poll(() => page.evaluate(() => window.scrollY), '后退恢复切换前滚动位置').toBe(initial.scrollY);
  await page.goForward();
  await expect(page).toHaveURL(/#\/unit\/1738/);
  await expect.poll(() => page.evaluate(() => window.scrollY), '前进恢复切换后滚动位置').toBe(meleeScrolled);

  await page.goto('about:blank');
  await openHash('/unit/1738', { ready: '[data-t="unit-form-archetype-switch"]', viewport: { width: 390, height: 844 } });
  expect(await page.evaluate(() => window.scrollY), '外部冷开严格回顶').toBe(0);

  await openHash('/units', { ready: '#ugrid [data-unit-id="1759"] .unit-name-link' });
  await page.locator('#ugrid [data-unit-id="1759"] .unit-name-link').click();
  await expect(page).toHaveURL(/#\/unit\/1759/);
  await expect.poll(() => page.evaluate(() => window.scrollY), '单位目录进入回顶').toBe(0);

  await openHash('/unit/1759', { ready: '[data-t="peers-table"]' });
  await page.locator('[data-t="peers-table"]').getByRole('link', { name: '战车（近战）', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/1738/);
  await expect.poll(() => page.evaluate(() => window.scrollY), '同类表另一形态入口回顶').toBe(0);

  await openHash('/unit/1759', { ready: '[data-t="peers-table"]' });
  await page.locator('[data-t="peers-table"]').getByRole('link', { name: '骑射手', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/39/);
  await expect.poll(() => page.evaluate(() => window.scrollY), '跨兵种同龄标杆入口回顶').toBe(0);

  await openHash('/unit/38', { ready: '#unit-obtain' });
  await page.locator('#unit-obtain a.ud-node', { hasText: '重装骑士' }).click();
  await expect(page).toHaveURL(/#\/unit\/283/);
  await expect.poll(() => page.evaluate(() => window.scrollY), '升级链入口回顶').toBe(0);

  await openHash('/unit/1738', { ready: '[data-t="unit-aside-origin"]' });
  await page.locator('[data-t="unit-aside-origin"]').click();
  await expect(page).toHaveURL(/#\/unit\/1759/);
  await expect.poll(() => page.evaluate(() => window.scrollY), '侧栏回原单位入口回顶').toBe(0);

  await openHash('/unit/1759', { ready: '[data-t="counter-threat-link"]' });
  await page.locator('[data-t="counter-threat-link"]').first().click();
  await expect(page).toHaveURL(/#\/unit\/\d+/);
  await expect.poll(() => page.evaluate(() => window.scrollY), '克制跨兵种入口回顶').toBe(0);

  await openHash('/unit/1759', { ready: '[data-t="dup-link"]' });
  await page.locator('[data-t="dup-link"]').first().click();
  await expect(page).toHaveURL(/#\/unit\/\d+/);
  await expect.poll(() => page.evaluate(() => window.scrollY), '相关同名单位入口回顶').toBe(0);

  await openHash('/unit/1740?tab=sim', { ready: '#sim .simtab' });
  await page.locator('[data-t="sim-form-back"]').click();
  await expect(page).toHaveURL(/#\/unit\/1761\?tab=sim/);
  const simTop = await page.locator('#unit-sim').evaluate((el) => el.getBoundingClientRect().top);
  expect(simTop, 'sim-form-back 仍定位至科技模拟器').toBeLessThan(220);
});
