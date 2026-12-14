/** issue 2229 评审7：步进三件套真实几何与原始指针/触摸边缘采样。
 * 不凭声明尺寸：全部断言基于 boundingBox 实测与原始 pointerdown/click 行为结果。 */
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { expect, test, type Page } from './fixtures';
import { readFileSync } from 'node:fs';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

function mixedLink(a: unknown, b: unknown): string {
  const q = new URLSearchParams({ m: 'mix', rule: MIXED_RULE, data: CURRENT_DATA, ma: JSON.stringify(a), mb: JSON.stringify(b) });
  return `/duel?${q}`;
}

const twoRowA = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '531', qty: '10' }] };
const twoRowB = { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }, { uid: '232', qty: '10' }] };

interface Trio {
  minus: { x: number; y: number; width: number; height: number };
  input: { x: number; y: number; width: number; height: number };
  plus: { x: number; y: number; width: number; height: number };
  stepper: { x: number; width: number; scrollWidth: number; clientWidth: number };
}

/** 实测减号/输入/加号三件套几何：box 边界与步进器 scrollWidth/clientWidth。 */
async function measureTrio(page: Page, inputId: string): Promise<Trio> {
  const input = page.locator(`#${inputId}`);
  await expect(input).toBeVisible();
  await input.scrollIntoViewIfNeeded();
  await page.waitForTimeout(80);
  const box = async (loc: ReturnType<Page['locator']>) => {
    const b = await loc.boundingBox();
    if (!b) throw new Error(`${inputId} 部件不可测量`);
    return b;
  };
  const stepper = input.locator('xpath=..');
  const minus = stepper.getByRole('button', { name: /^减少/ });
  const plus = stepper.getByRole('button', { name: /^增加/ });
  const metrics = await stepper.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  const sb = await box(stepper);
  return {
    minus: await box(minus),
    input: await box(input),
    plus: await box(plus),
    stepper: { x: sb.x, width: sb.width, scrollWidth: metrics.scrollWidth, clientWidth: metrics.clientWidth },
  };
}

test.use({ hasTouch: true });

test('混编数量列 375/390/1280 零右裁切且加号右内 4px 实点生效', async ({ page, openHash }) => {
  for (const width of [375, 390, 1280] as const) {
    await openHash(mixedLink(twoRowA, twoRowB), { ready: '#mix-a-qty-0', viewport: { width, height: 844 } });
    for (const id of ['mix-a-qty-0', 'mix-a-qty-1', 'mix-b-qty-0', 'mix-b-qty-1'] as const) {
      const trio = await measureTrio(page, id);
      expect(trio.stepper.scrollWidth, `${id} ${width} scrollWidth 不超 clientWidth`).toBeLessThanOrEqual(trio.stepper.clientWidth + 0.5);
      expect(trio.plus.width, `${id} ${width} 加号完整 44 宽`).toBeGreaterThanOrEqual(44);
      expect(trio.plus.x + trio.plus.width, `${id} ${width} 加号右界不出步进器`).toBeLessThanOrEqual(trio.stepper.x + trio.stepper.width + 0.5);
      const before = await page.locator(`#${id}`).inputValue();
      await page.mouse.click(trio.plus.x + trio.plus.width - 4, trio.plus.y + trio.plus.height / 2);
      expect(await page.locator(`#${id}`).inputValue(), `${id} ${width} 加号右内 4px 实点 +1`).toBe(String(Number(before) + 1));
    }
  }
});

