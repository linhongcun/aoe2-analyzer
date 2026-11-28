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

type TargetCiv = 'Armenians' | 'Celts' | 'Ethiopians' | 'Romans' | 'Slavs';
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
  // Armenians (19)
  ['Armenians', 'armenians-composite-bowman-infantry', '37 名精锐复合弓箭手 拉扯对 22 名法兰克游侠', [6.0, false], 'a', 26, 37, []],
  ['Armenians', 'armenians-composite-bowman-infantry', '37 名精锐复合弓箭手 站桩对 22 名法兰克游侠', null, 'a', 23, 37, []],
  ['Armenians', 'armenians-composite-bowman-infantry', '37 名精锐复合弓箭手 拉扯对 42 名日本冠军剑士', [14.4, false], 'a', 37, 37, []],
  ['Armenians', 'armenians-composite-bowman-infantry', '37 名精锐复合弓箭手 站桩对 42 名日本冠军剑士', null, 'a', 24, 37, []],
  ['Armenians', 'armenians-composite-bowman-infantry', '37 名精锐复合弓箭手 拉扯对 50 名法兰克长戟兵', [11.5, false], 'a', 37, 37, []],
  ['Armenians', 'armenians-composite-bowman-infantry', '37 名精锐复合弓箭手 站桩对 50 名西班牙精锐掷矛手', null, 'a', 7, 37, []],
  ['Armenians', 'armenians-composite-bowman-infantry', '37 名精锐复合弓箭手 拉扯对 30 名日本重装骑射手', [15.8, false], 'a', 20, 37, []],
  ['Armenians', 'armenians-composite-bowman-infantry', '37 名精锐复合弓箭手 站桩对 42 名不列颠劲弩手', null, 'b', 19, 42, []],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '42 名费雷特斯冠军剑士 站桩对 22 名法兰克游侠', null, 'a', 3, 42, []],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '42 名费雷特斯冠军剑士 站桩对 42 名不列颠劲弩手', null, 'a', 13, 42, []],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '42 名费雷特斯冠军剑士 站桩对 42 名日本冠军剑士', null, 'a', 3, 42, []],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '42 名费雷特斯冠军剑士 站桩对 50 名法兰克长戟兵', null, 'a', 31, 42, []],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '42 名费雷特斯冠军剑士 站桩对 50 名西班牙精锐掷矛手', null, 'a', 38, 42, []],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '42 名费雷特斯冠军剑士 站桩对 30 名日本重装骑射手', null, 'b', 5, 30, []],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '42 名纯无城冠军剑士（去 921 的对照）站桩对 22 名法兰克游侠', null, 'b', 3, 22, []],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '42 名纯无城冠军剑士（去 921 的对照）站桩对 42 名日本冠军剑士', null, 'b', 5, 42, []],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '33 名牧师战士 站桩对 22 名法兰克游侠', null, 'b', 2, 22, []],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '33 名牧师战士 站桩对 50 名法兰克长戟兵', null, 'a', 23, 33, []],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '33 名牧师战士 站桩对 50 名西班牙精锐掷矛手', null, 'a', 27, 33, []],

  // Celts (14)
  ['Celts', 'celts-halberdier-siege-deathball', '10 台凯尔特狂暴重型投石车 站桩对 42 名不列颠劲弩手', null, 'a', 5, 10, ['固有溅射伤害']],
  ['Celts', 'celts-halberdier-siege-deathball', '10 台凯尔特狂暴重型投石车 站桩对 50 名西班牙精锐掷矛手', null, 'a', 9, 10, ['固有溅射伤害']],
  ['Celts', 'celts-halberdier-siege-deathball', '20 台凯尔特狂暴重型弩炮 站桩对 42 名不列颠劲弩手', null, 'a', 11, 20, ['直线穿透']],
  ['Celts', 'celts-halberdier-siege-deathball', '20 台凯尔特狂暴重型弩炮 站桩对 50 名西班牙精锐掷矛手', null, 'a', 17, 20, ['直线穿透']],
  ['Celts', 'celts-woad-raider-skirmisher', '31 名精锐靛蓝突袭者 站桩对 50 名法兰克长戟兵', null, 'a', 19, 31, []],
  ['Celts', 'celts-woad-raider-skirmisher', '31 名精锐靛蓝突袭者 站桩对 50 名西班牙精锐掷矛手', null, 'a', 22, 31, []],
  ['Celts', 'celts-woad-raider-skirmisher', '31 名精锐靛蓝突袭者 站桩对 22 名法兰克游侠', null, 'b', 2, 22, []],
  ['Celts', 'celts-woad-raider-skirmisher', '31 名精锐靛蓝突袭者 站桩对 42 名日本冠军剑士', null, 'b', 5, 42, []],
  ['Celts', 'celts-woad-raider-skirmisher', '28 名凯尔特重装骑马弩兵 站桩对 22 名法兰克游侠', null, 'b', 15, 22, []],
  ['Celts', 'celts-woad-raider-skirmisher', '28 名凯尔特重装骑马弩兵 站桩对 42 名不列颠劲弩手', null, 'b', 37, 42, []],
  ['Celts', 'celts-woad-raider-skirmisher', '28 名凯尔特重装骑马弩兵 拉扯对 42 名日本冠军剑士', [40.0, true], 'b', 9, 42, []],
  ['Celts', 'celts-woad-raider-skirmisher', '28 名凯尔特重装骑马弩兵 拉扯对 50 名法兰克长戟兵', [40.0, true], 'b', 6, 50, []],
  ['Celts', 'celts-woad-raider-skirmisher', '28 名凯尔特重装骑马弩兵 站桩对 50 名西班牙精锐掷矛手', null, 'b', 48, 50, []],
  ['Celts', 'celts-woad-raider-skirmisher', '28 名凯尔特重装骑马弩兵 拉扯对 30 名日本重装骑射手', [14.3, false], 'b', 26, 30, []],

  // Ethiopians (14)
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '42 名埃塞劲弩手 拉扯对 42 名日本冠军剑士', [18.0, false], 'a', 41, 42, []],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '42 名埃塞劲弩手 拉扯对 50 名法兰克长戟兵', [8.5, false], 'a', 42, 42, []],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '42 名埃塞劲弩手 拉扯对 30 名日本重装骑射手', [24.3, false], 'a', 15, 42, []],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '42 名埃塞劲弩手 拉扯对 22 名法兰克游侠', [7.4, false], 'b', 1, 22, []],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '42 名埃塞劲弩手 站桩对 42 名不列颠劲弩手', null, 'b', 8, 42, []],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '42 名埃塞劲弩手 站桩对 50 名西班牙精锐掷矛手', null, 'b', 37, 50, []],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '26 名龙脉重装骆驼兵 站桩对 22 名法兰克游侠', null, 'a', 3, 26, []],
  [
    'Ethiopians',
    'ethiopians-arbalester-halberdier-bbc',
    '6 台扭绞机手推炮（显式含 575 双胶囊）',
    null,
    'b',
    34,
    50,
    ['固有溅射伤害', '践踏 / 溅射伤害 · 扭绞机'],
  ],
  [
    'Ethiopians',
    'ethiopians-siege-onager-skirmisher',
    '10 台扭绞机重型投石车（显式含 575 双胶囊）站桩对 42 名不列颠劲弩手',
    null,
    'b',
    22,
    42,
    ['固有溅射伤害', '践踏 / 溅射伤害 · 扭绞机'],
  ],
  [
    'Ethiopians',
    'ethiopians-siege-onager-skirmisher',
    '10 台扭绞机重型投石车（显式含 575 双胶囊）站桩对 50 名西班牙精锐掷矛手',
    null,
    'a',
    7,
    10,
    ['固有溅射伤害', '践踏 / 溅射伤害 · 扭绞机'],
  ],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '37 名龙脉精锐弯刀勇士 站桩对 50 名法兰克长戟兵', null, 'a', 17, 37, []],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '37 名龙脉精锐弯刀勇士 站桩对 50 名西班牙精锐掷矛手', null, 'a', 25, 37, []],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '37 名龙脉精锐弯刀勇士 站桩对 30 名日本重装骑射手', null, 'a', 1, 37, []],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '37 名龙脉精锐弯刀勇士 站桩对 22 名法兰克游侠', null, 'b', 2, 22, []],

  // Romans (16)
  ['Romans', 'romans-halberdier-heavy-scorpion', '26 台罗马重型弩炮（自动本方队加最小射程 1）站桩对 42 名不列颠劲弩手', null, 'a', 17, 26, ['直线穿透']],
  ['Romans', 'romans-halberdier-heavy-scorpion', '26 台罗马重型弩炮（自动本方队加最小射程 1）站桩对 50 名法兰克长戟兵', null, 'a', 15, 26, ['直线穿透']],
  ['Romans', 'romans-halberdier-heavy-scorpion', '26 台罗马重型弩炮 站桩对 50 名西班牙精锐掷矛手', null, 'a', 23, 26, ['直线穿透']],
  ['Romans', 'romans-halberdier-heavy-scorpion', '26 台罗马重型弩炮 站桩对 30 名日本重装骑射手', null, 'a', 12, 26, ['直线穿透']],
  ['Romans', 'romans-halberdier-heavy-scorpion', '26 台罗马重型弩炮 站桩对 22 名法兰克游侠', null, 'b', 15, 22, ['直线穿透']],
  ['Romans', 'romans-halberdier-heavy-scorpion', '26 台罗马重型弩炮 站桩对 42 名日本冠军剑士', null, 'b', 21, 42, ['直线穿透']],
  ['Romans', 'romans-halberdier-heavy-scorpion', '50 名双倍甲罗马长戟兵 站桩对 22 名法兰克游侠', null, 'a', 6, 50, []],
  ['Romans', 'romans-halberdier-heavy-scorpion', '50 名双倍甲罗马长戟兵 站桩对 50 名法兰克长戟兵', null, 'a', 2, 50, []],
  ['Romans', 'romans-legionary-centurion-push', '42 名罗马军（自动含野战军充能胶囊）站桩对 42 名日本冠军剑士', null, 'a', 1, 42, ['蓄力增伤攻击 · 野战军']],
  ['Romans', 'romans-legionary-centurion-push', '42 名罗马军 站桩对 50 名法兰克长戟兵', null, 'a', 32, 42, ['蓄力增伤攻击 · 野战军']],
  ['Romans', 'romans-legionary-centurion-push', '42 名罗马军 站桩对 50 名西班牙精锐掷矛手', null, 'a', 36, 42, ['蓄力增伤攻击 · 野战军']],
  ['Romans', 'romans-legionary-centurion-push', '42 名罗马军 站桩对 22 名法兰克游侠', null, 'b', 2, 22, ['蓄力增伤攻击 · 野战军']],
  [
    'Romans',
    'romans-legionary-centurion-push',
    '18 名精锐百夫长（自动含野战军与光环双胶囊）站桩对 42 名不列颠劲弩手',
    null,
    'a',
    4,
    18,
    ['蓄力增伤攻击 · 野战军', '光环 / 编队增益'],
  ],
  [
    'Romans',
    'romans-legionary-centurion-push',
    '18 名精锐百夫长 站桩对 50 名西班牙精锐掷矛手',
    null,
    'a',
    16,
    18,
    ['蓄力增伤攻击 · 野战军', '光环 / 编队增益'],
  ],
  ['Romans', 'romans-legionary-centurion-push', '18 名精锐百夫长 站桩对 22 名法兰克游侠', null, 'b', 1, 22, ['蓄力增伤攻击 · 野战军', '光环 / 编队增益']],
  ['Romans', 'romans-legionary-centurion-push', '18 名精锐百夫长 站桩对 42 名日本冠军剑士', null, 'b', 1, 42, ['蓄力增伤攻击 · 野战军', '光环 / 编队增益']],

  // Slavs (14)
  ['Slavs', 'slavs-boyar-heavy-scorpion', '23 名精锐贵族铁骑 站桩对 22 名法兰克游侠', null, 'a', 5, 23, []],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '23 名精锐贵族铁骑 站桩对 42 名不列颠劲弩手', null, 'a', 7, 23, []],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '23 名精锐贵族铁骑 站桩对 42 名日本冠军剑士', null, 'a', 5, 23, []],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '23 名精锐贵族铁骑 站桩对 50 名西班牙精锐掷矛手', null, 'a', 20, 23, []],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '23 名精锐贵族铁骑 站桩对 50 名法兰克长戟兵', null, 'b', 4, 50, []],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '23 名精锐贵族铁骑 站桩对 50 名日本长戟兵', null, 'b', 11, 50, []],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '23 名精锐贵族铁骑 站桩对 30 名日本重装骑射手', null, 'b', 9, 30, []],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '23 台斯拉夫折价重型弩炮 站桩对 42 名不列颠劲弩手', null, 'a', 8, 23, ['直线穿透']],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '23 台斯拉夫折价重型弩炮 站桩对 50 名西班牙精锐掷矛手', null, 'a', 17, 23, ['直线穿透']],
  ['Slavs', 'slavs-druzhina-infantry-hussar-siege', '37 名斯拉夫满甲翼骑兵 站桩对 50 名西班牙精锐掷矛手', null, 'a', 30, 37, []],
  [
    'Slavs',
    'slavs-druzhina-infantry-hussar-siege',
    '42 名皇家卫队冠军剑士（显式含 513 践踏胶囊）站桩对 42 名不列颠劲弩手',
    null,
    'a',
    1,
    42,
    ['践踏 / 溅射伤害 · 皇家卫队'],
  ],
  [
    'Slavs',
    'slavs-druzhina-infantry-hussar-siege',
    '42 名皇家卫队冠军剑士（显式含 513 践踏胶囊）站桩对 50 名法兰克长戟兵',
    null,
    'a',
    27,
    42,
    ['践踏 / 溅射伤害 · 皇家卫队'],
  ],
  [
    'Slavs',
    'slavs-druzhina-infantry-hussar-siege',
    '42 名皇家卫队冠军剑士（显式含 513 践踏胶囊）站桩对 50 名西班牙精锐掷矛手',
    null,
    'a',
    36,
    42,
    ['践踏 / 溅射伤害 · 皇家卫队'],
  ],
  [
    'Slavs',
    'slavs-druzhina-infantry-hussar-siege',
    '50 名皇家卫队长戟兵（显式含 513 践踏胶囊）站桩对 22 名法兰克游侠',
    null,
    'a',
    1,
    50,
    ['践踏 / 溅射伤害 · 皇家卫队'],
  ],
];

