import { describe, expect, it } from 'vitest';
import dataSources from '../../data/sources/data_sources.json';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { contactFight } from '../../src/domain/contactFight';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { decodeMixedDuel, isMixedDuelLink, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { makeSimContext } from '../../src/domain/simulator';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

type TargetCiv = 'Bengalis' | 'Burmese' | 'Dravidians' | 'Gurjaras';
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
  // Bengalis (9)
  ['Bengalis', 'bengalis-light-cav-ratha', '25 名轻型骑兵 与 16 名精锐战车 对不列颠', 'a', [0, 9], [0, 0], false],
  ['Bengalis', 'bengalis-light-cav-ratha', '25 名轻型骑兵 与 16 名精锐战车 对法兰克', 'a', [0, 12], [0, 0], false],
  ['Bengalis', 'bengalis-light-cav-ratha', '25 名轻型骑兵 与 16 名精锐战车 对马扎尔', 'b', [0, 0], [9, 28], false],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '12 名精锐象兵 与 13 名精锐骑象射手 对不列颠', 'a', [3, 13], [0, 0], false],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '12 名精锐象兵 与 13 名精锐骑象射手 对法兰克', 'a', [4, 13], [0, 0], false],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '三基准全胜，剩象兵 0、骑象 8', 'a', [0, 9], [0, 0], false],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '纯无城去派 833', 'b', [0, 0], [0, 25], true],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '12 名精锐象兵 与 33 名精锐掷矛手 对不列颠', 'a', [5, 33], [0, 0], false],
  ['Bengalis', 'bengalis-elephant-elephant-archer', '12 名精锐象兵 与 33 名精锐掷矛手 对法兰克', 'a', [3, 33], [0, 0], false],

  // Burmese (12)
  ['Burmese', 'burmese-elephant-skirmisher', '12 名精锐象兵 与 33 名精锐掷矛手 对不列颠', 'a', [7, 33], [0, 0], false],
  ['Burmese', 'burmese-elephant-skirmisher', '12 名精锐象兵 与 33 名精锐掷矛手 对法兰克', 'a', [2, 33], [0, 0], false],
  ['Burmese', 'burmese-elephant-skirmisher', '12 名精锐象兵 与 33 名精锐掷矛手 对马扎尔', 'a', [1, 33], [0, 0], false],
  ['Burmese', 'burmese-elephant-skirmisher', '12 名精锐象兵 与 13 名重型弩炮 对不列颠', 'a', [3, 13], [0, 0], false],
  ['Burmese', 'burmese-elephant-skirmisher', '12 名精锐象兵 与 13 名重型弩炮 对法兰克', 'a', [2, 13], [0, 0], false],
  ['Burmese', 'burmese-elephant-skirmisher', '12 名精锐象兵 与 13 名重型弩炮 对马扎尔', 'a', [4, 13], [0, 0], false],
  ['Burmese', 'burmese-elephant-skirmisher', '12 名精锐象兵 与 14 名精锐飞镖骑兵 对不列颠', 'a', [2, 14], [0, 0], false],
  ['Burmese', 'burmese-elephant-skirmisher', '12 名精锐象兵 与 14 名精锐飞镖骑兵 对法兰克', 'a', [1, 14], [0, 0], false],
  ['Burmese', 'burmese-elephant-skirmisher', '12 名精锐象兵 与 14 名精锐飞镖骑兵 对马扎尔', 'a', [3, 14], [0, 0], false],
  ['Burmese', 'burmese-champion-skirmisher', '零城堡 29 名冠军剑士 与 33 名精锐掷矛手 对不列颠', 'a', [4, 33], [0, 0], true],
  ['Burmese', 'burmese-champion-skirmisher', '零城堡 29 名冠军剑士 与 33 名精锐掷矛手 对法兰克', 'a', [3, 33], [0, 0], true],
  ['Burmese', 'burmese-champion-skirmisher', '零城堡 29 名冠军剑士 与 33 名精锐掷矛手 对马扎尔', 'b', [0, 0], [10, 28], true],

  // Dravidians (10)
  ['Dravidians', 'dravidians-champion-skirmisher', '29 名冠军剑士 与 33 名精锐掷矛手 对不列颠', 'a', [10, 33], [0, 0], false],
  ['Dravidians', 'dravidians-champion-skirmisher', '29 名冠军剑士 与 33 名精锐掷矛手 对法兰克', 'a', [6, 33], [0, 0], false],
  ['Dravidians', 'dravidians-champion-skirmisher', '29 名冠军剑士 与 33 名精锐掷矛手 对马扎尔', 'b', [0, 0], [9, 28], false],
  ['Dravidians', 'dravidians-champion-skirmisher', '24 名精锐乌鲁米剑士 与 33 名精锐掷矛手 对不列颠', 'a', [0, 28], [0, 0], false],
  ['Dravidians', 'dravidians-champion-skirmisher', '24 名精锐乌鲁米剑士 与 33 名精锐掷矛手 对法兰克', 'a', [3, 33], [0, 0], false],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '24 名长戟兵 与 17 名精锐骑象射手（显式含 831）对不列颠', 'a', [0, 9], [0, 0], false],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '24 名长戟兵 与 17 名精锐骑象射手（显式含 831）对法兰克', 'a', [10, 17], [0, 0], false],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '16 名冠军剑士 与 19 名精锐骑象射手（显式含 831）对不列颠', 'a', [0, 19], [0, 0], false],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '16 名冠军剑士 与 19 名精锐骑象射手（显式含 831）对法兰克', 'a', [7, 19], [0, 0], false],
  ['Dravidians', 'dravidians-halberdier-elephant-archer', '16 名冠军剑士 与 19 名精锐骑象射手（显式含 831）对马扎尔', 'b', [0, 0], [0, 15], false],

  // Gurjaras (9 - ALL explicit "835", HC mix explicitly zeroCastle: false!)
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '25 名折价翼骑兵 与 19 名精锐骑象射手（显式含 835）对不列颠', 'a', [0, 19], [0, 0], false],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '25 名折价翼骑兵 与 19 名精锐骑象射手（显式含 835）对法兰克', 'a', [3, 19], [0, 0], false],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '25 名折价翼骑兵 与 19 名精锐骑象射手（显式含 835）对马扎尔', 'b', [0, 0], [2, 28], false],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '20 名重装骆驼兵 与 15 名精锐骑象射手（显式含 835）对不列颠', 'a', [0, 11], [0, 0], false],
  ['Gurjaras', 'gurjaras-hussar-elephant-archer', '20 名重装骆驼兵 与 15 名精锐骑象射手（显式含 835）对法兰克', 'a', [7, 15], [0, 0], false],
  ['Gurjaras', 'gurjaras-camel-chakram', '20 名重装骆驼兵 与 25 名精锐飞轮刃投掷手（显式含 835）对法兰克', 'a', [5, 25], [0, 0], false],
  ['Gurjaras', 'gurjaras-camel-chakram', '20 名重装骆驼兵 与 25 名精锐飞轮刃投掷手（显式含 835）对不列颠', 'b', [0, 0], [2, 28], false],
  ['Gurjaras', 'gurjaras-camel-chakram', '补城点 835 的 33 名折价翼骑兵 与 24 名折价火枪手 对不列颠', 'a', [11, 24], [0, 0], false],
  ['Gurjaras', 'gurjaras-camel-chakram', '补城点 835 的 33 名折价翼骑兵 与 24 名折价火枪手 对法兰克', 'a', [10, 24], [0, 0], false],
];

