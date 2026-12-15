import { readFileSync } from 'node:fs';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput, type MixedSideInput } from '../../src/domain/mixedDuelParams';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Locator, type Page } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const DATA_VERSION = mixedDataVersion(DATA_SOURCES);
const VIEWPORT = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };

function row(uid: string, qty: string) {
  return { uid, qty };
}

function side(rows: MixedSideInput['rows'], overrides: Partial<MixedSideInput> = {}): MixedSideInput {
  return { civ: 'Britons', age: '3', techs: [], rows, ...overrides };
}

function mixUrl(a: MixedSideInput, b: MixedSideInput, extra: Partial<Omit<MixedDuelInput, 'a' | 'b'>> = {}) {
  return `/duel?${encodeMixedDuel({ rule: 'frontline-v3', data: DATA_VERSION, a, b, ...extra }).toString()}`;
}

function reproRows(order: 'ranged-first' | 'melee-first') {
  const ranged = row('24', '6');
  const melee = row('358', '2');
  return order === 'ranged-first' ? [ranged, melee] : [melee, ranged];
}

function reproA(order: 'ranged-first' | 'melee-first', extra: Partial<MixedSideInput> = {}) {
  return side(reproRows(order), { kite: true, ...extra });
}

function reproB() {
  return side([row('38', '3')], { civ: 'Franks' });
}

function reproBTwoRows() {
  return side([row('38', '2'), row('24', '1')], { civ: 'Franks' });
}

function urlRows(page: Page, sideKey: 'a' | 'b') {
  const raw = new URL(page.url()).hash.split('?')[1] ?? '';
  const sideRaw = new URLSearchParams(raw).get(`m${sideKey}`) ?? '';
  return (JSON.parse(sideRaw) as MixedSideInput).rows.map((r) => r.uid);
}

function statusLine(page: Page) {
  return page.locator('p.mix-info[role="status"]').first();
}

async function expectMoveCornersHitOwnButton(button: Locator) {
  const bad = await button.evaluate((el) => {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    const pts = [
      [0.5, 0.5],
      [r.width - 0.5, 0.5],
      [0.5, r.height - 0.5],
      [r.width - 0.5, r.height - 0.5],
    ] as const;
    return pts.flatMap(([x, y]) => {
      const hit = document.elementFromPoint(r.left + x, r.top + y);
      return hit && (hit === el || el.contains(hit)) ? [] : [{ x, y, hit: hit?.textContent ?? hit?.tagName ?? 'none' }];
    });
  });
  expect(bad).toEqual([]);
}

async function openFiveLayerResult(page: Page, openHash: (hash: string, opts?: object) => Promise<void>, pureBuildings = false) {
  const a = side(pureBuildings ? [] : reproRows('ranged-first'), {
    civ: 'Georgians',
    kite: !pureBuildings,
    buildings: [
      { bid: '1806', pos: 'rear', garrison: [{ uid: '285', qty: '2', entry: 'deposit' }] },
      { bid: '79', pos: 'front', garrison: [{ uid: '24', qty: '3', entry: 'enter' }] },
      { bid: '109', pos: 'middle' },
    ],
  });
  const b = side([row('38', '12')], { civ: 'Franks', age: '4' });
  await openHash(mixUrl(a, b), { ready: '[data-testid="mixed-result"]', viewport: VIEWPORT });
}

