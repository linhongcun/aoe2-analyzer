import {
  expect,
  expectAxeClean,
  nextFrames,
  test,
  withIsolatedPage,
  type Page,
} from './helpers/journey';
import {
  expectActiveFocusFrameClear,
  expectMissingReturnGeometry,
  installControlledBonusRafs,
  openMissingReturnDetail,
  openMissingReturnJourney,
  readBonusMissingGeometry,
  stepControlledBonusRafs,
} from './helpers/bonusMissingReturn';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const visibleCases = [
  { width: 1280, height: 900, term: '法兰克', count: '5 / 281', theme: 'light', reduced: false },
  { width: 390, height: 844, term: '法兰克', count: '5 / 281', theme: 'light', reduced: false },
  { width: 390, height: 844, term: 'qqqzzzx', count: '0 / 281', theme: 'dark', reduced: false },
  { width: 360, height: 844, term: 'qqqzzzx', count: '0 / 281', theme: 'light', reduced: false },
  { width: 360, height: 480, term: '法兰克', count: '5 / 281', theme: 'light', reduced: false },
  { width: 640, height: 360, term: 'qqqzzzx', count: '0 / 281', theme: 'light', reduced: true },
  { width: 720, height: 844, term: '法兰克', count: '5 / 281', theme: 'dark', reduced: false },
  { width: 721, height: 844, term: '法兰克', count: '5 / 281', theme: 'light', reduced: false },
] as const;

test('bonus missing return keeps count, adjacent notice and first action visible across viewports and themes', async ({ browser }) => {
  test.setTimeout(150_000);
  for (const item of visibleCases) {
    await withIsolatedPage(
      browser,
      async (page) => {
        if (item.reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
        await openMissingReturnJourney(page, item.term, { theme: item.theme });
        const g = await expectMissingReturnGeometry(page, item.count);
        expect(g.q, `${item.width}x${item.height} restored query`).toBe(item.term);
        if (item.term === 'qqqzzzx') {
          expect(g.rowCount, 'zero rows').toBe(0);
          expect(g.groupCount, 'zero groups').toBe(0);
          expect(g.firstIsClear, 'zero first action').toBe(true);
          expect(g.jumpDisabled, 'zero jump disabled').toBe(true);
        } else {
          expect(g.rowCount, 'Franks rows').toBe(5);
          expect(g.groupCount, 'Franks groups').toBe(1);
          expect(g.firstIsClear, 'Franks first action').toBe(false);
        }
        if (item.width === 390 && item.term === 'qqqzzzx') {
          await expectAxeClean(page, { include: '#bonuses', tags: AXE_TAGS, label: 'bonus missing return axe' });
        }
      },
      { width: item.width, height: item.height },
    );
  }
});

test('bonus missing return forward and reverse first keys only receive minimal avoidance', async ({ browser }) => {
  test.setTimeout(120_000);
  const keyCases = [
    { width: 390, height: 844, term: '法兰克', key: 'Tab', target: 'link', theme: 'light' },
    { width: 390, height: 844, term: 'qqqzzzx', key: 'Tab', target: 'clear', theme: 'dark' },
    { width: 390, height: 844, term: 'qqqzzzx', key: 'Shift+Tab', target: 'filter-toggle', theme: 'light' },
    { width: 360, height: 844, term: 'qqqzzzx', key: 'Shift+Tab', target: 'filter-toggle', theme: 'light' },
    { width: 640, height: 360, term: 'qqqzzzx', key: 'Tab', target: 'clear', theme: 'light' },
    { width: 721, height: 844, term: '法兰克', key: 'Shift+Tab', target: 'level-all', theme: 'light' },
  ] as const;
  for (const item of keyCases) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await openMissingReturnJourney(page, item.term, { theme: item.theme });
        const before = (await readBonusMissingGeometry(page)).scrollY;
        await page.keyboard.press(item.key);
        await nextFrames(page, 3);
        if (item.target === 'link') await expect(page.locator('#blist .bg-head a').first()).toBeFocused();
        if (item.target === 'clear') await expect(page.locator('#blist.bon-empty button')).toBeFocused();
        if (item.target === 'filter-toggle') {
          await expect(page.locator('#bonuses .cat-filter-toggle')).toBeFocused();
          await expect(page.locator('#bonuses .cat-filter-toggle')).toHaveAttribute('aria-expanded', 'false');
        }
        if (item.target === 'level-all') {
          await expect(page.getByRole('radiogroup', { name: '计入' }).getByRole('radio', { name: '全部', exact: true })).toBeFocused();
        }
        await expectActiveFocusFrameClear(page);
        const after = await readBonusMissingGeometry(page);
        expect(after.countClass, `${item.width} ${item.key} count marker removed`).not.toContain('bon-return-focus');
        expect(after.scrollY, `${item.width} ${item.key} nearest scroll`).toBeLessThanOrEqual(before + 1);
      },
      { width: item.width, height: item.height },
    );
  }
});

