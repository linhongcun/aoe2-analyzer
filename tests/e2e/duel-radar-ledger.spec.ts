/**
 * issue 2586：地形/建筑摆位敏感度雷达、分侧散阵、二期机制贡献账本、炮塔 4 态增弹提示、
 * 光环置后提醒与混编 7 组高光战术预设端到端回归。
 */
import { AXE_WCAG21, buildMixedDuelHash, ensureDuelSideExpanded } from './helpers/duel';
import { pickEntityOption } from './helpers/entityPicker';
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  hashParams,
  openRoute,
  test,
} from './helpers/journey';

test.describe('issue 2586: 三路径首屏零插入与 390x844 同屏', () => {
  const cases = [
    { name: '莫纳斯帕平地群战', url: '/duel?m=w&a=1805.Georgians.4.f&b=207.Hindustanis.4.f&bud=4000' },
    { name: '罗马重型弩炮窄口', url: '/duel?m=n&a=542.Romans.4.f&b=569.Franks.4.f&na=36&nb=28&tf=c' },
    { name: '凯尔特中投友伤关闭', url: '/duel?m=n&a=550.Celts.4.f&b=569.Franks.4.f&na=6&nb=25&ff=0' },
    { name: '格鲁吉亚 1v1', url: '/duel?m=1&a=1805.Georgians.4.f&b=207.Hindustanis.4.f' },
    {
      name: '混编含阵前城堡',
      url: buildMixedDuelHash(
        {
          civ: 'Teutons',
          age: '4',
          techs: ['11'],
          rows: [{ uid: '554', qty: '20' }],
          buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '554', qty: '10', entry: 'enter' }] }],
        },
        { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '40' }] },
      ),
    },
  ];

  for (const c of cases) {
    test(`390x844 胜负头与回放之间零插入且播放控件同屏可见：${c.name}`, async ({ page }) => {
      await openRoute(page, c.url, '[data-t="battle-replay"]', { viewport: { width: 390, height: 844 } });
      // 真实点击底部「看结果」（.duel-sticky-jump），严禁手动补滚，仅等待原生平滑滚动落稳
      const stickyJump = page.locator('.duel-sticky-jump');
      await expect(stickyJump).toBeVisible();
      await stickyJump.click();
      await expect
        .poll(
          async () => {
            const y1 = await page.evaluate(() => window.scrollY);
            await page.waitForTimeout(120);
            const y2 = await page.evaluate(() => window.scrollY);
            return y1 === y2 && (await page.evaluate(() => {
              const h = document.querySelector('[data-t="duel-outcome-head"]');
              return h ? h.getBoundingClientRect().top : 9999;
            })) < 180;
          },
          { timeout: 5_000 },
        )
        .toBe(true);
      // 校验 DuelOutcomeHeader 的紧邻兄弟元素就是 BattleReplay（零块级插入）
      const nextIsReplay = await page.evaluate(() => {
        const header = document.querySelector('[data-t="duel-outcome-head"]');
        if (!header || !header.nextElementSibling) return false;
        return header.nextElementSibling.matches('[data-t="battle-replay"]');
      });
      expect(nextIsReplay, `${c.name}: header and replay must be adjacent`).toBe(true);

      // 校验账本 [data-t="pk-modeled-card"]（若存在）在 BattleReplay 下方
      const ledgerBelow = await page.evaluate(() => {
        const replay = document.querySelector('[data-t="battle-replay"]');
        const ledger = document.querySelector('[data-t="pk-modeled-card"]');
        if (!replay || !ledger) return true;
        return Boolean(replay.compareDocumentPosition(ledger) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      expect(ledgerBelow).toBe(true);

      // 不额外 scrollIntoView，直接测视口内全部 5 个播放控件底边 <= 844px
      const controlBottom = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('[data-t="battle-replay"] .br-controls button'));
        return btns.length ? Math.max(...btns.map((b) => b.getBoundingClientRect().bottom)) : 0;
      });
      expect(controlBottom).toBeGreaterThan(0);
      expect(controlBottom).toBeLessThanOrEqual(844);
      await expect(page.locator('#duel')).not.toContainText('本机计算耗时');
    });
  }
});

