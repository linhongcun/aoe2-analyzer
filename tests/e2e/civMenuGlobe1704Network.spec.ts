import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import civs from '../../data/game/civs.json' with { type: 'json' };
import {
  BASE_TEXTURE_BYTES,
  BASE_TEXTURE_BUDGET,
  closeEvidenceContext,
  expectZeroGlobeNetwork,
  newEvidenceContext,
  waitForFirstOperableMarker,
  GlobeNetworkRecorder,
  type GlobeNetworkSnapshot,
} from './helpers/civMenuGlobe1704';

const CIVS_MENU_HASH = '#/civs?view=globe';

function hashOf(page: Page) {
  return new URL(page.url()).hash;
}

function civMenuLink(page: Page) {
  return page.locator('nav.mainnav .ngroup > a[data-t="civs"]');
}

interface EvidenceSegment {
  name: string;
  menuToListSwitchableMs?: number;
  menuToFirstPinMs?: number;
  network: GlobeNetworkSnapshot;
  zoomIncrement?: Record<string, { count: number; bytes: number }>;
}

async function evidenceSnapshot(page: Page, recorder: GlobeNetworkRecorder, name: string): Promise<EvidenceSegment> {
  return { name, network: await recorder.snapshot() };
}

async function runColdLoadEvidence(
  browser: Browser,
  viewport: { width: number; height: number },
  theme: 'light' | 'dark',
  baseURL: string,
  testInfo: TestInfo,
) {
  const segments: EvidenceSegment[] = [];
  const env = `Chromium ${browser.version()} 模拟，本地 vite preview 静态生产构建，禁 cache，无网络节流的实验室测量；非真机；viewport=${viewport.width}x${viewport.height}; theme=${theme}`;

  {
    const run = await newEvidenceContext(browser, viewport, theme, baseURL);
    await run.page.goto('./#/');
    await expect(run.page.locator('#home')).toBeVisible();
    if (viewport.width < 900) {
      await run.page.getByRole('button', { name: '菜单', exact: true }).click();
      await expect(run.page.locator('nav.mainnav')).toBeVisible();
    }
    await run.page.waitForLoadState('networkidle');
    segments.push(await evidenceSnapshot(run.page, run.recorder, '首页段'));
    expectZeroGlobeNetwork(segments.at(-1)!.network);
    await closeEvidenceContext(run.context, run.errors);
  }

  {
    const run = await newEvidenceContext(browser, viewport, theme, baseURL);
    await run.page.goto('./#/civs');
    await expect(run.page.locator('#grid .card')).toHaveCount(civs.length);
    await run.page.waitForLoadState('networkidle');
    segments.push(await evidenceSnapshot(run.page, run.recorder, '直接列表段'));
    expectZeroGlobeNetwork(segments.at(-1)!.network);
    await closeEvidenceContext(run.context, run.errors);
  }

  {
    const run = await newEvidenceContext(browser, viewport, theme, baseURL);
    await run.page.goto('./#/civs?view=invalid');
    await expect(run.page.getByRole('button', { name: '列表', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(run.page.locator('#grid .card')).toHaveCount(civs.length);
    await run.page.waitForLoadState('networkidle');
    segments.push(await evidenceSnapshot(run.page, run.recorder, '非法 view 列表段'));
    expectZeroGlobeNetwork(segments.at(-1)!.network);
    await closeEvidenceContext(run.context, run.errors);
  }

  const enterSegments: EvidenceSegment[] = [];
  for (const mode of ['menu', 'direct'] as const) {
    const run = await newEvidenceContext(browser, viewport, theme, baseURL);
    let clickAt: number;
    if (mode === 'menu') {
      await run.page.goto('./#/');
      const link = civMenuLink(run.page);
      if (viewport.width < 900) await run.page.getByRole('button', { name: '菜单', exact: true }).click();
      clickAt = performance.now();
      await link.click();
    } else {
      clickAt = performance.now();
      await run.page.goto(`./${CIVS_MENU_HASH}`);
    }
    const listButton = run.page.getByRole('button', { name: '列表', exact: true });
    await expect(listButton).toBeVisible();
    const menuToListSwitchableMs = performance.now() - clickAt;
    await waitForFirstOperableMarker(run.page);
    const menuToFirstPinMs = performance.now() - clickAt;
    expect(hashOf(run.page)).toBe(CIVS_MENU_HASH);
    const network = await run.recorder.snapshot();
    const segment: EvidenceSegment = {
      name: mode === 'menu' ? '菜单进入地球段' : '同构建直开地球对照段',
      menuToListSwitchableMs,
      menuToFirstPinMs,
      network,
    };
    segments.push(segment);
    enterSegments.push(segment);
    expect(network.globeComponentJs.count).toBe(1);
    expect(network.threeJs.count).toBe(1);
    expect(network.globeCss.count).toBe(1);
    expect(network.baseTextures.count).toBe(4);
    expect(network.baseTextures.bytes).toBe(BASE_TEXTURE_BYTES);
    expect(network.baseTextures.bytes).toBeLessThanOrEqual(BASE_TEXTURE_BUDGET);
    expect(network.hiResTextures.count).toBe(0);
    expect(network.civGeography.count).toBe(0);
    await closeEvidenceContext(run.context, run.errors);
  }

  const [menuSegment, directSegment] = enterSegments;
  for (const key of ['globeComponentJs', 'threeJs', 'globeCss', 'baseTextures', 'hiResTextures'] as const) {
    expect(menuSegment.network[key].count, `${key} count menu/direct`).toBe(directSegment.network[key].count);
    expect(menuSegment.network[key].bytes, `${key} bytes menu/direct`).toBe(directSegment.network[key].bytes);
  }

  {
    const run = await newEvidenceContext(browser, viewport, theme, baseURL);
    await run.page.goto(`./${CIVS_MENU_HASH}`);
    await waitForFirstOperableMarker(run.page);
    await expect.poll(async () => (await run.recorder.snapshot()).baseTextures.count).toBe(4);
    const beforeZoom = await run.recorder.snapshot();
    await run.page.getByTestId('globe-region-bar').getByRole('button', { name: '东亚', exact: true }).click();
    for (let i = 0; i < 4; i++) await run.page.getByRole('button', { name: '放大视图', exact: true }).click();
    await expect(run.page.getByTestId('civ-globe-stage')).toHaveAttribute('data-near-zoom', 'true');
    segments.push(await evidenceSnapshot(run.page, run.recorder, '主动拉近段'));
    const network = segments.at(-1)!.network;
    const increment = Object.fromEntries(
      (['globeComponentJs', 'threeJs', 'globeCss', 'baseTextures', 'hiResTextures', 'civGeography'] as const).map((key) => [
        key,
        { count: network[key].count - beforeZoom[key].count, bytes: network[key].bytes - beforeZoom[key].bytes },
      ]),
    );
    expect(network.baseTextures.count).toBe(4);
    expect(network.baseTextures.bytes).toBe(BASE_TEXTURE_BYTES);
    for (const key of ['globeComponentJs', 'threeJs', 'globeCss', 'baseTextures', 'hiResTextures', 'civGeography'] as const) {
      expect(increment[key]!.count, `主动拉近增量 ${key}`).toBe(0);
      expect(increment[key]!.bytes, `主动拉近增量 ${key}`).toBe(0);
    }
    segments.at(-1)!.zoomIncrement = increment;
    await closeEvidenceContext(run.context, run.errors);
  }

  const report = {
    sha: runSha(),
    viewport,
    devicePixelRatio: 1,
    theme,
    environment: env,
    segments,
  };
  const outputPath = testInfo.outputPath(`civ-menu-globe-coldload-${viewport.width}-${theme}.json`);
  writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  await testInfo.attach(`civ-menu-globe-coldload-${viewport.width}-${theme}`, { path: outputPath, contentType: 'application/json' });
  return report;
}

function runSha() {
  try {
    const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim();
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return process.env.GITHUB_SHA ?? 'unknown';
  }
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
] as const) {
  test(`冷加载五段生产取证与直开地球对照 @${viewport.width}`, async ({ browser, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    const report = await runColdLoadEvidence(browser, viewport, 'light', baseURL, testInfo);
    expect(report.segments.map((segment) => segment.name)).toEqual([
      '首页段',
      '直接列表段',
      '非法 view 列表段',
      '菜单进入地球段',
      '同构建直开地球对照段',
      '主动拉近段',
    ]);
    const menu = report.segments.find((segment) => segment.name === '菜单进入地球段')!;
    const direct = report.segments.find((segment) => segment.name === '同构建直开地球对照段')!;
    expect(menu.menuToListSwitchableMs).toBeGreaterThanOrEqual(0);
    expect(menu.menuToFirstPinMs).toBeGreaterThanOrEqual(0);
    expect(direct.menuToListSwitchableMs).toBeGreaterThanOrEqual(0);
    expect(direct.menuToFirstPinMs).toBeGreaterThanOrEqual(0);
  });
}