test('bonus missing zero-result clear key restores empty query, both filters, full catalog and search focus', async ({ browser }) => {
  await withIsolatedPage(
    browser,
    async (page) => {
      await openMissingReturnJourney(page, 'qqqzzzx', { theme: 'dark' });
      await page.keyboard.press('Tab');
      const clear = page.locator('#blist.bon-empty button');
      await expect(clear).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#blist .bg-row')).toHaveCount(281);
      await expect(page.locator('#blist > section')).toHaveCount(56);
      await expect(page.locator('#bcnt')).toContainText('共 281 条 · 56 个文明');
      await expect(page.locator('#bq')).toHaveValue('');
      await expect(page.locator('#bq')).toBeFocused();
      await expect(page.locator('[data-bon-return="true"]')).toHaveCount(0);
      await page.locator('#bonuses .cat-filter-toggle').click();
      await expect(page.locator('#bonuses .cat-filter-toggle')).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByRole('radiogroup', { name: '类别' }).getByRole('radio', { name: '全部', exact: true })).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByRole('radiogroup', { name: '计入' }).getByRole('radio', { name: '全部', exact: true })).toHaveAttribute('aria-checked', 'true');
    },
    { width: 390, height: 844 },
  );
});

type CancelKind = 'click' | 'tab' | 'input' | 'compositionstart' | 'touchstart' | 'wheel';

async function performCancelOperation(page: Page, kind: CancelKind): Promise<void> {
  if (kind === 'click') {
    await page.locator('#bq').click();
    return;
  }
  if (kind === 'tab') {
    await page.keyboard.press('Tab');
    return;
  }
  if (kind === 'wheel') {
    await page.mouse.move(195, 420);
    await page.mouse.wheel(0, 120);
    return;
  }
  if (kind === 'touchstart' || kind === 'compositionstart') {
    await page.locator('#bq').dispatchEvent(kind);
    return;
  }
  await page.locator('#bq').evaluate((el) => (el as HTMLInputElement).focus({ preventScroll: true }));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.insertText', { text: 'x' });
}

