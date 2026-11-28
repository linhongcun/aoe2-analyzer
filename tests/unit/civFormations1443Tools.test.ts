import { describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { ARMY_RES, evaluateArmyCost } from '../../src/domain/armyCost';
import { calculateProduction, decodeProduction } from '../../src/domain/production';
import { calculateSiege, decodeSiege } from '../../src/domain/siege';
import { decodeArmyCost } from '../../src/features/production/armyCostCodec';

type TargetCiv = 'Armenians' | 'Celts' | 'Ethiopians' | 'Romans' | 'Slavs';
const TARGET_CIVS: readonly TargetCiv[] = ['Armenians', 'Celts', 'Ethiopians', 'Romans', 'Slavs'];

const byCiv = (civ: string) => civFormationContent.find((entry) => entry.civ === civ)!;
const route = (civ: string, id: string) => byCiv(civ).routes.find((entry) => entry.id === id)!;

function uniqueLink(civ: TargetCiv, routeId: string, prefix: string, hint: string) {
  const hits = (route(civ, routeId).evidence.links ?? []).filter((l) => l.label.startsWith(prefix) && l.label.includes(hint));
  expect(hits, `${civ}/${routeId} [${prefix}] ${hint}`).toHaveLength(1);
  return hits[0]!;
}

// [civ, routeId, hint, total, [F,W,G,S], has47, has315, has884, zeroCastle]
type ProdCase = readonly [TargetCiv, string, string, number, readonly [number, number, number, number], boolean, boolean, boolean, boolean];
const PROD_CASES: readonly ProdCase[] = [
  // Armenians (5)
  ['Armenians', 'armenians-composite-bowman-infantry', '73 名村民', 73, [17, 30, 26, 0], false, true, false, false],
  ['Armenians', 'armenians-composite-bowman-infantry', '55 名村民', 55, [13, 22, 20, 0], false, false, false, false],
  ['Armenians', 'armenians-composite-bowman-infantry', '81 名村民', 81, [26, 18, 37, 0], false, true, false, false],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '66 名村民', 66, [38, 17, 11, 0], false, true, false, false],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '50 名村民', 50, [28, 13, 9, 0], false, false, false, true],
  // Celts (7)
  ['Celts', 'celts-halberdier-siege-deathball', '61 名村民', 61, [17, 27, 17, 0], false, true, false, false],
  ['Celts', 'celts-halberdier-siege-deathball', '55 名村民', 55, [13, 25, 17, 0], false, false, false, true],
  ['Celts', 'celts-halberdier-siege-deathball', '67 名村民', 67, [17, 29, 21, 0], false, true, false, false],
  ['Celts', 'celts-halberdier-siege-deathball', '76 名村民', 76, [26, 17, 33, 0], false, true, false, false],
  ['Celts', 'celts-woad-raider-skirmisher', '82 名村民', 82, [50, 16, 16, 0], false, true, false, false],
  ['Celts', 'celts-woad-raider-skirmisher', '61 名村民', 61, [37, 12, 12, 0], false, false, false, false],
  ['Celts', 'celts-woad-raider-skirmisher', '49 名村民', 49, [28, 12, 9, 0], false, false, false, true],
  // Ethiopians (5)
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '77 名村民', 77, [17, 30, 30, 0], true, true, false, false],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '62 名村民', 62, [13, 24, 25, 0], true, false, false, true],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '78 名村民', 78, [26, 38, 14, 0], false, true, false, false],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '66 名村民', 66, [20, 32, 14, 0], false, false, false, true],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '94 名村民', 94, [29, 26, 39, 0], false, true, false, false],
  // Romans (9)
  ['Romans', 'romans-halberdier-heavy-scorpion', '54 名村民', 54, [17, 28, 9, 0], false, true, false, false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '47 名村民', 47, [13, 25, 9, 0], false, false, false, true],
  ['Romans', 'romans-halberdier-heavy-scorpion', '79 名村民', 79, [37, 16, 26, 0], false, true, true, false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '80 名村民', 80, [24, 16, 40, 0], false, true, true, false],
  ['Romans', 'romans-legionary-centurion-push', '109 名村民', 109, [60, 0, 49, 0], false, true, true, false],
  ['Romans', 'romans-legionary-centurion-push', '82 名村民', 82, [45, 0, 37, 0], false, false, true, false],
  ['Romans', 'romans-legionary-centurion-push', '73 名村民', 73, [40, 0, 33, 0], false, true, false, false],
  ['Romans', 'romans-legionary-centurion-push', '55 名村民', 55, [30, 0, 25, 0], false, false, false, false],
  ['Romans', 'romans-legionary-centurion-push', '56 名村民', 56, [30, 0, 26, 0], false, false, false, true],
  // Slavs (6)
  [
    'Slavs',
    'slavs-boyar-heavy-scorpion',
    '精锐贵族铁骑（城堡 2 座）＋折价重型弩炮（攻城武器厂 3 座）· 76 名村民',
    76,
    [19, 13, 44, 0],
    false,
    true,
    false,
    false,
  ],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '64 名村民', 64, [14, 13, 37, 0], false, false, false, false],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '采金村民仅 29 名', 76, [30, 17, 29, 0], false, true, false, false],
  ['Slavs', 'slavs-druzhina-infantry-hussar-siege', '69 名村民', 69, [36, 12, 21, 0], false, true, false, false],
  ['Slavs', 'slavs-druzhina-infantry-hussar-siege', '58 名村民', 58, [27, 12, 19, 0], false, false, false, true],
  ['Slavs', 'slavs-druzhina-infantry-hussar-siege', '73 名村民', 73, [36, 13, 24, 0], false, true, false, false],
];

