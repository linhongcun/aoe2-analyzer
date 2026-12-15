import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectTouchTargets, hashParams, test, type Page } from './fixtures';

const FLAT = '/duel?a=569.Franks.4.c&b=359.Bulgarians.4.c&m=n&na=16&nb=27&be=1';
const BYZANTINE = '/duel?a=359.Byzantines.4.f&b=569.Franks.4.f&m=n&na=10&nb=10';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function waitAutoSettled(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const root = document.querySelector('#duel-be');
      if (!root || root.querySelector('[data-t="be-progress"]') || root.querySelector('[data-t="be-stale"]')) return false;
      const verdict = root.querySelector('[data-t="be-verdict"]')?.textContent ?? '';
      return Boolean(root.querySelector('[data-t="be-probe-start"]')) || /与估算|非单调|超限或不适用|估算档超限|已达复核上限/.test(verdict);
    },
    null,
    { timeout: 20_000 },
  );
}

async function runProbe(page: Page): Promise<void> {
  await expect(page.locator('[data-t="be-probe-start"]')).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-t="be-probe-start"]').click();
  await page
    .locator('[data-t="be-probe-done"], [data-t="be-limit-runs"], [data-t="be-limit-timeout"], [data-t="be-error"]')
    .first()
    .waitFor({ timeout: 20_000 });
}

function row(page: Page, n: number) {
  return page.locator(`#duel-be .be-tab [data-n="${n}"]`).first();
}

async function expectPrimaryJump(page: Page, n: number, nb: number): Promise<void> {
  await page.locator('[data-t="be-open-primary"]').click();
  await expect(page.locator('#duel-na')).toHaveValue(String(n));
  expect(hashParams(page).get('na')).toBe(String(n));
  expect(hashParams(page).get('nb')).toBe(String(nb));
  expect(hashParams(page).get('be')).toBe('1');
  await expect(page.locator('[data-t="be-stale"]')).toHaveCount(0);
  await expect(row(page, n).locator('.bx-op')).toHaveText('当前对阵');
  await expect(page.locator('[data-t="be-primary-current"]')).toContainText(`当前对阵 ${n} vs ${nb}`);
}

async function expectMain2d(page: Page, winnerText: string, aliveText: string, duration: string): Promise<void> {
  const head = page.locator('[data-t="duel-outcome-head"]');
  await expect(head).toContainText(winnerText, { timeout: 15_000 });
  await expect(head).toContainText(aliveText);
  await expect(head).toContainText(`${duration} 游戏秒`);
  await expect(page.locator('#duel-res [data-t="duel-engine-pill"]')).toHaveText('2D 逐单位仿真');
}

