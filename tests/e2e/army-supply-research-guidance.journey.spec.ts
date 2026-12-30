/**
 * 阵容补给零可选研究原因指引与结果区精准缺项端到端旅程（issue 2699）。
 */
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  nextFrames,
  openRoute,
  test,
  type Page,
} from './helpers/journey';
import { RELIC_CHUNK_RE } from './helpers/production';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

function encodeSource(
  source: { civ: string; age?: string; rows: { unit: number; qty: string }[]; done?: string[]; targets?: string[] },
  acdata = '188329',
): string {
  return new URLSearchParams({
    mode: 'army-cost',
    acv: '1',
    acdata,
    civ: source.civ,
    age: source.age ?? '4',
    acunits: JSON.stringify(source.rows),
    acdone: JSON.stringify(source.done ?? []),
    actargets: JSON.stringify(source.targets ?? []),
  }).toString();
}

function armySupplyHash(
  source: { civ: string; age?: string; rows: { unit: number; qty: string }[]; done?: string[]; targets?: string[] },
  plan: { stance: '' | 'current' | 'plan'; planned: number[]; walk?: number; farm?: number; rows: { building: number; count: string; confirmed: boolean }[] },
): string {
  const sourceQuery = encodeSource(source);
  return (
    '/production?' +
    new URLSearchParams({
      mode: 'army-supply',
      asv: '1',
      asSource: sourceQuery,
      asPlan: JSON.stringify({
        stance: plan.stance,
        planned: plan.planned,
        walk: plan.walk ?? 3,
        farm: plan.farm ?? 1,
        rows: plan.rows,
      }),
    }).toString()
  );
}

async function settleVisuals(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
  });
  await nextFrames(page, 2);
}

async function pickBuilding(page: Page, index: number, buildingId: string): Promise<void> {
  await page.locator(`#army-supply-building-${index}`).click();
  const dialog = page.getByRole('dialog', { name: '选择专用生产建筑', exact: true });
  await dialog.locator(`[role="option"][data-building="${buildingId}"]`).click();
}

async function measureDistances(page: Page) {
  return page.evaluate(() => {
    const planRadio = [...document.querySelectorAll<HTMLInputElement>('input[name="army-supply-stance"]')][1]!;
    const guidance = document.querySelector<HTMLElement>('.supply-research-guidance')!;
    const resultTitle = document.querySelector<HTMLElement>('#army-supply-result-title')!;
    const pRect = planRadio.getBoundingClientRect();
    const gRect = guidance.getBoundingClientRect();
    const rRect = resultTitle.getBoundingClientRect();
    return {
      radioToGuidance: Number((gRect.top - pRect.top).toFixed(2)),
      radioToResultH2: Number((rRect.top - pRect.top).toFixed(2)),
    };
  });
}

