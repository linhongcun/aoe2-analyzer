import { describe, expect, it } from 'vitest';
import dataSources from '../../data/sources/data_sources.json';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { contactFight } from '../../src/domain/contactFight';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { decodeMixedDuel, isMixedDuelLink, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { makeSimContext } from '../../src/domain/simulator';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

type TargetCiv = 'Armenians' | 'Celts' | 'Ethiopians' | 'Romans' | 'Slavs';
const byCiv = (civ: string) => civFormationContent.find((entry) => entry.civ === civ)!;
const route = (civ: string, id: string) => byCiv(civ).routes.find((entry) => entry.id === id)!;

function uniqueMixLink(civ: TargetCiv, routeId: string, hint: string) {
  const hits = (route(civ, routeId).evidence.links ?? []).filter((l) => l.label.startsWith('混编 ·') && l.label.includes(hint));
  expect(hits, `${civ}/${routeId} ${hint}`).toHaveLength(1);
  return hits[0]!;
}

// [civ, routeId, hint, winner, aAlive, bAlive, zeroCastle]
type MixCase = readonly [TargetCiv, string, string, 'a' | 'b', readonly number[], readonly number[], boolean];

const MIX_CASES: readonly MixCase[] = [
  // Armenians (11)
  ['Armenians', 'armenians-composite-bowman-infantry', '28 名冠军剑士 与 25 名精锐复合弓箭手 对不列颠', 'a', [17, 25], [0, 0], false],
  ['Armenians', 'armenians-composite-bowman-infantry', '28 名冠军剑士 与 25 名精锐复合弓箭手 对法兰克', 'a', [22, 25], [0, 0], false],
  ['Armenians', 'armenians-composite-bowman-infantry', '28 名冠军剑士 与 25 名精锐复合弓箭手 对马扎尔', 'a', [6, 25], [0, 0], false],
  ['Armenians', 'armenians-composite-bowman-infantry', '33 名长戟兵 与 25 名精锐复合弓箭手 对不列颠', 'a', [0, 19], [0, 0], false],
  ['Armenians', 'armenians-composite-bowman-infantry', '33 名长戟兵 与 25 名精锐复合弓箭手 对法兰克', 'a', [22, 25], [0, 0], false],
  ['Armenians', 'armenians-composite-bowman-infantry', '33 名长戟兵 与 25 名精锐复合弓箭手 对马扎尔', 'b', [0, 0], [3, 28], false],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '补城含 921 的 28 名冠军剑士 与 34 名精锐掷矛手 对不列颠', 'a', [11, 34], [0, 0], false],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '补城含 921 的 28 名冠军剑士 与 34 名精锐掷矛手 对法兰克', 'a', [8, 34], [0, 0], false],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '补城含 921 的 28 名冠军剑士 与 34 名精锐掷矛手 对马扎尔', 'b', [0, 0], [9, 28], false],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '纯无城去 921 的 28 名冠军剑士 与 34 名精锐掷矛手 对不列颠', 'a', [4, 34], [0, 0], true],
  ['Armenians', 'armenians-fereters-champion-skirmisher', '纯无城去 921 的 28 名冠军剑士 与 34 名精锐掷矛手 对法兰克', 'a', [2, 34], [0, 0], true],

  // Celts (10)
  ['Celts', 'celts-halberdier-siege-deathball', '28 名冠军剑士 与 13 台凯尔特狂暴重型弩炮 对不列颠', 'a', [0, 5], [0, 0], false],
  ['Celts', 'celts-halberdier-siege-deathball', '28 名冠军剑士 与 13 台凯尔特狂暴重型弩炮 对法兰克', 'a', [7, 13], [0, 0], false],
  ['Celts', 'celts-halberdier-siege-deathball', '28 名冠军剑士 与 13 台凯尔特狂暴重型弩炮 对马扎尔', 'b', [0, 0], [8, 28], false],
  ['Celts', 'celts-halberdier-siege-deathball', '33 名长戟兵 与 13 台凯尔特狂暴重型弩炮 对不列颠', 'b', [0, 0], [14, 28], false],
  ['Celts', 'celts-halberdier-siege-deathball', '33 名长戟兵 与 13 台凯尔特狂暴重型弩炮 对法兰克', 'a', [8, 13], [0, 0], false],
  ['Celts', 'celts-woad-raider-skirmisher', '22 名精锐靛蓝突袭者 与 32 名精锐掷矛手 对不列颠', 'a', [0, 15], [0, 0], false],
  ['Celts', 'celts-woad-raider-skirmisher', '22 名精锐靛蓝突袭者 与 32 名精锐掷矛手 对法兰克', 'a', [2, 32], [0, 0], false],
  ['Celts', 'celts-woad-raider-skirmisher', '22 名精锐靛蓝突袭者 与 32 名精锐掷矛手 对马扎尔', 'b', [0, 0], [12, 28], false],
  ['Celts', 'celts-woad-raider-skirmisher', '纯无城 28 名冠军剑士 与 34 名精锐掷矛手 对不列颠', 'a', [0, 34], [0, 0], true],
  ['Celts', 'celts-woad-raider-skirmisher', '纯无城 28 名冠军剑士 与 34 名精锐掷矛手 对法兰克', 'a', [2, 34], [0, 0], true],

  // Ethiopians (10)
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '纯无城 33 名长戟兵 与 28 名劲弩手 对不列颠', 'a', [0, 28], [0, 0], true],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '纯无城 33 名长戟兵 与 28 名劲弩手 对法兰克', 'a', [19, 28], [0, 0], true],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '纯无城 33 名长戟兵 与 28 名劲弩手 对马扎尔', 'b', [0, 0], [7, 28], true],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '17 名龙脉重装骆驼兵 与 29 名劲弩手 对不列颠', 'a', [1, 29], [0, 0], false],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '17 名龙脉重装骆驼兵 与 29 名劲弩手 对法兰克', 'a', [9, 29], [0, 0], false],
  ['Ethiopians', 'ethiopians-arbalester-halberdier-bbc', '17 名龙脉重装骆驼兵 与 29 名劲弩手 对马扎尔', 'b', [0, 0], [7, 28], false],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '25 名龙脉精锐弯刀勇士 与 28 名劲弩手 对不列颠', 'a', [5, 28], [0, 0], false],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '25 名龙脉精锐弯刀勇士 与 28 名劲弩手 对法兰克', 'a', [14, 28], [0, 0], false],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '25 名龙脉精锐弯刀勇士 与 28 名劲弩手 对马扎尔', 'b', [0, 0], [8, 28], false],
  ['Ethiopians', 'ethiopians-siege-onager-skirmisher', '33 名长戟兵 与 7 台扭绞机重型投石车（显式含 575）对不列颠', 'b', [0, 0], [24, 28], false],

  // Romans (13)
  ['Romans', 'romans-halberdier-heavy-scorpion', '11 名精锐百夫长 与 20 台折价重型弩炮 对不列颠', 'a', [2, 20], [0, 0], false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '11 名精锐百夫长 与 20 台折价重型弩炮 对法兰克', 'a', [4, 20], [0, 0], false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '11 名精锐百夫长 与 20 台折价重型弩炮 对马扎尔', 'a', [0, 8], [0, 0], false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '33 名双倍甲长戟兵 与 18 台折价重型弩炮 对不列颠', 'a', [0, 5], [0, 0], false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '33 名双倍甲长戟兵 与 18 台折价重型弩炮 对法兰克', 'a', [18, 18], [0, 0], false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '33 名双倍甲长戟兵 与 18 台折价重型弩炮 对马扎尔', 'b', [0, 0], [8, 28], false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '28 名罗马军 与 18 台折价重型弩炮 对不列颠', 'a', [9, 18], [0, 0], false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '28 名罗马军 与 18 台折价重型弩炮 对法兰克', 'a', [17, 18], [0, 0], false],
  ['Romans', 'romans-halberdier-heavy-scorpion', '28 名罗马军 与 18 台折价重型弩炮 对马扎尔', 'b', [0, 0], [3, 28], false],
  ['Romans', 'romans-legionary-centurion-push', '纯无城 28 名罗马军 与 34 名精锐掷矛手 对不列颠', 'a', [2, 34], [0, 0], true],
  ['Romans', 'romans-legionary-centurion-push', '纯无城 28 名罗马军 与 34 名精锐掷矛手 对法兰克', 'a', [5, 34], [0, 0], true],
  ['Romans', 'romans-legionary-centurion-push', '28 名罗马军 与 12 名精锐百夫长 对不列颠', 'b', [0, 0], [6, 28], false],
  ['Romans', 'romans-legionary-centurion-push', '28 名罗马军 与 12 名精锐百夫长 对法兰克', 'b', [0, 0], [0, 8], false],

  // Slavs (10)
  ['Slavs', 'slavs-boyar-heavy-scorpion', '16 名精锐贵族铁骑 与 32 名精锐掷矛手 对不列颠', 'a', [0, 30], [0, 0], false],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '16 名精锐贵族铁骑 与 32 名精锐掷矛手 对法兰克', 'a', [3, 32], [0, 0], false],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '16 名精锐贵族铁骑 与 32 名精锐掷矛手 对马扎尔', 'b', [0, 0], [9, 28], false],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '15 名精锐贵族铁骑 与 16 台折价重型弩炮 对不列颠', 'a', [0, 8], [0, 0], false],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '15 名精锐贵族铁骑 与 16 台折价重型弩炮 对法兰克', 'a', [4, 16], [0, 0], false],
  ['Slavs', 'slavs-boyar-heavy-scorpion', '15 名精锐贵族铁骑 与 16 台折价重型弩炮 对马扎尔', 'b', [0, 0], [5, 28], false],
  ['Slavs', 'slavs-druzhina-infantry-hussar-siege', '28 名皇家卫队冠军剑士 与 16 台折价重型弩炮（显式含 513）对不列颠', 'a', [0, 8], [0, 0], false],
  ['Slavs', 'slavs-druzhina-infantry-hussar-siege', '28 名皇家卫队冠军剑士 与 16 台折价重型弩炮（显式含 513）对法兰克', 'a', [8, 16], [0, 0], false],
  ['Slavs', 'slavs-druzhina-infantry-hussar-siege', '28 名皇家卫队冠军剑士 与 16 台折价重型弩炮（显式含 513）对马扎尔', 'b', [0, 0], [8, 28], false],
  ['Slavs', 'slavs-druzhina-infantry-hussar-siege', '33 名皇家卫队长戟兵 与 16 台折价重型弩炮（显式含 513）对法兰克', 'a', [10, 16], [0, 0], false],
];

