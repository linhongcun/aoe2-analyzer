/**
 * Issue 1593: 方案 C 双层治理回归测试：
 * 1. 数据层：tech:437 消除 8 个互抵单位的 reload 互抵乘数、保留非 1 乘数；
 * 2. 引擎层：整槽向下取整容差 1e-5 消除全库 float32 负偏、无假阳性，并同步守护旧版村民驻军引擎。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { calculateGarrison, GARRISON_DATA } from '../../src/domain/garrison';
import {
  calculateGeneralGarrison,
  explainGeneralGarrison,
  GENERAL_GARRISON_DATA,
  getFreeGarrisonTechs,
  getGarrisonBuildingAge,
  getGarrisonBuildings,
  getGarrisonCandidates,
  getGarrisonTechs,
  type GeneralGarrisonConfig,
  type GeneralGarrisonContext,
  type GeneralGarrisonData,
  type GeneralGarrisonRow,
} from '../../src/domain/garrisonGeneral';
import { GARRISON_TECH_DATA } from '../../src/domain/garrisonTechs';
import { unitGarrisonSummary } from '../../src/features/units/garrisonSummary';

let ctx: GeneralGarrisonContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

const row = (unitId: number, count: string, entry: GeneralGarrisonRow['entry'] = 'enter'): GeneralGarrisonRow => ({ unitId, count, entry });
const cfg = (civ: string, age: number, techs: number[], rows: GeneralGarrisonRow[]): GeneralGarrisonConfig => ({ civ, age, techs, rows });

describe('Issue 1593: 驻军互抵乘数消除与 1e-5 整槽容差精度回归', () => {
  it('数据层：tech:437 精准消除 8 个互抵单位 reload 乘数，原样保留非 1 乘数', () => {
    const t437 = GENERAL_GARRISON_DATA.techs[437]!;
    const reloadUnits = new Set(t437.effects.filter((e) => e.stat === 'reload').map((e) => e.unit));
    for (const cancelled of [6, 7, 185, 1010, 1012, 1155, 2562, 2564]) {
      expect(reloadUnits.has(cancelled), `unit ${cancelled} should have no cancelling reload mul in tech 437`).toBe(false);
    }
    for (const nonUnit of [39, 73, 474, 559, 827, 829, 2700, 2701]) {
      const muls = t437.effects.filter((e) => e.unit === nonUnit && e.stat === 'reload' && e.op === 'mul');
      expect(muls, `unit ${nonUnit} should keep original non-1 reload muls`).toHaveLength(2);
    }
  });

  it('鞑靼精锐掷矛手（6）在免费扳指下恢复精确有理数火力、整箭数与单位详情默认摘要', () => {
    const tc = explainGeneralGarrison(ctx, ctx.core.buildingById[109]!, cfg('Tatars', 3, [], [row(6, '15')]));
    expect(tc.errors).toEqual([]);
    expect(tc.selected).toContain(437);
    expect(tc.rows[0]!.powerEach).toBe(1);
    expect(tc.garrisonPower).toBe(15);
    expect(tc.totalProjectiles).toBe(6);
    expect(tc.firingSteps).toMatchObject({ quotient: 6, wholeSlots: 6 });

    const tower = explainGeneralGarrison(ctx, ctx.core.buildingById[79]!, cfg('Tatars', 3, [], [row(6, '5')]));
    expect(tower.errors).toEqual([]);
    expect(tower.rows[0]!.powerEach).toBe(1);
    expect(tower.garrisonPower).toBe(5);
    expect(tower.totalProjectiles).toBe(3);
    expect(tower.firingSteps).toMatchObject({ quotient: 2, wholeSlots: 2 });

    const castle = explainGeneralGarrison(ctx, ctx.core.buildingById[82]!, cfg('Tatars', 3, [], [row(6, '11')]));
    expect(castle.errors).toEqual([]);
    expect(castle.rows[0]!.powerEach).toBe(1);
    expect(castle.garrisonPower).toBe(11);
    expect(castle.totalProjectiles).toBe(7);
    expect(castle.firingSteps).toMatchObject({ quotient: 2, wholeSlots: 2 });

    const summary = unitGarrisonSummary(ctx, 6, 'Tatars');
    expect(summary.kind).toBe('hosts');
    expect(summary.rows.find((r) => r.building.id === 109)?.result).toMatchObject({ capacity: 15, totalProjectiles: 6 });
    expect(summary.rows.find((r) => r.building.id === 79)?.result).toMatchObject({ capacity: 5, totalProjectiles: 3 });
  });

  it('达罗毗荼掷矛手（7）默认态 TC 恢复 5 箭、单位详情摘要恢复 5 箭且勾选 437 零倒退', () => {
    const tcDefault = explainGeneralGarrison(ctx, ctx.core.buildingById[109]!, cfg('Dravidians', 2, [], [row(7, '15')]));
    expect(tcDefault.errors).toEqual([]);
    expect(tcDefault.totalProjectiles).toBe(5);
    expect(tcDefault.firingSteps!.wholeSlots).toBe(5);

    const summary = unitGarrisonSummary(ctx, 7, 'Dravidians');
    expect(summary.kind).toBe('hosts');
    expect(summary.rows.find((r) => r.building.id === 109)?.result).toMatchObject({ capacity: 15, totalProjectiles: 5 });

    for (const [count, expectedArrows] of [
      ['3', 1],
      ['6', 2],
      ['9', 3],
      ['12', 4],
      ['15', 5],
    ] as const) {
      const with437 = calculateGeneralGarrison(ctx, ctx.core.buildingById[109]!, cfg('Dravidians', 3, [437], [row(7, count)]));
      expect(with437.errors, `Dravidians 7x${count} with 437`).toEqual([]);
      expect(with437.totalProjectiles, `Dravidians 7x${count} with 437`).toBe(expectedArrows);
    }

    // 达罗毗荼精锐掷矛手（6）2 人驻瞭望箭塔精确火力 2 * (3 / 2.4) = 2.5，总箭数恢复为 2
    const dravTower6 = calculateGeneralGarrison(ctx, ctx.core.buildingById[79]!, cfg('Dravidians', 3, [], [row(6, '2')]));
    expect(dravTower6.errors).toEqual([]);
    expect(dravTower6.totalProjectiles).toBe(2);
  });

  it('马扎尔重装骑射手（474）、柏柏尔精锐骆驼射手（1009）与越南帝王掷矛手（1155）全面修复', () => {
    const magyars = explainGeneralGarrison(ctx, ctx.core.buildingById[82]!, cfg('Magyars', 4, [47, 199, 200, 201, 437, 515], [row(474, '18')]));
    expect(magyars.errors).toEqual([]);
    expect(magyars.totalProjectiles).toBe(21);
    expect(magyars.singleUnitSaturationAt).toBe(18);
    expect(magyars.firingSteps!.wholeSlots).toBe(16);

    const berbers = explainGeneralGarrison(ctx, ctx.core.buildingById[82]!, cfg('Berbers', 4, [47, 199, 200, 201, 437], [row(1009, '17')]));
    expect(berbers.errors).toEqual([]);
    expect(berbers.totalProjectiles).toBe(21);
    expect(berbers.singleUnitSaturationAt).toBe(17);
    expect(berbers.firingSteps!.wholeSlots).toBe(16);

    const vietnamese = explainGeneralGarrison(ctx, ctx.core.buildingById[109]!, cfg('Vietnamese', 4, [437], [row(1155, '15')]));
    expect(vietnamese.errors).toEqual([]);
    expect(vietnamese.rows[0]!.powerEach).toBe(4 / 3);
    expect(vietnamese.garrisonPower).toBe(20);
    expect(vietnamese.totalProjectiles).toBe(8);
    expect(vietnamese.firingSteps).toMatchObject({ quotient: 8, wholeSlots: 8 });
  });

  it('防假阳性反例：库曼城堡 82 城堡时代 5 名钦察（1231）[199,200,437] 真实负间隙 1.6454e-3 严格不进位', () => {
    const cumans = explainGeneralGarrison(ctx, ctx.core.buildingById[82]!, cfg('Cumans', 3, [199, 200, 437], [row(1231, '5')]));
    expect(cumans.errors).toEqual([]);
    expect(cumans.firingSteps!.quotient).toBeCloseTo(9720 / 2431, 5);
    expect(4 - cumans.firingSteps!.quotient).toBeGreaterThan(1.6e-3);
    expect(cumans.firingSteps!.wholeSlots).toBe(3);
    expect(cumans.totalProjectiles).toBe(8);
  });

  it('旧版村民驻军引擎（src/domain/garrison.ts）同步对齐 1e-5 整槽容差双侧边界', () => {
    const tc = ctx.core.buildingById[109]!;
    const baseUnit = GARRISON_DATA.units[83]!;
    for (const [gap, expected] of [
      [5e-6, 3],
      [2e-5, 2],
    ] as const) {
      const custom = {
        ...GARRISON_DATA,
        units: { ...GARRISON_DATA.units, 83: { ...baseUnit, attack: 0, firepower: -2.5 * (3 - gap) } },
      };
      const res = calculateGarrison(ctx, tc, { civ: 'Franks', age: 4, techs: [], villagers: '1' }, custom);
      expect(res.errors).toEqual([]);
      expect(res.totalArrows).toBe(expected);
    }
  });

  it('全库 56 文明 × 20 宿主 × 4 时代：保留扳指 437 的全部组合必改非互抵单位火力，8 个互抵单位零漂移', () => {
    const cancelled8 = new Set([6, 7, 185, 1010, 1012, 1155, 2562, 2564]);
    const hosts = getGarrisonBuildings(ctx);
    let checked = 0;
    let kept437 = 0;
    let free437 = 0;
    for (const civ of civs.map((c) => c.en)) {
      for (const b of hosts) {
        if (!b.civs.includes(civ)) continue;
        const minAge = getGarrisonBuildingAge(b, civ, ctx.trees);
        for (let age = minAge; age <= 4; age++) {
          checked++;
          const base = cfg(civ, age, [], []);
          if (!getGarrisonTechs(ctx, b, base).some((t) => t.id === 437)) continue;
          kept437++;
          const isFree = getFreeGarrisonTechs(ctx, b, base).includes(437);
          if (isFree) free437++;
          const withoutData: GeneralGarrisonData = isFree
            ? {
                ...GENERAL_GARRISON_DATA,
                unitUpgradeTechs: GARRISON_TECH_DATA.unitUpgradeTechs,
                civs: {
                  ...GENERAL_GARRISON_DATA.civs,
                  [civ]: { ...GENERAL_GARRISON_DATA.civs[civ]!, free: GENERAL_GARRISON_DATA.civs[civ]!.free.filter((id) => id !== 437) },
                },
              }
            : GENERAL_GARRISON_DATA;
          const rowsAll = getGarrisonCandidates(ctx, b, base).map((u) => ({
            unitId: u.id,
            count: '0',
            entry: (u.canDeposit ? 'deposit' : u.canEnter ? 'enter' : 'created') as 'enter' | 'created' | 'deposit',
          }));
          let realDiffs = 0;
          for (let i = 0; i < rowsAll.length; i += 32) {
            const chunk = rowsAll.slice(i, i + 32);
            const r0 = calculateGeneralGarrison(ctx, b, cfg(civ, age, [], chunk), withoutData);
            const r1 = calculateGeneralGarrison(ctx, b, cfg(civ, age, isFree ? [] : [437], chunk));
            for (let j = 0; j < chunk.length; j++) {
              const uid = chunk[j]!.unitId;
              const diff = !Object.is(r0.rows[j]!.powerEach, r1.rows[j]!.powerEach);
              if (cancelled8.has(uid)) expect(diff, `${civ}/${b.id}/a${age}/u${uid} cancelled unit drifted`).toBe(false);
              else if (diff) realDiffs++;
            }
          }
          expect(realDiffs, `${civ}/${b.id}/a${age} kept no-op 437`).toBeGreaterThan(0);
        }
      }
    }
    expect([checked, kept437, free437]).toEqual([2265, 307, 9]);
  }, 30_000);
});
