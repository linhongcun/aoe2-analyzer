import { readFileSync } from 'node:fs';
import type { Route } from '@playwright/test';
import { expect, expectAgeValue, expectAxeClean, expectNoHorizontalOverflow, pickAge, readUnitOptionValues, test, type Page } from './fixtures';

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

test('全局搜索懒加载：分包未到时占位非 option、提前输入不丢字、放行后出沙盘与单位别名', async ({ page, openHash }) => {
  // 1. 扣住 CommandPalette 分包，验证加载外壳非 option 且输入保真
  const paletteGate = await holdChunk(page, /\/assets\/CommandPalette-[^/]+\.js(?:\?.*)?$/);
  try {
    await openHash('/', { ready: '#home h1' });
    await page.keyboard.press('Control+k');
    await paletteGate.wait();
    const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
    const inputBefore = dialog.getByLabel('全局搜索', { exact: true });
    await expect(dialog.getByRole('status')).toHaveText('正在加载搜索面板…');
    await expect(dialog.getByRole('listbox')).toHaveCount(0);
    await expect(dialog.getByRole('option')).toHaveCount(0);
    await expect(inputBefore).not.toHaveAttribute('role', 'combobox');
    await inputBefore.evaluate((el) => {
      (el as HTMLInputElement & { __probe?: string }).__probe = 'same-input';
    });
    await inputBefore.fill('沙盘');
    paletteGate.release();
    await expect(dialog.getByText('正在加载搜索面板…', { exact: true })).toHaveCount(0);
    const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
    await expect(box).toHaveValue('沙盘');
    expect(await box.evaluate((el) => (el as HTMLInputElement & { __probe?: string }).__probe)).toBe('same-input');
    await expect(dialog.getByRole('option').filter({ hasText: '沙盘' }).first()).toBeVisible();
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
    await expect(dialog.getByRole('status')).toHaveText('正在加载百科资料…');
    await expect(dialog.getByRole('listbox')).toHaveCount(0);
    await expect(dialog.locator('.cmdk-empty')).toHaveCount(0);
    await expect(box).toHaveAttribute('aria-expanded', 'false');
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
  await expect(dialog.locator('[role="option"] .cmdk-t b')).toHaveText(['沙盘', '单位 PK', '阵容推荐', '生产与费用', '科技模拟器', '文明']);

  // 已退役入口零命中
  for (const retired of ['开一局', '手填复盘', '团战分工', '对局助手', '侦察辨析']) {
    await box.fill(retired);
    const titles = await dialog.locator('[role="option"] .cmdk-t b').allTextContents();
    for (const t of titles) expect(['开一局', '手填复盘', '团战分工', '对局助手', '侦察情报辨析卡']).not.toContain(t.trim());
  }

  // 同一会话改写查询时选中项回到首个结果，避免沿用旧查询的 ArrowDown 位置
  await box.fill('a');
  await expect(options.first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  expect(await box.getAttribute('aria-activedescendant')).not.toBe(await options.first().getAttribute('id'));
  await box.fill('持续');
  await expect(options.filter({ hasText: '持续生产' }).first()).toBeVisible();
  await expect(box).toHaveAttribute('aria-activedescendant', (await options.first().getAttribute('id'))!);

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

test('全局搜索清净无经典预设、沙盘旧词直达、单位优先与匈牙利轻骑兵消歧（#1055）', async ({ page, openHash }) => {
  await openHash('/', { ready: '#home' });
  const { box, options } = await openPalette(page);

  for (const q of ['开局', '推演', '开局流程']) {
    await box.fill(q);
    await expect(options.filter({ hasText: '沙盘' }).first()).toBeVisible();
    await expect(options.filter({ hasText: '沙盘 · 预置经典场景' })).toHaveCount(0);
  }
  await box.fill('黑快直城');
  await expect(options.filter({ hasText: '沙盘 · 预置经典场景' })).toHaveCount(0);

  // 兵种词精确命中单位且零预置经典场景干扰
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
  await openHash('/sandbox', { ready: '#bociv' });
  const trigger = page.locator('#bociv');

  // 同一 tick 改值 + Enter 不得误选未匹配文明
  for (const text of ['法兰克', 'zzzz']) {
    await openHash('/sandbox', { ready: '#bociv' });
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
  await openHash('/sandbox', { ready: '#bociv' });
  await trigger.click();
  await expect(page.locator('.cp-q')).toBeFocused();
  await page.locator('.cp-q').fill('法兰克');
  await expect(page.locator('.cp-opt[data-civ="Franks"]')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/civ=Franks/);
  await expect(trigger).toContainText('法兰克');
  await expect(page.locator('.bo-civ-summary')).toBeVisible();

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

  // 390px 窄屏抽屉零溢出；紧凑布局先展开已收起的条件表单
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('healing-conditions-toggle').click();
  await expect(page.getByTestId('healing-conditions-form')).toBeVisible();
  await page.locator('#healing-age').click();
  await expect(page.locator('.agep-panel')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.keyboard.press('Escape');
});

test('全局搜索三分组聚合、实体优先、零高亮与加成行收敛（#2057）', async ({ page, openHash }) => {
  await openHash('/', { ready: '#home h1', viewport: { width: 1280, height: 900 } });
  const { dialog, box, options } = await openPalette(page);

  for (const [q, expectedFirstGroup] of [
    ['建筑', '页面与工具'],
    ['市场', '百科条目'],
    ['骑士', '百科条目'],
    ['攻城', '页面与工具'],
    ['开局', '页面与工具'],
    ['波斯', '百科条目'],
  ] as const) {
    await box.fill(q);
    await expect(options.first()).toBeVisible();
    const secHeaders = await dialog.locator('.cmdk-sec > span:first-child').allTextContents();
    expect(new Set(secHeaders).size, `${q}: 组标题不得重复`).toBe(secHeaders.length);
    expect(secHeaders[0], `${q}: 首组顺序`).toBe(expectedFirstGroup);
    if (secHeaders.includes('文明与团队加成')) {
      expect(secHeaders.at(-1), `${q}: 加成组必须置底`).toBe('文明与团队加成');
    }
    expect(await dialog.locator('.cmdk-list mark').count(), `${q}: 零 <mark>`).toBe(0);
    // 加成行只渲染 1 个 <small>（文明与类型副说明），不渲染英文长句 <small>
    const bonusRows = dialog.locator('.cmdk-list li[role="option"]:not([data-cmdk-action="bonus-more"]) .cmdk-t-bonus');
    const bonusCount = await bonusRows.count();
    for (let i = 0; i < bonusCount; i++) {
      await expect(bonusRows.nth(i).locator('small')).toHaveCount(1);
    }
  }

  // 骑士前 5 项全为百科条目（含骑士、骑士精神、条顿骑士、重装骑士、游侠）
  await box.fill('骑士');
  const knightFirst5 = await options.evaluateAll((els) => els.slice(0, 5).map((el) => el.querySelector('.cmdk-t b')?.textContent?.trim() ?? ''));
  expect(knightFirst5).toEqual(expect.arrayContaining(['骑士', '骑士精神', '条顿骑士', '重装骑士', '游侠']));
  const knightFirst5Tags = await options.evaluateAll((els) => els.slice(0, 5).map((el) => el.querySelector('.tag')?.textContent?.trim() ?? ''));
  expect(knightFirst5Tags).not.toContain('加成');

  // 开局首项为沙盘
  await box.fill('开局');
  await expect(options.first().locator('.cmdk-t b')).toHaveText('沙盘');

  // 攻城：25 条百科条目零截断
  await box.fill('攻城');
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('25 条');

  // 波斯：前 3 项实体排在加成前
  await box.fill('波斯');
  const persianFirst3 = await options.evaluateAll((els) => els.slice(0, 3).map((el) => el.querySelector('.cmdk-t b')?.textContent?.trim() ?? ''));
  expect(persianFirst3).toEqual(expect.arrayContaining(['波斯', '波斯步弓手', '战象']));
});

test('全局搜索加成截断跳转 #/bonuses?q=、主满 0/N 与纯拼音降级闭环（#2057）', async ({ page, openHash }) => {
  // 1. 先在文明加成页设「海军」+「有计入」，验证跳转能清空旧筛选
  await openHash('/bonuses', { ready: '#blist li', viewport: { width: 1280, height: 900 } });
  await page.getByRole('radio', { name: '海军', exact: true }).click();
  await page.getByRole('radio', { name: /^有计入/ }).click();

  const { dialog, options } = await openPalette(page, '城堡');
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toContainText('3 条');
  const bonusSec = dialog.locator('.cmdk-sec[data-group="bonuses"]');
  await expect(bonusSec).toContainText(/已显示 8 \/ (\d+) 条/);
  const totalMatch = /已显示 8 \/ (\d+) 条/.exec((await bonusSec.textContent()) ?? '');
  const castleBonusTotal = Number(totalMatch![1]);
  expect(castleBonusTotal).toBeGreaterThan(8);

  // 连续按 ArrowDown 移动至组尾 bonus-more，验证列表跟随滚动且可视
  const bonusMore = dialog.locator('[data-cmdk-action="bonus-more"]');
  await expect(bonusMore).toBeVisible();
  const totalOpts = await options.count();
  for (let i = 0; i < totalOpts - 1; i++) await page.keyboard.press('ArrowDown');
  await expect(bonusMore).toHaveClass(/\bon\b/);
  const scrollMetrics = await dialog.locator('.cmdk-list').evaluate((list) => {
    const more = list.querySelector('[data-cmdk-action="bonus-more"]')!;
    const lr = list.getBoundingClientRect();
    const mr = more.getBoundingClientRect();
    return { scrollTop: list.scrollTop, inView: mr.top >= lr.top - 1 && mr.bottom <= lr.bottom + 1 };
  });
  expect(scrollMetrics.scrollTop).toBeGreaterThan(0);
  expect(scrollMetrics.inView).toBe(true);

  // Enter 跳转至 #/bonuses?q=%E5%9F%8E%E5%A0%A1 并清空旧筛选
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/#\/bonuses\?q=%E5%9F%8E%E5%A0%A1$/);
  await expect(page.locator('#bq')).toHaveValue('城堡');
  await expect(page.getByRole('radiogroup', { name: '类别', exact: true }).getByRole('radio', { name: '全部', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByRole('radiogroup', { name: '计入', exact: true }).getByRole('radio', { name: '全部', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.locator('#blist li')).toHaveCount(castleBonusTotal);

  // 手动修改与清空 #bq 绝不被 URL 参数回写覆盖
  await page.locator('#bq').fill('箭塔');
  await expect(page.locator('#bq')).toHaveValue('箭塔');
  await page.locator('#bq').fill('');
  await expect(page.locator('#bq')).toHaveValue('');
  await expect(page.locator('#blist li')).toHaveCount(281);

  // 已在编码等价的同址页面二次唤起再选同一目标：只关闭面板，不改历史索引、地址或已清空筛选
  const historyBefore = await page.evaluate(() => ({
    idx: (history.state as { idx?: number } | null)?.idx ?? null,
    url: location.hash,
    length: history.length,
  }));
  const second = await openPalette(page, '城堡');
  await second.dialog.locator('[data-cmdk-action="bonus-more"]').click();
  await expect(second.dialog).toHaveCount(0);
  const historyAfter = await page.evaluate(() => ({
    idx: (history.state as { idx?: number } | null)?.idx ?? null,
    url: location.hash,
    length: history.length,
  }));
  expect(historyAfter).toEqual(historyBefore);
  await expect(page.locator('#bq')).toHaveValue('');
  await expect(page.locator('#blist li')).toHaveCount(281);

  // 步兵主结果占满 30 条 -> 0 / N 跳转
  const inf = await openPalette(page, '步兵');
  const infSec = inf.dialog.locator('.cmdk-sec[data-group="bonuses"]');
  await expect(infSec).toContainText(/已显示 0 \/ \d+ 条/);
  const infMore = inf.dialog.locator('[data-cmdk-action="bonus-more"]');
  await expect(infMore).toContainText('前 30 条结果已满');
  await infMore.click();
  await expect(page).toHaveURL(/#\/bonuses\?q=%E6%AD%A5%E5%85%B5$/);
  await expect(page.locator('#bq')).toHaveValue('步兵');

  // 纯拼音 gong 截断 -> 降级跳 /bonuses（不含 ?q=）
  const py = await openPalette(page, 'gong');
  const pyMore = py.dialog.locator('[data-cmdk-action="bonus-more"]');
  await expect(pyMore).toContainText('前往文明加成页浏览全部加成');
  await pyMore.click();
  await expect(page).toHaveURL(/#\/bonuses$/);
});

test('全局搜索键盘回顶、Tab 焦点循环、清空/关闭钮与 390px 移动端及无障碍闭环（#2057）', async ({ page, openHash }) => {
  // 1. 桌面 1280px：ArrowUp 回顶、Tab/Shift+Tab 循环、清空与关闭回焦
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 900 } });
  const searchBtn = page.getByRole('button', { name: '全局搜索', exact: true });
  await searchBtn.click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  const clearBtn = dialog.getByRole('button', { name: '清空搜索', exact: true });
  const closeBtn = dialog.getByRole('button', { name: '关闭搜索 Esc', exact: true });

  await expect(box).toHaveAttribute('placeholder', '搜索文明、单位、科技或工具');
  await expect(clearBtn).toHaveCount(0);

  await box.fill('城堡');
  await expect(dialog.locator('.cmdk-sec[data-group="entities"]')).toBeVisible();
  await expect(clearBtn).toBeVisible();
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowDown');
  expect(await dialog.locator('.cmdk-list').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp');
  expect(await dialog.locator('.cmdk-list').evaluate((el) => el.scrollTop)).toBe(0);

  // Tab / Shift+Tab 在 input -> clear -> close 间受控循环
  await page.keyboard.press('Tab');
  await expect(clearBtn).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(closeBtn).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(box).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(closeBtn).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(clearBtn).toBeFocused();

  // 在清空按钮按 Enter 仅清空并回焦输入框，不误触发结果跳转
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('');
  await expect(box).toBeFocused();
  await expect(dialog.locator('[role="option"]')).toHaveCount(6);
  await expect(page).toHaveURL(/#\/civs$/);

  // 无结果态无空 listbox 且 Axe AA 0 违规
  await box.fill('zzzz');
  await expect(dialog.locator('.cmdk-empty')).toHaveText('无匹配结果');
  await expect(dialog.locator('[role="listbox"]')).toHaveCount(0);
  await expectAxeClean(page, { include: '.cmdk', label: 'cmdk-empty-1280' });

  // 点击关闭按钮关闭并归还焦点至顶栏搜索按钮
  await closeBtn.click();
  await expect(dialog).toHaveCount(0);
  await expect(searchBtn).toBeFocused();

  // 2. 移动端 390×844：占位符、隐藏桌面键位底栏、可点「关闭」钮、零溢出与 Axe AA 0 违规
  await page.setViewportSize({ width: 390, height: 844 });
  await searchBtn.click();
  await expect(dialog).toBeVisible();
  await expect(box).toHaveAttribute('placeholder', '搜索文明、单位、科技或工具');
  await expect(dialog.locator('.cmdk-foot-keys')).toBeHidden();
  await expect(dialog.locator('.cmdk-close-kbd')).toBeHidden();
  await expect(dialog.locator('.cmdk-close-label')).toBeVisible();
  await expect(dialog.locator('.cmdk-close-label')).toHaveText('关闭');

  await box.fill('城堡');
  await expect(dialog.locator('[data-cmdk-action="bonus-more"]')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectAxeClean(page, { include: '.cmdk', label: 'cmdk-castle-390-light' });

  // 切换深色主题复检 Axe AA 0 违规
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expectAxeClean(page, { include: '.cmdk', label: 'cmdk-castle-390-dark' });

  await closeBtn.click();
  await expect(dialog).toHaveCount(0);
});