test('群战步进器 360/375/390 三件套零几何重叠且保留触摸隔离间距', async ({ page, openHash }) => {
  for (const width of [360, 375, 390] as const) {
    await openHash('/duel?m=n&na=7&nb=10', { ready: '#duel-na', viewport: { width, height: 844 } });
    for (const id of ['duel-na', 'duel-nb'] as const) {
      const trio = await measureTrio(page, id);
      expect(trio.input.x + trio.input.width, `${id} ${width} 输入右界不压加号`).toBeLessThanOrEqual(trio.plus.x + 0.5);
      expect(trio.input.x, `${id} ${width} 输入左界不压减号`).toBeGreaterThanOrEqual(trio.minus.x + trio.minus.width - 0.5);
      expect(trio.plus.x - (trio.input.x + trio.input.width), `${id} ${width} 输入与加号间隔`).toBeGreaterThanOrEqual(6);
      expect(trio.input.x - (trio.minus.x + trio.minus.width), `${id} ${width} 输入与减号间隔`).toBeGreaterThanOrEqual(6);
      expect(trio.minus.width, `${id} ${width} 减号宽 44`).toBeGreaterThanOrEqual(44);
      expect(trio.minus.height, `${id} ${width} 减号高 44`).toBeGreaterThanOrEqual(44);
      expect(trio.plus.width, `${id} ${width} 加号宽 44`).toBeGreaterThanOrEqual(44);
      expect(trio.plus.height, `${id} ${width} 加号高 44`).toBeGreaterThanOrEqual(44);
    }
  }
});

test('390 群战输入内缘鼠标与触摸采样绝不误改数值且按钮中心诚实响应', async ({ page, openHash }) => {
  await openHash('/duel?m=n&na=7&nb=10', { ready: '#duel-na', viewport: { width: 390, height: 844 } });
  for (const [id, initial] of [['duel-na', '7'], ['duel-nb', '10']] as const) {
    const trio = await measureTrio(page, id);
    const midY = trio.input.y + trio.input.height / 2;
    for (const inset of [0.125, 0.5, 1] as const) {
      for (const edge of ['left', 'right'] as const) {
        const x = edge === 'left' ? trio.input.x + inset : trio.input.x + trio.input.width - inset;
        await page.mouse.click(x, midY);
        expect(await page.locator(`#${id}`).inputValue(), `${id} 鼠标 ${edge}+${inset}`).toBe(initial);
        await page.touchscreen.tap(x, midY);
        expect(await page.locator(`#${id}`).inputValue(), `${id} 触摸 ${edge}+${inset}`).toBe(initial);
      }
    }
    await page.mouse.click(trio.plus.x + trio.plus.width / 2, trio.plus.y + trio.plus.height / 2);
    expect(await page.locator(`#${id}`).inputValue(), `${id} 加号中心 +1`).toBe(String(Number(initial) + 1));
    await page.touchscreen.tap(trio.minus.x + trio.minus.width / 2, trio.minus.y + trio.minus.height / 2);
    expect(await page.locator(`#${id}`).inputValue(), `${id} 减号中心 -1`).toBe(initial);
    await page.evaluate((inputId) => {
      const el = document.getElementById(inputId) as HTMLInputElement;
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      nativeSetter.call(el, String(inputId === 'duel-na' ? 7 : 10));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, id);
    await expect(page.locator(`#${id}`)).toHaveValue(initial);
  }
});

test('360 群战输入内缘触摸采样绝不误改且输入框本身可聚焦键入', async ({ page, openHash }) => {
  await openHash('/duel?m=n&na=7&nb=10', { ready: '#duel-na', viewport: { width: 360, height: 844 } });
  const trio = await measureTrio(page, 'duel-na');
  const midY = trio.input.y + trio.input.height / 2;
  for (const inset of [0.125, 0.5, 1] as const) {
    await page.touchscreen.tap(trio.input.x + inset, midY);
    expect(await page.locator('#duel-na').inputValue(), `360 触摸 left+${inset}`).toBe('7');
    await page.touchscreen.tap(trio.input.x + trio.input.width - inset, midY);
    expect(await page.locator('#duel-na').inputValue(), `360 触摸 right+${inset}`).toBe('7');
  }
  await page.touchscreen.tap(trio.input.x + trio.input.width / 2, midY);
  await expect(page.locator('#duel-na')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('12');
  await expect(page.locator('#duel-na')).toHaveValue('12');
});
