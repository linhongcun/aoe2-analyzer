import { readFileSync } from 'node:fs';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  test,
  watchPageErrors,
} from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

const FRANKS_B = {
  civ: 'Franks',
  age: '4',
  techs: ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'],
  rows: [
    { uid: '569', qty: '10' },
    { uid: '359', qty: '10' },
  ],
};

function mixUrl(ma: Record<string, unknown>, mb: Record<string, unknown> = FRANKS_B): string {
  const q = new URLSearchParams({
    m: 'mix',
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    ma: JSON.stringify(ma),
    mb: JSON.stringify(mb),
  });
  return `/duel?${q}`;
}

const BERBERS_BASE = {
  civ: 'Berbers',
  age: '4',
  techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'],
  rows: [
    { uid: '330', qty: '10' },
    { uid: '1012', qty: '10' },
  ],
};
const SHU_BASE = { civ: 'Shu', age: '4', techs: [] as string[], rows: [{ uid: '492', qty: '10' }, { uid: '359', qty: '10' }] };
const SAXONS_BASE = { civ: 'Saxons', age: '4', techs: [] as string[], rows: [{ uid: '492', qty: '10' }, { uid: '359', qty: '10' }] };
const calculateName = (width: number) => (width === 1280 ? '计算混编结果' : '计算');

const PORT_BASE = {
  civ: 'Portuguese',
  age: '4',
  techs: ['39', '67', '68', '75', '80', '81', '82', '211', '212', '219', '377', '435'],
  rows: [
    { uid: '283', qty: '10' },
    { uid: '5', qty: '10' },
    { uid: '36', qty: '10' },
  ],
};

