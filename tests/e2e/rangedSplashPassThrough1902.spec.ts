import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { encodeMixedDuel, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

function attachErrorGuard(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function ensureDetailsOpen(det: ReturnType<Page['locator']>) {
  await expect(det).toBeVisible();
  if (!(await det.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await det.locator('> summary').click();
  }
}

async function ensureDuelTechOpen(page: Page, side: 'a' | 'b') {
  await ensureDetailsOpen(page.locator(`#duel-${side} details.duel-tech`));
}

async function openHash(page: Page, hashPath: string, width = 1280, height = 900, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height });
  await page.goto(`./#${hashPath}`);
  await page.evaluate((t) => {
    document.documentElement.dataset.theme = t;
    document.documentElement.style.colorScheme = t;
  }, theme);
  await page.waitForSelector('#duel, .mixed-duel');
}

const NEW_NOTE_SELECTOR = [
  '[data-t^="splash-note-"]',
  '[data-t^="pass-note-"]',
  '[data-t^="acc-boost-note-"]',
  '[data-t="mixed-splash-note"]',
  '[data-t="mixed-pass-note"]',
  '[data-t="mixed-acc-boost-note"]',
  '[data-t^="contact-splash-"] p',
  '[data-t^="contact-pass-"] p',
  '[data-t^="contact-splash-"]',
  '[data-t^="contact-pass-"]',
  '[data-t^="damage-splash-"]',
  '[data-t^="damage-pass-"]',
  '[data-t^="damage-acc-boost-"]',
  'aside.mix-rules li',
].join(', ');

async function checkLayoutNwAndPunctuation(page: Page, rootSel: string, vw: number, label: string, runAxe = false) {
  const res = await page.evaluate(
    ({ sel, width, noteSel }) => {
      const root = document.querySelector(sel);
      if (!root) return { found: false, overflow: 999, wrapped: [] as string[], orphans: [] as string[] };
      const overflow = document.documentElement.scrollWidth - width;
      const wrapped: string[] = [];
      for (const el of root.querySelectorAll('.nw, .num, .contact-trample-badge')) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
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
        if (textRects.length > 0 && tops.size > 1) wrapped.push((el.textContent ?? '').trim());
      }

      const orphans: string[] = [];
      const banStartRe = /^[），、；：。]$/;
      const blocks = new Set<HTMLElement>();
      for (const el of document.querySelectorAll<HTMLElement>(noteSel)) {
        if (el.tagName === 'P' || el.tagName === 'LI') {
          if (el.tagName === 'LI' && !(el.textContent ?? '').includes('单发主弹的')) continue;
          blocks.add(el);
        }
      }
      for (const block of blocks) {
        const bRect = block.getBoundingClientRect();
        if (bRect.width === 0 || bRect.height === 0) continue;
        const chars: Array<{ ch: string; top: number }> = [];
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode() as Text | null;
        while (node) {
          const parent = node.parentElement;
          const pRect = parent?.getBoundingClientRect();
          if (parent && pRect && pRect.width > 0 && pRect.height > 0) {
            const text = node.textContent ?? '';
            for (let i = 0; i < text.length; i += 1) {
              const ch = text[i]!;
              if (/\s/.test(ch)) continue;
              const range = document.createRange();
              range.setStart(node, i);
              range.setEnd(node, i + 1);
              const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
              if (rects.length > 0) chars.push({ ch, top: rects[0]!.top });
            }
          }
          node = walker.nextNode() as Text | null;
        }
        for (let i = 1; i < chars.length; i += 1) {
          const curr = chars[i]!;
          const prev = chars[i - 1]!;
          if (banStartRe.test(curr.ch) && Math.abs(curr.top - prev.top) > 4) {
            orphans.push(`${prev.ch}->${curr.ch}(${Math.round(prev.top)} vs ${Math.round(curr.top)})`);
          }
        }
      }
      return { found: true, overflow, wrapped, orphans };
    },
    { sel: rootSel, width: vw, noteSel: NEW_NOTE_SELECTOR },
  );
  expect(res.found, `${label} root ${rootSel}`).toBe(true);
  expect(res.overflow, `${label} overflow @ ${vw}px`).toBeLessThanOrEqual(1);
  expect(res.wrapped, `${label} wrapped .nw/.num @ ${vw}px`).toEqual([]);
  expect(res.orphans, `${label} orphan line-start punctuation @ ${vw}px`).toEqual([]);
  if (runAxe) {
    const axe = await new AxeBuilder({ page }).include(rootSel).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations, `${label} axe violations @ ${vw}px`).toEqual([]);
  }
}

