import type { Browser } from '@playwright/test';
import { expect, nextFrames, expectNoHorizontalOverflow, openRoute, pickCiv, withIsolatedPage, type Page } from './journey';

async function countCompleteVisibleBonusRows(page: Page): Promise<{ count: number; armenians: number; aztecs: number; firstTop: number }> {
  await page.evaluate(() => document.fonts.ready);
  await nextFrames(page, 2);
  return page.evaluate(() => {
    const root = document.getElementById('bonuses')!;
    const sticky = root.querySelector<HTMLElement>(window.matchMedia('(max-width: 720px)').matches ? '.bon-filter-main' : '.bon-filter')!;
    const topbar = document.querySelector<HTMLElement>('header.topbar');
    const safeTop = Math.max(topbar?.getBoundingClientRect().bottom ?? 0, sticky.getBoundingClientRect().bottom);
    let count = 0;
    let armenians = 0;
    let aztecs = 0;
    let firstTop = Number.POSITIVE_INFINITY;
    for (const a of root.querySelectorAll<HTMLAnchorElement>('.bg-row > a')) {
      const r = a.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.top < firstTop) firstTop = r.top;
      if (r.top >= safeTop - 0.5 && r.bottom <= window.innerHeight + 0.5) {
        count += 1;
        const key = a.dataset.bonusKey ?? '';
        if (key.startsWith('Armenians:')) armenians += 1;
        if (key.startsWith('Aztecs:')) aztecs += 1;
      }
    }
    return { count, armenians, aztecs, firstTop };
  });
}

function auditBonusRows(page: Page) {
  return page.evaluate(() => {
    const parseRgb = (s: string) => {
      const m = s.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b] = m[1]!.split(',').map((x) => Number(x.trim()));
      return { r: r ?? 0, g: g ?? 0, b: b ?? 0 };
    };
    const relLum = (rgb: { r: number; g: number; b: number }) => {
      const f = (v: number) => {
        const n = v / 255;
        return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(rgb.r) + 0.7152 * f(rgb.g) + 0.0722 * f(rgb.b);
    };
    const ratio = (a: string, b: string) => {
      const c1 = parseRgb(a);
      const c2 = parseRgb(b);
      if (!c1 || !c2) return 0;
      const l1 = relLum(c1);
      const l2 = relLum(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const cardBg = getComputedStyle(document.querySelector('.bg-card')!).backgroundColor;
    const badTouch: string[] = [];
    const badPill: string[] = [];
    const badAlign: string[] = [];
    const badNumWrap: string[] = [];
    const badContrast: string[] = [];
    for (const card of document.querySelectorAll('.bg-card')) {
      const lefts = [...card.querySelectorAll('.bg-zh')].map((el) => Math.round(el.getBoundingClientRect().left));
      if (new Set(lefts).size > 1) badAlign.push(`${card.id}:${[...new Set(lefts)].join(',')}`);
    }
    for (const a of document.querySelectorAll<HTMLAnchorElement>('.bg-row > a')) {
      const r = a.getBoundingClientRect();
      if (r.width < 43.5 || r.height < 43.5) badTouch.push(`${a.dataset.bonusKey}:${r.width}x${r.height}`);
    }
    for (const cat of document.querySelectorAll('.bg-cat')) {
      const cs = getComputedStyle(cat);
      if (cs.borderTopWidth !== '0px' || cs.backgroundColor !== 'rgba(0, 0, 0, 0)') badPill.push(cat.textContent ?? '');
    }
    for (const el of document.querySelectorAll('.bg-zh .num.nw')) {
      const tops = [...el.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top));
      if (new Set(tops).size > 1) badNumWrap.push(el.textContent ?? '');
    }
    for (const sel of ['.bg-zh', '.bg-cat', '.bg-team-note', '.bg-lv.ok', '.bg-lv.part', '.bg-lv.txt']) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cr = ratio(getComputedStyle(el).color, cardBg);
      if (cr < 4.5) badContrast.push(`${sel}:${cr.toFixed(2)}`);
    }
    const azt0 = document.querySelector('[data-bonus-key="Aztecs:0"]')!;
    const azt0ZhTop = azt0.querySelector('.bg-zh')!.getBoundingClientRect().top;
    const azt0CatTop = azt0.querySelector('.bg-cat')!.getBoundingClientRect().top;
    const azt0LvTop = azt0.querySelector('.bg-lv')!.getBoundingClientRect().top;
    const arm3Lines = [...document.querySelector('[data-bonus-key="Armenians:3"] .bg-zh')!.getClientRects()].filter((x) => x.width > 0).length;
    const armTeam = document.querySelector('[data-bonus-key="Armenians:team"]')!;
    const armTeamZhTop = armTeam.querySelector('.bg-zh')!.getBoundingClientRect().top;
    const armTeamNoteTop = armTeam.querySelector('.bg-team-note')!.getBoundingClientRect().top;
    return {
      badTouch,
      badPill,
      badAlign,
      badNumWrap,
      badContrast,
      azt0SameLine: Math.abs(azt0ZhTop - azt0CatTop) < 6 && Math.abs(azt0ZhTop - azt0LvTop) < 6,
      arm3Lines,
      armTeamWrapped: armTeamNoteTop > armTeamZhTop + 10,
    };
  });
}

