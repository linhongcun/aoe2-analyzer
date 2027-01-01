/**
 * issue 2696：单位 PK 混编「高光战术预设」两步解耦交互专项端到端测试。
 * 覆盖：12 组预设只读预览零副作用、原局归属与 3 处特例守恒、bPending 专有覆盖提醒、
 * 四宽双主题视口对齐/防遮挡/读数距离/命中率/Axe WCAG 2.1 AA、载入/撤销/手改/键盘/互斥。
 */
import { AXE_WCAG21, buildMixedDuelHash } from './helpers/duel';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  openRoute,
  test,
  type Page,
} from './helpers/journey';

/** PRD 2.2 逐字基准（12 组预设原序、短标、双方编队口径与 3 处特例）。 */
const EXPECTED_PRESETS: readonly {
  readonly id: string;
  readonly name: string;
  readonly conditionTag: string;
  readonly aCiv: string;
  readonly bCiv: string;
  readonly fieldCountLabel: string;
  readonly note?: string;
}[] = [
  { id: 'malians-tigui-tc-push', name: '蛮王前线城镇中心', conditionTag: '平地开阔 · 驻村满箭城镇中心', aCiv: '马里', bCiv: '西班牙', fieldCountLabel: '野战 36 兵（另驻 10 村）vs 24 兵' },
  { id: 'koreans-eupseong-fire-lancer-keep', name: '邑城火矛箭塔', conditionTag: '平地开阔 · 13 射程双塔', aCiv: '高丽', bCiv: '西班牙', fieldCountLabel: '野战 25 兵（另驻 10 名）vs 24 兵' },
  {
    id: 'saxons-retainer-double-keep',
    name: '双箭塔盾墙扈从',
    conditionTag: '平地开阔 · 对手拉扯',
    aCiv: '撒克逊人',
    bCiv: '不列颠',
    fieldCountLabel: '野战 30 兵（另驻 10 名）vs 55 兵',
    note: '含箭矢随机掷骰，默认单局与多局均值可能存在自然差异。',
  },
  { id: 'spanish-supremacy-villager-keep', name: '霸权村民拆迁塔阵', conditionTag: '平地开阔 · 双塔驻村民', aCiv: '西班牙', bCiv: '西班牙', fieldCountLabel: '野战 65 村（另驻 10 村）vs 24 兵' },
  { id: 'byzantines-greek-fire-bbt', name: '希腊之火溅射炮塔', conditionTag: '平地开阔 · 双炮塔无驻军', aCiv: '拜占庭', bCiv: '西班牙', fieldCountLabel: '野战 24 兵（另 2 座炮塔）vs 24 兵' },
  { id: 'high-ground-monaspa', name: '高地反杀', conditionTag: 'A 占高地', aCiv: '格鲁吉亚', bCiv: '印度斯坦', fieldCountLabel: '野战 36 兵 vs 33 兵' },
  { id: 'choke-scorpion', name: '窄口穿透', conditionTag: '窄口 4.0 格', aCiv: '罗马', bCiv: '法兰克', fieldCountLabel: '野战 36 兵 vs 28 兵' },
  { id: 'split-stagger-arb', name: '分侧散阵', conditionTag: '仅 A 散阵', aCiv: '不列颠', bCiv: '凯尔特', fieldCountLabel: '野战 40 兵 vs 31 兵' },
  {
    id: 'rear-aura-caocao',
    name: '后排光环',
    conditionTag: '平地开阔 · 曹操末行',
    aCiv: '魏',
    bCiv: '法兰克',
    fieldCountLabel: '野战 100 兵 vs 56 兵',
    note: '曹操位于输入末行，近战站位仍在虎豹骑与鲜卑掠骑兵之后。',
  },
  { id: 'bleed-reflect', name: '流血与反伤', conditionTag: '平地开阔', aCiv: '契丹', bCiv: '条顿', fieldCountLabel: '野战 30 兵 vs 22 兵' },
  { id: 'front-crenellations-castle', name: '阵前开垛口堡垒', conditionTag: '平地开阔 · 含阵前城堡', aCiv: '条顿', bCiv: '法兰克', fieldCountLabel: '野战 20 兵（另驻 10 名）vs 40 兵' },
  {
    id: 'fortified-church-push',
    name: '强化教堂推进',
    conditionTag: '平地开阔 · 1 教堂存 3 圣物（无箭塔）',
    aCiv: '格鲁吉亚',
    bCiv: '法兰克',
    fieldCountLabel: '野战 20 兵（另存 3 圣物）vs 25 兵',
    note: '与趣味版（5 圣物＋斯万箭塔＋25 莫纳斯帕）配置不同，勿同名混淆。',
  },
];

