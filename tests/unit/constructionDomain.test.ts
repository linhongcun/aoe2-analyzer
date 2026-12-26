import { describe, expect, it } from 'vitest';
import eco from '../../data/game/eco.json';
import { civs } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { simulateBuild, type EcoData } from '../../src/domain/buildSim';
import {
  calculateConstruction,
  CONSTRUCTION_DATA,
  constructionLink,
  constructionTechs,
  decodeConstruction,
  DEFAULT_CONSTRUCTION,
  encodeConstruction,
  freeConstructionTechs,
  idealConstructionSeconds,
  toggleConstructionTech,
  type ConstructionConfig,
  type ConstructionTask,
} from '../../src/domain/construction';
import { GARRISON_TECH_DATA } from '../../src/domain/garrisonTechs';
import { gatherModel, hasGatherAttrEffect } from '../../src/domain/realCost';
import {
  durationBarPercent,
  fmtMax2,
  fmtRate,
  formatForgoneDiff,
  formatMarginalTime,
  formatMarginalWork,
  formatSavedTimeDiff,
  formatWorkDiff,
  normalizeConstructionError,
  parseBuilderCount,
} from '../../src/features/construction/constructionFormat';
import { CORE_CATALOG as ctx } from './helpers/coreContext';

const config = (extra: Partial<ConstructionConfig> = {}): ConstructionConfig => ({ ...DEFAULT_CONSTRUCTION, techs: [], ...extra });
const calc = (extra: Partial<ConstructionConfig> = {}) => calculateConstruction(ctx, config(extra));

