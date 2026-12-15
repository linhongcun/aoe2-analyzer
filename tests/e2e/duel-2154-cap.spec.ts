import { readFileSync } from 'node:fs';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectUnobscured44Targets,
  hashParams,
  test,
  type Page,
  wrappedFragments,
} from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const BASE = '/duel?a=569.Franks.4.c&b=359.Japanese.4.c&m=n';

function mixUrl(a: MixedDuelInput['a'], b: MixedDuelInput['b'], extra?: { elevation?: 'a' | 'b'; terrainFormation?: 'staggered' | 'chokepoint' }): string {
  return `/duel?${encodeMixedDuel({ rule: MIXED_RULE, data: CURRENT_DATA, a, b, ...extra }).toString()}`;
}

async function installWorkerProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = { posts: [] as string[] };
    Object.defineProperty(window, '__capWorkerProbe', { value: state, configurable: true });
    const NativeWorker = window.Worker;
    class ProbeWorker extends EventTarget {
      private native: Worker | null = null;
      constructor(
        private readonly url: string | URL,
        private readonly opts?: WorkerOptions,
      ) {
        super();
      }
      private ensureNative(): Worker {
        if (!this.native) {
          this.native = new NativeWorker(this.url, this.opts);
          this.native.addEventListener('message', (event) => this.dispatchEvent(new MessageEvent('message', { data: event.data })));
          this.native.addEventListener('error', (event) => this.dispatchEvent(new ErrorEvent('error', { message: event.message })));
        }
        return this.native;
      }
      postMessage(message: unknown, transfer?: Transferable[]): void {
        if (message && typeof message === 'object') state.posts.push(String((message as { type?: unknown }).type ?? 'unknown'));
        if (transfer) this.ensureNative().postMessage(message, transfer);
        else this.ensureNative().postMessage(message);
      }
      terminate(): void {
        this.native?.terminate();
        this.native = null;
      }
    }
    Object.defineProperty(window, 'Worker', { value: ProbeWorker, configurable: true, writable: true });
  });
}

async function workerPosts(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __capWorkerProbe?: { posts: string[] } }).__capWorkerProbe?.posts ?? []);
}

async function expectCapA11y(page: Page, label: string): Promise<void> {
  await expectNoHorizontalOverflow(page, `${label} 无横向溢出`);
  await expectNoWrappedNums(page, '[data-t="replay-fallback"]', `${label} 回落卡数字不折行`);
  expect(await wrappedFragments(page, '[data-t="replay-fallback"]', /[AB] \+?\d+/), `${label} 侧别数字片语不折行`).toEqual([]);
  expect(await page.locator('ul[role="status"],ol[role="status"]').count(), `${label} ul/ol[role=status]=0`).toBe(0);
  await expectAxeClean(page, { include: '#duel', tags: AXE_TAGS, label: `${label} Axe 0 违规` });
}