const fakeWorkerScript = `(() => {
  const cost = () => ({ Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 });
  const side = (rows, alive) => {
    const initial = rows.reduce((sum, row) => sum + Number(row.count || 0), 0);
    return {
      rows: [],
      total: {
        initial,
        spawned: 0,
        lost: Math.max(0, initial - alive),
        alive,
        hp: alive,
        maxHpTotal: initial,
        lostCost: cost(),
        damageDealt: 0,
        hasDismount: false,
        dismountedAlive: 0,
        dismountedTotal: 0,
        mountedLostCost: cost(),
        aliveMaxHpTotal: alive,
        friendlyFireDamage: 0,
        friendlyFireKills: 0,
      },
      kite: { enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null },
    };
  };
  const emitLine = () => ({ firstFireAt: null, firstFireSide: null, firstFireAtA: null, firstFireAtB: null, returnFireAt: null, returnFireSide: null, meleeContactAt: null, disengagedAt: null });
  class FakeWorker {
    constructor() {
      this.listeners = { message: new Set(), error: new Set() };
      this.timers = new Set();
    }
    addEventListener(type, listener) { this.listeners[type]?.add(listener); }
    removeEventListener(type, listener) { this.listeners[type]?.delete(listener); }
    emit(payload) {
      for (const listener of this.listeners.message) listener({ data: payload });
    }
    postMessage(req) {
      if (!req || typeof req !== 'object') return;
      if (req.type === 'cancel') {
        this.emit({ type: 'cancelled', runId: req.runId });
        return;
      }
      if (req.type !== 'run') {
        this.emit({ type: 'error', runId: req.runId, message: 'fake worker only supports single runs' });
        return;
      }
      const cfg = window.__be2dFake;
      window.__be2dFakeInputs.push({ aCount: req.input.a.reduce((sum, row) => sum + Number(row.count || 0), 0), options: req.input.options || {} });
      const aCount = req.input.a.reduce((sum, row) => sum + Number(row.count || 0), 0);
      const bCount = req.input.b.reduce((sum, row) => sum + Number(row.count || 0), 0);
      if (aCount === cfg.mainCount) {
        const timer = setTimeout(() => this.emit({
          type: 'result',
          runId: req.runId,
          outcome: { status: 'fallback', reason: 'over-unit-cap', message: 'injected main-stage fallback', side: 'a', limit: 120 },
        }), 0);
        this.timers.add(timer);
        return;
      }
      if (aCount === cfg.failAt) {
        const timer = setTimeout(() => {
          this.timers.delete(timer);
          this.emit({ type: 'error', runId: req.runId, message: 'injected backend failure' });
        }, Math.min(80, cfg.delayMs));
        this.timers.add(timer);
        return;
      }
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        const win = aCount >= cfg.threshold;
        const aAlive = win ? Math.max(1, aCount - 1) : 0;
        const bAlive = win ? 0 : Math.max(1, bCount - 1);
        this.emit({
          type: 'result',
          runId: req.runId,
          outcome: {
            status: 'ok',
            summary: {
              engine: 'injected-control',
              seed: req.input.options?.seed ?? 188329,
              dt: 0.05,
              ticks: 20,
              status: 'win',
              winner: win ? 'a' : 'b',
              duration: 1 + aCount / 100,
              a: side(req.input.a, aAlive),
              b: side(req.input.b, bAlive),
              keyTimes: emitLine(),
              stochasticRolls: 0,
              opening: null,
              computeMs: cfg.delayMs,
            },
          },
        });
      }, cfg.delayMs);
      this.timers.add(timer);
    }
    terminate() {
      for (const timer of this.timers) clearTimeout(timer);
      this.timers.clear();
    }
  }
  window.__be2dFake = { delayMs: 300, threshold: 18, mainCount: 10, failAt: 0 };
  window.__be2dFakeInputs = [];
  window.Worker = FakeWorker;
})();`;

type FakeConfig = { delayMs: number; threshold: number; mainCount: number; failAt: number };

async function configureFake(page: Page, patch: Partial<FakeConfig>): Promise<void> {
  await page.evaluate((value) => {
    const w = window as unknown as { __be2dFake: FakeConfig };
    Object.assign(w.__be2dFake, value);
  }, patch);
}

