import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import eco from '../../data/game/eco.json' with { type: 'json' };

const farmRegion = (page: Page) => page.getByRole('region', { name: '食物总量', exact: true });

function resDepAdd(id: '12' | '13' | '14') {
  const tech = eco.ecoTechs[id];
  const effects = tech.effects.filter((effect) => effect.kind === 'res' && effect.res === 36 && effect.op === 'dep-add');
  if (effects.length !== 1 || effects[0] == null) throw new Error(`ecoTechs ${id} 资源 36 形状变化`);
  return effects[0];
}

async function numbersStay(scope: Locator) {
  const tokens = await scope.evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: { text: string; lines: number }[] = [];
    let node: Node | null;
    while ((node = walker.nextNode())) {
      for (const match of (node.textContent ?? '').matchAll(/\d+(?:\.\d+)?/g)) {
        const range = document.createRange();
        range.setStart(node, match.index ?? 0);
        range.setEnd(node, (match.index ?? 0) + match[0].length);
        found.push({ text: match[0], lines: range.getClientRects().length });
      }
    }
    return found;
  });
  expect(tokens.length).toBeGreaterThan(0);
  for (const token of tokens) expect(token.lines, `${token.text}不应拆行`).toBe(1);
}

test('issue 1700 PC1280 农田同源样例与养鱼场待核边界', async ({ page }) => {
  expect(resDepAdd('14')).toMatchObject({ v: 75, depRes: 69, resMode: 1 });
  expect(resDepAdd('13')).toMatchObject({ v: 125, depRes: 69, resMode: 1 });
  expect(resDepAdd('12')).toMatchObject({ v: 175, depRes: 69, resMode: 1 });
  const malay = eco.civEco.Malay.find((row) => row.tech === 637);
  const malayFood = malay?.effects.find((effect) => effect.kind === 'res' && effect.res === 88);
  expect(malayFood).toMatchObject({ op: 'set', v: 2130 });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/building/50');
  await expect(page.locator('#building h1')).toContainText('农田');
  const farm = farmRegion(page);
  await expect(farm).toBeVisible();
  await expect(farm).toContainText(
    '按建田时已生效的磨坊科技，查看一块新田用至耗尽可采的食物。模型依据 DE 188329 的游戏数据和文明科技树。客户端取整与末次交粮待核。',
  );
  const generic = farm.locator('[data-t="farm-food-generic"]');
  for (const [step, value] of [
    ['1', '175'],
    ['2', '250'],
    ['3', '375'],
    ['4', '550'],
  ] as const)
    await expect(generic.locator(`[data-step="${step}"] [data-field="total"]`)).toHaveText(value);

  await farm.getByRole('radio', { name: '中国', exact: true }).click();
  const chinese = farm.locator('[data-t="farm-food-Chinese"]');
  for (const [step, value] of [
    ['1', '192.5'],
    ['2', '275'],
    ['3', '412.5'],
    ['4', '412.5'],
  ] as const)
    await expect(chinese.locator(`[data-step="${step}"] [data-field="total"]`)).toHaveText(value);
  await expect(chinese.locator('[data-step="4"]')).toContainText('缺轮作');
  await expect(farm).toContainText(
    '默认比较：含本方常驻团队加成，无额外盟友。中国自身的团队效果只计一次。另有中国盟友：仍按自己的科技树计算。拥有轮作的文明可计轮作。联机叠加值待核，不参与默认排序。',
  );
  await expect(farm.getByRole('link', { name: '轮作', exact: true })).toHaveCount(0);

  await farm.getByRole('radio', { name: '中国', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(farm.getByRole('radio', { name: '西西里', exact: true })).toBeFocused();
  const sicilian = farm.locator('[data-t="farm-food-Sicilians"]');
  for (const [step, value] of [
    ['1', '175'],
    ['2', '343.75'],
    ['3', '625'],
    ['4', '1018.75'],
  ] as const)
    await expect(sicilian.locator(`[data-step="${step}"] [data-field="total"]`)).toHaveText(value);
  await expect(farm).not.toContainText('220');
  await expect(farm).not.toContainText('595');
  await expect(farm).not.toContainText('715');
  await expect(farm.locator('table')).toHaveCount(0);
  await farm.getByRole('link', { name: '马轭', exact: true }).click();
  await expect(page).toHaveURL(/#\/tech\/14$/);
  await expect(page.locator('#tech h1')).toContainText('马轭');

  await page.goto('./#/building/199');
  await expect(page.locator('#building h1')).toContainText('养鱼场');
  const trap = farmRegion(page);
  await expect(trap.locator('[data-step="base"] [data-field="total"]')).toHaveText('待核');
  await expect(trap.locator('[data-step="malay"] [data-field="total"]')).toContainText('2130');
  await expect(trap).toContainText('普通满额为何待核');
  await expect(trap).toContainText('实际交粮待核');
  await expect(trap).not.toContainText('3 倍');
  await expect(trap).not.toContainText('715');
  await expect(trap.locator('table')).toHaveCount(0);
  await expect(trap.getByRole('link', { name: '马来', exact: true })).toHaveAttribute('href', /#\/civ\/Malay$/);

  await page.goto('./#/building/68');
  await expect(page.locator('#building h1')).toContainText('磨坊');
  await expect(farmRegion(page)).toHaveCount(0);
  await page.goto('./#/building/12');
  await expect(page.locator('#building h1')).toContainText('兵营');
  await expect(page.locator('[data-t="farm-food"]')).toHaveCount(0);
  await expect(page.locator('[data-t="fish-trap-food"]')).toHaveCount(0);
});

for (const id of [50, 199])
  for (const width of [360, 375, 390, 1280])
    for (const theme of ['light', 'dark'] as const) {
      test(`issue 1700 四宽明暗 ${id}-${width}-${theme}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
          if (message.type() === 'error') errors.push(message.text());
        });
        await page.goto(`./#/building/${id}`);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const target = farmRegion(page);
        await expect(target).toBeVisible();
        if (id === 50) {
          await expect(target.locator('[data-t="farm-food-generic"] [data-step="4"] [data-field="total"]')).toHaveText('550');
          await expect(target).toContainText('客户端取整与末次交粮待核');
        } else {
          await expect(target.locator('[data-step="base"] [data-field="total"]')).toHaveText('待核');
          await expect(target).not.toContainText('715');
        }
        await expect(target.locator('table')).toHaveCount(0);
        await numbersStay(target);
        for (const control of await target.locator('a, button').all()) {
          const box = await control.boundingBox();
          expect(box!.width).toBeGreaterThanOrEqual(44);
          expect(box!.height).toBeGreaterThanOrEqual(44);
        }
        await target.evaluate((el) => el.setAttribute('data-food-amount-audit', '1700'));
        expect((await new AxeBuilder({ page }).include('[data-food-amount-audit="1700"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.evaluate(() => {
          (document.activeElement as HTMLElement | null)?.blur();
          window.scrollTo(0, 0);
        });
        await page.screenshot({ path: info.outputPath(`food-amount-${id}-${width}-${theme}.png`), fullPage: true });
        expect(errors).toEqual([]);
      });
    }