test('编辑区跨类移动保留种子、焦点循环不复活旧提示，44×44 四角热区与无效同值提示稳定', async ({ page, openHash }) => {
  await openHash(mixUrl(reproA('ranged-first'), reproBTwoRows(), { seed: 199188 }), { ready: '[data-testid="mixed-result"]', viewport: VIEWPORT });

  await expect(page.locator('.mix-side.side-a .mix-order-callout')).toContainText('2D 布阵时，近战自动排在远程前。');
  await expect(page.locator('.mix-side.side-a .mix-order-callout')).toContainText('近战之间、远程之间，都按填写顺序从前往后排。');
  await expect(page.locator('[data-testid="mix-a-row-0"] .mix-row-index')).toHaveText(/第\s*1\s*行/);
  await expect(page.locator('[data-testid="mix-a-row-0"] .mix-row-role')).toHaveText('远程在后');
  await expect(page.locator('[data-testid="mix-a-row-1"] .mix-row-role')).toHaveText('近战在前');
  await expect(page.getByRole('radiogroup', { name: 'A 方后排远程作战模式' })).toBeVisible();

  const up0 = page.locator('#mix-a-up-0');
  const down0 = page.locator('#mix-a-down-0');
  const up1 = page.locator('#mix-a-up-1');
  const down1 = page.locator('#mix-a-down-1');
  await expect(up0).toBeDisabled();
  await expect(down1).toBeDisabled();
  await expect(down0).toHaveCSS('width', '44px');
  await expect(down0).toHaveCSS('height', '44px');
  await expectMoveCornersHitOwnButton(down0);
  await expectMoveCornersHitOwnButton(up1);

  await down0.click();
  await expect(statusLine(page)).toHaveText('A 方弩手已移至第 2 行。2D 起始站位不变。');
  expect(urlRows(page, 'a')).toEqual(['358', '24']);
  expect(new URL(page.url()).hash).toContain('seed=199188');
  await expect(page.getByText('配置已变化，请重新计算。')).toBeVisible();
  await expect(up1).toBeFocused();
  await expect(page.getByRole('radiogroup', { name: 'A 方后排远程作战模式' })).toBeVisible();

  await page.keyboard.press('Enter');
  await expect(page.locator('#mix-a-down-0')).toBeFocused();
  expect(urlRows(page, 'a')).toEqual(['24', '358']);
  await expect(statusLine(page)).toHaveText('A 方弩手已移至第 1 行。2D 起始站位不变。');
  await page.keyboard.press('Space');
  await expect(up1).toBeFocused();
  expect(urlRows(page, 'a')).toEqual(['358', '24']);
  await expect(statusLine(page)).toHaveText('A 方弩手已移至第 2 行。2D 起始站位不变。');
  expect(new URL(page.url()).hash).toContain('seed=199188');

  await page.locator('#mix-b-down-0').click();
  await expect(statusLine(page)).toHaveText('B 方骑士已移至第 2 行。2D 起始站位不变。');
  expect(urlRows(page, 'b')).toEqual(['24', '38']);
  await expect(page.locator('#mix-b-up-1')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#mix-b-down-0')).toBeFocused();
  await expect(statusLine(page)).toHaveText('B 方骑士已移至第 1 行。2D 起始站位不变。');
  await page.keyboard.press('Space');
  await expect(page.locator('#mix-b-up-1')).toBeFocused();
  await expect(statusLine(page)).toHaveText('B 方骑士已移至第 2 行。2D 起始站位不变。');
  expect(new URL(page.url()).hash).toContain('seed=199188');

  await page
    .getByRole('button', { name: /计算混编结果/ })
    .first()
    .click();
  await expect(page.locator('[data-testid="mixed-result"]')).toBeVisible();
  const headline = await page.locator('#mix-result-title').textContent();
  await page.reload();
  await expect(page.locator('[data-testid="mixed-result"]')).toBeVisible();
  await expect(page.locator('#mix-result-title')).toHaveText(headline ?? '');

  await openHash(mixUrl(side([row('24', '6'), row('', '1'), row('', '1')]), reproB()), { ready: '[data-testid="mix-a-row-2"]', viewport: VIEWPORT });
  await expect(page.locator('.mix-side.side-a .mix-row-role')).toHaveCount(0);
  await page.locator('#mix-a-down-1').click();
  await expect(statusLine(page)).toHaveText('A 方第 2 行已移至第 3 行。');
});

test('三行夹排组号独立编号、相邻同类真实交换清种子、单行上下移双禁用', async ({ page, openHash }) => {
  const sandwichA = side([row('24', '1'), row('358', '1'), row('7', '1')]);
  const sandwichB = side([row('358', '1'), row('24', '1'), row('38', '1')], { civ: 'Franks' });
  await openHash(mixUrl(sandwichA, sandwichB), { ready: '[data-testid="mix-a-row-2"]', viewport: VIEWPORT });
  await expect(page.locator('[data-testid="mix-a-row-0"] .mix-row-role')).toHaveText('远程第 1 组');
  await expect(page.locator('[data-testid="mix-a-row-1"] .mix-row-role')).toHaveText('近战在前');
  await expect(page.locator('[data-testid="mix-a-row-2"] .mix-row-role')).toHaveText('远程第 2 组');
  await expect(page.locator('[data-testid="mix-b-row-0"] .mix-row-role')).toHaveText('近战第 1 组');
  await expect(page.locator('[data-testid="mix-b-row-1"] .mix-row-role')).toHaveText('远程在后');
  await expect(page.locator('[data-testid="mix-b-row-2"] .mix-row-role')).toHaveText('近战第 2 组');

  const sameClassA = side([row('24', '1'), row('7', '1'), row('358', '1')]);
  await openHash(mixUrl(sameClassA, reproB(), { seed: 199188 }), { ready: '[data-testid="mix-a-row-2"]', viewport: VIEWPORT });
  await expect(page.locator('[data-testid="mix-a-row-0"] .mix-row-role')).toHaveText('远程第 1 组');
  await expect(page.locator('[data-testid="mix-a-row-1"] .mix-row-role')).toHaveText('远程第 2 组');
  await page.locator('#mix-a-down-0').click();
  await expect(statusLine(page)).toHaveText('A 方弩手已移至第 2 行。两行远程已交换前后位置。');
  expect(urlRows(page, 'a')).toEqual(['7', '24', '358']);
  expect(new URL(page.url()).hash).not.toContain('seed=199188');

  await openHash(mixUrl(reproA('ranged-first'), reproB()), { ready: '[data-testid="mix-b-row-0"]', viewport: VIEWPORT });
  await expect(page.locator('#mix-b-up-0')).toBeDisabled();
  await expect(page.locator('#mix-b-down-0')).toBeDisabled();
});

test('原始乱序两条链接战果一致，布阵卡保原行号，拉扯摘要与回放前排清空标牌正确', async ({ page, openHash }) => {
  for (const order of ['ranged-first', 'melee-first'] as const) {
    await openHash(mixUrl(reproA(order), reproB()), { ready: '[data-testid="mixed-result"]', viewport: VIEWPORT });
    await expect(page.locator('#mix-result-title')).toContainText('A 方 · 不列颠获胜');
    await expect(page.locator('[data-testid="mixed-result"]')).toContainText('35.55');
    await expect(page.locator('[data-testid="mixed-result"]')).toContainText('终局存活 4 / 8');
    await expect(page.locator('[data-testid="mixed-result"]')).toContainText('终局生命 80');

    const deploy = page.locator('[data-t="mix-deploy-a"]');
    await expect(page.locator('[data-t="duel-contact-boundary"]')).toContainText('2D 初始布阵（从前到后）');
    await expect(deploy.locator('.mix-deploy-row').nth(0)).toContainText('近战');
    await expect(deploy.locator('.mix-deploy-row').nth(0)).toContainText('长枪兵');
    await expect(deploy.locator('.mix-deploy-row').nth(0)).toContainText(order === 'ranged-first' ? '第 2 行' : '第 1 行');
    await expect(deploy.locator('.mix-deploy-row').nth(1)).toContainText('远程');
    await expect(deploy.locator('.mix-deploy-row').nth(1)).toContainText('弩手');
    await expect(deploy.locator('.mix-deploy-row').nth(1)).toContainText(order === 'ranged-first' ? '第 1 行' : '第 2 行');
    await expect(page.locator('.contact-order-note')).toHaveText('近战在远程前，同类按行序布阵。行号便于核对战损，不决定受击顺序。');

    const kite = page.locator('[data-t="duel-kite-card"]');
    await expect(kite).toContainText('长枪兵');
    await expect(kite).toContainText('10.3 秒');

    const replay = page.getByTestId('mixed-result').locator('[data-t="battle-replay"]');
    await replay.locator('[data-t="replay-marker-more"]').click();
    const marker = replay.locator('[data-t="replay-marker-dialog-row-cleared"]').first();
    await expect(marker).toContainText(order === 'ranged-first' ? 'A2 前排清空' : 'A1 前排清空');
    await marker.click();
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
    await expect(replay.locator('[data-t="replay-row-cleared"]').first()).toContainText(order === 'ranged-first' ? 'A2 前排清空' : 'A1 前排清空');
  }
});

test('站桩多近战前排清空后回放顶栏显示推进换行阶段', async ({ page, openHash }) => {
  const a = side([row('358', '1'), row('567', '3')], { age: '4' });
  const b = side([row('24', '8')], { age: '4' });
  await openHash(mixUrl(a, b), { ready: '[data-testid="mixed-result"]', viewport: VIEWPORT });
  const replay = page.getByTestId('mixed-result').locator('[data-t="battle-replay"]');
  const direct = replay.locator('.br-marker-list button').filter({ hasText: '前排清空' }).first();
  if (await direct.count()) await direct.click();
  else {
    await replay.locator('[data-t="replay-marker-more"]').click();
    await replay.locator('[data-t="replay-marker-dialog-row-cleared"]').first().click();
  }
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText('前排清空 · 推进换行');
  await expect(replay.locator('[data-t="replay-row-cleared"]').first()).toContainText('A1 前排清空');
});

test('五层建筑按物理层投影并保槽序，纯建筑省略空层且驻军与圣物附注不换行', async ({ page, openHash }) => {
  await openFiveLayerResult(page, openHash);
  const deploy = page.locator('[data-t="mix-deploy-a"] .mix-deploy-row');
  await expect(deploy.nth(0)).toContainText('阵前');
  await expect(deploy.nth(0)).toContainText('瞭望箭塔');
  await expect(deploy.nth(0)).toContainText('驻军 3');
  await expect(deploy.nth(1)).toContainText('近战');
  await expect(deploy.nth(1)).toContainText('长枪兵');
  await expect(deploy.nth(1)).toContainText('第 2 行');
  await expect(deploy.nth(2)).toContainText('居中');
  await expect(deploy.nth(2)).toContainText('城镇中心');
  await expect(deploy.nth(3)).toContainText('远程');
  await expect(deploy.nth(3)).toContainText('弩手');
  await expect(deploy.nth(3)).toContainText('第 1 行');
  await expect(deploy.nth(4)).toContainText('阵后');
  await expect(deploy.nth(4)).toContainText('强化教堂');
  await expect(deploy.nth(4)).toContainText('圣物 2');

  await openFiveLayerResult(page, openHash, true);
  const pure = page.locator('[data-t="mix-deploy-a"]');
  await expect(pure).toContainText('阵前');
  await expect(pure).toContainText('居中');
  await expect(pure).toContainText('阵后');
  await expect(pure.locator('dt', { hasText: '近战' })).toHaveCount(0);
  await expect(pure.locator('dt', { hasText: '远程' })).toHaveCount(0);
  await expectNoWrappedNums(page, '[data-t="mix-deploy-a"]', 'five-layer deploy wrapped nums');
});

test('120/121/120 实体临界同步回落与恢复，快速解析仍保留受击顺序卡', async ({ page, openHash }) => {
  const a = side([row('24', '80'), row('358', '37')], {
    kite: true,
    buildings: [{ bid: '79', pos: 'front', garrison: [{ uid: '24', qty: '2', entry: 'enter' }] }],
  });
  const b = side([row('38', '3'), row('358', '2')], { civ: 'Franks' });
  await openHash(mixUrl(a, b), { ready: '[data-testid="mix-a-row-0"]', viewport: VIEWPORT });
  await expect(page.locator('.mix-side.side-a .mix-order-callout')).toContainText('2D 布阵时，近战自动排在远程前。');
  await expect(page.locator('.mix-row-role').first()).toBeVisible();

  const qtyInput = page.locator('#mix-a-qty-0');
  await qtyInput.fill('81');
  await expect(page.locator('.mix-side.side-a .mix-queue-note')).toHaveText('快速解析按填写顺序估算交锋，调换行序可能改变结果。');
  await expect(page.locator('.mix-side.side-b .mix-queue-note')).toHaveText('快速解析按填写顺序估算交锋，调换行序可能改变结果。');
  await expect(page.locator('.mix-row-role')).toHaveCount(0);
  await expect(page.getByRole('radiogroup', { name: 'A 方远程作战模式' })).toBeVisible();

  await page
    .getByRole('button', { name: /计算混编结果/ })
    .first()
    .click();
  await expect(page.locator('[data-testid="mixed-result"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-engine-pill"]')).toContainText('快速解析');
  const fallbackContact = page.locator('section[aria-label="本场快速解析接触面摘要"]');
  await expect(fallbackContact).toBeVisible();
  await expect(fallbackContact).toContainText('受击顺序');

  await qtyInput.fill('80');
  await expect(page.locator('.mix-side.side-a .mix-order-callout')).toContainText('2D 布阵时，近战自动排在远程前。');
  await expect(page.locator('.mix-side.side-b .mix-order-callout')).toContainText('2D 布阵时，近战自动排在远程前。');
  await expect(page.locator('.mix-row-role').first()).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'A 方后排远程作战模式' })).toBeVisible();
});