test('雷达扫描反转、点播切换、返回基准与主动改参清空（含零 computeMs）', async ({ page }) => {
  await openRoute(page, '/duel?m=w&a=1805.Georgians.4.f&b=207.Hindustanis.4.f&bud=4000', '[data-t="duel-radar-scan"]', {
    viewport: { width: 1280, height: 900 },
  });
  await page.evaluate(() => {
    (window as { __armRadarFault?: boolean }).__armRadarFault = true;
  });
  await page.locator('[data-t="duel-radar-scan"]').click();
  await expect(page.locator('[data-t="duel-radar-table"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-t="duel-radar-row-std-el-a"]')).toContainText('反转', { timeout: 20_000 });

  // 点播 A 高地行 -> 更新 URL 与当前标记
  await page.locator('[data-t="duel-radar-row-std-el-a"] button').click();
  await expect.poll(() => hashParams(page).get('el')).toBe('a');
  await expect(page.locator('[data-t="duel-radar-row-std-el-a"]')).toHaveAttribute('data-current', '1');
  await expect(page.locator('[data-t="duel-radar-restore"]')).toBeVisible();

  // 返回扫描前原配置
  await page.locator('[data-t="duel-radar-restore"]').click();
  await expect.poll(() => hashParams(page).get('el')).toBeNull();
  await expect(page.locator('[data-t="duel-radar-row-std-flat"]')).toHaveAttribute('data-current', '1');

  // 主动改参清表
  await page.locator('[data-t="duel-env-el-b"]').click();
  await expect(page.locator('[data-t="duel-radar-table"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-radar-notice"]')).toContainText('配置已更改');
  await expect(page.locator('#duel')).not.toContainText('computeMs');
  await expectAxeClean(page, AXE_WCAG21);
});

