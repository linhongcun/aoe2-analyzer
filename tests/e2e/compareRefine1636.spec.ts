import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const fontsReady = (page: Page) => page.evaluate(() => document.fonts.ready);

function parseRgb(color: string): [number, number, number] {
  const match = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/);
  if (!match) throw new Error(`Unsupported computed color: ${color}`);
  if (match[4] !== undefined && Number(match[4]) < 1) throw new Error(`Expected opaque color, got: ${color}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(parseRgb(fg));
  const l2 = relativeLuminance(parseRgb(bg));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

async function mockClipboard(page: Page, mode: 'success' | 'reject') {
  await page.evaluate((nextMode) => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          if (nextMode === 'reject') throw new DOMException('clipboard rejected', 'NotAllowedError');
        },
      },
    });
  }, mode);
}

test.describe('Issue 1636 文明对比手机首屏压缩、团战三段条与免责去重', () => {
  test('手机首屏（360×760 与 390×844）资料对照完整露出，桌面端保留类型与互换文字', async ({ page }) => {
    for (const route of ['./#/compare?a=Franks&b=Britons', './#/compare?a=Ethiopians&b=Hindustanis'] as const) {
      await page.setViewportSize({ width: 360, height: 760 });
      await page.goto(route);
      await expect(page.locator('#compare-facts tbody tr')).toHaveCount(5);
      await fontsReady(page);

      const lede = page.locator('#compare .lhead .note');
      const ledeBox = (await lede.boundingBox())!;
      expect(ledeBox.height, `${route} 导语高度`).toBeLessThanOrEqual(48);

      const wrappedUnits = await lede.locator('.num.nw').evaluateAll((nodes) =>
        nodes.map((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const tops = [...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top));
          return { text: node.textContent, lines: new Set(tops).size };
        }),
      );
      expect(wrappedUnits).toEqual([
        { text: '7 维', lines: 1 },
        { text: '6 维', lines: 1 },
      ]);

      const rows = page.locator('#compare-facts tbody tr');
      const headBox = (await rows.nth(0).boundingBox())!;
      const uuBox = (await rows.nth(1).boundingBox())!;
      expect(headBox.y + headBox.height, `${route} 360 表头入首屏`).toBeLessThanOrEqual(760);
      expect(uuBox.y + uuBox.height, `${route} 360 特色兵种行入首屏`).toBeLessThanOrEqual(760);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./#/compare?a=Franks&b=Britons');
    await expect(page.locator('#compare-facts tbody tr')).toHaveCount(5);
    await fontsReady(page);
    const rows390 = page.locator('#compare-facts tbody tr');
    for (const index of [0, 1, 2]) {
      const box = (await rows390.nth(index).boundingBox())!;
      expect(box.y + box.height, `390 第 ${index} 行入首屏`).toBeLessThanOrEqual(844);
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('./#/compare?a=Franks&b=Britons');
    await expect(page.locator('.compare-field-type')).toHaveCount(2);
    await expect(page.locator('.compare-field-type').nth(0)).toBeVisible();
    await expect(page.locator('.compare-field-type').nth(1)).toBeVisible();
    await expect(page.locator('.compare-swap-label')).toBeVisible();
  });

  test('360×760 长文明名零截断、触控热区 >= 44×44 与右侧全宽底部抽屉不溢出', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 760 });
    for (const [a, b] of [
      ['Ethiopians', 'Hindustanis'],
      ['Varangians', 'Armenians'],
    ] as const) {
      await page.goto(`./#/compare?a=${a}&b=${b}`);
      await expect(page.locator('#ca')).toHaveAttribute('data-value', a);
      await expect(page.locator('#cb')).toHaveAttribute('data-value', b);
      await fontsReady(page);

      for (const selector of ['#ca .cp-name', '#cb .cp-name']) {
        const overflow = await page.locator(selector).evaluate((el) => ({
          text: el.textContent,
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        }));
        expect(overflow.scrollWidth, `${a}/${b} ${selector} (${overflow.text})`).toBeLessThanOrEqual(overflow.clientWidth);
      }

      for (const selector of ['#ca', '#cb', '.compare-swap', '.detail-copy-button', '.compare-team-link']) {
        const box = (await page.locator(selector).boundingBox())!;
        expect(box.width, `${selector} 宽度`).toBeGreaterThanOrEqual(44);
        expect(box.height, `${selector} 高度`).toBeGreaterThanOrEqual(44);
      }

      await page.locator('#cb').click();
      const panel = page.locator('.cp-panel');
      await expect(panel).toBeVisible();
      const panelBox = (await panel.boundingBox())!;
      expect(panelBox.x).toBeGreaterThanOrEqual(0);
      expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(360);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
    }
  });

  test('360×760 次要操作常规态、已复制态同行并排且剪贴板降级态整行无遮挡', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 760 });
    await page.goto('./#/compare?a=Ethiopians&b=Britons');
    await expect(page.locator('#compare-facts')).toBeVisible();
    await fontsReady(page);

    const copyBtn = page.getByRole('button', { name: '复制链接', exact: true });
    const copyWrap = page.locator('#compare .compare-share .detail-copy');
    const teamLink = page.getByRole('link', { name: '查看这两个文明的团队加成来源', exact: true });

    const normalCopy = (await copyBtn.boundingBox())!;
    const normalWrap = (await copyWrap.boundingBox())!;
    const normalTeam = (await teamLink.boundingBox())!;
    expect(Math.abs(normalCopy.y - normalTeam.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(normalCopy.width - normalWrap.width)).toBeLessThan(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await mockClipboard(page, 'success');
    await copyBtn.click();
    await expect(page.locator('#compare .detail-copy [role="status"]')).toHaveText('链接已复制');
    const copiedCopy = (await copyBtn.boundingBox())!;
    const copiedTeam = (await teamLink.boundingBox())!;
    expect(Math.abs(copiedCopy.y - copiedTeam.y)).toBeLessThanOrEqual(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.getByRole('button', { name: '互换 A、B 两个对比文明' }).click();
    await expect(page.locator('#compare .detail-copy [role="status"]')).toHaveText('复制链接');
    await mockClipboard(page, 'reject');
    await copyBtn.click();

    const fallback = page.locator('#compare .compare-share .detail-copy-fallback');
    await expect(fallback).toBeVisible();
    expect(await fallback.evaluate((el) => getComputedStyle(el).position)).toBe('static');
    const inputBox = (await fallback.locator('input').boundingBox())!;
    expect(inputBox.height).toBeGreaterThanOrEqual(44);
    const fallbackBox = (await fallback.boundingBox())!;
    const fallbackTeam = (await teamLink.boundingBox())!;
    expect(fallbackTeam.y).toBeGreaterThanOrEqual(fallbackBox.y + fallbackBox.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`团战三段外置条 ${theme} 主题 WCAG 1.4.3 / 1.4.11 对比度、极值零交叠与 Axe 零盲区`, async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);

      for (const [a, b] of [
        ['Ethiopians', 'Britons'],
        ['Burgundians', 'Franks'],
      ] as const) {
        for (const [width, height] of [
          [1280, 800],
          [390, 844],
          [360, 760],
        ] as const) {
          await page.setViewportSize({ width, height });
          await page.goto(`./#/compare?a=${a}&b=${b}`);
          await expect(page.locator('#cpos .posbox-compare-bar')).toHaveCount(4);
          await fontsReady(page);

          const sample = await page.locator('#cpos .posbox-compare').evaluate((section) => {
            const cardBg = getComputedStyle(section).backgroundColor;
            const subColor = getComputedStyle(section.querySelector('.posbox-compare-sub')!).color;
            const labColor = getComputedStyle(section.querySelector('.plab')!).color;
            const trackBg = getComputedStyle(section.querySelector('.posbox-compare-track')!).backgroundColor;
            const fillAStyle = getComputedStyle(section.querySelector('.posbox-compare-fill.is-a')!);
            const fillBStyle = getComputedStyle(section.querySelector('.posbox-compare-fill.is-b')!);
            const civColor = getComputedStyle(section.querySelector('.posbox-compare-civ')!).color;
            const valColor = getComputedStyle(section.querySelector('.posbox-compare-val')!).color;

            const bars = [...section.querySelectorAll('.posbox-compare-bar')].map((bar) => {
              const civ = bar.querySelector('.posbox-compare-civ')!;
              const track = bar.querySelector('.posbox-compare-track')!;
              const val = bar.querySelector('.posbox-compare-val')!;
              const civRect = civ.getBoundingClientRect();
              const trackRect = track.getBoundingClientRect();
              const valRect = val.getBoundingClientRect();
              return {
                civText: (civ.textContent ?? '').trim(),
                civRight: civRect.right,
                civHeight: civRect.height,
                civScrollW: civ.scrollWidth,
                civClientW: civ.clientWidth,
                trackLeft: trackRect.left,
                trackRight: trackRect.right,
                trackWidth: trackRect.width,
                valLeft: valRect.left,
                valHeight: valRect.height,
              };
            });

            return {
              cardBg,
              subColor,
              labColor,
              trackBg,
              fillA: fillAStyle.backgroundColor,
              fillAOpacity: fillAStyle.opacity,
              fillB: fillBStyle.backgroundColor,
              fillBOpacity: fillBStyle.opacity,
              civColor,
              valColor,
              bars,
            };
          });

          const tag = `${theme} ${a}/${b} @${width}`;
          expect(contrastRatio(sample.civColor, sample.cardBg), `${tag} 文明名对比度`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(sample.valColor, sample.cardBg), `${tag} 分值对比度`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(sample.subColor, sample.cardBg), `${tag} 副标对比度`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(sample.labColor, sample.cardBg), `${tag} 位置标签对比度`).toBeGreaterThanOrEqual(4.5);
          expect(sample.fillAOpacity, `${tag} A 条不透明`).toBe('1');
          expect(sample.fillBOpacity, `${tag} B 条不透明`).toBe('1');
          expect(contrastRatio(sample.fillA, sample.trackBg), `${tag} A 条对比度`).toBeGreaterThanOrEqual(3);
          expect(contrastRatio(sample.fillB, sample.trackBg), `${tag} B 条对比度`).toBeGreaterThanOrEqual(3);

          for (const bar of sample.bars) {
            expect(bar.civRight, `${tag} ${bar.civText} 左段不压中段`).toBeLessThanOrEqual(bar.trackLeft + 0.5);
            expect(bar.trackRight, `${tag} ${bar.civText} 中段不压右段`).toBeLessThanOrEqual(bar.valLeft + 0.5);
            expect(bar.trackWidth, `${tag} ${bar.civText} 轨道宽度`).toBeGreaterThanOrEqual(120);
            expect(bar.civScrollW, `${tag} ${bar.civText} 文明名零截断`).toBeLessThanOrEqual(bar.civClientW);
            expect(bar.civHeight, `${tag} ${bar.civText} 单行`).toBeLessThanOrEqual(26);
            expect(bar.valHeight, `${tag} ${bar.civText} 分值单行`).toBeLessThanOrEqual(26);
          }

          const axe = await new AxeBuilder({ page }).include('#compare').withRules(['color-contrast']).analyze();
          expect(axe.violations, `${tag} color-contrast violations`).toEqual([]);

          const obscuredTargets = axe.incomplete.flatMap((item) =>
            item.nodes
              .filter((node) =>
                [...node.any, ...node.all, ...node.none].some(
                  (check) => (check.data as { messageKey?: string } | null)?.messageKey === 'elmPartiallyObscuring',
                ),
              )
              .map((node) => node.target.filter((sel): sel is string => typeof sel === 'string')),
          );
          const cposObscured = await page.evaluate(
            (targetGroups) =>
              targetGroups.filter((selectors) =>
                selectors.some((selector) => {
                  try {
                    return document.querySelector(selector)?.closest('#cpos') !== null;
                  } catch {
                    return false;
                  }
                }),
              ).length,
            obscuredTargets,
          );
          expect(cposObscured, `${tag} #cpos 不存在 elmPartiallyObscuring 盲区`).toBe(0);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        }
      }
    });
  }

  test('陆战默认与海战视图初始可见非胜率声明严格唯一，页脚无重复段落', async ({ page }) => {
    for (const route of ['./#/compare?a=Franks&b=Britons', './#/compare?a=Ethiopians&b=Hindustanis&theater=naval'] as const) {
      await page.goto(route);
      await expect(page.getByTestId('compare-rating-summary')).toBeVisible();
      await expect(page.locator('footer.editorial-footer')).toBeVisible();

      const visibleDisclaimers = await page.evaluate(() => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const hits: { text: string; inSummary: boolean }[] = [];
        let current = walker.nextNode();
        while (current) {
          const content = (current.textContent ?? '').trim();
          const parent = current.parentElement;
          if (content && /胜率|精确战力/.test(content) && parent) {
            const style = getComputedStyle(parent);
            const hiddenDetails = parent.closest('details:not([open])');
            const insideCollapsedDetails = hiddenDetails !== null && !parent.closest('summary');
            const isVisible =
              style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              !insideCollapsedDetails &&
              !parent.closest('[hidden], [aria-hidden="true"]') &&
              parent.getClientRects().length > 0;
            if (isVisible) {
              hits.push({
                text: content,
                inSummary: parent.closest('[data-testid="compare-rating-summary"]') !== null,
              });
            }
          }
          current = walker.nextNode();
        }
        return hits;
      });

      expect(visibleDisclaimers, `${route} 初始可见非胜率声明唯一`).toHaveLength(1);
      expect(visibleDisclaimers[0]!.inSummary, `${route} 唯一声明位于 compare-rating-summary`).toBe(true);

      const footer = page.locator('footer.editorial-footer');
      await expect(footer).not.toContainText('不是胜率或精确战力');
      await expect(footer).not.toContainText('所有评分（1-10）');
      await expect(footer).not.toContainText('团战位置适配仍为');
    }
  });
});
