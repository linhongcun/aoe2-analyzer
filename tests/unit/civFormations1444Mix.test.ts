import { describe, expect, it } from 'vitest';
import dataSources from '../../data/sources/data_sources.json';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { contactFight } from '../../src/domain/contactFight';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { decodeMixedDuel, isMixedDuelLink, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { makeSimContext } from '../../src/domain/simulator';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

type TargetCiv = 'Italians' | 'Portuguese' | 'Vikings' | 'Danes' | 'Varangians';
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
  // Italians (12)
  ['Italians', 'italians-genoese-hussar-bbc', '25 名翼骑兵 与 23 名精锐热那亚弩手 对不列颠', 'a', [0, 23], [0, 0], false],
  ['Italians', 'italians-genoese-hussar-bbc', '25 名翼骑兵 与 23 名精锐热那亚弩手 对法兰克', 'a', [9, 23], [0, 0], false],
  ['Italians', 'italians-genoese-hussar-bbc', '25 名翼骑兵 与 23 名精锐热那亚弩手 对马扎尔', 'a', [2, 23], [0, 0], false],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '补城含 902 的 25 名翼骑兵 与 26 名烟火之术火枪手 对不列颠', 'a', [10, 26], [0, 0], false],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '补城含 902 的 25 名翼骑兵 与 26 名烟火之术火枪手 对法兰克', 'a', [9, 26], [0, 0], false],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '补城含 902 的 25 名翼骑兵 与 26 名烟火之术火枪手 对马扎尔', 'b', [0, 0], [2, 28], false],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '纯无城去 902 的 25 名翼骑兵 与 26 名折价火枪手 对不列颠', 'a', [6, 26], [0, 0], true],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '纯无城去 902 的 25 名翼骑兵 与 26 名折价火枪手 对法兰克', 'a', [8, 26], [0, 0], true],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '纯无城去 902 的 25 名翼骑兵 与 26 名折价火枪手 对马扎尔', 'b', [0, 0], [4, 28], true],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '纯无城 25 名翼骑兵 与 28 名 4/5 甲劲弩手 对不列颠', 'a', [9, 28], [0, 0], true],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '纯无城 25 名翼骑兵 与 28 名 4/5 甲劲弩手 对法兰克', 'a', [8, 28], [0, 0], true],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '纯无城 25 名翼骑兵 与 28 名 4/5 甲劲弩手 对马扎尔', 'b', [0, 0], [5, 28], true],

  // Portuguese (9)
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '纯无城 33 名长戟兵 与 33 名折价劲弩手 对不列颠', 'a', [0, 33], [0, 0], true],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '纯无城 33 名长戟兵 与 33 名折价劲弩手 对法兰克', 'a', [19, 33], [0, 0], true],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '纯无城 33 名长戟兵 与 33 名折价劲弩手 对马扎尔', 'b', [0, 0], [7, 28], true],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '纯无城 16 名折价重装骑士 与 34 名折价劲弩手 对不列颠', 'a', [8, 34], [0, 0], true],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '纯无城 16 名折价重装骑士 与 34 名折价劲弩手 对法兰克', 'a', [8, 34], [0, 0], true],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '纯无城 16 名折价重装骑士 与 34 名折价劲弩手 对马扎尔', 'b', [0, 0], [2, 28], true],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '17 名折价重装骑士 与 23 名火绳枪火枪手（显式含 573）对不列颠', 'a', [4, 23], [0, 0], false],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '17 名折价重装骑士 与 23 名火绳枪火枪手（显式含 573）对法兰克', 'a', [6, 23], [0, 0], false],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '17 名折价重装骑士 与 23 名火绳枪火枪手（显式含 573）对马扎尔', 'b', [0, 0], [4, 28], false],

  // Vikings (20)
  ['Vikings', 'vikings-berserk-skirmisher-siege', '24 名酋长精锐狂战士 与 33 名精锐掷矛手 对不列颠', 'a', [0, 26], [0, 0], false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '24 名酋长精锐狂战士 与 33 名精锐掷矛手 对法兰克', 'a', [5, 33], [0, 0], false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '24 名酋长精锐狂战士 与 33 名精锐掷矛手 对马扎尔', 'b', [0, 0], [11, 28], false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '29 名酋长冠军剑士 与 33 名精锐掷矛手 对不列颠', 'a', [3, 33], [0, 0], false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '29 名酋长冠军剑士 与 33 名精锐掷矛手 对法兰克', 'a', [7, 33], [0, 0], false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '29 名酋长冠军剑士 与 33 名精锐掷矛手 对马扎尔', 'b', [0, 0], [10, 28], false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '纯无城去 463 的 29 名冠军剑士 与 33 名精锐掷矛手 对不列颠', 'a', [3, 33], [0, 0], true],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '纯无城去 463 的 29 名冠军剑士 与 33 名精锐掷矛手 对法兰克', 'a', [4, 33], [0, 0], true],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '18 名酋长精锐瓦兰吉卫队 与 33 名精锐掷矛手 对不列颠', 'a', [0, 33], [0, 0], false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '18 名酋长精锐瓦兰吉卫队 与 33 名精锐掷矛手 对法兰克', 'a', [6, 33], [0, 0], false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '18 名酋长精锐瓦兰吉卫队 与 33 名精锐掷矛手 对马扎尔', 'b', [0, 0], [10, 28], false],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '纯无城去 463 的 18 名精锐瓦兰吉卫队 与 33 名精锐掷矛手 对法兰克', 'a', [4, 33], [0, 0], true],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '补城 33 名酋长长枪兵 与 28 名博格斯维加尔劲弩手 对不列颠', 'a', [0, 21], [0, 0], false],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '补城 33 名酋长长枪兵 与 28 名博格斯维加尔劲弩手 对法兰克', 'a', [18, 28], [0, 0], false],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '补城 33 名酋长长枪兵 与 28 名博格斯维加尔劲弩手 对马扎尔', 'b', [0, 0], [8, 28], false],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '纯无城 33 名长枪兵 与 28 名劲弩手（去 49 与 463）对不列颠', 'a', [0, 10], [0, 0], true],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '纯无城 33 名长枪兵 与 28 名劲弩手（去 49 与 463）对法兰克', 'a', [15, 28], [0, 0], true],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '29 名酋长冠军剑士 与 28 名博格斯维加尔劲弩手 对不列颠', 'a', [13, 28], [0, 0], false],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '29 名酋长冠军剑士 与 28 名博格斯维加尔劲弩手 对法兰克', 'a', [18, 28], [0, 0], false],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '29 名酋长冠军剑士 与 28 名博格斯维加尔劲弩手 对马扎尔', 'b', [0, 0], [3, 28], false],

  // Danes (12)
  ['Danes', 'danes-jomsviking-so-skirmisher', '25 名精锐约姆斯维京 与 33 名精锐掷矛手 对不列颠', 'a', [2, 33], [0, 0], false],
  ['Danes', 'danes-jomsviking-so-skirmisher', '25 名精锐约姆斯维京 与 33 名精锐掷矛手 对法兰克', 'a', [8, 33], [0, 0], false],
  ['Danes', 'danes-jomsviking-so-skirmisher', '25 名精锐约姆斯维京 与 33 名精锐掷矛手 对马扎尔', 'b', [0, 0], [9, 28], false],
  ['Danes', 'danes-jomsviking-so-skirmisher', '25 名精锐约姆斯维京 与 7 台北方人之怒重型投石车 对不列颠', 'b', [0, 0], [15, 28], false],
  ['Danes', 'danes-jomsviking-so-skirmisher', '25 名精锐约姆斯维京 与 7 台北方人之怒重型投石车 对法兰克', 'a', [2, 7], [0, 0], false],
  ['Danes', 'danes-jomsviking-so-skirmisher', '25 名精锐约姆斯维京 与 7 台北方人之怒重型投石车 对马扎尔', 'b', [0, 0], [8, 28], false],
  ['Danes', 'danes-hmc-jomsviking-ram', '25 名精锐约姆斯维京 与 19 名满科技重装骑马弩兵 对不列颠', 'a', [5, 19], [0, 0], false],
  ['Danes', 'danes-hmc-jomsviking-ram', '25 名精锐约姆斯维京 与 19 名满科技重装骑马弩兵 对法兰克', 'a', [15, 19], [0, 0], false],
  ['Danes', 'danes-hmc-jomsviking-ram', '25 名精锐约姆斯维京 与 19 名满科技重装骑马弩兵 对马扎尔', 'b', [0, 0], [3, 28], false],
  ['Danes', 'danes-hmc-jomsviking-ram', '纯无城 18 名高速精锐瓦兰吉卫队 与 19 名满科技重装骑马弩兵 对不列颠', 'a', [5, 19], [0, 0], true],
  ['Danes', 'danes-hmc-jomsviking-ram', '纯无城 18 名高速精锐瓦兰吉卫队 与 19 名满科技重装骑马弩兵 对法兰克', 'a', [9, 19], [0, 0], true],
  ['Danes', 'danes-hmc-jomsviking-ram', '纯无城 18 名高速精锐瓦兰吉卫队 与 19 名满科技重装骑马弩兵 对马扎尔', 'b', [0, 0], [5, 28], true],

  // Varangians (15)
  ['Varangians', 'varangians-jarl-hussar-siege', '18 名 105 血翼骑兵 与 20 名精锐首领 对不列颠', 'a', [4, 20], [0, 0], false],
  ['Varangians', 'varangians-jarl-hussar-siege', '18 名 105 血翼骑兵 与 20 名精锐首领 对法兰克', 'a', [7, 20], [0, 0], false],
  ['Varangians', 'varangians-jarl-hussar-siege', '18 名 105 血翼骑兵 与 20 名精锐首领 对马扎尔', 'a', [0, 2], [0, 0], false],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '补城含 1474 的 23 名哥瑟砍精锐瓦兰吉卫队 与 24 名精锐掷矛手 对不列颠', 'a', [3, 24], [0, 0], false],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '补城含 1474 的 23 名哥瑟砍精锐瓦兰吉卫队 与 24 名精锐掷矛手 对法兰克', 'a', [6, 24], [0, 0], false],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '补城含 1474 的 23 名哥瑟砍精锐瓦兰吉卫队 与 24 名精锐掷矛手 对马扎尔', 'b', [0, 0], [9, 28], false],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '纯无城去 1474 的 23 名精锐瓦兰吉卫队 与 24 名精锐掷矛手 对不列颠', 'a', [3, 24], [0, 0], true],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '纯无城去 1474 的 23 名精锐瓦兰吉卫队 与 24 名精锐掷矛手 对法兰克', 'a', [6, 24], [0, 0], true],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '补城含 1474 的 18 名哥瑟砍精锐瓦兰吉卫队 与 19 名 85 血重装骑马弩兵 对不列颠',
    'a',
    [3, 19],
    [0, 0],
    false,
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '补城含 1474 的 18 名哥瑟砍精锐瓦兰吉卫队 与 19 名 85 血重装骑马弩兵 对法兰克',
    'a',
    [8, 19],
    [0, 0],
    false,
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '补城含 1474 的 18 名哥瑟砍精锐瓦兰吉卫队 与 19 名 85 血重装骑马弩兵 对马扎尔',
    'b',
    [0, 0],
    [6, 28],
    false,
  ],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '纯无城去 1474 的 18 名精锐瓦兰吉卫队 与 19 名 85 血重装骑马弩兵 对法兰克', 'a', [8, 19], [0, 0], true],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '15 名 150 血文德尔传承重装骑士 与 33 名精锐掷矛手（满科技含 1473，自动队加）对不列颠',
    'a',
    [0, 28],
    [0, 0],
    false,
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '15 名 150 血文德尔传承重装骑士 与 33 名精锐掷矛手（满科技含 1473，自动队加）对法兰克',
    'a',
    [0, 32],
    [0, 0],
    false,
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '15 名 150 血文德尔传承重装骑士 与 33 名精锐掷矛手（满科技含 1473，自动队加）对马扎尔',
    'b',
    [0, 0],
    [11, 28],
    false,
  ],
];

