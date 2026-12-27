/**
 * 全局搜索拼音边界（ü 输入 u、精锐合并前缀）与构建产物入口包体预算检查
 * （原 v080-123 有效回归迁入业务域 E2E，Issue 2391；7 路预算与跨路由零泄漏护栏，issue 2624）。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import ts from 'typescript';
import { expect, test, type Page } from '@playwright/test';

async function searchPalette(page: Page, q: string) {
  await page.goto('./');
  await page.locator('#home').waitFor();
  await page.keyboard.press('Control+k');
  const box = page.getByRole('combobox', { name: '全局搜索', exact: true });
  await expect(box).toBeVisible();
  await box.fill(q);
  await expect(page.locator('.cmdk-list li, .cmdk-empty').first()).toBeVisible();
  return page.locator('.cmdk-list li, .cmdk-empty');
}

function buildStaticGraph() {
  const dir = resolve('dist/assets');
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  const info = new Map<string, { f: string; buf: Buffer; txt: string; gz: number; imports: string[] }>();
  for (const f of files) {
    const buf = readFileSync(join(dir, f));
    const txt = buf.toString('utf8');
    const sf = ts.createSourceFile(f, txt, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    const imports = new Set<string>();
    for (const st of sf.statements) {
      if ((ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) && st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)) {
        const spec = st.moduleSpecifier.text;
        if (spec.startsWith('./') && spec.endsWith('.js')) imports.add(spec.slice(2));
      }
    }
    info.set(f, { f, buf, txt, gz: gzipSync(buf).length, imports: [...imports] });
  }
  const find = (re: RegExp) => files.filter((f) => re.test(f));
  const closure = (roots: readonly string[]) => {
    const seen = new Set<string>();
    const q = [...roots];
    while (q.length) {
      const f = q.shift()!;
      if (!f || seen.has(f) || !info.has(f)) continue;
      seen.add(f);
      for (const imp of info.get(f)!.imports) if (!seen.has(imp)) q.push(imp);
    }
    return [...seen].sort();
  };
  return { files, info, find, closure };
}

test.describe('全局搜索拼音边界', () => {
  test('全拼 nuzhen（ü 输入 u）命中女真、yinjiaqiangbingzhang 与精锐前缀 jryjqbz/jryjqb 命中印加枪兵长', async ({ page }) => {
    await expect((await searchPalette(page, 'nuzhen')).filter({ hasText: '女真' }).first()).toBeVisible();
    const box = page.getByRole('combobox', { name: '全局搜索', exact: true });
    await box.fill('yinjiaqiangbingzhang');
    await expect(page.locator('.cmdk-list li').filter({ hasText: '印加枪兵长' }).first()).toBeVisible();
    for (const q of ['jryjqbz', 'jryjqb']) {
      await box.fill(q);
      await expect(page.locator('.cmdk-list li').filter({ hasText: '印加枪兵长' }).first(), q).toBeVisible();
    }
  });
});

test.describe('构建产物与入口包体预算', () => {
  // 基线 162,023 字节（v0.27.0 改前入口 gzip）减 40 KB = 121,063 字节
  const MAIN_GZIP_LIMIT = 162_023 - 40 * 1024;
  const LOCKED_PREFIXES = [
    'index-', 'core-', 'trees-', 'relicIncome-', 'bonusUsage-', 'BonusBody-', 'CommandPalette-',
    'search-', 'mapCatalog-', 'civFormations-', 'BuildingDetail-', 'SandboxArabiaStrategyPanel-', 'SandboxArenaStrategyPanel-',
  ] as const;

  test('dist JS 不包含运行时拼音库代码且入口 gzip <= 121,063 字节', () => {
    const { files, info, find } = buildStaticGraph();
    expect(files.filter((f) => /pinyin/i.test(info.get(f)!.txt))).toEqual([]);
    const entries = find(/^index-.*\.js$/).map((f) => ({ f, gz: info.get(f)!.gz }));
    expect(entries.length, entries.map((e) => e.f).join(', ')).toBe(1);
    expect(MAIN_GZIP_LIMIT).toBe(121_063);
    expect(entries[0]!.gz, `入口 ${entries[0]!.f} gzip ${entries[0]!.gz}`).toBeLessThanOrEqual(MAIN_GZIP_LIMIT);
  });

  test('12 组 13 个锁定前缀恰好各 1 个，7 条 PRD 路由完整挂载根静态闭包与零泄漏护栏全过（issue 2624）', () => {
    const { files, info, find, closure } = buildStaticGraph();
    for (const prefix of LOCKED_PREFIXES) {
      expect(files.filter((f) => f.startsWith(prefix)), prefix).toHaveLength(1);
    }
    const mustOne = (re: RegExp, label: string): string => {
      const hits = find(re);
      expect(hits, `必需挂载根 ${label}`).toHaveLength(1);
      return hits[0]!;
    };
    const idx = mustOne(/^index-/, 'index');
    const core = mustOne(/^core-/, 'core');
    const trees = mustOne(/^trees-/, 'trees');
    const entryText = info.get(idx)!.txt;
    expect(entryText).not.toMatch(/black-forest|golden-swamp|salt-marsh|黑森林/);
    expect(entryText).not.toMatch(/mapModels|actualGridDimensionTiles|enclosedKind/);
    expect(closure([mustOne(/^CommandPalette-/, 'CommandPalette')]).filter((f) => /^(mapCatalog|map-shared|productionMode)-/.test(f))).toEqual([]);

    // PageMeta 已随 index 静态挂载；法兰克含 CivDetailPage/BonusBody/CivDetailShareCard/CivTechTree/bonusUsage/core/trees；PK 含 Duel/core/trees；沙盘按 TRD 表 A 排除异步 core/trees。
    const routes: readonly (readonly [string, string[], readonly [number, number, number], RegExp])[] = [
      ['#/', [idx], [5, 440, 138], /relic-logic|relicIncome|page-metadata|buildSim|mapModel-|mapCatalog|productionMode/],
      ['#/civ/Franks', [idx, mustOne(/^CivDetailPage-/, 'CivDetailPage'), mustOne(/^BonusBody-/, 'BonusBody'), mustOne(/^CivDetailShareCard-/, 'CivDetailShareCard'), mustOne(/^CivTechTree-/, 'CivTechTree'), mustOne(/^bonusUsage-/, 'bonusUsage'), core, trees], [22, 2100, 435], /relic-logic|relicIncome|page-metadata|mapModel-|mapCatalog|duel-core|duel-engine|sim2d-runtime|garrison_general/],
      ['#/maps', [idx, mustOne(/^Maps-/, 'Maps')], [12, 720, 225], /mapModel-|relic-logic|relicIncome|page-metadata|buildSim|steadyState|datEffects|realCost|garrison_general/],
      ['#/maps?map=arena', [idx, mustOne(/^Maps-/, 'Maps'), mustOne(/^MapPhysicalWorkbench-/, 'MapPhysicalWorkbench'), mustOne(/^mapModel-arena-1v1-/, 'mapModel-arena-1v1')], [18, 1100, 320], /mapModel-(?!arena-1v1)|relic-logic|relicIncome|page-metadata|buildSim|steadyState|datEffects|realCost|garrison_general/],
      ['#/sandbox', [idx, mustOne(/^BuildOrderList-/, 'BuildOrderList'), mustOne(/^CustomBuildPlanner-/, 'CustomBuildPlanner')], [24, 2350, 665], /mapModel-|relic-logic|relicIncome|page-metadata|sim2d-runtime|garrison_general/],
      ['#/sandbox?map=arena', [idx, mustOne(/^BuildOrderList-/, 'BuildOrderList'), mustOne(/^CustomBuildPlanner-/, 'CustomBuildPlanner'), mustOne(/^mapModel-arena-1v1-/, 'mapModel-arena-1v1'), mustOne(/^SandboxMapStrategySlot-/, 'SandboxMapStrategySlot')], [26, 2420, 680], /mapModel-(?!arena-1v1)|relic-logic|relicIncome|page-metadata|sim2d-runtime|garrison_general/],
      ['#/duel', [idx, mustOne(/^Duel-/, 'Duel'), core, trees], [25, 2780, 680], /garrisonGeneral|garrison_general|MixedDuel|relic-logic|relicIncome|page-metadata|mapModel-|sim2d-runtime/],
    ];
    for (const [label, roots, [maxCh, maxRawK, maxGzK], forbidden] of routes) {
      const list = closure(roots);
      const raw = list.reduce((s, f) => s + info.get(f)!.buf.length, 0);
      const gz = list.reduce((s, f) => s + info.get(f)!.gz, 0);
      expect(list.length, `${label} chunks`).toBeLessThanOrEqual(maxCh);
      expect(raw, `${label} raw`).toBeLessThanOrEqual(maxRawK * 1024);
      expect(gz, `${label} gz`).toBeLessThanOrEqual(maxGzK * 1024);
      expect(list.filter((f) => forbidden.test(f)), `${label} leaks`).toEqual([]);
    }
    expect(closure([idx, mustOne(/^Maps-/, 'Maps'), mustOne(/^MapPhysicalWorkbench-/, 'MapPhysicalWorkbench'), mustOne(/^mapModel-arena-1v1-/, 'mapModel-arena-1v1')]).filter((f) => f.startsWith('mapModel-'))).toHaveLength(1);
    expect(closure([idx, mustOne(/^BuildOrderList-/, 'BuildOrderList'), mustOne(/^CustomBuildPlanner-/, 'CustomBuildPlanner'), mustOne(/^mapModel-arena-1v1-/, 'mapModel-arena-1v1'), mustOne(/^SandboxMapStrategySlot-/, 'SandboxMapStrategySlot')]).filter((f) => f.startsWith('mapModel-'))).toHaveLength(1);
    expect(files.filter((f) => f.startsWith('mapModel-'))).toHaveLength(16);
  });

  test('冷开 #/maps 无操作时不下载完整 mapModel 分块（issue 2624）', async ({ page }) => {
    const modelReqs: string[] = [];
    page.on('request', (req) => {
      if (/\/mapModel-.*\.js(\?|$)/.test(req.url())) modelReqs.push(req.url());
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/maps', { waitUntil: 'networkidle' });
    await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
    await page.waitForTimeout(1500);
    expect(modelReqs).toEqual([]);
  });

  test('地图详情切档快照持久化、失败态文案与点回原档撤销在途请求（issue 2624）', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            (window as unknown as { __copiedMapUrl?: string }).__copiedMapUrl = text;
          },
        },
      });
    });
    const readCopied = async () => {
      await page.locator('[data-testid="map-copy-detail-link"] button').click();
      return page.evaluate(() => (window as unknown as { __copiedMapUrl?: string }).__copiedMapUrl ?? '');
    };
    const sizeBtn = (sz: string) => page.getByRole('group', { name: '对局规模' }).getByRole('button', { name: new RegExp(`^${sz}`) });

    let release3v3: (() => void) | null = null;
    let abort3v3 = true;
    await page.route(/\/mapModel-arena-3v3-.*\.js(\?|$)/, async (route) => {
      await new Promise<void>((res) => { release3v3 = res; });
      if (abort3v3) await route.abort();
      else await route.continue();
    });

    // 路径 1：1v1 -> 2v2 完成 -> 回缓存 1v1 -> 挂起并中止 3v3 -> 重试一次恢复
    await page.goto('./#/maps?map=arena', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('map-physical-workbench')).toBeVisible();
    await sizeBtn('2v2').click();
    await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', /src_size=2v2/);
    await sizeBtn('1v1').click();
    await expect(sizeBtn('1v1')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('map-sandbox-link')).not.toHaveAttribute('href', /src_size=2v2/);

    await sizeBtn('3v3').click();
    await expect.poll(() => Boolean(release3v3)).toBe(true);
    await expect(sizeBtn('1v1')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('map-sandbox-link')).not.toHaveAttribute('href', /src_size=2v2/);
    expect(await readCopied()).not.toContain('size=2v2');

    abort3v3 = true;
    release3v3!();
    release3v3 = null;
    await expect(page.getByTestId('map-manifest-error')).toBeVisible();
    await expect(page.getByTestId('map-manifest-error')).toContainText('地图资料加载失败，请重试。');
    await expect(page.getByTestId('map-manifest-error')).not.toContainText('正在读取地图资料');
    await expect(page.getByTestId('map-physical-workbench')).toHaveCount(0);
    await expect(page.getByTestId('map-sandbox-link')).toHaveCount(0);
    expect(await readCopied()).not.toContain('size=2v2');
    expect(await readCopied()).toContain('size=3v3');

    abort3v3 = false;
    await page.getByTestId('map-manifest-retry').click();
    await expect.poll(() => Boolean(release3v3)).toBe(true);
    release3v3!();
    await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', /src_size=3v3/);

    // 路径 2 与路径 3：新上下文测偏远等待态保留 tier=max/seed=max，以及慢 2v2 点回 1v1 撤销在途请求
    const ctx2 = await page.context().browser()!.newContext({ viewport: { width: 1280, height: 900 } });
    const p2 = await ctx2.newPage();
    await p2.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            (window as unknown as { __copiedMapUrl?: string }).__copiedMapUrl = text;
          },
        },
      });
    });
    let release2v2: (() => void) | null = null;
    await p2.route(/\/mapModel-arena-2v2-.*\.js(\?|$)/, async (route) => {
      await new Promise<void>((res) => { release2v2 = res; });
      await route.continue();
    });
    await p2.goto('./#/maps?map=arena', { waitUntil: 'networkidle' });
    const p2SizeBtn = (sz: string) => p2.getByRole('group', { name: '对局规模' }).getByRole('button', { name: new RegExp(`^${sz}`) });
    await p2.getByRole('group', { name: '距离档位' }).getByRole('button', { name: /偏远/ }).click();
    await expect(p2.getByTestId('map-sandbox-link')).toHaveAttribute('href', /tier=max/);
    const maxDistText = (await p2.locator('#sec-distance').textContent()) ?? '';
    expect(maxDistText).toContain('50.1');

    await p2SizeBtn('2v2').click();
    await expect.poll(() => Boolean(release2v2)).toBe(true);
    await expect(p2.locator('#sec-distance')).toContainText('50.1');
    await expect(p2.getByTestId('map-sandbox-link')).toHaveAttribute('href', /tier=max/);
    await p2.locator('[data-testid="map-copy-detail-link"] button').click();
    expect(await p2.evaluate(() => (window as unknown as { __copiedMapUrl?: string }).__copiedMapUrl ?? '')).toContain('seed=max');

    // 点回 1v1 撤销在途 2v2，随后放行 2v2 不得覆盖 1v1
    await p2SizeBtn('1v1').click();
    await expect(p2).toHaveURL(/#\/maps\?map=arena&seed=max$/);
    release2v2!();
    await p2.waitForTimeout(300);
    await expect(p2SizeBtn('1v1')).toHaveAttribute('aria-pressed', 'true');
    await expect(p2.getByTestId('map-sandbox-link')).not.toHaveAttribute('href', /src_size=2v2/);
    await expect(p2).toHaveURL(/#\/maps\?map=arena&seed=max$/);
    await ctx2.close();
  });
});
