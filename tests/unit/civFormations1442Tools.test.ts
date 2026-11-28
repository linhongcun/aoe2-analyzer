import { describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { ARMY_RES, evaluateArmyCost } from '../../src/domain/armyCost';
import { calculateProduction, decodeProduction } from '../../src/domain/production';
import { calculateSiege, decodeSiege } from '../../src/domain/siege';
import { decodeArmyCost } from '../../src/features/production/armyCostCodec';

type TargetCiv = 'Bengalis' | 'Burmese' | 'Dravidians' | 'Gurjaras';
const TARGET_CIVS: readonly TargetCiv[] = ['Bengalis', 'Burmese', 'Dravidians', 'Gurjaras'];

const byCiv = (civ: string) => civFormationContent.find((entry) => entry.civ === civ)!;
const route = (civ: string, id: string) => byCiv(civ).routes.find((entry) => entry.id === id)!;

function uniqueLink(civ: TargetCiv, routeId: string, prefix: string, hint: string) {
  const hits = (route(civ, routeId).evidence.links ?? []).filter((l) => l.label.startsWith(prefix) && l.label.includes(hint));
  expect(hits, `${civ}/${routeId} [${prefix}] ${hint}`).toHaveLength(1);
  return hits[0]!;
}

// [civ, routeId, hint, total, [F,W,G,S], has182, has47, has315, zeroCastle]
type ProdCase = readonly [TargetCiv, string, string, number, readonly [number, number, number, number], boolean, boolean, boolean, boolean];
const PROD_CASES: readonly ProdCase[] = [
  ['Bengalis', 'bengalis-light-cav-ratha', '68 名村民', 68, [29, 18, 21, 0], true, false, true, false],
  ['Bengalis', 'bengalis-light-cav-ratha', '51 名村民', 51, [22, 13, 16, 0], true, false, false, true],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '102 名村民', 102, [51, 0, 51, 0], true, false, true, false],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '76 名村民', 76, [38, 0, 38, 0], true, false, false, true],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '90 名村民', 90, [46, 17, 27, 0], true, false, true, false],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '68 名村民', 68, [34, 13, 21, 0], true, false, false, true],
  ['Burmese', 'burmese-elephant-skirmisher', '90 名村民', 90, [46, 17, 27, 0], true, false, true, false],
  ['Burmese', 'burmese-elephant-skirmisher', '68 名村民', 68, [34, 13, 21, 0], true, false, false, true],
  ['Burmese', 'burmese-elephant-skirmisher', '94 名村民', 94, [34, 15, 45, 0], true, false, true, false],
  ['Burmese', 'burmese-elephant-skirmisher', '104 名村民', 104, [34, 22, 48, 0], true, false, true, false],
  ['Burmese', 'burmese-champion-skirmisher', '67 名村民', 67, [38, 17, 12, 0], true, false, true, false],
  ['Burmese', 'burmese-champion-skirmisher', '50 名村民', 50, [28, 13, 9, 0], true, false, false, true],
  ['Burmese', 'burmese-champion-skirmisher', '85 名村民', 85, [38, 25, 22, 0], true, true, true, false],
  ['Dravidians', 'dravidians-champion-skirmisher', '69 名村民', 69, [38, 17, 14, 0], false, false, true, false],
  ['Dravidians', 'dravidians-champion-skirmisher', '51 名村民', 51, [28, 13, 10, 0], false, false, false, true],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '74 名村民', 74, [35, 12, 27, 0], false, false, true, false],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '55 名村民', 55, [26, 9, 20, 0], false, false, false, true],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '83 名村民', 83, [43, 0, 40, 0], false, false, true, false],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '67 名村民', 67, [38, 0, 29, 0], true, false, true, false],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '51 名村民', 51, [29, 0, 22, 0], true, false, false, false],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '60 名村民', 60, [38, 0, 22, 0], true, false, false, true],
  ['Gurjaras', 'gurjaras-camel-chakram', '80 名村民', 80, [36, 0, 44, 0], true, false, true, false],
  ['Gurjaras', 'gurjaras-camel-chakram', '60 名村民', 60, [27, 0, 33, 0], true, false, false, false],
  ['Gurjaras', 'gurjaras-camel-chakram', '61 名村民', 61, [27, 0, 34, 0], true, true, false, true],
  ['Gurjaras', 'gurjaras-camel-chakram', '41 名村民', 41, [30, 0, 11, 0], true, true, false, true],
  ['Gurjaras', 'gurjaras-camel-chakram', '73 名村民', 73, [27, 0, 46, 0], true, true, true, false],
  ['Gurjaras', 'gurjaras-camel-chakram', '44 名村民', 44, [30, 0, 14, 0], true, true, true, false],
];