const DEFAULT_MIX_URL = buildMixedDuelHash(
  { civ: 'Franks', age: '4', techs: ['39', '67', '81', '68', '82', '75', '80'], rows: [{ uid: '569', qty: '10' }] },
  { civ: 'Japanese', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'], rows: [{ uid: '359', qty: '10' }] },
);

const MALIANS_FUN_URL = '/formations?civ=Malians&mode=fun&route=malians-fun-tigui-tc-push';
const OVERWRITE_TEXT =
  '载入将替换当前 A、B 双方配置（含建筑、驻军与科技）与战场环境并立即推演，可撤销恢复。双方均为帝王时代满战斗科技，未列建筑即纯野战，未标散阵即标准阵。';
const BPENDING_TEXT = '将覆盖刚带入的 A 方阵地，撤销可还原';

const VIEWPORTS = [
  { width: 1440, height: 980 },
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 800 },
] as const;

async function installWorkerSpy(page: Page) {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    const w = window as unknown as { __mixPresetWorkerMsgs?: number };
    w.__mixPresetWorkerMsgs = 0;
    class SpyWorker extends NativeWorker {
      override postMessage(message: unknown, transfer?: Transferable[]) {
        w.__mixPresetWorkerMsgs = (w.__mixPresetWorkerMsgs ?? 0) + 1;
        if (transfer) super.postMessage(message, transfer);
        else super.postMessage(message);
      }
    }
    Object.defineProperty(window, 'Worker', { value: SpyWorker, configurable: true, writable: true });
  });
}

async function readSnapshot(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __mixPresetWorkerMsgs?: number };
    return {
      hash: window.location.hash,
      workerMsgs: w.__mixPresetWorkerMsgs ?? 0,
      resultTitle: document.querySelector('#mix-result-title')?.textContent?.trim() ?? '',
      stickyText: document.querySelector('aside.duel-sticky')?.textContent?.trim() ?? '',
      envSummary: document.querySelector('[data-t="duel-env-summary"]')?.textContent?.trim() ?? '',
      compareA: document.querySelector('[data-t="mix-compare-a"]')?.textContent?.trim() ?? '',
      compareB: document.querySelector('[data-t="mix-compare-b"]')?.textContent?.trim() ?? '',
    };
  });
}

