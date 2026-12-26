import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, openRoute, type Page } from './journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

export async function measureTableStatIcons(page: Page, tableSelector: string, label: string) {
  const report = await page.evaluate(async (sel) => {
    const table = document.querySelector<HTMLTableElement>(sel);
    if (!table) return { missing: true, rowCount: 0, issues: [] as string[] };
    const imgs = [...table.querySelectorAll<HTMLImageElement>('tbody tr td img.si')];
    await Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((res) => {
              img.addEventListener('load', () => res(), { once: true });
              img.addEventListener('error', () => res(), { once: true });
              setTimeout(res, 2000);
            }),
      ),
    );
    const issues: string[] = [];
    const rows = [...table.querySelectorAll<HTMLTableRowElement>('tbody tr')];
    for (const tr of rows) {
      const td = tr.querySelector('td');
      if (!td) continue;
      const text = (td.textContent ?? '').trim();
      if (td.querySelector('span.si')) issues.push(`${text}: empty span.si`);
      const img = td.querySelector<HTMLImageElement>('img.si');
      const svg = td.querySelector<SVGSVGElement>('svg.si.si-line');
      if (!img && !svg) {
        issues.push(`${text}: missing icon`);
        continue;
      }
      if (img && (!img.complete || img.naturalWidth === 0)) {
        issues.push(`${text}: broken img ${img.getAttribute('src')}`);
      }
      if (svg && svg.children.length === 0) issues.push(`${text}: empty svg`);
      const iconEl = (img ?? svg)!;
      const ir = iconEl.getBoundingClientRect();
      if (Math.abs(ir.width - 24) > 1) issues.push(`${text}: slot width ${ir.width.toFixed(2)}`);
      const textNode = [...td.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
      if (textNode) {
        const range = document.createRange();
        const raw = textNode.textContent ?? '';
        const firstIdx = raw.search(/\S/);
        range.setStart(textNode, Math.max(0, firstIdx));
        range.setEnd(textNode, Math.max(0, firstIdx) + 1);
        const offset = range.getBoundingClientRect().left - ir.left;
        if (Math.abs(offset - 32) > 1.5) issues.push(`${text}: text offset ${offset.toFixed(2)}`);
      }
    }
    return { missing: false, rowCount: rows.length, issues };
  }, tableSelector);
  expect(report.missing, `${label} table exists`).toBe(false);
  expect(report.rowCount, `${label} has rows`).toBeGreaterThan(0);
  expect(report.issues, `${label} icon issues`).toEqual([]);
}

export async function measureOrderedCostBaseline(page: Page, containerSelector: string, label: string) {
  const report = await page.evaluate((sel) => {
    const host = document.querySelector<HTMLElement>(sel);
    const costEl = host?.querySelector<HTMLElement>('.sim-ordered-cost');
    if (!costEl) return { missing: true, maxDelta: 999, items: 0 };
    const probes: HTMLSpanElement[] = [];
    const mkProbe = () => {
      const s = document.createElement('span');
      s.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
      probes.push(s);
      return s;
    };
    const outerBefore = mkProbe();
    costEl.before(outerBefore);
    const outerTop = outerBefore.getBoundingClientRect().top;
    let maxDelta = 0;
    const resList = [...costEl.querySelectorAll<HTMLElement>('.res')];
    for (const res of resList) {
      const p = mkProbe();
      res.appendChild(p);
      maxDelta = Math.max(maxDelta, Math.abs(p.getBoundingClientRect().top - outerTop));
    }
    for (const p of probes) p.remove();
    return { missing: false, maxDelta, items: resList.length };
  }, containerSelector);
  expect(report.missing, `${label} ordered cost exists`).toBe(false);
  expect(report.items, `${label} has resources`).toBeGreaterThan(0);
  expect(report.maxDelta, `${label} baseline delta <= 1px`).toBeLessThanOrEqual(1);
}

