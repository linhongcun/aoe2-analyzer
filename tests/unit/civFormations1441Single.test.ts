import { describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { groupFight } from '../../src/domain/duel';
import { resolveSideBudgetCount } from '../../src/domain/duelBudget';
import { decodeDuelKite, decodeDuelParams } from '../../src/domain/duelParams';
import { parseSide } from '../../src/domain/duelState';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { makeSimContext } from '../../src/domain/simulator';
import { unitTrainCount } from '../../src/domain/trainBatch';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';

const byCiv = (civ: string) => civFormationContent.find((entry) => entry.civ === civ)!;
const route = (civ: string, id: string) => byCiv(civ).routes.find((entry) => entry.id === id)!;
const linkFor = (civ: string, routeId: string, label: string) => {
  const link = route(civ, routeId).evidence.links?.find((item) => item.label === label);
  expect(link, `${civ}/${routeId} missing link: ${label}`).toBeDefined();
  return link!;
};
const paramsOf = (href: string) => new URLSearchParams(new URL(href).hash.split('?')[1] ?? '');

type KiteExpect = readonly [retreated: number, capHit: boolean] | null;
type BudgetCase = readonly [
  civ: string,
  routeId: string,
  label: string,
  bud: number,
  kite: KiteExpect,
  outcome: 'a' | 'b',
  alive: number,
  initial: number,
  expectedPills?: readonly string[],
];

const BUDGET_CASES: readonly BudgetCase[] = [
  // Berbers (12)
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '预算 3000 · 27 名精锐骆驼射手 拉扯对 22 名法兰克游侠（胜，剩 24/27，40.0 格触顶）',
    3000,
    [40.0, true],
    'a',
    9,
    27,
  ],
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '预算 3000 · 27 名精锐骆驼射手（显式含马格里布骆驼 579）拉扯对 22 名法兰克游侠（标回血未建模，剩 24/27）',
    3000,
    [40.0, true],
    'a',
    9,
    27,
    ['生命回复 · 马格里布骆驼'],
  ],
  ['Berbers', 'berbers-hussar-camel-archer', '预算 3000 · 27 名精锐骆驼射手 站桩对 42 名不列颠劲弩手（胜，剩 12/27）', 3000, null, 'a', 12, 27],
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '预算 3000 · 27 名精锐骆驼射手 拉扯对 42 名日本冠军剑士（胜，剩 27/27，后撤 29.8 格）',
    3000,
    [29.8, false],
    'a',
    27,
    27,
  ],
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '预算 3000 · 27 名精锐骆驼射手 拉扯对 50 名法兰克长戟兵（胜，剩 27/27，后撤 23.2 格）',
    3000,
    [23.2, false],
    'a',
    27,
    27,
  ],
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '预算 3000 · 27 名精锐骆驼射手 拉扯对 30 名日本重装骑射手（胜，剩 27/27，后撤 11.6 格）',
    3000,
    [11.6, false],
    'a',
    27,
    27,
  ],
  ['Berbers', 'berbers-hussar-camel-archer', '预算 3000 · 27 名精锐骆驼射手 站桩对 50 名西班牙精锐掷矛手（负，敌剩 36/50）', 3000, null, 'b', 36, 50],
  ['Berbers', 'berbers-camel-genitour-zero-castle', '预算 3000 · 40 名精锐标枪骑兵 站桩对 42 名不列颠劲弩手（胜，剩 35/40）', 3000, null, 'a', 35, 40],
  ['Berbers', 'berbers-camel-genitour-zero-castle', '预算 3000 · 40 名精锐标枪骑兵 站桩对 50 名西班牙精锐掷矛手（胜，剩 18/40）', 3000, null, 'a', 18, 40],
  ['Berbers', 'berbers-camel-genitour-zero-castle', '预算 3000 · 40 名精锐标枪骑兵 站桩对 30 名日本重装骑射手（胜，剩 34/40）', 3000, null, 'a', 34, 40],
  ['Berbers', 'berbers-camel-genitour-zero-castle', '预算 3000 · 32 名折价重装骆驼兵 站桩对 22 名法兰克游侠（胜，剩 6/32）', 3000, null, 'a', 6, 32],
  ['Berbers', 'berbers-camel-genitour-zero-castle', '预算 3000 · 32 名折价重装骆驼兵 站桩对 30 名日本重装骑射手（胜，剩 2/32）', 3000, null, 'a', 2, 32],

  // Burgundians (9)
  ['Burgundians', 'burgundians-paladin-handcannon-bbc', '预算 2000 · 城堡 14 名勃艮第重装骑士 对 14 名法兰克骑士（胜，剩 2/14）', 2000, null, 'a', 2, 14],
  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '预算 3000 · 31 名勃艮第火枪手 拉扯对 42 名日本冠军剑士（胜，剩 31/31，后撤 14.9 格）',
    3000,
    [14.9, false],
    'a',
    31,
    31,
  ],
  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '预算 3000 · 31 名勃艮第火枪手 拉扯对 50 名法兰克长戟兵（胜，剩 31/31，后撤 11.9 格）',
    3000,
    [11.9, false],
    'a',
    31,
    31,
  ],
  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '预算 3000 · 31 名勃艮第火枪手 拉扯对 22 名法兰克游侠（惜败，敌剩 1/22，后撤 9.0 格）',
    3000,
    [9.0, false],
    'b',
    1,
    22,
  ],
  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '预算 3000 · 27 名精锐马上轻装兵 站桩对 22 名法兰克游侠（未计蓄力底线负，敌剩 4/22）',
    3000,
    null,
    'b',
    4,
    22,
    ['蓄力增伤攻击'],
  ],
  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '预算 3000 · 27 名精锐马上轻装兵 站桩对 42 名不列颠劲弩手（未计蓄力底线负，敌剩 7/42）',
    3000,
    null,
    'b',
    7,
    42,
    ['蓄力增伤攻击'],
  ],
  ['Burgundians', 'burgundians-halberdier-handcannon-bbc', '预算 3000 · 50 名弗拉芒民兵 站桩对 22 名法兰克游侠（胜，剩 2/50）', 3000, null, 'a', 2, 50],
  ['Burgundians', 'burgundians-halberdier-handcannon-bbc', '预算 3000 · 50 名弗拉芒民兵 站桩对 50 名法兰克长戟兵（胜，剩 26/50）', 3000, null, 'a', 26, 50],
  ['Burgundians', 'burgundians-halberdier-handcannon-bbc', '预算 3000 · 50 名弗拉芒民兵 站桩对 50 名西班牙精锐掷矛手（胜，剩 35/50）', 3000, null, 'a', 35, 50],

  // Cumans (10)
  [
    'Cumans',
    'cumans-hussar-kipchak',
    '预算 3000 · 31 名精锐钦察 拉扯对 50 名法兰克长戟兵（未计副箭仍胜，剩 31/31，后撤 28.8 格）',
    3000,
    [28.8, false],
    'a',
    31,
    31,
    ['多弹丸 / 副弹丸'],
  ],
  ['Cumans', 'cumans-hussar-kipchak', '预算 3000 · 30 名库曼重装骑射手 站桩对 42 名不列颠劲弩手（胜，剩 16/30）', 3000, null, 'a', 16, 30],
  [
    'Cumans',
    'cumans-hussar-kipchak',
    '预算 3000 · 30 名库曼重装骑射手 拉扯对 50 名法兰克长戟兵（胜，剩 30/30，后撤 11.7 格）',
    3000,
    [11.7, false],
    'a',
    30,
    30,
  ],
  ['Cumans', 'cumans-hussar-kipchak', '预算 3000 · 30 名库曼重装骑射手 拉扯对 42 名日本冠军剑士（胜，剩 18/30，40.0 格触顶）', 3000, [40.0, true], 'a', 18, 30],
  ['Cumans', 'cumans-paladin-skirmisher', '预算 3000 · 27 名库曼精锐草原枪兵 站桩对 22 名法兰克游侠（胜，剩 1/27）', 3000, null, 'a', 1, 27],
  ['Cumans', 'cumans-paladin-skirmisher', '预算 3000 · 27 名库曼精锐草原枪兵 站桩对 42 名不列颠劲弩手（胜，剩 11/27）', 3000, null, 'a', 11, 27],
  ['Cumans', 'cumans-paladin-skirmisher', '预算 3000 · 27 名库曼精锐草原枪兵 站桩对 50 名法兰克长戟兵（胜，剩 1/27）', 3000, null, 'a', 2, 27],
  ['Cumans', 'cumans-paladin-skirmisher', '预算 3000 · 27 名库曼精锐草原枪兵 站桩对 50 名西班牙精锐掷矛手（胜，剩 25/27）', 3000, null, 'a', 25, 27],
  ['Cumans', 'cumans-paladin-skirmisher', '预算 3000 · 27 名库曼精锐草原枪兵 站桩对 30 名日本重装骑射手（胜，剩 6/27）', 3000, null, 'a', 7, 27],
  ['Cumans', 'cumans-paladin-skirmisher', '预算 3000 · 27 名库曼精锐草原枪兵 站桩对 42 名日本冠军剑士（微负，敌剩 1/42）', 3000, null, 'a', 1, 27],

  // Khmer (9)
  [
    'Khmer',
    'khmer-hussar-heavy-scorpion',
    '预算 3000 · 20 名高棉重型弩炮（显式含双箭弩 623，9 射程）站桩对 50 名西班牙精锐掷矛手（未计穿透双箭仍胜，剩 14/20）',
    3000,
    null,
    'a',
    14,
    20,
    ['额外弹矢 · 双箭弩', '直线穿透'],
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '预算 3000 · 17 名高棉精锐象兵 站桩对 22 名法兰克游侠（未计践踏仍胜，剩 4/17）',
    3000,
    null,
    'a',
    4,
    17,
    ['固有溅射伤害'],
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '预算 3000 · 17 名高棉精锐象兵 站桩对 42 名不列颠劲弩手（未计践踏仍胜，剩 9/17）',
    3000,
    null,
    'a',
    9,
    17,
    ['固有溅射伤害'],
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '预算 3000 · 17 名高棉精锐象兵 站桩对 42 名日本冠军剑士（未计践踏仍胜，剩 2/17）',
    3000,
    null,
    'a',
    2,
    17,
    ['固有溅射伤害'],
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '预算 3000 · 17 名高棉精锐象兵 站桩对 50 名西班牙精锐掷矛手（未计践踏仍胜，剩 16/17）',
    3000,
    null,
    'a',
    16,
    17,
    ['固有溅射伤害'],
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '预算 3000 · 17 名高棉精锐象兵 站桩对 30 名日本重装骑射手（未计践踏仍胜，剩 8/17）',
    3000,
    null,
    'a',
    8,
    17,
    ['固有溅射伤害'],
  ],
  ['Khmer', 'khmer-elephant-skirmisher', '预算 3000 · 17 名高棉精锐象兵 站桩对 50 名法兰克长戟兵（负，敌剩 10/50）', 3000, null, 'b', 10, 50, ['固有溅射伤害']],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '预算 3000 · 16 名精锐重弩战象（显式含双箭弩 623，6 射程）站桩对 42 名不列颠劲弩手（未计穿透双箭仍胜，剩 11/16）',
    3000,
    null,
    'a',
    11,
    16,
    ['额外弹矢 · 双箭弩', '直线穿透'],
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '预算 3000 · 16 名精锐重弩战象（显式含双箭弩 623，6 射程）站桩对 50 名西班牙精锐掷矛手（未计穿透双箭仍胜，剩 14/16）',
    3000,
    null,
    'a',
    14,
    16,
    ['额外弹矢 · 双箭弩', '直线穿透'],
  ],

  // Saracens (11)
  ['Saracens', 'saracens-hussar-mameluke', '预算 3000 · 21 名精锐马穆鲁克 站桩对 22 名法兰克游侠（胜，剩 17/21）', 3000, null, 'a', 17, 21],
  ['Saracens', 'saracens-hussar-mameluke', '预算 3000 · 21 名精锐马穆鲁克 站桩对 42 名日本冠军剑士（胜，剩 11/21）', 3000, null, 'a', 11, 21],
  ['Saracens', 'saracens-hussar-mameluke', '预算 3000 · 21 名精锐马穆鲁克 站桩对 50 名法兰克长戟兵（胜，剩 8/21）', 3000, null, 'a', 8, 21],
  ['Saracens', 'saracens-hussar-mameluke', '预算 3000 · 21 名精锐马穆鲁克 站桩对 50 名西班牙精锐掷矛手（胜，剩 10/21）', 3000, null, 'a', 10, 21],
  ['Saracens', 'saracens-hussar-mameluke', '预算 3000 · 21 名精锐马穆鲁克 站桩对 30 名日本重装骑射手（胜，剩 12/21）', 3000, null, 'a', 12, 21],
  ['Saracens', 'saracens-hussar-mameluke', '预算 3000 · 21 名精锐马穆鲁克 站桩对 42 名不列颠劲弩手（负，敌剩 13/42）', 3000, null, 'b', 13, 42],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '预算 3000 · 21 名精锐马穆鲁克 拉扯对 22 名法兰克游侠（胜，剩 21/21，后撤 27.7 格）',
    3000,
    [27.7, false],
    'a',
    21,
    21,
  ],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '预算 3000 · 21 名精锐马穆鲁克 拉扯对 42 名日本冠军剑士（胜，剩 21/21，后撤 27.5 格）',
    3000,
    [27.5, false],
    'a',
    21,
    21,
  ],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '预算 3000 · 21 名精锐马穆鲁克 拉扯对 50 名法兰克长戟兵（胜，剩 21/21，后撤 30.8 格）',
    3000,
    [30.8, false],
    'a',
    21,
    21,
  ],
  ['Saracens', 'saracens-hussar-arbalester-zero-castle', '预算 3000 · 26 名萨拉森重装骆驼兵 站桩对 22 名法兰克游侠（胜，剩 6/26）', 3000, null, 'a', 6, 26],
  ['Saracens', 'saracens-hussar-arbalester-zero-castle', '预算 3000 · 26 名萨拉森重装骆驼兵 站桩对 30 名日本重装骑射手（胜，剩 2/26）', 3000, null, 'a', 2, 26],
];

