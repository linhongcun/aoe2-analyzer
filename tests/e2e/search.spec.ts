import { readFileSync } from 'node:fs';
import type { Route } from '@playwright/test';
import { BUILD_ALIAS_ROWS } from '../../src/data/aliases';
import { expect, expectAgeValue, expectAxeClean, expectNoHorizontalOverflow, pickAge, readUnitOptionValues, test, type Page } from './fixtures';

const buildName = (id: string) =>
  (JSON.parse(readFileSync(new URL(`../../data/game/build-orders/${id}.json`, import.meta.url), 'utf8')) as { name: { zh: string } }).name.zh;
const monkName = (JSON.parse(readFileSync(new URL('../../data/game/units.json', import.meta.url), 'utf8')) as { id: number; zh: string }[]).find(
  (u) => u.id === 125,
)!.zh;

async function openPalette(page: Page, query?: string) {
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  await expect(box).toBeVisible();
  await expect(box).toBeFocused();
  if (query !== undefined) await box.fill(query);
  return { dialog, box, options: dialog.locator('.cmdk-list li[role="option"]') };
}

async function holdChunk(page: Page, pattern: RegExp) {
  let release!: () => void;
  let requests = 0;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(pattern, async (route: Route) => {
    requests++;
    await held;
    await route.continue();
  });
  return {
    wait: () => expect.poll(() => requests, '必须实际拦截目标分包').toBe(1),
    release,
    dispose: async () => {
      release();
      await page.unrouteAll({ behavior: 'wait' });
    },
  };
}

test('全局搜索懒加载：分包未到时占位非 option、提前输入不丢字、放行后出开局与单位别名', async ({ page, openHash }) => {
  // 1. 扣住 CommandPalette 分包，验证加载外壳非 option 且输入保真
  const paletteGate = await holdChunk(page, /\/assets\/CommandPalette-[^/]+\.js(?:\?.*)?$/);
  try {
    await openHash('/', { ready: '#home h1' });
    await page.keyboard.press('Control+k');
    await paletteGate.wait();
    const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
    const list = dialog.getByRole('listbox', { name: '搜索结果', exact: true });
    const loading = list.locator('li').filter({ hasText: /^加载中$/ });
    await expect(loading).toBeVisible();
    await expect(loading).toHaveAttribute('role', 'presentation');
    await expect(list.getByRole('option')).toHaveCount(0);
    await dialog.getByLabel('全局搜索', { exact: true }).fill('黑快直城');
    paletteGate.release();
    await expect(loading).toHaveCount(0);
    const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
    await expect(box).toHaveValue('黑快直城');
    await expect(list.getByRole('option').filter({ hasText: buildName('drush-fc') })).toBeVisible();
  } finally {
    await paletteGate.dispose();
  }

  // 2. 扣住 core 分包，验证正式面板挂载后等待异步单位别名「和尚」
  const coreGate = await holdChunk(page, /\/assets\/core-[^/]+\.js(?:\?.*)?$/);
  try {
    await page.reload();
    await expect(page.locator('#home h1')).toBeVisible();
    const { dialog, box } = await openPalette(page, '和尚');
    await coreGate.wait();
    const unitOptions = dialog.getByRole('option').filter({ has: page.locator('.tag', { hasText: /^单位$/ }) });
    await expect(unitOptions).toHaveCount(0);
    coreGate.release();
    await expect(unitOptions.filter({ hasText: monkName })).toBeVisible();
    await expect(box).toHaveValue('和尚');
  } finally {
    await coreGate.dispose();
  }
});