async function measureConfirmGeometry(page: Page, presetId: string, bPending: boolean) {
  return page.evaluate(
    ([id, pending]) => {
      const topbar = document.querySelector('header.topbar');
      const sticky = document.querySelector<HTMLElement>('aside.duel-sticky');
      const confirm = document.querySelector<HTMLElement>('[data-t="mix-presets-confirm"]');
      const loadBtn = document.querySelector<HTMLElement>(`[data-t="mix-preset-load-${id}"]`);
      const overwrite = document.getElementById('mix-presets-overwrite-note');
      const bpWarn = document.getElementById('mix-presets-bpending-note');
      const radios = [...document.querySelectorAll<HTMLElement>('[data-t^="mix-preset-item-"]')];
      if (!confirm || !loadBtn || !overwrite) throw new Error('missing confirm elements');
      const safeTop = (topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0) + 12;
      const stickyRect = sticky && sticky.getBoundingClientRect().height > 0 ? sticky.getBoundingClientRect() : null;
      const safeBottom = (stickyRect ? Math.min(window.innerHeight, stickyRect.top) : window.innerHeight) - 12;
      const cr = confirm.getBoundingClientRect();
      const lr = loadBtn.getBoundingClientRect();
      const or = overwrite.getBoundingClientRect();
      const br = bpWarn?.getBoundingClientRect() ?? null;
      const rowTops = new Set(radios.map((el) => Math.round(el.getBoundingClientRect().top)));
      const cols = new Set(radios.map((el) => Math.round(el.getBoundingClientRect().left)));
      const minFontPx = Math.min(
        ...[...confirm.querySelectorAll<HTMLElement>('h3, p, span, button')]
          .filter((el) => el.getBoundingClientRect().height > 0 && el.textContent?.trim())
          .map((el) => parseFloat(getComputedStyle(el).fontSize)),
      );
      const minBtn = [...document.querySelectorAll<HTMLElement>('#mix-presets-panel button')]
        .filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0)
        .map((el) => {
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const hit = cx >= 0 && cx < window.innerWidth && cy >= 0 && cy < window.innerHeight ? document.elementFromPoint(cx, cy) : null;
          return {
            t: el.getAttribute('data-t') ?? '',
            w: r.width,
            h: r.height,
            hitOk: r.top >= safeTop - 13 && r.bottom <= safeBottom + 13 ? Boolean(hit && el.contains(hit)) : true,
          };
        });
      const loadCenterHit = (() => {
        const hit = document.elementFromPoint(lr.left + lr.width / 2, lr.top + lr.height / 2);
        return Boolean(hit && loadBtn.contains(hit));
      })();
      const backBtn = document.querySelector<HTMLElement>('[data-t="mix-presets-back"]');
      const backCenteredOk = (() => {
        if (!backBtn || getComputedStyle(backBtn).display === 'none') return true;
        const br2 = backBtn.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(backBtn);
        const tr = range.getBoundingClientRect();
        return Math.abs((tr.top + tr.bottom) / 2 - (br2.top + br2.bottom) / 2) <= 2;
      })();
      return {
        safeTop,
        safeBottom,
        confirmTop: cr.top,
        confirmBottom: cr.bottom,
        loadBottom: lr.bottom,
        overwriteDist: Math.round(lr.top - or.top),
        bpDist: pending && br ? Math.round(lr.top - br.top) : null,
        rowCount: rowTops.size,
        colCount: cols.size,
        minFontPx,
        minBtnH: Math.min(...minBtn.map((b) => b.h)),
        minBtnW: Math.min(...minBtn.map((b) => b.w)),
        allVisibleBtnHit: minBtn.every((b) => b.hitOk),
        loadCenterHit,
        backCenteredOk,
        bottomClearance: Math.round((stickyRect ? stickyRect.top : window.innerHeight) - lr.bottom),
      };
    },
    [presetId, bPending] as const,
  );
}