export async function assertSimConfigCardAlignment(page: Page) {
  const sampleUnits = [
    { q: '/simulator?u=38&civ=Franks&age=4&techs=', name: 'knight' },
    { q: '/simulator?u=2701&civ=Franks&age=4&techs=', name: 'mounted-crossbow' },
    { q: '/simulator?u=1761&civ=Bengalis&age=4&techs=', name: 'ratha' },
    { q: '/simulator?u=1227&civ=Bulgarians&age=4&techs=', name: 'elite-konnik' },
    { q: '/simulator?u=1962&civ=Shu&age=4&techs=', name: 'war-chariot' },
  ] as const;

  for (const theme of ['light', 'dark'] as const) {
    for (const s of sampleUnits) {
      await openRoute(page, s.q, '#simwork .simw-config', { viewport: { width: 1280, height: 900 }, theme });
      const m = await page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('#simwork .simw-config')!;
        const row1 = card.querySelector<HTMLElement>('.simw-config-row1')!;
        const labels = ['simunit', 'simciv', 'simage'].map((id) => {
          const el = card.querySelector<HTMLLabelElement>(`label[for="${id}"]`);
          const r = el?.getBoundingClientRect();
          const range = el?.firstChild ? document.createRange() : null;
          if (range && el?.firstChild) range.selectNodeContents(el.firstChild);
          return { id, exists: Boolean(el), top: r?.top ?? -1, base: range ? range.getBoundingClientRect().bottom : -1 };
        });
        const unit = document.querySelector<HTMLButtonElement>('#simunit')!;
        const civ = document.querySelector<HTMLButtonElement>('#simciv')!;
        const age = document.querySelector<HTMLButtonElement>('#simage')!;
        const cmp = document.querySelector<HTMLButtonElement>('#simcmp');
        const detail = card.querySelector<HTMLAnchorElement>('.simw-detail-btn')!;
        const triggers = [unit, civ, age, ...(cmp ? [cmp] : [])];
        const styles = triggers.map((el) => {
          const st = getComputedStyle(el);
          const pr = el.parentElement!.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          return { id: el.id, h: r.height, w: r.width, parentW: pr.width, bg: st.backgroundColor, br: st.borderTopLeftRadius, fs: st.fontSize, bc: st.borderTopColor, bw: st.borderTopWidth };
        });
        const ur = unit.getBoundingClientRect();
        const dr = detail.getBoundingClientRect();
        const cr = civ.getBoundingClientRect();
        const tr = card.querySelector<HTMLElement>('.simw-toggles-row')?.getBoundingClientRect();
        const rr = row1.getBoundingClientRect();
        return {
          labels,
          styles,
          detailH: dr.height,
          innerGap: dr.left - ur.right,
          outerGap: cr.left - dr.right,
          togglesBelowRow1: tr ? tr.top >= rr.bottom - 1 : true,
          danglingCmpLabel: Boolean(card.querySelector('[data-t="simw-cmp-empty"]') && card.querySelector('label[for="simcmp"]')),
        };
      });
      for (const l of m.labels) expect(l.exists, `${s.name} ${theme} label[for=${l.id}]`).toBe(true);
      expect(Math.max(...m.labels.map((l) => l.top)) - Math.min(...m.labels.map((l) => l.top)), `${s.name} ${theme} label top`).toBeLessThanOrEqual(1);
      expect(Math.max(...m.labels.map((l) => l.base)) - Math.min(...m.labels.map((l) => l.base)), `${s.name} ${theme} label base`).toBeLessThanOrEqual(1);
      for (const st of m.styles) {
        expect(Math.abs(st.h - 44), `${s.name} ${theme} ${st.id} h`).toBeLessThanOrEqual(1);
        expect(Math.abs(st.w - st.parentW), `${s.name} ${theme} ${st.id} fill`).toBeLessThanOrEqual(1);
        expect(st.br, `${s.name} ${theme} ${st.id} br`).toBe('8px');
        expect(st.fs, `${s.name} ${theme} ${st.id} fs`).toBe('13px');
        expect(st.bg, `${s.name} ${theme} ${st.id} bg`).toBe(m.styles[0]!.bg);
        expect(st.bc, `${s.name} ${theme} ${st.id} bc`).toBe(m.styles[0]!.bc);
        expect(st.bw, `${s.name} ${theme} ${st.id} bw`).toBe(m.styles[0]!.bw);
      }
      expect(Math.abs(m.detailH - 44), `${s.name} ${theme} detail h`).toBeLessThanOrEqual(1);
      expect(m.innerGap, `${s.name} ${theme} group inner < outer`).toBeLessThan(m.outerGap);
      expect(m.togglesBelowRow1, `${s.name} ${theme} toggles below row1`).toBe(true);
      expect(m.danglingCmpLabel, `${s.name} ${theme} no dangling cmp label`).toBe(false);
      await expectNoHorizontalOverflow(page, `${s.name}@1280-${theme}`);
    }
  }

  // Tier & form toggle keeps main row position and updates detail link target to dismounted unit 1253
  await openRoute(page, '/simulator?u=1227&civ=Bulgarians&age=4&techs=', '#simwork .simw-config', { viewport: { width: 1280, height: 900 } });
  const row1TopBefore = await page.locator('#simwork .simw-config-row1').evaluate((el) => el.getBoundingClientRect().top);
  await page.getByRole('radiogroup', { name: '单位形态', exact: true }).getByRole('radio', { name: '下马步兵' }).click();
  await expect(page.locator('#simwork .simw-detail-btn')).toHaveAttribute('href', /\/unit\/1253/);
  const row1TopAfter = await page.locator('#simwork .simw-config-row1').evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(row1TopAfter - row1TopBefore)).toBeLessThanOrEqual(1);
  await measureOrderedCostBaseline(page, '[data-t="sim-form-cost-note"]', 'simulator dismount form note');

  // 901px boundary: 9-char unit name + fixedPopover civ/cmp dialogs strictly inside viewport
  for (const theme of ['light', 'dark'] as const) {
    await openRoute(page, '/simulator?u=2584&civ=Tupi&age=4&techs=', '#simwork .simw-config', { viewport: { width: 901, height: 844 }, theme });
    await expectNoHorizontalOverflow(page, `2584@901-${theme}`);
    const nineChar = await page.locator('#simunit .cp-name').evaluate((el) => ({ scrollW: el.scrollWidth, clientW: el.clientWidth }));
    expect(nineChar.scrollW, `9-char @901-${theme} no truncation`).toBeLessThanOrEqual(nineChar.clientW + 1);
    await expect(page.locator('[data-t="simw-cmp-empty"]')).toBeVisible();
    await expect(page.locator('label[for="simcmp"]')).toHaveCount(0);

    await openRoute(page, '/simulator?u=38&civ=Franks&age=4&techs=', '#simwork .simw-config', { viewport: { width: 901, height: 844 }, theme });
    for (const id of ['simciv', 'simcmp'] as const) {
      await page.locator(`#${id}`).focus();
      await page.keyboard.press('Enter');
      const dlg = page.getByRole('dialog');
      await expect(dlg).toBeVisible();
      const box = await dlg.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, vw: window.innerWidth };
      });
      expect(box.left, `${id}@901-${theme} left`).toBeGreaterThanOrEqual(0);
      expect(box.right, `${id}@901-${theme} right`).toBeLessThanOrEqual(box.vw);
      await page.keyboard.press('Escape');
      await expect(page.locator(`#${id}`)).toBeFocused();
    }
  }

  // Narrow 390 & 360: aligned 2-row columns, >=44 hit targets, dual toggles
  for (const theme of ['light', 'dark'] as const) {
    for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
      await openRoute(page, '/simulator?u=1227&civ=Bulgarians&age=4&techs=', '#simwork .simw-config', { viewport: vp, theme });
      const narrow = await page.evaluate(() => {
        const u = document.querySelector<HTMLElement>('#simunit')!.getBoundingClientRect();
        const d = document.querySelector<HTMLElement>('.simw-detail-btn')!.getBoundingClientRect();
        const c = document.querySelector<HTMLElement>('#simciv')!.getBoundingClientRect();
        const a = document.querySelector<HTMLElement>('#simage')!.getBoundingClientRect();
        const small = [...document.querySelectorAll<HTMLElement>('#simwork .simw-config button, #simwork .simw-config a')]
          .map((el) => ({ t: el.textContent?.trim() ?? '', r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5))
          .map(({ t, r }) => `${t}:${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        return {
          leftDiff: Math.abs(u.left - c.left),
          widthDiff: Math.abs(u.width - c.width),
          rightColLeftDiff: Math.abs(d.left - a.left),
          rightColRightDiff: Math.abs(d.right - a.right),
          row1Gap: d.left - u.right,
          row2Gap: a.left - c.right,
          small,
        };
      });
      expect(narrow.leftDiff, `@${vp.width}-${theme} left`).toBeLessThanOrEqual(1);
      expect(narrow.widthDiff, `@${vp.width}-${theme} left w`).toBeLessThanOrEqual(1);
      expect(narrow.rightColLeftDiff, `@${vp.width}-${theme} right x`).toBeLessThanOrEqual(1);
      expect(narrow.rightColRightDiff, `@${vp.width}-${theme} right edge`).toBeLessThanOrEqual(1);
      expect(Math.abs(narrow.row1Gap - 8), `@${vp.width}-${theme} row1 gap`).toBeLessThanOrEqual(1);
      expect(Math.abs(narrow.row2Gap - 8), `@${vp.width}-${theme} row2 gap`).toBeLessThanOrEqual(1);
      expect(narrow.small, `@${vp.width}-${theme} >=44 hit targets`).toEqual([]);
      await expectNoHorizontalOverflow(page, `sim-narrow@${vp.width}-${theme}`);
    }
  }

  // 360px keyboard horizontal scroll on comparison table
  await openRoute(page, '/simulator?u=38&civ=Franks&age=4&techs=39,67,68,75,80,81,82&cmp=Britons', '.sim-table-scroll', {
    viewport: { width: 360, height: 800 },
    theme: 'dark',
  });
  const scrollBox = page.locator('#simwork .sim-table-scroll.simw-table-scroll');
  await expect(scrollBox).toHaveAttribute('tabindex', '0');
  await expect(scrollBox).toHaveAttribute('role', 'region');
  await expect(scrollBox).toHaveAttribute('aria-label', '属性对比表');
  await scrollBox.focus();
  const scrollDims = await scrollBox.evaluate((el) => ({ scrollW: el.scrollWidth, clientW: el.clientWidth }));
  if (scrollDims.scrollW > scrollDims.clientW) {
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => scrollBox.evaluate((el) => el.scrollLeft), { message: 'table scrollLeft after ArrowRight' }).toBeGreaterThan(0);
  }
  await expectNoHorizontalOverflow(page, 'sim-cmp-table@360-dark');

  // 360 / 390 / 1280 light & dark Axe + overflow
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const vp of [{ width: 360, height: 800 }, { width: 390, height: 844 }, { width: 1280, height: 900 }]) {
      await page.setViewportSize(vp);
      await expectNoHorizontalOverflow(page, `simwork@${vp.width}-${theme}`);
      await expectAxeClean(page, { include: '#simwork .simw-config', tags: AXE_TAGS, label: `simw-config axe ${vp.width}-${theme}` });
    }
  }
}

export async function assertAllStatIconConsumersAndCostBaseline(page: Page) {
  await openRoute(page, '/simulator?u=38&civ=Franks&age=4&techs=', '#simwork .simtab', { viewport: { width: 1280, height: 900 } });
  await measureTableStatIcons(page, '#simwork .simtab', 'simulator knight');
  await expect(page.locator('#sim-row-los')).toContainText('4');
  await expect(page.locator('#sim-row-acc')).toContainText('100%');
  await measureOrderedCostBaseline(page, '[data-t="sim-effective-cost"]', 'simulator knight plain cost');

  await openRoute(page, '/simulator?u=38&civ=Sicilians&age=4&techs=', '#sim-row-bdr');
  await measureTableStatIcons(page, '#simwork .simtab', 'simulator sicilians bdr');
  await openRoute(page, '/simulator?u=1234&civ=Lithuanians&age=4&techs=', '#sim-row-ignore-armor');
  await measureTableStatIcons(page, '#simwork .simtab', 'simulator lithuanians ignore-armor');
  await openRoute(page, '/simulator?u=125&civ=Franks&age=4&techs=', '#sim-row-dps');
  await measureTableStatIcons(page, '#simwork .simtab', 'simulator monk dps');
  await expect(page.locator('#sim-row-dps')).toContainText('不适用');

  await openRoute(page, '/simulator?u=38&civ=Berbers&age=4&techs=', '[data-t="sim-effective-cost"]');
  const discountStyle = await page.evaluate(() => ({
    mainFs: getComputedStyle(document.querySelector<HTMLElement>('.sim-eff-main')!).fontSize,
    baseDeco: getComputedStyle(document.querySelector<HTMLElement>('.sim-eff-base s .res')!).textDecorationLine,
  }));
  expect(discountStyle.mainFs).toBe('20px');
  expect(discountStyle.baseDeco).toContain('line-through');

  for (const path of ['/simulator?u=38&civ=Franks&age=4&techs=', '/simulator?u=38&civ=Sicilians&age=4&techs=', '/simulator?u=1234&civ=Lithuanians&age=4&techs=']) {
    await openRoute(page, path, '#simwork .simtab');
    await measureTableStatIcons(page, '#simwork .simtab', `simulator ${path}`);
  }
  for (const path of ['/building/101?tab=sim&civ=Franks', '/building/82?tab=sim&civ=Franks']) {
    await openRoute(page, path, '#sim .simtab');
    await measureTableStatIcons(page, '#sim .simtab', `building sim ${path}`);
  }
  await openRoute(page, '/building/82?tab=sim&civ=Jurchens', '#sim .simp-presets');
  await page.locator('#sim .simp-presets').getByRole('button', { name: '帝王满科技', exact: true }).click();
  await expect(page.locator('#sim [data-t="sim-regen"]')).toBeVisible();
  await expect(page.locator('#sim [data-t="sim-regen"] img.si')).toHaveAttribute('src', /stats\/regen\.webp/);
  await measureTableStatIcons(page, '#sim .simtab', 'building sim jurchens castle regen');

  for (const q of ['/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', '/duel?a=1103.Britons.2..&b=125.Franks.4.f&m=1']) {
    await openRoute(page, q, '#duel-compare-edit-a');
    if ((await page.locator('#duel-compare-edit-a').getAttribute('aria-expanded')) === 'false') {
      await page.locator('#duel-compare-edit-a').click();
    }
    await expect(page.locator('#duel .duel-stats').first()).toBeVisible();
    const duelCheck = await page.evaluate(() => {
      const issues: string[] = [];
      for (const dt of document.querySelectorAll<HTMLElement>('#duel .duel-stats dt')) {
        const text = (dt.textContent ?? '').trim();
        if (dt.querySelector('span.si')) issues.push(`${text}: empty span.si`);
        const icon = dt.querySelector<HTMLElement>('img.si, svg.si.si-line');
        if (!icon) {
          issues.push(`${text}: missing icon`);
          continue;
        }
        const ir = icon.getBoundingClientRect();
        if (Math.abs(ir.width - 14) > 1) issues.push(`${text}: width ${ir.width.toFixed(2)}`);
        const textNode = [...dt.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
        if (textNode) {
          const range = document.createRange();
          const idx = (textNode.textContent ?? '').search(/\S/);
          range.setStart(textNode, Math.max(0, idx));
          range.setEnd(textNode, Math.max(0, idx) + 1);
          const off = range.getBoundingClientRect().left - ir.left;
          if (Math.abs(off - 18) > 1.5) issues.push(`${text}: offset ${off.toFixed(2)}`);
        }
      }
      return issues;
    });
    expect(duelCheck, `duel stats ${q}`).toEqual([]);
  }
  await openRoute(page, '/duel?a=38.Sicilians.4.f&b=359.Japanese.4.f&m=1', '#duel-compare-edit-a');
  if ((await page.locator('#duel-compare-edit-a').getAttribute('aria-expanded')) === 'false') {
    await page.locator('#duel-compare-edit-a').click();
  }
  await page.locator('#duel-a .duel-tech > summary').click();
  await measureTableStatIcons(page, '#duel-a .simtab', 'duel-a expanded simtab');

  for (const path of ['/civ/Britons/bonus/2', '/civ/Khmer/bonus/2', '/civ/Romans/bonus/team']) {
    await openRoute(page, path, '.bextab');
    const bonusIssues = await page.evaluate(async () => {
      const imgs = [...document.querySelectorAll<HTMLImageElement>('.bextab td img.si')];
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((res) => {
                img.addEventListener('load', () => res(), { once: true });
                img.addEventListener('error', () => res(), { once: true });
                setTimeout(res, 2000);
              }),
        ),
      );
      const issues: string[] = [];
      for (const td of document.querySelectorAll<HTMLElement>('.bextab td')) {
        if (td.querySelector('span.si')) issues.push(`empty span.si: ${td.textContent?.trim()}`);
        const svg = td.querySelector('svg.si.si-line');
        if (svg && svg.children.length === 0) issues.push(`empty svg: ${td.textContent?.trim()}`);
        const img = td.querySelector<HTMLImageElement>('img.si');
        if (img && (!img.complete || img.naturalWidth === 0)) issues.push(`broken img: ${td.textContent?.trim()}`);
      }
      return issues;
    });
    expect(bonusIssues, `bonus ${path}`).toEqual([]);
  }
}