describe('Issue 1443 步兵与攻城阵地五国真混编（m=mix）领域回归与罗马 minr=2 双胜负翻转', () => {
  it('全部 54 条真混编链接解码、零城堡隔离、显式 575/513 胶囊与罗马双翻转反事实 100% 一致', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const ctx = makeSimContext(core.techs, trees);
    const currentDataVer = mixedDataVersion(dataSources);

    expect(MIX_CASES).toHaveLength(54);
    const seen = new Set<string>();
    for (const [civ, routeId, hint, winnerExpected, aAliveExpected, bAliveExpected, zeroCastle] of MIX_CASES) {
      const link = uniqueMixLink(civ, routeId, hint);
      seen.add(`${routeId}|${link.label}`);
      const params = new URLSearchParams(new URL(link.href).hash.split('?')[1] ?? '');
      expect(isMixedDuelLink(params), link.label).toBe(true);
      const dec = decodeMixedDuel(params);
      expect([dec.errors, dec.input.data, dec.input.a.civ], link.label).toEqual([[], currentDataVer, civ]);

      if (civ === 'Romans') expect(dec.input.a.team, `${link.label} canonical empty team`).toEqual([]);
      if (zeroCastle) {
        for (const tid of dec.input.a.techs) {
          expect(core.techById[Number(tid)]?.b, `${link.label} zero castle excludes ${tid}`).not.toBe(82);
        }
      } else {
        expect(link.label, `${link.label} with castle tech must not say 无城堡/零城堡`).not.toMatch(/无城堡|零城堡/);
      }
      if (hint.includes('显式含 575')) {
        expect(dec.input.a.techs, link.label).toContain('575');
        const pills588 = detectUnitUnmodeled({
          unit: core.unitById[588]!,
          civ: 'Ethiopians',
          age: 4,
          selectedTechs: dec.input.a.techs.map((id) => core.techById[Number(id)]!).filter(Boolean),
        }).map((m) => m.pill);
        expect(pills588, link.label).toEqual(['固有溅射伤害', '践踏 / 溅射伤害 · 扭绞机']);
      }
      if (hint.includes('显式含 513')) {
        expect(dec.input.a.techs, link.label).toContain('513');
        const uid = Number(dec.input.a.rows[0]!.uid);
        const pillsInf = detectUnitUnmodeled({
          unit: core.unitById[uid]!,
          civ: 'Slavs',
          age: 4,
          selectedTechs: dec.input.a.techs.map((id) => core.techById[Number(id)]!).filter(Boolean),
        }).map((m) => m.pill);
        expect(pillsInf, link.label).toEqual(['践踏 / 溅射伤害 · 皇家卫队']);
      }

      const sideA = resolveMixedSide(ctx, core, dec.input.a, 'a');
      const sideB = resolveMixedSide(ctx, core, dec.input.b, 'b');
      expect([sideA.errors, sideB.errors], link.label).toEqual([[], []]);

      const fight = contactFight(sideA.army!, sideB.army!);
      expect(fight.status, link.label).toBe('win');
      if (fight.status !== 'win') continue;
      expect(fight.winner, link.label).toBe(winnerExpected);
      expect(
        fight.a.rows.map(({ alive }) => alive),
        `${link.label} aAlive`,
      ).toEqual([...aAliveExpected]);
      expect(
        fight.b.rows.map(({ alive }) => alive),
        `${link.label} bAlive`,
      ).toEqual([...bAliveExpected]);
    }
    expect(seen.size).toBe(54);

    // 罗马 team=[] === team=['15'] 幂等性 + contact.minRange=2 双胜负翻转反事实核验
    for (const [hint, expectedAutoAlive, expectedFlipB] of [
      ['33 名双倍甲长戟兵 与 18 台折价重型弩炮 对不列颠', [0, 5], [1, 28]],
      ['11 名精锐百夫长 与 20 台折价重型弩炮 对马扎尔', [0, 8], [1, 28]],
    ] as const) {
      const link = uniqueMixLink('Romans', 'romans-halberdier-heavy-scorpion', hint);
      const dec = decodeMixedDuel(new URLSearchParams(new URL(link.href).hash.split('?')[1] ?? ''));
      const sideA0 = resolveMixedSide(ctx, core, dec.input.a, 'a');
      const sideA15 = resolveMixedSide(ctx, core, { ...dec.input.a, team: ['15'] }, 'a');
      const sideB = resolveMixedSide(ctx, core, dec.input.b, 'b');
      const fight0 = contactFight(sideA0.army!, sideB.army!);
      const fight15 = contactFight(sideA15.army!, sideB.army!);
      expect(fight15, `${hint} legacy team=[15] idempotent`).toEqual(fight0);
      expect(fight0.status === 'win' && fight0.winner).toBe('a');
      if (fight0.status === 'win') expect(fight0.a.rows.map(({ alive }) => alive)).toEqual([...expectedAutoAlive]);

      const minr2Army = sideA0.army!.map((r) => (r.uid === 542 ? { ...r, fighter: { ...r.fighter, contact: { ...r.fighter.contact!, minRange: 2 } } } : r));
      const flipped = contactFight(minr2Army, sideB.army!);
      expect(flipped.status, `${hint} minr=2 win`).toBe('win');
      if (flipped.status === 'win') {
        expect(flipped.winner, `${hint} minr=2 flips to b`).toBe('b');
        expect(
          flipped.b.rows.map(({ alive }) => alive),
          `${hint} minr=2 bAlive`,
        ).toEqual([...expectedFlipB]);
      }
    }
  });
});