test('AC1–AC3: 12 组预设逐项只读零副作用、特例守恒与 aria-describedby 零悬空', async ({ page }) => {
  test.setTimeout(120_000);
  await installWorkerSpy(page);

  // 常规双侧态
  await openRoute(page, DEFAULT_MIX_URL, '[data-testid="mixed-result"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await expect(page.locator('[data-t="mix-presets-toggle"]')).toBeFocused();
  await expect(page.locator('[data-t="mix-presets-panel"] [role="radio"]')).toHaveCount(12);
  await expect(page.locator('[data-t="mix-preset-item-malians-tigui-tc-push"]')).toHaveAttribute('aria-checked', 'true');

  const before = await readSnapshot(page);
  for (const preset of EXPECTED_PRESETS) {
    await page.locator(`[data-t="mix-preset-item-${preset.id}"]`).click();
    await expect(page.locator('#mix-presets-confirm-title')).toHaveText(preset.name);
    const confirm = page.locator('[data-t="mix-presets-confirm"]');
    await expect(confirm).toContainText('尚未载入');
    await expect(confirm).toContainText(preset.conditionTag);
    await expect(confirm.locator('.mix-preset-side.is-a')).toContainText(`A${preset.aCiv}`);
    await expect(confirm.locator('.mix-preset-side.is-b')).toContainText(`B${preset.bCiv}`);
    await expect(confirm).toContainText(preset.fieldCountLabel);
    if (preset.note) await expect(confirm).toContainText(preset.note);
    await expect(confirm).toContainText(OVERWRITE_TEXT);
    await expect(confirm).toContainText('页面与底栏战果仍属原局');
    await expect(confirm).toContainText('A 法兰克 vs B 日本');
    await expect(confirm).not.toContainText(/获胜|胜率|存活/);
    const loadBtn = page.locator(`[data-t="mix-preset-load-${preset.id}"]`);
    await expect(page.locator('[data-t^="mix-preset-load-"]')).toHaveCount(1);
    await expect(loadBtn).toHaveText(`载入${preset.name}`);
    await expect(loadBtn).toHaveAttribute('aria-describedby', 'mix-presets-origin mix-presets-overwrite-note');
    await expect(page.locator('[data-t="mix-presets-bpending-warn"]')).toHaveCount(0);
    expect(await readSnapshot(page), `zero side-effects for ${preset.id}`).toEqual(before);
  }

  // 马里趣味阵地 bPending 态
  await openRoute(page, MALIANS_FUN_URL, '[data-testid="fm-fun-duel-link"]', { viewport: { width: 1280, height: 900 } });
  await page.getByTestId('fm-fun-duel-link').click();
  await expect(page).toHaveURL(/#\/duel\?.*m=mix/);
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();
  await page.locator('[data-t="mix-presets-toggle"]').click();
  const beforePending = await readSnapshot(page);
  for (const preset of EXPECTED_PRESETS) {
    await page.locator(`[data-t="mix-preset-item-${preset.id}"]`).click();
    const confirm = page.locator('[data-t="mix-presets-confirm"]');
    await expect(confirm).toContainText('当前仅带入 A 方（马里），B 方待配置，尚无战果。');
    await expect(page.locator('[data-t="mix-presets-bpending-warn"]')).toHaveText(BPENDING_TEXT);
    await expect(page.locator(`[data-t="mix-preset-load-${preset.id}"]`)).toHaveAttribute(
      'aria-describedby',
      'mix-presets-origin mix-presets-overwrite-note mix-presets-bpending-note',
    );
    expect(await readSnapshot(page), `bPending zero side-effects for ${preset.id}`).toEqual(beforePending);
  }
});

test('AC1/AC2/AC4: 四宽双主题 2x6 目录、视口对齐、底栏净空、距离实测与 Axe 零违规', async ({ page }) => {
  test.setTimeout(180_000);
  for (const vp of VIEWPORTS) {
    await openRoute(page, DEFAULT_MIX_URL, '[data-testid="mixed-result"]', { viewport: vp, theme: 'light', waitFonts: true });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      const toggle = page.locator('[data-t="mix-presets-toggle"]');
      if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
      await toggle.click();
      await page.locator('[data-t="mix-preset-item-fortified-church-push"]').click();
      await page.waitForTimeout(120);

      const m = await measureConfirmGeometry(page, 'fortified-church-push', false);
      const label = `regular ${vp.width}x${vp.height} ${theme}`;
      console.log('GEO', label, JSON.stringify({ overwriteDist: m.overwriteDist, bottomClearance: m.bottomClearance, confirmTop: Math.round(m.confirmTop), confirmBottom: Math.round(m.confirmBottom), safeTop: Math.round(m.safeTop), safeBottom: Math.round(m.safeBottom), minFontPx: m.minFontPx, minBtnH: m.minBtnH }));
      expect(m.rowCount, `${label} rows`).toBe(6);
      expect(m.colCount, `${label} cols`).toBe(2);
      expect(m.minFontPx, `${label} min font`).toBeGreaterThanOrEqual(12);
      expect(m.minBtnH, `${label} min btn H`).toBeGreaterThanOrEqual(44);
      expect(m.minBtnW, `${label} min btn W`).toBeGreaterThanOrEqual(44);
      expect(m.loadCenterHit, `${label} load hit`).toBe(true);
      expect(m.allVisibleBtnHit, `${label} visible btn hit`).toBe(true);
      expect(m.backCenteredOk, `${label} back btn centered`).toBe(true);
      expect(m.confirmTop, `${label} confirm top >= safeTop`).toBeGreaterThanOrEqual(m.safeTop - 1);
      expect(m.confirmBottom, `${label} confirm bottom <= safeBottom`).toBeLessThanOrEqual(m.safeBottom + 1);
      expect(m.bottomClearance, `${label} bottom clearance`).toBeGreaterThanOrEqual(12);
      expect(m.overwriteDist, `${label} overwrite note close to load`).toBeLessThanOrEqual(140);
      await expectNoHorizontalOverflow(page, label);
      await expectNoWrappedNums(page, '#mix-presets-panel', `${label} num.nw`);
      await expectAxeClean(page, { include: '[data-testid="mix-quick-load-bar"]', tags: AXE_WCAG21, label: `${label} axe` });
    }
  }

  // 马里 bPending 四宽双主题核验专有提醒紧邻主按钮、命中与底部净空
  for (const vp of VIEWPORTS) {
    await openRoute(page, MALIANS_FUN_URL, '[data-testid="fm-fun-duel-link"]', { viewport: vp, theme: 'light', waitFonts: true });
    await page.getByTestId('fm-fun-duel-link').click();
    await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      const toggle = page.locator('[data-t="mix-presets-toggle"]');
      if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
      await toggle.click();
      await page.locator('[data-t="mix-preset-item-fortified-church-push"]').click();
      await page.waitForTimeout(120);
      const m = await measureConfirmGeometry(page, 'fortified-church-push', true);
      const label = `bpending ${vp.width}x${vp.height} ${theme}`;
      console.log('GEO', label, JSON.stringify({ overwriteDist: m.overwriteDist, bpDist: m.bpDist, bottomClearance: m.bottomClearance, confirmTop: Math.round(m.confirmTop), confirmBottom: Math.round(m.confirmBottom), safeTop: Math.round(m.safeTop), safeBottom: Math.round(m.safeBottom), minFontPx: m.minFontPx, minBtnH: m.minBtnH }));
      expect(m.bpDist, `${label} bpending warn close`).toBeLessThanOrEqual(90);
      expect(m.loadCenterHit, `${label} load hit`).toBe(true);
      expect(m.allVisibleBtnHit, `${label} visible btn hit`).toBe(true);
      expect(m.backCenteredOk, `${label} back btn centered`).toBe(true);
      expect(m.confirmTop, `${label} top`).toBeGreaterThanOrEqual(m.safeTop - 1);
      expect(m.confirmBottom, `${label} bottom`).toBeLessThanOrEqual(m.safeBottom + 1);
      await expectNoHorizontalOverflow(page, label);
      await expectNoWrappedNums(page, '#mix-presets-panel', `${label} num.nw`);
      await expectAxeClean(page, { include: '[data-testid="mix-quick-load-bar"]', tags: AXE_WCAG21, label: `${label} axe` });
    }
  }
});