describe('Issue 1444 地中海火药与北欧五国真混编（m=mix）领域回归与瓦兰吉 team=[] 幂等', () => {
  it('全部 68 条真混编链接解码、规范空 team=[]、零城堡隔离、显式独科胶囊与战果 100% 一致', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const ctx = makeSimContext(core.techs, trees);
    const currentDataVer = mixedDataVersion(dataSources);

    expect(MIX_CASES).toHaveLength(68);
    const seen = new Set<string>();
    for (const [civ, routeId, hint, winnerExpected, aAliveExpected, bAliveExpected, zeroCastle] of MIX_CASES) {
      const link = uniqueMixLink(civ, routeId, hint);
      seen.add(`${routeId}|${link.label}`);
      const params = new URLSearchParams(new URL(link.href).hash.split('?')[1] ?? '');
      expect(isMixedDuelLink(params), link.label).toBe(true);
      const dec = decodeMixedDuel(params);
      expect([dec.errors, dec.input.data, dec.input.a.civ, dec.input.a.team], link.label).toEqual([[], currentDataVer, civ, []]);

      if (zeroCastle) {
        for (const tid of dec.input.a.techs) {
          expect(core.techById[Number(tid)]?.b, `${link.label} zero castle excludes ${tid}`).not.toBe(82);
        }
      } else {
        expect(link.label, `${link.label} with castle tech must not say 无城堡/零城堡`).not.toMatch(/无城堡|零城堡/);
      }

      const selectedTechs = dec.input.a.techs.map((id) => core.techById[Number(id)]!).filter(Boolean);
      if (hint.includes('补城含 902')) {
        expect(dec.input.a.techs, link.label).toContain('902');
        expect(detectUnitUnmodeled({ unit: core.unitById[5]!, civ: 'Italians', age: 4, selectedTechs }).map((m) => m.pill)).toEqual(['直线穿透 · 烟火之术']);
      }
      if (hint.includes('显式含 573')) {
        expect(dec.input.a.techs, link.label).toContain('573');
        expect(detectUnitUnmodeled({ unit: core.unitById[5]!, civ: 'Portuguese', age: 4, selectedTechs }).map((m) => m.pill)).toEqual([
          '弹丸追踪与提速 · 火绳枪',
        ]);
      }
      if (hint.includes('补城含 1474')) {
        expect(dec.input.a.techs, link.label).toContain('1474');
        expect(detectUnitUnmodeled({ unit: core.unitById[2704]!, civ: 'Varangians', age: 4, selectedTechs }).map((m) => m.pill)).toEqual([
          '充能远程攻击 · 哥瑟砍',
        ]);
      }
      if (hint.includes('满科技含 1473')) {
        expect(dec.input.a.techs, link.label).toContain('1473');
        expect(detectUnitUnmodeled({ unit: core.unitById[283]!, civ: 'Varangians', age: 4, selectedTechs }).map((m) => m.pill)).toEqual([
          '践踏 / 溅射伤害 · 文德尔传承',
        ]);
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
    expect(seen.size).toBe(68);

    // Issue 1481：瓦兰吉 15 名文德尔传承重骑 + 33 名掷矛混编 team=[] 与 team=['21'] 逐字段全等
    const varMixLink = uniqueMixLink(
      'Varangians',
      'varangians-gothikon-vg-skirmisher',
      '15 名 150 血文德尔传承重装骑士 与 33 名精锐掷矛手（满科技含 1473，自动队加）对法兰克',
    );
    const dec = decodeMixedDuel(new URLSearchParams(new URL(varMixLink.href).hash.split('?')[1] ?? ''));
    const sideA0 = resolveMixedSide(ctx, core, dec.input.a, 'a');
    const sideA21 = resolveMixedSide(ctx, core, { ...dec.input.a, team: ['21'] }, 'a');
    const sideB = resolveMixedSide(ctx, core, dec.input.b, 'b');
    expect(contactFight(sideA21.army!, sideB.army!)).toEqual(contactFight(sideA0.army!, sideB.army!));
  });
});