describe('Issue 1442 南亚与东南亚四国真混编（m=mix）领域回归', () => {
  it('全部 40 条真混编链接解码、零城堡隔离、瞿折罗显式 835、达罗毗荼显式 831 胶囊与引擎实算 100% 一致', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const ctx = makeSimContext(core.techs, trees);
    const currentDataVer = mixedDataVersion(dataSources);

    expect(MIX_CASES).toHaveLength(40);
    const seen = new Set<string>();
    for (const [civ, routeId, hint, winnerExpected, aAliveExpected, bAliveExpected, zeroCastle] of MIX_CASES) {
      const link = uniqueMixLink(civ, routeId, hint);
      seen.add(`${routeId}|${link.label}`);
      const params = new URLSearchParams(new URL(link.href).hash.split('?')[1] ?? '');
      expect(isMixedDuelLink(params), link.label).toBe(true);
      const dec = decodeMixedDuel(params);
      expect([dec.errors, dec.input.data, dec.input.a.civ], link.label).toEqual([[], currentDataVer, civ]);

      if (zeroCastle) {
        for (const tid of dec.input.a.techs) {
          expect(core.techById[Number(tid)]?.b, `${link.label} zero castle excludes ${tid}`).not.toBe(82);
        }
      } else {
        expect(link.label, `${link.label} with castle tech must not say 无城堡/零城堡`).not.toMatch(/无城堡|零城堡/);
      }
      if (civ === 'Gurjaras') {
        expect(dec.input.a.techs, `${link.label} Gurjaras explicit 835`).toContain('835');
      }
      if (civ === 'Dravidians' && routeId === 'dravidians-halberdier-elephant-archer') {
        expect(dec.input.a.techs, `${link.label} Dravidians explicit 831`).toContain('831');
        const pills875 = detectUnitUnmodeled({
          unit: core.unitById[875]!,
          civ: 'Dravidians',
          age: 4,
          selectedTechs: dec.input.a.techs.map((id) => core.techById[Number(id)]!).filter(Boolean),
        }).map((m) => m.pill);
        expect(pills875, `${link.label} 875 Medical Corps pill`).toEqual(['生命回复 · 医疗部队']);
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
    expect(seen.size).toBe(40);
  });
});
