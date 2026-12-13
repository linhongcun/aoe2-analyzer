import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { guardPage } from './fixtures';
import {
  coldStaticPage,
  hashesInText,
  loadKnownSha256Set,
  prepareFormationsStaticPage,
  sampleStaticPage,
  staticPageFailures,
  type TableStyle,
} from './staticSweep338';

const TABLE_GOLDEN = JSON.parse(readFileSync('data/fixtures/e2e/fixtures/v0300-338-tables.json', 'utf8')) as Record<string, TableStyle[]>;
const KNOWN_HASHES = loadKnownSha256Set();
const MARKET_SHA256 = (JSON.parse(readFileSync('data/game/market.json', 'utf8')) as { meta: { datSha256: string } }).meta.datSha256;
const findHashes = (text: string) => hashesInText(text, KNOWN_HASHES);

guardPage();

for (const width of [360, 1280]) {
  test(`#338 cold sandbox readiness keeps the single h1 @${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let visited = false;
    await coldStaticPage(page, '/sandbox', async () => {
      await expect(page.locator('main h1')).toContainText('沙盘');
      await expect(page.locator('main h1')).toHaveCount(1);
      visited = true;
    });
    expect(visited).toBe(true);
  });

  test(`#338 阵容推荐冷开就绪、双宽显式零表与 1280 长哈希校验 @${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await coldStaticPage(page, '/formations', async (p) => prepareFormationsStaticPage(p));
    await expect(page.locator('main h1')).toContainText('阵容推荐');
    await expect(page.locator('main [data-testid="formations-empty"]')).toContainText('先选一个文明');
    await expect(page.locator('main details:not([open])')).toHaveCount(0);

    const sampled = await sampleStaticPage(page, { includeText: width === 1280 });
    const key = `${width} /formations`;
    expect(TABLE_GOLDEN[key]).toEqual([]);
    expect(sampled.tables).toEqual([]);
    expect(
      staticPageFailures(
        {
          route: '/formations',
          width,
          tables: sampled.tables,
          expected: TABLE_GOLDEN[key],
          text: sampled.text,
        },
        findHashes,
      ),
    ).toEqual({ badHashes: [], tableDiffs: [] });
  });

  test(`#338 阵容推荐负例：加载态、报错态、缺空态、意外表格与缺键均不得判为零表通过 @${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await coldStaticPage(page, '/formations', async (p) => prepareFormationsStaticPage(p));

    // 1. 加载态不得当作零表
    await page.evaluate(() => {
      const empty = document.querySelector('main [data-testid="formations-empty"]');
      if (!empty) return;
      const loading = document.createElement('section');
      loading.setAttribute('data-testid', 'formations-loading');
      loading.setAttribute('role', 'status');
      loading.textContent = '正在加载配兵建议…';
      empty.replaceWith(loading);
    });
    await expect(prepareFormationsStaticPage(page, { timeout: 600, expandDetails: false })).rejects.toThrow(new RegExp(`@${width} #/formations.*加载`));

    // 2. 报错态不得当作零表
    await page.evaluate(() => {
      const loading = document.querySelector('main [data-testid="formations-loading"]');
      if (!loading) return;
      const err = document.createElement('section');
      err.setAttribute('data-testid', 'formations-error');
      err.setAttribute('role', 'alert');
      err.textContent = '配兵建议加载失败';
      loading.replaceWith(err);
    });
    await expect(prepareFormationsStaticPage(page, { timeout: 600, expandDetails: false })).rejects.toThrow(new RegExp(`@${width} #/formations.*报错`));

    // 3. 缺空态（仅剩标题壳）不得判就绪
    await page.evaluate(() => {
      document.querySelector('main [data-testid="formations-error"]')?.remove();
    });
    await expect(prepareFormationsStaticPage(page, { timeout: 600, expandDetails: false })).rejects.toThrow(new RegExp(`@${width} #/formations.*未就绪`));

    // 4. 恢复正常页后验证缺键、意外表格，并在 1280 验证折叠正文长哈希 + 新增表格双错同时报出
    await coldStaticPage(page, '/formations', async (p) => prepareFormationsStaticPage(p));
    const clean = await sampleStaticPage(page, { includeText: width === 1280 });
    const missingKeyFailure = staticPageFailures({ route: '/formations', width, tables: clean.tables, expected: undefined, text: clean.text }, findHashes);
    expect(missingKeyFailure.tableDiffs.join('\n')).toMatch(new RegExp(`@${width} #/formations.*缺少显式表格基准登记`));

    await page.evaluate(
      (shaPrefix) => {
        const main = document.querySelector('main');
        if (!main) return;
        const table = document.createElement('table');
        table.setAttribute('data-injected-negative', '1');
        table.innerHTML = '<tbody><tr><td>unexpected</td></tr></tbody>';
        main.appendChild(table);
        const details = document.createElement('details');
        details.setAttribute('data-injected-negative', '1');
        details.innerHTML = `<summary>折叠备注</summary><p>前缀 ${shaPrefix} 与完整 ${'a'.repeat(64)}</p>`;
        main.appendChild(details);
      },
      MARKET_SHA256.slice(0, 16),
    );

    await prepareFormationsStaticPage(page);
    await expect(page.locator('main details:not([open])')).toHaveCount(0);
    const mutated = await sampleStaticPage(page, { includeText: width === 1280 });
    await page.evaluate(() => {
      document.querySelectorAll('main [data-injected-negative="1"]').forEach((el) => el.remove());
    });
    const dualFailure = staticPageFailures(
      {
        route: '/formations',
        width,
        tables: mutated.tables,
        expected: TABLE_GOLDEN[`${width} /formations`],
        text: mutated.text,
      },
      findHashes,
    );
    expect(dualFailure.tableDiffs.length, '新增表格必须报错').toBe(1);
    expect(dualFailure.tableDiffs[0]).toMatch(new RegExp(`@${width} #/formations`));
    if (width === 1280) {
      expect(dualFailure.badHashes.length, '1280 折叠正文长哈希必须同时报出').toBe(1);
      expect(dualFailure.badHashes[0]).toContain(MARKET_SHA256.slice(0, 16));
      expect(dualFailure.badHashes[0]).toContain('a'.repeat(16));
    } else {
      expect(dualFailure.badHashes).toEqual([]);
    }
  });
}
