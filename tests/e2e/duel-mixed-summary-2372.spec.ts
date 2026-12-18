import { readFileSync } from 'node:fs';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, pickAge, test, type Page } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);
const FRANK12 = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'];
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;

const pureA = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] };
const pureB = { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }] };

function mixedLink(a: unknown, b: unknown): string {
  const q = new URLSearchParams({ m: 'mix', rule: MIXED_RULE, data: CURRENT_DATA, ma: JSON.stringify(a), mb: JSON.stringify(b) });
  return `/duel?${q}`;
}

async function expectMixAligned(page: Page, label: string) {
  const diffs = await page.evaluate(() => {
    const a = document.querySelector('[data-t="mix-compare-a"]');
    const b = document.querySelector('[data-t="mix-compare-b"]');
    const top = (el: Element | null | undefined) => el?.getBoundingClientRect().top ?? Number.NaN;
    const rows: { name: string; diff: number }[] = [
      { name: 'edit', diff: Math.abs(top(a?.querySelector('.duel-compare-edit')) - top(b?.querySelector('.duel-compare-edit'))) },
    ];
    for (const metric of ['count', 'investment', 'techs'] as const) {
      const ma = a?.querySelector(`.metric-${metric}`);
      const mb = b?.querySelector(`.metric-${metric}`);
      rows.push({ name: metric, diff: Math.abs(top(ma) - top(mb)) });
      rows.push({ name: `${metric}-dt`, diff: Math.abs(top(ma?.querySelector('dt')) - top(mb?.querySelector('dt'))) });
      rows.push({ name: `${metric}-dd`, diff: Math.abs(top(ma?.querySelector('dd')) - top(mb?.querySelector('dd'))) });
    }
    return rows;
  });
  for (const row of diffs) expect(row.diff, `${label} ${row.name} 顶边差`).toBeLessThanOrEqual(2);
  await expectNoHorizontalOverflow(page, `${label} 无横溢`);
  await expectNoWrappedNums(page, '#duel', `${label} 数字不折行`);
}

test('六类有效编成去重与按需分项、删末座建筑回归纯野战与互换对调', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  // 1) 默认双侧纯野战单行
  await openHash('/duel?m=mix', { ready: '[data-t="mix-compare-a"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const aCard = page.locator('[data-t="mix-compare-a"]');
  const bCard = page.locator('[data-t="mix-compare-b"]');
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('纯野战');
  await expect(aCard.locator('.metric-count dt')).toHaveText('野战兵力');
  await expect(aCard.locator('.metric-count dd')).toHaveText('10 名');
  await expect(aCard.locator('.metric-investment dd')).toHaveText('1350');
  await expect(aCard.locator('.duel-compare-breakdown')).toHaveText('600食 + 750金');
  await expect(bCard.locator('.duel-compare-mixcomp')).toHaveText('纯野战');
  await expect(bCard.locator('.metric-count dd')).toHaveText('10 名');
  await expect(bCard.locator('.duel-compare-breakdown')).toHaveText('350食 + 250木');
  await expect(page.locator('#mix-a-bldg-add')).toContainText('+ 防御建筑（0/3）');

  // 2) 多行纯野战
  const multiFieldA = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '6', qty: '10' }] };
  await openHash(mixedLink(multiFieldA, pureB), { ready: '[data-t="mix-compare-a"]', viewport: { width: 1280, height: 900 } });
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('纯野战 · 另 1 行');
  await expect(aCard.locator('.metric-count dt')).toHaveText('野战兵力');
  await expect(aCard.locator('.metric-count dd')).toHaveText('20 名');
  await expect(aCard.locator('.metric-investment dd')).toHaveText('1950');
  await expect(aCard.locator('.duel-compare-breakdown')).toHaveText('850食 + 350木 + 750金');

  // 3) 野战 + 城堡（无驻军）：无 0 驻军、无「野战配置」误标
  const fieldCastle = { ...pureA, buildings: [{ bid: '82', pos: 'front' }] };
  await openHash(mixedLink(fieldCastle, pureB), { ready: '[data-t="mix-compare-a"]', viewport: { width: 1280, height: 900 } });
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('阵地混编 · 10 野战 · 1 建筑');
  await expect(aCard.locator('.metric-count dt')).toHaveText('配置实体');
  await expect(aCard.locator('.metric-count dd')).toHaveText('11 个');
  await expect(aCard.locator('.metric-investment dd')).toHaveText('2000');
  await expect(aCard.locator('.duel-compare-breakdown')).toHaveText('野战 1350（600食 + 750金） · 建筑 650石');
  await expect(bCard.locator('.duel-compare-mixcomp')).toHaveText('纯野战');

  // 删除最后一座建筑 -> 立即收敛回纯野战并恢复 + 防御建筑（0/3）入口
  await page.locator('[data-t="mix-a-bldg-slot-0"] .mix-bldg-del-btn').click();
  await expect(page.locator('#mix-a-bldg-add')).toContainText('+ 防御建筑（0/3）');
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('纯野战');
  await expect(aCard.locator('.metric-count dt')).toHaveText('野战兵力');
  await expect(aCard.locator('.metric-count dd')).toHaveText('10 名');
  await expect(aCard.locator('.duel-compare-breakdown')).toHaveText('600食 + 750金');

  // 4) 野战 + 城堡 + 5 步弓手驻军 + 互换 A/B
  const fieldCastleGar = { ...pureA, buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }] };
  await openHash(mixedLink(fieldCastleGar, pureB), { ready: '[data-t="mix-compare-a"]', viewport: { width: 1280, height: 900 } });
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('阵地混编 · 10 野战 · 1 建筑 · 5 驻军');
  await expect(aCard.locator('.metric-count dd')).toHaveText('16 个');
  await expect(aCard.locator('.metric-investment dd')).toHaveText('2350');
  await expect(aCard.locator('.duel-compare-breakdown')).toHaveText('野战 1350（600食 + 750金） · 建筑 650石 · 驻军 350（125木 + 225金）');

  await page.locator('#mix-swap').click();
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('纯野战');
  await expect(aCard.locator('.metric-count dd')).toHaveText('10 名');
  await expect(bCard.locator('.duel-compare-mixcomp')).toHaveText('阵地混编 · 10 野战 · 1 建筑 · 5 驻军');
  await expect(bCard.locator('.metric-count dd')).toHaveText('16 个');
  await expect(bCard.locator('.metric-investment dd')).toHaveText('2350');

  // 5) 纯建筑无驻军（城镇中心多资）与强化教堂存圣物
  const pureTc = { civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '109', pos: 'front' }] };
  const churchRelic = { civ: 'Armenians', age: '4', techs: [], rows: [], buildings: [{ bid: '1806', pos: 'front', garrison: [{ uid: '285', qty: '1', entry: 'deposit' }] }] };
  await openHash(mixedLink(pureTc, churchRelic), { ready: '[data-t="mix-compare-a"]', viewport: { width: 1280, height: 900 } });
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('纯建筑');
  await expect(aCard.locator('.metric-count dd')).toHaveText('1 个');
  await expect(aCard.locator('.metric-investment dd')).toHaveText('375');
  await expect(aCard.locator('.duel-compare-breakdown')).toHaveText('建筑 275木 + 100石');
  await expect(bCard.locator('.duel-compare-mixcomp')).toHaveText('纯建筑 · 1 圣物');
  await expect(bCard.locator('.metric-count dd')).toHaveText('1 个');
  await expect(bCard.locator('.metric-investment dd')).toHaveText('200');
  await expect(bCard.locator('.duel-compare-breakdown')).toHaveText('建筑 200木');
});