test('bonus missing return player operations cancel both before focus and before correction', async ({ browser }) => {
  test.setTimeout(180_000);
  const cases: readonly { kind: CancelKind; point: 'before' | 'after' }[] = [
    { kind: 'click', point: 'before' },
    { kind: 'tab', point: 'before' },
    { kind: 'input', point: 'before' },
    { kind: 'compositionstart', point: 'before' },
    { kind: 'touchstart', point: 'before' },
    { kind: 'wheel', point: 'before' },
    { kind: 'click', point: 'after' },
    { kind: 'tab', point: 'after' },
    { kind: 'input', point: 'after' },
    { kind: 'compositionstart', point: 'after' },
    { kind: 'touchstart', point: 'after' },
    { kind: 'wheel', point: 'after' },
  ];
  for (const item of cases) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await openMissingReturnDetail(page, '法兰克', { theme: 'light' });
        await installControlledBonusRafs(page);
        await page.goBack();
        await page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
        await stepControlledBonusRafs(page, 1);
        await expect(page.locator('[data-bon-return="true"]')).toBeVisible();
        if (item.point === 'after') {
          await stepControlledBonusRafs(page, 1);
          await expect(page.locator('#bcnt')).toBeFocused();
        }
        await performCancelOperation(page, item.kind);
        await page.evaluate(() => {
          const w = window as Window & { __bonusLateScrollCalls?: number; __bonusOrigScrollTo?: typeof window.scrollTo };
          if (!w.__bonusOrigScrollTo) w.__bonusOrigScrollTo = window.scrollTo.bind(window);
          w.__bonusLateScrollCalls = 0;
          window.scrollTo = ((...args: Parameters<typeof window.scrollTo>) => {
            w.__bonusLateScrollCalls = (w.__bonusLateScrollCalls ?? 0) + 1;
            return w.__bonusOrigScrollTo!(...args);
          }) as typeof window.scrollTo;
        });
        if (item.kind === 'wheel') {
          await page.evaluate(() => new Promise<void>((resolve) => {
            let last = window.scrollY;
            let stable = 0;
            const tick = () => {
              const cur = window.scrollY;
              stable = Math.abs(cur - last) <= 0.5 ? stable + 1 : 0;
              last = cur;
              if (stable >= 3) resolve();
              else setTimeout(tick, 40);
            };
            setTimeout(tick, 40);
          }));
        } else {
          await page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
        }
        const afterOperation = await page.evaluate(() => window.scrollY);
        await stepControlledBonusRafs(page, 7);
        const finalState = await page.evaluate(() => ({
          y: window.scrollY,
          scrollCalls: (window as Window & { __bonusLateScrollCalls?: number }).__bonusLateScrollCalls ?? 0,
        }));
        expect(finalState.scrollCalls, `${item.kind} ${item.point} no late scrollTo`).toBe(0);
        expect(Math.abs(finalState.y - afterOperation), `${item.kind} ${item.point} no late correction`).toBeLessThanOrEqual(1);
        if (item.point === 'before') expect(await page.evaluate(() => document.activeElement?.id ?? ''), `${item.kind} before focus`).not.toBe('bcnt');
        await expect(page.locator('[data-bon-return="true"]')).toBeVisible();
      },
      { width: 390, height: 844 },
      { hasTouch: true },
    );
  }
});

test('bonus missing return falls back to search selection and stops when both focus targets are unavailable', async ({ browser }) => {
  test.setTimeout(90_000);
  await withIsolatedPage(
    browser,
    async (page) => {
      await openMissingReturnDetail(page, '法兰克', { theme: 'light' });
      await installControlledBonusRafs(page);
      await page.goBack();
      await page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
      await stepControlledBonusRafs(page, 1);
      await page.evaluate(() => {
        document.getElementById('bcnt')?.removeAttribute('tabindex');
        const input = document.getElementById('bq') as HTMLInputElement;
        input.setSelectionRange(3, 3, 'forward');
      });
      await stepControlledBonusRafs(page, 1);
      await expect(page.locator('#bq')).toBeFocused();
      await stepControlledBonusRafs(page, 5);
      const g = await readBonusMissingGeometry(page);
      expect(g.selection).toEqual([3, 3, 'forward']);
      expect(g.activeClass).toContain('bon-return-focus');
      expect(g.activeOutlineWidth).toBe('3px');
      expect(g.activeOutlineStyle).toBe('solid');
      await expectActiveFocusFrameClear(page);
    },
    { width: 390, height: 844 },
  );

  await withIsolatedPage(
    browser,
    async (page) => {
      await openMissingReturnDetail(page, '法兰克', { theme: 'light' });
      await installControlledBonusRafs(page);
      await page.goBack();
      await page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
      await stepControlledBonusRafs(page, 1);
      await page.evaluate(() => {
        document.getElementById('bcnt')?.removeAttribute('tabindex');
        (document.getElementById('bq') as HTMLInputElement).disabled = true;
      });
      const initialY = await page.evaluate(() => window.scrollY);
      await stepControlledBonusRafs(page, 7);
      expect(await page.evaluate(() => document.activeElement?.id ?? '')).not.toBe('bcnt');
      expect(await page.evaluate(() => window.scrollY)).toBe(initialY);
      await expect(page.locator('[data-bon-return="true"]')).toBeVisible();
    },
    { width: 390, height: 844 },
  );
});
