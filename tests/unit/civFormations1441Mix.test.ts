import { describe, expect, it } from 'vitest';
import dataSources from '../../data/sources/data_sources.json';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { contactFight } from '../../src/domain/contactFight';
import { decodeMixedDuel, isMixedDuelLink, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { makeSimContext } from '../../src/domain/simulator';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

const byCiv = (civ: string) => civFormationContent.find((entry) => entry.civ === civ)!;
const route = (civ: string, id: string) => byCiv(civ).routes.find((entry) => entry.id === id)!;

type MixCase = readonly [
  civ: string,
  routeId: string,
  label: string,
  winner: 'a' | 'b',
  aAlive: readonly number[],
  bAlive: readonly number[],
  zeroCastle: boolean,
];

const MIX_CASES: readonly MixCase[] = [
  // Berbers (5)
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '混编 · 28 名折价翼骑兵 与 20 名精锐骆驼射手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩翼骑 5、骆驼射手 20）',
    'a',
    [6, 20],
    [0, 0],
    false,
  ],
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '混编 · 28 名折价翼骑兵 与 20 名精锐骆驼射手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩翼骑 7、骆驼射手 20）',
    'a',
    [7, 20],
    [0, 0],
    false,
  ],
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '混编 · 28 名折价翼骑兵 与 20 名精锐骆驼射手 对马扎尔 15 名游侠 与 28 名劲弩手（负，敌剩游侠 2、劲弩 28）',
    'b',
    [0, 0],
    [2, 28],
    false,
  ],
  [
    'Berbers',
    'berbers-camel-genitour-zero-castle',
    '混编 · 零城堡 22 名折价重装骆驼兵 与 26 名精锐标枪骑兵 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩重骆驼 0、标枪骑兵 21）',
    'a',
    [0, 21],
    [0, 0],
    true,
  ],
  [
    'Berbers',
    'berbers-camel-genitour-zero-castle',
    '混编 · 零城堡 22 名折价重装骆驼兵 与 26 名精锐标枪骑兵 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩重骆驼 3、标枪骑兵 26）',
    'a',
    [3, 26],
    [0, 0],
    true,
  ],

  // Burgundians (7)
  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '混编 · 16 名游侠 与 19 名火枪手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩游侠 8、火枪 19）',
    'a',
    [8, 19],
    [0, 0],
    false,
  ],
  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '混编 · 16 名游侠 与 19 名火枪手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩游侠 8、火枪 19）',
    'a',
    [8, 19],
    [0, 0],
    false,
  ],
  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '混编 · 16 名游侠 与 19 名火枪手 对马扎尔 15 名游侠 与 28 名劲弩手（负，敌剩游侠 0、劲弩 16）',
    'b',
    [0, 0],
    [0, 14],
    false,
  ],
  [
    'Burgundians',
    'burgundians-halberdier-handcannon-bbc',
    '混编 · 33 名长戟兵 与 21 名火枪手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩长戟 19、火枪 21）',
    'a',
    [18, 21],
    [0, 0],
    true,
  ],
  [
    'Burgundians',
    'burgundians-halberdier-handcannon-bbc',
    '混编 · 33 名长戟兵 与 21 名火枪手 对不列颠 33 名长戟兵 与 28 名劲弩手（负，敌剩长戟 0、劲弩 17）',
    'b',
    [0, 0],
    [0, 17],
    true,
  ],
  [
    'Burgundians',
    'burgundians-halberdier-handcannon-bbc',
    '混编 · 33 名弗拉芒民兵 与 21 名火枪手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩弗拉芒 8、火枪 21）',
    'a',
    [8, 21],
    [0, 0],
    true,
  ],
  [
    'Burgundians',
    'burgundians-halberdier-handcannon-bbc',
    '混编 · 33 名弗拉芒民兵 与 21 名火枪手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩弗拉芒 21、火枪 21）',
    'a',
    [20, 21],
    [0, 0],
    true,
  ],

  // Cumans (7)
  [
    'Cumans',
    'cumans-hussar-kipchak',
    '混编 · 25 名翼骑兵 与 20 名精锐钦察 对法兰克 15 名游侠 与 33 名长戟兵（未计副箭反例负，敌剩游侠 0、长戟 25）',
    'b',
    [0, 0],
    [0, 25],
    false,
  ],
  [
    'Cumans',
    'cumans-hussar-kipchak',
    '混编 · 零城堡 25 名翼骑兵 与 20 名重装骑射手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩翼骑 7、重骑射 20）',
    'a',
    [7, 20],
    [0, 0],
    true,
  ],
  [
    'Cumans',
    'cumans-hussar-kipchak',
    '混编 · 零城堡 25 名翼骑兵 与 20 名重装骑射手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩翼骑 4、重骑射 20）',
    'a',
    [4, 20],
    [0, 0],
    true,
  ],
  [
    'Cumans',
    'cumans-paladin-skirmisher',
    '混编 · 零城堡 16 名游侠 与 30 名精锐掷矛手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩游侠 3、掷矛 30）',
    'a',
    [3, 30],
    [0, 0],
    true,
  ],
  [
    'Cumans',
    'cumans-paladin-skirmisher',
    '混编 · 零城堡 16 名游侠 与 30 名精锐掷矛手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩游侠 1、掷矛 30）',
    'a',
    [1, 30],
    [0, 0],
    true,
  ],
  [
    'Cumans',
    'cumans-paladin-skirmisher',
    '混编 · 零城堡 20 名精锐草原枪兵 与 30 名精锐掷矛手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩草原枪 0、掷矛 25）',
    'a',
    [0, 25],
    [0, 0],
    true,
  ],
  [
    'Cumans',
    'cumans-paladin-skirmisher',
    '混编 · 零城堡 20 名精锐草原枪兵 与 30 名精锐掷矛手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩草原枪 0、掷矛 30）',
    'a',
    [0, 30],
    [0, 0],
    true,
  ],

  // Khmer (12)
  [
    'Khmer',
    'khmer-hussar-heavy-scorpion',
    '混编 · 零城堡 25 名翼骑兵 与 21 名火枪手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩翼骑 2、火枪 21）',
    'a',
    [1, 21],
    [0, 0],
    true,
  ],
  [
    'Khmer',
    'khmer-hussar-heavy-scorpion',
    '混编 · 零城堡 25 名翼骑兵 与 21 名火枪手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩翼骑 5、火枪 21）',
    'a',
    [5, 21],
    [0, 0],
    true,
  ],
  [
    'Khmer',
    'khmer-hussar-heavy-scorpion',
    '混编 · 零城堡 25 名翼骑兵 与 28 名劲弩手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩翼骑 5、劲弩 28）',
    'a',
    [5, 28],
    [0, 0],
    true,
  ],
  [
    'Khmer',
    'khmer-hussar-heavy-scorpion',
    '混编 · 零城堡 25 名翼骑兵 与 28 名劲弩手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩翼骑 4、劲弩 28）',
    'a',
    [4, 28],
    [0, 0],
    true,
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '混编 · 13 名精锐象兵 与 30 名精锐掷矛手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩象兵 4、掷矛 30）',
    'a',
    [4, 30],
    [0, 0],
    false,
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '混编 · 13 名精锐象兵 与 30 名精锐掷矛手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩象兵 3、掷矛 30）',
    'a',
    [2, 30],
    [0, 0],
    false,
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '混编 · 12 名精锐象兵 与 20 名火枪手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩象兵 6、火枪 20）',
    'a',
    [6, 20],
    [0, 0],
    false,
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '混编 · 12 名精锐象兵 与 20 名火枪手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩象兵 6、火枪 20）',
    'a',
    [6, 20],
    [0, 0],
    false,
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '混编 · 12 名精锐象兵 与 20 名火枪手 对马扎尔 15 名游侠 与 28 名劲弩手（三基准全胜，剩象兵 2、火枪 20）',
    'a',
    [2, 20],
    [0, 0],
    false,
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '混编 · 12 名精锐象兵 与 28 名劲弩手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩象兵 7、劲弩 28）',
    'a',
    [7, 28],
    [0, 0],
    false,
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '混编 · 12 名精锐象兵 与 28 名劲弩手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩象兵 6、劲弩 28）',
    'a',
    [6, 28],
    [0, 0],
    false,
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '混编 · 12 名精锐象兵 与 28 名劲弩手 对马扎尔 15 名游侠 与 28 名劲弩手（三基准全胜，剩象兵 1、劲弩 28）',
    'a',
    [1, 28],
    [0, 0],
    false,
  ],

  // Saracens (12)
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '混编 · 22 名翼骑兵 与 16 名精锐马穆鲁克 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩翼骑 0、马穆鲁克 13）',
    'a',
    [0, 13],
    [0, 0],
    false,
  ],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '混编 · 22 名翼骑兵 与 16 名精锐马穆鲁克 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩翼骑 8、马穆鲁克 16）',
    'a',
    [8, 16],
    [0, 0],
    false,
  ],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '混编 · 22 名翼骑兵 与 16 名精锐马穆鲁克 对马扎尔 15 名游侠 与 28 名劲弩手（三基准全胜，剩翼骑 3、马穆鲁克 16）',
    'a',
    [2, 16],
    [0, 0],
    false,
  ],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '混编 · 22 名翼骑兵 与 16 名精锐马穆鲁克 对不列颠大枪弓 34 名长戟兵 与 35 名劲弩手（反例负，敌剩长戟 0、劲弩 16）',
    'b',
    [0, 0],
    [0, 17],
    false,
  ],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '混编 · 29 名精锐掷矛手 与 16 名精锐马穆鲁克 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩掷矛 6、马穆鲁克 16）',
    'a',
    [6, 16],
    [0, 0],
    false,
  ],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '混编 · 29 名精锐掷矛手 与 16 名精锐马穆鲁克 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩掷矛 15、马穆鲁克 16）',
    'a',
    [15, 16],
    [0, 0],
    false,
  ],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '混编 · 29 名精锐掷矛手 与 16 名精锐马穆鲁克 对马扎尔 15 名游侠 与 28 名劲弩手（三基准全胜，剩掷矛 0、马穆鲁克 14）',
    'a',
    [0, 14],
    [0, 0],
    false,
  ],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '混编 · 29 名精锐掷矛手 与 16 名精锐马穆鲁克 对不列颠大枪弓 34 名长戟兵 与 35 名劲弩手（反胜，剩掷矛 0、马穆鲁克 14）',
    'a',
    [0, 14],
    [0, 0],
    false,
  ],
  [
    'Saracens',
    'saracens-hussar-arbalester-zero-castle',
    '混编 · 零城堡 25 名翼骑兵 与 28 名满配劲弩手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩翼骑 9、劲弩 28）',
    'a',
    [9, 28],
    [0, 0],
    true,
  ],
  [
    'Saracens',
    'saracens-hussar-arbalester-zero-castle',
    '混编 · 零城堡 25 名翼骑兵 与 28 名满配劲弩手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩翼骑 8、劲弩 28）',
    'a',
    [8, 28],
    [0, 0],
    true,
  ],
  [
    'Saracens',
    'saracens-hussar-arbalester-zero-castle',
    '混编 · 零城堡 25 名翼骑兵 与 20 名满配重装骑射手 对不列颠 33 名长戟兵 与 28 名劲弩手（胜，剩翼骑 7、重骑射 20）',
    'a',
    [8, 20],
    [0, 0],
    true,
  ],
  [
    'Saracens',
    'saracens-hussar-arbalester-zero-castle',
    '混编 · 零城堡 25 名翼骑兵 与 20 名满配重装骑射手 对法兰克 15 名游侠 与 33 名长戟兵（胜，剩翼骑 6、重骑射 20）',
    'a',
    [6, 20],
    [0, 0],
    true,
  ],
];

