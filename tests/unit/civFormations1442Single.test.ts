import { describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { damagePerHit, groupFight } from '../../src/domain/duel';
import { resolveSideBudgetCount } from '../../src/domain/duelBudget';
import { decodeDuelKite, decodeDuelParams } from '../../src/domain/duelParams';
import { parseSide } from '../../src/domain/duelState';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { makeSimContext } from '../../src/domain/simulator';
import { unitTrainCount } from '../../src/domain/trainBatch';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';

type TargetCiv = 'Bengalis' | 'Burmese' | 'Dravidians' | 'Gurjaras';
const byCiv = (civ: string) => civFormationContent.find((entry) => entry.civ === civ)!;
const route = (civ: string, id: string) => byCiv(civ).routes.find((entry) => entry.id === id)!;
const paramsOf = (href: string) => new URLSearchParams(new URL(href).hash.split('?')[1] ?? '');

function uniqueSingleLink(civ: TargetCiv, routeId: string, hint: string) {
  const hits = (route(civ, routeId).evidence.links ?? []).filter((l) => l.label.startsWith('预算 3000 ·') && l.label.includes(hint));
  expect(hits, `${civ}/${routeId} ${hint}`).toHaveLength(1);
  return hits[0]!;
}

type KiteExpect = readonly [retreated: number, capHit: boolean] | null;
type SingleCase = readonly [TargetCiv, string, string, KiteExpect, 'a' | 'b', number, number, readonly string[]];

const SINGLE_CASES: readonly SingleCase[] = [
  // Bengalis (22)
  ['Bengalis', 'bengalis-light-cav-ratha', '25 名精锐战车 站桩对 42 名不列颠劲弩手', null, 'a', 18, 25, ['可切换形态']],
  ['Bengalis', 'bengalis-light-cav-ratha', '25 名精锐战车 拉扯对 42 名日本冠军剑士', [40.0, true], 'a', 22, 25, ['可切换形态']],
  ['Bengalis', 'bengalis-light-cav-ratha', '25 名精锐战车 拉扯对 50 名法兰克长戟兵', [25.4, false], 'a', 25, 25, ['可切换形态']],
  ['Bengalis', 'bengalis-light-cav-ratha', '25 名精锐战车 拉扯对 30 名日本重装骑射手', [40.0, true], 'a', 17, 25, ['可切换形态']],
  ['Bengalis', 'bengalis-light-cav-ratha', '25 名精锐战车 拉扯对 22 名法兰克游侠', [10.5, false], 'b', 2, 22, ['可切换形态']],
  ['Bengalis', 'bengalis-light-cav-ratha', '25 名精锐战车 站桩对 50 名西班牙精锐掷矛手', null, 'b', 36, 50, ['可切换形态']],
  ['Bengalis', 'bengalis-light-cav-ratha', '37 名轻型骑兵 站桩对 50 名西班牙精锐掷矛手', null, 'a', 30, 37, []],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '17 名精锐象兵 站桩对 22 名法兰克游侠', null, 'a', 4, 17, ['固有溅射伤害']],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '17 名精锐象兵 站桩对 42 名不列颠劲弩手', null, 'a', 10, 17, ['固有溅射伤害']],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '17 名精锐象兵 站桩对 42 名日本冠军剑士', null, 'a', 4, 17, ['固有溅射伤害']],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '17 名精锐象兵 站桩对 50 名法兰克长戟兵', null, 'a', 1, 17, ['固有溅射伤害']],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '17 名精锐象兵 站桩对 50 名西班牙精锐掷矛手', null, 'a', 16, 17, ['固有溅射伤害']],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '17 名精锐象兵 站桩对 30 名日本重装骑射手', null, 'a', 6, 17, ['固有溅射伤害']],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '17 名精锐象兵 站桩对 26 名印度斯坦帝王骆驼兵', null, 'a', 1, 17, ['固有溅射伤害']],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '17 名精锐象兵 站桩对 50 名日本长戟兵', null, 'b', 4, 50, ['固有溅射伤害']],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '17 名精锐象兵（去派 833 纯无城对照）', null, 'b', 2, 50, ['固有溅射伤害']],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '20 名精锐骑象射手 站桩对 22 名法兰克游侠', null, 'a', 8, 20, []],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '20 名精锐骑象射手 站桩对 42 名不列颠劲弩手', null, 'a', 16, 20, []],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '20 名精锐骑象射手 站桩对 50 名西班牙精锐掷矛手', null, 'b', 28, 50, []],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '20 名精锐骑象射手 拉扯对 42 名日本冠军剑士', [17.6, false], 'a', 14, 20, []],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '20 名精锐骑象射手 拉扯对 50 名法兰克长戟兵', [15.1, false], 'a', 13, 20, []],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '20 名精锐骑象射手 拉扯对 30 名日本重装骑射手', [40.0, true], 'a', 9, 20, []],

  // Burmese (15)
  ['Burmese', 'burmese-elephant-skirmisher', '17 名缅甸精锐象兵 站桩对 22 名法兰克游侠', null, 'a', 4, 17, ['固有溅射伤害']],
  ['Burmese', 'burmese-elephant-skirmisher', '17 名缅甸精锐象兵 站桩对 42 名不列颠劲弩手', null, 'a', 15, 17, ['固有溅射伤害']],
  ['Burmese', 'burmese-elephant-skirmisher', '17 名缅甸精锐象兵 站桩对 42 名日本冠军剑士', null, 'a', 4, 17, ['固有溅射伤害']],
  ['Burmese', 'burmese-elephant-skirmisher', '17 名缅甸精锐象兵 站桩对 50 名西班牙精锐掷矛手', null, 'a', 16, 17, ['固有溅射伤害']],
  ['Burmese', 'burmese-elephant-skirmisher', '17 名缅甸精锐象兵 站桩对 30 名日本重装骑射手', null, 'a', 13, 17, ['固有溅射伤害']],
  ['Burmese', 'burmese-elephant-skirmisher', '17 名缅甸精锐象兵 站桩对 50 名法兰克长戟兵', null, 'b', 10, 50, ['固有溅射伤害']],
  ['Burmese', 'burmese-elephant-skirmisher', '20 名缅甸重型弩炮 站桩对 50 名西班牙精锐掷矛手', null, 'a', 13, 20, ['直线穿透']],
  ['Burmese', 'burmese-elephant-skirmisher', '22 名精锐飞镖骑兵 站桩对 42 名日本冠军剑士', null, 'b', 29, 42, []],
  ['Burmese', 'burmese-champion-skirmisher', '42 名缅甸冠军剑士 站桩对 22 名法兰克游侠', null, 'b', 1, 22, []],
  ['Burmese', 'burmese-champion-skirmisher', '42 名缅甸冠军剑士 站桩对 42 名不列颠劲弩手', null, 'a', 1, 42, []],
  ['Burmese', 'burmese-champion-skirmisher', '42 名缅甸冠军剑士 站桩对 50 名法兰克长戟兵', null, 'a', 27, 42, []],
  ['Burmese', 'burmese-champion-skirmisher', '42 名缅甸冠军剑士 站桩对 50 名西班牙精锐掷矛手', null, 'a', 38, 42, []],
  ['Burmese', 'burmese-champion-skirmisher', '50 名缅甸长戟兵 站桩对 22 名法兰克游侠', null, 'a', 4, 50, []],
  ['Burmese', 'burmese-champion-skirmisher', '50 名缅甸精锐掷矛手（1/5 护甲）站桩对 42 名不列颠劲弩手', null, 'b', 20, 42, []],
  ['Burmese', 'burmese-champion-skirmisher', '50 名缅甸精锐掷矛手 站桩对 50 名法兰克长戟兵', null, 'a', 34, 50, []],

  // Dravidians (18)
  ['Dravidians', 'dravidians-champion-skirmisher', '42 名达罗毗荼冠军剑士 站桩对 22 名法兰克游侠', null, 'b', 1, 22, []],
  ['Dravidians', 'dravidians-champion-skirmisher', '42 名达罗毗荼冠军剑士 站桩对 42 名日本冠军剑士', null, 'b', 1, 42, []],
  ['Dravidians', 'dravidians-champion-skirmisher', '42 名达罗毗荼冠军剑士 站桩对 50 名法兰克长戟兵', null, 'a', 27, 42, []],
  ['Dravidians', 'dravidians-champion-skirmisher', '42 名达罗毗荼冠军剑士 站桩对 50 名西班牙精锐掷矛手', null, 'a', 38, 42, []],
  ['Dravidians', 'dravidians-champion-skirmisher', '35 名精锐乌鲁米剑士 站桩对 50 名法兰克长戟兵', null, 'a', 21, 35, ['蓄力增伤攻击', '固有溅射伤害']],
  ['Dravidians', 'dravidians-champion-skirmisher', '35 名精锐乌鲁米剑士 站桩对 50 名西班牙精锐掷矛手', null, 'a', 16, 35, ['蓄力增伤攻击', '固有溅射伤害']],
  ['Dravidians', 'dravidians-champion-skirmisher', '50 名达罗毗荼精锐掷矛手 站桩对 42 名不列颠劲弩手', null, 'a', 40, 50, []],
  ['Dravidians', 'dravidians-champion-skirmisher', '50 名达罗毗荼精锐掷矛手 站桩对 50 名西班牙精锐掷矛手', null, 'a', 21, 50, []],
  ['Dravidians', 'dravidians-champion-skirmisher', '50 名达罗毗荼精锐掷矛手 站桩对 30 名日本重装骑射手', null, 'a', 39, 50, []],
  ['Dravidians', 'dravidians-champion-skirmisher', '50 名达罗毗荼精锐掷矛手 站桩对 50 名法兰克长戟兵', null, 'a', 43, 50, []],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '50 名达罗毗荼长戟兵 站桩对 22 名法兰克游侠', null, 'a', 4, 50, []],
  [
    'Dravidians',
    'dravidians-halberdier-elephant-archer',
    '20 名精锐骑象射手（显式含医疗部队 831）站桩对 22 名法兰克游侠',
    null,
    'a',
    12,
    20,
    ['生命回复 · 医疗部队'],
  ],
  [
    'Dravidians',
    'dravidians-halberdier-elephant-archer',
    '20 名精锐骑象射手（显式含医疗部队 831）站桩对 42 名不列颠劲弩手',
    null,
    'a',
    17,
    20,
    ['生命回复 · 医疗部队'],
  ],
  [
    'Dravidians',
    'dravidians-halberdier-elephant-archer',
    '20 名精锐骑象射手（显式含医疗部队 831）站桩对 50 名西班牙精锐掷矛手',
    null,
    'b',
    29,
    50,
    ['生命回复 · 医疗部队'],
  ],
  [
    'Dravidians',
    'dravidians-halberdier-elephant-archer',
    '20 名精锐骑象射手（显式含医疗部队 831）拉扯对 42 名日本冠军剑士',
    [13.4, false],
    'a',
    17,
    20,
    ['生命回复 · 医疗部队'],
  ],
  [
    'Dravidians',
    'dravidians-halberdier-elephant-archer',
    '20 名精锐骑象射手（显式含医疗部队 831）拉扯对 50 名法兰克长戟兵',
    [12.3, false],
    'a',
    16,
    20,
    ['生命回复 · 医疗部队'],
  ],
  [
    'Dravidians',
    'dravidians-halberdier-elephant-archer',
    '20 名精锐骑象射手（显式含医疗部队 831）拉扯对 30 名日本重装骑射手',
    [29.6, false],
    'a',
    13,
    20,
    ['生命回复 · 医疗部队'],
  ],
  [
    'Dravidians',
    'dravidians-halberdier-elephant-archer',
    '13 名达罗毗荼攻城战象（显式含医疗部队 831）',
    null,
    'b',
    15,
    22,
    ['固有溅射伤害', '生命回复 · 医疗部队'],
  ],

  // Gurjaras (19 - ALL explicit with 835!)
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '22 名瞿折罗精锐骑象射手（显式含 835）站桩对 22 名法兰克游侠', null, 'a', 16, 22, []],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '22 名瞿折罗精锐骑象射手（显式含 835）站桩对 42 名不列颠劲弩手', null, 'a', 16, 22, []],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '22 名瞿折罗精锐骑象射手（显式含 835）站桩对 50 名西班牙精锐掷矛手', null, 'b', 32, 50, []],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '22 名瞿折罗精锐骑象射手（显式含 835）拉扯对 42 名日本冠军剑士', [17.6, false], 'a', 20, 22, []],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '22 名瞿折罗精锐骑象射手（显式含 835）拉扯对 50 名法兰克长戟兵', [15.5, false], 'a', 17, 22, []],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '22 名瞿折罗精锐骑象射手（显式含 835）拉扯对 30 名日本重装骑射手', [40.0, true], 'a', 11, 22, []],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '50 名折价翼骑兵（显式含 835）站桩对 50 名西班牙精锐掷矛手', null, 'a', 41, 50, []],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '29 名瞿折罗重装骆驼兵（显式含 835）站桩对 22 名法兰克游侠', null, 'a', 11, 29, []],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '29 名瞿折罗重装骆驼兵（显式含 835）站桩对 30 名日本重装骑射手', null, 'a', 6, 29, []],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '29 名瞿折罗重装骆驼兵（显式含 835）站桩对 50 名西班牙精锐掷矛手', null, 'a', 10, 29, []],
  ['Gurjaras', 'gurjaras-camel-chakram', '37 名精锐飞轮刃投掷手（显式含 835）站桩对 50 名法兰克长戟兵', null, 'a', 30, 37, ['直线穿透']],
  ['Gurjaras', 'gurjaras-camel-chakram', '37 名精锐飞轮刃投掷手（显式含 835）拉扯对 50 名法兰克长戟兵', [29.0, false], 'a', 33, 37, ['直线穿透']],
  ['Gurjaras', 'gurjaras-camel-chakram', '37 名精锐飞轮刃投掷手（显式含 835）拉扯对 42 名日本冠军剑士', [40.0, true], 'b', 5, 42, ['直线穿透']],
  ['Gurjaras', 'gurjaras-camel-chakram', '36 名精锐施里瓦姆沙骑手（显式含 835）站桩对 50 名西班牙精锐掷矛手', null, 'a', 23, 36, ['充能投射物闪避']],
  ['Gurjaras', 'gurjaras-camel-chakram', '35 名瞿折罗折价火枪手（补城点 835）站桩对 42 名日本冠军剑士', null, 'a', 18, 35, []],
  ['Gurjaras', 'gurjaras-camel-chakram', '35 名瞿折罗折价火枪手（补城点 835）拉扯对 42 名日本冠军剑士', [14.9, false], 'a', 35, 35, []],
  ['Gurjaras', 'gurjaras-camel-chakram', '35 名瞿折罗折价火枪手（补城点 835）拉扯对 50 名法兰克长戟兵', [14.9, false], 'a', 35, 35, []],
  ['Gurjaras', 'gurjaras-camel-chakram', '55 名瞿折罗折价精锐掷矛手（显式含 835）站桩对 42 名不列颠劲弩手', null, 'a', 28, 55, []],
  ['Gurjaras', 'gurjaras-camel-chakram', '55 名瞿折罗折价精锐掷矛手（显式含 835）站桩对 30 名日本重装骑射手', null, 'a', 28, 55, []],
];