test('高地、地形、种子、圣物、配置、B 人数、互换、友伤与拉扯逐项令旧复核过期', async ({ page, openHash }) => {
  await page.addInitScript(fakeWorkerScript);
  await openHash('/duel?a=1236.Lithuanians.4.f.&b=554.Teutons.4.f.&m=n&na=1&nb=26', { ready: '[data-t="be-entry"]' });
  await configureFake(page, { delayMs: 40, threshold: 18, mainCount: 1 });
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await waitAutoSettled(page);
  const mutate = async (patch: Record<string, string>) => {
    await page.evaluate((next) => {
      const hash = window.location.hash;
      const qAt = hash.indexOf('?');
      const path = qAt >= 0 ? hash.slice(0, qAt) : hash;
      const params = new URLSearchParams(qAt >= 0 ? hash.slice(qAt + 1) : '');
      for (const [key, value] of Object.entries(next)) params.set(key, value);
      window.location.hash = `${path}?${params.toString()}`;
    }, patch);
    await expect(page.locator('[data-t="be-stale"]')).toContainText('参数已变，请重新计算');
    await expect(page.locator('[data-t="be-open-primary"]')).toHaveCount(0);
    await page.getByRole('button', { name: '重新计算' }).click();
    await expect(page.locator('[data-t="be-stale"]')).toHaveCount(0);
    await waitAutoSettled(page);
  };
  await mutate({ el: 'b' });
  await mutate({ tf: 'c' });
  await mutate({ seed: '999' });
  await mutate({ nb: '27' });
  await mutate({ ra: '1' });
  await mutate({ a: '359.Byzantines.4.f' });
  await page.getByRole('button', { name: '互换 A、B 双方' }).click();
  await expect(page.locator('[data-t="be-stale"]')).toContainText('参数已变，请重新计算');

  await page.goto('about:blank');
  await openHash('/duel?a=492.Britons.4.c&b=588.Celts.4.c&m=n&na=20&nb=3', { ready: '[data-t="be-entry"]' });
  await configureFake(page, { delayMs: 40, threshold: 18, mainCount: 20 });
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await waitAutoSettled(page);
  await mutate({ ff: '0' });
  await mutate({ ka: '1' });
});

test('平地自动复核相反、严格同源、主按钮跳档不重算与桌面无障碍', async ({ page, openHash }) => {
  await openHash(FLAT, { ready: '[data-t="be-verdict"]', viewport: { width: 1280, height: 800 }, theme: 'light' });
  await waitAutoSettled(page);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  expect(await page.locator('.be-cond').filter({ hasText: '种子' }).evaluate((el) => getComputedStyle(el).columnGap)).toBe('4px');
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('与估算相反');
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('16 人负，17 人胜');
  await expect(row(page, 16)).toContainText('2D A 负（B 胜）');
  await expect(row(page, 16)).toContainText('A 剩 0');
  await expect(row(page, 16)).toContainText('B 剩 4');
  await expect(row(page, 16)).toContainText('23.3 秒');
  await expectMain2d(page, 'B · 长戟兵 获胜', '终局存活 4 / 27', '23.3');
  await expect(page.locator('[data-t="be-open-primary"]')).toContainText('17 vs 27');

  await expectPrimaryJump(page, 17, 27);
  await expectMain2d(page, 'A · 游侠 获胜', '终局存活 4 / 17', '23.55');
  const focus = await page.evaluate(() => ({ tag: document.activeElement?.tagName, text: document.activeElement?.textContent ?? '' }));
  expect(focus.tag).toBe('H2');
  expect(focus.text).toContain('获胜');

  await expectNoHorizontalOverflow(page, '1280 盈亏平衡零横向溢出');
  await expectNoWrappedNums(page, '#duel-be', '1280 盈亏平衡数字零折行');
  await expectAxeClean(page, { include: '#duel-be', tags: AXE_TAGS, label: '1280 盈亏平衡 Axe' });
});