test('AC1: 四例双宽勾选/重算/取消还原、逐行对读、键盘聚焦、触控与双主题 Axe', async ({ page, openHash }) => {
  const cases = [
    {
      name: 'Berbers-579',
      ma: BERBERS_BASE,
      techId: 579,
      preText: '仅 2D · 适用 A1 战斗中回复生命',
      excludedText: 'A2 不适用',
      pill: 'A1 已生效',
      activeRows: [0],
      emptyRows: [1],
      rowPill: '已生效',
      resultNeedle: '22 点生命',
    },
    {
      name: 'Shu-1070',
      ma: SHU_BASE,
      techId: 1070,
      preText: '仅 2D · 适用 A2 邻近长矛兵系或白毦兵时提高生命上限',
      pill: 'A2 已生效',
      activeRows: [1],
      emptyRows: [0],
      rowPill: '已生效',
      resultNeedle: '4.5%',
    },
    {
      name: 'Saxons-1464',
      ma: SAXONS_BASE,
      techId: 1464,
      preText: '仅 2D · 适用 A2 附近其他步兵达标时增加护甲',
      pill: 'A2 已判断，未触发',
      activeRows: [1],
      emptyRows: [0],
      rowPill: '已判断，未触发',
      resultNeedle: '峰值 9 名',
    },
    {
      name: 'Portuguese-573',
      ma: PORT_BASE,
      techId: 573,
      preText: '仅 2D · 适用 A2、A3 弹丸追踪与提速',
      pill: 'A2、A3 已生效',
      activeRows: [1, 2],
      emptyRows: [0],
      rowPill: '已生效',
      resultNeedle: '7.5 格/秒',
    },
  ];

  for (const width of [1280, 390] as const) {
    for (const c of cases) {
      const url = mixUrl(c.ma);
      await openHash(url, { ready: '[data-testid="mixed-result"]', viewport: { width, height: 900 }, theme: 'light' });
      const initUrl = page.url();

      const sideA = page.locator('.mix-side.side-a');
      const techDetails = sideA.locator('details.mix-techs');
      if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) {
        await techDetails.locator('summary').click();
      }
      const summaryBox = await techDetails.locator('summary').boundingBox();
      expect(summaryBox!.height, `${c.name}@${width} open summary >= 48`).toBeGreaterThanOrEqual(48);

      const checkbox = page.locator(`#mix-a-tech-${c.techId}`);
      const label = checkbox.locator('xpath=ancestor::label[1]');
      const labelBox = await label.boundingBox();
      expect(labelBox!.width, `${c.name}@${width} label width >= 44`).toBeGreaterThanOrEqual(44);
      expect(labelBox!.height, `${c.name}@${width} label height >= 44`).toBeGreaterThanOrEqual(44);

      await expect(label).toContainText(c.preText);
      if (c.excludedText) await expect(label).toContainText(c.excludedText);
      await expect(sideA).not.toContainText('文本效果未计入战斗');

      // Keyboard focus & toggle
      await checkbox.focus();
      await page.keyboard.press('Space');
      await expect(checkbox).toBeChecked();
      await expect(label.locator('[data-t="mix-tech-pill"]')).toHaveText('待重算');
      await expect(page.getByTestId('mixed-result')).toHaveCount(0);

      // Recompute
      await page.getByRole('button', { name: calculateName(width), exact: true }).click();
      await expect(page.getByTestId('mixed-result')).toBeVisible();
      await expect(label.locator('[data-t="mix-tech-pill"]')).toHaveText(c.pill);

      // Verify active & empty row receipts
      for (const rIdx of c.activeRows) {
        const rowDetails = page.getByTestId(`mix-a-row-${rIdx}`).locator('details.mix-row-stats');
        if (!(await rowDetails.evaluate((el) => (el as HTMLDetailsElement).open))) {
          await rowDetails.locator('summary').click();
        }
        await expect(rowDetails).not.toContainText('本行文本 / 费用记录（不影响混编战果）');
        const group = rowDetails.locator(`[data-t="mix-row-tech-receipt-a-${rIdx}"]`);
        await expect(group).toBeVisible();
        await expect(group).toContainText('已选科技');
        await expect(group.locator('[data-t="mix-row-tech-pill"]')).toHaveText(c.rowPill);
      }
      for (const rIdx of c.emptyRows) {
        const rowDetails = page.getByTestId(`mix-a-row-${rIdx}`).locator('details.mix-row-stats');
        if (!(await rowDetails.evaluate((el) => (el as HTMLDetailsElement).open))) {
          await rowDetails.locator('summary').click();
        }
        await expect(rowDetails.locator(`[data-t="mix-row-tech-receipt-a-${rIdx}"]`)).toHaveCount(0);
      }

      // Result modeled card cross-check & no wrapped numbers
      const modeledCard = page.locator('[data-t="pk-modeled-card"]');
      await expect(modeledCard).toContainText(c.resultNeedle);
      await expectNoHorizontalOverflow(page, `${c.name}@${width}`);
      await expectNoWrappedNums(page, '#duel', `${c.name}@${width}`);

      if (c.techId === 579 || c.techId === 573) {
        for (const theme of ['light', 'dark'] as const) {
          await applyTheme(page, theme);
          await expectNoHorizontalOverflow(page, `${c.name} ${theme}@${width}`);
          await expectNoWrappedNums(page, '#duel', `${c.name} ${theme}@${width}`);
          await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: `${c.name} ${theme}@${width}` });
        }
        await applyTheme(page, 'light');
      }

      // Uncheck & recompute restores exact initial URL and clears attribution
      await checkbox.click();
      await expect(checkbox).not.toBeChecked();
      await page.getByRole('button', { name: calculateName(width), exact: true }).click();
      await expect(page.getByTestId('mixed-result')).toBeVisible();
      expect(page.url()).toBe(initUrl);
      await expect(label.locator('[data-t="mix-tech-pill"]')).toHaveCount(0);
    }
  }
});