export async function runBonusEffectFirstDensityAudit(browser: Browser): Promise<void> {
  const densityCases = [
    { width: 1280, height: 900, min: 14, arm: 6, azt: 5 },
    { width: 390, height: 844, min: 4, arm: 0, azt: 0 },
    { width: 360, height: 800, min: 3, arm: 0, azt: 0 },
  ] as const;

  for (const theme of ['light', 'dark'] as const) {
    for (const c of densityCases) {
      await withIsolatedPage(
        browser,
        async (page) => {
          await openRoute(page, '/bonuses', '#blist li', { viewport: { width: c.width, height: c.height }, theme });
          expect(await page.evaluate(() => window.scrollY)).toBe(0);
          const got = await countCompleteVisibleBonusRows(page);
          const label = `${c.width}x${c.height} ${theme}`;
          expect(got.count, label).toBeGreaterThanOrEqual(c.min);
          if (c.width <= 720) expect(got.firstTop, `${label} firstTop`).toBeLessThanOrEqual(520);
          if (c.arm > 0) expect(got.armenians, `${label} Armenians`).toBe(c.arm);
          if (c.azt > 0) expect(got.aztecs, `${label} Aztecs`).toBe(c.azt);
          await expectNoHorizontalOverflow(page);

          const filterAudit = await page.evaluate((narrow) => {
            const btns = [...document.querySelectorAll<HTMLButtonElement>('#bonuses .bon-seg button')];
            const badSeg = btns
              .filter((b) => {
                const r = b.getBoundingClientRect();
                return r.width > 0 && (r.height < 43.5 || r.width < 43.5);
              })
              .map((b) => b.textContent?.trim() ?? '');
            const hasIcon = Boolean(document.querySelector('#bonuses .cat-icon'));
            const titleX = Math.round(document.querySelector('#bonuses h1')!.getBoundingClientRect().left);
            const resultInsideCard = Boolean(document.querySelector('#bonuses .bon-filter .bon-result-row'));
            const input = document.getElementById('bq') as HTMLInputElement;
            const inputRect = input.getBoundingClientRect();
            const sep = document.querySelector<HTMLElement>('#bonuses .bon-seg-sep');
            const sepVisible = Boolean(sep && getComputedStyle(sep).display !== 'none' && sep.getBoundingClientRect().width >= 1);
            const toggle = document.querySelector<HTMLButtonElement>('#bonuses .cat-filter-toggle');
            return {
              badSeg,
              hasIcon,
              titleX,
              resultInsideCard,
              inputWidth: inputRect.width,
              sepVisible,
              toggleVisible: Boolean(toggle && getComputedStyle(toggle).display !== 'none'),
              narrow,
            };
          }, c.width <= 720);
          expect(filterAudit.hasIcon, `${label} no cat-icon`).toBe(false);
          expect(filterAudit.titleX, `${label} h1 left`).toBe(c.width >= 1280 ? 40 : 16);
          expect(filterAudit.resultInsideCard, `${label} result outside card`).toBe(false);
          if (c.width <= 720) {
            expect(filterAudit.toggleVisible, `${label} toggle visible`).toBe(true);
            expect(filterAudit.inputWidth, `${label} wide search`).toBeGreaterThanOrEqual(280);
          } else {
            expect(filterAudit.badSeg, `${label} desktop seg 44px`).toEqual([]);
            expect(filterAudit.sepVisible, `${label} desktop vertical sep`).toBe(true);
          }

          const audit = await auditBonusRows(page);
          expect(audit.badTouch, `${label} touch`).toEqual([]);
          expect(audit.badPill, `${label} no-pill`).toEqual([]);
          expect(audit.badAlign, `${label} align`).toEqual([]);
          expect(audit.badNumWrap, `${label} num wrap`).toEqual([]);
          expect(audit.badContrast, `${label} contrast`).toEqual([]);
          expect(audit.azt0SameLine, `${label} Aztecs:0 short inline`).toBe(true);
          if (c.width === 390) expect(audit.arm3Lines, `${label} Armenians:3 no orphan`).toBe(1);
          if (c.width <= 390) expect(audit.armTeamWrapped, `${label} team note below effect`).toBe(true);
        },
        { width: c.width, height: c.height },
      );
    }
  }

  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 390, height: 844 }, theme: 'dark' });
      const per1 = page.locator('[data-bonus-key="Persians:1"]');
      await expect(per1.locator('.bg-zh')).toContainText('城镇中心和码头的生命值 +100%，在黑暗/封建/城堡/帝王时代的工作速度 +5/10/15/20%');
      await expect(per1.locator('.bg-cats')).toHaveText('经济、军事、建筑、海军');
      await expect(per1.locator('.bg-lv')).toHaveText('已计入');
      await expect(page.locator('[data-bonus-key="Franks:1"] .bg-key')).toHaveText('免费');
      await expect(page.locator('[data-bonus-key="Armenians:2"] .bg-key')).toHaveText('提前一个时代');

      await page.setViewportSize({ width: 360, height: 800 });
      await nextFrames(page, 2);
      const jur3 = page.locator('[data-bonus-key="Jurchens:3"]');
      await expect(jur3.locator('.bg-zh')).toContainText('攻城和防御工事升级木材费用 -75%，研究速度 +100%');
      await expect(jur3.locator('.bg-cats')).toHaveText('经济、军事、建筑、科技、费用');
      await expect(jur3.locator('.bg-lv')).toHaveText('部分计入');
      await expectNoHorizontalOverflow(page);
    },
    { width: 390, height: 844 },
  );
}