test('空配置、空白行、超容、不可建与仅科技不适用防误报，及改参待重算隔离', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const aCard = page.locator('[data-t="mix-compare-a"]');

  // 空配置（0 行 0 建筑）
  await openHash(mixedLink({ civ: 'Franks', age: '4', techs: [], rows: [] }, pureB), { ready: '[data-t="mix-compare-a"]', viewport: { width: 1280, height: 900 } });
  await expect(aCard.locator('h2')).toContainText('待配置');
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('待配置');
  await expect(aCard.locator('.metric-count dd')).toHaveText('待修正');
  await expect(aCard.locator('.metric-investment dd')).toHaveText('暂无法核算');
  await expect(aCard.locator('.duel-compare-breakdown')).toHaveCount(0);
  await expect(aCard.locator('.duel-compare-warning')).toBeVisible();

  // 新增空白兵种行 -> 配置待修正，不泄露草稿 11 野战
  await openHash(mixedLink({ ...pureA, rows: [{ uid: '569', qty: '10' }, { uid: '', qty: '1' }] }, pureB), { ready: '[data-t="mix-compare-a"]', viewport: { width: 1280, height: 900 } });
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('配置待修正');
  await expect(aCard.locator('.metric-count dd')).toHaveText('待修正');
  await expect(aCard.locator('.metric-investment dd')).toHaveText('暂无法核算');
  await expect(aCard.locator('.duel-compare-breakdown')).toHaveCount(0);

  // 仅科技不适用 -> 副行配置待修正，保留 1350 投入并收起明细
  await openHash(mixedLink({ ...pureA, techs: FRANK12 }, pureB), { ready: '[data-t="mix-compare-a"]', viewport: { width: 1280, height: 900 } });
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('配置待修正');
  await expect(aCard.locator('.metric-count dd')).toHaveText('待修正');
  await expect(aCard.locator('.metric-investment dd')).toHaveText('1350');
  await expect(aCard.locator('.duel-compare-breakdown')).toHaveCount(0);

  // 编辑器填 21 名驻军触发超容 & 城堡切封建触发不可建
  const castleGar = { ...pureA, buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }] };
  await openHash(mixedLink(castleGar, pureB), { ready: '[data-t="mix-compare-a"]', viewport: { width: 1280, height: 900 } });
  await page.locator('[data-t="mix-a-bldg-slot-0"] .mix-bldg-summary-btn').click();
  const garQty = page.locator('[data-t="mix-a-bldg-slot-0"] .mix-bldg-gar-qty input');
  await garQty.fill('21');
  await garQty.press('Enter');
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('配置待修正');
  await expect(aCard.locator('.metric-investment dd')).toHaveText('暂无法核算');
  await expect(aCard.locator('.duel-compare-breakdown')).toHaveCount(0);

  await openHash(mixedLink({ civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front' }] }, pureB), { ready: '[data-t="mix-compare-a"]', viewport: { width: 1280, height: 900 } });
  await pickAge(page, '#mix-a-age', '2');
  await expect(aCard.locator('.duel-compare-mixcomp')).toHaveText('配置待修正');
  await expect(aCard.locator('.metric-investment dd')).toHaveText('暂无法核算');

  // 手机 390 合法改参：摘要实时刷新，底栏切换为配置已变化 / 重新计算
  await openHash('/duel?m=mix', { ready: '[data-testid="duel-sticky-result"]', viewport: { width: 390, height: 844 } });
  await page.locator('#mix-a-qty-0').fill('12');
  await page.locator('#mix-a-qty-0').press('Enter');
  await expect(aCard.locator('.metric-count dd')).toHaveText('12 名');
  await expect(aCard.locator('.metric-investment dd')).toHaveText('1620');
  await expect(page.getByText('配置已变化，请重新计算。', { exact: true })).toBeVisible();
  await expect(page.getByTestId('duel-sticky-result')).toContainText('配置已变化');
  await expect(page.getByTestId('duel-sticky-result')).toContainText('重新计算');
});

test('不对称编成三宽对齐、720/721 与 900/901 断点、双主题 Axe 与阵容直达 bPending 共存', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const asymmetricA = {
    civ: 'Franks',
    age: '4',
    techs: [],
    rows: [{ uid: '569', qty: '10' }, { uid: '6', qty: '10' }],
    buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }],
  };
  const route = mixedLink(asymmetricA, pureB);

  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }]) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(route, { ready: '[data-t="mix-compare-a"]', viewport, theme, waitFonts: true });
      await expectMixAligned(page, `${viewport.width} ${theme} 不对称混编`);
      if (viewport.width !== 360) {
        await expectAxeClean(page, { include: '#duel', tags: [...AXE_TAGS], label: `${viewport.width} ${theme} Axe` });
      }
      const smallFonts = await page.evaluate(() =>
        [...document.querySelectorAll('#duel .mix-compare-card *')]
          .filter((el) => (el as HTMLElement).offsetParent !== null && parseFloat(getComputedStyle(el).fontSize) < 12)
          .map((el) => `${el.tagName}.${(el as HTMLElement).className}:${getComputedStyle(el).fontSize}`),
      );
      expect(smallFonts, `${viewport.width} ${theme} 不得有小于 12px 字号`).toEqual([]);
    }
  }

  // 720 / 721 明细显隐与 900 / 901 副行点号断点
  await openHash(route, { ready: '[data-t="mix-compare-a"]', viewport: { width: 720, height: 844 }, theme: 'light' });
  await expect(page.locator('[data-t="mix-compare-a"] .duel-compare-breakdown')).toBeHidden();
  await page.setViewportSize({ width: 721, height: 844 });
  await expect(page.locator('[data-t="mix-compare-a"] .duel-compare-breakdown')).toBeVisible();
  await expectMixAligned(page, '721 不对称混编');
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(page.locator('[data-t="mix-compare-a"] .duel-compare-mixcomp .duel-compare-sep').first()).toBeHidden();
  await expectMixAligned(page, '900 不对称混编');
  await page.setViewportSize({ width: 901, height: 900 });
  await expect(page.locator('[data-t="mix-compare-a"] .duel-compare-mixcomp .duel-compare-sep').first()).toBeVisible();
  await expectMixAligned(page, '901 不对称混编');

  // 阵容推荐直达混编：A 侧纯野战合并 + B 侧 bPending 完整保留
  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-elephant-elephant-archer', {
    ready: '#fm-duel',
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-t="mix-compare-a"] .duel-compare-mixcomp')).toHaveText('纯野战 · 另 1 行');
  await expect(page.locator('[data-t="mix-compare-a"] .metric-count dt')).toHaveText('野战兵力');
  await expect(page.locator('[data-t="mix-compare-b"]')).toContainText('待配置对手');
  await expect(page.locator('[data-t="mix-compare-b"]')).not.toContainText('·');
  await expect(page.locator('[data-t="mix-compare-b"]')).toContainText('配置完成后可核对双方投入');
});