test('AC2: 120-121-120 超限切换与 Worker 异常/超时回落原地重试', async ({ page, context, openHash }) => {
  test.setTimeout(60_000);
  const berbers120 = {
    ...BERBERS_BASE,
    techs: [...BERBERS_BASE.techs, '579'],
    rows: [
      { uid: '330', qty: '110' },
      { uid: '1012', qty: '10' },
    ],
  };

  for (const width of [1280, 390] as const) {
    await openHash(mixUrl(berbers120), { ready: '[data-testid="mixed-result"]', viewport: { width, height: 900 }, theme: 'light' });
    const techDetails120 = page.locator('.mix-side.side-a details.mix-techs');
    if (!(await techDetails120.evaluate((el) => (el as HTMLDetailsElement).open))) {
      await techDetails120.locator('summary').click();
    }
    const label579 = page.locator('#mix-a-tech-579').locator('xpath=ancestor::label[1]');
    await expect(label579.locator('[data-t="mix-tech-pill"]')).toHaveText('A1 已生效');
    await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('95 点生命');

    // 120 -> 121 (before recompute)
    await page.locator('#mix-a-qty-0').fill('111');
    await expect(page.getByTestId('mixed-result')).toHaveCount(0);
    await expect(label579.locator('[data-t="mix-tech-pill"]')).toHaveText('待重算 · 超限，将转快速解析');

    // Compute at 121 -> analytic fallback
    await page.getByRole('button', { name: calculateName(width), exact: true }).click();
    await expect(page.getByTestId('mixed-result')).toBeVisible();
    await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('快速解析引擎');
    await expect(label579.locator('[data-t="mix-tech-pill"]')).toHaveText('超限，快速解析未计入');
    await expect(page.locator('[data-t="pk-modeled-card"]')).toHaveCount(0);
    const row0 = page.getByTestId('mix-a-row-0').locator('details.mix-row-stats');
    if (!(await row0.evaluate((el) => (el as HTMLDetailsElement).open))) await row0.locator('summary').click();
    await expect(row0.locator('[data-t="mix-row-tech-pill"]')).toHaveText('超限，快速解析未计入');

    // 121 -> 120 -> recovers 2D
    await page.locator('#mix-a-qty-0').fill('110');
    await page.getByRole('button', { name: calculateName(width), exact: true }).click();
    await expect(page.getByTestId('mixed-result')).toBeVisible();
    await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真');
    await expect(label579.locator('[data-t="mix-tech-pill"]')).toHaveText('A1 已生效');
    await expect(row0.locator('[data-t="mix-row-tech-pill"]')).toHaveText('已生效');
    await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('95 点生命');
  }

  // Worker error & timeout fallback + in-place retry preserving URL
  const berbers579 = { ...BERBERS_BASE, techs: [...BERBERS_BASE.techs, '579'] };
  const errPage = await context.newPage();
  const assertNoErr = watchPageErrors(errPage);
  await errPage.addInitScript(() => {
    const NativeWorker = window.Worker;
    let runPostCount = 0;
    class FaultWorker extends EventTarget {
      private native: Worker | null = null;
      private url: string | URL;
      private opts?: WorkerOptions;
      constructor(url: string | URL, opts?: WorkerOptions) {
        super();
        this.url = url;
        this.opts = opts;
      }
      private ensureNative() {
        if (!this.native) {
          this.native = new NativeWorker(this.url, this.opts);
          this.native.addEventListener('message', (e) => this.dispatchEvent(new MessageEvent('message', { data: e.data })));
          this.native.addEventListener('error', (e) => this.dispatchEvent(new ErrorEvent('error', { message: e.message })));
        }
        return this.native;
      }
      postMessage(msg: unknown, transfer?: Transferable[]) {
        const isRun = Boolean(msg && typeof msg === 'object' && (msg as { type?: string }).type === 'run');
        if (isRun) {
          runPostCount++;
          if (runPostCount === 1) {
            setTimeout(() => this.dispatchEvent(new ErrorEvent('error', { message: '2D 后台推演模拟异常' })), 10);
            return;
          }
          if (runPostCount === 3) return; // Hang to trigger real 10s worker timeout
        }
        const native = this.ensureNative();
        if (transfer) native.postMessage(msg, transfer);
        else native.postMessage(msg);
      }
      terminate() {
        this.native?.terminate();
        this.native = null;
      }
    }
    Object.defineProperty(window, 'Worker', { value: FaultWorker, configurable: true, writable: true });
  });

  await errPage.setViewportSize({ width: 1280, height: 900 });
  await errPage.goto(`./#${mixUrl(berbers579)}`);
  await expect(errPage.locator('[data-t="replay-fallback"][data-fallback-kind="worker-error"]')).toBeVisible();
  await errPage.locator('.mix-side.side-a details.mix-techs summary').click();
  const errLabel579 = errPage.locator('#mix-a-tech-579').locator('xpath=ancestor::label[1]');
  await expect(errLabel579.locator('[data-t="mix-tech-pill"]')).toHaveText('推演异常，快速解析未计入');
  const urlBeforeErrRetry = errPage.url();
  await errPage.locator('[data-t="replay-worker-retry"]').click();
  await expect(errLabel579.locator('[data-t="mix-tech-pill"]')).toHaveText('A1 已生效', { timeout: 15_000 });
  expect(errPage.url()).toBe(urlBeforeErrRetry);

  // Trigger real 10s worker timeout by changing formation (spawns 3rd worker which hangs)
  await errPage.getByRole('radio', { name: '散阵', exact: true }).click();
  await expect(errLabel579.locator('[data-t="mix-tech-pill"]')).toHaveText('计算中');
  await expect(errPage.getByTestId('mixed-result')).toHaveCount(0);
  await expect(errLabel579.locator('[data-t="mix-tech-pill"]')).toHaveText('推演超时，快速解析未计入', { timeout: 15_000 });
  const row0Err = errPage.getByTestId('mix-a-row-0').locator('details.mix-row-stats');
  await row0Err.locator('summary').click();
  await expect(row0Err.locator('[data-t="mix-row-tech-pill"]')).toHaveText('推演超时，快速解析未计入');
  const urlBeforeToRetry = errPage.url();
  await errPage.locator('[data-t="replay-worker-retry"]').click();
  await expect(errLabel579.locator('[data-t="mix-tech-pill"]')).toHaveText('A1 已生效', { timeout: 15_000 });
  expect(errPage.url()).toBe(urlBeforeToRetry);
  assertNoErr();
  await errPage.close();
});