test('高地与窄口定向探测：8/3/2 局轨迹、真实反转对与主舞台逐档一致', async ({ page, openHash }) => {
  const scenarios = [
    {
      hash: `${FLAT}&el=b`,
      button: '向上探测当前 2D 反转点',
      done: '另测 8 档',
      verdict: '29 人负，30 人胜',
      target: 30,
      rowExpect: ['2D A 胜', 'A 剩 5', 'B 剩 0', '34.3 秒'],
      main: ['A · 游侠 获胜', '终局存活 5 / 30', '34.3'],
    },
    {
      hash: `${FLAT}&el=a`,
      button: '向下探测当前 2D 反转点',
      done: '另测 3 档',
      verdict: '13 人负，14 人胜',
      target: 14,
      rowExpect: ['2D A 胜', 'A 剩 7', 'B 剩 0', '24.05 秒'],
      main: ['A · 游侠 获胜', '终局存活 7 / 14', '24.05'],
    },
    {
      hash: `${FLAT}&tf=c`,
      button: '向上探测当前 2D 反转点',
      done: '另测 2 档',
      verdict: '17 人负，18 人胜',
      target: 18,
      rowExpect: ['2D A 胜', 'A 剩 6', 'B 剩 0', '25.3 秒'],
      main: ['A · 游侠 获胜', '终局存活 6 / 18', '25.3'],
    },
  ] as const;
  for (const item of scenarios) {
    await page.goto('about:blank');
    await openHash(item.hash, { ready: '[data-t="be-verdict"]', viewport: { width: 1280, height: 800 } });
    await waitAutoSettled(page);
    await expect(page.locator('[data-t="be-probe-start"]')).toHaveText(item.button);
    await runProbe(page);
    await expect(page.locator('[data-t="be-probe-done"]')).toContainText(item.done);
    expect(await page.locator('[data-t="be-probe-done"]').evaluate((el) => getComputedStyle(el).display)).toBe('block');
    await expect(page.locator('[data-t="be-verdict"]')).toContainText('与估算相反');
    await expect(page.locator('[data-t="be-verdict"]')).toContainText(item.verdict);
    for (const text of item.rowExpect) await expect(row(page, item.target)).toContainText(text);
    await expectPrimaryJump(page, item.target, 27);
    await expectMain2d(page, item.main[0], item.main[1], item.main[2]);
  }
});

test('散阵与拉扯长距离探测：10/5 局、折叠其余档、非估算最低人数与主舞台一致', async ({ page, openHash }) => {
  const scenarios = [
    {
      hash: '/duel?a=492.Britons.4.c&b=588.Celts.4.c&m=n&na=55&nb=3&be=1&tf=s',
      button: '向下探测当前 2D 反转点',
      done: '另测 10 档',
      verdict: '29 人负，30 人胜',
      target: 30,
      nb: 3,
      overflow: '其余已探测档位（6）',
      rowExpect: ['A 剩 5', 'B 剩 0', '23.5 秒'],
      main: ['A · 劲弩手 获胜', '终局存活 5 / 30', '23.5'],
    },
    {
      hash: '/duel?a=492.Britons.4.c&b=569.Franks.4.c&m=n&na=32&nb=10&be=1&ka=1',
      button: '向上探测当前 2D 反转点',
      done: '另测 5 档',
      verdict: '36 人负，37 人胜',
      target: 37,
      nb: 10,
      overflow: '其余已探测档位（2）',
      rowExpect: ['A 剩 6', 'B 剩 0', '80.6 秒'],
      main: ['A · 劲弩手 获胜', '终局存活 6 / 37', '80.6'],
    },
  ] as const;
  for (const item of scenarios) {
    await page.goto('about:blank');
    await openHash(item.hash, { ready: '[data-t="be-verdict"]', viewport: { width: 1280, height: 800 } });
    await waitAutoSettled(page);
    await expect(page.locator('[data-t="be-probe-start"]')).toHaveText(item.button);
    await runProbe(page);
    await expect(page.locator('[data-t="be-probe-done"]')).toContainText(item.done);
    await expect(page.locator('[data-t="be-verdict"]')).toContainText(item.verdict);
    for (const text of item.rowExpect) await expect(row(page, item.target)).toContainText(text);
    const more = page.locator('#duel-be .be-more');
    await expect(more.locator('summary')).toContainText(item.overflow);
    await more.locator('summary').click();
    await expect(more.locator('[data-n]').first()).toBeVisible();
    await expectPrimaryJump(page, item.target, item.nb);
    await expectMain2d(page, item.main[0], item.main[1], item.main[2]);
  }
});

