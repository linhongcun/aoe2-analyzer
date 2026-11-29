import { describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { ARMY_RES, evaluateArmyCost } from '../../src/domain/armyCost';
import { calculateProduction, decodeProduction } from '../../src/domain/production';
import { calculateSiege, decodeSiege } from '../../src/domain/siege';
import { decodeArmyCost } from '../../src/features/production/armyCostCodec';

type TargetCiv = 'Italians' | 'Portuguese' | 'Vikings' | 'Danes' | 'Varangians';
const TARGET_CIVS: readonly TargetCiv[] = ['Italians', 'Portuguese', 'Vikings', 'Danes', 'Varangians'];

const byCiv = (civ: string) => civFormationContent.find((entry) => entry.civ === civ)!;
const route = (civ: string, id: string) => byCiv(civ).routes.find((entry) => entry.id === id)!;

function uniqueLink(civ: TargetCiv, routeId: string, prefix: string, hint: string) {
  const hits = (route(civ, routeId).evidence.links ?? []).filter((l) => l.label.startsWith(prefix) && l.label.includes(hint));
  expect(hits, `${civ}/${routeId} [${prefix}] ${hint}`).toHaveLength(1);
  return hits[0]!;
}

// [civ, routeId, hint, total, [F,W,G,S], has47, has315, zeroCastle]
type ProdCase = readonly [TargetCiv, string, string, number, readonly [number, number, number, number], boolean, boolean, boolean];
const PROD_CASES: readonly ProdCase[] = [
  // Italians (5)
  ['Italians', 'italians-genoese-hussar-bbc', '81 名村民', 81, [29, 23, 29, 0], true, true, false],
  ['Italians', 'italians-genoese-hussar-bbc', '65 名村民', 65, [22, 19, 24, 0], true, false, false],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '65 名村民', 65, [37, 7, 21, 0], true, true, false],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '53 名村民', 53, [28, 7, 18, 0], true, false, true],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '48 名村民', 48, [22, 8, 18, 0], false, false, true],
  // Portuguese (5)
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '74 名村民', 74, [17, 30, 27, 0], true, true, false],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '60 名村民', 60, [13, 24, 23, 0], true, false, true],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '77 名村民', 77, [27, 8, 42, 0], true, true, false],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '62 名村民', 62, [20, 8, 34, 0], true, false, true],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '92 名村民', 92, [16, 28, 48, 0], true, true, false],
  // Vikings (7)
  ['Vikings', 'vikings-berserk-skirmisher-siege', '69 名村民', 69, [41, 17, 11, 0], false, true, false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '52 名村民', 52, [31, 13, 8, 0], false, false, false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '50 名村民', 50, [28, 13, 9, 0], false, false, true],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '46 名村民', 46, [22, 13, 11, 0], false, false, true],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '60 名村民', 60, [17, 22, 21, 0], false, true, false],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '46 名村民', 46, [13, 17, 16, 0], false, false, true],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '69 名村民', 69, [26, 10, 33, 0], false, true, false],
  // Danes (6)
  ['Danes', 'danes-jomsviking-so-skirmisher', '96 名村民', 96, [44, 29, 23, 0], false, true, false],
  ['Danes', 'danes-jomsviking-so-skirmisher', '79 名村民', 79, [33, 25, 21, 0], false, false, false],
  ['Danes', 'danes-jomsviking-so-skirmisher', '69 名村民', 69, [20, 35, 14, 0], false, false, true],
  ['Danes', 'danes-hmc-jomsviking-ram', '77 名村民', 77, [35, 12, 30, 0], false, true, false],
  ['Danes', 'danes-hmc-jomsviking-ram', '57 名村民', 57, [26, 9, 22, 0], false, false, false],
  ['Danes', 'danes-hmc-jomsviking-ram', '48 名村民', 48, [13, 9, 26, 0], false, false, true],
  // Varangians (6)
  ['Varangians', 'varangians-jarl-hussar-siege', '63 名村民', 63, [46, 0, 17, 0], false, true, false],
  ['Varangians', 'varangians-jarl-hussar-siege', '48 名村民', 48, [35, 0, 13, 0], false, false, false],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '63 名村民', 63, [30, 17, 16, 0], false, true, false],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '47 名村民', 47, [22, 13, 12, 0], false, false, true],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '68 名村民', 68, [18, 11, 39, 0], false, true, false],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '50 名村民', 50, [13, 8, 29, 0], false, false, true],
];