export async function runBonusFilterAndReturnAudit(browser: Browser): Promise<void> {
  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 1280, height: 900 }, theme: 'light' });
      await expect(page.locator('#bcnt')).toContainText('281');
      await expect(page.locator('#blist > section')).toHaveCount(56);

      const catGroup = page.getByRole('radiogroup', { name: '类别' });
      const lvGroup = page.getByRole('radiogroup', { name: '计入' });
      const checkFilter = async (cat: string, lv: RegExp | null, expectedRows: number, expectedGroups: number) => {
        await catGroup.getByRole('radio', { name: cat, exact: true }).click();
        if (lv) await lvGroup.getByRole('radio', { name: lv }).click();
        await expect(page.locator('#blist .bg-row')).toHaveCount(expectedRows);
        await expect(page.locator('#blist > section')).toHaveCount(expectedGroups);
      };

      await checkFilter('全部', /有计入/, 238, 56);
      await checkFilter('全部', /仅文本/, 43, 33);
      await lvGroup.getByRole('radio', { name: '全部', exact: true }).click();
      await checkFilter('建筑', null, 85, 48);
      await expect(page.locator('#bg-Armenians .bg-row')).toHaveCount(1);
      await checkFilter('费用', null, 83, 47);
      await expect(page.locator('#bg-Armenians .bg-row')).toHaveCount(2);
      await checkFilter('僧侣', null, 15, 12);
      await expect(page.locator('#bg-Armenians .bg-row')).toHaveCount(1);

      await checkFilter('团队', null, 56, 56);
      await checkFilter('团队', /仅文本/, 19, 19);
      await checkFilter('团队', /有计入/, 37, 37);
      await expect(page.locator('#bg-Aztecs .bg-n')).toHaveText('1 / 5 条');

      await page.locator('#bq').fill('aZtEcS');
      await expect(page.locator('#blist > section')).toHaveCount(1);
      await expect(page.locator('#bg-Aztecs .bg-n')).toHaveText('1 / 5 条');
      await page.locator('#bq').fill('no-such-bonus-entry');
      await expect(page.locator('#bon-jump')).toBeDisabled();
      await page.getByRole('button', { name: '清除筛选' }).click();
      await expect(page.locator('#blist .bg-row')).toHaveCount(281);
      await expect(page.locator('#bq')).toBeFocused();

      await checkFilter('团队', /有计入/, 37, 37);
      await pickCiv(page, '#bon-jump', 'Aztecs', { assertValue: false });
      await expect(page.locator('#bg-Aztecs .bg-head a')).toBeFocused();
      await page.keyboard.press('Tab');
      const aztTeam = page.locator('[data-bonus-key="Aztecs:team"]');
      await expect(aztTeam).toBeFocused();
      const aztTopBefore = await aztTeam.evaluate((el) => el.getBoundingClientRect().top);
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/#\/civ\/Aztecs\/bonus\/team$/);
      await page.goBack();
      await expect(page.locator('#blist .bg-row')).toHaveCount(37);
      await expect(aztTeam).toBeFocused();
      await expect.poll(async () => Math.abs((await aztTeam.evaluate((el) => el.getBoundingClientRect().top)) - aztTopBefore)).toBeLessThanOrEqual(1);

      for (const sel of ['.bg-team-note', '.bg-zh', '.bg-lv', '.ic']) {
        await aztTeam.locator(sel).click();
        await expect(page).toHaveURL(/#\/civ\/Aztecs\/bonus\/team$/);
        await page.goBack();
        await expect(page.locator('#blist .bg-row')).toHaveCount(37);
      }
    },
    { width: 1280, height: 900 },
  );

  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 390, height: 844 }, theme: 'light' });
      const arm3 = page.locator('[data-bonus-key="Armenians:3"]');
      await arm3.scrollIntoViewIfNeeded();
      await nextFrames(page, 2);
      const before390 = await arm3.evaluate((el) => el.getBoundingClientRect().top);
      await arm3.locator('.bg-cat').first().click();
      await expect(page).toHaveURL(/#\/civ\/Armenians\/bonus\/3$/);
      await page.goBack();
      await expect(page.locator('#blist .bg-row')).toHaveCount(281);
      await expect(arm3).toBeFocused();
      await expect.poll(async () => Math.abs((await arm3.evaluate((el) => el.getBoundingClientRect().top)) - before390)).toBeLessThanOrEqual(1);

      await arm3.locator('.bg-lv').click();
      await expect(page).toHaveURL(/#\/civ\/Armenians\/bonus\/3$/);
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goBack();
      await expect(page.locator('#blist .bg-row')).toHaveCount(281);
      await expect(arm3).toBeFocused();
      const crossBox = await arm3.boundingBox();
      const stickyBottom = await page.evaluate(() => document.querySelector('.bon-filter-main')!.getBoundingClientRect().bottom);
      expect(crossBox!.y).toBeGreaterThanOrEqual(stickyBottom - 1);
      expect(crossBox!.y + crossBox!.height).toBeLessThanOrEqual(800);

      // issue 2566：窄屏折叠摘要、44px 面板热区、重置保留搜索词与 720 <-> 721 焦点交接
      await page.locator('#bq').fill('Aztecs');
      await expect(page.locator('#bcnt')).toContainText('5 / 281');
      const toggle = page.locator('#bonuses .cat-filter-toggle');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const panelBadSeg = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLButtonElement>('#bonuses .bon-seg button')]
          .filter((b) => {
            const r = b.getBoundingClientRect();
            return r.height < 43.5 || r.width < 43.5;
          })
          .map((b) => b.textContent?.trim() ?? ''),
      );
      expect(panelBadSeg, '360 expanded seg 44px').toEqual([]);
      await page.getByRole('radiogroup', { name: '类别' }).getByRole('radio', { name: '团队', exact: true }).click();
      await page.getByRole('radiogroup', { name: '计入' }).getByRole('radio', { name: /有计入/ }).click();
      await expect(page.locator('#bcnt')).toContainText('1 / 281');
      await page.keyboard.press('Escape');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(toggle).toBeFocused();
      await expect(toggle).toContainText('筛选（2）');
      await expect(page.getByTestId('bon-active-summary')).toContainText('团队 · 有计入');
      await page.getByRole('button', { name: '重置条件' }).click();
      await expect(page.locator('#bq')).toHaveValue('Aztecs');
      await expect(page.locator('#bcnt')).toContainText('5 / 281');
      await expect(toggle).toBeFocused();
      await expect(page.getByTestId('bon-active-summary')).toHaveCount(0);

      // 放宽 720 -> 721：焦点从即将隐藏的筛选钮转交当前类别已选项；缩窄 721 -> 720 收起态回筛选钮
      await page.setViewportSize({ width: 720, height: 800 });
      await nextFrames(page, 2);
      await toggle.focus();
      await page.setViewportSize({ width: 721, height: 800 });
      await nextFrames(page, 2);
      const catAll = page.getByRole('radiogroup', { name: '类别' }).getByRole('radio', { name: '全部', exact: true });
      await expect(catAll).toBeFocused();
      await page.setViewportSize({ width: 720, height: 800 });
      await nextFrames(page, 2);
      await expect(toggle).toBeFocused();

      // issue 2566：跨 720 <-> 721 跳转控件保留焦点、弹层状态与输入草稿
      const jump = page.locator('#bon-jump');
      await jump.focus();
      await page.setViewportSize({ width: 721, height: 800 });
      await nextFrames(page, 2);
      await expect(jump).toBeFocused();
      await page.setViewportSize({ width: 720, height: 800 });
      await nextFrames(page, 2);
      await expect(jump).toBeFocused();
      await jump.click();
      const jumpInput = page.locator('.cp-panel input.cp-q');
      await expect(jumpInput).toBeVisible();
      await jumpInput.fill('Aztecs');
      await page.setViewportSize({ width: 721, height: 800 });
      await nextFrames(page, 2);
      await expect(jumpInput).toBeVisible();
      await expect(jumpInput).toHaveValue('Aztecs');
      await page.setViewportSize({ width: 720, height: 800 });
      await nextFrames(page, 2);
      await expect(jumpInput).toBeVisible();
      await expect(jumpInput).toHaveValue('Aztecs');
      await page.keyboard.press('Escape');
      await expect(jump).toBeFocused();

      // issue 2566：窄屏深滚后搜索，连续 Tab / Shift+Tab / Esc 回焦至第二行控件不被吸顶搜索行遮挡
      const assertFocusedClearOfSticky = async (targetPage: Page, label: string, expectedIdOrSel: string) => {
        const res = await targetPage.evaluate((sel) => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || !el.matches(sel)) return { ok: false, reason: `active mismatch: ${el?.id || el?.className}` };
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const hit = document.elementFromPoint(cx, cy);
          const sticky = document.querySelector<HTMLElement>('.bon-filter-main');
          const sr = sticky?.getBoundingClientRect();
          const focusFrameTop = r.top - 4;
          const occluded = Boolean(sr && getComputedStyle(sticky!).position === 'sticky' && focusFrameTop < sr.bottom - 0.5 && r.bottom > sr.top + 0.5);
          const hitInside = Boolean(hit && (hit === el || el.contains(hit)));
          return {
            ok: !occluded && hitInside && r.top >= 0 && r.bottom <= window.innerHeight,
            reason: JSON.stringify({ top: Math.round(r.top), bottom: Math.round(r.bottom), stickyBottom: sr ? Math.round(sr.bottom) : null, hit: hit?.tagName + '.' + (hit?.className ?? ''), hitInside, occluded }),
          };
        }, expectedIdOrSel);
        expect(res.ok, `${label}: ${res.reason}`).toBe(true);
      };

      const deepCases = [
        { width: 390, height: 844, theme: 'light' as const, term: '食物', rows: 23 },
        { width: 360, height: 800, theme: 'dark' as const, term: '木材', rows: null },
        { width: 390, height: 420, theme: 'light' as const, term: '法兰克', rows: 5 },
      ];
      for (const dc of deepCases) {
        await withIsolatedPage(
          browser,
          async (dp) => {
            await openRoute(dp, '/bonuses', '#blist li', { viewport: { width: dc.width, height: dc.height }, theme: dc.theme });
            await dp.evaluate(() => window.scrollTo({ top: 2500, behavior: 'auto' }));
            await nextFrames(dp, 2);
            const bq = dp.locator('#bq');
            await bq.click();
            await bq.fill(dc.term);
            await expect.poll(() => dp.locator('#blist .bg-row').count()).toBeLessThan(281);
            if (dc.rows !== null) await expect(dp.locator('#blist .bg-row')).toHaveCount(dc.rows);
            await dp.keyboard.press('Tab');
            await nextFrames(dp, 2);
            await expect(dp.locator('#bon-jump')).toBeFocused();
            await assertFocusedClearOfSticky(dp, `${dc.width}x${dc.height} ${dc.theme} Tab->jump`, '#bon-jump');
            await dp.keyboard.press('Tab');
            await nextFrames(dp, 2);
            await expect(dp.locator('#bonuses .cat-filter-toggle')).toBeFocused();
            await assertFocusedClearOfSticky(dp, `${dc.width}x${dc.height} ${dc.theme} Tab->toggle`, '#bonuses .cat-filter-toggle');
            await dp.keyboard.press('Enter');
            await expect(dp.locator('#bonuses .cat-filter-toggle')).toHaveAttribute('aria-expanded', 'true');
            await dp.keyboard.press('Escape');
            await nextFrames(dp, 2);
            await expect(dp.locator('#bonuses .cat-filter-toggle')).toBeFocused();
            await assertFocusedClearOfSticky(dp, `${dc.width}x${dc.height} ${dc.theme} Esc->toggle`, '#bonuses .cat-filter-toggle');
            await dp.keyboard.press('Shift+Tab');
            await nextFrames(dp, 2);
            await expect(dp.locator('#bon-jump')).toBeFocused();
            await assertFocusedClearOfSticky(dp, `${dc.width}x${dc.height} ${dc.theme} Shift+Tab->jump`, '#bon-jump');
          },
          { width: dc.width, height: dc.height },
        );
      }
    },
    { width: 390, height: 844 },
  );
}