test('施里瓦姆沙非单调与 timeout 诚实呈现：不写 B 胜、取消唯一推荐、行内仍可核看', async ({ page, openHash }) => {
  await openHash('/duel?a=1753.Gurjaras.4.c&b=492.Britons.4.c&m=n&na=20&nb=30&be=1', {
    ready: '[data-t="be-verdict"]',
    viewport: { width: 1280, height: 800 },
  });
  await waitAutoSettled(page);
  await expect(page.locator('[data-t="be-probe-start"]')).toHaveText('向下探测当前 2D 反转点');
  await runProbe(page);
  await expect(page.locator('[data-t="be-probe-done"]')).toContainText('另测 2 档');
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('检测到 2D 非单调波动');
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('17 人胜，18 人未分胜负');
  await expect(row(page, 17)).toContainText('2D A 胜');
  await expect(row(page, 17)).toContainText('A 剩 8');
  await expect(row(page, 17)).toContainText('34.35 秒');
  await expect(row(page, 18)).toContainText('2D 未分胜负');
  await expect(row(page, 18)).toContainText('模拟时限已到');
  await expect(row(page, 18)).toContainText('A 剩 8');
  await expect(row(page, 18)).toContainText('B 剩 2');
  await expect(row(page, 18)).toContainText('69.5 秒');
  await expect(row(page, 18)).not.toContainText('2D A 负（B 胜）');
  await expect(page.locator('[data-t="be-open-primary"]')).toHaveCount(0);
  await expect(page.locator('[data-t="be-primary-current"]')).toHaveCount(0);

  await row(page, 18).locator('.bx-row-open').click();
  await expect(page.locator('#duel-na')).toHaveValue('18');
  await expect(page.locator('[data-t="be-stale"]')).toHaveCount(0);
  await expect(row(page, 18).locator('.bx-op')).toHaveText('当前对阵');
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('未分', { timeout: 15_000 });
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('69.5 游戏秒');
  await expectAxeClean(page, { include: '#duel-be', tags: AXE_TAGS, label: '非单调面板 Axe' });
});

test('超限与不适用诚实边界：nb121 零复核、爆破兵零任务、120 上限单档探测', async ({ page, openHash }) => {
  await openHash('/duel?a=83.Franks.4..&b=569.Franks.4.f.&m=n&na=10&nb=121', { ready: '[data-t="be-entry"]' });
  await expect(page.locator('[data-t="be-entry"]')).toContainText('B 方 121 人，超过每侧 120 个实体的上限');
  await expect(page.locator('[data-t="be-entry"]')).toContainText('无法进行 2D 复核');
  await expect(page.locator('[data-t="be-entry"]')).not.toContainText('点击切入 2D');
  await page.locator('[data-t="be-entry"] button').click();
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('超限或不适用 2D', { timeout: 20_000 });
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('B 方 121 人，超过每侧 120 个实体的上限');
  await expect(page.locator('[data-t="be-probe-start"]')).toHaveCount(0);
  await expect(page.locator('[data-t="be-open-primary"]')).toHaveCount(0);
  await expect(row(page, 200)).toContainText('超 120 上限不可复核');
  await expect(row(page, 200)).toContainText('仅估算');

  await page.goto('about:blank');
  await openHash('/duel?a=440.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10&be=1', { ready: '[data-t="be-verdict"]' });
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('超限或不适用 2D', { timeout: 20_000 });
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('无常规可重复普通攻击');
  await expect(page.locator('.bx-est')).toContainText('盈亏平衡计算中止');
  await expect(page.locator('#duel-be .be-tab [data-n]')).toHaveCount(0);
  await expect(page.locator('[data-t="be-probe-start"]')).toHaveCount(0);

  await page.goto('about:blank');
  await openHash('/duel?a=74.Franks.1.&b=569.Franks.4.f.&m=n&na=1&nb=120&be=1', { ready: '[data-t="be-verdict"]' });
  await waitAutoSettled(page);
  await expect(row(page, 200)).toContainText('超 120 上限不可复核');
  await expect(row(page, 200)).toContainText('仅估算');
  await expect(page.locator('[data-t="be-probe-start"]')).toHaveText('探测 120 上限内 2D 反转点');
  await runProbe(page);
  await expect(page.locator('[data-t="be-probe-done"]')).toContainText('另测 1 档');
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('已达复核上限');
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('已测至 120 人，未找到相邻反转点');
  await expect(row(page, 120)).toContainText('2D A 负（B 胜）');
  await expect(row(page, 120)).toContainText('20.35 秒');
});