// [civ, routeId, hint, [F,W,G,S], sum, zeroCastle]
type ArmyCase = readonly [TargetCiv, string, string, readonly [number, number, number, number], number, boolean];
const ARMY_CASES: readonly ArmyCase[] = [
  // Italians (4)
  ['Italians', 'italians-genoese-hussar-bbc', '8571.25', [4870, 475, 3226.25, 0], 8571.25, false],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '6215', [3720, 0, 2495, 0], 6215, false],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '5065', [3070, 0, 1995, 0], 5065, true],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '7996.25', [4595, 475, 2926.25, 0], 7996.25, true],
  // Portuguese (5)
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '9740', [5305, 1150, 3285, 0], 9740, false],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '8640', [4605, 1150, 2885, 0], 8640, true],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '6690', [3995, 600, 2095, 0], 6690, false],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '5590', [3295, 600, 1695, 0], 5590, true],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '7490', [4695, 600, 2195, 0], 7490, false],
  // Vikings (8)
  ['Vikings', 'vikings-berserk-skirmisher-siege', '7825', [4495, 530, 2800, 0], 7825, false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '7930', [4520, 530, 2880, 0], 7930, false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '6880', [3920, 530, 2430, 0], 6880, true],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '7500', [4170, 530, 2800, 0], 7500, false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '6450', [3570, 530, 2350, 0], 6450, true],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '8390', [4855, 300, 3235, 0], 8390, false],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '6190', [3605, 300, 2285, 0], 6190, true],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '9795', [5795, 300, 3700, 0], 9795, false],
  // Danes (5)
  ['Danes', 'danes-jomsviking-so-skirmisher', '13118.5', [6695, 2330, 4093.5, 0], 13118.5, false],
  ['Danes', 'danes-jomsviking-so-skirmisher', '10313.1', [6330, 1380, 2603.1, 0], 10313.1, true],
  ['Danes', 'danes-hmc-jomsviking-ram', '9598.5', [5545, 550, 3503.5, 0], 9598.5, false],
  ['Danes', 'danes-hmc-jomsviking-ram', '8944', [5520, 550, 2874, 0], 8944, true],
  ['Danes', 'danes-hmc-jomsviking-ram', '8643.1', [5180, 550, 2913.1, 0], 8643.1, true],
  // Varangians (6)
  ['Varangians', 'varangians-jarl-hussar-siege', '5340', [3170, 0, 2170, 0], 5340, false],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '7475', [4095, 530, 2850, 0], 7475, false],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '6600', [3620, 530, 2450, 0], 6600, true],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '9665', [5695, 300, 3670, 0], 9665, false],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '8790', [5220, 300, 3270, 0], 8790, true],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '7075', [3895, 530, 2650, 0], 7075, false],
];

// [civ, routeId, hint, unit, damage, hits, gameSec, realStr]
type SiegeCase = readonly [TargetCiv, string, string, number, number, number, number, string];
const SIEGE_CASES: readonly SiegeCase[] = [
  ['Italians', 'italians-genoese-hussar-bbc', '意大利折价手推炮 4 台', 36, 224, 6, 32.5, '19.1'],
  ['Italians', 'italians-genoese-hussar-bbc', '意大利巨型投石机 4 台', 331, 432, 3, 20, '11.8'],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '意大利折价手推炮 4 台', 36, 224, 6, 32.5, '19.1'],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '葡萄牙手推炮 4 台', 36, 224, 6, 32.5, '19.1'],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '葡萄牙巨型投石机 4 台', 331, 482, 3, 20, '11.8'],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '葡萄牙手推炮 4 台', 36, 224, 6, 32.5, '19.1'],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '维京重型冲车 4 台', 548, 232, 6, 25, '14.7'],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '维京巨型投石机 4 台', 331, 482, 3, 20, '11.8'],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '维京重型冲车 4 台', 548, 232, 6, 25, '14.7'],
  ['Danes', 'danes-jomsviking-so-skirmisher', '丹麦北方人之怒重型冲车 4 台', 548, 328, 4, 15, '8.8'],
  ['Danes', 'danes-jomsviking-so-skirmisher', '丹麦纯无城重型冲车 4 台', 548, 232, 6, 25, '14.7'],
  ['Danes', 'danes-jomsviking-so-skirmisher', '丹麦北方人之怒巨型投石机 4 台', 331, 602, 2, 10, '5.9'],
  ['Danes', 'danes-hmc-jomsviking-ram', '丹麦北方人之怒重型冲车 4 台', 548, 328, 4, 15, '8.8'],
  ['Danes', 'danes-hmc-jomsviking-ram', '丹麦纯无城重型冲车 4 台', 548, 232, 6, 25, '14.7'],
  ['Varangians', 'varangians-jarl-hussar-siege', '瓦兰吉重型冲车 4 台', 548, 232, 6, 25, '14.7'],
  ['Varangians', 'varangians-jarl-hussar-siege', '瓦兰吉巨型投石机 4 台', 331, 482, 3, 20, '11.8'],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '瓦兰吉重型冲车 4 台', 548, 232, 6, 25, '14.7'],
];

