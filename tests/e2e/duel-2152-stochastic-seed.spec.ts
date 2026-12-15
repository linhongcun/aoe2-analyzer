import { readFileSync } from 'node:fs';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

function mixUrl(a: MixedDuelInput['a'], b: MixedDuelInput['b'], seed?: number): string {
  return `/duel?${encodeMixedDuel({ rule: MIXED_RULE, data: CURRENT_DATA, a, b, ...(seed !== undefined ? { seed } : {}) }).toString()}`;
}

const MIXED_MELEE_A: MixedDuelInput['a'] = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] };
const MIXED_MELEE_B: MixedDuelInput['b'] = { civ: 'Bulgarians', age: '4', techs: [], rows: [{ uid: '359', qty: '16' }] };
const MIXED_RANDOM_A: MixedDuelInput['a'] = { civ: 'Turks', age: '4', techs: [], rows: [{ uid: '5', qty: '20' }] };
const MIXED_RANDOM_B: MixedDuelInput['b'] = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] };

async function expectDeterministicBar(page: Page) {
  await expect(page.locator('[data-t="replay-deterministic"]')).toContainText('本局结果完全确定');
  await expect(page.locator('[data-t="replay-retry-seed"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-multi-run"]')).toHaveCount(0);
}

test('全 4 种模式区分确定性直显与随机弹道重试/10 局入口', async ({ page, openHash }) => {
  const cases = [
    {
      name: '1v1',
      deterministic: '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=1',
      stochastic: '/duel?a=5.Turks.4.c.&b=569.Franks.4.c.&m=1',
    },
    {
      name: 'N vs M',
      deterministic: '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=10&nb=16',
      stochastic: '/duel?a=5.Turks.4.c.&b=569.Franks.4.c.&m=n&na=20&nb=10',
    },
    {
      name: '等资源',
      deterministic: '/duel?a=569.Franks.4.f&b=359.Bulgarians.4.f&m=r&bud=1500',
      stochastic: '/duel?a=5.Turks.4.f&b=569.Franks.4.f&m=r&bud=1500',
    },
    {
      name: '混编',
      deterministic: mixUrl(MIXED_MELEE_A, MIXED_MELEE_B),
      stochastic: mixUrl(MIXED_RANDOM_A, MIXED_RANDOM_B),
    },
  ] as const;

  for (const c of cases) {
    await openHash(c.deterministic, { ready: '[data-t="replay-deterministic"]', viewport: { width: 1280, height: 900 } });
    await expectDeterministicBar(page);

    await openHash(c.stochastic, { ready: '[data-t="replay-retry-seed"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="replay-retry-seed"]')).toBeVisible();
    await expect(page.locator('[data-t="replay-multi-run"]')).toBeVisible();
    await expect(page.locator('[data-t="replay-seed-pill"]')).toContainText('默认弹道种子');
  }
});

test('劲弩取消扳指实时解锁随机入口，重新勾选后立即回到确定态', async ({ page, openHash }) => {
  await openHash('/duel?a=492.Italians.4.f&b=492.Japanese.4.f&m=n&na=20&nb=20', {
    ready: '[data-t="replay-deterministic"]',
    viewport: { width: 1280, height: 900 },
  });
  await expectDeterministicBar(page);

  const techDetails = page.locator('#duel-a details.duel-tech');
  if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) await techDetails.locator('summary').click();
  const thumb = techDetails.locator('label.simt').filter({ has: page.getByRole('link', { name: '扳指', exact: true }) }).locator('input[type="checkbox"]');
  await expect(thumb).toBeChecked();
  await thumb.uncheck();
  await expect(page.locator('[data-t="replay-retry-seed"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-t="replay-multi-run"]')).toBeVisible();
  await expect(page.locator('[data-t="replay-deterministic"]')).toHaveCount(0);

  const thumbAfter = techDetails.locator('label.simt').filter({ has: page.getByRole('link', { name: '扳指', exact: true }) }).locator('input[type="checkbox"]');
  await thumbAfter.check();
  await expect(page.locator('[data-t="replay-deterministic"]')).toBeVisible({ timeout: 15_000 });
  await expectDeterministicBar(page);
});

test('单兵模式恢复默认种子跨异步重算精准回焦，且不抢主动移焦', async ({ page, openHash }) => {
  const url = '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27&seed=573671';
  await openHash(url, { ready: '[data-t="replay-deterministic"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="replay-deterministic"]')).toContainText('种子 #573671 不影响本局结果');
  await page.locator('[data-t="replay-reset-seed"]').click();
  await expect(page).not.toHaveURL(/seed=/);
  await expect(page.locator('[data-t="replay-deterministic"]')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-t'))).toBe('replay-deterministic');

  await openHash(url, { ready: '[data-t="replay-deterministic"]' });
  await page.locator('[data-t="replay-reset-seed"]').click();
  await page.locator('#duel-na').focus();
  await expect(page.locator('[data-t="replay-deterministic"]')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('duel-na');
});

test('混编模式恢复默认种子跨卸载重挂精准回焦，且不抢主动移焦', async ({ page, openHash }) => {
  const url = mixUrl(MIXED_MELEE_A, MIXED_MELEE_B, 573671);
  await openHash(url, { ready: '[data-t="replay-deterministic"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="replay-deterministic"]')).toContainText('种子 #573671 不影响本局结果');
  await page.locator('[data-t="replay-reset-seed"]').click();
  await expect(page).not.toHaveURL(/seed=/);
  await expect(page.locator('[data-t="replay-deterministic"]')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-t'))).toBe('replay-deterministic');

  await openHash(url, { ready: '[data-t="replay-deterministic"]' });
  await page.locator('[data-t="replay-reset-seed"]').click();
  await page.locator('#mix-a-qty-0').focus();
  await expect(page.locator('[data-t="replay-deterministic"]')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('mix-a-qty-0');
});

test('混编完整规则第 1 条逐字对齐且 summary 触控高度达到 46px', async ({ page, openHash }) => {
  await openHash(mixUrl(MIXED_MELEE_A, MIXED_MELEE_B), { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });
  const details = page.locator('.mix-rules > details');
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) await details.locator('summary').click();
  await expect(details.locator('ul li').first()).toHaveText(
    '初始站位固定。同一版本下，配置和种子相同即可复现战果。仅当弹道命中或散射有随机波动时，才能在回放区换弹道随机种子重试，或运行 10 局查看弹道波动。无随机波动时，结果完全确定。',
  );
  const box = await details.locator('summary').boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(46);
});

test('1280/390 双宽浅深主题布局、折叠种子胶囊、数字不折行与 Axe 零违规', async ({ page, openHash }) => {
  const url = '/duel?a=5.Turks.4.c.&b=569.Franks.4.c.&m=n&na=20&nb=10';
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390] as const) {
      await openHash(url, { ready: '[data-t="replay-retry-seed"]', theme, viewport: { width, height: width === 390 ? 844 : 900 }, waitFonts: true });
      await expect(page.locator('[data-t="replay-seed-pill"]')).toBeVisible();
      await expectNoHorizontalOverflow(page, `${width} ${theme} 横向溢出`);
      await expectNoWrappedNums(page, 'main', `${width} ${theme} 数字折行`);
      expect(await page.locator('ul[role="status"], ol[role="status"]').count()).toBe(0);
      await expectAxeClean(page, { include: 'main', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: `${width} ${theme} duel seed` });
    }
  }
});