test('390px 深色主题：分档卡片堆叠、零溢出零折行、44px 命中区与 Axe 零违规', async ({ page, openHash }) => {
  await openHash(FLAT, { ready: '[data-t="be-verdict"]', viewport: { width: 390, height: 844 }, theme: 'dark' });
  await waitAutoSettled(page);
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('与估算相反');
  await expect(page.locator('[data-t="be-open-primary"]')).toBeVisible();
  await expectNoHorizontalOverflow(page, '390 盈亏平衡零横向溢出');
  await expectNoWrappedNums(page, '#duel-be', '390 盈亏平衡数字零折行');
  await expectTouchTargets(page, '#duel-be', '390 盈亏平衡 44px 命中区');
  await expectAxeClean(page, { include: '#duel-be', tags: AXE_TAGS, label: '390 深色盈亏平衡 Axe' });
});

test('注入控制回包：stale 切回原地不卡 loading，取消复核保留样本并重试完成', async ({ page, openHash }) => {
  await page.addInitScript(fakeWorkerScript);
  await openHash(BYZANTINE, { ready: '#duel-res', viewport: { width: 1280, height: 800 } });
  await configureFake(page, { delayMs: 450, threshold: 18, mainCount: 10 });
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await expect(page.locator('[data-t="be-progress"]')).toContainText('已复核 1 / 3 档', { timeout: 5_000 });
  await page.locator('[data-t="be-cancel"]').click();
  await expect(page.locator('[data-t="be-cancelled"]')).toContainText('已取消复核');
  await expect(page.locator('[data-t="be-cancelled"]')).toContainText('保留 1 档结果');
  await expect(row(page, 17)).toContainText('2D A 负（B 胜）');
  await expect(row(page, 18)).toContainText('未复核');
  const focusedRetry = await page.evaluate(() => document.activeElement?.textContent ?? '');
  expect(focusedRetry).toContain('重试复核');

  await page.locator('[data-t="be-retry"]').click();
  await expect(page.locator('[data-t="be-progress"]')).toContainText('已复核 2 / 3 档', { timeout: 5_000 });
  await page.locator('[data-t="duel-env-el-b"]').click();
  await expect(page.locator('[data-t="be-stale"]')).toContainText('参数已变，请重新计算');
  await page.locator('[data-t="duel-env-el-flat"]').click();
  await expect(page.locator('[data-t="be-stale"]')).toHaveCount(0);
  await expect(page.locator('[data-t="be-cancelled"]')).toContainText('已取消复核');
  await expect(page.locator('[data-t="be-cancelled"]')).toContainText('保留 2 档结果');
  await expect(page.locator('[data-t="be-progress"]')).toHaveCount(0);
  await expect(row(page, 18)).toContainText('2D A 胜');
  await expect(row(page, 19)).toContainText('未复核');
  const focusedControl = await page.evaluate(() => document.activeElement?.textContent ?? '');
  expect(focusedControl).toContain('平地');

  await page.locator('[data-t="be-retry"]').click();
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('与估算一致', { timeout: 8_000 });
  await expect(row(page, 18)).toContainText('2D A 胜');
  await expect(row(page, 19)).toContainText('2D A 胜');
  await expect(page.locator('[data-t="be-open-primary"]')).toContainText('18 vs 10');
  const inputs = await page.evaluate(() => {
    const w = window as unknown as { __be2dFakeInputs: { aCount: number; options: { recordReplay?: boolean; seed?: number } }[] };
    return w.__be2dFakeInputs.filter((input) => input.aCount !== 10);
  });
  expect(inputs.length).toBeGreaterThan(0);
  expect(inputs.every((input) => input.options.recordReplay === false && input.options.seed === 188329)).toBe(true);
});

