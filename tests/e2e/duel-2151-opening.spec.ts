import { readFileSync } from 'node:fs';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectTouchTargets, test, type Page } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

function mixUrl(a: MixedDuelInput['a'], b: MixedDuelInput['b']): string {
  return `/duel?${encodeMixedDuel({ rule: MIXED_RULE, data: CURRENT_DATA, a, b }).toString()}`;
}

function secText(t: number): string {
  return `${String(Number(t.toFixed(2)))} 秒`;
}

async function seekTo(page: Page, t: number): Promise<void> {
  const range = page.getByRole('slider', { name: '回放时间进度' });
  await range.evaluate((el, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(el, String(value));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, t);
  await expect(page.locator('[data-t="replay-time"]')).toHaveText(secText(t));
}

async function clickMarker(page: Page, kind: string): Promise<void> {
  const replay = page.locator('[data-t="battle-replay"]');
  const inline = replay.locator(`[data-t="replay-marker-${kind}"]`);
  if (await inline.count()) {
    await inline.first().click();
    return;
  }
  await replay.locator('[data-t="replay-marker-more"]').click();
  await replay.locator(`[data-t="replay-marker-dialog-${kind}"]`).first().click();
}

async function expectA11yBasics(page: Page, label: string): Promise<void> {
  await expectAxeClean(page, { include: '#duel', tags: AXE_TAGS, label });
  await expect(page.locator('ul[role="status"], ol[role="status"]'), `${label}: 禁用 ul/ol status`).toHaveCount(0);
  await expectNoHorizontalOverflow(page, `${label}: 无横向溢出`);
  await expectNoWrappedNums(page, '#duel', `${label}: 数字单位不折行`);
}

test('AC1：1v1 顶栏、双向拖动、还击节点/弹层与键盘焦点（1280 浅色）', async ({ page, openHash }) => {
  await openHash('/duel?a=492.Britons.4.f.&b=492.Italians.4.f.&m=1', {
    ready: '[data-t="battle-replay"]',
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  const head = page.locator('[data-t="duel-outcome-head"]');
  await expect(head).toContainText('首次开火 0.9 秒');
  await expect(head).toContainText('A 方先发 2 轮');
  await expect(head.locator('[data-t="duel-return-fire"]')).toContainText('B 方于 4 秒远程还击');
  await expect(head).not.toContainText('先手受击');

  const replay = page.locator('[data-t="battle-replay"]');
  await expect(replay.locator('[data-t="replay-marker-return-fire"]')).toBeVisible();
  await expect(replay.locator('[data-t="replay-marker-return-fire"]')).toHaveAttribute('aria-label', '对方还击 4 秒');
  await expectTouchTargets(page, '[data-t="battle-replay"] .br-marker-list', '桌面节点 44×44');
  const undersized = await replay.locator('.br-marker-list .br-marker').evaluateAll(
    (els) =>
      els.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width < 46 || r.height < 46;
      }).length,
  );
  expect(undersized).toBe(0);

  await replay.locator('[data-t="replay-marker-more"]').click();
  const dialog = page.getByRole('dialog', { name: '关键节点' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.br-marker-dialog-list button')).toHaveCount(5);
  await expect(dialog.locator('[data-t="replay-marker-dialog-return-fire"]')).toContainText('4 秒 · 对方还击');
  await expect(dialog.locator('[data-t="replay-marker-dialog-start"]')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(dialog.locator('[data-t="replay-marker-dialog-end"]')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(dialog.locator('[data-t="replay-marker-dialog-start"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(replay.locator('[data-t="replay-marker-more"]')).toBeFocused();

  await clickMarker(page, 'return-fire');
  await expect(replay.locator('[data-t="replay-time"]')).toHaveText('4 秒');
  await expect(replay.locator('[data-t="replay-current-node"]')).toContainText('当前节点 对方还击 · 4 秒');
  await expect(replay.locator('[data-t="replay-opening-pill-a"]')).toHaveCount(0);

  await clickMarker(page, 'opening-start');
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText('远程先手齐射 · 第 1 轮');
  await expect(replay.locator('[data-t="replay-opening-pill-a"]')).toContainText('先手齐射 第 1 轮');

  await seekTo(page, 2.8);
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText('远程先手齐射 · 第 1 轮');
  await seekTo(page, 2.9);
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText('远程先手齐射 · 第 2 轮');
  await seekTo(page, 3.9);
  await expect(replay.locator('[data-t="replay-opening-pill-a"]')).toContainText('第 2 轮');
  await seekTo(page, 4);
  await expect(replay.locator('[data-t="replay-opening-pill-a"]')).toHaveCount(0);
  await seekTo(page, 5.5);
  await seekTo(page, 10);
  await seekTo(page, 15.4);
  await expect(replay.locator('[data-t="replay-current-node"]')).toContainText('当前节点 首杀');
  await seekTo(page, 16.1);
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText('战斗结束');
  await seekTo(page, 10);
  await seekTo(page, 4);
  await seekTo(page, 0.9);
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText('远程先手齐射 · 第 1 轮');
  await expectA11yBasics(page, 'AC1 桌面浅色');
});

test('AC1 窄屏深色：副指标行恢复、还击胶囊不折行且节点保持 46px', async ({ page, openHash }) => {
  await openHash('/duel?a=492.Britons.4.f.&b=492.Italians.4.f.&m=1', {
    ready: '[data-t="battle-replay"]',
    viewport: { width: 390, height: 844 },
    theme: 'dark',
  });
  const head = page.locator('[data-t="duel-outcome-head"]');
  await expect(head.locator('.duel-outcome-secondary')).toBeVisible();
  await expect(head).toContainText('A 方先发 2 轮');
  await expect(head.locator('[data-t="duel-return-fire"]')).toContainText('B 方于 4 秒远程还击');
  await expect(page.locator('[data-t="battle-replay"] [data-t="replay-marker-return-fire"]')).toBeVisible();
  const undersized = await page.locator('[data-t="battle-replay"] .br-marker-list .br-marker').evaluateAll(
    (els) =>
      els.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width < 46 || r.height < 46;
      }).length,
  );
  expect(undersized).toBe(0);
  await expectA11yBasics(page, 'AC1 390 深色');
});

test('AC2：20v20 群战先手卡三行事实与 20 秒阶段切出', async ({ page, openHash }) => {
  await openHash('/duel?a=492.Britons.4.f.&b=492.Italians.4.f.&m=n&na=20&nb=20', {
    ready: '[data-t="battle-replay"]',
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  await expect(page.locator('[data-t="opening-facts"]')).toContainText('A 方射程先手窗口');
  await expect(page.locator('[data-t="opening-facts"]')).toContainText('3.10 秒');
  await expect(page.locator('[data-t="opening-facts"]')).toContainText('2 轮齐射');
  await expect(page.locator('[data-t="opening-boundary"]')).toContainText('A 方 0.9 秒首发，B 方 4 秒远程还击。');
  await expect(page.locator('[data-t="battle-replay"] [data-t="replay-marker-return-fire"]')).toBeVisible();

  await clickMarker(page, 'opening-start');
  await expect(page.locator('[data-t="replay-phase"]')).toContainText('远程先手齐射 · 第 1 轮');
  await seekTo(page, 20);
  await expect(page.locator('[data-t="replay-phase"]')).toContainText('远程对射 · 换血中');
  await expect(page.locator('[data-t="replay-opening-pill-a"]')).toHaveCount(0);
  await expectA11yBasics(page, 'AC2 群战');
});

test('AC2 资源口径：等资源、加权预算与等采集时间均读同一先手真源', async ({ page, openHash }) => {
  const modes: readonly (readonly [string, string])[] = [
    ['等资源', '/duel?a=492.Britons.4.f.&b=492.Italians.4.f.&m=r&bud=1400'],
    ['加权预算', '/duel?a=492.Britons.4.f.&b=492.Italians.4.f.&m=w&bud=1400'],
    ['等采集时间', '/duel?a=492.Britons.4.f.&b=492.Italians.4.f.&m=t&vil=10&min=10'],
  ];
  for (const [label, hash] of modes) {
    await openHash(hash, { ready: '[data-t="opening-facts"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
    await expect(page.locator('[data-t="opening-facts"]'), label).toContainText('3.10 秒');
    await expect(page.locator('[data-t="opening-facts"]'), label).toContainText('2 轮齐射');
    await expect(page.locator('[data-t="opening-boundary"]'), label).toContainText('A 方 0.9 秒首发，B 方 4 秒远程还击。');
  }
});

test('AC4：异攻速混编显示主射手最高轮次/总出手，局部盲区不误报全盲区', async ({ page, openHash }) => {
  const url = mixUrl(
    {
      civ: 'Italians',
      age: '4',
      techs: [],
      rows: [
        { uid: '36', qty: '1' },
        { uid: '492', qty: '1' },
      ],
    },
    { civ: 'Goths', age: '4', techs: [], rows: [{ uid: '567', qty: '6' }] },
  );
  await openHash(url, { ready: '[data-testid="mixed-result"] [data-t="battle-replay"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.locator('[data-t="opening-facts"]')).toContainText('A 方射程先手窗口');
  await expect(page.locator('[data-t="opening-facts"]')).toContainText('主射手最高');
  await expect(page.locator('[data-t="opening-facts"]')).toContainText('次出手');
  await expect(page.locator('[data-t="opening-facts"]')).not.toContainText('轮齐射');

  await clickMarker(page, 'opening-start');
  await expect(page.locator('[data-t="replay-phase"]')).toContainText(/远程先手 · 主射手第 \d+ 轮/);
  await expect(page.locator('[data-t="replay-opening-pill-a"]')).toContainText(/先手 · 主射手 第 \d+ 轮/);
  await clickMarker(page, 'min-range-enter');
  await expect(page.locator('[data-t="replay-blind-pill-a"]')).toContainText(/部分射手盲区停火（</);
  await expectA11yBasics(page, 'AC4 异攻速混编');
});

test('AC5：中国轻骑 vs 条顿手推炮全盲区停火，近战接敌补行保留', async ({ page, openHash }) => {
  await openHash('/duel?a=546.Chinese.4.f.&b=36.Teutons.4.f.&m=1', {
    ready: '[data-t="battle-replay"]',
    viewport: { width: 390, height: 844 },
    theme: 'light',
  });
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('B 方先发 1 轮');
  await expect(page.locator('[data-t="duel-return-fire"]')).toHaveCount(0);
  await expect(page.locator('[data-t="battle-replay"] [data-t="replay-marker-return-fire"]')).toHaveCount(0);
  await clickMarker(page, 'min-range-enter');
  await expect(page.locator('[data-t="replay-phase"]')).toContainText('盲区停火');
  await expect(page.locator('[data-t="replay-blind-pill-b"]')).toContainText('盲区停火（< 5 格）');
  await expect(page.locator('[data-t="replay-opening-pill-b"]')).toHaveCount(0);
  await clickMarker(page, 'melee-contact');
  await expect(page.locator('[data-t="replay-phase"]')).toContainText('近战接敌');
  await expectA11yBasics(page, 'AC5 盲区停火');
});

test('AC3：城堡还击 2.45 秒钉住 2.5 秒画面帧，弹层与当前节点完整披露', async ({ page, openHash }) => {
  const url = mixUrl(
    { civ: 'Britons', age: '4', techs: [], rows: [{ uid: '492', qty: '10' }] },
    { civ: 'Britons', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front' }] },
  );
  await openHash(url, { ready: '[data-testid="mixed-result"] [data-t="battle-replay"]', viewport: { width: 1280, height: 900 }, theme: 'dark' });
  await expect(page.locator('[data-t="opening-facts"]')).toContainText('B 方射程先手窗口');
  await expect(page.locator('[data-t="opening-facts"]')).toContainText('1.40 秒');
  await expect(page.locator('[data-t="opening-facts"]')).toContainText('1 轮齐射');
  await expect(page.locator('[data-t="opening-boundary"]')).toContainText('B 方 1.05 秒首发，A 方 2.45 秒远程还击。');

  await clickMarker(page, 'return-fire');
  await expect(page.locator('[data-t="replay-time"]')).toHaveText('2.5 秒');
  await expect(page.locator('[data-t="replay-current-node"]')).toContainText('当前节点 对方还击 · 事件 2.45 秒 · 画面 2.5 秒');
  await page.locator('[data-t="replay-marker-more"]').click();
  await expect(page.locator('[data-t="replay-marker-dialog-return-fire"]')).toContainText('2.5 秒 · 对方还击');
  await expect(page.locator('[data-t="replay-marker-dialog-return-fire"]')).toContainText('事件 2.45 秒 · 画面 2.5 秒');
  await page.keyboard.press('Escape');
  await expectA11yBasics(page, 'AC3 城堡还击');
});