describe('Issue 1444 地中海火药与北欧五国持续生产、研究账本与攻城工具回归', () => {
  it('全部 29 条持续生产、28 条研究账本、17 条攻城链接与 6 项反事实 invalid 边界全通过', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const totalLinks = TARGET_CIVS.reduce((sum, c) => sum + byCiv(c).routes.reduce((s, r) => s + (r.evidence.links?.length ?? 0), 0), 0);
    expect(totalLinks).toBe(261);

    // 1. 持续生产 (29)
    expect(PROD_CASES).toHaveLength(29);
    const seenProd = new Set<string>();
    for (const [civ, routeId, hint, expectedTotal, expectedRes, has47, has315, zeroCastle] of PROD_CASES) {
      const link = uniqueLink(civ, routeId, '持续生产 ·', hint);
      seenProd.add(`${routeId}|${link.label}`);
      const [hashPath, query = ''] = new URL(link.href).hash.split('?');
      expect(hashPath, link.label).toBe('#/production');
      const dec = decodeProduction(`?${query}`);
      expect(dec.errors, link.label).toEqual([]);
      expect(dec.config.civ, link.label).toBe(civ);
      expect(dec.config.techs.includes(47), `${link.label} tech 47`).toBe(has47);
      expect(dec.config.techs.includes(315), `${link.label} tech 315`).toBe(has315);
      for (const excluded of [373, 499, 1404, 278, 279, 455]) expect(dec.config.techs, `${link.label} excludes ${excluded}`).not.toContain(excluded);
      if (zeroCastle) {
        for (const tid of dec.config.techs) expect(core.techById[tid]?.b, `${link.label} no castle tech ${tid}`).not.toBe(82);
      } else {
        expect(link.label, `${link.label} with castle tech must not say 无城堡/零城堡`).not.toMatch(/无城堡|零城堡/);
      }
      const res = calculateProduction({ core, trees }, dec.config);
      expect(res.errors, link.label).toEqual([]);
      expect(res.total, link.label).toBe(expectedTotal);
      const byRes = Object.fromEntries(res.resources.map((r) => [r.key, r.rounded + 0]));
      expect([byRes.Food ?? 0, byRes.Wood ?? 0, byRes.Gold ?? 0, byRes.Stone ?? 0], link.label).toEqual([...expectedRes]);
      if (civ === 'Italians' && routeId === 'italians-genoese-hussar-bbc' && has315) {
        expect(res.lines.map((l) => Number(l.seconds.toFixed(2)))).toEqual([10.53, 22.56, 56]);
      }
      if (civ === 'Portuguese')
        expect(
          res.warnings.some((w) => w.includes('采浆果同时产木材')),
          link.label,
        ).toBe(true);
      if (civ === 'Danes')
        expect(
          res.warnings.some((w) => w.includes('+5%')),
          link.label,
        ).toBe(true);
    }
    expect(seenProd.size).toBe(29);

    // 2. 研究账本 (28)
    expect(ARMY_CASES).toHaveLength(28);
    const seenArmy = new Set<string>();
    for (const [civ, routeId, hint, [Food, Wood, Gold, Stone], expectedSum, zeroCastle] of ARMY_CASES) {
      const link = uniqueLink(civ, routeId, '研究账本 ·', hint);
      seenArmy.add(`${routeId}|${link.label}`);
      const [hashPath, query = ''] = new URL(link.href).hash.split('?');
      expect(hashPath, link.label).toBe('#/production');
      const dec = decodeArmyCost(`?${query}`);
      expect(dec.errors, link.label).toEqual([]);
      expect(dec.dataChanged, link.label).toBe(false);
      expect(dec.config, link.label).not.toBeNull();
      expect(dec.config!.civ, link.label).toBe(civ);
      for (const excluded of ['t:315', 't:45', 't:46', 't:439', 't:101', 't:102', 't:103', 't:1484', 't:1404', 't:499']) {
        expect(dec.config!.targets, `${link.label} excludes ${excluded}`).not.toContain(excluded);
      }
      if (zeroCastle) {
        for (const tid of dec.config!.targets) expect(core.techById[Number(tid.slice(2))]?.b, `${link.label} no castle ${tid}`).not.toBe(82);
      } else {
        expect(link.label, `${link.label} with castle tech must not say 无城堡/零城堡`).not.toMatch(/无城堡|零城堡/);
      }
      const ev = evaluateArmyCost({ core, trees }, dec.config!);
      expect(ev.blocked, link.label).toEqual([]);
      expect(ev.partial, link.label).toBe(false);
      const actual = {
        Food: ev.researchTotal.Food ?? 0,
        Wood: ev.researchTotal.Wood ?? 0,
        Gold: ev.researchTotal.Gold ?? 0,
        Stone: ev.researchTotal.Stone ?? 0,
      };
      expect(actual, link.label).toEqual({ Food, Wood, Gold, Stone });
      expect(
        ARMY_RES.reduce((acc, r) => acc + (actual[r] ?? 0), 0),
        link.label,
      ).toBe(expectedSum);
    }
    expect(seenArmy.size).toBe(28);

    // 3. 六项反事实 invalid 核验（意主路 +902/+499、葡主路 +1404、丹主路 +1484、瓦主路 +1474/+1473）
    const cfgOf = (civ: TargetCiv, routeId: string, hint: string) =>
      decodeArmyCost(`?${new URL(uniqueLink(civ, routeId, '研究账本 ·', hint).href).hash.split('?')[1]}`).config!;

    for (const [civ, routeId, hint, badTechId] of [
      ['Italians', 'italians-genoese-hussar-bbc', '8571.25', 902],
      ['Italians', 'italians-genoese-hussar-bbc', '8571.25', 499],
      ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '9740', 1404],
      ['Danes', 'danes-jomsviking-so-skirmisher', '13118.5', 1484],
      ['Varangians', 'varangians-jarl-hussar-siege', '5340', 1474],
      ['Varangians', 'varangians-jarl-hussar-siege', '5340', 1473],
    ] as const) {
      const base = cfgOf(civ, routeId, hint);
      const ev = evaluateArmyCost({ core, trees }, { ...base, targets: [...base.targets, `t:${badTechId}`] });
      expect(ev.partial, `${civ} +t:${badTechId} partial`).toBe(true);
      expect(ev.ledger.find((e) => e.id === badTechId)?.status, `${civ} +t:${badTechId} invalid`).toBe('invalid');
    }

    // 4. 攻城拆防 (17 条路由级链接 + 葡萄牙手推炮含 377 已核实与意大利无 377 反事实 verified=false)
    expect(SIEGE_CASES).toHaveLength(17);
    for (const [civ, routeId, hint, expectedUnit, expectedDmg, expectedHits, expectedGame, expectedReal] of SIEGE_CASES) {
      const link = uniqueLink(civ, routeId, '攻城拆防 ·', hint);
      const [hashPath, query = ''] = new URL(link.href).hash.split('?');
      expect(hashPath, link.label).toBe('#/siege');
      const dec = decodeSiege(`?${query}`, { units: core.units, buildings: core.buildings, techs: core.techs, trees });
      expect([dec.civ, dec.unit, dec.n, dec.bldg], link.label).toEqual([civ, expectedUnit, 4, 82]);
      if (expectedUnit === 36) expect(dec.techs, `${link.label} empty techs for BBC`).toEqual([]);
      const res = calculateSiege(core.unitById[dec.unit]!, core.buildingById[dec.bldg]!, dec.n, dec.civ, dec.armor, dec.techs, { techs: core.techs, trees });
      expect(res.verified, link.label).toBe(true);
      if (res.verified) {
        expect(res.damage, link.label).toBeCloseTo(expectedDmg, 3);
        expect(res.hits, link.label).toBe(expectedHits);
        expect(res.gameSeconds, link.label).toBeCloseTo(expectedGame, 1);
        expect(res.realSeconds.toFixed(1), link.label).toBe(expectedReal);
      }
    }
    const porBbcWith377 = calculateSiege(core.unitById[36]!, core.buildingById[82]!, 4, 'Portuguese', [], [377], { techs: core.techs, trees });
    expect(porBbcWith377).toMatchObject({ verified: true, damage: 264, hits: 5, gameSeconds: 26, targetHp: 4800 });
    const itaBbcWith377 = calculateSiege(core.unitById[36]!, core.buildingById[82]!, 4, 'Italians', [], [377], { techs: core.techs, trees });
    expect(itaBbcWith377.verified).toBe(false);
  });
});
