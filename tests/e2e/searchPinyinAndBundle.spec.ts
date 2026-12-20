/**
 * 全局搜索拼音边界（ü 输入 u、精锐合并前缀）与构建产物入口包体预算检查
 * （原 v080-123 有效回归迁入业务域 E2E，Issue 2391）。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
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
  const distJs = () => {
    const dir = resolve('dist/assets');
    return readdirSync(dir)
      .filter((f) => f.endsWith('.js'))
      .map((f) => ({ f, buf: readFileSync(join(dir, f)) }));
  };

  test('dist JS 不包含运行时拼音库代码', () => {
    const hits = distJs()
      .filter(({ buf }) => /pinyin/i.test(buf.toString('utf8')))
      .map(({ f }) => f);
    expect(hits).toEqual([]);
  });

  test('gzip 后入口 JS 不超过 121,063 字节', () => {
    const entries = distJs()
      .filter(({ f }) => /^index-.*\.js$/.test(f))
      .map(({ f, buf }) => ({ f, gz: gzipSync(buf).length }));
    expect(entries.length, entries.map((e) => e.f).join(', ')).toBe(1);
    expect(MAIN_GZIP_LIMIT).toBe(121_063);
    expect(entries[0]!.gz, `入口 ${entries[0]!.f} gzip ${entries[0]!.gz}，上限 ${MAIN_GZIP_LIMIT}`).toBeLessThanOrEqual(MAIN_GZIP_LIMIT);
  });

  test('入口主包不包含地图目录载荷，搜索分包不引入物理模型 mapModels', () => {
    const all = distJs();
    const entry = all.find(({ f }) => /^index-.*\.js$/.test(f))!;
    const entryText = entry.buf.toString('utf8');
    expect(entryText).not.toMatch(/black-forest|golden-swamp|salt-marsh|黑森林/);
    expect(entryText).not.toMatch(/mapModels|actualGridDimensionTiles|enclosedKind/);
    const searchChunks = all.filter(({ f }) => /^(CommandPalette|search|mapCatalog)-.*\.js$/.test(f));
    expect(searchChunks.length).toBeGreaterThanOrEqual(3);
    for (const chunk of searchChunks) {
      expect(chunk.buf.toString('utf8'), chunk.f).not.toMatch(/mapModels|actualGridDimensionTiles|enclosedKind/);
    }
  });
});