test('分侧散阵 tf=c&sf=a 正交、互换翻转 sf=b 与旧 tf=s 规范化', async ({ page }) => {
  await openRoute(page, '/duel?m=n&a=492.Britons.4.f&b=550.Celts.4.f&na=20&nb=4&tf=s', '[data-t="battle-replay"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect.poll(() => hashParams(page).get('sf')).toBe('ab');
  await expect.poll(() => hashParams(page).get('tf')).toBeNull();
  await expect(page.locator('[data-t="duel-env-sf-a"]')).toBeChecked();
  await expect(page.locator('[data-t="duel-env-sf-b"]')).toBeChecked();

  // 取消 B 散阵并切窄口
  await page.locator('[data-t="duel-env-sf-b"]').uncheck();
  await page.locator('[data-t="duel-env-tf-chokepoint"]').click();
  await expect.poll(() => hashParams(page).get('sf')).toBe('a');
  await expect.poll(() => hashParams(page).get('tf')).toBe('c');

  // 互换双方应翻转 sf=a -> sf=b
  await page.locator('#duel .duel-swap').click();
  await expect.poll(() => hashParams(page).get('sf')).toBe('b');
  await expect.poll(() => hashParams(page).get('tf')).toBe('c');
});

test('混编顶栏 Tab 直达规则、7 组高光预设载入/撤销、光环移位与炮塔 4 态提示', async ({ page }) => {
  const url = buildMixedDuelHash(
    {
      civ: 'Wei',
      age: '4',
      techs: ['1062'],
      rows: [{ uid: '1954', qty: '1' }, { uid: '1951', qty: '20' }],
    },
    {
      civ: 'Byzantines',
      age: '4',
      techs: [],
      rows: [{ uid: '569', qty: '20' }],
      buildings: [{ bid: '236', pos: 'rear', garrison: [{ uid: '5', qty: '5', entry: 'enter' }] }],
    },
    { seed: 7777 },
  );
  await openRoute(page, url, '[data-testid="mixed-duel"]', { viewport: { width: 1280, height: 900 } });

  // Tab 从 #duel-mode-mix 永远直达 .mix-rules > details > summary
  await page.locator('#duel-mode-mix').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.mix-rules > details > summary')).toBeFocused();

  // 拜占庭炮塔驻 5 火枪 -> 上限锁定提示
  await ensureDuelSideExpanded(page, 'b', 'mix');
  await page.locator('[data-t="mix-b-bldg-slot-0"] .mix-bldg-summary-btn').click();
  await expect(page.locator('[data-t="mix-b-bldg-volley-hint-0"]')).toContainText('齐射上限为 1，驻军不增弹');

  // 曹操位于第 1 行 -> 光环置后温和提示与移至近战末行（保留自定义种子 7777）
  await expect(page.locator('[data-t="mix-a-aura-hint-0"]')).toBeVisible();
  await page.locator('[data-t="mix-a-aura-move-0"]').click();
  await expect.poll(() => hashParams(page).get('seed')).toBe('7777');
  await expect(page.locator('[data-t="mix-a-aura-hint-0"]')).toHaveCount(0);

  // 展开高光预设 -> 12 组 -> 载入预设 2（罗马 36 重型弩炮 vs 法兰克 28 游侠）-> 回执获焦 -> 首次编辑不抢焦点 -> 连载第二份 -> 撤销回焦
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await expect(page.locator('[data-t="mix-presets-panel"] [data-t^="mix-preset-item-"]')).toHaveCount(12);
  await page.locator('[data-t="mix-preset-item-choke-scorpion"]').click();
  await page.locator('[data-t="mix-preset-load-choke-scorpion"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toContainText('已载入窄口穿透');
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toBeFocused();
  await expect(page.locator('[data-t="battle-replay"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-t="mix-preset-undo"]')).toBeVisible();

  // R1 P1-6: 载入后首次编辑数量 36 -> 3 -> 暂停 -> 4，焦点必须留在输入框且值为 34
  await ensureDuelSideExpanded(page, 'a', 'mix');
  const qtyInput = page.locator('#mix-a-qty-0');
  await qtyInput.click();
  await qtyInput.press('ControlOrMeta+a');
  await page.keyboard.type('3');
  await page.waitForTimeout(300);
  await expect(qtyInput).toBeFocused();
  await page.keyboard.type('4');
  await expect(qtyInput).toHaveValue('34');
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toHaveCount(0);

  // 连续载入两份预设 -> 第二份回执获焦 -> 撤销后回到快捷入口
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await page.locator('[data-t="mix-preset-item-choke-scorpion"]').click();
  await page.locator('[data-t="mix-preset-load-choke-scorpion"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toBeFocused();
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await page.locator('[data-t="mix-preset-item-high-ground-monaspa"]').click();
  await page.locator('[data-t="mix-preset-load-high-ground-monaspa"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toContainText('已载入高地反杀');
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toBeFocused();
  await page.locator('[data-t="mix-preset-undo"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toHaveCount(0);
  await expect(page.locator('[data-t="mix-presets-toggle"]')).toBeFocused();

  // 360 宽浅深双主题零溢出
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoHorizontalOverflow(page, '360 light');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await expectNoHorizontalOverflow(page, '360 dark');
  await expectAxeClean(page, AXE_WCAG21);
});

test('R1 P1-1: 混编雷达点播窄口反转行后保留整张表、当前行与返回基准入口', async ({ page }) => {
  const url = buildMixedDuelHash(
    { civ: 'Romans', age: '4', techs: [], rows: [{ uid: '542', qty: '36' }] },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '28' }] },
  );
  await openRoute(page, url, '[data-t="duel-radar-scan"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('[data-t="duel-radar-scan"]').click();
  await expect(page.locator('[data-t="duel-radar-row-std-choke"]')).toContainText('反转', { timeout: 20_000 });
  await page.locator('[data-t="duel-radar-row-std-choke"] button').click();
  await expect.poll(() => hashParams(page).get('tf')).toBe('c');
  await expect(page.locator('[data-t="duel-radar-table"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-radar-row-std-choke"]')).toHaveAttribute('data-current', '1');
  await expect(page.locator('[data-t="duel-radar-restore"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-radar-notice"]')).toHaveCount(0);
});

test('R1 P1-3: 群战窄口下依次切 A/B 散阵并取消最后一侧时保留 tf=c', async ({ page }) => {
  await openRoute(page, '/duel?m=n&a=542.Romans.4.f&b=569.Franks.4.f&na=36&nb=28&tf=c', '[data-t="duel-env-sf-a"]', {
    viewport: { width: 1280, height: 900 },
  });
  await page.locator('[data-t="duel-env-sf-a"]').check();
  await expect.poll(() => hashParams(page).get('sf')).toBe('a');
  await page.locator('[data-t="duel-env-sf-b"]').check();
  await expect.poll(() => hashParams(page).get('sf')).toBe('ab');
  await page.locator('[data-t="duel-env-sf-a"]').uncheck();
  await expect.poll(() => hashParams(page).get('sf')).toBe('b');
  await page.locator('[data-t="duel-env-sf-b"]').uncheck();
  await expect.poll(() => hashParams(page).get('sf')).toBeNull();
  await expect.poll(() => hashParams(page).get('tf')).toBe('c');
});

test('R1 P1-2: 雷达扫描期间失败行重试按钮禁用，扫描结束后双失败行依次重试均恢复完成', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    let failedCount = 0;
    let delayedOnce = false;
    class RadarRetryWorker extends EventTarget {
      private native: Worker;
      private pendingTimer: number | null = null;
      constructor(url: string | URL, opts?: WorkerOptions) {
        super();
        this.native = new NativeWorker(url, opts);
        this.native.addEventListener('message', (e) => this.dispatchEvent(new MessageEvent('message', { data: e.data })));
        this.native.addEventListener('error', (e) => this.dispatchEvent(new ErrorEvent('error', { message: e.message })));
      }
      postMessage(msg: unknown, transfer?: Transferable[]) {
        const req = msg as { type?: string; runId?: number } | null;
        const armed = Boolean((window as { __armRadarFault?: boolean }).__armRadarFault);
        if (armed && req?.type === 'run' && failedCount < 2) {
          failedCount++;
          const runId = req.runId ?? 0;
          this.pendingTimer = window.setTimeout(() => {
            this.pendingTimer = null;
            this.dispatchEvent(new MessageEvent('message', { data: { type: 'error', runId, message: '注入失败' } }));
          }, 40);
          return;
        }
        if (armed && req?.type === 'run' && !delayedOnce) {
          delayedOnce = true;
          this.pendingTimer = window.setTimeout(() => {
            this.pendingTimer = null;
            if (transfer) this.native.postMessage(msg, transfer);
            else this.native.postMessage(msg);
          }, 600);
          return;
        }
        if (transfer) this.native.postMessage(msg, transfer);
        else this.native.postMessage(msg);
      }
      terminate() {
        if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
        this.pendingTimer = null;
        this.native.terminate();
      }
    }
    Object.defineProperty(window, 'Worker', { value: RadarRetryWorker, configurable: true, writable: true });
  });

  await openRoute(page, '/duel?m=w&a=1805.Georgians.4.f&b=207.Hindustanis.4.f&bud=4000', '[data-t="duel-radar-scan"]', {
    viewport: { width: 1280, height: 900 },
  });
  await page.evaluate(() => {
    (window as { __armRadarFault?: boolean }).__armRadarFault = true;
  });
  await page.locator('[data-t="duel-radar-scan"]').click();
  // 首个失败行出现时扫描仍在进行，其重试按钮必须 disabled
  const firstRetry = page.locator('[data-t="duel-radar-retry-std-el-a"]');
  await expect(firstRetry).toBeVisible({ timeout: 20_000 });
  await expect(firstRetry).toBeDisabled();
  // 等整轮扫描完成（progress 消失，两个失败行均可重试）
  await expect(page.locator('[data-t="duel-radar-progress"]')).toHaveCount(0, { timeout: 25_000 });
  await expect(firstRetry).toBeEnabled();
  await firstRetry.click();
  await expect(page.locator('[data-t="duel-radar-row-std-el-a"]')).toHaveAttribute('data-current', '0', { timeout: 20_000 });
  const secondRetry = page.locator('[data-t="duel-radar-retry-std-el-b"]');
  await expect(secondRetry).toBeEnabled({ timeout: 20_000 });
  await secondRetry.click();
  await expect(page.locator('[data-t="duel-radar-row-std-el-b"]')).toHaveAttribute('data-current', '0', { timeout: 20_000 });
});

