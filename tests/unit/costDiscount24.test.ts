import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { discountedCost, priceAge } from '../../src/domain/costDiscount';
import { DAT } from '../../src/domain/datEffects';
import { countForBudget } from '../../src/domain/duel';
import { roundHalfPrice } from '../../src/domain/roundHalfPrice';

const unitByEn = (en: string) => CORE.units.find((u) => u.en === en)!;
const D = (en: string, civ: string, age: number) => discountedCost(unitByEn(en), civ, age);
const N = (en: string, civ: string, age: number) => countForBudget(D(en, civ, age).cost, 3000);

describe('PK 等资源文明训练费用加成与 .5 规则', () => {
  it('手算金标准、时代档位、数据异常回退原价与不影响费用项', () => {
    const byzHalb = D('Halberdier', 'Byzantines', 4);
    expect([byzHalb.exact, byzHalb.cost, N('Halberdier', 'Byzantines', 4)]).toEqual([{ Food: 26.25, Wood: 18.75 }, { Food: 26, Wood: 19 }, 66]);
    expect(D('Elite Skirmisher', 'Byzantines', 4).cost).toEqual({ Food: 19, Wood: 26 });
    expect([D('Camel Rider', 'Berbers', 3).cost, N('Camel Rider', 'Berbers', 3), D('Camel Rider', 'Berbers', 4).cost]).toEqual([
      { Food: 47, Gold: 51 }, 30, { Food: 44, Gold: 48 },
    ]);
    expect([D('Cavalry Archer', 'Huns', 3).applied[0]!.pct, D('Cavalry Archer', 'Huns', 4).applied[0]!.pct]).toEqual([10, 20]);
    expect([1, 2, 3].map((a) => D('Spearman', 'Goths', a).applied[0]?.pct)).toEqual([15, 20, 25]);
    expect([D('Champion', 'Goths', 4).applied[0]!.pct, D('Spearman', 'Goths', 4).half, D('Spearman', 'Goths', 4).cost]).toEqual([30, [], { Food: 24.5, Wood: 17.5 }]);
    expect([priceAge(unitByEn('Camel Rider').age, null), priceAge(3, 4), priceAge(4, 2)]).toEqual([3, 4, 4]);

    const reidCases: readonly [string, string, number, number][] = [
      ['Champion', 'Goths', 4, 61], ['Arbalester', 'Britons', 4, 42], ['Halberdier', 'Byzantines', 4, 66], ['Paladin', 'Franks', 4, 22],
      ['Arbalester', 'Portuguese', 4, 49], ['Elite Skirmisher', 'Byzantines', 4, 66], ['Heavy Cavalry Archer', 'Huns', 4, 37],
      ['Heavy Cavalry Archer', 'Mongols', 4, 30], ['Knight', 'Franks', 3, 22], ['Camel Rider', 'Berbers', 3, 30],
    ];
    for (const [en, civ, age, want] of reidCases) expect(N(en, civ, age), `${en}/${civ}`).toBe(want);
    expect([D('Arbalester', 'Portuguese', 4).applied[0]!.res, D('Heavy Cavalry Archer', 'Mongols', 4).applied, D('Heavy Cavalry Archer', 'Mongols', 4).unsupported]).toEqual([
      ['Gold'], [], [],
    ]);

    const badTable = {
      Byzantines: DAT.costDiscounts.Byzantines!.map((x) => ({
        ...x, text: { '1': 10, '2': 10, '3': 10, '4': 10 },
        groups: x.groups.map((g) => ({ ...g, tiers: Object.fromEntries(Object.keys(g.tiers).map((k) => [k, 0.5])) })),
      })),
    };
    const badD = discountedCost(unitByEn('Halberdier'), 'Byzantines', 4, { table: badTable });
    expect([badD.cost, badD.applied, badD.unsupported.length > 0, /pct/.test(JSON.stringify(badD.unsupported))]).toEqual([unitByEn('Halberdier').cost, [], true, false]);
    const emptyD = discountedCost(unitByEn('Halberdier'), 'Byzantines', 4, { table: {} });
    expect([emptyD.cost, emptyD.applied.length + emptyD.unsupported.length]).toEqual([unitByEn('Halberdier').cost, 0]);

    const mag = discountedCost(unitByEn('Hussar'), 'Magyars', 4, { techIds: new Set([67, 68, 75]) });
    expect([mag.cost, mag.noCost.map((x) => x.text)]).toEqual([{ Food: 68 }, ['近战攻击升级免费']]);
  });

  it('roundHalfPrice、高丽五折与全库 .5 价格直出', () => {
    expect([roundHalfPrice((25 * 70) / 100), roundHalfPrice((35 * 75) / 100), roundHalfPrice((25 * 75) / 100)]).toEqual([17.5, 26, 19]);
    expect(DAT.costDiscounts.Koreans!.some((x) => !x.ok)).toBe(true);
    const korXbow = discountedCost(unitByEn('Crossbowman'), 'Koreans', 3);
    expect([korXbow.unsupported, korXbow.applied.map((a) => [a.idx, a.pct]), korXbow.cost.Wood, korXbow.cost.Gold]).toEqual([
      [], [[1, 50]], 12.5, unitByEn('Crossbowman').cost.Gold,
    ]);
    const ship = CORE.unitById[21]!;
    const korShip = discountedCost(ship, 'Koreans', 3);
    expect([korShip.applied.map((a) => [a.idx, a.pct]), korShip.cost.Wood]).toEqual([[[3, 20]], roundHalfPrice(ship.cost.Wood! * 0.8)]);

    let halfCount = 0;
    for (const [civ, list] of Object.entries(DAT.costDiscounts)) {
      for (const d of list) {
        for (const g of d.groups) {
          for (const id of g.units) {
            const u = CORE.unitById[id];
            if (!u || !u.civs.includes(civ)) continue;
            for (const [a, m] of Object.entries(g.tiers)) {
              if (+a < u.age) continue;
              for (const r of g.res) {
                const b = u.cost[r];
                if (b && roundHalfPrice(b * m) % 1 === 0.5) {
                  halfCount++;
                  const res = discountedCost(u, civ, +a);
                  expect([res.half, res.unsupported, res.cost[r]! % 1], `${u.en}/${civ}/${a}/${r}`).toEqual([[], [], 0.5]);
                }
              }
            }
          }
        }
      }
    }
    expect(halfCount).toBeGreaterThan(0);
  });
});