describe('多人施工模型：并发工时、全库矩阵、文明/科技修正与停采损失', () => {
  it('非线性同时施工、开局引擎对齐、单调性与全库 37×文明 1,421 组合验证', () => {
    const r = calc();
    expect([r.errors, r.single]).toEqual([[], 25]);
    expect(r.target).toMatchObject({ seconds: 12.5, saved: 12.5, villagerSeconds: 50, forgone: null });
    expect([r.target!.marginalSeconds, r.target!.marginalVillagerSeconds]).toEqual([expect.closeTo(12.5 - 75 / 7), expect.closeTo(375 / 7 - 50)]);
    expect([calc({ builders: '1', baseline: '4' }).target!.saved, calc({ baseline: '4' }).target!.saved, calc({ baseline: '10' }).target!.seconds]).toEqual([-12.5, 0, 12.5]);

    for (const builders of [1, 2, 3]) {
      const bo = {
        ...buildOrders[0]!,
        id: 'construction-check',
        steps: [{ vils: 3, actions: [{ type: 'gather' as const, task: 'build' as const, count: builders }, { type: 'build' as const, building: 70 }] }],
      };
      const done = simulateBuild(bo, 'Generic', eco as unknown as EcoData, {}, { autoHouses: false }).buildingsDone.find((b) => b.building === 70)!;
      expect(Math.abs(done.at - idealConstructionSeconds(25, builders)!)).toBeLessThanOrEqual(0.10000001);
    }

    for (let n = 1; n < 200; n++) {
      const [a, b] = [idealConstructionSeconds(200, n)!, idealConstructionSeconds(200, n + 1)!];
      expect([b < a, (n + 1) * b > n * a]).toEqual([true, true]);
    }
    expect(calc({ builders: '200' }).target!.marginalSeconds).toBeNull();
    for (const bad of ['0', '-1', '1.5', '', 'NaN', 'Infinity', '201', '1e2', '01']) expect(calc({ builders: bad }).target).toBeNull();
    for (const bad of ['-1', 'Infinity', '10.001', '', '11']) expect(calc({ walk: bad }).target).toBeNull();

    const rows = Object.entries(CONSTRUCTION_DATA.buildings);
    expect([rows.length, rows.filter(([, b]) => b.supported).length, calc({ buildingId: 199 }).errors.join().includes('渔船')]).toEqual([38, 37, true]);
    let checked = 0;
    for (const b of ctx.core.buildings) {
      if (b.id === 199) continue;
      for (const civ of b.civs) {
        const techs = b.id === 236 ? [64] : (GARRISON_TECH_DATA.unitUpgradeTechs?.[b.id] ?? []);
        const res = calc({ civ, age: 4, buildingId: b.id, techs: [...techs] });
        expect([res.errors, res.target!.seconds > 0], `${civ}/${b.id}`).toEqual([[], true]);
        checked++;
      }
    }
    expect(checked).toBe(1421);
  }, 30_000);

  it('西班牙/罗马/西西里/库曼/吴/高丽/土耳其/缅甸/丹麦/契丹修正、停采损失与 11 项采集科技池', () => {
    for (const [civ, buildingId, age, hasTownCenter, single] of [
      ['Spanish', 82, 3, true, 200 / 1.3], ['Romans', 70, 3, true, 25 / 1.05],
      ['Sicilians', 82, 3, true, 200 * 0.6666669845581055], ['Sicilians', 82, 3, false, 200],
      ['Spanish', 276, 4, true, (3500 * 1.0833300352096558) / 1.2999999523162842],
      ['Spanish', 109, 1, false, 150], ['Sicilians', 109, 1, false, 150], ['Sicilians', 109, 3, true, 75], ['Spanish', 109, 3, true, 150 / 1.3],
      ['Cumans', 109, 2, true, 270], ['Cumans', 109, 3, true, 150 * 1.7999999523162842 * 0.5555599927902222], ['Cumans', 109, 1, false, 150],
      ['Wu', 70, 3, true, 12.5],
    ] as const) {
      const r = calc({ civ, buildingId, age, hasTownCenter });
      expect(r.errors, `${civ}/${buildingId}`).toEqual([]);
      expect(r.single, `${civ}/${buildingId}`).toBeCloseTo(single, 4);
    }
    expect([
      calc({ civ: 'Franks', age: 2, buildingId: 109 }).target,
      calc({ age: 3, buildingId: 109, hasTownCenter: false }).target,
      calc({ civ: 'Cumans', age: 2, buildingId: 49 }).errors,
      calc({ civ: 'Franks', buildingId: 1665 }).target,
      calc({ techs: [54] }).single,
      calc({ age: 2, techs: [54] }).target,
      calc({ techs: [54, 54] }).target,
      calc({ civ: 'Romans', age: 4, techs: [50, 51, 47, 93] }).single,
    ]).toEqual([null, null, [], null, expect.closeTo(25 / 1.2, 5), null, null, expect.closeTo(25 / 1.05, 5)]);
    for (const civ of ['Spanish', 'Sicilians', 'Romans', 'Cumans']) expect(calc({ civ, techs: [54] }).target).toBeNull();

    // 箭塔/炮塔形态前置与高丽/土耳其免费科技
    expect([calc({ civ: 'Britons', buildingId: 235, age: 4 }).target, calc({ civ: 'Franks', buildingId: 236, age: 4 }).target]).toEqual([null, null]);
    const britKeepIds = toggleConstructionTech(ctx, config({ civ: 'Britons', buildingId: 235, age: 4 }), 63);
    expect([britKeepIds.includes(140), calc({ civ: 'Britons', buildingId: 235, age: 4, techs: britKeepIds }).errors]).toEqual([true, []]);
    const korKeep = calc({ civ: 'Koreans', buildingId: 235, age: 4 });
    expect([korKeep.errors, [...korKeep.free].sort((a, b) => a - b), korKeep.target!.seconds]).toEqual([[], [63, 140], 40]);
    const korBbtNext = toggleConstructionTech(ctx, config({ buildingId: 236, civ: 'Koreans', age: 4, task: '' }), 64);
    const turksBbtNext = toggleConstructionTech(ctx, config({ buildingId: 236, civ: 'Turks', age: 4, task: '' }), 64);
    expect([calc({ buildingId: 236, civ: 'Koreans', age: 4, techs: korBbtNext }).free.has(64), calc({ buildingId: 236, civ: 'Turks', age: 4, techs: turksBbtNext }).free.has(47)]).toEqual([true, true]);
    const turksCastleChem = config({ buildingId: 82, civ: 'Turks', age: 4, task: '', techs: [47] });
    expect([constructionTechs(ctx, turksCastleChem).map((t) => t.id).includes(47), calculateConstruction(ctx, turksCastleChem).free.has(47), toggleConstructionTech(ctx, turksCastleChem, 47).includes(47)]).toEqual([
      true, false, false,
    ]);

    // 停采量 + 缅甸免费伐木 + 丹麦/契丹未计入告警
    const rWood = calc({ task: 'wood' });
    const rate = gatherModel(3, 'Franks', { techIds: new Set(), walkTiles: 3, farmTiles: 0 }).rate.wood;
    expect([rWood.target!.forgone, rWood.target!.extraForgone]).toEqual([expect.closeTo(50 * rate, 8), expect.closeTo(25 * rate, 8)]);
    expect([calc({ task: 'wood', walk: '10' }).target!.forgone! < rWood.target!.forgone!, calc({ task: 'wood', techs: [202] }).target!.forgone! > rWood.target!.forgone!]).toEqual([true, true]);
    for (const [bId, age, free, fg, efg] of [[82, 4, [202, 203, 221], 168.8653, 84.4327], [82, 3, [202, 203], 158.0636, 79.0318], [70, 2, [202], 17.3205, 8.6603]] as const) {
      const r = calc({ buildingId: bId, civ: 'Burmese', age, task: 'wood', walk: '3', farm: '0' });
      expect([r.errors, [...r.free].sort((a, b) => a - b), r.target!.forgone, r.target!.extraForgone]).toEqual([[], [...free], expect.closeTo(fg, 3), expect.closeTo(efg, 3)]);
    }
    const danesRes = calc({ buildingId: 82, civ: 'Danes', age: 4, builders: '1', baseline: '1', task: 'farm', walk: '3', farm: '1' });
    const genericFarmRes = calc({ buildingId: 82, civ: 'Britons', age: 4, builders: '1', baseline: '1', task: 'farm', walk: '3', farm: '1' });
    expect(danesRes.target!.forgone!).toBeCloseTo(genericFarmRes.target!.forgone! * 1.0501, 6);
    expect(danesRes.warnings.join()).not.toContain('食物采集加成未计入');
    expect(calc({ buildingId: 82, civ: 'Khitans', age: 4, builders: '1', baseline: '1', task: 'farm', walk: '3', farm: '1' }).warnings).toContain('牧场取代农田未计入：停采量采用已支持的采集模型。');
    expect(calc({ civ: 'Spanish' }).warnings).toContain('本工具计入了这个文明的建造速度加成，结果可能和开局模拟不同。');
    expect(calc({ buildingId: 109 }).warnings).toContain('按游戏里实际建造城镇中心的 150 秒计算，和其他页面里的 100 秒不是同一个口径。');
    expect(calc({ civ: 'Franks', buildingId: 70 }).warnings.join()).not.toMatch(/建造速度加成|150 秒/);

    // 11 项采集科技池 + 56×4×38×5 freeConstructionTechs 裁剪不变量
    const gatherIds = [13, 14, 55, 182, 202, 203, 213, 221, 249, 278, 279];
    const gatherSet = new Set(gatherIds);
    expect(Object.entries(eco.ecoTechs).filter(([, t]) => hasGatherAttrEffect(t.effects)).map(([id]) => Number(id)).sort((a, b) => a - b)).toEqual(gatherIds);
    const tasks: ConstructionTask[] = ['', 'farm', 'wood', 'gold', 'stone'];
    const buildingIds = Object.keys(CONSTRUCTION_DATA.buildings).map(Number);
    const shapeByBuilding = new Map(buildingIds.map((bId) => {
      const ids = new Set<number>([54]);
      const add = (id: number) => { if (!ids.has(id)) { ids.add(id); const pre = ctx.core.techById[id]?.pre; if (pre) add(pre); } };
      for (const id of bId === 236 ? [64] : (GARRISON_TECH_DATA.unitUpgradeTechs?.[bId] ?? [])) add(id);
      return [bId, ids] as const;
    }));
    for (const c of civs) {
      for (const age of [1, 2, 3, 4]) {
        for (const bId of buildingIds) {
          const baseAllowed = shapeByBuilding.get(bId)!;
          for (const task of tasks) {
            for (const id of freeConstructionTechs(ctx, config({ buildingId: bId, civ: c.en, age, task }))) {
              expect(baseAllowed.has(id) || (task !== '' && gatherSet.has(id)), `${c.en}/a${age}/b${bId}/${task}/${id}`).toBe(true);
            }
          }
        }
      }
    }
    expect(constructionTechs(ctx, config({ buildingId: 82, civ: 'Turks', age: 4, task: 'wood' })).map((t) => t.id).sort((a, b) => a - b)).toEqual([13, 14, 54, 55, 182, 202, 203, 213, 221, 249, 278]);
    expect([...freeConstructionTechs(ctx, config({ buildingId: 82, civ: 'Franks', age: 4, task: 'wood' }))].sort((a, b) => a - b)).toEqual([13, 14]);
    expect([...freeConstructionTechs(ctx, config({ buildingId: 82, civ: 'Bohemians', age: 4, task: 'wood' }))].sort((a, b) => a - b)).toEqual([55, 182, 278, 279]);
    expect([...freeConstructionTechs(ctx, config({ buildingId: 82, civ: 'Vikings', age: 4, task: 'wood' }))].sort((a, b) => a - b)).toEqual([213, 249]);
  });

  it('URL 分享编解码、独立 fieldErrors 与 constructionFormat 格式化', () => {
    const c = config({ buildingId: 109, civ: 'Cumans', age: 2, builders: '8', baseline: '3', task: 'gold', walk: '2.5', farm: '1', hasTownCenter: true, techs: [55] });
    expect(decodeConstruction('?' + encodeConstruction(c))).toEqual({ config: c, errors: [] });
    for (const bad of ['?cv=1', '?cv=2&building=70', '?cv=1&cv=1', '?mystery=x']) expect(decodeConstruction(bad).errors.length).toBeGreaterThan(0);
    for (const f of [{ builders: '-1' }, { baseline: '0' }, { builders: '1.5' }, { builders: '201' }, { walk: 'Infinity' }, { farm: '-1' }]) {
      expect(decodeConstruction(encodeConstruction(config(f))).errors.length).toBeGreaterThan(0);
    }
    for (const v of ['%FF', '%ZZ', '%E0%A4%A']) expect(decodeConstruction(encodeConstruction(config()) + '&bad=' + v).errors.length).toBeGreaterThan(0);
    expect([
      decodeConstruction(encodeConstruction(config({ civ: 'Unknown' })), ctx).errors.length > 0,
      decodeConstruction(encodeConstruction(config({ civ: 'Spanish', techs: [54] })), ctx).errors.length > 0,
      decodeConstruction(encodeConstruction(config()) + '&techs=54').errors.length > 0,
      decodeConstruction(encodeConstruction(config({ techs: [54, 54] }))).errors.length > 0,
    ]).toEqual([true, true, true, true]);
    const href = constructionLink(ctx, { buildingId: 82, civ: 'Spanish', age: 3, techs: [50, 54] });
    expect(decodeConstruction(href.split('?')[1]!).config).toMatchObject({ buildingId: 82, techs: [50] });

    const allBad = calc({ builders: '0', baseline: '1.5', walk: '-1', farm: '11' });
    expect(allBad.fieldErrors).toEqual({
      builders: '施工人数须为 1–200 的整数。', baseline: '基准人数须为 1–200 的整数。',
      walk: '木金石单程距离须为 0–10 格，最多三位小数。', farm: '农田单程距离须为 0–10 格，最多三位小数。',
    });
    expect([calc({ buildingId: 199 }).fieldErrors, calc({ civ: 'Britons', buildingId: 235, age: 4 }).fieldErrors, calc({ buildingId: 109, age: 3, hasTownCenter: false }).fieldErrors]).toEqual([{}, {}, {}]);

    // constructionFormat
    const r4 = calc({ builders: '4', baseline: '1' });
    const r45 = calc({ builders: '4', baseline: '5' });
    const r44 = calc({ builders: '4', baseline: '4' });
    const r199 = calc({ builders: '199', baseline: '1' });
    const rCrane = calc({ techs: [54], builders: '4', baseline: '1' });
    expect([
      fmtMax2(r4.target!.seconds), fmtMax2(r4.target!.villagerSeconds), formatSavedTimeDiff(r4.target!.saved).text,
      formatWorkDiff(r4.target!.villagerSeconds - r4.baseline!.villagerSeconds).text,
      formatMarginalTime(r4.target!.marginalSeconds!), formatMarginalWork(r4.target!.marginalVillagerSeconds!),
      formatSavedTimeDiff(r45.target!.saved).text, formatWorkDiff(r45.target!.villagerSeconds - r45.baseline!.villagerSeconds).text,
      formatSavedTimeDiff(r44.target!.saved).text, formatMarginalTime(r199.target!.marginalSeconds!), formatMarginalWork(r199.target!.marginalVillagerSeconds!),
      fmtMax2(rCrane.baseTime!), fmtRate(rCrane.builderRate!), fmtMax2(rCrane.single!), fmtMax2(rCrane.target!.seconds),
      formatForgoneDiff(13.93, '木材').text, formatForgoneDiff(-0.002, '木材').text, formatForgoneDiff(0, '木材').text,
      parseBuilderCount('1'), parseBuilderCount('200'), parseBuilderCount('0'), parseBuilderCount('04'),
      durationBarPercent(25, 25), durationBarPercent(12.5, 25),
    ]).toEqual([
      '12.5', '50', '早 12.5 秒', '多占 25 村民秒', '省 1.79 秒', '多占 3.57 村民秒', '晚 1.79 秒', '少占 3.57 村民秒',
      '持平', '省不足 0.01 秒', '多占不足 0.01 村民秒', '25', '1.2', '20.83', '10.42',
      '多停采 13.93 木材', '少停采不足 0.01 木材', '持平', 1, 200, null, null, 100, 50,
    ]);
    expect(calc({ buildingId: 199 }).errors.map((e) => normalizeConstructionError(e, config({ buildingId: 199 })))).toContain('养鱼场由渔船建造，无法计算村民工时。');
    expect(normalizeConstructionError('首版仅支持黑暗时代的起始城镇中心；其他起始时代条件尚未核实。', config({ buildingId: 109, hasTownCenter: false }))).toBe(
      '起始城镇中心仅支持黑暗时代，请改选时代或确认首座已建成。',
    );
  });
});