test('R1 P1-4/P1-5 & P2-1: 乌鲁米未触发、纯驻军诸葛弩账本与预设 5 账本 360 浅深双主题 Axe 通过', async ({ page }) => {
  // 1 精锐乌鲁米 vs 25 劲弩手 -> 未触发
  await openRoute(page, '/duel?m=n&a=1737.Dravidians.4.f&b=492.Britons.4.f&na=1&nb=25', '[data-t="duel-ledger-disclosure"]', {
    viewport: { width: 1280, height: 900 },
  });
  await page.locator('[data-t="duel-ledger-disclosure"] > summary').click();
  await expect(page.locator('[data-t="duel-ledger-disclosure"] > summary')).toHaveText('收起明细');
  await expect(page.locator('[data-t="duel-ledger-table"]')).toContainText('已启用 · 本局未触发');

  // 中国零野战 + 城堡驻 5 精锐诸葛弩 -> 账本渲染
  const chinaUrl = buildMixedDuelHash(
    { civ: 'Chinese', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '559', qty: '5', entry: 'enter' }] }] },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '1' }] },
  );
  await openRoute(page, chinaUrl, '[data-t="pk-modeled-card"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toBeVisible();

  // 预设 5（流血与反伤）360 浅深双主题展开账本，状态列完整可见且 Axe 全绿
  await openRoute(page, '/duel?m=mix', '[data-t="mix-presets-toggle"]', { viewport: { width: 360, height: 800 } });
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await page.locator('[data-t="mix-preset-item-bleed-reflect"]').click();
  await page.locator('[data-t="mix-preset-load-bleed-reflect"]').click();
  await expect(page.locator('[data-t="duel-ledger-disclosure"]')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-t="duel-ledger-disclosure"] > summary').click();
  await expect(page.locator('[data-t="duel-ledger-disclosure"] > summary')).toHaveText('收起明细');
  await expectNoHorizontalOverflow(page, 'preset 5 ledger 360 light');
  const statusClipped = await page.evaluate(() => {
    const wrap = document.querySelector('.duel-ledger-table-wrap');
    if (!wrap) return true;
    const wr = wrap.getBoundingClientRect().right + 1;
    return Array.from(wrap.querySelectorAll('.duel-ledger-status')).some((el) => el.getBoundingClientRect().right > wr);
  });
  expect(statusClipped).toBe(false);
  await expectAxeClean(page, AXE_WCAG21);

  await page.evaluate(() => {
    localStorage.setItem('aoe2-theme', 'dark');
    document.documentElement.dataset.theme = 'dark';
  });
  await page.waitForTimeout(350);
  await expectNoHorizontalOverflow(page, 'preset 5 ledger 360 dark');
  await expectAxeClean(page, AXE_WCAG21);
});