describe('Issue 1441 骑兵与机动五国真混编（m=mix）领域回归', () => {
  it('全部 43 条新增真混编链接解码、零城堡不含城堡科技与 DE 188329 碰撞引擎实算 100% 一致', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const ctx = makeSimContext(core.techs, trees);
    const currentDataVer = mixedDataVersion(dataSources);

    expect(MIX_CASES).toHaveLength(43);
    for (const [civ, routeId, label, winnerExpected, aAliveExpected, bAliveExpected, zeroCastle] of MIX_CASES) {
      const link = route(civ, routeId).evidence.links?.find((item) => item.label === label);
      expect(link, `${civ}/${routeId} missing ${label}`).toBeDefined();
      const params = new URLSearchParams(new URL(link!.href).hash.split('?')[1] ?? '');
      expect(isMixedDuelLink(params), label).toBe(true);
      const dec = decodeMixedDuel(params);
      expect([dec.errors, dec.input.data, dec.input.a.civ], label).toEqual([[], currentDataVer, civ]);

      if (zeroCastle) {
        for (const tid of dec.input.a.techs) {
          expect(core.techById[Number(tid)]?.b, `${label} zero castle excludes castle tech ${tid}`).not.toBe(82);
        }
      }

      const sideA = resolveMixedSide(ctx, core, dec.input.a, 'a');
      const sideB = resolveMixedSide(ctx, core, dec.input.b, 'b');
      expect([sideA.errors, sideB.errors], label).toEqual([[], []]);

      const fight = contactFight(sideA.army!, sideB.army!);
      expect(fight.status, label).toBe('win');
      if (fight.status !== 'win') continue;
      expect(fight.winner, label).toBe(winnerExpected);
      expect(
        fight.a.rows.map(({ alive }) => alive),
        `${label} aAlive`,
      ).toEqual([...aAliveExpected]);
      expect(
        fight.b.rows.map(({ alive }) => alive),
        `${label} bAlive`,
      ).toEqual([...bAliveExpected]);
    }
  });
});