// [civ, routeId, hint, [F,W,G,S], sum, zeroCastle]
type ArmyCase = readonly [TargetCiv, string, string, readonly [number, number, number, number], number, boolean];
const ARMY_CASES: readonly ArmyCase[] = [
  // Armenians (4)
  ['Armenians', 'armenians-composite-bowman-infantry', '7115', [3280, 900, 2935, 0], 7115, false],
  ['Armenians', 'armenians-composite-bowman-infantry', '8720', [4520, 900, 3300, 0], 8720, false],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '7980', [4520, 530, 2930, 0], 7980, false],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '7030', [3970, 530, 2530, 0], 7030, true],
  // Celts (5)
  ['Celts', 'celts-halberdier-siege-deathball', '9640', [5580, 600, 3460, 0], 9640, false],
  ['Celts', 'celts-halberdier-siege-deathball', '7915', [4130, 1650, 2135, 0], 7915, false],
  ['Celts', 'celts-halberdier-siege-deathball', '8570', [4820, 1650, 2100, 0], 8570, false],
  ['Celts', 'celts-woad-raider-skirmisher', '6425', [3420, 530, 2475, 0], 6425, false],
  ['Celts', 'celts-woad-raider-skirmisher', '6430', [3570, 530, 2330, 0], 6430, true],
  // Ethiopians (7)
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '10090', [5545, 1150, 3395, 0], 10090, false],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '8490', [4545, 1150, 2795, 0], 8490, true],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '10125', [5645, 1150, 3330, 0], 10125, false],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '13125', [7170, 1380, 4575, 0], 13125, false],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '11525', [6170, 1380, 3975, 0], 11525, true],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '13160', [7270, 1380, 4510, 0], 13160, false],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '14175', [8070, 1380, 4725, 0], 14175, false],
  // Romans (8)
  ['Romans', 'romans-halberdier-heavy-scorpion', '6965', [3105, 2050, 1810, 0], 6965, false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '10315', [5095, 2050, 3170, 0], 10315, false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '7370', [3695, 2050, 1625, 0], 7370, false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '8870', [4395, 2050, 2425, 0], 8870, false],
  ['Romans', 'romans-legionary-centurion-push', '8045', [4945, 0, 3100, 0], 8045, false],
  ['Romans', 'romans-legionary-centurion-push', '6545', [4245, 0, 2300, 0], 6545, false],
  ['Romans', 'romans-legionary-centurion-push', '5145', [3445, 0, 1700, 0], 5145, true],
  ['Romans', 'romans-legionary-centurion-push', '6645', [4145, 0, 2500, 0], 6645, false],
  // Slavs (5)
  ['Slavs', 'slavs-boyar-heavy-scorpion', '7715', [4295, 1650, 1770, 0], 7715, false],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '6775', [3795, 530, 2450, 0], 6775, false],
  ['Slavs', 'slavs-druzhina-infantry-hussar-siege', '13145', [8095, 600, 4450, 0], 13145, false],
  ['Slavs', 'slavs-druzhina-infantry-hussar-siege', '11745', [7195, 600, 3950, 0], 11745, true],
  ['Slavs', 'slavs-druzhina-infantry-hussar-siege', '11420', [6645, 1650, 3125, 0], 11420, false],
];