test('issue 2584 与 2586 实连：单快捷条顺序/互斥/Tab 与稳态到高光到雷达点播到恢复原配置到切回原规模全链路', async ({ page }) => {
  test.setTimeout(120_000);
  const url = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: ['67'], rows: [{ uid: '569', qty: '10' }] },
    { civ: 'Britons', age: '4', techs: ['199'], rows: [{ uid: '359', qty: '10' }] },
  );
  await openRoute(page, url, '[data-testid="mix-quick-load-bar"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('fieldset.mix-editor-fieldset')).toBeAttached();

  // 唯一共享 .mix-quick-load-bar 位于 MixedRules 下、fieldset.mix-editor-fieldset 上，顺序为 稳态 -> 高光
  await expect(page.locator('.mix-quick-load-bar')).toHaveCount(1);
  const barMeta = await page.evaluate(() => {
    const rules = document.querySelector('.mix-rules');
    const bar = document.querySelector('.mix-quick-load-bar');
    const fs = document.querySelector('fieldset.mix-editor-fieldset');
    const btns = Array.from(bar?.querySelectorAll('.mix-quick-load-actions > button') ?? []);
    return {
      inSameBar: Boolean(rules && bar && bar.contains(rules)),
      beforeBtns: Boolean(rules && btns[0] && (rules.compareDocumentPosition(btns[0]) & Node.DOCUMENT_POSITION_FOLLOWING)),
      beforeFieldset: Boolean(bar && fs && (bar.compareDocumentPosition(fs) & Node.DOCUMENT_POSITION_FOLLOWING)),
      order: btns.map((b) => b.getAttribute('data-testid') || b.getAttribute('data-t')),
    };
  });
  expect(barMeta.inSameBar).toBe(true);
  expect(barMeta.beforeBtns).toBe(true);
  expect(barMeta.beforeFieldset).toBe(true);
  expect(barMeta.order).toEqual(['mix-steady-load-trigger', 'mix-presets-toggle']);

  // Tab 顺序：#duel-mode-mix -> .mix-rules > details > summary -> 稳态按钮 -> 高光按钮
  await page.locator('#duel-mode-mix').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.mix-rules > details > summary')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('mix-steady-load-trigger')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-t="mix-presets-toggle"]')).toBeFocused();

  // 双入口互斥与 Esc 回焦
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await expect(page.locator('[data-t="mix-presets-panel"]')).toBeVisible();
  await page.getByTestId('mix-steady-load-trigger').click();
  await expect(page.getByTestId('mix-steady-modal')).toBeVisible();
  await expect(page.getByTestId('mix-steady-route-a')).toBeEnabled();
  await expect(page.locator('#mix-steady-modal-title')).toBeFocused();
  await expect(page.locator('[data-t="mix-presets-panel"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mix-steady-modal')).toHaveCount(0);
  await expect(page.getByTestId('mix-steady-load-trigger')).toBeFocused();

  // 1) 稳态缩编载入图皮 vs 不列颠（156 vs 113 -> 120 vs 87）
  await page.getByTestId('mix-steady-load-trigger').click();
  await page.locator('#mix-steady-civ-a').click();
  await page.locator('.cp-panel .cp-q').fill('图皮');
  await page.locator('.cp-panel .cp-opt[data-civ="Tupi"]').click();
  await pickEntityOption(page, '[data-testid="mix-steady-route-a"]', 'tupi-blackwood-halberdier');
  await pickEntityOption(page, '[data-testid="mix-steady-route-b"]', 'britons-imperial-arbalester-halberdier');
  await page.getByTestId('mix-steady-confirm').click();
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('120');
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('87');

  // 2) 载入高光预设（窄口穿透）-> 稳态横幅隐去、分享 URL 不带来源/撤销/预设 ID
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await page.locator('[data-t="mix-preset-item-choke-scorpion"]').click();
  await page.locator('[data-t="mix-preset-load-choke-scorpion"]').click();
  await expect(page.getByTestId('mix-steady-origin-banner')).toHaveCount(0);
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toContainText('已载入窄口穿透');
  const qs = await page.evaluate(() => window.location.hash);
  expect(qs).not.toMatch(/(steady|origin|undo|preset)=/i);

  // 3) 雷达扫描并点播反转/平地行 -> 保留表与回执
  await expect(page.locator('[data-t="duel-radar-scan"]')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-t="duel-radar-scan"]').click();
  await expect(page.locator('[data-t="duel-radar-row-std-flat"]')).toContainText('反转', { timeout: 20_000 });
  await page.locator('[data-t="duel-radar-row-std-flat"] button').click();
  await expect(page.locator('[data-t="duel-radar-table"]')).toBeVisible();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toBeVisible();

  // 4) 恢复原配置 -> 稳态横幅与「改用原规模」入口完整恢复 -> 再点播 A 占高地并回基准仍保留来源 -> 切回 156 vs 113
  await page.locator('[data-t="mix-preset-undo"]').click();
  await expect(page.locator('[data-t="duel-radar-table"]')).toHaveCount(0);
  await expect(page.getByTestId('mix-steady-origin-banner')).toBeVisible();
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('120');
  await expect(page.locator('[data-t="duel-radar-scan"]')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-t="duel-radar-scan"]').click();
  await expect(page.locator('[data-t="duel-radar-row-std-el-a"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-t="duel-radar-progress"]')).toHaveCount(0, { timeout: 25_000 });
  await page.locator('[data-t="duel-radar-row-std-el-a"] button').click();
  await expect.poll(() => hashParams(page).get('el')).toBe('a');
  await expect(page.getByTestId('mix-steady-origin-banner')).toBeVisible();
  await expect(page.getByTestId('mix-steady-toggle-scale')).toBeVisible();
  await page.locator('[data-t="duel-radar-restore"]').click();
  await expect.poll(() => hashParams(page).get('el')).toBeNull();
  await expect(page.getByTestId('mix-steady-origin-banner')).toBeVisible();
  await expect(page.getByTestId('mix-steady-toggle-scale')).toBeVisible();
  await page.getByTestId('mix-steady-toggle-scale').click();
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('已切至原规模快速解析');
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('156');
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('113');

  // 5) 互换双方 -> 清除来源且不复活
  await page.locator('#mix-swap').click();
  await expect(page.getByTestId('mix-steady-origin-banner')).toHaveCount(0);
});

