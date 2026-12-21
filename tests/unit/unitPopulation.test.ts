import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { loadTrees } from '../../src/data';
import {
  applicablePopSpaceTechs,
  normalizePopMilli,
  POP_SPACE_SCALE,
  POPULATION_SPACE_ATTR,
  resolveEffectiveUnitPopSpace,
  resolveEffectiveUnitPopSpaceMilli,
  unitBasePopSpace,
  validPopulationEffectsOf,
} from '../../src/domain/unitPopulation';

describe('unitPopulation 统一人口空间解析与轻依赖隔离', () => {
  it('零静态依赖 core/eco/relicIncome/techDataConsumption', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/domain/unitPopulation.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"][^'"]*(?:data\/core|data\/eco|relicIncome|techDataConsumption)['"]/);
    expect(POP_SPACE_SCALE).toBe(1000);
    expect(POPULATION_SPACE_ATTR).toBe(110);
  });

  it('基础人口空间仅 4 个目录单位为 0.5，其余均为 1；唯一英雄仅 3 名为 trainLimit=1', () => {
    const nonOne = CORE.units.filter((u) => unitBasePopSpace(u) !== 1).map((u) => [u.id, u.populationSpace]);
    expect(nonOne.sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual([
      [1123, 0.5],
      [1125, 0.5],
      [2579, 0.5],
      [2581, 0.5],
    ]);
    const limited = CORE.units.filter((u) => u.trainLimit !== undefined).map((u) => [u.id, u.trainLimit]);
    expect(limited.sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual([
      [1954, 1],
      [1966, 1],
      [1978, 1],
    ]);
    expect(CORE.unitById[1744]?.trainLimit).toBeUndefined();
    expect(CORE.unitById[1746]?.trainLimit).toBeUndefined();
  });

  it('normalizePopMilli 精确吸收浮点舍入误差并拒绝超三位小数输入', () => {
    expect(normalizePopMilli(200 - 74 * 0.9)).toBe(133400);
    expect(normalizePopMilli(0.5)).toBe(500);
    expect(normalizePopMilli(0.8)).toBe(800);
    expect(normalizePopMilli(0.9)).toBe(900);
    expect(normalizePopMilli(73.6005)).toBeNull();
    expect(normalizePopMilli(0)).toBeNull();
    expect(normalizePopMilli(-1)).toBeNull();
    expect(normalizePopMilli(Number.NaN)).toBeNull();
    expect(normalizePopMilli(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('validPopulationEffectsOf 仅放行 a=110 负值 set 命令', () => {
    expect(
      validPopulationEffectsOf([
        { a: 110, op: 'set', v: -0.8, t: [441] },
        { a: 110, op: 'mul', v: 0.8, t: [441] },
        { a: 110, op: 'add', v: -0.1, t: [441] },
        { a: 110, op: 'set', v: 0.8, t: [441] },
        { a: 110, op: 'set', v: -0.8, t: [] },
        { a: 100, op: 'set', v: -0.8, t: [441] },
      ]),
    ).toEqual([{ a: 110, op: 'set', v: -0.8, t: [441] }]);
  });

  it('834 大乘佛教与 924 阿兹瑙里骑兵按文明/时代/去重幂等解析', async () => {
    const trees = await loadTrees();
    const impCtx = { ...CORE, trees, age: 4 as const };
    const castleCtx = { ...CORE, trees, age: 3 as const };

    // 孟加拉 834 大乘佛教：村民 83 / 僧侣 125 / 传教士 775 → 0.9
    expect(resolveEffectiveUnitPopSpaceMilli(83, 'Bengalis', [], impCtx)).toBe(1000);
    expect(resolveEffectiveUnitPopSpaceMilli(83, 'Bengalis', [834], impCtx)).toBe(900);
    expect(resolveEffectiveUnitPopSpaceMilli(83, 'Bengalis', [834, 834], impCtx)).toBe(900);
    expect(resolveEffectiveUnitPopSpace(83, 'Bengalis', new Set([834]), impCtx)).toBe(0.9);
    expect(resolveEffectiveUnitPopSpaceMilli(125, 'Bengalis', [834], impCtx)).toBe(900);
    expect(resolveEffectiveUnitPopSpaceMilli(83, 'Franks', [834], impCtx)).toBe(1000);
    expect(resolveEffectiveUnitPopSpaceMilli(83, 'Bengalis', [834], castleCtx)).toBe(1000);

    // 格鲁吉亚 924 阿兹瑙里骑兵：骑乘单位 0.8，非骑乘不变
    expect(resolveEffectiveUnitPopSpaceMilli(441, 'Georgians', [], impCtx)).toBe(1000);
    expect(resolveEffectiveUnitPopSpaceMilli(441, 'Georgians', [924], impCtx)).toBe(800);
    expect(resolveEffectiveUnitPopSpaceMilli(474, 'Georgians', [924, 924], impCtx)).toBe(800);
    expect(resolveEffectiveUnitPopSpace(441, 'Georgians', [924], impCtx)).toBe(0.8);
    expect(resolveEffectiveUnitPopSpaceMilli(359, 'Georgians', [924], impCtx)).toBe(1000);
    expect(resolveEffectiveUnitPopSpaceMilli(588, 'Georgians', [924], impCtx)).toBe(1000);
    expect(resolveEffectiveUnitPopSpaceMilli(441, 'Franks', [924], impCtx)).toBe(1000);
    expect(resolveEffectiveUnitPopSpaceMilli(441, 'Georgians', [924], castleCtx)).toBe(1000);

    // applicablePopSpaceTechs 过滤
    const geoOpts = applicablePopSpaceTechs({ techs: CORE.techs, trees }, CORE.unitById[441]!, 'Georgians', 4);
    expect(geoOpts.map((o) => [o.tech.id, o.basePopSpace, o.effectivePopSpace])).toEqual([[924, 1, 0.8]]);
    expect(applicablePopSpaceTechs({ techs: CORE.techs, trees }, CORE.unitById[441]!, 'Georgians', 3)).toEqual([]);
    expect(applicablePopSpaceTechs({ techs: CORE.techs, trees }, CORE.unitById[359]!, 'Georgians', 4)).toEqual([]);
    expect(applicablePopSpaceTechs({ techs: CORE.techs, trees }, CORE.unitById[441]!, 'Franks', 4)).toEqual([]);
  });
});