describe('Issue 1443 步兵与攻城阵地五国单兵站桩、拉扯、伤害机制与未建模胶囊回归', () => {
  it('全部 77 条单兵链接、穿甲/抗穿甲、龙脉骑乘减伤、罗马 team=[] 幂等与显式胶囊顺序全通过', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const ctx = makeSimContext(core.techs, trees);

    expect(SINGLE_CASES).toHaveLength(77);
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

      const specA = parseSide(rawA, { uid: 1, civ: '', age: 4, techs: 'f', team: [] });
      if (civ === 'Romans') expect(specA.team, `${link.label} canonical empty team`).toEqual([]);
      const sideA = resolve(ctx, core.unitById, specA, 1);
      const sideB = resolve(ctx, core.unitById, parseSide(params.get('b'), { uid: 1, civ: '', age: 4, techs: 'f', team: [] }), 1);
      expect([isUnavail(sideA), isUnavail(sideB)], link.label).toEqual([false, false]);
      if (isUnavail(sideA) || isUnavail(sideB)) continue;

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
    expect(seen.size).toBe(77);

    // 1. 亚美尼亚 1802 穿甲与攻城器 ca&2 抗穿甲单发伤害核验
    const arm1802 = resolve(ctx, core.unitById, { uid: 1802, civ: 'Armenians', age: 4, techs: 'f', team: [] }, 1);
    const fra569 = resolve(ctx, core.unitById, { uid: 569, civ: 'Franks', age: 4, techs: 'f', team: [] }, 1);
    const cel548 = resolve(ctx, core.unitById, { uid: 548, civ: 'Celts', age: 4, techs: 'f', team: [] }, 1);
    const cel542 = resolve(ctx, core.unitById, { uid: 542, civ: 'Celts', age: 4, techs: 'f', team: [] }, 1);
    if (!isUnavail(arm1802) && !isUnavail(fra569) && !isUnavail(cel548) && !isUnavail(cel542)) {
      expect(damagePerHit(arm1802.F, fra569.F)).toBe(8);
      expect(damagePerHit(arm1802.F, cel548.F)).toBe(1);
      expect(damagePerHit(arm1802.F, cel542.F)).toBe(1);
    }

    // 2. 埃塞俄比亚 574 龙脉骑乘减伤 16 -> 13 核验
    const eth330With = resolve(ctx, core.unitById, { uid: 330, civ: 'Ethiopians', age: 4, techs: 'f', team: [] }, 1);
    const eth330No = resolve(ctx, core.unitById, { uid: 330, civ: 'Ethiopians', age: 4, techs: [39, 67, 68, 75, 81, 82], team: [] }, 1);
    if (!isUnavail(fra569) && !isUnavail(eth330With) && !isUnavail(eth330No)) {
      expect(damagePerHit(fra569.F, eth330No.F)).toBe(16);
      expect(damagePerHit(fra569.F, eth330With.F)).toBe(13);
    }

    // 3. 罗马 542 team=[] 与旧链 team=[15] 幂等全等，且 minRange=2 反事实单挑跌至 11/26
    const rom542Auto = resolve(ctx, core.unitById, { uid: 542, civ: 'Romans', age: 4, techs: 'f', team: [] }, 1);
    const rom542Legacy = resolve(ctx, core.unitById, { uid: 542, civ: 'Romans', age: 4, techs: 'f', team: [15] }, 1);
    const fra359 = resolve(ctx, core.unitById, { uid: 359, civ: 'Franks', age: 4, techs: 'f', team: [] }, 1);
    if (!isUnavail(rom542Auto) && !isUnavail(rom542Legacy) && !isUnavail(fra359)) {
      expect(rom542Auto.S.minr).toBe(1);
      expect(rom542Legacy.S).toEqual(rom542Auto.S);
      const fAuto = groupFight(rom542Auto.F, 26, fra359.F, 50);
      const fMinr2 = groupFight({ ...rom542Auto.F, contact: { ...rom542Auto.F.contact!, minRange: 2 } }, 26, fra359.F, 50);
      expect(fAuto.status === 'win' && fAuto.aAlive).toBe(15);
      expect(fMinr2.status === 'win' && fMinr2.aAlive).toBe(11);
    }
  });
});