test('AC3: 移行 A1 到 A2、互换 B2、换兵、非法数量、换布阵无 carryover 与分享重开', async ({ page, context, openHash }) => {
  const berbers579 = { ...BERBERS_BASE, techs: [...BERBERS_BASE.techs, '579'] };
  await openHash(mixUrl(berbers579), { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });
  await page.locator('.mix-side.side-a details.mix-techs summary').click();
  const aLabel579 = page.locator('#mix-a-tech-579').locator('xpath=ancestor::label[1]');
  await expect(aLabel579.locator('[data-t="mix-tech-pill"]')).toHaveText('A1 已生效');

  // Move A1 down to A2 -> immediate stale -> recompute -> A2 已生效
  await page.locator('#mix-a-down-0').click();
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(aLabel579.locator('[data-t="mix-tech-pill"]')).toHaveText('待重算');
  await expect(aLabel579).toContainText('A2 战斗中回复生命');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await expect(aLabel579.locator('[data-t="mix-tech-pill"]')).toHaveText('A2 已生效');

  // Swap A <-> B -> B2 已生效
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await page.locator('.mix-side.side-b details.mix-techs summary').click();
  const bLabel579 = page.locator('#mix-b-tech-579').locator('xpath=ancestor::label[1]');
  await expect(bLabel579.locator('[data-t="mix-tech-pill"]')).toHaveText('B2 已生效');
  const bRow1 = page.getByTestId('mix-b-row-1').locator('details.mix-row-stats');
  await bRow1.locator('summary').click();
  await expect(bRow1.locator('[data-t="mix-row-tech-receipt-b-1"]')).toContainText('B2 重装骆驼兵');
  await expect(bRow1.locator('[data-t="mix-row-tech-pill"]')).toHaveText('已生效');

  // Invalid qty -> 请先修正配置, clears result and sticky summary
  await page.locator('#mix-b-qty-1').fill('201');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(bLabel579.locator('[data-t="mix-tech-pill"]')).toHaveText('请先修正配置');
  await expect(bRow1.locator('[data-t="mix-row-tech-pill"]')).toHaveText('请先修正配置');
  await page.locator('#mix-b-qty-1').fill('10');

  // Switch B2 from Camel to Cavalier (loses applicable row) -> 不适用, no active pill
  await page.locator('#mix-b-unit-1').click();
  const picker = page.getByRole('dialog', { name: 'B 方第 2 行单位', exact: true });
  await picker.getByRole('combobox').fill('Cavalier');
  await picker.locator('[data-unit="283"]').click();
  await expect(bLabel579.locator('[data-t="mix-tech-pill"]')).toHaveCount(0);
  await expect(bLabel579).toContainText('不适用');

  // Share reopen: checked vs unchecked links
  const tabChecked = await context.newPage();
  const assertTabChecked = watchPageErrors(tabChecked);
  await tabChecked.goto(`./#${mixUrl(berbers579)}`);
  await expect(tabChecked.getByTestId('mixed-result')).toBeVisible();
  await tabChecked.locator('.mix-side.side-a details.mix-techs summary').click();
  await expect(tabChecked.locator('#mix-a-tech-579').locator('xpath=ancestor::label[1]').locator('[data-t="mix-tech-pill"]')).toHaveText('A1 已生效');
  expect(JSON.parse(hashParams(tabChecked).get('ma')!).techs).toContain('579');
  assertTabChecked();
  await tabChecked.close();

  const tabUnchecked = await context.newPage();
  const assertTabUnchecked = watchPageErrors(tabUnchecked);
  await tabUnchecked.goto(`./#${mixUrl(BERBERS_BASE)}`);
  await expect(tabUnchecked.getByTestId('mixed-result')).toBeVisible();
  await tabUnchecked.locator('.mix-side.side-a details.mix-techs summary').click();
  await expect(tabUnchecked.locator('#mix-a-tech-579')).not.toBeChecked();
  await expect(tabUnchecked.locator('#mix-a-tech-579').locator('xpath=ancestor::label[1]').locator('[data-t="mix-tech-pill"]')).toHaveCount(0);
  assertTabUnchecked();
  await tabUnchecked.close();
});