// [civ, routeId, hint, [F,W,G,S], sum, zeroCastle]
type ArmyCase = readonly [TargetCiv, string, string, readonly [number, number, number, number], number, boolean];
const ARMY_CASES: readonly ArmyCase[] = [
  ['Bengalis', 'bengalis-light-cav-ratha', '7765', [4045, 1475, 2245, 0], 7765, false],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '9165', [5095, 675, 3395, 0], 9165, false],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '8515', [5095, 300, 3120, 0], 8515, true],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '8125', [4195, 905, 3025, 0], 8125, false],
  ['Burmese', 'burmese-elephant-skirmisher', '7975', [4495, 830, 2650, 0], 7975, false],
  ['Burmese', 'burmese-elephant-skirmisher', '9215', [5095, 1950, 2170, 0], 9215, false],
  ['Burmese', 'burmese-elephant-skirmisher', '8865', [5095, 600, 3170, 0], 8865, false],
  ['Burmese', 'burmese-champion-skirmisher', '6230', [3570, 530, 2130, 0], 6230, true],
  ['Burmese', 'burmese-champion-skirmisher', '7330', [4070, 1130, 2130, 0], 7330, true],
  ['Dravidians', 'dravidians-champion-skirmisher', '7777.5', [4257.5, 780, 2740, 0], 7777.5, false],
  ['Dravidians', 'dravidians-champion-skirmisher', '9127.5', [5157.5, 780, 3190, 0], 9127.5, false],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '9140', [5262.5, 550, 3327.5, 0], 9140, false],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '8640', [4962.5, 550, 3127.5, 0], 8640, false],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '9467.5', [5607.5, 550, 3310, 0], 9467.5, false],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '10015', [5720, 550, 3745, 0], 10015, false],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '7565', [4420, 550, 2595, 0], 7565, true],
  ['Gurjaras', 'gurjaras-camel-chakram', '7725', [4720, 0, 3005, 0], 7725, false],
  ['Gurjaras', 'gurjaras-camel-chakram', '3575', [2295, 0, 1280, 0], 3575, true],
  ['Gurjaras', 'gurjaras-camel-chakram', '4190', [2620, 0, 1570, 0], 4190, true],
  ['Gurjaras', 'gurjaras-camel-chakram', '6025', [3595, 0, 2430, 0], 6025, false],
  ['Gurjaras', 'gurjaras-camel-chakram', '5140', [3120, 0, 2020, 0], 5140, false],
];

// [civ, routeId, hint, unit, damage, hits, gameSec, realStr]
type SiegeCase = readonly [TargetCiv, string, string, number, number, number, number, string];
const SIEGE_CASES: readonly SiegeCase[] = [
  ['Bengalis', 'bengalis-light-cav-ratha', '攻城战象 4 头', 1746, 118, 11, 25, '14.7'],
  ['Burmese', 'burmese-elephant-skirmisher', '手推炮 4 台', 36, 224, 6, 32.5, '19.1'],
  ['Burmese', 'burmese-champion-skirmisher', '手推炮 4 台', 36, 224, 6, 32.5, '19.1'],
  ['Dravidians', 'dravidians-champion-skirmisher', '手推炮 4 台', 36, 224, 6, 32.5, '19.1'],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '攻城战象 4 头', 1746, 97, 13, 36, '21.2'],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '手推炮 4 台', 36, 224, 6, 32.5, '19.1'],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '攻城战象 4 头', 1746, 138.853, 9, 24, '14.1'],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '手推炮 4 台', 36, 224, 6, 32.5, '19.1'],
];