test('AC4: 双路径载入推演与单步恢复、stale/无效态辨识、键盘导航与稳态弹窗互斥', async ({ page }) => {
  test.setTimeout(120_000);
  // 1) 默认双侧 -> 载入强化教堂推进 -> 回执不断行获焦 -> 撤销还原原 URL 与战果
  await openRoute(page, DEFAULT_MIX_URL, '[data-testid="mixed-result"]', { viewport: { width: 390, height: 844 } });
  const origHash = await page.evaluate(() => window.location.hash);
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await page.locator('[data-t="mix-preset-item-fortified-church-push"]').click();
  await page.locator('[data-t="mix-preset-load-fortified-church-push"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toBeFocused();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toContainText('已载入强化教堂推进');
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toContainText('已开始推演。');
  await expectNoWrappedNums(page, '[data-t="mix-preset-receipt"]', 'receipt num.nw 390');
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('法兰克', { timeout: 20_000 });
  await page.locator('[data-t="mix-preset-undo"]').click();
  await expect(page.locator('[data-t="mix-presets-toggle"]')).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe(origHash);
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('A 方', { timeout: 20_000 });

  // 2) 连续载入仅保留最近一步撤销，且手动编辑清空回执并保焦点
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await page.locator('[data-t="mix-preset-item-fortified-church-push"]').click();
  await page.locator('[data-t="mix-preset-load-fortified-church-push"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toContainText('已载入强化教堂推进');
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await page.locator('[data-t="mix-preset-item-high-ground-monaspa"]').click();
  await page.locator('[data-t="mix-preset-load-high-ground-monaspa"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toContainText('已载入高地反杀');
  await page.locator('[data-t="mix-preset-undo"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toHaveCount(0);
  await expect(page.locator('[data-t="mix-compare-a"]')).toContainText('格鲁吉亚');
  await expect(page.locator('[data-t="mix-compare-b"]')).toContainText('法兰克');
  await page.locator('#mix-compare-edit-a').click();
  const editQty = page.locator('#mix-a-qty-0');
  await editQty.fill('19');
  await expect(editQty).toBeFocused();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toHaveCount(0);

  // 3) 马里 bPending -> 载入强化教堂推进 -> 撤销还原 Malians 且无 mb=、无战果、无底栏
  await openRoute(page, MALIANS_FUN_URL, '[data-testid="fm-fun-duel-link"]', { viewport: { width: 390, height: 844 } });
  await page.getByTestId('fm-fun-duel-link').click();
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();
  const maliansHash = await page.evaluate(() => window.location.hash);
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await page.locator('[data-t="mix-preset-item-fortified-church-push"]').click();
  await page.locator('[data-t="mix-preset-load-fortified-church-push"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toBeFocused();
  await page.locator('[data-t="mix-preset-undo"]').click();
  await expect(page.locator('[data-t="mix-presets-toggle"]')).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe(maliansHash);
  expect(hashParams(page).has('mb')).toBe(false);
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(page.locator('aside.duel-sticky')).toHaveCount(0);

  // 3) 键盘：Tab 序、方向键循环/Home/End、Enter/Space 只选中、返回目录与 Esc 收起回焦
  await openRoute(page, DEFAULT_MIX_URL, '[data-testid="mixed-result"]', { viewport: { width: 390, height: 844 } });
  await page.locator('#duel-mode-mix').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.mix-rules > details > summary')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('mix-steady-load-trigger')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-t="mix-presets-toggle"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-t="mix-presets-panel"]')).toBeVisible();
  await expect(page.locator('[data-t="mix-presets-toggle"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-t="mix-presets-close"]')).toBeFocused();
  await page.keyboard.press('Tab');
  const firstRadio = page.locator('[data-t="mix-preset-item-malians-tigui-tc-push"]');
  await expect(firstRadio).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-t="mix-preset-item-koreans-eupseong-fire-lancer-keep"]')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[data-t="mix-preset-item-spanish-supremacy-villager-keep"]')).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.locator('[data-t="mix-preset-item-fortified-church-push"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-t="mix-presets-panel"]')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.locator('[data-t="mix-presets-panel"]')).toBeVisible();
  await page.keyboard.press('Home');
  await expect(firstRadio).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('[data-t="mix-preset-item-front-crenellations-castle"]')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-t="mix-preset-load-fortified-church-push"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-t="mix-presets-back"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-t="mix-preset-item-fortified-church-push"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-t="mix-presets-panel"]')).toHaveCount(0);
  await expect(page.locator('[data-t="mix-presets-toggle"]')).toBeFocused();

  // 4) 手改后 stale 状态辨识与无效数量 none 状态辨识
  await page.locator('#mix-compare-edit-a').click();
  await page.locator('#mix-a-qty-0').fill('11');
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await expect(page.locator('#mix-presets-origin')).toHaveText('当前配置已修改，需重新计算，暂无有效战果。');
  await page.locator('[data-t="mix-presets-close"]').click();
  await expect(page.locator('[data-t="mix-presets-toggle"]')).toBeFocused();

  const invalidUrl = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '0' }] },
    { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }] },
  );
  await openRoute(page, invalidUrl, '[data-t="mix-presets-toggle"]', { viewport: { width: 390, height: 844 } });
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await expect(page.locator('#mix-presets-origin')).toHaveText('当前配置暂无有效战果。');

  // 5) 稳态弹窗互斥
  await page.getByTestId('mix-steady-load-trigger').click();
  await expect(page.getByTestId('mix-steady-modal')).toBeVisible();
  await expect(page.locator('#mix-steady-modal-title')).toBeFocused();
  await expect(page.locator('[data-t="mix-presets-panel"]')).toHaveCount(0);
});