test('单兵群战远程溅射、直线穿透、双收益拆解、共存黄卡与延后隔离（UX 断言 1–7、12–13）', async ({ page }) => {
  test.setTimeout(120000);
  const errors = attachErrorGuard(page);

  // 1) 埃塞手推炮 + 扭绞机 5v30 劲弩手：固有 + 扭绞机两段、无黄卡、取消扭绞机退回固有 0.5 格且战果变差
  await openHash(page, '/duel?a=36.Ethiopians.4.f&b=492.Britons.4.f&m=n&na=5&nb=30', 1280, 900, 'light');
  await expect(page.locator('[data-t="splash-note-a"]')).toContainText('固有 0.5 格，扭绞机 +0.45 格）：半径 0.95 格');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="contact-splash-a"]')).toContainText('已计入');
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 手推炮 获胜');
  await expect(page.locator('[data-t="duel-contact-boundary"]')).toContainText('单发主弹的远程溅射与直线穿透的一维分散扣血估算');
  await expect(page.locator('[data-t="duel-contact-boundary"]')).not.toContainText('远程/攻城/蓄力溅射');

  await ensureDuelTechOpen(page, 'a');
  const torsionBox = page.locator('#duel-a label.simt').filter({ has: page.getByRole('link', { name: '扭绞机', exact: true }) });
  await torsionBox.locator('input').uncheck();
  await expect(page.locator('[data-t="splash-note-a"]')).toContainText('（固有）：半径 0.5 格');
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('B · 劲弩手 获胜');

  // 2) 凯尔特重型投石车 5v30 劲弩手
  await openHash(page, '/duel?a=588.Celts.4.f&b=492.Britons.4.f&m=n&na=5&nb=30', 1280, 900, 'dark');
  await expect(page.locator('[data-t="splash-note-a"]')).toContainText('半径 1.5 格');
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 重型投石车 获胜');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);

  // 3) 不列颠巨型投石机 + 战狼号 5v30 劲弩手
  await openHash(page, '/duel?a=331.Britons.4.f&b=492.Britons.4.f&m=n&na=5&nb=30', 1280, 900, 'light');
  await expect(page.locator('[data-t="splash-note-a"]')).toContainText('来自战狼号');
  await expect(page.locator('[data-t="acc-boost-note-a"]')).toContainText('由 92% 提到 100%');
  await expect(page.locator('[data-t="acc-boost-note-a"]')).toContainText('不是溅射收益');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);

  // 4) 罗马重型弩炮 15v30 劲弩手（引擎默认 50%）
  await openHash(page, '/duel?a=542.Romans.4.f&b=492.Britons.4.f&m=n&na=15&nb=30', 1280, 900, 'light');
  await expect(page.locator('[data-t="pass-note-a"]')).toContainText('副伤按 50% 结算（引擎默认倍率，游戏数据未单独标定）');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);

  // 5) 瞿折罗精锐飞轮刃 20v30 日本长戟兵（.dat 标定 100%）
  await openHash(page, '/duel?a=1743.Gurjaras.4.f&b=359.Japanese.4.f&m=n&na=20&nb=30', 1280, 900, 'light');
  await expect(page.locator('[data-t="pass-note-a"]')).toContainText('副伤按 100% 结算（游戏数据标定倍率）');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);

  // 6) 意大利火枪手 + 烟火之术 20v30 长戟兵：逐击拆解双收益与取消烟火之术三者皆消
  await openHash(page, '/duel?a=5.Italians.4.f&b=359.Japanese.4.f&m=n&na=20&nb=30', 1280, 900, 'light');
  await expect(page.locator('[data-t="pass-note-a"]')).toContainText('来自烟火之术');
  await expect(page.locator('[data-t="pass-note-a"]')).toContainText('15%');
  await expect(page.locator('[data-t="acc-boost-note-a"]')).toContainText('由 75% 提到 90%');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await page.locator('[data-t="damage-breakdown"] > summary').click();
  await expect(page.locator('[data-t="damage-pass-A"]')).toContainText('约 3.24 点');
  await expect(page.locator('[data-t="damage-acc-boost-A"]')).toContainText('由 18 升至 21.6');
  await checkLayoutNwAndPunctuation(page, '#duel-res', 1280, 'hc-piro-1280', true);

  await ensureDuelTechOpen(page, 'a');
  const piroBox = page.locator('#duel-a label.simt').filter({ has: page.getByRole('link', { name: '烟火之术', exact: true }) });
  await piroBox.locator('input').uncheck();
  await expect(page.locator('[data-t="pass-note-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="acc-boost-note-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="damage-pass-A"]')).toHaveCount(0);
  await expect(page.locator('[data-t="damage-acc-boost-A"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);

  // 7) 马普切 6/185/2571 突袭 30% + 共存黄卡；高棉 542 保留双箭弩黄卡
  for (const uid of [6, 185, 2571]) {
    await openHash(page, `/duel?a=${uid}.Mapuche.4.f&b=359.Japanese.4.f&m=n&na=20&nb=30`, 1280, 900, 'light');
    await expect(page.locator('[data-t="pass-note-a"]')).toContainText('来自突袭');
    await expect(page.locator('[data-t="pass-note-a"]')).toContainText('30%');
    if (uid === 2571) {
      await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText(['充能远程攻击']);
    } else {
      await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
    }
  }
  await openHash(page, '/duel?a=542.Khmer.4.f&b=492.Britons.4.f&m=n&na=15&nb=30', 1280, 900, 'light');
  await expect(page.locator('[data-t="pass-note-a"]')).toBeVisible();
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText(['额外弹矢 · 双箭弩']);

  // 12) 延后隔离：重型火箭推车 1907 vs 女真掷弹兵 1911
  await openHash(page, '/duel?a=1907.Koreans.4.f&b=1911.Jurchens.4.f&m=n&na=10&nb=20', 1280, 900, 'light');
  await expect(page.locator('[data-t^="splash-note-"], [data-t^="pass-note-"], [data-t^="contact-splash-"], [data-t^="contact-pass-"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText(['多弹丸 / 副弹丸', '额外弹矢 · 神机箭', '固有溅射伤害']);
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="b"] [data-t="pk-assume-hit-inline"]')).toBeVisible();
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="b"]')).toContainText('波及伤害未计入');

  expect(errors).toEqual([]);
});