test('R4 P1: 稳态缩编 120 vs 87 直接扫描点播 A 高地与回基准均保留来源与切回 156 vs 113 入口', async ({ page }) => {
  test.setTimeout(120_000);
  const url = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: ['67'], rows: [{ uid: '569', qty: '10' }] },
    { civ: 'Britons', age: '4', techs: ['199'], rows: [{ uid: '359', qty: '10' }] },
  );
  await openRoute(page, url, '[data-testid="mix-steady-load-trigger"]', { viewport: { width: 1280, height: 900 } });
  await page.getByTestId('mix-steady-load-trigger').click();
  await expect(page.getByTestId('mix-steady-modal')).toBeVisible();
  await expect(page.getByTestId('mix-steady-route-a')).toBeEnabled();
  await page.locator('#mix-steady-civ-a').click();
  await page.locator('.cp-panel .cp-q').fill('图皮');
  await page.locator('.cp-panel .cp-opt[data-civ="Tupi"]').click();
  await pickEntityOption(page, '[data-testid="mix-steady-route-a"]', 'tupi-blackwood-halberdier');
  await pickEntityOption(page, '[data-testid="mix-steady-route-b"]', 'britons-imperial-arbalester-halberdier');
  await page.getByTestId('mix-steady-confirm').click();
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('120');

  await expect(page.locator('[data-t="duel-radar-scan"]')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-t="duel-radar-scan"]').click();
  await expect(page.locator('[data-t="duel-radar-progress"]')).toHaveCount(0, { timeout: 25_000 });
  await page.locator('[data-t="duel-radar-row-std-el-a"] button').click();
  await expect.poll(() => hashParams(page).get('el')).toBe('a');
  await expect(page.getByTestId('mix-steady-origin-banner')).toBeVisible();
  await expect(page.getByTestId('mix-steady-toggle-scale')).toBeVisible();
  await expect(page.locator('[data-t="duel-radar-table"]')).toBeVisible();

  await page.locator('[data-t="duel-radar-restore"]').click();
  await expect.poll(() => hashParams(page).get('el')).toBeNull();
  await expect(page.getByTestId('mix-steady-origin-banner')).toBeVisible();
  await expect(page.getByTestId('mix-steady-toggle-scale')).toBeVisible();

  await page.getByTestId('mix-steady-toggle-scale').click();
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('已切至原规模快速解析');
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('156');
  await expect(page.getByTestId('mix-steady-origin-banner')).toContainText('113');

  // 分享链接不带来源/撤销/预设 ID，手改数量清除来源且不复活
  expect(await page.evaluate(() => window.location.hash)).not.toMatch(/(steady|origin|undo|preset)=/i);
  await ensureDuelSideExpanded(page, 'a', 'mix');
  const qty0 = page.locator('#mix-a-qty-0');
  const origVal = await qty0.inputValue();
  await qty0.fill('1');
  await expect(page.getByTestId('mix-steady-origin-banner')).toHaveCount(0);
  await qty0.fill(origVal);
  await expect(page.getByTestId('mix-steady-origin-banner')).toHaveCount(0);
});