async function checkVisibleFontsAndTargets(page: Page, label: string): Promise<void> {
  const result = await page.evaluate(() => {
    const minFontViolations: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.army-supply :is(p, span, a, button, label, li, strong, small, h2, h3, legend)')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || !el.textContent?.trim()) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 11.9) minFontViolations.push(`${el.tagName}.${el.className}:${fs}px`);
    }
    const targetSelectors = [
      '.supply-stance-option',
      '.supply-inline-return',
      '.supply-locate-btn',
      '.supply-clear-invalid-btn',
      '#army-supply-building-0',
      '#army-supply-count-0',
    ];
    const targetIssues: string[] = [];
    for (const sel of targetSelectors) {
      for (const el of document.querySelectorAll<HTMLElement>(`.army-supply ${sel}`)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.width < 43.5 || r.height < 43.5) targetIssues.push(`${sel}:${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
      }
    }
    return { minFontViolations: minFontViolations.slice(0, 8), targetIssues };
  });
  expect(result.minFontViolations, `${label} min font >= 12px`).toEqual([]);
  expect(result.targetIssues, `${label} touch targets >= 44x44`).toEqual([]);
}

test('Franks Paladin S3a: guidance, result blocker, 4-width dual-theme Axe, cold load, 26-villager estimate and ledger roundtrip', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const relicRequests: string[] = [];
  page.on('request', (req) => {
    if (RELIC_CHUNK_RE.test(req.url())) relicRequests.push(req.url());
  });

  // Start from army-cost with Franks 10 Paladin example
  await openRoute(page, '/production?mode=army-cost', '[data-testid="army-cost-page"]', { viewport: { width: 1440, height: 980 }, theme: 'light' });
  await page.getByRole('button', { name: /法兰克 10 游侠/ }).click();
  await expect(page.locator('#army-qty-0')).toHaveValue('10');
  await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();

  // Initial state: unselected stance + unconfirmed row 1 -> both missing
  const researchCard = page.getByRole('region', { name: '确认科技口径' });
  const resultCard = page.getByRole('region', { name: '持续供给估算' });
  await expect(researchCard.locator('.supply-research-guidance')).toHaveAttribute('data-supply-state', 'S3a');
  await expect(researchCard).toContainText('没有可纳入的计划研究');
  await expect(researchCard).toContainText('2 项均为形态升级或前置，由各行确认。');
  await expect(researchCard).not.toContainText('请明确选择要纳入的计划研究');
  await expect(researchCard.getByRole('link', { name: '返回原阵容账本' })).toBeVisible();
  await expect(resultCard).toContainText('科技口径');
  await expect(resultCard).toContainText('尚未选择。请在「确认科技口径」选择估算依据。');
  await expect(resultCard).toContainText('第 1 行');
  await expect(resultCard).toContainText('请确认所列形态可训练。');
  await expect(page.getByTestId('production-total')).toHaveCount(0);

  // Confirm row 1 + Stable + 2; ready row becomes silent
  await page.getByRole('checkbox', { name: '第 1 行 确认形态' }).check();
  await pickBuilding(page, 0, '101');
  await page.locator('#army-supply-count-0').fill('2');
  await page.locator('#army-supply-count-0').blur();
  await expect(page.locator('#army-supply-row-0-issue')).toHaveCount(0);

  // Explicitly select plan stance -> still S3a, zero checkbox directive, result blocker ONLY lists research
  const planRadio = page.getByRole('radio', { name: '按所选计划研究完成后估算' });
  const currentRadio = page.getByRole('radio', { name: '仅按当前已完成研究' });
  await planRadio.check();
  await expect(planRadio).toBeChecked();
  await expect(currentRadio).not.toBeChecked();
  await expect(page.getByTestId('army-supply-page')).not.toContainText('请明确选择要纳入的计划研究');
  await expect(page.getByTestId('production-total')).toHaveCount(0);
  await expect(resultCard.locator('.supply-missing')).toContainText('科技口径');
  await expect(resultCard.locator('.supply-missing')).toContainText('当前无可选计划研究。形态升级由各行确认。改选「仅按当前已完成研究」或返回原阵容账本调整研究。');
  await expect(resultCard.locator('.supply-missing')).not.toContainText('第 1 行');
  await expect(resultCard.locator('.supply-missing')).not.toContainText('每行生产条件');
  await expect(researchCard.locator('.supply-plan-note-row')).toHaveCount(2);
  await expect(researchCard.locator('.supply-plan-note-row').first()).toContainText('逐行确认，不直接纳入');

  // Strict cold-load invariant: 0 relicIncome requests before expanding supply panel
  expect(relicRequests, 'asv=1 before expanding supply panel must fetch 0 relicIncome chunks').toEqual([]);

  // Share link roundtrip preserves S3a plan stance and row inputs
  const sharedUrl = page.url();
  const reopen = await context.newPage();
  await reopen.goto(sharedUrl);
  await expect(reopen.getByRole('radio', { name: '按所选计划研究完成后估算' })).toBeChecked();
  await expect(reopen.locator('#army-supply-count-0')).toHaveValue('2');
  await expect(reopen.locator('.supply-research-guidance')).toHaveAttribute('data-supply-state', 'S3a');
  await reopen.close();

  // Four-width × dual-theme Axe, overflow, font size, touch targets & distance check
  for (const vp of [
    { width: 1440, height: 980 },
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ] as const) {
    await page.setViewportSize(vp);
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await settleVisuals(page);
      const label = `paladin S3a ${theme}@${vp.width}`;
      await expectNoHorizontalOverflow(page, label);
      await expectNoWrappedNums(page, '.army-supply', label);
      await checkVisibleFontsAndTargets(page, label);
      await expectAxeClean(page, { include: '.army-supply', tags: AXE_TAGS, label });
      const d = await measureDistances(page);
      console.log(`MEASURE ${label}: radio->guidance=${d.radioToGuidance}px radio->resultH2=${d.radioToResultH2}px`);
      expect(d.radioToGuidance, `${label} radio->guidance`).toBeGreaterThan(0);
      expect(d.radioToResultH2, `${label} radio->resultH2`).toBeLessThan(650);
    }
  }

  // Mobile bottom CalcDock "看结果" leaves missing summary and locate button unobstructed
  for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    await page.setViewportSize(vp);
    await page.evaluate(() => window.scrollTo(0, 0));
    await nextFrames(page, 2);
    await page.getByRole('button', { name: '看结果' }).click();
    await expect(page.locator('#army-supply-result-title')).toBeFocused();
    await expect.poll(async () => page.evaluate(() => {
      const dock = document.querySelector('.tool-head-actions')?.getBoundingClientRect();
      const missing = document.querySelector('.supply-missing')?.getBoundingClientRect();
      const locate = document.querySelector('.supply-locate-btn')?.getBoundingClientRect();
      const limit = dock && dock.height > 0 ? dock.top : window.innerHeight;
      return Boolean(missing && locate && missing.bottom <= limit + 1 && locate.bottom <= limit + 1);
    })).toBe(true);
  }

  // Locate button focuses plan radio without altering URL or selection
  const beforeLocateUrl = page.url();
  await page.getByRole('button', { name: '定位到科技口径' }).click();
  await expect(planRadio).toBeFocused();
  expect(page.url()).toBe(beforeLocateUrl);
  await expect(planRadio).toBeChecked();

  // Switch explicitly to current stance -> 26 villagers (Food 9 / Gold 17) + farm warning + rate toggle
  await page.setViewportSize({ width: 1280, height: 900 });
  await applyTheme(page, 'light');
  await currentRadio.check();
  await expect(researchCard.locator('.supply-research-guidance')).toHaveCount(0);
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');
  await expect(resultCard).toContainText('当前口径 · 按已确认研究与形态估算');
  await expect(resultCard).toContainText('8.46');
  await expect(resultCard).toContainText('16.91');
  await expect(resultCard.locator('.production-warnings')).toBeVisible();
  await expect(page.locator('#army-supply-count-0')).toHaveValue('2');
  await resultCard.getByText('查看单人速率').click();
  await expect(resultCard.getByText('收起单人速率')).toBeVisible();
  await resultCard.getByText('收起单人速率').click();
  await expect(resultCard.getByText('查看单人速率')).toBeVisible();

  // Return to original ledger preserves Franks Paladin 10 and notice
  await page.locator('.supply-source').getByRole('link', { name: '返回原阵容账本' }).click();
  await expect(page.getByTestId('army-cost-page')).toBeVisible();
  await expect(page.locator('#army-qty-0')).toHaveValue('10');
  await expect(page.getByTestId('army-cost-page')).toContainText('原兵种、数量和研究状态未更改');
  expect(relicRequests, 'returning without opening supply panel still triggers 0 relicIncome requests').toEqual([]);
});

test('S1 Goths, S4 invalid clearing and focus return, row-only blockers and keyboard tab order', async ({ page }) => {
  // S1 Goths 3-row ledger: unselected -> plan unchecked -> plan checked -> row-only blocker -> complete 49
  const gothsSource = { civ: 'Goths', rows: [{ unit: 761, qty: '1' }, { unit: 359, qty: '1' }, { unit: 36, qty: '1' }] };
  await openRoute(
    page,
    armySupplyHash(gothsSource, {
      stance: '',
      planned: [],
      rows: [
        { building: 12, count: '1', confirmed: true },
        { building: 0, count: '1', confirmed: true },
        { building: 49, count: '', confirmed: true },
      ],
    }),
    '[data-testid="army-supply-page"]',
    { viewport: { width: 1280, height: 900 } },
  );
  const researchCard = page.getByRole('region', { name: '确认科技口径' });
  const resultCard = page.getByRole('region', { name: '持续供给估算' });
  const anarchy = researchCard.getByRole('checkbox', { name: '纳入无政府' });
  const chemistry = researchCard.getByRole('checkbox', { name: '纳入化学' });
  await expect(anarchy).toBeDisabled();
  await expect(chemistry).toBeDisabled();
  await expect(researchCard).toContainText('有 2 项计划研究可选。选择计划口径后再勾选。');

  // Unselected locate focuses first radio without checking it
  await page.getByRole('button', { name: '定位到科技口径' }).click();
  const currentRadio = page.getByRole('radio', { name: '仅按当前已完成研究' });
  await expect(currentRadio).toBeFocused();
  await expect(currentRadio).not.toBeChecked();

  // Verify locate button precedes distance select in DOM & Tab order
  const orderOk = await page.evaluate(() => {
    const locate = document.querySelector('.supply-locate-btn')!;
    const dist = document.querySelector('.supply-distances select')!;
    return Boolean(locate.compareDocumentPosition(dist) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(orderOk, 'locate button must precede distance fields in DOM/Tab order').toBe(true);

  await page.getByRole('radio', { name: '按所选计划研究完成后估算' }).check();
  await expect(researchCard).toContainText('请明确选择要纳入的计划研究。');
  await expect(researchCard).toContainText('下方有 2 项可选，至少勾选 1 项。');
  await anarchy.check();
  await chemistry.check();
  await expect(researchCard).toContainText('已纳入 2 项计划研究');

  // Row-only blockers omit research row and locate button
  await expect(resultCard.locator('.supply-missing')).not.toContainText('科技口径');
  await expect(resultCard.getByRole('button', { name: '定位到科技口径' })).toHaveCount(0);
  await expect(resultCard.locator('.supply-missing')).toContainText('第 2 行');
  await expect(resultCard.locator('.supply-missing')).toContainText('第 3 行');

  // S4 Goths [16, 99999, 47] with ready rows -> clear keeps [16, 47], focuses plan radio, yields 49 villagers
  await openRoute(
    page,
    armySupplyHash(gothsSource, {
      stance: 'plan',
      planned: [16, 99999, 47],
      rows: [
        { building: 12, count: '1', confirmed: true },
        { building: 12, count: '1', confirmed: true },
        { building: 49, count: '1', confirmed: true },
      ],
    }),
    '[data-testid="army-supply-page"]',
    { viewport: { width: 1280, height: 900 } },
  );
  await expect(researchCard.locator('.supply-research-guidance')).toHaveAttribute('data-supply-state', 'S4');
  await expect(resultCard.locator('.supply-missing')).toContainText('请清除不可用计划研究，或改选当前口径。');
  await page.getByRole('button', { name: '定位到科技口径' }).click();
  const clearBtn = page.getByRole('button', { name: '清除不可用计划研究' });
  await expect(clearBtn).toBeFocused();
  await clearBtn.click();
  await expect(clearBtn).toHaveCount(0);
  await expect(page.getByRole('radio', { name: '按所选计划研究完成后估算' })).toBeFocused();
  await expect(page.getByTestId('production-total')).toHaveText('合计 49 人');
  await expect(resultCard).toContainText('计划情景 · 按所选研究完成后估算');

  // S4 -> S3a / S2 / S3c fallbacks after clearing [99999]
  for (const [source, expectedState, expectedDetail] of [
    [{ civ: 'Franks', rows: [{ unit: 569, qty: '10' }] }, 'S3a', '2 项均为形态升级或前置，由各行确认。'],
    [{ civ: 'Franks', age: '3', rows: [{ unit: 38, qty: '10' }] }, 'S2', '原账本暂无计划研究。'],
    [{ civ: 'Bengalis', rows: [{ unit: 74, qty: '1' }], targets: ['t:834'] }, 'S3c', '原账本含待核对的计划研究。'],
  ] as const) {
    await openRoute(
      page,
      armySupplyHash(source, { stance: 'plan', planned: [99999], rows: [{ building: 0, count: '', confirmed: false }] }),
      '[data-testid="army-supply-page"]',
    );
    await expect(researchCard.locator('.supply-research-guidance')).toHaveAttribute('data-supply-state', 'S4');
    await page.getByRole('button', { name: '清除不可用计划研究' }).click();
    await expect(researchCard.locator('.supply-research-guidance')).toHaveAttribute('data-supply-state', expectedState);
    await expect(researchCard).toContainText(expectedDetail);
    await expect(page.getByTestId('army-supply-page')).not.toContainText('请明确选择要纳入的计划研究');
  }
});

test('S2 empty plan, S3b combat/synced Mahayana/mixed, S3c invalid, and S5 entry guards', async ({ page }) => {
  const researchCard = page.getByRole('region', { name: '确认科技口径' });

  // S2 Knight hides duplicate empty section outside current stance, restores on current
  await openRoute(
    page,
    armySupplyHash({ civ: 'Franks', age: '3', rows: [{ unit: 38, qty: '10' }] }, { stance: 'plan', planned: [], rows: [{ building: 101, count: '2', confirmed: true }] }),
    '[data-testid="army-supply-page"]',
    { viewport: { width: 390, height: 844 } },
  );
  await expect(researchCard.locator('.supply-research-guidance')).toHaveAttribute('data-supply-state', 'S2');
  await expect(researchCard.getByRole('heading', { name: '账本 · 计划研究' })).toHaveCount(0);
  await page.getByRole('radio', { name: '仅按当前已完成研究' }).check();
  await expect(researchCard.getByRole('heading', { name: '账本 · 计划研究' })).toBeVisible();
  await expect(researchCard).toContainText('原账本暂无计划研究。');

  // S3b combat-only targets
  await openRoute(
    page,
    armySupplyHash({ civ: 'Franks', rows: [{ unit: 38, qty: '10' }], targets: ['t:67', 't:80'] }, { stance: 'plan', planned: [], rows: [{ building: 0, count: '', confirmed: false }] }),
    '[data-testid="army-supply-page"]',
  );
  await expect(researchCard.locator('.supply-research-guidance')).toHaveAttribute('data-supply-state', 'S3b');
  await expect(researchCard).toContainText('计划研究在此均无直接选项。');
  await expect(researchCard).not.toContainText('形态升级由各行确认');

  // S3b Bengalis Mahayana: before and after enabling supply panel
  await openRoute(
    page,
    armySupplyHash({ civ: 'Bengalis', rows: [{ unit: 83, qty: '1' }], targets: ['t:834'] }, { stance: 'plan', planned: [], rows: [{ building: 0, count: '', confirmed: false }] }),
    '[data-testid="army-supply-page"]',
  );
  await expect(researchCard).toContainText('1 项计划研究在此没有直接选项。');
  await expect(researchCard.locator('.supply-plan-note-row')).toContainText('无法在此直接纳入');
  await page.locator('#production-supply-toggle').click();
  await page.getByRole('checkbox', { name: /启用多元供给与文明采集修正/ }).check();
  await expect(researchCard.locator('.supply-plan-note-row')).toContainText('同步自原账本');
  await expect(researchCard.locator('input[type="checkbox"]')).toHaveCount(0);
  await expect(page.getByTestId('production-total')).toHaveCount(0);

  // S3c invalid Bengalis Militia + Mahayana
  await openRoute(
    page,
    armySupplyHash({ civ: 'Bengalis', rows: [{ unit: 74, qty: '1' }], targets: ['t:834'] }, { stance: 'plan', planned: [], rows: [{ building: 0, count: '', confirmed: false }] }),
    '[data-testid="army-supply-page"]',
  );
  await expect(researchCard.locator('.supply-research-guidance')).toHaveAttribute('data-supply-state', 'S3c');
  await expect(researchCard.locator('.supply-plan-note-row')).toContainText('账本研究待核对，供给不计入');

  // S5 invalid plan with valid source & stale data version keep return link + alert
  const validSource = encodeSource({ civ: 'Franks', age: '4', rows: [{ unit: 569, qty: '10' }] });
  await openRoute(
    page,
    '/production?' + new URLSearchParams({ mode: 'army-supply', asv: '1', asSource: validSource, asPlan: '{broken' }).toString(),
    '[role="alert"]',
  );
  await expect(page.locator('[data-testid="army-supply-page"] [role="alert"]')).toContainText('无法打开这个供给方案');
  await expect(page.getByRole('link', { name: '返回原阵容账本' })).toBeVisible();

  const staleSource = encodeSource({ civ: 'Franks', age: '4', rows: [{ unit: 569, qty: '10' }] }, '188328');
  await openRoute(
    page,
    '/production?' + new URLSearchParams({ mode: 'army-supply', asv: '1', asSource: staleSource, asPlan: '{}' }).toString(),
    '[role="alert"]',
  );
  await expect(page.locator('[data-testid="army-supply-page"] [role="alert"]')).toContainText('原账本数据版本已变化。请核对原账本后重新规划。');
  await expect(page.getByRole('link', { name: '返回原阵容账本' })).toBeVisible();

  // Calculation error (invalid relic count in enabled supply panel) shows simple message + recovery button
  await openRoute(
    page,
    armySupplyHash({ civ: 'Franks', rows: [{ unit: 569, qty: '10' }] }, { stance: 'current', planned: [], rows: [{ building: 101, count: '2', confirmed: true }] }),
    '[data-testid="production-total"]',
  );
  await page.locator('#production-supply-toggle').click();
  await page.locator('#production-supply-relics').fill('99');
  const resultCard = page.getByRole('region', { name: '持续供给估算' });
  await expect(resultCard.locator('.supply-missing-simple')).toHaveText('暂不显示完整供给。请查看下方错误。');
  await expect(resultCard.getByRole('button', { name: '恢复供给默认值' })).toBeVisible();
  await expect(page.getByRole('button', { name: '复制方案链接' })).toBeDisabled();
});
