// v0.30.0 #271 验收：团战分工下拉里同名单位能区分。Kent Beck 2026-10-22。
import { expect, test, type Page } from '@playwright/test';

test.describe('#271 团战分工：同一下拉分组内没有无法区分的同名选项', () => {
  const dupsIn = (page: Page) =>
    page.locator('main select').evaluateAll((sels) =>
      sels.flatMap((s) => {
        const sel = s as HTMLSelectElement;
        const name = sel.getAttribute('aria-label') ?? sel.labels?.[0]?.innerText.split('\n')[0] ?? sel.name;
        const groups = sel.querySelectorAll('optgroup').length ? [...sel.querySelectorAll('optgroup')] : [sel];
        return groups.flatMap((g) => {
          const seen: Record<string, number> = {};
          for (const o of g.querySelectorAll('option')) seen[o.textContent!.trim()] = (seen[o.textContent!.trim()] ?? 0) + 1;
          return Object.entries(seen)
            .filter(([, n]) => n > 1)
            .map(([t, n]) => `${name}${g !== sel ? '/' + (g as HTMLOptGroupElement).label : ''}：「${t}」×${n}`);
        });
      }),
    );
  test('默认配置：全部下拉无重复选项文字（f856c9e 上主兵种里近卫军、战车、长矛兵等各有两项）', async ({ page }) => {
    await page.goto('./#/team-plan', { waitUntil: 'networkidle' });
    await expect(page.locator('main select').first()).toBeVisible();
    expect(await dupsIn(page)).toEqual([]);
  });
  test('P1 依次换成全部 56 个文明：主兵种下拉都无重复选项文字', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('./#/team-plan', { waitUntil: 'networkidle' });
    const civSel = page
      .locator('main select')
      .filter({ has: page.locator('option[value="Wu"]') })
      .first();
    const civs = await civSel.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
    expect(civs.length).toBe(56);
    const bad: string[] = [];
    for (const civ of civs) {
      await civSel.selectOption(civ);
      bad.push(...(await dupsIn(page)).map((d) => `${civ} ${d}`));
    }
    expect(bad).toEqual([]);
  });
  test('近卫军两项（759 兵营、41 城堡）仍能选到，或合并为一项', async ({ page }) => {
    await page.goto('./#/team-plan', { waitUntil: 'networkidle' });
    // 以含 759 或 41 的第一个下拉为准：要么两项都在、文字不同、都含「近卫军」；要么合并后只剩一项「近卫军…」
    const sel = page
      .locator('main select')
      .filter({ has: page.locator('option[value="759"], option[value="41"]') })
      .first();
    await expect(sel).toBeVisible();
    const texts = (await sel.locator('option[value="759"], option[value="41"]').allInnerTexts()).map((t) => t.trim());
    const merged = texts.length === 1 && texts[0]!.includes('近卫军');
    const distinct = texts.length === 2 && texts[0] !== texts[1] && texts.every((t) => t.includes('近卫军'));
    expect(merged || distinct, JSON.stringify(texts)).toBe(true);
  });
});