test('图 01/05：冷开 121 单侧超限显示同模型对照、诚实环境摘要；主动降档前不请求 2D，点后恢复真实 2D 并聚焦新结果', async ({ page, openHash }) => {
  await installWorkerProbe(page);
  await openHash(`${BASE}&na=85&nb=121&el=b&tf=c`, { ready: '[data-t="cap-compare"]', viewport: { width: 1280, height: 900 } });

  const fallback = page.locator('[data-t="replay-fallback"]');
  await expect(page.locator('[data-t="replay-phase"]')).toHaveClass(/is-warn/);
  await expect(fallback).toContainText('B 方 121 人，超过每侧 120 个实体的上限。');
  await expect(fallback).toContainText('A 85 vs B 121，本局未取得 2D 轨迹。');
  await expect(page.locator('[data-t="replay-fallback-env"]')).toHaveText('B 占高地 · 窄口隘口 本局暂未计入，分享链接已保留所选参数。');
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('快速解析对照');
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('B +1');
  await expect(page.locator('[data-t="cap-trend"]')).toHaveText('A 方仍胜，存活减少 2 人。');

  const table = page.locator('[data-t="cap-data"]');
  await expect(page.locator('[data-t="cap-data"] table')).toHaveAttribute('aria-label', '两档均按开阔平地快速解析估算');
  await expect(table.locator('thead th').first()).toContainText('快速解析');
  await expect(table).not.toContainText('档位');
  await expect(table).toContainText('参照档');
  await expect(table).toContainText('2D 上限规模');
  await expect(table).toContainText('85 vs 120');
  await expect(table).toContainText('16 人');
  await expect(table).toContainText('3035');
  await expect(table).toContainText('57.39 游戏秒');
  await expect(table).toContainText('当前档');
  await expect(table).toContainText('本局主战果');
  await expect(table).toContainText('85 vs 121');
  await expect(table).toContainText('14 人');
  await expect(table).toContainText('2540');
  await expect(table).toContainText('59.29 游戏秒');
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('两档都用开阔平地快速解析估算。');
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('仅作同模型增兵趋势对照，不推翻 2D 结论。');
  await expect(fallback).toContainText('快速解析按共享接触面估算，不计高地、阵型地形、友伤与 2D 专属机制。');

  const envBanner = page.locator('[data-t="duel-env-result-banner"]');
  await expect(envBanner).toContainText('已选战场环境（本局暂未计入）');
  await expect(envBanner).toContainText('B 占高地 · 窄口隘口。所选参数已保留在页面和分享链接中。将每侧调至 120 个实体以内，进入 2D 后生效。');
  await expect(envBanner).not.toContainText('均已同步生效');
  await expect(envBanner).not.toContainText('×1.25');
  expect(await workerPosts(page)).toEqual([]);
  await expectUnobscured44Targets(page.locator('[data-t="cap-run"],[data-t="replay-fallback-edit"]'), '超限回落卡动作 44×44');
  await expectCapA11y(page, '1280 浅色超限对照');

  await page.locator('[data-t="cap-run"]').click();
  await expect(page.locator('[data-t="replay-stage-canvas"]')).toBeVisible({ timeout: 20_000 });
  expect(hashParams(page).get('na')).toBe('85');
  expect(hashParams(page).get('nb')).toBe('120');
  expect(hashParams(page).get('el')).toBe('b');
  expect(hashParams(page).get('tf')).toBe('c');
  await expect(page.locator('[data-t="duel-outcome-head"] h2')).toBeFocused();
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('2D 逐单位仿真');
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('终局存活 81 / 120');
  await expect(page.locator('[data-t="cap-compare"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('下方 2D 回放、10 局均值参照与分享图均已同步生效');
  const posts = await workerPosts(page);
  expect(posts[0]).toBe('run');
  expect(posts).not.toContain('batch');
});

test('主动降档后立刻改配置时，旧降档请求不得把焦点拉回新结果', async ({ page, openHash }) => {
  await openHash(`${BASE}&na=130&nb=140`, { ready: '[data-t="cap-compare"]', viewport: { width: 1280, height: 900 } });
  await page.locator('[data-t="cap-run"]').click();
  await page.locator('#duel-nb').fill('121');
  await expect(page.locator('[data-t="cap-compare"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-t="cap-data"]')).toContainText('120 vs 121');
  await expect(page.locator('#duel-nb')).toBeFocused();
  await expect(page.locator('[data-t="duel-outcome-head"] h2')).not.toBeFocused();

  await page.locator('#duel-nb').fill('120');
  await expect(page.locator('[data-t="replay-stage-canvas"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-t="duel-outcome-head"] h2')).not.toBeFocused();
  await expect(page.locator('#duel-nb')).toBeFocused();
});

test('图 02：连续步进、互换、无效草稿与编辑回焦均按新快照刷新，双侧超限同时披露', async ({ page, openHash }) => {
  await openHash(`${BASE}&na=85&nb=121`, { ready: '[data-t="cap-compare"]', viewport: { width: 1280, height: 900 } });
  await page.locator('[data-t="replay-fallback-edit"]').click();
  await expect(page.locator('#duel-nb')).toBeFocused();
  await expect(page.locator('#duel-nb')).toHaveValue('121');

  await page.locator('#duel-nb').fill('150');
  await expect(page.locator('[data-t="cap-trend"]')).toHaveText('胜方从 A 方变为 B 方。', { timeout: 10_000 });
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('B +30');
  const farTable = page.locator('[data-t="cap-data"]');
  await expect(farTable).toContainText('85 vs 120');
  await expect(farTable).toContainText('85 vs 150');
  await expect(farTable).toContainText('61 人');

  await page.getByRole('button', { name: '互换 A、B 双方' }).click();
  await expect(page.locator('[data-t="cap-data"]')).toContainText('120 vs 85', { timeout: 10_000 });
  await expect(page.locator('[data-t="cap-data"]')).toContainText('150 vs 85');
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('A +30');

  await page.locator('#duel-nb').fill('0');
  await expect(page.locator('[data-t="duel-input-invalid"]')).toContainText('输入有误，暂不计算');
  await expect(page.locator('[data-t="cap-compare"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-sticky-result"]')).toHaveCount(0);
  await page.locator('#duel-nb').fill('85');
  await expect(page.locator('[data-t="cap-compare"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-t="cap-data"]')).toContainText('150 vs 85');

  await openHash(`${BASE}&na=130&nb=140`, { ready: '[data-t="cap-compare"]', viewport: { width: 1280, height: 900 } });
  const both = page.locator('[data-t="replay-fallback"]');
  await expect(both).toContainText('A 方 130 人、B 方 140 人，超过每侧 120 个实体的上限。');
  await expect(both).toContainText('A 130 vs B 140，本局未取得 2D 轨迹。');
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('A +10');
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('B +20');
  await expect(page.locator('[data-t="cap-trend"]')).toHaveText('A 方仍胜，存活减少 2 人。');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('120 vs 120');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('67 人');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('12864');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('130 vs 140');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('65 人');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('12369');
  await expect(page.locator('[data-t="replay-fallback-edit"]')).toHaveText('修改双方数量');
  await expect(page.locator('[data-t="cap-run"]')).toHaveText('切至 120 vs 120 查看 2D');
  await page.locator('[data-t="replay-fallback-edit"]').click();
  await expect(page.locator('#duel-nb')).toBeFocused();
});

test('图 03/04：m=r/w/t 边界档精确一致，预算改动但实派不变时只刷新当前档，参数区降档写回规范 URL', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.c&b=359.Japanese.4.c&m=r&bud=7300', { ready: '[data-t="cap-compare"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('A +1');
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('B +1');
  await expect(page.locator('[data-t="cap-trend"]')).toHaveText('B 方仍胜，存活仍为 72 人。');
  const rTable = page.locator('[data-t="cap-data"]');
  await expect(rTable).toContainText('资源预算');
  await expect(rTable).toContainText('7200');
  await expect(rTable).toContainText('53 vs 120');
  await expect(rTable).toContainText('7300');
  await expect(rTable).toContainText('54 vs 121');
  await expect(rTable).toContainText('72 人');
  await expect(page.locator('[data-t="cap-top"]')).toContainText('超 2D 上限 · 每侧 ≤ 120 个实体');
  await expect(page.locator('[data-t="cap-top-run"]')).toHaveText('一键降至 2D 上限（7200）');
  await expect(page.locator('[data-t="replay-fallback-edit"]')).toHaveText('修改资源预算');
  await page.locator('[data-t="replay-fallback-edit"]').click();
  await expect(page.locator('#duel-bud')).toBeFocused();

  await page.locator('#duel-bud').fill('7299');
  await expect(rTable).toContainText('7299', { timeout: 10_000 });
  await expect(rTable).toContainText('54 vs 121');
  await expect(rTable).toContainText('53 vs 120');
  await expect(page.locator('[data-t="cap-top-run"]')).toHaveText('一键降至 2D 上限（7200）');
  await expectUnobscured44Targets(page.locator('[data-t="cap-top-run"],[data-t="cap-run"]'), 'm=r 两处降档按钮 44×44');

  await openHash('/duel?a=569.Franks.4.c&b=359.Japanese.4.c&m=w&bud=7000', { ready: '[data-t="cap-compare"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="cap-top"]')).toHaveCount(0);
  await expect(page.locator('[data-t="cap-trend"]')).toHaveText('B 方仍胜，存活仍为 79 人。');
  const wTable = page.locator('[data-t="cap-data"]');
  await expect(wTable).toContainText('加权预算');
  await expect(wTable).toContainText('6900');
  await expect(wTable).toContainText('48 vs 120');
  await expect(wTable).toContainText('7000');
  await expect(wTable).toContainText('49 vs 121');
  await expect(wTable).toContainText('4695');
  await expect(wTable).toContainText('4740');
  await expect(page.locator('[data-t="cap-run"]')).toHaveText('一键降至 2D 上限（6900）');
  await expect(page.locator('[data-t="replay-fallback-edit"]')).toHaveText('修改加权预算');

  await openHash('/duel?a=569.Franks.4.c&b=359.Japanese.4.c&m=t&vil=25&min=10', { ready: '[data-t="cap-compare"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('A +4');
  await expect(page.locator('[data-t="cap-compare"]')).toContainText('B +10');
  await expect(page.locator('[data-t="cap-trend"]')).toHaveText('B 方仍胜，存活增加 7 人。');
  const tTable = page.locator('[data-t="cap-data"]');
  await expect(tTable).toContainText('村民 × 分钟');
  await expect(tTable).toContainText('23 × 10');
  await expect(tTable).toContainText('48 vs 120');
  await expect(tTable).toContainText('25 × 10');
  await expect(tTable).toContainText('52 vs 130');
  await expect(tTable).toContainText('86 人');
  await expect(page.locator('[data-t="cap-top-run"]')).toHaveText('一键降至 2D 上限（23 村民）');
  await expect(page.locator('[data-t="replay-fallback-edit"]')).toHaveText('修改村民或时间');
  await page.locator('[data-t="replay-fallback-edit"]').click();
  await expect(page.locator('#duel-vil')).toBeFocused();
  await page.locator('[data-t="cap-top-run"]').click();
  await expect(page.locator('#duel-vil')).toBeFocused();
  expect(hashParams(page).get('vil')).toBe('23');
  expect(hashParams(page).get('min')).toBeNull();
  await expect(page.locator('[data-t="replay-stage-canvas"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-t="cap-compare"]')).toHaveCount(0);

  await openHash('/duel?a=569.Franks.4.c&b=359.Japanese.4.c&m=t&vil=25&min=10', {
    ready: '[data-t="cap-compare"]',
    viewport: { width: 390, height: 844 },
    theme: 'dark',
  });
  if ((await page.locator('[data-t="cap-toggle"]').getAttribute('aria-expanded')) !== 'true') await page.locator('[data-t="cap-toggle"]').click();
  await expect(page.locator('[data-t="cap-data"]')).toBeVisible();
  const capTimeSubFontSize = await page
    .locator('.cap-time-sub')
    .first()
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  expect(capTimeSubFontSize, '390×844 m=t 展开明细副表头字号不得低于 12px').toBeGreaterThanOrEqual(12);
  await expectNoHorizontalOverflow(page, '390×844 m=t 展开明细无横向溢出');
  await expectNoWrappedNums(page, '[data-t="cap-compare"]', '390×844 m=t 展开明细数字不折行');
});

test('图 06：混编含建筑披露组成且绝不生成伪对照；纯野战多行给混编警示并按较多实体侧回焦', async ({ page, openHash }) => {
  const buildingUrl = mixUrl(
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '85' }] },
    {
      civ: 'Japanese',
      age: '4',
      techs: [],
      rows: [{ uid: '359', qty: '115' }],
      buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '10', entry: 'enter' }] }],
    },
    { elevation: 'b', terrainFormation: 'chokepoint' },
  );
  await openHash(buildingUrl, { ready: '[data-t="replay-fallback"]', viewport: { width: 390, height: 844 } });
  const mixedFallback = page.locator('[data-t="replay-fallback"]');
  await expect(mixedFallback).toContainText('B 方 126 个实体，超过每侧 120 个实体的上限。');
  await expect(mixedFallback).toContainText('A 85 vs B 126，本局未取得 2D 轨迹。');
  await expect(mixedFallback).toContainText('B 方含 115 名野战兵、1 座建筑、10 名可战斗驻军。');
  await expect(page.locator('[data-t="replay-fallback-buildings"]')).toContainText('仅计算野战部队，建筑和驻军未计入。');
  await expect(page.locator('[data-t="replay-fallback-buildings"]')).toContainText(
    '无法与含建筑的 2D 混编战果直接对照。请将每侧合计调至 120 个实体以内，再用 2D 推演。',
  );
  await expect(page.locator('[data-t="cap-compare"]')).toHaveCount(0);
  await expect(page.locator('[data-t="cap-run"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-fallback-edit"]')).toHaveText('修改建筑与驻军');
  await expect(page.locator('[data-testid="duel-sticky-result"]')).toContainText('快速解析');
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('已选战场环境（本局暂未计入）');
  await expectCapA11y(page, '390 混编建筑超限');

  await page.locator('[data-t="replay-fallback-edit"]').click();
  await expect(page.locator('[data-t="mix-b-bldg-slot-0"] .mix-bldg-summary-btn')).toBeFocused();

  const fieldUrl = mixUrl(
    {
      civ: 'Franks',
      age: '4',
      techs: [],
      rows: [
        { uid: '569', qty: '80' },
        { uid: '4', qty: '51' },
      ],
    },
    {
      civ: 'Japanese',
      age: '4',
      techs: [],
      rows: [
        { uid: '359', qty: '70' },
        { uid: '4', qty: '55' },
      ],
    },
  );
  await openHash(fieldUrl, { ready: '[data-t="replay-fallback"]', viewport: { width: 1280, height: 900 } });
  const pureFallback = page.locator('[data-t="replay-fallback"]');
  await expect(pureFallback).toContainText('A 方 131 人、B 方 125 人，超过每侧 120 个实体的上限。');
  await expect(pureFallback).toContainText('自动减兵可能改变混编比例，本局不拆行对照。请将每侧合计调至 120 人以内，再用 2D 推演。');
  await expect(pureFallback).not.toContainText('B 方含');
  await expect(page.locator('[data-t="cap-compare"]')).toHaveCount(0);
  await expect(page.locator('[data-t="cap-run"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-fallback-edit"]')).toHaveText('修改混编配置');
  await page.locator('[data-t="replay-fallback-edit"]').click();
  await expect(page.locator('#mix-a-qty-0')).toBeFocused();
});

