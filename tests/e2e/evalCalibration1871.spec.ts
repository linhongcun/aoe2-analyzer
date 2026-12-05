import { expect, test, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (err) => list.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') list.push(`console.error: ${msg.text()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) list.push(`http ${res.status()}: ${res.url()}`);
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function assertNoNwWrap(page: Page, scopeSelector: string) {
  const wrapped = await page.locator(`${scopeSelector} .nw`).evaluateAll((nodes) =>
    nodes
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      })
      .map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top)));
        return { text: el.textContent?.trim() ?? '', lines: tops.size };
      })
      .filter((item) => item.lines > 1),
  );
  expect(wrapped, `${scopeSelector} .nw wrapping`).toEqual([]);
}

test('Issue 1871: building simulator shows paired sim-bdr & sim-regen rows without 360px wrapping', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/building/82?tab=sim&civ=Jurchens&age=4', { waitUntil: 'networkidle' });
  await expect(page.locator('.simtab')).toBeVisible();
  await expect(page.locator('[data-t="sim-regen"]')).toHaveCount(0);

  await page.getByRole('button', { name: '满科技', exact: true }).click();
  const regenRow = page.locator('[data-t="sim-regen"]');
  await expect(regenRow).toBeVisible();
  await expect(regenRow).toContainText('生命回复');
  await expect(regenRow).toContainText('0 HP/分');
  await expect(regenRow).toContainText('+500');
  await expect(regenRow).toContainText('500 HP/分');
  await assertNoNwWrap(page, '.simtab');

  // Persians full-tech Castle vs Jurchens full-tech Castle shows both sim-bdr & sim-regen
  await page.goto('./#/building/82?tab=sim&civ=Persians&age=4&cmp=Jurchens', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '满科技', exact: true }).click();
  await expect(page.locator('[data-t="sim-bdr"]')).toBeVisible();
  await expect(page.locator('[data-t="sim-bdr"]')).toContainText('-25%');
  await expect(page.locator('[data-t="sim-regen"]')).toBeVisible();
  await assertNoNwWrap(page, '.simtab');

  // Negative controls: Persians TC has no sim-bdr; Jurchens Barracks has no sim-regen
  await page.goto('./#/building/109?tab=sim&civ=Persians&age=4', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '满科技', exact: true }).click();
  await expect(page.locator('[data-t="sim-bdr"]')).toHaveCount(0);

  await page.goto('./#/building/12?tab=sim&civ=Jurchens&age=4', { waitUntil: 'networkidle' });
  await expect(page.locator('.simtab')).toBeVisible();
  await expect(page.locator('[data-t="sim-regen"]')).toHaveCount(0);
});

test('Issue 1871: compare defense evidence, feudal Sicilians vs Vietnamese, and rubric card 3/4 copy', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 840 });
  await page.goto('./#/compare?a=Jurchens&b=Persians', { waitUntil: 'networkidle' });
  await page.locator('#ctab tr[data-axis="defense"] .compare-axis-btn').click();
  const defRow = page.getByTestId('compare-ev-defense');
  await expect(defRow).toBeVisible();
  await expect(defRow).toContainText('自愈 500 HP/分');
  await expect(defRow).toContainText('额外伤 −25%');
  await expect(defRow.locator('.ev-unmodeled')).toHaveCount(0);
  await assertNoNwWrap(page, '[data-testid="compare-ev-defense"]');

  await page.goto('./#/compare?a=Persians&b=Byzantines', { waitUntil: 'networkidle' });
  const pbDefBtn = page.locator('#ctab tr[data-axis="defense"] .compare-axis-btn');
  if ((await pbDefBtn.getAttribute('aria-expanded')) !== 'true') {
    await pbDefBtn.click();
  }
  const pbRow = page.getByTestId('compare-ev-defense');
  await expect(pbRow).toContainText('额外伤 −25%');
  await expect(pbRow).toContainText('爆炸半径 +0.5 · 希腊之火');
  await assertNoNwWrap(page, '[data-testid="compare-ev-defense"]');

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/compare?a=Sicilians&b=Vietnamese&age=2', { waitUntil: 'networkidle' });
  const rangedRow = page.locator('#ctab tr[data-axis="ranged"]');
  await expect(rangedRow).toContainText('7.1');
  await expect(rangedRow).toContainText('8.6');
  await page.getByRole('button', { name: /查看完整计算口径/ }).click();
  const rubric = page.getByTestId('compare-rating-full');
  await expect(rubric).toContainText('3. 军事聚合与后期缺金口径');
  await expect(rubric).toContainText('4. 空轴标注与非贸易金流边界');
  await expect(rubric).toContainText('主流攻城器额外伤害占比（80%）与稳态攻城火力基准（60 HP/游戏秒）');
  await assertNoNwWrap(page, '[data-testid="compare-rating-full"]');
});

test('Issue 1871: dashboard Castle Jurchens dominance converges to 4/5/2 (7 items), /unit/1105 drops rng, /tech/996 wraps HP/游戏分钟', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/dashboard?tab=ceilings', { waitUntil: 'networkidle' });
  const dominance = page.locator('#thresholds-dominance');
  await expect(dominance).toBeVisible();
  await dominance.getByRole('button', { name: '城堡', exact: true }).click();
  const expandBtn = dominance.locator('.ceil-expand-civs');
  if ((await dominance.getByRole('button', { name: /女真/ }).count()) === 0 && (await expandBtn.count()) > 0) {
    await expandBtn.click();
  }
  await dominance.getByRole('button', { name: /女真/ }).first().click();
  await expect(dominance).toContainText('命中 7 项');
  await expect(dominance).toContainText('草原枪兵');
  await expect(dominance).not.toContainText('攻城塔');

  await page.goto('./#/unit/1105', { waitUntil: 'networkidle' });
  const rankSec = page.locator('#unit-civ-rank');
  await expect(rankSec).toBeVisible();
  await rankSec.getByRole('radio', { name: '城堡时代', exact: true }).click();
  await expect(rankSec).not.toContainText('射程最远');

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/tech/996', { waitUntil: 'networkidle' });
  await expect(page.locator('#affects [data-t="effect-summary"]')).toContainText('生命回复 +500 HP/游戏分钟');
  await assertNoNwWrap(page, '#affects');
});