test('全局搜索空态 6 项高频直达、键盘导航与焦点归还、已退役页面零命中', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card' });
  const searchBtn = page.getByRole('button', { name: '全局搜索', exact: true });
  await searchBtn.click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  const options = dialog.getByRole('listbox', { name: '搜索结果', exact: true }).getByRole('option');
  await expect(options).toHaveCount(6);
  await expect(dialog.locator('[role="option"] .cmdk-t b')).toHaveText(['沙盘', '单位 PK', '生产与费用', '科技模拟器', '文明对比', '文明']);

  // 已退役入口零命中
  for (const retired of ['开一局', '手填复盘', '团战分工', '对局助手', '侦察辨析']) {
    await box.fill(retired);
    const titles = await dialog.locator('[role="option"] .cmdk-t b').allTextContents();
    for (const t of titles) expect(['开一局', '手填复盘', '团战分工', '对局助手', '侦察情报辨析卡']).not.toContain(t.trim());
  }

  // 键盘 ArrowDown / ArrowUp / aria-activedescendant 与 Enter 跳转
  for (const [q, label, path] of [
    ['持续', '持续生产', '/production'],
    ['市场', '市场买卖', '/market'],
    ['开局', '沙盘', '/sandbox'],
    ['jjhb', '经济科技收益', '/eco-payoff'],
    ['混编', '混编对战', '/duel?m=mix'],
  ] as const) {
    await box.fill(q);
    await expect(options.filter({ hasText: label }).first()).toBeVisible();
    const texts = (await options.allInnerTexts()).slice(0, 5);
    const idx = texts.findIndex((t) => t.includes(label));
    expect(idx, `${q} -> ${label}`).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < idx; i++) await page.keyboard.press('ArrowDown');
    const selectedId = await options.nth(idx).getAttribute('id');
    await expect(box).toHaveAttribute('aria-activedescendant', selectedId!);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`#${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    await expect(dialog).toHaveCount(0);
    if (q !== '混编') {
      await openHash('/civs', { ready: '#grid .card' });
      await searchBtn.click();
    }
  }

  // Esc 关闭归还触发按钮焦点
  await openHash('/civs', { ready: '#grid .card' });
  await searchBtn.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(searchBtn).toBeFocused();
});

test('全局搜索开局别名、大小写/空格不敏感、单位优先与匈牙利轻骑兵消歧（#1055）', async ({ page, openHash }) => {
  await openHash('/', { ready: '#home' });
  const { box, options } = await openPalette(page);

  for (const [alias, ids] of BUILD_ALIAS_ROWS.slice(0, 6)) {
    await box.fill(alias);
    const boHits = options.filter({ hasText: '沙盘 · 预置经典场景' });
    await expect(boHits.first()).toBeVisible();
    const texts = (await boHits.allInnerTexts()).slice(0, ids.length);
    const names = ids.map(buildName);
    for (const h of texts)
      expect(
        names.some((n) => h.includes(n)),
        `${alias}: ${h}`,
      ).toBe(true);
  }

  // 大小写/空格不敏感与兵种词不被开局压过
  await box.fill('Fast Castle');
  await expect(options.filter({ hasText: buildName('fast-castle-boom') }).first()).toBeVisible();
  for (const q of ['武士', '骑士', '长剑']) {
    await box.fill(q);
    await expect(options.filter({ has: page.locator('.tag', { hasText: /^单位$/ }) }).first()).toBeVisible();
    await expect(options.first()).not.toContainText('沙盘 · 预置经典场景');
  }

  // 简繁体「匈牙利轻骑兵」精确命中翼骑兵 441 而非波兰翼骑兵
  for (const alias of ['匈牙利轻骑兵', '匈牙利輕騎兵']) {
    await box.fill(alias);
    const units = options.filter({ has: page.locator('.tag', { hasText: /^单位$/ }) });
    await expect(units).toHaveCount(1);
    await expect(units.first()).toContainText('翼骑兵');
    await expect(units.first()).not.toContainText('波兰');
  }
  await options
    .filter({ has: page.locator('.tag', { hasText: /^单位$/ }) })
    .first()
    .click();
  await expect(page).toHaveURL(/#\/unit\/441$/);
});

test('CivPicker 键盘过滤防竞态 Enter、方向键选择、Tab 关闭回焦与空态提示', async ({ page, openHash }) => {
  await openHash('/sandbox?bo=scouts-18', { ready: '[data-t="timeline"]' });
  const trigger = page.locator('#tlciv');

  // 同一 tick 改值 + Enter 不得误选未匹配文明
  for (const text of ['法兰克', 'zzzz']) {
    await openHash('/sandbox?bo=scouts-18', { ready: '[data-t="timeline"]' });
    await trigger.click();
    await expect(page.locator('.cp-q')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.locator('.cp-q').evaluate((el: HTMLInputElement, t) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, t);
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, text);
    const civ = new URL(page.url().replace('#/', '')).searchParams.get('civ');
    expect(text === 'zzzz' ? [null] : [null, 'Franks']).toContain(civ);
    if (await page.locator('.cp-panel').count()) await page.keyboard.press('Escape');
  }

  // 正常输入 + Enter 选中法兰克，Tab 到关闭钮取消不改文明
  await openHash('/sandbox?bo=scouts-18', { ready: '[data-t="timeline"]' });
  await trigger.click();
  await expect(page.locator('.cp-q')).toBeFocused();
  await page.locator('.cp-q').fill('法兰克');
  await expect(page.locator('.cp-opt[data-civ="Franks"]')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/civ=Franks/);
  await expect(page.locator('[data-t="sum-civ"]')).toHaveText('按法兰克计');

  await trigger.click();
  await expect(page.locator('.cp-q')).toBeFocused();
  await page.locator('.cp-q').fill('zzzz');
  await expect(page.locator('.cp-empty')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.locator('.cp-panel .cp-x')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('UnitPicker（#1280）：文明置顶、拼音筛选、仅看可用、兵种芯片、空态与 AA 无障碍', async ({ page, openHash }) => {
  await openHash('/duel', { ready: '#duel-res', viewport: { width: 1280, height: 800 } });
  await page.locator('#duel-a-unit').click();
  const dialog = page.getByRole('dialog', { name: 'A 方单位', exact: true });
  await expect(dialog).toBeVisible();

  // 分批渲染与法兰克上下文置顶（掷斧兵 + 常用通用兵种）
  const initialCount = await dialog.locator('[role="option"]').count();
  expect(initialCount).toBeGreaterThanOrEqual(48);
  expect(initialCount).toBeLessThan(163);
  const firstFiveIds = await dialog.locator('[role="option"]').evaluateAll((els) => els.slice(0, 5).map((el) => el.getAttribute('data-unit')));
  expect(firstFiveIds).toEqual(['281', '83', '74', '93', '75']);
  await expectAxeClean(page, { include: '.up-panel', label: 'unit-picker-open' });

  // 拼音检索 yx -> 游侠 569；单字母 y -> 可用/不可用分组
  const search = dialog.locator('.cp-q');
  await search.fill('yx');
  await expect(dialog.locator('[role="option"]')).toHaveCount(1);
  await expect(dialog.locator('[role="option"]').first()).toHaveAttribute('data-unit', '569');
  await search.fill('y');
  await expect(dialog.locator('[data-unit-group="available"]')).toBeVisible();
  await expect(dialog.locator('[data-unit-group="unavailable"]')).toBeVisible();

  // 切换「仅看 法兰克可用」与兵种芯片（按键隔离不误关）
  const civToggle = dialog.getByRole('button', { name: /仅看 法兰克可用/ });
  await civToggle.focus();
  await page.keyboard.press('Enter');
  await expect(civToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('[data-unit-group="unavailable"]')).toHaveCount(0);
  const cavChip = dialog.getByRole('group', { name: '兵种快捷筛选' }).getByRole('button', { name: '骑兵', exact: true });
  await cavChip.focus();
  await page.keyboard.press('Space');
  await expect(cavChip).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('[role="option"][data-unit="569"]')).toBeVisible();

  // 空态位于 listbox 外部
  await search.fill('zzzz');
  await expect(dialog.locator('.up-empty')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('AgePicker（#1942）：桌面弹层键盘闭环、与 UnitOptionPicker 联动及 390px 抽屉无溢出', async ({ page, openHash }) => {
  await openHash('/garrison-healing?hv=1&b=109&civ=Britons&age=3&u=83&entry=enter&techs=&current=10&target=25', {
    ready: '#healing-age',
    viewport: { width: 1280, height: 900 },
  });
  const ageBtn = page.locator('#healing-age');
  const unitBtn = page.locator('#healing-unit');
  await expectAgeValue(ageBtn, '3');
  expect(await readUnitOptionValues(page, unitBtn)).toHaveLength(14);

  // 键盘展开、ArrowUp 仅移动高亮、Esc 取消回焦
  await ageBtn.focus();
  await page.keyboard.press('ArrowDown');
  const panel = page.locator('.agep-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[role="option"]')).toHaveCount(4);
  await page.keyboard.press('ArrowUp');
  await expectAgeValue(ageBtn, '3');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(ageBtn).toBeFocused();

  // 切换至封建时代：单位候选收缩至 8 项且刷新保留 age=2
  await pickAge(page, ageBtn, '2');
  expect(await readUnitOptionValues(page, unitBtn)).toHaveLength(8);
  expect(page.url()).toContain('age=2');
  await page.reload();
  await expectAgeValue(page.locator('#healing-age'), '2');

  // 390px 窄屏抽屉零溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#healing-age').click();
  await expect(page.locator('.agep-panel')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.keyboard.press('Escape');
});