test('1v1 零副伤边界、群战 nb=1 中性态与混编跨排/部分入模/规则条（UX 断言 8–11、13）', async ({ page }) => {
  test.setTimeout(120000);
  const errors = attachErrorGuard(page);

  // 8) 1v1 四例：542、588、5、331
  for (const [aSpec, noteSel, hasAcc] of [
    ['542.Romans.4.f', '[data-t="pass-note-a"]', false],
    ['588.Celts.4.f', '[data-t="splash-note-a"]', false],
    ['5.Italians.4.f', '[data-t="pass-note-a"]', true],
    ['331.Britons.4.f', '[data-t="splash-note-a"]', true],
  ] as const) {
    await openHash(page, `/duel?a=${aSpec}&b=492.Britons.4.f&m=1`, 390, 844, 'light');
    await expect(page.locator(noteSel)).toContainText('1v1 仅单一目标（副目标数为 0）');
    await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
    await expect(page.locator('#duel-model')).toContainText('近战践踏、远程溅射与直线穿透都不触发副伤');
    await expect(page.locator('[data-t="acc-boost-note-a"]')).toHaveCount(hasAcc ? 1 : 0);
  }

  // 9) 群战 nb=1 中性态（溅射与穿透）
  await openHash(page, '/duel?a=36.Ethiopians.4.f&b=492.Britons.4.f&m=n&na=5&nb=1', 403, 844, 'light');
  await expect(page.locator('[data-t="splash-note-a"]')).toContainText('敌方仅 1 名目标（副目标数为 0），本场不触发');
  await expect(page.locator('[data-t="contact-splash-a"] .contact-trample-badge.is-neutral')).toHaveText('敌方仅 1 人');
  await expect(page.locator('[data-t="contact-splash-a"]')).toContainText('本场副目标数为 0');

  await openHash(page, '/duel?a=542.Romans.4.f&b=492.Britons.4.f&m=n&na=5&nb=1', 403, 844, 'dark');
  await expect(page.locator('[data-t="pass-note-a"]')).toContainText('敌方仅 1 名目标（副目标数为 0），本场不触发');
  await expect(page.locator('[data-t="contact-pass-a"] .contact-trample-badge.is-neutral')).toHaveText('敌方仅 1 人');
  await expect(page.locator('[data-t="contact-pass-a"]')).toContainText('本场副目标数为 0');

  // 10) 混编运营原链接 + 规则条简述与展开两条 + 回放末帧一致
  const opsMix = encodeMixedDuel({
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    a: { civ: 'Romans', age: '4', techs: ['883', '47', '377'], rows: [{ uid: '542', qty: '15' }] },
    b: {
      civ: 'Britons',
      age: '4',
      techs: ['3', '199', '211', '200', '212', '201', '219', '47'],
      rows: [
        { uid: '359', qty: '6' },
        { uid: '492', qty: '24' },
      ],
    },
  }).toString();
  await openHash(page, `/duel?${opsMix}`, 1280, 900, 'light');
  await expect(page.locator('.mix-rules-brief')).toHaveText('按行序受击、近战占位与践踏、远程越排输出与溅射穿透');
  await page.locator('aside.mix-rules summary').click();
  await expect(page.locator('aside.mix-rules')).toContainText('单发主弹的远程溅射');
  await expect(page.locator('aside.mix-rules')).toContainText('单发主弹的直线穿透');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await expect(page.locator('[data-t="mixed-pass-note"][data-side="a"][data-row="0"]')).toContainText('A1 重型弩炮（固有），副伤按 50% 结算');
  await expect(page.locator('[data-t="mixed-pass-note"][data-side="a"][data-row="0"]')).toContainText('穿入紧邻后排');
  await expect(page.locator('[data-t="contact-pass-a-0"]')).toBeVisible();
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.getByTestId('mixed-result')).toContainText('13 / 15');
  await expect(page.getByTestId('mixed-result')).toContainText('738.60');
  await page.locator('[data-t="replay-marker-end"]').click();
  await expect(page.locator('[data-t="battle-replay"]')).toContainText('10.68 / 10.68 秒');
  await expect(page.locator('[data-t="battle-replay"]')).toContainText('13 / 15 个单位');
  await expect(page.locator('[data-t="battle-replay"]')).toContainText('0 / 30 个单位');
  await expect(page.locator('[data-t="battle-replay"]')).toContainText('0 / 6 · 已清空');
  await expect(page.locator('[data-t="battle-replay"]')).toContainText('0 / 24 · 已清空');

  // 11) 混编手推炮 + 重型冲车（部分入模）及 [36, 492]+575 / [331, 492]+461 回归
  const ethPartialMix = encodeMixedDuel({
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    a: {
      civ: 'Ethiopians',
      age: '4',
      techs: ['377', '575'],
      rows: [
        { uid: '36', qty: '5' },
        { uid: '548', qty: '5' },
      ],
    },
    b: { civ: 'Britons', age: '4', techs: ['211', '212', '219'], rows: [{ uid: '492', qty: '30' }] },
  }).toString();
  await openHash(page, `/duel?${ethPartialMix}`, 768, 900, 'dark');
  await ensureDetailsOpen(page.locator('section.mix-side.side-a details.mix-techs'));
  const torLabel = page.locator('#mix-a-techs label.mix-check').filter({ hasText: '扭绞机' });
  await expect(torLabel).toContainText('第 1 行远程溅射计入，第 2 行未计入战斗');
  const row0 = page.getByTestId('mix-a-row-0');
  await ensureDetailsOpen(row0.locator('details.mix-row-stats'));
  await expect(row0.locator('details.mix-row-stats')).toContainText('本行数值与溅射科技：');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await expect(page.locator('[data-t="mixed-splash-note"]')).toHaveCount(1);
  await expect(page.locator('[data-t="mixed-splash-note"][data-side="a"][data-row="0"]')).toBeVisible();
  await expect(page.locator('[data-t="pk-unmodeled-item"]')).toHaveCount(1);
  await expect(page.locator('[data-t="pk-unmodeled-item"]').first()).toContainText('A2');
  await expect(page.locator('[data-t="pk-unmodeled-item"]').first().locator('.pk-unm-pill')).toHaveText(['固有溅射伤害', '践踏 / 溅射伤害 · 扭绞机']);

  // P1-1 regression: [36, 492]+575 and [331, 492]+461 must NOT falsely claim row 2 unmodeled
  const ethCleanMix = encodeMixedDuel({
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    a: {
      civ: 'Ethiopians',
      age: '4',
      techs: ['575'],
      rows: [
        { uid: '36', qty: '5' },
        { uid: '492', qty: '10' },
      ],
    },
    b: { civ: 'Britons', age: '4', techs: [], rows: [{ uid: '492', qty: '20' }] },
  }).toString();
  await openHash(page, `/duel?${ethCleanMix}`, 1280, 900, 'light');
  await ensureDetailsOpen(page.locator('section.mix-side.side-a details.mix-techs'));
  const torClean = page.locator('#mix-a-techs label.mix-check').filter({ hasText: '扭绞机' });
  await expect(torClean).toContainText('匹配行远程溅射计入');
  await expect(torClean).not.toContainText('未计入战斗');

  const britCleanMix = encodeMixedDuel({
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    a: {
      civ: 'Britons',
      age: '4',
      techs: ['461'],
      rows: [
        { uid: '331', qty: '5' },
        { uid: '492', qty: '10' },
      ],
    },
    b: { civ: 'Britons', age: '4', techs: [], rows: [{ uid: '492', qty: '20' }] },
  }).toString();
  await openHash(page, `/duel?${britCleanMix}`, 1280, 900, 'light');
  await ensureDetailsOpen(page.locator('section.mix-side.side-a details.mix-techs'));
  const warwolfClean = page.locator('#mix-a-techs label.mix-check').filter({ hasText: '战狼号' });
  await expect(warwolfClean).toContainText('匹配行数值与远程溅射计入');
  await expect(warwolfClean).not.toContainText('未计入战斗');

  expect(errors).toEqual([]);
});