describe('Issue 1441 骑兵与机动五国单兵站桩、拉扯与未建模提示回归', () => {
  it('全部 51 条单兵与拉扯 PK 链接解码、高棉队加射程与未建模提示和引擎实算 100% 一致', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const ctx = makeSimContext(core.techs, trees);

    expect(BUDGET_CASES).toHaveLength(51);
    for (const [civ, routeId, label, budExpected, kiteExpected, outcomeExpected, aliveExpected, initialExpected, expectedPills] of BUDGET_CASES) {
      const kaExpected = kiteExpected !== null;
      const params = paramsOf(linkFor(civ, routeId, label).href);
      const decoded = decodeDuelParams(params);
      const kite = decodeDuelKite(params);
      expect([decoded.mode, decoded.bud, kite.a, kite.b], label).toEqual(['r', budExpected, kaExpected, false]);

      const sideA = resolve(ctx, core.unitById, parseSide(params.get('a'), { uid: 1, civ: '', age: 4, techs: 'f', team: [] }), 1);
      const sideB = resolve(ctx, core.unitById, parseSide(params.get('b'), { uid: 1, civ: '', age: 4, techs: 'f', team: [] }), 1);
      expect([isUnavail(sideA), isUnavail(sideB)], label).toEqual([false, false]);
      if (isUnavail(sideA) || isUnavail(sideB)) continue;

      if (civ === 'Khmer' && (sideA.u.id === 542 || sideA.u.id === 1122)) {
        expect(sideA.spec.team, `${label} team=[] auto applies Khmer own team bonus`).toEqual([]);
        expect(sideA.S.rng, `${label} expected range`).toBe(sideA.u.id === 542 ? 9 : 6);
        expect(sideA.sel.has(623), `${label} explicit Double Crossbow 623`).toBe(true);
      }

      if (expectedPills) {
        const pills = detectUnitUnmodeled({
          unit: sideA.u,
          civ: sideA.spec.civ,
          age: sideA.spec.age,
          selectedTechs: [...sideA.sel].map((id) => core.techById[id]!).filter(Boolean),
        }).map((m) => m.pill);
        expect(pills, `${label} unmodeled pills`).toEqual([...expectedPills]);
      }

      const budgetA = resolveSideBudgetCount('r', sideA.training.price.cost, 0, { bud: decoded.bud, vils: 10, mins: 10 }, unitTrainCount(sideA.u));
      const budgetB = resolveSideBudgetCount('r', sideB.training.price.cost, 0, { bud: decoded.bud, vils: 10, mins: 10 }, unitTrainCount(sideB.u));
      expect([budgetA.error, budgetB.error], label).toEqual([null, null]);

      const fight = groupFight(sideA.F, budgetA.count!, sideB.F, budgetB.count!, kaExpected ? { kite: { a: true, b: false } } : undefined);
      expect(fight.status, label).toBe('win');
      if (fight.status !== 'win') continue;
      expect(fight.winner, label).toBe(outcomeExpected);
      expect([outcomeExpected === 'a' ? fight.aAlive : fight.bAlive, outcomeExpected === 'a' ? budgetA.count! : budgetB.count!], label).toEqual([
        aliveExpected,
        initialExpected,
      ]);

      if (kiteExpected) {
        const [retreated, capHit] = kiteExpected;
        expect(fight.contact.kite?.a.triggered, `${label} kite triggered`).toBe(true);
        expect(fight.contact.kite?.a.retreated, `${label} kite retreated`).toBeCloseTo(retreated, 1);
        expect(fight.contact.kite?.a.capHit, `${label} kite capHit`).toBe(capHit);
      }
    }

    // 补充单测核验：柏柏尔重装骆驼兵 330 显式勾选马格里布骆驼 579 同样出回血提示；高棉 .f. 预设不自动含 623
    const berCamel330 = resolve(ctx, core.unitById, { uid: 330, civ: 'Berbers', age: 4, techs: [39, 67, 68, 75, 80, 81, 82, 435, 579], team: [] }, 1);
    expect(isUnavail(berCamel330)).toBe(false);
    if (!isUnavail(berCamel330)) {
      const pills = detectUnitUnmodeled({
        unit: berCamel330.u,
        civ: 'Berbers',
        age: 4,
        selectedTechs: [...berCamel330.sel].map((id) => core.techById[id]!).filter(Boolean),
      }).map((m) => m.pill);
      expect(pills).toEqual(['生命回复 · 马格里布骆驼']);
    }

    const khmScorpDefault = resolve(ctx, core.unitById, { uid: 542, civ: 'Khmer', age: 4, techs: 'f', team: [] }, 1);
    expect(isUnavail(khmScorpDefault)).toBe(false);
    if (!isUnavail(khmScorpDefault)) {
      expect(khmScorpDefault.sel.has(623)).toBe(true);
      expect(khmScorpDefault.S.rng).toBe(9);
      const pills = detectUnitUnmodeled({
        unit: khmScorpDefault.u,
        civ: 'Khmer',
        age: 4,
        selectedTechs: [...khmScorpDefault.sel].map((id) => core.techById[id]!).filter(Boolean),
      }).map((m) => m.pill);
      expect(pills).toEqual(['额外弹矢 · 双箭弩', '直线穿透']);
    }
    const khmScorpNone = resolve(ctx, core.unitById, { uid: 542, civ: 'Khmer', age: 4, techs: [], team: [] }, 1);
    if (!isUnavail(khmScorpNone)) {
      expect(khmScorpNone.sel.has(623)).toBe(false);
      expect(
        detectUnitUnmodeled({
          unit: khmScorpNone.u,
          civ: 'Khmer',
          age: 4,
          selectedTechs: [...khmScorpNone.sel].map((id) => core.techById[id]!).filter(Boolean),
        }).map((m) => m.pill),
      ).toEqual(['直线穿透']);
    }
  });
});
