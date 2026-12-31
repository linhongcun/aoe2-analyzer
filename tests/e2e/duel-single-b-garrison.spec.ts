/**
 * issue 2741：单位 PK 混编「只配 B 方对手」A 方驻军/圣物/冲车摘要、同人口口径说明、
 * 预览首行分隔防折行、底栏唯一写入提示与桌面 44px 触发高度专项回归。
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { encodeMixedDuel, type MixedSideInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { AXE_WCAG21, CURRENT_MIXED_DATA } from './helpers/duel';
import { pickEntityOption } from './helpers/entityPicker';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, openRoute, test, type Page } from './helpers/journey';

const SHOT_DIR = process.env.SHOT_DIR ?? '';
test.use({ deviceScaleFactor: SHOT_DIR ? 2 : 1 });

async function maybeShot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(120);
  await page.screenshot({ path: join(SHOT_DIR, name) });
}

const KOREAN_FULL_A: MixedSideInput = {
  civ: 'Koreans', age: '4', techs: [],
  rows: [{ uid: '1903', qty: '25' }],
  buildings: [
    { bid: '235', pos: 'front', garrison: [{ uid: '1903', qty: '5' }] },
    { bid: '235', pos: 'front', garrison: [{ uid: '1903', qty: '5' }] },
  ],
};
const KOREAN_EMPTY_A: MixedSideInput = {
  civ: 'Koreans', age: '4', techs: [],
  rows: [{ uid: '1903', qty: '25' }],
  buildings: [{ bid: '235', pos: 'front' }, { bid: '235', pos: 'front' }],
};
const BASE_B: MixedSideInput = { civ: 'Spanish', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] };
const makeUrl = (
  a: MixedSideInput,
  b: MixedSideInput = BASE_B,
  extra?: { elevation?: 'a' | 'b'; terrain?: 'chokepoint'; staggered?: 'a' | 'b' | 'ab'; friendlyFire?: false; seed?: number },
) => `/duel?${encodeMixedDuel({ rule: MIXED_RULE, data: CURRENT_MIXED_DATA, a, b, ...extra }).toString()}`;

async function openSingleB(page: Page) {
  await page.getByTestId('mix-steady-load-trigger').click();
  await expect(page.getByTestId('mix-steady-modal')).toBeVisible();
  await page.getByTestId('mix-steady-tab-single').click();
  await expect(page.getByTestId('mix-steady-single-panel')).toBeVisible();
}

async function pickSingleBCiv(page: Page, civEn: string) {
  await page.locator('#mix-single-b-civ').click();
  await page.locator(`.cp-panel .cp-opt[data-civ="${civEn}"]`).click();
}

async function parseSideACompare(page: Page) {
  return page.locator('[data-t="mix-compare-a"]').evaluate((el) => {
    const txt = el.textContent ?? '';
    const entMatch = txt.match(/配置实体\s*(\d+)\s*个/);
    const costMatch = txt.match(/配置投入\s*([\d.,]+)/);
    return {
      text: txt,
      entities: entMatch ? Number(entMatch[1]) : null,
      totalCost: costMatch ? Number(costMatch[1].replaceAll(',', '')) : null,
    };
  });
}

test('Koreans full vs empty towers: A summary, invariant B allocation, loss delta 675, share reopen, and desktop 44px trigger', async ({ page }) => {
  test.setTimeout(120_000);
  const runCase = async (sideA: MixedSideInput, theme: 'light' | 'dark', expectedSummary: string, expectedEntities: number, shotName: string) => {
    const url = makeUrl(sideA, BASE_B, { seed: 777, elevation: 'b', terrain: 'chokepoint', staggered: 'ab', friendlyFire: false });
    await openRoute(page, url, '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 1440, height: 900 } });
    await applyTheme(page, theme);
    await openSingleB(page);

    const civBox = await page.locator('#mix-single-b-civ').boundingBox();
    expect(civBox!.height, `desktop #mix-single-b-civ height ${theme}`).toBeGreaterThanOrEqual(44);

    const snap = page.getByTestId('mix-single-a-snapshot');
    await expect(snap).toContainText(expectedSummary);
    await expect(snap).not.toContainText('教堂圣物');
    await expect(snap).not.toContainText('冲车乘员');
    const modalText = await page.getByTestId('mix-steady-modal').innerText();
    expect((modalText.match(/仅写入 B 方/g) ?? []).length, 'single write-only hint').toBe(1);
    await expect(page.locator('.mix-steady-foot-note')).toHaveText('仅写入 B 方，完整保留 A 方、种子与环境。');

    await pickSingleBCiv(page, 'Franks');
    await pickEntityOption(page, '[data-testid="mix-single-b-route"]', 'franks-paladin-skirmisher');
    await page.getByTestId('mix-single-b-scale-match').click();
    await expect(page.locator('.mix-steady-lbl', { hasText: 'B 方规模' })).toHaveText('B 方规模 · 按 A 方野战人口匹配，驻军另计');
    await expect(page.locator('.mix-steady-preview-model')).toHaveText('法兰克 · 帝王时代 · 同人口 25 · 共 25 名');
    await expect(page.getByTestId('mix-single-b-units')).toContainText('游侠 ×13');
    await expect(page.getByTestId('mix-single-b-units')).toContainText('精锐掷矛手 ×12');
    await expect(page.getByTestId('mix-single-b-preview')).not.toContainText('仅写入 B 方');
    await expectAxeClean(page, { include: '[data-testid="mix-steady-modal"]', tags: AXE_WCAG21, label: `korean-${theme}` });
    await maybeShot(page, shotName);

    // 切回稳态后标签行与末行无残留匹配说明
    await page.getByTestId('mix-single-b-scale-steady').click();
    await expect(page.locator('.mix-steady-lbl', { hasText: 'B 方规模' })).toHaveText('B 方规模');
    await expect(page.getByTestId('mix-single-b-preview')).not.toContainText('按 A 方野战人口匹配，驻军另计');
    await page.getByTestId('mix-single-b-scale-match').click();
    await expect(page.locator('.mix-steady-lbl', { hasText: 'B 方规模' })).toHaveText('B 方规模 · 按 A 方野战人口匹配，驻军另计');

    await page.getByTestId('mix-steady-confirm').click();
    await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
    const params = hashParams(page);
    expect([params.get('seed'), params.get('el'), params.get('tf'), params.get('sf'), params.get('ff')]).toEqual(['777', 'b', 'c', 'ab', null]);
    const parsedB = JSON.parse(params.get('mb') ?? '{}') as MixedSideInput;
    expect(parsedB.rows).toEqual([{ uid: '569', qty: '13' }, { uid: '6', qty: '12' }]);
    const lossText = await page.locator('[data-t="duel-final-losses"]').innerText();
    expect(lossText, `initial entities ${expectedEntities} in final losses`).toMatch(new RegExp(`/\\s*${expectedEntities}\\b`));
    const shareUrl = await page.evaluate(() => window.location.hash.slice(1));
    await page.goto('about:blank');
    await openRoute(page, shareUrl, '[data-testid="mixed-result"]', { viewport: { width: 1440, height: 900 } });
    const reopenedParams = hashParams(page);
    expect([reopenedParams.get('seed'), reopenedParams.get('el'), reopenedParams.get('tf'), reopenedParams.get('sf')]).toEqual(['777', 'b', 'c', 'ab']);
    const reopenedA = await parseSideACompare(page);
    expect(reopenedA.entities).toBe(expectedEntities);
    return reopenedA;
  };

  const fullLoss = await runCase(KOREAN_FULL_A, 'light', '建筑 2 座 · 驻军 10 名', 37, '1440-light-korean-full.png');
  const emptyLoss = await runCase(KOREAN_EMPTY_A, 'dark', '建筑 2 座 · 无驻军', 27, '1440-dark-korean-empty.png');
  expect(fullLoss.totalCost !== null && emptyLoss.totalCost !== null).toBe(true);
  expect(fullLoss.totalCost! - emptyLoss.totalCost!, 'Korean 10 Fire Lancers cost delta').toBe(675);
});

test('Malians TC, Georgians 5-relic church, Lithuanians relics, Celts rams, pure field & pure defense', async ({ page }) => {
  test.setTimeout(120_000);
  // 马里城镇中心满驻 / 空城
  for (const [gar, text] of [[[{ uid: '83', qty: '10' }], '建筑 1 座 · 驻军 10 名'], [undefined, '建筑 1 座 · 无驻军']] as const) {
    const a: MixedSideInput = { civ: 'Malians', age: '4', techs: [], rows: [{ uid: '330', qty: '16' }, { uid: '1015', qty: '20' }], buildings: [{ bid: '109', pos: 'front', ...(gar ? { garrison: gar } : {}) }] };
    await openRoute(page, makeUrl(a), '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 1440, height: 900 } });
    await openSingleB(page);
    await expect(page.getByTestId('mix-single-a-snapshot')).toContainText(text);
    await page.keyboard.press('Escape');
  }

  // 格鲁吉亚 5 圣物强化教堂 + 无驻军箭塔
  const geoA: MixedSideInput = {
    civ: 'Georgians', age: '4', techs: [],
    rows: [{ uid: '1805', qty: '20' }],
    buildings: [{ bid: '1806', pos: 'front', garrison: [{ uid: '285', qty: '5', entry: 'deposit' }] }, { bid: '235', pos: 'front' }],
  };
  await openRoute(page, makeUrl(geoA), '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 1440, height: 900 } });
  await openSingleB(page);
  await expect(page.getByTestId('mix-single-a-snapshot')).toContainText('建筑 2 座 · 无驻军');
  await expect(page.getByTestId('mix-single-a-snapshot')).toContainText('教堂圣物 5 件');
  await expect(page.getByTestId('mix-single-a-snapshot')).not.toContainText('驻军 5 名');
  await pickSingleBCiv(page, 'Franks');
  await pickEntityOption(page, '[data-testid="mix-single-b-route"]', 'franks-paladin-skirmisher');
  await page.getByTestId('mix-single-b-scale-match').click();
  await expect(page.locator('.mix-steady-preview-model')).toHaveText('法兰克 · 帝王时代 · 同人口 20 · 共 20 名');
  await maybeShot(page, '1440-light-georgian-5relics.png');
  await page.keyboard.press('Escape');

  // 立陶宛文明圣物独立显示
  const lithA: MixedSideInput = { civ: 'Lithuanians', age: '4', techs: [], relics: '4', rows: [{ uid: '1236', qty: '10' }] };
  await openRoute(page, makeUrl(lithA), '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 1440, height: 900 } });
  await openSingleB(page);
  const lithSnap = page.getByTestId('mix-single-a-snapshot');
  await expect(lithSnap).toContainText('圣物 4 件');
  await expect(lithSnap).not.toContainText('建筑');
  await expect(lithSnap).not.toContainText('教堂圣物');
  await page.keyboard.press('Escape');

  // 凯尔特 4 冲车 x 6 乘员（无建筑不补「无驻军」）
  const celtsA: MixedSideInput = { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } }] };
  await openRoute(page, makeUrl(celtsA), '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 1440, height: 900 } });
  await openSingleB(page);
  const celtSnap = page.getByTestId('mix-single-a-snapshot');
  await expect(celtSnap).toContainText('冲车乘员 24 名');
  await expect(celtSnap).not.toContainText('建筑');
  await expect(celtSnap).not.toContainText('无驻军');
  await page.keyboard.press('Escape');

  // 纯野战无建筑不显驻军
  const fieldA: MixedSideInput = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] };
  await openRoute(page, makeUrl(fieldA), '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 1440, height: 900 } });
  await openSingleB(page);
  await expect(page.getByTestId('mix-single-a-snapshot')).not.toContainText('建筑');
  await expect(page.getByTestId('mix-single-a-snapshot')).not.toContainText('无驻军');
  await page.keyboard.press('Escape');

  // 纯防御双塔（封建/城堡默认 10/24 人口，无匹配说明，360px 不断行）
  const pureDefA: MixedSideInput = { civ: 'Koreans', age: '4', techs: [], rows: [], buildings: [{ bid: '235', pos: 'front' }, { bid: '235', pos: 'front' }] };
  await openRoute(page, makeUrl(pureDefA), '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 360, height: 800 } });
  await openSingleB(page);
  await expect(page.getByTestId('mix-single-a-snapshot')).toContainText('纯防御建筑配置');
  await expect(page.getByTestId('mix-single-a-snapshot')).toContainText('建筑 2 座 · 无驻军');
  await pickSingleBCiv(page, 'Franks');
  for (const [ageLabel, pop, total] of [['封建', '10', '10'], ['城堡', '24', '24']] as const) {
    await page.locator('[data-testid="mix-single-b-age"] button', { hasText: ageLabel }).click();
    await expect(page.locator('.mix-steady-preview-model')).toHaveText(`法兰克 · ${ageLabel}时代 · 默认 ${pop} 人口 · 共 ${total} 名`);
    await expect(page.getByTestId('mix-single-b-preview')).toContainText(`无法取得 A 方人口，按${ageLabel}时代默认 ${pop} 人口配兵。`);
    await expect(page.getByTestId('mix-single-b-preview')).not.toContainText('按 A 方野战人口匹配，驻军另计');
    await expectNoWrappedNums(page, '[data-testid="mix-single-b-preview"]', `pure-def-${ageLabel}-360`);
  }
});

test('360/390 dark/light: match-pop, feudal scope note, steady Britons, long civ name, Japanese treb footer & dropdown clearance, pair mode unchanged', async ({ page }) => {
  test.setTimeout(120_000);
  // 360 深色：高丽满驻 + 埃塞俄比亚长文明名同人口 + 封建匹配说明 + 日本巨投底栏与下拉留白
  await openRoute(page, makeUrl(KOREAN_FULL_A), '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 360, height: 800 } });
  await applyTheme(page, 'dark');
  await openSingleB(page);
  await pickSingleBCiv(page, 'Ethiopians');
  await pickEntityOption(page, '[data-testid="mix-single-b-route"]', 'ethiopians-halberdier-skirmisher-zero-gold');
  await page.getByTestId('mix-single-b-scale-match').click();
  await expect(page.locator('.mix-steady-preview-model')).toHaveText('埃塞俄比亚 · 帝王时代 · 同人口 25 · 共 25 名');
  await expect(page.locator('.mix-steady-lbl', { hasText: 'B 方规模' })).toHaveText('B 方规模 · 按 A 方野战人口匹配，驻军另计');
  await expectNoHorizontalOverflow(page, '360-dark-ethiopians');
  await expectNoWrappedNums(page, '[data-testid="mix-steady-modal"]', '360-dark-ethiopians');
  await expectAxeClean(page, { include: '[data-testid="mix-steady-modal"]', tags: AXE_WCAG21, label: '360-dark-matchpop' });
  await maybeShot(page, '360-dark-korean-matchpop.png');

  // 封建时代有野战人口：末行显示匹配说明 + 科技整组防拆
  await page.locator('[data-testid="mix-single-b-age"] button', { hasText: '封建' }).click();
  await expect(page.getByTestId('mix-single-b-preview')).toContainText('按 A 方野战人口匹配，驻军另计。 封建时代满战斗科技（');
  await expectNoWrappedNums(page, '[data-testid="mix-single-b-preview"]', '360-dark-feudal-scope');

  // 日本含巨投底栏（360 浅色，1 行说明 + 1 排按钮，下拉留白 >= 5px）
  await applyTheme(page, 'light');
  await page.locator('[data-testid="mix-single-b-age"] button', { hasText: '帝王' }).click();
  await pickSingleBCiv(page, 'Japanese');
  await pickEntityOption(page, '[data-testid="mix-single-b-route"]', 'japanese-samurai-light-cavalry');
  await expect(page.locator('.mix-steady-preview-model')).toHaveText('日本 · 帝王时代 · 同人口 25 · 共 23 名');
  await expect(page.locator('.mix-steady-foot-note')).toHaveText('仅写入 B 方，保留 A 方、种子与环境。巨投不参战。');
  const footMetrics = await page.evaluate(() => {
    const foot = document.querySelector('.mix-steady-foot')!.getBoundingClientRect();
    const note = document.querySelector('.mix-steady-foot-note')!;
    const range = document.createRange();
    range.selectNodeContents(note);
    const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    return { height: Math.round(foot.height), lines };
  });
  console.log('TREB_FOOT_360', JSON.stringify(footMetrics));
  expect(footMetrics.lines, '360 treb foot note lines').toBe(1);
  expect(footMetrics.height, '360 treb foot height').toBeLessThanOrEqual(105);
  await page.getByTestId('mix-single-b-route').click();
  await expect(page.locator('.cp-panel.eop-panel')).toBeVisible();
  const gap = await page.evaluate(() => {
    const p = document.querySelector('.cp-panel.eop-panel')!.getBoundingClientRect();
    const f = document.querySelector('.mix-steady-foot')!.getBoundingClientRect();
    return f.top - p.bottom;
  });
  console.log('TREB_DROPDOWN_GAP_360', gap);
  expect(gap, '360 treb dropdown gap >= 5px').toBeGreaterThanOrEqual(5);
  await maybeShot(page, '360-light-japan-treb.png');
  await page.keyboard.press('Escape');

  // 390 帝王稳态不列颠 + 双侧模式底栏无退化
  await page.setViewportSize({ width: 390, height: 844 });
  await pickSingleBCiv(page, 'Britons');
  await pickEntityOption(page, '[data-testid="mix-single-b-route"]', 'britons-imperial-arbalester-halberdier');
  await page.getByTestId('mix-single-b-scale-steady').click();
  await expect(page.locator('.mix-steady-preview-model')).toHaveText('不列颠 · 帝王时代 · 帝王稳态 · 共 113 名');
  await expect(page.locator('.mix-steady-lbl', { hasText: 'B 方规模' })).toHaveText('B 方规模');
  await expect(page.locator('.mix-steady-foot-note')).toHaveText('仅写入 B 方，完整保留 A 方、种子与环境。');
  await expectNoWrappedNums(page, '[data-testid="mix-steady-modal"]', '390-light-britons-steady');
  await expectNoHorizontalOverflow(page, '390-light-britons-steady');
  await page.getByTestId('mix-single-b-preview').scrollIntoViewIfNeeded();
  await maybeShot(page, '390-light-britons-steady.png');

  await page.getByTestId('mix-steady-tab-pair').click();
  await expect(page.locator('.mix-steady-foot-note')).toHaveText('将替换双方配置，清除建筑和拉扯。');
});