test('图 07/08：窄屏徽标、折叠开合与重置、平局停止读数、静态和超 200 均不误入对照', async ({ page, openHash }) => {
  await openHash(`${BASE}&na=85&nb=121`, { ready: '[data-t="cap-compare"]', viewport: { width: 390, height: 844 }, theme: 'dark' });
  const sticky = page.locator('[data-testid="duel-sticky-result"]');
  await expect(sticky).toContainText('快速解析');
  await expect(sticky).toContainText('A · 游侠 获胜');
  const stickyModelFontSize = await sticky.locator('[data-t="cap-model"]').evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  expect(stickyModelFontSize, '390×844 吸顶模型徽标字号不得低于 12px').toBeGreaterThanOrEqual(12);
  const toggle = page.locator('[data-t="cap-toggle"]');
  await expect(toggle).toHaveText('展开两档明细');
  await expect(page.locator('[data-t="cap-data"]')).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveText('收起两档明细');
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-t="cap-data"]')).toBeVisible();
  await expect(page.locator('[data-t="cap-data"] thead th').first()).toContainText('快速解析');
  await expect(page.locator('[data-t="cap-data"]')).not.toContainText('指标');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('85 vs 120');
  await expectNoHorizontalOverflow(page, '390 展开对照无横向溢出');
  await expectNoWrappedNums(page, '[data-t="cap-compare"]', '390 对照数字不折行');
  await expectAxeClean(page, { include: '#duel', tags: AXE_TAGS, label: '390 深色展开 Axe 0 违规' });

  await page.locator('#duel-nb').fill('122');
  await expect(page.locator('[data-t="cap-toggle"]')).toHaveText('展开两档明细', { timeout: 10_000 });
  await expect(page.locator('[data-t="cap-data"]')).toBeHidden();

  await openHash('/duel?a=440.Franks.4.f&b=569.Franks.4.f&m=1', { ready: '#duel-res', viewport: { width: 390, height: 844 } });
  await expect(page.locator('[data-testid="duel-sticky-result"]')).toContainText('静态对照');
  await expect(page.locator('[data-t="cap-compare"]')).toHaveCount(0);

  await openHash('/duel?a=569.Franks.4.c&b=569.Franks.4.c&m=n&na=121&nb=121', { ready: '[data-t="cap-compare"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="cap-trend"]')).toHaveText('两档均为「平局 · 同时全灭」。请查看停止时的存活数。');
  const drawTable = page.locator('[data-t="cap-data"]');
  await expect(drawTable).toContainText('平局 · 同时全灭');
  await expect(drawTable).toContainText('A 0 · B 0');
  await expect(drawTable).toContainText('—');
  await expect(drawTable).not.toContainText('获益');

  await openHash('/duel?a=474.Magyars.4.f&b=492.Britons.4.f&m=n&na=121&nb=134&ka=1&kb=1', {
    ready: '[data-t="cap-compare"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="cap-trend"]')).toHaveText('两档均为「未分 · 脱离接战」。请查看停止时的存活数。');
  const disengagedTable = page.locator('[data-t="cap-data"]');
  await expect(disengagedTable).toContainText('A 95 · B 100');
  await expect(disengagedTable).toContainText('A 93 · B 115');
  await expect(disengagedTable).toContainText('10.4 游戏秒');
  await expect(disengagedTable).toContainText('—');

  await openHash('/duel?a=569.Franks.4.c&b=359.Japanese.4.c&m=r&bud=30000', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#duel-res')).toContainText('群战结果未生成');
  await expect(page.locator('#duel-res')).toContainText('超过每方 200 个单位的模拟上限');
  await expect(page.locator('[data-t="cap-compare"]')).toHaveCount(0);
  await expect(page.locator('[data-t="cap-run"]')).toHaveCount(0);
  expect(await page.locator('ul[role="status"],ol[role="status"]').count()).toBe(0);
});

test('响应式与主题收口：1280/390 × 浅深四态零溢出、零 Axe 违规、零 role=status 列表', async ({ page, openHash }) => {
  for (const width of [1280, 390] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(`${BASE}&na=85&nb=121&el=b&tf=c`, {
        ready: '[data-t="cap-compare"]',
        viewport: { width, height: width === 390 ? 844 : 900 },
        theme,
      });
      if (width === 390 && (await page.locator('[data-t="cap-toggle"]').getAttribute('aria-expanded')) !== 'true')
        await page.locator('[data-t="cap-toggle"]').click();
      await expectCapA11y(page, `${width} ${theme}`);
    }
  }
});