test('五宽双主题防溢出、.nw/.num 单行、跨节点零行首孤立标点与 Axe WCAG AA（UX 断言 14）', async ({ page }) => {
  test.setTimeout(180000);
  const errors = attachErrorGuard(page);
  const widths = [360, 390, 403, 768, 1280] as const;

  const scenarios: Array<{ label: string; hash: string; rootSel: string; expandBreakdown?: boolean; mixed?: boolean }> = [
    { label: 'bbc-torsion', hash: '/duel?a=36.Ethiopians.4.f&b=492.Britons.4.f&m=n&na=5&nb=30', rootSel: '#duel-res', expandBreakdown: true },
    { label: 'hc-piro', hash: '/duel?a=5.Italians.4.f&b=359.Japanese.4.f&m=n&na=20&nb=30', rootSel: '#duel-res', expandBreakdown: true },
    { label: 'treb-1v1', hash: '/duel?a=331.Britons.4.f&b=492.Britons.4.f&m=1', rootSel: '#duel-res' },
    { label: 'hc-1v1', hash: '/duel?a=5.Italians.4.f&b=359.Japanese.4.f&m=1', rootSel: '#duel-res' },
    {
      label: 'mix-scorp-rules',
      hash: `/duel?${encodeMixedDuel({
        rule: MIXED_RULE,
        data: CURRENT_DATA,
        a: { civ: 'Romans', age: '4', techs: ['883', '47', '377'], rows: [{ uid: '542', qty: '15' }] },
        b: {
          civ: 'Britons',
          age: '4',
          techs: ['3', '199', '211', '200', '212', '201', '219', '47'],
          rows: [
            { uid: '359', qty: '6' },
            { uid: '492', qty: '24' },
          ],
        },
      }).toString()}`,
      rootSel: '.mix-result',
      mixed: true,
    },
  ];

  for (const sc of scenarios) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(page, sc.hash, widths[0], 900, theme);
      if (sc.expandBreakdown) {
        await page.locator('[data-t="damage-breakdown"] > summary').click();
      }
      if (sc.mixed) {
        await page.locator('aside.mix-rules summary').click();
        await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
        await expect(page.getByTestId('mixed-result')).toBeVisible();
      }
      for (const vw of widths) {
        await page.setViewportSize({ width: vw, height: 900 });
        const runAxe = (vw === 360 || vw === 1280) && (sc.label === 'bbc-torsion' || sc.label === 'mix-scorp-rules');
        await checkLayoutNwAndPunctuation(page, sc.rootSel, vw, `${sc.label}-${theme}`, runAxe);
      }
    }
  }

  expect(errors).toEqual([]);
});
