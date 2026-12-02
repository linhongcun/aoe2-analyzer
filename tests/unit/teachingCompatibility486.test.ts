import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { AUDITED_ECO_UNIT_IDS, TEACHING_COMPATIBILITY_188329 as review } from '../../src/data/teachingCompatibility188329';
import type { ProductionContext } from '../../src/domain/production';

const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
let ctx: ProductionContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

describe('#486 fixed 188329 teaching compatibility', () => {
  it('retains the fixed patch review identity and audited eco/trees projections', () => {
    expect(review.originalPatch).toBe(185872);
    expect(review.approvedPatch).toBe(188329);
    expect(review.reviewedAt).toBe('2026-10-29');

    // 保留未漂移的 eco/trees 字节基线校验，将易随合法数据扩充漂移的 6 项全文件哈希改为语义不变量校验（Issue 1605）。
    const read = (name: string) => JSON.parse(readFileSync(`data/game/${name}.json`, 'utf8'));
    const ids = [...AUDITED_ECO_UNIT_IDS, 83];
    const eco = read('eco');
    expect(sha256(JSON.stringify(read('trees'))), 'trees').toBe(review.audit.trees);
    expect(sha256(JSON.stringify({ units: ids.map((id) => [id, eco.units[id]]), ageReq: eco.ageReq, ecoTechs: eco.ecoTechs, civEco: eco.civEco })), 'eco').toBe(
      review.audit.eco,
    );

    expect(AUDITED_ECO_UNIT_IDS).toHaveLength(39);
    expect(new Set(AUDITED_ECO_UNIT_IDS).size).toBe(39);
    for (const id of ids) {
      const unit = ctx.core.unitById[id];
      expect(unit, `unit ${id}`).toBeDefined();
      expect(unit!.zh.length, `unit ${id} zh`).toBeGreaterThan(0);
      expect(unit!.en.length, `unit ${id} en`).toBeGreaterThan(0);
      expect(unit!.civs.length, `unit ${id} civs`).toBeGreaterThan(0);
    }

    for (const id of [47, 101, 102, 103]) {
      const tech = ctx.core.techById[id];
      expect(tech, `tech ${id}`).toBeDefined();
      expect(tech!.zh.length, `tech ${id} zh`).toBeGreaterThan(0);
      expect(tech!.en.length, `tech ${id} en`).toBeGreaterThan(0);
    }
    const effects = read('effects') as { techs: Record<string, unknown>; civs: Record<string, unknown> };
    expect(effects.techs['Chemistry']).toBeDefined();
    expect(Object.keys(effects.civs).length).toBeGreaterThanOrEqual(civs.length);

    for (const id of [12, 49, 82, 87, 101, 104, 1806, 2556]) {
      const building = ctx.core.buildingById[id];
      expect(building, `building ${id}`).toBeDefined();
      expect(building!.zh.length, `building ${id} zh`).toBeGreaterThan(0);
      expect(building!.civs.length, `building ${id} civs`).toBeGreaterThan(0);
    }

    const garrison = read('garrison_general') as { units: Record<string, unknown>; civs: Record<string, unknown> };
    expect(Object.keys(garrison.units).length).toBeGreaterThan(0);
    expect(Object.keys(garrison.civs).length).toBeGreaterThan(0);
  });
});