test('注入控制回包：12 局触限保留最窄两端，重试复用缓存只补 119 档', async ({ page, openHash }) => {
  await page.addInitScript(fakeWorkerScript);
  await openHash(BYZANTINE, { ready: '#duel-res', viewport: { width: 1280, height: 800 } });
  await configureFake(page, { delayMs: 25, threshold: 119, mainCount: 10 });
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await expect(page.locator('[data-t="be-probe-start"]')).toBeVisible({ timeout: 8_000 });
  await page.locator('[data-t="be-probe-start"]').click();
  await expect(page.locator('[data-t="be-limit-runs"]')).toBeVisible({ timeout: 8_000 });
  await expect(page.locator('[data-t="be-limit-runs"]')).toContainText('已达 12 局上限');
  await expect(page.locator('[data-t="be-limit-runs"]')).toContainText('118 人负，120 人胜，中间仍有未测档位');
  await expect(page.locator('[data-t="be-open-primary"]')).toHaveCount(0);
  await page.locator('[data-t="be-retry"]').click();
  await expect(page.locator('[data-t="be-probe-done"]')).toContainText('另测 1 档', { timeout: 8_000 });
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('118 人负，119 人胜');
  await expect(row(page, 119)).toContainText('2D A 胜');
});

test('注入控制回包：后台异常不伪装成负，行内标错并面板级重试恢复', async ({ page, openHash }) => {
  await page.addInitScript(fakeWorkerScript);
  await openHash(BYZANTINE, { ready: '#duel-res', viewport: { width: 1280, height: 800 } });
  await configureFake(page, { delayMs: 120, threshold: 18, mainCount: 10, failAt: 18 });
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await expect(page.locator('[data-t="be-error"]')).toContainText('后台异常，该档未完成', { timeout: 5_000 });
  await expect(row(page, 17)).toContainText('2D A 负（B 胜）');
  await expect(row(page, 18)).toContainText('后台异常');
  await expect(row(page, 18)).not.toContainText('2D A 负（B 胜）');
  await expect(row(page, 19)).toContainText('未复核');
  await expect(page.locator('[data-t="be-open-primary"]')).toHaveCount(0);

  await configureFake(page, { failAt: 0 });
  await page.locator('[data-t="be-retry"]').click();
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('与估算一致', { timeout: 8_000 });
  await expect(row(page, 18)).toContainText('2D A 胜');
  await expect(page.locator('[data-t="be-open-primary"]')).toContainText('18 vs 10');
});

test('注入慢速回包：15 秒探测总时限触顶不记后台错误且保留已测样本', async ({ page, openHash }) => {
  test.setTimeout(45_000);
  await page.addInitScript(fakeWorkerScript);
  await openHash(BYZANTINE, { ready: '#duel-res', viewport: { width: 1280, height: 800 } });
  await configureFake(page, { delayMs: 1_300, threshold: 119, mainCount: 10 });
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await expect(page.locator('[data-t="be-probe-start"]')).toBeVisible({ timeout: 10_000 });
  await page.locator('[data-t="be-probe-start"]').click();
  await expect(page.locator('[data-t="be-limit-timeout"]')).toBeVisible({ timeout: 25_000 });
  await expect(page.locator('[data-t="be-limit-timeout"]')).toContainText('已到 15 秒时限');
  await expect(page.locator('[data-t="be-limit-timeout"]')).toContainText('117 人负，120 人胜，中间仍有未测档位');
  await expect(page.locator('[data-t="be-error"]')).toHaveCount(0);
  await expect(row(page, 120)).toContainText('2D A 胜');
  await expect(row(page, 117)).toContainText('2D A 负（B 胜）');
});
