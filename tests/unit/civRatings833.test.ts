import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';

const meta = JSON.parse(readFileSync('data/sources/civ_meta.json', 'utf8')) as Record<string, { ty: string[]; op: string }>;
const TYPES = new Set(['cav', 'arch', 'inf', 'naval', 'monk', 'siege', 'def', 'eco']);

describe('civ_meta 轻量文明分类与参考开局', () => {
  it('56 个文明逐项只含合法 ty 与非空 op，不含退役主观站位字段', () => {
    expect(Object.keys(meta).sort()).toEqual(civs.map((civ) => civ.en).sort());
    for (const civ of civs) {
      const row = meta[civ.en]!;
      expect(row, civ.en).toBeDefined();
      expect(Object.keys(row).sort()).toEqual(['op', 'ty']);
      expect(row.ty.length).toBeGreaterThanOrEqual(1);
      expect(row.ty.length).toBeLessThanOrEqual(3);
      expect(new Set(row.ty).size).toBe(row.ty.length);
      for (const type of row.ty) expect(TYPES.has(type), `${civ.en}:${type}`).toBe(true);
      expect(row.op.trim()).not.toBe('');
      expect(row).not.toHaveProperty('fl');
      expect(row).not.toHaveProperty('pk');
    }
    expect(JSON.stringify(meta)).not.toContain('basis.positions');
  });

  it('生成文明数据逐项保留源表 ty/op，且不输出 fl/pk', () => {
    for (const civ of civs) {
      expect(civ.ty).toEqual(meta[civ.en]!.ty);
      expect(civ.op).toBe(meta[civ.en]!.op);
      expect(civ).not.toHaveProperty('fl');
      expect(civ).not.toHaveProperty('pk');
    }
  });
});
