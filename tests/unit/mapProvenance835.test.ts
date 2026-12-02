import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';

const meta = JSON.parse(readFileSync('data/sources/map_catalog_meta.json', 'utf8')) as Record<string, { source?: string; checkedAt?: string }>;
const catalog = JSON.parse(readFileSync('data/game/mapCatalog.json', 'utf8')) as {
  maps: { id: string; source: string; checkedAt: string }[];
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;

describe('地图编辑内容 provenance（issue 835）', () => {
  it('83 张地图提示都有来源与核对日期，生成物逐项一致', () => {
    expect(Object.keys(meta)).toHaveLength(83);
    for (const [id, entry] of Object.entries(meta)) {
      expect(entry.source, id).toBe('editorial');
      expect(entry.checkedAt, id).toMatch(DATE);
    }
    expect(catalog.maps).toHaveLength(83);
    for (const map of catalog.maps) {
      expect(map.source, map.id).toBe(meta[map.id]?.source);
      expect(map.checkedAt, map.id).toBe(meta[map.id]?.checkedAt);
    }
  });

  it('schema 要求 source/checkedAt，缺失或非法值失败', () => {
    const file = 'data/game/mapCatalog.json';
    expect(validateDocument(file, catalog).valid).toBe(true);
    const copy = () => JSON.parse(JSON.stringify(catalog)) as { maps: Record<string, unknown>[] };
    const noSource = copy();
    delete noSource.maps[0]!.source;
    expect(validateDocument(file, noSource).valid).toBe(false);
    const badDate = copy();
    badDate.maps[0]!.checkedAt = '2026-13-40';
    expect(validateDocument(file, badDate).valid).toBe(false);
    const future = copy();
    future.maps[0]!.checkedAt = '2099-01-01';
    expect(validateDocument(file, future).valid).toBe(false);
    for (const source of ['', 'https://not a url', 'https:///', 'http://example.com']) {
      const badSource = copy();
      badSource.maps[0]!.source = source;
      expect(validateDocument(file, badSource).valid, source).toBe(false);
    }
    const noDate = copy();
    delete noDate.maps[0]!.checkedAt;
    expect(validateDocument(file, noDate).valid).toBe(false);
  });
});
