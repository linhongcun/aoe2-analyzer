import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { CORE } from '../../src/data/core';
import treesRaw from '../../data/game/trees.json';
import ecoRaw from '../../data/game/eco.json';
import effectsRaw from '../../data/game/effects.json';
import BuildingDetail from '../../src/features/buildings/components/BuildingDetail';
import { FoodAmount } from '../../src/features/buildings/components/FoodAmount';
import { evaluateFarmFood, fishTrapFoodAmount } from '../../src/features/buildings/foodAmount';
import type { Trees } from '../../src/domain/types';

const trees = treesRaw as unknown as Trees;
const ctx = { core: CORE, trees };
const visible = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const values = (civ: string) => [1, 2, 3, 4].map((age) => evaluateFarmFood(ctx, civ, age).value);
const renderFood = (buildingId: number) =>
  renderToStaticMarkup(createElement(StaticRouter, { location: `/building/${buildingId}` }, createElement(FoodAmount, { buildingId })));
const renderBuilding = (id: number) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [`/building/${id}`] },
      createElement(Routes, null, createElement(Route, { path: '/building/:id', element: createElement(BuildingDetail) })),
    ),
  );

let core: Core | null = null;
beforeAll(async () => {
  core = await loadCore();
  await loadTrees();
});

describe('issue 1700 农田统一食物模型', () => {
  it('固定 DAT 导出 dep 命令、baseline 与养鱼场 storage 证据', () => {
    const tech14 = ecoRaw.ecoTechs['14'].effects.find((x) => 'res' in x && x.res === 36);
    expect(tech14).toMatchObject({ op: 'dep-add', depRes: 69, resMode: 1, v: 75 });
    expect((effectsRaw.civs.Chinese.team.eco as Record<string, unknown>[]).filter((x) => x.res !== undefined)).toEqual([
      expect.objectContaining({ res: 36, op: 'dep-set', depRes: 36, resMode: 0, v: expect.closeTo(1.1, 5) }),
      expect.objectContaining({ res: 288, op: 'dep-set', depRes: 288, resMode: 0, v: expect.closeTo(1.1, 5) }),
      expect.objectContaining({ res: 69, op: 'mul', v: expect.closeTo(1.1, 5) }),
      expect.objectContaining({ res: 237, op: 'dep-set', depRes: 36, resMode: 0, v: 0.1 }),
    ]);
    expect((ecoRaw as unknown as { resourceBaseline: Record<string, unknown> }).resourceBaseline).toMatchObject({
      farmFoodResource36: 175,
      farmFoodDependencyResource69: 1,
      fishTrapFoodResource88: 700,
      consistentNonGaiaCivs: 62,
    });
    expect((ecoRaw as unknown as { resourceStorageEvidence: { fishTrap: Record<string, unknown>[] } }).resourceStorageEvidence.fishTrap[0]).toMatchObject({
      unitId: 199,
      resourceType: 17,
      amount: 15,
      flag: 0,
    });
  });

  it('通用、中国、西西里与勃艮第四时代精确值符合固定模型', () => {
    expect(values('Britons')).toEqual([175, 250, 375, 375]);
    expect(values('Franks')).toEqual([175, 250, 375, 550]);
    expect(values('Chinese')).toEqual([192.5, 275, 412.5, 412.5]);
    expect(values('Sicilians')).toEqual([175, 343.75, 625, 1018.75]);
    expect(values('Burgundians')).toEqual([250, 375, 550, 550]);
    expect(values('Poles')).toEqual([175, 250, 375, 550]);
    expect(values('Teutons')).toEqual([175, 250, 375, 550]);
    expect(evaluateFarmFood(ctx, 'Chinese', 4).contributions.find((x) => x.techId === 12)).toMatchObject({ active: false, missingReason: 'not-in-tree' });
    expect(evaluateFarmFood(ctx, 'Sicilians', 4).formatted).toBe('1018.75');
  });

  it('畸形农田数据 fail-closed 且不突变输入', () => {
    const validFacts = {
      valid: true,
      problem: null,
      baseResource36: 175,
      techAdds: { '14': 75, '13': 125, '12': 175 },
      chinese: { baseMultiplier: 1.1, upgradeMultiplier: 1.1 },
      sicilianUpgradeMultiplier: 2.25,
    };
    const frozenFacts = structuredClone(validFacts);
    const frozenTrees = structuredClone(trees);
    expect(evaluateFarmFood({ core: CORE, trees: frozenTrees }, 'Franks', 4, validFacts).value).toBe(550);
    expect(validFacts).toEqual(frozenFacts);
    expect(frozenTrees).toEqual(trees);
    expect(evaluateFarmFood(ctx, 'Franks', 4, { ...validFacts, valid: false, problem: '固定 DAT 农田基础资源缺失或不一致' })).toMatchObject({
      status: 'pending',
      value: null,
    });
    expect(evaluateFarmFood(ctx, 'Chinese', 4, { ...validFacts, chinese: null })).toMatchObject({
      status: 'pending',
      value: null,
      pendingReason: '中国团队农田链数据形状不符',
    });
    expect(evaluateFarmFood(ctx, 'Sicilians', 4, { ...validFacts, sicilianUpgradeMultiplier: null })).toMatchObject({
      status: 'pending',
      value: null,
      pendingReason: '西西里农田升级倍率缺失或形状不符',
    });
  });

  it('玛雅待核、契丹不出现、全量可建文明遍历不抛错且无浮点噪声', () => {
    const mayans = evaluateFarmFood(ctx, 'Mayans', 4);
    expect(mayans).toMatchObject({ status: 'pending', value: null, pendingReason: '资源持续更久，耗尽前实收待核' });
    expect(CORE.buildingById[50]!.civs).not.toContain('Khitans');
    for (const civ of CORE.buildingById[50]!.civs) {
      for (const age of [1, 2, 3, 4]) {
        const row = evaluateFarmFood(ctx, civ, age);
        expect(row.value === null || Number.isFinite(row.value)).toBe(true);
        expect(row.formatted ?? '').not.toMatch(/000000/);
      }
    }
  });

  it('养鱼场普通满额待核，马来只保留 DAT 设定值 2130', () => {
    const data = fishTrapFoodAmount(ecoRaw as unknown as Parameters<typeof fishTrapFoodAmount>[0]);
    expect(data.genericStatus).toBe('pending');
    expect(data.ordinaryDatResource88).toBe(700);
    expect(data.fishTrapStorage).toMatchObject({ resourceType: 17, amount: 15 });
    expect(data.malayDatSetValue).toBe(2130);
    expect(data.malay?.triple).toBe(false);
  });

  it('详情卡只挂农田/养鱼场，且移除旧 220/595 与三倍结论', async () => {
    expect(core?.buildingById[50]?.zh).toBe('农田');
    const farm = renderFood(50);
    expect(visible(farm)).toContain('客户端取整与末次交粮待核');
    expect(visible(farm)).toContain('默认比较按 1v1 口径计算，含本方常驻团队加成');
    expect(visible(farm)).toContain('550');
    expect(visible(farm)).not.toContain('220');
    expect(visible(farm)).not.toContain('595');
    const trap = renderFood(199);
    expect(visible(trap)).toContain('普通文明实际满额');
    expect(visible(trap)).toContain('2130');
    expect(visible(trap)).toContain('实际交粮待核');
    expect(visible(trap)).not.toContain('3 倍');
    expect(renderFood(68)).toBe('');
    const farmPage = renderBuilding(50);
    expect(farmPage).toContain('data-t="farm-food"');
    const trapPage = renderBuilding(199);
    expect(trapPage).toContain('data-t="fish-trap-food"');
  });
});
