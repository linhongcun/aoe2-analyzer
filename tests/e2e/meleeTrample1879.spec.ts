import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { encodeMixedDuel, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8')) as {
  patch: { build: number };
};
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

function attachErrorGuard(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function openHash(page: Page, hash: string, width: number, height = 900, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height });
  if (!page.url().startsWith('http')) {
    await page.goto('./', { waitUntil: 'domcontentloaded' });
  }
  await page.evaluate((t) => {
    window.localStorage.setItem('aoe2-theme', t);
    document.documentElement.setAttribute('data-theme', t);
  }, theme);
  await page.goto('about:blank');
  await page.goto(`./#${hash}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function checkNarrowLayoutAndBadges(page: Page, rootSel: string, vw: number, runAxe = true) {
  const res = await page.evaluate(
    ({ sel, width }) => {
      const root = document.querySelector(sel);
      if (!root) return { found: false, overflow: 999, wrapped: [] as string[], badBadges: [] as string[] };
      const overflow = document.documentElement.scrollWidth - width;
      const wrapped: string[] = [];
      for (const el of root.querySelectorAll('.nw, .num.nw, .contact-trample-badge')) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const style = getComputedStyle(el);
        const textRects: DOMRect[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          if (node.textContent && node.textContent.trim().length > 0) {
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const r of range.getClientRects()) {
              if (r.width > 0 && r.height > 0) textRects.push(r);
            }
          }
          node = walker.nextNode();
        }
        const tops = new Set(textRects.map((r) => Math.round(r.top / 4)));
        if (textRects.length > 0 && (style.whiteSpace !== 'nowrap' || tops.size > 1)) {
          wrapped.push((el.textContent ?? '').trim());
        }
      }
      const badBadges: string[] = [];
      for (const badge of root.querySelectorAll('.contact-trample-badge')) {
        const style = getComputedStyle(badge);
        const expectedDisplay = badge.closest('.contact-trample-head') ? 'flex' : 'inline-flex';
        if (style.display !== expectedDisplay) {
          badBadges.push(`${(badge.textContent ?? '').trim()}:${style.display}!=${expectedDisplay}`);
        }
      }
      return { found: true, overflow, wrapped, badBadges };
    },
    { sel: rootSel, width: vw },
  );
  expect(res.found, `${rootSel} visible`).toBe(true);
  expect(res.overflow, `horizontal overflow at ${vw}px`).toBeLessThanOrEqual(1);
  expect(res.wrapped, `wrapped .num.nw / badge at ${vw}px`).toEqual([]);
  expect(res.badBadges, `badge display !== inline-flex at ${vw}px`).toEqual([]);
  if (runAxe) {
    const axe = await new AxeBuilder({ page }).include('#duel').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations, `axe violations at ${vw}px`).toEqual([]);
  }
}

test('近战践踏群战开关、瓦兰吉 -5 真伤拆解与未建模隔离（1280 浅/深）', async ({ page }) => {
  test.setTimeout(90000);
  const errors = attachErrorGuard(page);

  // 1) 斯拉夫 30v30 群战开关「皇家卫队」：胜负由平局翻转为 A 胜、黄卡收敛、接触面内嵌胶囊
  await openHash(page, '/duel?a=567.Slavs.4.f.&b=567.Italians.4.f.&m=n&na=30&nb=30', 1280, 900, 'light');
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 冠军剑士 获胜');
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('剩余 7 个单位');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="trample-note-a"]')).toHaveText(
    'A · 冠军剑士近战践踏（来自皇家卫队）：半径 0.5 格，对副目标固定造成 5 点无视护甲伤害，单刀估计波及最多 2 名相邻敌军（分散扣血，不叠砸排头，不叠加到主目标）。',
  );
  await expect(page.locator('[data-t="contact-trample-a"]')).toContainText('近战践踏（皇家卫队）');
  await expect(page.locator('[data-t="contact-trample-a"] .contact-trample-badge')).toHaveText('已计入');
  await checkNarrowLayoutAndBadges(page, '#duel-res', 1280);

  await page.locator('#duel-a details.duel-tech summary').click();
  const druzInput = page
    .locator('#duel-a label.simt')
    .filter({ has: page.getByRole('link', { name: '皇家卫队', exact: true }) })
    .locator('input');
  await expect(druzInput).toBeChecked();
  await druzInput.uncheck();
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('平局');
  await expect(page.locator('[data-t="trample-note-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="contact-trample-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await druzInput.check();
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 冠军剑士 获胜');
  await expect(page.locator('[data-t="trample-note-a"]')).toBeVisible();

  // 2) 瓦兰吉重装骑士 283（含文德尔传承 1473）vs 西班牙游侠 569（1280 深色）：明示 -5 固定真伤与逐击伤害拆解
  await openHash(page, '/duel?a=283.Varangians.4.f.&b=569.Spanish.4.f.&m=n&na=20&nb=20', 1280, 900, 'dark');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="trample-note-a"]')).toContainText('来自文德尔传承');
  await expect(page.locator('[data-t="trample-note-a"]')).toContainText('对副目标固定造成 5 点无视护甲伤害');
  await expect(page.locator('[data-t="trample-note-a"]')).not.toContainText('100%');
  await page.locator('[data-t="damage-breakdown"] > summary').click();
  await expect(page.locator('[data-t="damage-breakdown"]')).toContainText('常规近战圆形践踏的副目标伤害');
  await expect(page.locator('[data-t="damage-trample-A"]')).toHaveText(
    '近战践踏副伤（来源：文德尔传承，半径 0.5 格）：群战中对每个波及副目标固定造成 5 点无视护甲伤害（不叠加到主目标；1v1 无副目标不触发）。',
  );
  await checkNarrowLayoutAndBadges(page, '#duel-res', 1280);

  // 3) 未建模隔离：精锐乌鲁米剑士 1737 vs 攻城战象 1746
  await openHash(page, '/duel?a=1737.Dravidians.4.f.&b=1746.Gurjaras.4.f.&m=n&na=20&nb=20', 1280, 900, 'light');
  await expect(page.locator('[data-t="trample-note-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="trample-note-b"]')).toHaveCount(0);
  await expect(page.locator('[data-t="contact-trample-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="contact-trample-b"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText(['蓄力增伤攻击', '固有溅射伤害']);
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="b"] .pk-unm-pill')).toHaveText(['固有溅射伤害']);
  await expect(page.locator('[data-t="duel-contact-boundary"]')).toContainText('多弹丸与蓄力的溅射和穿透、近战定向穿透');

  expect(errors).toEqual([]);
});

test('混编近战践踏、科技栏归类、单行详情与 390px 窄屏结果验证', async ({ page }) => {
  test.setTimeout(90000);
  const errors = attachErrorGuard(page);

  const mixQuery = encodeMixedDuel({
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    a: {
      civ: 'Slavs',
      age: '4',
      techs: ['602', '215', '875', '67', '74', '68', '76', '75', '77', '513'],
      rows: [{ uid: '567', qty: '30' }],
    },
    b: {
      civ: 'Italians',
      age: '4',
      techs: ['602', '215', '67', '74', '68', '76', '75', '77'],
      rows: [
        { uid: '567', qty: '20' },
        { uid: '24', qty: '10' },
      ],
    },
  }).toString();

  await openHash(page, `/duel?${mixQuery}`, 390, 844, 'light');
  // 规则折叠条新简述与展开内容
  await expect(page.locator('.mix-rules-brief')).toHaveText('按行序受击、近战占位与践踏、远程越排输出与溅射穿透');
  await page.locator('aside.mix-rules summary').click();
  await expect(page.locator('aside.mix-rules')).toContainText('常规近战圆形践踏（固有或科技解锁，不含攻城拆迁、蓄力触发与定向穿透）');

  // 共用科技栏：皇家卫队显示「匹配行近战践踏计入」而非「文本效果未计入战斗」
  await page.locator('section.mix-side.side-a details.mix-techs summary').click();
  const druzLabel = page.locator('#mix-a-techs label.mix-check').filter({ hasText: '皇家卫队' });
  await expect(druzLabel).toContainText('匹配行近战践踏计入');
  await expect(druzLabel).not.toContainText('文本效果未计入战斗');

  // 单行属性详情：皇家卫队归入「本行数值与践踏科技」且移出「不影响混编战果」
  const row0 = page.getByTestId('mix-a-row-0');
  await row0.locator('details.mix-row-stats summary').click();
  const rowBattleTech = row0.locator('details.mix-row-stats p.note').filter({ hasText: '本行数值与践踏科技：' });
  const rowTextTech = row0.locator('details.mix-row-stats p.note').filter({ hasText: '本行文本 / 费用记录（不影响混编战果）：' });
  await expect(rowBattleTech).toContainText('皇家卫队');
  await expect(rowTextTech).not.toContainText('皇家卫队');

  // 计算混编结果：A 胜、mixed-trample-note 与 contact-trample-a-0 可见、pk-unmodeled 消失
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await expect(page.locator('#mix-result-title')).toContainText('A 方在此规则下获胜');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="mixed-trample-note"][data-side="a"][data-row="0"]')).toContainText('近战践踏：A1 冠军剑士（来自皇家卫队）');
  await expect(page.locator('[data-t="contact-trample-a-0"]')).toContainText('近战践踏');
  await expect(page.locator('[data-t="contact-trample-a-0"]')).toContainText('固定 5 点无视护甲');
  await checkNarrowLayoutAndBadges(page, '.mix-result', 390);

  expect(errors).toEqual([]);
});

test('360px 极限窄屏浅/深双主题：孟加拉战车近战/远程联动与 1v1 / 单目标零副伤边界', async ({ page }) => {
  test.setTimeout(90000);
  const errors = attachErrorGuard(page);

  // 1) 360px 浅色：孟加拉精锐战车 1761 <-> 1740 切形态联动，保留「可切换形态」黄卡
  await openHash(page, '/duel?a=1761.Bengalis.4.f.&b=567.Italians.4.f.&m=n&na=20&nb=20', 360, 800, 'light');
  await expect(page.locator('[data-t="trample-note-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText(['可切换形态']);
  await page.locator('#duel-a').getByRole('radio', { name: /近战/ }).click();
  await expect(page.locator('[data-t="trample-note-a"]')).toContainText('近战形态');
  await expect(page.locator('[data-t="trample-note-a"]')).toContainText('20% 比例');
  await expect(page.locator('[data-t="contact-trample-a"]')).toContainText('近战践踏（近战形态）');
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText(['可切换形态']);
  await checkNarrowLayoutAndBadges(page, '#duel-res', 360);

  await page.locator('#duel-a').getByRole('radio', { name: /远程/ }).click();
  await expect(page.locator('[data-t="trample-note-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="contact-trample-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText(['可切换形态']);

  // 2) 360px 深色：1v1 零副目标中性提示 + #duel-model 同步
  await openHash(page, '/duel?a=567.Slavs.4.f.&b=567.Italians.4.f.&m=1', 360, 800, 'dark');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('8.5 秒');
  await expect(page.locator('[data-t="trample-note-a"]')).toHaveText(
    'A · 冠军剑士具备近战践踏（来自皇家卫队，半径 0.5 格、固定 5 点无视护甲伤害）：1v1 无相邻副目标（副目标数为 0），近战践踏不触发；切至群战或混编可查看践踏效果。',
  );
  await expect(page.locator('#duel-model')).toContainText('1v1 仅单一目标，近战践踏、远程溅射与直线穿透都不触发副伤');
  await checkNarrowLayoutAndBadges(page, '#duel-res', 360);

  // 3) 360px 深色：群战敌方仅 1 名目标边界（中性胶囊「敌方仅 1 人」）
  await openHash(page, '/duel?a=567.Slavs.4.f.&b=567.Italians.4.f.&m=n&na=10&nb=1', 360, 800, 'dark');
  await expect(page.locator('[data-t="trample-note-a"]')).toContainText('敌方仅 1 名目标（副目标数为 0），本场不触发践踏副伤。');
  await expect(page.locator('[data-t="contact-trample-a"] .contact-trample-badge.is-neutral')).toHaveText('敌方仅 1 人');
  await checkNarrowLayoutAndBadges(page, '#duel-res', 360);

  expect(errors).toEqual([]);
});

async function assertNoOrphanClosingParens(page: Page, rootSel: string, vw: number, label: string) {
  const res = await page.evaluate(
    ({ sel, width }) => {
      const root = document.querySelector(sel);
      if (!root) return { found: false, overflow: 999, wrapped: [] as string[], orphans: [] as string[] };
      const overflow = document.documentElement.scrollWidth - width;
      const wrapped: string[] = [];
      for (const el of root.querySelectorAll('.nw, .num.nw, .contact-trample-badge')) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const style = getComputedStyle(el);
        const textRects: DOMRect[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          if (node.textContent && node.textContent.trim().length > 0) {
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const r of range.getClientRects()) {
              if (r.width > 0 && r.height > 0) textRects.push(r);
            }
          }
          node = walker.nextNode();
        }
        const tops = new Set(textRects.map((r) => Math.round(r.top / 4)));
        if (textRects.length > 0 && (style.whiteSpace !== 'nowrap' || tops.size > 1)) {
          wrapped.push((el.textContent ?? '').trim());
        }
      }

      const orphans: string[] = [];
      const closeRe = /^[）)]$/;
      const tailRe = /^[，：；。、]$/;
      for (const block of root.querySelectorAll<HTMLElement>('p, li')) {
        const bRect = block.getBoundingClientRect();
        if (bRect.width === 0 || bRect.height === 0) continue;
        const chars: Array<{ ch: string; top: number; inNw: boolean }> = [];
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode() as Text | null;
        while (node) {
          const parent = node.parentElement;
          const pRect = parent?.getBoundingClientRect();
          if (parent && pRect && pRect.width > 0 && pRect.height > 0) {
            const inNw = Boolean(parent.closest('.nw'));
            const text = node.textContent ?? '';
            for (let i = 0; i < text.length; i += 1) {
              const ch = text[i]!;
              if (/\s/.test(ch)) continue;
              const range = document.createRange();
              range.setStart(node, i);
              range.setEnd(node, i + 1);
              const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
              if (rects.length > 0) chars.push({ ch, top: rects[0]!.top, inNw });
            }
          }
          node = walker.nextNode() as Text | null;
        }
        for (let i = 1; i < chars.length; i += 1) {
          const curr = chars[i]!;
          const prev = chars[i - 1]!;
          if (closeRe.test(curr.ch)) {
            if (Math.abs(curr.top - prev.top) > 4) {
              orphans.push(`${prev.ch}->${curr.ch}(${Math.round(prev.top)} vs ${Math.round(curr.top)})`);
            }
            let j = i + 1;
            while (j < chars.length && tailRe.test(chars[j]!.ch)) {
              const tail = chars[j]!;
              if (Math.abs(tail.top - curr.top) > 4) {
                orphans.push(`${curr.ch}->${tail.ch}(${Math.round(curr.top)} vs ${Math.round(tail.top)})`);
              }
              j += 1;
            }
          }
        }
      }
      return { found: true, overflow, wrapped, orphans };
    },
    { sel: rootSel, width: vw },
  );
  expect(res.found, `${label} ${rootSel} visible`).toBe(true);
  expect(res.overflow, `${label} overflow at ${vw}px`).toBeLessThanOrEqual(1);
  expect(res.wrapped, `${label} wrapped .nw at ${vw}px`).toEqual([]);
  expect(res.orphans, `${label} orphan closing paren at ${vw}px`).toEqual([]);
}

test('issue 1896 单位 PK 紧随 .nw 的右圆括号极限防线（触发宽带与双主题 Range 跨节点断言）', async ({ page }) => {
  test.setTimeout(180000);
  const errors = attachErrorGuard(page);
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

  const sweep = async (
    label: string,
    hash: string,
    rootSel: string,
    lightWidths: readonly number[],
    darkWidths: readonly number[],
    setup?: () => Promise<void>,
    axeWidths: readonly { theme: 'light' | 'dark'; width: number }[] = [],
  ) => {
    for (const [theme, widths] of [
      ['light', lightWidths],
      ['dark', darkWidths],
    ] as const) {
      await openHash(page, hash, widths[0]!, 900, theme);
      if (setup) await setup();
      await expect(page.locator(rootSel)).toBeVisible();
      for (const w of widths) {
        await page.setViewportSize({ width: w, height: 900 });
        await assertNoOrphanClosingParens(page, rootSel, w, `${label} ${theme}`);
        if (axeWidths.some((a) => a.theme === theme && a.width === w)) {
          const axe = await new AxeBuilder({ page }).include('#duel').withTags(['wcag2a', 'wcag2aa']).analyze();
          expect(axe.violations, `${label} ${theme} ${w}px axe`).toEqual([]);
        }
      }
    }
  };

  // 1) 群战 10v1（398-408px 含 403px + 360/390/1280）
  await sweep(
    'group-10v1',
    '/duel?a=567.Slavs.4.f.&b=567.Italians.4.f.&m=n&na=10&nb=1',
    '#duel-res',
    [...range(398, 408), 360, 390, 1280],
    [360, 390, 403, 1280],
    async () => {
      await expect(page.locator('[data-t="trample-note-a"]')).toContainText('副目标数为 0），本场不触发践踏副伤。');
    },
    [
      { theme: 'light', width: 403 },
      { theme: 'dark', width: 360 },
    ],
  );

  // 2) 混编 30v1（401-407px 含 403px + 360/390/1280）
  const mix30v1Query = encodeMixedDuel({
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    a: {
      civ: 'Slavs',
      age: '4',
      techs: ['602', '215', '875', '67', '74', '68', '76', '75', '77', '513'],
      rows: [{ uid: '567', qty: '30' }],
    },
    b: {
      civ: 'Italians',
      age: '4',
      techs: ['602', '215', '67', '74', '68', '76', '75', '77'],
      rows: [{ uid: '567', qty: '1' }],
    },
  }).toString();
  await sweep(
    'mixed-30v1',
    `/duel?${mix30v1Query}`,
    '.mix-result',
    [...range(401, 407), 360, 390, 1280],
    [360, 390, 403, 1280],
    async () => {
      await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
      await expect(page.getByTestId('mixed-result')).toBeVisible();
      await expect(page.locator('[data-t="mixed-trample-note"][data-side="a"][data-row="0"]')).toContainText('副目标数为 0），本场不触发践踏副伤。');
    },
    [
      { theme: 'light', width: 403 },
      { theme: 'dark', width: 360 },
    ],
  );

  // 3) 1v1（409-416px + 360/390/1280）与 4) 斯拉夫逐击拆解（320-336px + 360/390/1280）
  await sweep(
    '1v1-and-slavs-breakdown',
    '/duel?a=567.Slavs.4.f.&b=567.Italians.4.f.&m=1',
    '#duel-res',
    [...range(409, 416), ...range(320, 336), 360, 390, 1280],
    [336, 360, 390, 412, 1280],
    async () => {
      await expect(page.locator('[data-t="trample-note-a"]')).toHaveText(
        'A · 冠军剑士具备近战践踏（来自皇家卫队，半径 0.5 格、固定 5 点无视护甲伤害）：1v1 无相邻副目标（副目标数为 0），近战践踏不触发；切至群战或混编可查看践踏效果。',
      );
      await page.locator('[data-t="damage-breakdown"] > summary').click();
      await expect(page.locator('[data-t="damage-trample-A"]')).toBeVisible();
    },
    [
      { theme: 'light', width: 336 },
      { theme: 'dark', width: 336 },
    ],
  );

  // 5) 瓦兰吉逐击拆解（331-349px + 360/390/1280）
  await sweep(
    'varangians-breakdown',
    '/duel?a=283.Varangians.4.f.&b=569.Spanish.4.f.&m=n&na=20&nb=20',
    '#duel-res',
    [...range(331, 349), 360, 390, 1280],
    [336, 360, 390, 1280],
    async () => {
      await page.locator('[data-t="damage-breakdown"] > summary').click();
      await expect(page.locator('[data-t="damage-trample-A"]')).toHaveText(
        '近战践踏副伤（来源：文德尔传承，半径 0.5 格）：群战中对每个波及副目标固定造成 5 点无视护甲伤害（不叠加到主目标；1v1 无副目标不触发）。',
      );
    },
    [{ theme: 'dark', width: 336 }],
  );

  expect(errors).toEqual([]);
});