test('两处折叠逐字呈现新阵型口径且原规则其余列表保持不变', async ({ page, openHash }) => {
  await openHash(mixUrl(reproA('ranged-first'), reproB()), { ready: '[data-testid="mix-a-row-0"]', viewport: VIEWPORT });
  await page.locator('.mix-rules summary').click();
  const body = page.locator('.mix-rules-body');
  await expect(body).toContainText('每方可填 0–3 行野战兵、配置 0–3 座防御建筑，至少要有 1 个参战实体，也可只用建筑守波。');
  await expect(body).toContainText('双方各不超过 120 个实体（野战兵、建筑和可战斗驻军合计）时，采用确定性 2D 逐单位仿真。');
  await expect(body).toContainText('从前到后依次为阵前建筑、近战、居中建筑、远程、阵后建筑。');
  await expect(body).toContainText('近战之间、远程之间，都按填写顺序从前往后排。只交换相邻的近战和远程，起始站位不变。');
  await expect(body).toContainText(
    '仿真包含防御建筑与驻军齐射、建筑倒塌后驻军出战、碰撞挤压、攻击前摇、弹道飞行、目标分散、溅射、践踏、穿透、高地、散阵、窄口与已接入特色战斗机制。',
  );
  await expect(body).toContainText('任一方超限时自动回落快速解析，按填写顺序估算交锋（每方最多 200 个单位）。');
  await expect(body.locator('ul li').nth(0)).toContainText('初始站位固定。同一版本下，配置和种子相同即可复现战果');
  await expect(body.locator('ul li').nth(0)).toContainText('无随机波动时，结果完全确定');
  await expect(body.locator('ul li').nth(1)).toContainText('沿用本站伤害类别');
  await expect(body.locator('ul li').nth(1)).toContainText('超 120 人回落解析不计友伤');

  const details = page.locator('[data-testid="mix-a-row-0"] details').last();
  await details.locator('summary').click();
  await expect(details).toContainText('2D 仿真中，近战排在远程前，同类按填写顺序布阵。交战时按位置和射程选取目标，行号不决定谁先受击。');
  await expect(details).toContainText('任一方超过 120 个实体时，快速解析按填写顺序估算交锋。目录准确度为 0% 的特殊远程攻击按每击命中主目标估算。');
});

test('双宽双主题零溢出零数字折行且 Axe WCAG 零违规，状态通知不使用列表角色', async ({ page, openHash }) => {
  await openHash(mixUrl(reproA('ranged-first'), reproB()), { ready: '[data-testid="mixed-result"]', viewport: VIEWPORT });
  for (const viewport of [VIEWPORT, MOBILE]) {
    await page.setViewportSize(viewport);
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await expect(page.locator('[data-t="mix-deploy-a"]')).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectNoWrappedNums(page, '#duel', `row-order ${theme}@${viewport.width}`);
      await expectAxeClean(page, {
        include: '#duel',
        tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        label: `row-order axe ${theme}@${viewport.width}`,
      });
      await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
    }
  }
});