describe('Issue 1442 南亚与东南亚四国单兵站桩、拉扯与未建模胶囊回归', () => {
  it('全部 74 条单兵链接与引擎实算、孟加拉额外伤减免、达罗毗荼显式 831 与瞿折罗显式 835 全通过', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const ctx = makeSimContext(core.techs, trees);

    expect(SINGLE_CASES).toHaveLength(74);
    const seen = new Set<string>();
    for (const [civ, routeId, hint, kiteExpected, outcomeExpected, aliveExpected, initExpected, expectedPills] of SINGLE_CASES) {
      const link = uniqueSingleLink(civ, routeId, hint);
      seen.add(`${routeId}|${link.label}`);
      const kaExpected = kiteExpected !== null;
      const params = paramsOf(link.href);
      const rawA = params.get('a') ?? '';
      const dec = decodeDuelParams(params);
      const kite = decodeDuelKite(params);
      expect([dec.mode, dec.bud, kite.a, kite.b], link.label).toEqual(['r', 3000, kaExpected, false]);

      if (civ === 'Gurjaras') {
        expect(rawA, `${link.label} Gurjaras raw URL explicit 835`).not.toContain('.f.');
        expect(rawA, `${link.label} Gurjaras raw URL includes 835`).toMatch(/(?:\.|-)835(?:-|\.)/);
      }
      if (civ === 'Dravidians' && hint.includes('20 名精锐骑象射手')) {
        expect(rawA, `${link.label} aligns .f.+831 without 93`).toBe('875.Dravidians.4.39-47-199-200-201-211-212-219-437-831.');
      }

      const sideA = resolve(ctx, core.unitById, parseSide(rawA, { uid: 1, civ: '', age: 4, techs: 'f', team: [] }), 1);
      const sideB = resolve(ctx, core.unitById, parseSide(params.get('b'), { uid: 1, civ: '', age: 4, techs: 'f', team: [] }), 1);
      expect([isUnavail(sideA), isUnavail(sideB)], link.label).toEqual([false, false]);
      if (isUnavail(sideA) || isUnavail(sideB)) continue;

      if (civ === 'Gurjaras') expect(sideA.sel.has(835), `${link.label} resolved sel has 835`).toBe(true);

      const pills = detectUnitUnmodeled({
        unit: sideA.u,
        civ: sideA.spec.civ,
        age: sideA.spec.age,
        selectedTechs: [...sideA.sel].map((id) => core.techById[id]!).filter(Boolean),
      }).map((m) => m.pill);
      expect(pills, `${link.label} pills`).toEqual([...expectedPills]);

      const bA = resolveSideBudgetCount('r', sideA.training.price.cost, 0, { bud: dec.bud, vils: 10, mins: 10 }, unitTrainCount(sideA.u));
      const bB = resolveSideBudgetCount('r', sideB.training.price.cost, 0, { bud: dec.bud, vils: 10, mins: 10 }, unitTrainCount(sideB.u));
      expect([bA.error, bB.error], link.label).toEqual([null, null]);

      const fight = groupFight(sideA.F, bA.count!, sideB.F, bB.count!, kaExpected ? { kite: { a: true, b: false } } : undefined);
      expect(fight.status, link.label).toBe('win');
      if (fight.status !== 'win') continue;
      expect(fight.winner, link.label).toBe(outcomeExpected);
      expect([outcomeExpected === 'a' ? fight.aAlive : fight.bAlive, outcomeExpected === 'a' ? bA.count! : bB.count!], link.label).toEqual([
        aliveExpected,
        initExpected,
      ]);
      if (kiteExpected) {
        expect(fight.contact.kite?.a.triggered, link.label).toBe(true);
        expect(fight.contact.kite?.a.retreated, link.label).toBeCloseTo(kiteExpected[0], 1);
        expect(fight.contact.kite?.a.capHit, link.label).toBe(kiteExpected[1]);
      }
    }
    expect(seen.size).toBe(74);

    // 额外核验：孟加拉额外伤害减免单发值（Fra359->Ben1134=51、Spa6->Ben875=8.5）及达罗毗荼 875 默认 .f. 不含 831
    const ben875 = resolve(ctx, core.unitById, { uid: 875, civ: 'Bengalis', age: 4, techs: 'f', team: [] }, 1);
    const ben1134 = resolve(ctx, core.unitById, { uid: 1134, civ: 'Bengalis', age: 4, techs: 'f', team: [] }, 1);
    const fra359 = resolve(ctx, core.unitById, { uid: 359, civ: 'Franks', age: 4, techs: 'f', team: [] }, 1);
    const spa6 = resolve(ctx, core.unitById, { uid: 6, civ: 'Spanish', age: 4, techs: 'f', team: [] }, 1);
    if (!isUnavail(ben875) && !isUnavail(ben1134) && !isUnavail(fra359) && !isUnavail(spa6)) {
      expect(damagePerHit(fra359.F, ben1134.F)).toBeCloseTo(51, 2);
      expect(damagePerHit(spa6.F, ben875.F)).toBeCloseTo(8.5, 2);
    }
    const dra875Default = resolve(ctx, core.unitById, { uid: 875, civ: 'Dravidians', age: 4, techs: 'f', team: [] }, 1);
    if (!isUnavail(dra875Default)) {
      expect(dra875Default.sel.has(831)).toBe(true);
      const defaultPills = detectUnitUnmodeled({
        unit: dra875Default.u,
        civ: 'Dravidians',
        age: 4,
        selectedTechs: [...dra875Default.sel].map((id) => core.techById[id]!).filter(Boolean),
      }).map((m) => m.pill);
      expect(defaultPills).toEqual(['生命回复 · 医疗部队']);
    }
    const dra875None = resolve(ctx, core.unitById, { uid: 875, civ: 'Dravidians', age: 4, techs: [], team: [] }, 1);
    if (!isUnavail(dra875None)) {
      expect(dra875None.sel.has(831)).toBe(false);
      expect(
        detectUnitUnmodeled({
          unit: dra875None.u,
          civ: 'Dravidians',
          age: 4,
          selectedTechs: [...dra875None.sel].map((id) => core.techById[id]!).filter(Boolean),
        }).map((m) => m.pill),
      ).toEqual([]);
    }
  });
});