test('AC4: 契丹 1007、弹道学 93、波兰 782、布图马普 1380、征招与喷火船 910 反例核对', async ({ page, openHash }) => {
  const openSideATechs = async () => {
    const d = page.locator('.mix-side.side-a details.mix-techs');
    if (!(await d.evaluate((el) => (el as HTMLDetailsElement).open))) await d.locator('summary').click();
  };

  // 1. Khitans 1007
  await openHash(mixUrl({ civ: 'Khitans', age: '4', techs: ['1007'], rows: [{ uid: '1372', qty: '10' }] }), {
    ready: '[data-testid="mixed-result"]',
    viewport: { width: 390, height: 900 },
  });
  await openSideATechs();
  await expect(page.locator('#mix-a-tech-1007').locator('xpath=ancestor::label[1]').locator('[data-t="mix-tech-pill"]')).toHaveText('A1 已生效');

  // 2. Ballistics 93 (charge-only + normal)
  await openHash(
    mixUrl({ civ: 'Saxons', age: '4', techs: ['93'], rows: [{ uid: '2705', qty: '10' }, { uid: '492', qty: '10' }] }),
    { ready: '[data-testid="mixed-result"]', viewport: { width: 390, height: 900 } },
  );
  await openSideATechs();
  const balLabel = page.locator('#mix-a-tech-93').locator('xpath=ancestor::label[1]');
  await expect(balLabel.locator('[data-t="mix-tech-pill"]')).toHaveText('仅说明适用范围');
  await expect(balLabel.locator('[data-t="mix-scope-note"]')).toContainText('仅蓄力远程攻击适用');
  await expect(balLabel).toContainText('普通弹道预判');

  // 3. Poland 782 (cost-only) + 315 (pure text)
  await openHash(mixUrl({ civ: 'Poles', age: '4', techs: ['782'], rows: [{ uid: '38', qty: '10' }] }), {
    ready: '[data-testid="mixed-result"]',
    viewport: { width: 390, height: 900 },
  });
  await openSideATechs();
  const pol782 = page.locator('#mix-a-tech-782').locator('xpath=ancestor::label[1]');
  await expect(pol782).toContainText('仅影响训练费');
  await expect(pol782.locator('[data-t="mix-tech-pill"]')).toHaveCount(0);
  await expect(page.locator('#mix-a-tech-315').locator('xpath=ancestor::label[1]')).toContainText('仅作文字说明');

  // 4. Mapuche 1380 (partial cost)
  await openHash(mixUrl({ civ: 'Mapuche', age: '4', techs: ['1380'], rows: [{ uid: '2568', qty: '10' }] }), {
    ready: '[data-testid="mixed-result"]',
    viewport: { width: 390, height: 900 },
  });
  await openSideATechs();
  const map1380 = page.locator('#mix-a-tech-1380').locator('xpath=ancestor::label[1]');
  await expect(map1380).toContainText('训练费部分可算');
  await expect(map1380.locator('[data-t="mix-tech-pill"]')).toHaveText('带入时按估算');

  // 5. Italians Fast Fire Ship 910 (unmodeled death-explosion) + 909 (unmodeled charge)
  await openHash(mixUrl({ civ: 'Italians', age: '4', techs: ['909', '910'], rows: [{ uid: '532', qty: '10' }] }), {
    ready: '[data-testid="mixed-result"]',
    viewport: { width: 390, height: 900 },
  });
  await openSideATechs();
  const ita910 = page.locator('#mix-a-tech-910').locator('xpath=ancestor::label[1]');
  await expect(ita910).toContainText('沉没爆炸');
  await expect(ita910.locator('[data-t="mix-tech-pill"]')).toHaveText('未建模');
  const shipRow0 = page.getByTestId('mix-a-row-0').locator('details.mix-row-stats');
  await shipRow0.locator('summary').click();
  await expect(shipRow0.locator('[data-t="mix-row-tech-receipt-a-0"]')).toContainText('虹吸管');
  await expect(shipRow0.locator('[data-t="mix-row-tech-receipt-a-0"]')).toContainText('燃烧弹');
  await expectNoHorizontalOverflow(page, 'AC4-ship@390');
  await expectNoWrappedNums(page, '#duel', 'AC4-ship@390');
});