// [civ, routeId, hint, unit, damage, hits, gameSec, realStr]
type SiegeCase = readonly [TargetCiv, string, string, number, number, number, number, string];
const SIEGE_CASES: readonly SiegeCase[] = [
  ['Armenians', 'armenians-composite-bowman-infantry', '重型冲车 4 台', 548, 192, 7, 30, '17.6'],
  ['Armenians', 'armenians-composite-bowman-infantry', '巨型投石机 4 台', 331, 432, 3, 20, '11.8'],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '重型冲车 4 台', 548, 192, 7, 30, '17.6'],
  ['Celts', 'celts-halberdier-siege-deathball', '重型冲车 4 台', 548, 232, 6, 20, '11.8'],
  ['Celts', 'celts-halberdier-siege-deathball', '巨型投石机 4 台', 331, 482, 3, 20, '11.8'],
  ['Celts', 'celts-woad-raider-skirmisher', '重型冲车 4 台', 548, 232, 6, 20, '11.8'],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '手推炮 4 台', 36, 224, 6, 32.5, '19.1'],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '手推炮 4 台', 36, 224, 6, 32.5, '19.1'],
  ['Romans', 'romans-halberdier-heavy-scorpion', '重型冲车 4 台', 548, 232, 6, 25, '14.7'],
  ['Romans', 'romans-legionary-centurion-push', '重型冲车 4 台', 548, 232, 6, 25, '14.7'],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '重型冲车 4 台', 548, 232, 6, 25, '14.7'],
];