describe('Issue 1442 南亚与东南亚四国持续生产、研究账本与攻城工具回归', () => {
  it('全部 27 条持续生产、21 条研究账本、8 条攻城链接与反事实 invalid 边界全通过', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const totalLinks = TARGET_CIVS.reduce((sum, c) => sum + byCiv(c).routes.reduce((s, r) => s + (r.evidence.links?.length ?? 0), 0), 0);
    expect(totalLinks).toBe(170);

    // 1. 持续生产 (27)
    expect(PROD_CASES).toHaveLength(27);
    const seenProd = new Set<string>();
    for (const [civ, routeId, hint, expectedTotal, expectedRes, has182, has47, has315, zeroCastle] of PROD_CASES) {
      const link = uniqueLink(civ, routeId, '持续生产 ·', hint);
      seenProd.add(`${routeId}|${link.label}`);
      const [hashPath, query = ''] = new URL(link.href).hash.split('?');
      expect(hashPath, link.label).toBe('#/production');
      const dec = decodeProduction(`?${query}`);
      expect(dec.errors, link.label).toEqual([]);
      expect(dec.config.civ, link.label).toBe(civ);
      expect(dec.config.techs.includes(182), `${link.label} tech 182`).toBe(has182);
      expect(dec.config.techs.includes(47), `${link.label} tech 47`).toBe(has47);
      expect(dec.config.techs.includes(315), `${link.label} tech 315`).toBe(has315);
      for (const excluded of [373, 278, 279]) expect(dec.config.techs, `${link.label} excludes ${excluded}`).not.toContain(excluded);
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
      if (civ === 'Dravidians') {
        expect(
          res.warnings.some((w) => w.includes('渔夫和捕鱼船的携带资源量 +15：该文明经济机制未计入')),
          link.label,
        ).toBe(true);
      }
      if (civ === 'Gurjaras' && routeId === 'gurjaras-hussar-elephant-archer') {
        expect(res.lines.find((l) => l.unit.id === 875)?.seconds).toBeCloseTo(has315 ? 19.25 : 25.6, 2);
      }
      if (civ === 'Gurjaras' && routeId === 'gurjaras-camel-chakram' && res.lines.some((l) => l.unit.id === 330)) {
        expect(res.lines.find((l) => l.unit.id === 330)?.seconds).toBeCloseTo(has315 ? 13.23 : 17.6, 2);
      }
    }
    expect(seenProd.size).toBe(27);

    // 2. 研究账本 (21)
    expect(ARMY_CASES).toHaveLength(21);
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
      for (const excluded of ['t:315', 't:45', 't:46', 't:439', 't:101', 't:102', 't:103']) {
        expect(dec.config!.targets, `${link.label} excludes ${excluded}`).not.toContain(excluded);
      }
      if (zeroCastle) {
        for (const t of dec.config!.targets) expect(core.techById[Number(t.slice(2))]?.b, `${link.label} no castle ${t}`).not.toBe(82);
      } else {
        expect(link.label, `${link.label} with castle tech must not say 无城堡/零城堡`).not.toMatch(/无城堡|零城堡/);
      }
      if (hint === '8865') expect(dec.config!.targets, 'Burmese Arambai includes t:436').toContain('t:436');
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
    expect(seenArmy.size).toBe(21);

    // 3. 反事实 invalid 核验（含 Issue 1499 大乘佛教 834 含村民合法对照）
    const benCfg = decodeArmyCost(`?${new URL(uniqueLink('Bengalis', 'bengalis-light-cav-ratha', '研究账本 ·', '7765').href).hash.split('?')[1]}`).config!;
    const benBad834 = evaluateArmyCost({ core, trees }, { ...benCfg, targets: [...benCfg.targets, 't:834'] });
    expect(benBad834.partial).toBe(true);
    expect(benBad834.ledger.find((e) => e.id === 834)?.status).toBe('invalid');
    const benOk834 = evaluateArmyCost({ core, trees }, { ...benCfg, rows: [...benCfg.rows, { unit: 83, qty: '1' }], targets: [...benCfg.targets, 't:834'] });
    expect(benOk834.partial).toBe(false);
    expect(benOk834.ledger.find((e) => e.id === 834)?.status).toBe('planned');

    const draMainCfg = decodeArmyCost(
      `?${new URL(uniqueLink('Dravidians', 'dravidians-champion-skirmisher', '研究账本 ·', '7777.5').href).hash.split('?')[1]}`,
    ).config!;
    const draBad831 = evaluateArmyCost({ core, trees }, { ...draMainCfg, targets: [...draMainCfg.targets, 't:831'] });
    expect(draBad831.partial).toBe(true);
    expect(draBad831.ledger.find((e) => e.id === 831)?.status).toBe('invalid');

    const gurHcCfg = decodeArmyCost(`?${new URL(uniqueLink('Gurjaras', 'gurjaras-camel-chakram', '研究账本 ·', '5140').href).hash.split('?')[1]}`).config!;
    const gurBad836 = evaluateArmyCost({ core, trees }, { ...gurHcCfg, targets: [...gurHcCfg.targets, 't:836'] });
    expect(gurBad836.partial).toBe(true);
    expect(gurBad836.ledger.find((e) => e.id === 836)?.status).toBe('invalid');

    // 4. 攻城拆建筑 (8)
    expect(SIEGE_CASES).toHaveLength(8);
    for (const [civ, routeId, hint, expectedUnit, expectedDmg, expectedHits, expectedGame, expectedReal] of SIEGE_CASES) {
      const link = uniqueLink(civ, routeId, '攻城拆防 ·', hint);
      const [hashPath, query = ''] = new URL(link.href).hash.split('?');
      expect(hashPath, link.label).toBe('#/siege');
      const dec = decodeSiege(`?${query}`, { units: core.units, buildings: core.buildings, techs: core.techs, trees });
      expect([dec.civ, dec.unit, dec.n, dec.bldg], link.label).toEqual([civ, expectedUnit, 4, 82]);
      const res = calculateSiege(core.unitById[dec.unit]!, core.buildingById[dec.bldg]!, dec.n, dec.civ, dec.armor, dec.techs, { techs: core.techs, trees });
      expect(res.verified, link.label).toBe(true);
      if (res.verified) {
        expect(res.damage, link.label).toBeCloseTo(expectedDmg, 3);
        expect(res.hits, link.label).toBe(expectedHits);
        expect(res.gameSeconds, link.label).toBeCloseTo(expectedGame, 1);
        expect(res.realSeconds.toFixed(1), link.label).toBe(expectedReal);
      }
    }
  });
});
