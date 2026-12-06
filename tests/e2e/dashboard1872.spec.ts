import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const FORBIDDEN_TRAP_MINUTES = `${95}.${6}`;
const errors = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (error) => list.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') list.push(`console.error: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) list.push(`http ${response.status()}: ${response.url()}`);
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function openTab(page: Page, route: string, viewport = { width: 1280, height: 900 }, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize(viewport);
  await page.goto(`./#${route}`, { waitUntil: 'networkidle' });
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.getByRole('heading', { level: 1, name: '1v1 数据看板' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function nowrapViolations(page: Page, selector = '#dashboard'): Promise<string[]> {
  return page.locator(selector).evaluate((root) => {
    const bad: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('.nw')) {
      const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (!rects.length) continue;
      const tops = new Set(rects.map((r) => Math.round(r.top)));
      if (tops.size > 1) bad.push(`${el.tagName}.${el.className}:${el.textContent?.trim().slice(0, 32) ?? ''}:tops=${tops.size}`);
    }
    return bad.slice(0, 10);
  });
}

test('issue 1872 economy: 05 passive gold & 3-relic map, #/production jump, 06 200-pop & hybrid map', async ({ page }) => {
  await openTab(page, '/dashboard?tab=economy');
  const relic = page.locator('#dash-econ-relic');
  await expect(relic).toContainText('非金矿产金与圣物杠杆');
  await expect(relic).toContainText('54 个文明');
  await expect(relic).toContainText('3.00 金/人口/分');
  await expect(relic).toContainText('2.46 金/船/分');
  await expect(relic).toContainText('约 2.21 金/人口/分');
  await expect(relic).toContainText('1 座兵营');
  await expect(relic).toContainText('6 名伐木工');

  const popHybrid = page.locator('#dash-econ-pop-hybrid');
  await expect(popHybrid).toContainText('200 人口空间效率与混合图食物木耗');
  await expect(popHybrid).toContainText('孟加拉');
  await expect(popHybrid).toContainText('34.29');
  await popHybrid.getByRole('button', { name: '农田', exact: true }).click();
  await expect(popHybrid).toContainText('高棉');
  await expect(popHybrid).toContainText('30.21');
  await popHybrid.getByRole('button', { name: /展开全部 56 国/ }).click();
  await expect(popHybrid.getByRole('button', { name: '收起并列组' })).toBeVisible();
  await expect(popHybrid).toContainText('31.30 木/千食');
  await expect(popHybrid).toContainText('1/5.11');
  await expect(popHybrid).toContainText('1/3.49');
  await expect(popHybrid).toContainText('86.6 分钟');
  await expect(popHybrid).toContainText('91.1 分钟');
  expect(await popHybrid.innerText()).not.toContain(FORBIDDEN_TRAP_MINUTES);

  // 点击瓦兰吉联合供给复算直链，落地 #/production 无报错且实显 41 渔船与 +0.16 金余量
  const jointBtn = relic.locator('[data-three-relic-id="varangians-hersir-joint"] a');
  await jointBtn.click();
  await expect(page).toHaveURL(/#\/production\?.*civ=Varangians.*relics=3.*ships=41/);
  await expect(page.locator('.prod-errors')).toHaveCount(0);
  await expect(page.locator('main')).toContainText('41');
  await expect(page.locator('main')).toContainText('0.16');
});

test('issue 1872 windows & nogold: eco cliff span switch, dual compare links & nogold age boundary', async ({ page }) => {
  await openTab(page, '/dashboard');
  const cliff = page.locator('#dash-windows-eco-cliff');
  await expect(cliff).toBeVisible();
  await expect(cliff).toContainText('亚美尼亚');
  await expect(cliff).toContainText('−2.5');
  await expect(cliff).toContainText('阿兹特克');
  await expect(cliff).toContainText('蒙古');
  await expect(cliff.locator('[data-eco-cliff-civ="Armenians"] a').first()).toHaveAttribute('href', /compare\?a=Armenians&age=3#compare-eval/);
  await expect(cliff.locator('[data-eco-cliff-civ="Armenians"] a').nth(1)).toHaveAttribute('href', /compare\?a=Armenians#compare-eval/);

  await cliff.getByRole('button', { name: '封建至帝王', exact: true }).click();
  await expect(cliff).toContainText('凯尔特');
  await expect(cliff.locator('[data-eco-cliff-civ="Celts"] a').first()).toHaveAttribute('href', /compare\?a=Celts&age=2#compare-eval/);

  await cliff.getByRole('button', { name: /展开全部 56 国/ }).click();
  await expect(cliff.getByRole('button', { name: /收起至 Top 5/ })).toBeVisible();

  await openTab(page, '/dashboard?tab=nogold');
  const ngEco = page.locator('#dash-nogold-eco');
  await expect(ngEco).toBeVisible();
  await expect(ngEco.getByTestId('nogold-eco-gains')).toContainText('越南');
  await expect(ngEco.getByTestId('nogold-eco-gains')).toContainText('+2.7');
  await expect(ngEco.getByTestId('nogold-eco-drops')).toContainText('波希米亚');
  await expect(ngEco.getByTestId('nogold-eco-drops')).toContainText('−4.8');

  // 切顶部城堡，验证左栏仅 2 国正增幅 + 诚实边界说明
  await page.locator('#dash-scissors [aria-label="时代"] button', { hasText: '城堡' }).click();
  const castleGains = ngEco.getByTestId('nogold-eco-gains');
  await expect(castleGains).toContainText('仅 2 国正增幅');
  await expect(castleGains.locator('li')).toHaveCount(2);
  await expect(castleGains).toContainText('萨拉森');
  await expect(castleGains).toContainText('勃艮第');
  await expect(castleGains).toContainText('不把负值强塞进逆转榜');

  await ngEco.getByRole('button', { name: /展开全部 56 国\s*经济轴变化/ }).click();
  await expect(ngEco.getByTestId('nogold-eco-all-table')).toBeVisible();
  await expect(ngEco.getByRole('button', { name: /收起至 Top 5/ })).toBeVisible();
});

test('issue 1872 combat: 14 cards, Persian Parthian before/after PK hits 17 vs 28 & 2C class 39 / traction treb', async ({ page }) => {
  await openTab(page, '/dashboard?tab=combat');
  const bp = page.locator('#dash-combat-breakpoints');
  await expect(bp).toContainText('显示 14 / 14 张对比卡');
  const persian = bp.locator('[data-breakpoint-id="persians-castle-parthian-ca"]');
  await expect(persian).toContainText('14 箭');
  await expect(persian).toContainText('24 箭');
  await expect(persian).toContainText('17 次');
  await expect(persian).toContainText('28 次');
  await expect(persian.locator('.combat-acc-align')).toContainText('攻击方命中率 85%');

  const mech = page.locator('#dash-combat-special');
  await expect(mech.locator('[data-mechanism-id="royal-heirs-class39"]')).toContainText('12 个单位');
  await expect(mech.locator('[data-mechanism-id="traction-treb-ram-armor"]')).toContainText('6.52×');
  await expect(mech.locator('[data-mechanism-id="traction-treb-ram-armor"]')).toContainText('5 伤 / 23 击');
  await expect(mech.locator('[data-mechanism-id="traction-treb-ram-armor"]')).toContainText('1 伤 / 150 击');

  const beforeHref = await persian.getByRole('link', { name: '变化前 PK 1v1' }).getAttribute('href');
  const afterHref = await persian.getByRole('link', { name: '变化后 PK 1v1' }).getAttribute('href');
  expect(beforeHref).toBeTruthy();
  expect(afterHref).toBeTruthy();

  await page.goto(`./#${beforeHref!.replace(/^#/, '')}`, { waitUntil: 'networkidle' });
  await expect(page.locator('#duel')).toContainText('击杀所需次数');
  const beforeRow = page.locator('#duel tr', { hasText: '击杀所需次数' }).first();
  await expect(beforeRow.locator('td').nth(1)).toHaveText('17');

  await page.goto(`./#${afterHref!.replace(/^#/, '')}`, { waitUntil: 'networkidle' });
  const afterRow = page.locator('#duel tr', { hasText: '击杀所需次数' }).first();
  await expect(afterRow.locator('td').nth(1)).toHaveText('28');
});

test('issue 1872 responsive 360/390/1280 & light/dark: zero overflow and single-line .nw tokens', async ({ page }) => {
  test.setTimeout(180000);
  const routes = ['/dashboard', '/dashboard?tab=nogold', '/dashboard?tab=economy', '/dashboard?tab=combat'] as const;
  const viewports = [
    { width: 360, height: 760 },
    { width: 390, height: 844 },
    { width: 1280, height: 900 },
  ] as const;

  for (const viewport of viewports) {
    for (const route of routes) {
      for (const theme of ['light', 'dark'] as const) {
        await openTab(page, route, viewport, theme);
        await page.waitForTimeout(350);
        const label = `${theme} ${viewport.width} ${route}`;
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label).toBe(true);
        expect(await nowrapViolations(page), label).toEqual([]);
      }
    }
  }
});

test('issue 1896 economy: heading/button flex gap isolation, 44px touch targets & feitoria /座/分 units', async ({ page }) => {
  test.setTimeout(180000);
  const viewports = [
    { width: 1280, height: 900 },
    { width: 768, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 760 },
  ] as const;

  for (const viewport of viewports) {
    for (const theme of ['light', 'dark'] as const) {
      await openTab(page, '/dashboard?tab=economy', viewport, theme);
      const label = `${theme} ${viewport.width}`;
      const relic = page.locator('#dash-econ-relic');
      await expect(relic).toContainText('常规圣物与特殊文明（占 0 人口）');

      const headingCheck = await page.evaluate(() => {
        const charRect = (node: Text, offset: number) => {
          const r = document.createRange();
          r.setStart(node, offset);
          r.setEnd(node, offset + 1);
          return r.getBoundingClientRect();
        };
        const targets = [
          { sel: '#dash-econ-relic .econ-relic-grid .econ-card:first-child h3', text: '常规圣物与特殊文明（占 0 人口）', expectIcon: false, checkParenNum: false },
          { sel: '#dash-econ-passive-gold .econ-subhead h3', text: '按经济人口持续产金榜（1v1 可再生源）', expectIcon: true, checkParenNum: true },
          { sel: '#dash-econ-three-relics .econ-subhead h3', text: '3 件圣物（90 金/分）单建筑产线收支映射', expectIcon: true, checkParenNum: true },
          { sel: '#dash-econ-pop-hybrid .econ-pop-grid .econ-card:first-child h3', text: '村民每经济人口采集榜（56 国）', expectIcon: true, checkParenNum: true },
        ];
        return targets.map((t) => {
          const h3 = document.querySelector<HTMLElement>(t.sel);
          if (!h3) return { sel: t.sel, missing: true };
          const children = [...h3.children];
          const textEl = h3.querySelector<HTMLElement>(':scope > .econ-heading-text');
          const iconGap = t.expectIcon && children.length === 2
            ? children[1]!.getBoundingClientRect().left - children[0]!.getBoundingClientRect().right
            : null;
          let parenNumGap: number | null = null;
          if (t.checkParenNum && textEl) {
            const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
            let node = walker.nextNode() as Text | null;
            while (node) {
              const idx = (node.textContent ?? '').lastIndexOf('（');
              if (idx >= 0 && idx === (node.textContent ?? '').length - 1 && node.nextSibling instanceof HTMLElement && node.nextSibling.classList.contains('num')) {
                const pRect = charRect(node, idx);
                const nRect = node.nextSibling.getBoundingClientRect();
                if (Math.abs(pRect.top - nRect.top) <= 6) parenNumGap = nRect.left - pRect.right;
                break;
              }
              node = walker.nextNode() as Text | null;
            }
          }
          return {
            sel: t.sel,
            missing: false,
            text: (h3.textContent ?? '').trim(),
            expectedText: t.text,
            childCount: children.length,
            hasTextSpan: Boolean(textEl),
            iconGap,
            parenNumGap,
          };
        });
      });

      for (const item of headingCheck) {
        expect(item.missing, `${label} ${item.sel}`).toBe(false);
        expect(item.text, `${label} ${item.sel}`).toBe(item.expectedText);
        expect(item.hasTextSpan, `${label} ${item.sel}`).toBe(true);
        expect(item.childCount, `${label} ${item.sel}`).toBe(item.iconGap === null ? 1 : 2);
        if (item.iconGap !== null) expect(Math.abs(item.iconGap - 8), `${label} ${item.sel} iconGap=${item.iconGap}`).toBeLessThanOrEqual(1);
        if (item.parenNumGap !== null) expect(item.parenNumGap, `${label} ${item.sel} parenNumGap=${item.parenNumGap}`).toBeLessThanOrEqual(1);
      }

      // 06 展开全部 56 国与 03 骑士榜展开全部 41 文明
      const expandCheck = await page.evaluate(() => {
        const inspect = (btn: HTMLElement | null) => {
          if (!btn) return null;
          const children = [...btn.children];
          return {
            text: (btn.textContent ?? '').trim(),
            height: btn.getBoundingClientRect().height,
            childCount: children.length,
            isLabel: children.length === 1 && children[0]!.classList.contains('econ-btn-label'),
          };
        };
        const popBtn = document.querySelector<HTMLElement>('#dash-econ-pop-hybrid .econ-expand');
        const knightBtn = [...document.querySelectorAll<HTMLElement>('#dash-econ-production .econ-expand')].find((b) => (b.textContent ?? '').includes('41 文明')) ?? null;
        return { pop: inspect(popBtn), knight: inspect(knightBtn) };
      });
      for (const [name, info] of Object.entries(expandCheck)) {
        expect(info, `${label} ${name}`).not.toBeNull();
        expect(info!.height, `${label} ${name} height`).toBeGreaterThanOrEqual(44);
        expect(info!.childCount, `${label} ${name} childCount`).toBe(1);
        expect(info!.isLabel, `${label} ${name} isLabel`).toBe(true);
      }

      // 05 罗马「复算（1 座）」按钮 >= 44px 且左右括号紧贴 1 座
      const romanBtn = await page.evaluate(() => {
        const btn = document.querySelector<HTMLElement>('[data-three-relic-id="romans-scorpion"] .econ-row-btn');
        if (!btn) return null;
        const labelEl = btn.querySelector<HTMLElement>(':scope > .econ-btn-label');
        const numEl = labelEl?.querySelector<HTMLElement>('.num.nw');
        if (!labelEl || !numEl) return { height: btn.getBoundingClientRect().height, missingLabel: true };
        const leftNode = numEl.previousSibling as Text | null;
        const rightNode = numEl.nextSibling as Text | null;
        const charRect = (node: Text, offset: number) => {
          const r = document.createRange();
          r.setStart(node, offset);
          r.setEnd(node, offset + 1);
          return r.getBoundingClientRect();
        };
        const nRect = numEl.getBoundingClientRect();
        const lText = leftNode?.textContent ?? '';
        const lRect = leftNode && lText.endsWith('（') ? charRect(leftNode, lText.length - 1) : null;
        const rText = rightNode?.textContent ?? '';
        const rRect = rightNode && rText.startsWith('）') ? charRect(rightNode, 0) : null;
        return {
          height: btn.getBoundingClientRect().height,
          missingLabel: false,
          text: (btn.textContent ?? '').trim(),
          leftGap: lRect ? nRect.left - lRect.right : 99,
          rightGap: rRect ? rRect.left - nRect.right : 99,
        };
      });
      expect(romanBtn, `${label} romanBtn`).not.toBeNull();
      expect(romanBtn!.missingLabel, `${label} romanBtn label`).toBe(false);
      expect(romanBtn!.height, `${label} romanBtn height`).toBeGreaterThanOrEqual(44);
      expect(romanBtn!.text, `${label} romanBtn text`).toBe('复算（1 座）');
      expect(romanBtn!.leftGap, `${label} romanBtn leftGap`).toBeLessThanOrEqual(1);
      expect(romanBtn!.rightGap, `${label} romanBtn rightGap`).toBeLessThanOrEqual(1);

      // 葡萄牙大商站 3 组 /座/分 完整单行 .num.nw
      const feit = await page.evaluate(() => {
        const note = document.querySelector<HTMLElement>('[data-passive-gold-key="feitoria"] .econ-passive-note');
        if (!note) return null;
        const spans = [...note.querySelectorAll<HTMLElement>('.num.nw')];
        return {
          text: (note.textContent ?? '').trim(),
          tokens: spans.map((s) => (s.textContent ?? '').trim()),
          multiLine: spans.filter((s) => new Set([...s.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top))).size > 1).length,
        };
      });
      expect(feit, `${label} feitoria`).not.toBeNull();
      expect(feit!.text, `${label} feitoria note`).toBe('同时自动产出 96 食/座/分、42 木/座/分与 18 石/座/分，无需采点或往返路程。');
      expect(feit!.tokens, `${label} feitoria tokens`).toEqual(['96 食/座/分', '42 木/座/分', '18 石/座/分']);
      expect(feit!.multiLine, `${label} feitoria single-line`).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label).toBe(true);
      expect(await nowrapViolations(page), label).toEqual([]);
    }
  }
});

test('issue 1896 windows: 56-civ diverging 3-state bars (1280/768 light/dark) & mobile compact cards (390/360)', async ({ page }) => {
  test.setTimeout(180000);
  const spans = [
    {
      label: '城堡至帝王',
      zeros: ['Mapuche', 'Burgundians'],
      zeroCount: 8,
      negSmall: 'Bohemians',
      posSmall: 'Cumans',
      chain: ['Italians', 'Portuguese', 'Byzantines'] as const,
    },
    {
      label: '封建至帝王',
      zeros: ['Burgundians', 'Saxons'],
      zeroCount: 4,
      negSmall: 'Lithuanians',
      posSmall: 'Persians',
      chain: ['Dravidians', 'Goths', 'Byzantines'] as const,
    },
  ] as const;

  for (const viewport of [{ width: 1280, height: 900 }, { width: 768, height: 900 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openTab(page, '/dashboard', viewport, theme);
      const cliff = page.locator('#dash-windows-eco-cliff');
      await expect(cliff).toBeVisible();

      for (const spec of spans) {
        const ctxLabel = `${theme} ${viewport.width} ${spec.label}`;
        await cliff.getByRole('button', { name: spec.label, exact: true }).click();
        await cliff.getByRole('button', { name: /展开全部 56 国/ }).click();
        await expect(cliff.locator('tbody tr[data-eco-cliff-civ]')).toHaveCount(56);

        const metrics = await cliff.evaluate((root) => {
          const rows: Record<
            string,
            {
              deltaText: string;
              isFlat: boolean;
              fillCount: number;
              fillKind: 'good' | 'bad' | null;
              trackLeft: number;
              trackRight: number;
              trackCenter: number;
              zeroWidth: number;
              zeroHeight: number;
              zeroCenter: number;
              fillLeft: number;
              fillRight: number;
              fillWidth: number;
            }
          > = {};
          for (const tr of root.querySelectorAll<HTMLElement>('tbody tr[data-eco-cliff-civ]')) {
            const civ = tr.dataset.ecoCliffCiv!;
            const track = tr.querySelector<HTMLElement>('.win-diverging-track')!;
            const zero = track.querySelector<HTMLElement>('.win-bar-zero')!;
            const fills = [...track.querySelectorAll<HTMLElement>('.dash-bar-fill')];
            const tRect = track.getBoundingClientRect();
            const zRect = zero.getBoundingClientRect();
            const fRect = fills[0]?.getBoundingClientRect();
            rows[civ] = {
              deltaText: (tr.querySelector('.win-eco-delta > .num')?.textContent ?? '').trim(),
              isFlat: track.classList.contains('is-flat'),
              fillCount: fills.length,
              fillKind: fills[0]?.classList.contains('win-bar-fill-good') ? 'good' : fills[0]?.classList.contains('win-bar-fill-bad') ? 'bad' : null,
              trackLeft: tRect.left,
              trackRight: tRect.right,
              trackCenter: (tRect.left + tRect.right) / 2,
              zeroWidth: zRect.width,
              zeroHeight: zRect.height,
              zeroCenter: (zRect.left + zRect.right) / 2,
              fillLeft: fRect?.left ?? 0,
              fillRight: fRect?.right ?? 0,
              fillWidth: fRect?.width ?? 0,
            };
          }
          return rows;
        });

        const zeroRows = Object.values(metrics).filter((m) => m.deltaText === '0.0');
        expect(zeroRows, `${ctxLabel} zero count`).toHaveLength(spec.zeroCount);
        for (const zCiv of spec.zeros) {
          const m = metrics[zCiv]!;
          expect(m.isFlat, `${ctxLabel} ${zCiv} isFlat`).toBe(true);
          expect(m.fillCount, `${ctxLabel} ${zCiv} fillCount`).toBe(0);
          expect(m.zeroWidth, `${ctxLabel} ${zCiv} zeroWidth`).toBeGreaterThanOrEqual(2.5);
          expect(m.zeroHeight, `${ctxLabel} ${zCiv} zeroHeight`).toBeGreaterThanOrEqual(8);
          expect(Math.abs(m.zeroCenter - m.trackCenter), `${ctxLabel} ${zCiv} zeroCenter`).toBeLessThanOrEqual(1.5);
        }

        const neg = metrics[spec.negSmall]!;
        expect(neg.fillKind, `${ctxLabel} ${spec.negSmall}`).toBe('bad');
        expect(neg.fillWidth, `${ctxLabel} ${spec.negSmall} width`).toBeGreaterThanOrEqual(4);
        expect(neg.fillRight, `${ctxLabel} ${spec.negSmall} left of axis`).toBeLessThanOrEqual(neg.trackCenter + 1);

        const pos = metrics[spec.posSmall]!;
        expect(pos.fillKind, `${ctxLabel} ${spec.posSmall}`).toBe('good');
        expect(pos.fillWidth, `${ctxLabel} ${spec.posSmall} width`).toBeGreaterThanOrEqual(4);
        expect(pos.fillLeft, `${ctxLabel} ${spec.posSmall} right of axis`).toBeGreaterThanOrEqual(pos.trackCenter - 1);

        const [c1, c2, c3] = spec.chain.map((en) => metrics[en]!);
        expect(c1!.fillWidth, `${ctxLabel} ${spec.chain[0]} < ${spec.chain[1]}`).toBeLessThan(c2!.fillWidth);
        expect(c2!.fillWidth, `${ctxLabel} ${spec.chain[1]} < ${spec.chain[2]}`).toBeLessThan(c3!.fillWidth);
        expect(c3!.fillRight, `${ctxLabel} ${spec.chain[2]} within track`).toBeLessThanOrEqual(c3!.trackRight + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), ctxLabel).toBe(true);

        if ((viewport.width === 1280 && theme === 'light' && spec.label === '城堡至帝王') || (viewport.width === 768 && theme === 'dark' && spec.label === '封建至帝王')) {
          const axe = await new AxeBuilder({ page }).include('#dash-windows-eco-cliff').withTags(['wcag2a', 'wcag2aa']).analyze();
          expect(axe.violations, `${ctxLabel} axe`).toEqual([]);
        }
      }
    }
  }

  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 760 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openTab(page, '/dashboard', viewport, theme);
      const cliff = page.locator('#dash-windows-eco-cliff');
      await expect(cliff.locator('.dash-mobile-list')).toBeVisible();
      await expect(cliff.locator('.dash-mobile-list .dash-bar-track')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme} ${viewport.width}`).toBe(true);
    }
  }
});