describe('Issue 1443 步兵与攻城阵地五国持续生产、研究账本与攻城工具回归', () => {
  it('全部 32 条持续生产、29 条研究账本、11 条攻城链接与 4 项反事实 invalid 边界全通过', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const totalLinks = TARGET_CIVS.reduce((sum, c) => sum + byCiv(c).routes.reduce((s, r) => s + (r.evidence.links?.length ?? 0), 0), 0);
    expect(totalLinks).toBe(203);

    // 1. 持续生产 (32)
    expect(PROD_CASES).toHaveLength(32);
    const seenProd = new Set<string>();
    for (const [civ, routeId, hint, expectedTotal, expectedRes, has47, has315, has884, zeroCastle] of PROD_CASES) {
      const link = uniqueLink(civ, routeId, '持续生产 ·', hint);
      seenProd.add(`${routeId}|${link.label}`);
      const [hashPath, query = ''] = new URL(link.href).hash.split('?');
      expect(hashPath, link.label).toBe('#/production');
      const dec = decodeProduction(`?${query}`);
      expect(dec.errors, link.label).toEqual([]);
      expect(dec.config.civ, link.label).toBe(civ);
      expect(dec.config.techs.includes(182), `${link.label} includes 182`).toBe(true);
      expect(dec.config.techs.includes(47), `${link.label} tech 47`).toBe(has47);
      expect(dec.config.techs.includes(315), `${link.label} tech 315`).toBe(has315);
      expect(dec.config.techs.includes(884), `${link.label} tech 884`).toBe(has884);
      for (const excluded of [373, 278, 279, 455]) expect(dec.config.techs, `${link.label} excludes ${excluded}`).not.toContain(excluded);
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
      if (civ === 'Romans' && routeId === 'romans-legionary-centurion-push' && res.lines.some((l) => l.unit.id === 1792)) {
        const expectedLeg = has315 && has884 ? 10.53 : !has315 && has884 ? 14.0 : has315 && !has884 ? 15.79 : 21.0;
        const expectedCent = has315 && has884 ? 12.03 : !has315 && has884 ? 16.0 : has315 && !has884 ? 18.05 : 24.0;
        expect(res.lines.find((l) => l.unit.id === 1793)?.seconds).toBeCloseTo(expectedLeg, 2);
        expect(res.lines.find((l) => l.unit.id === 1792)?.seconds).toBeCloseTo(expectedCent, 2);
      }
      if (civ === 'Celts' && routeId === 'celts-halberdier-siege-deathball' && res.lines.some((l) => l.unit.id === 588)) {
        expect(res.lines.find((l) => l.unit.id === 588)?.seconds).toBeCloseTo(38.33, 2);
      }
    }
    expect(seenProd.size).toBe(32);

    // 2. 研究账本 (29)
    expect(ARMY_CASES).toHaveLength(29);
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
      if (hint === '7115') expect(dec.config!.targets, 'Armenians main standard excludes t:921').not.toContain('t:921');
      if (hint === '8045') expect(dec.config!.targets, 'Romans alt includes legal t:884').toContain('t:884');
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
    expect(seenArmy.size).toBe(29);

    // 3. 四项反事实 invalid 核验（亚美尼亚纯 1802+921、凯尔特 482、罗马主路 359+542 加 884、斯拉夫 455）
    const armMainCfg = decodeArmyCost(
      `?${new URL(uniqueLink('Armenians', 'armenians-composite-bowman-infantry', '研究账本 ·', '7115').href).hash.split('?')[1]}`,
    ).config!;
    const armPure1802Bad921 = evaluateArmyCost(
      { core, trees },
      { ...armMainCfg, rows: [{ unit: 1802, qty: '1' }], targets: ['t:199', 't:200', 't:201', 't:211', 't:212', 't:219', 't:47', 't:93', 't:921'] },
    );
    expect(armPure1802Bad921.partial).toBe(true);
    expect(armPure1802Bad921.ledger.find((e) => e.id === 921)?.status).toBe('invalid');

    const celMainCfg = decodeArmyCost(
      `?${new URL(uniqueLink('Celts', 'celts-halberdier-siege-deathball', '研究账本 ·', '9640').href).hash.split('?')[1]}`,
    ).config!;
    const celBad482 = evaluateArmyCost({ core, trees }, { ...celMainCfg, targets: [...celMainCfg.targets, 't:482'] });
    expect(celBad482.partial).toBe(true);
    expect(celBad482.ledger.find((e) => e.id === 482)?.status).toBe('invalid');

    const romMainCfg = decodeArmyCost(
      `?${new URL(uniqueLink('Romans', 'romans-halberdier-heavy-scorpion', '研究账本 ·', '6965').href).hash.split('?')[1]}`,
    ).config!;
    const romBad884 = evaluateArmyCost({ core, trees }, { ...romMainCfg, targets: [...romMainCfg.targets, 't:884'] });
    expect(romBad884.partial).toBe(true);
    expect(romBad884.ledger.find((e) => e.id === 884)?.status).toBe('invalid');

    const slaMainCfg = decodeArmyCost(`?${new URL(uniqueLink('Slavs', 'slavs-boyar-heavy-scorpion', '研究账本 ·', '7715').href).hash.split('?')[1]}`).config!;
    const slaBad455 = evaluateArmyCost({ core, trees }, { ...slaMainCfg, targets: [...slaMainCfg.targets, 't:455'] });
    expect(slaBad455.partial).toBe(true);
    expect(slaBad455.ledger.find((e) => e.id === 455)?.status).toBe('invalid');

    // 4. 攻城拆建筑 (11 条路由级链接覆盖 7 组核验组合)
    expect(SIEGE_CASES).toHaveLength(11);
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
