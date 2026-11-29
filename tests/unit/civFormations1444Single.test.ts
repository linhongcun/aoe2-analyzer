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

type TargetCiv = 'Italians' | 'Portuguese' | 'Vikings' | 'Danes' | 'Varangians';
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
  // Italians (32)
  ['Italians', 'italians-genoese-hussar-bbc', '35 名精锐热那亚弩手 站桩对 22 名法兰克游侠', null, 'a', 26, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名精锐热那亚弩手 拉扯对 22 名法兰克游侠', [5.8, false], 'a', 28, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名精锐热那亚弩手 站桩对 50 名法兰克长戟兵', null, 'a', 32, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名精锐热那亚弩手 拉扯对 50 名法兰克长戟兵', [10.4, false], 'a', 34, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名精锐热那亚弩手 站桩对 30 名日本重装骑射手', null, 'a', 19, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名精锐热那亚弩手 拉扯对 30 名日本重装骑射手', [9.2, false], 'a', 25, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名精锐热那亚弩手 站桩对 26 名印度斯坦帝王骆驼兵', null, 'a', 32, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名精锐热那亚弩手 站桩对 42 名日本冠军剑士', null, 'b', 5, 42, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名精锐热那亚弩手 拉扯对 42 名日本冠军剑士', [11.9, false], 'a', 17, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名精锐热那亚弩手 站桩对 42 名不列颠劲弩手', null, 'b', 17, 42, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名精锐热那亚弩手 站桩对 50 名西班牙精锐掷矛手', null, 'b', 40, 50, []],
  ['Italians', 'italians-genoese-hussar-bbc', '50 名意大利长枪兵 站桩对 22 名法兰克游侠', null, 'b', 2, 22, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名意大利佣兵 站桩对 31 名土耳其火枪手', null, 'a', 6, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名意大利佣兵 站桩对 31 名西班牙火枪手', null, 'a', 11, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名意大利佣兵 站桩对 31 名勃艮第火枪手', null, 'a', 4, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '35 名意大利佣兵 站桩对 50 名法兰克长戟兵', null, 'a', 21, 35, []],
  ['Italians', 'italians-genoese-hussar-bbc', '37 名意大利翼骑兵 站桩对 50 名西班牙精锐掷矛手', null, 'a', 30, 37, []],
  [
    'Italians',
    'italians-pirotechnia-hc-hussar-bbc',
    '39 名烟火之术折价火枪手（自动含 902 穿透胶囊）站桩对 42 名日本冠军剑士',
    null,
    'a',
    29,
    39,
    ['直线穿透 · 烟火之术'],
  ],
  [
    'Italians',
    'italians-pirotechnia-hc-hussar-bbc',
    '39 名烟火之术折价火枪手（自动含 902 穿透胶囊）拉扯对 42 名日本冠军剑士',
    [11.9, false],
    'a',
    39,
    39,
    ['直线穿透 · 烟火之术'],
  ],
  [
    'Italians',
    'italians-pirotechnia-hc-hussar-bbc',
    '39 名烟火之术折价火枪手（自动含 902 穿透胶囊）站桩对 50 名法兰克长戟兵',
    null,
    'a',
    38,
    39,
    ['直线穿透 · 烟火之术'],
  ],
  [
    'Italians',
    'italians-pirotechnia-hc-hussar-bbc',
    '39 名烟火之术折价火枪手（自动含 902 穿透胶囊）拉扯对 50 名法兰克长戟兵',
    [8.9, false],
    'a',
    39,
    39,
    ['直线穿透 · 烟火之术'],
  ],
  [
    'Italians',
    'italians-pirotechnia-hc-hussar-bbc',
    '39 名烟火之术折价火枪手（自动含 902 穿透胶囊）站桩对 22 名法兰克游侠',
    null,
    'b',
    2,
    22,
    ['直线穿透 · 烟火之术'],
  ],
  [
    'Italians',
    'italians-pirotechnia-hc-hussar-bbc',
    '39 名烟火之术折价火枪手（自动含 902 穿透胶囊）拉扯对 22 名法兰克游侠',
    [9.0, false],
    'a',
    10,
    39,
    ['直线穿透 · 烟火之术'],
  ],
  [
    'Italians',
    'italians-pirotechnia-hc-hussar-bbc',
    '39 名烟火之术折价火枪手（自动含 902 穿透胶囊）站桩对 42 名不列颠劲弩手',
    null,
    'b',
    28,
    42,
    ['直线穿透 · 烟火之术'],
  ],
  [
    'Italians',
    'italians-pirotechnia-hc-hussar-bbc',
    '39 名烟火之术折价火枪手（自动含 902 穿透胶囊）站桩对 50 名西班牙精锐掷矛手',
    null,
    'b',
    33,
    50,
    ['直线穿透 · 烟火之术'],
  ],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '39 名纯无城折价火枪手（去 902 命中 75%）站桩对 42 名日本冠军剑士', null, 'a', 24, 39, []],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '39 名纯无城折价火枪手（去 902 命中 75%）拉扯对 22 名法兰克游侠', [9.0, false], 'b', 2, 22, []],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '42 名意大利 4/5 甲劲弩手 站桩对 42 名不列颠劲弩手', null, 'a', 3, 42, []],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '42 名意大利 4/5 甲劲弩手 拉扯对 50 名法兰克长戟兵', [10.4, false], 'a', 42, 42, []],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '42 名意大利 4/5 甲劲弩手 拉扯对 42 名日本冠军剑士', [20.9, false], 'a', 39, 42, []],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '42 名意大利 4/5 甲劲弩手 站桩对 50 名西班牙精锐掷矛手', null, 'b', 37, 50, []],
  ['Italians', 'italians-pirotechnia-hc-hussar-bbc', '42 名意大利 4/5 甲劲弩手 站桩对 22 名法兰克游侠', null, 'b', 7, 22, []],

  // Portuguese (24)
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '49 名葡萄牙折价劲弩手 站桩对 42 名不列颠劲弩手', null, 'a', 18, 49, []],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '49 名葡萄牙折价劲弩手 站桩对 42 名日本冠军剑士', null, 'a', 19, 49, []],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '49 名葡萄牙折价劲弩手 拉扯对 42 名日本冠军剑士', [19.6, false], 'a', 49, 49, []],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '49 名葡萄牙折价劲弩手 拉扯对 50 名法兰克长戟兵', [9.1, false], 'a', 49, 49, []],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '49 名葡萄牙折价劲弩手 站桩对 22 名法兰克游侠', null, 'b', 3, 22, []],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '49 名葡萄牙折价劲弩手 拉扯对 22 名法兰克游侠', [8.1, false], 'a', 2, 49, []],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '49 名葡萄牙折价劲弩手 拉扯对 30 名日本重装骑射手', [31.3, false], 'a', 10, 49, []],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '49 名葡萄牙折价劲弩手 站桩对 50 名西班牙精锐掷矛手', null, 'b', 34, 50, []],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '50 名葡萄牙长戟兵 站桩对 22 名法兰克游侠', null, 'a', 1, 50, []],
  ['Portuguese', 'portuguese-arbalest-halberdier-bbc', '7 台火绳枪手推炮（显式含 573 双胶囊）', null, 'b', 27, 50, ['固有溅射伤害', '弹丸追踪与提速 · 火绳枪']],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '25 名葡萄牙折价重装骑士 站桩对 50 名西班牙精锐掷矛手', null, 'a', 22, 25, []],
  ['Portuguese', 'portuguese-cavalier-gunpowder-bbc', '25 名葡萄牙折价重装骑士 站桩对 22 名法兰克游侠', null, 'b', 4, 22, []],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '35 名火绳枪折价火枪手（显式含 573 追踪胶囊）站桩对 42 名日本冠军剑士',
    null,
    'a',
    18,
    35,
    ['弹丸追踪与提速 · 火绳枪'],
  ],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '35 名火绳枪折价火枪手（显式含 573 追踪胶囊）拉扯对 42 名日本冠军剑士',
    [14.9, false],
    'a',
    35,
    35,
    ['弹丸追踪与提速 · 火绳枪'],
  ],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '35 名火绳枪折价火枪手（显式含 573 追踪胶囊）站桩对 50 名法兰克长戟兵',
    null,
    'a',
    33,
    35,
    ['弹丸追踪与提速 · 火绳枪'],
  ],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '35 名火绳枪折价火枪手（显式含 573 追踪胶囊）拉扯对 50 名法兰克长戟兵',
    [14.9, false],
    'a',
    35,
    35,
    ['弹丸追踪与提速 · 火绳枪'],
  ],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '35 名火绳枪折价火枪手（显式含 573 追踪胶囊）站桩对 22 名法兰克游侠',
    null,
    'b',
    7,
    22,
    ['弹丸追踪与提速 · 火绳枪'],
  ],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '35 名火绳枪折价火枪手（显式含 573 追踪胶囊）站桩对 42 名不列颠劲弩手',
    null,
    'b',
    34,
    42,
    ['弹丸追踪与提速 · 火绳枪'],
  ],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '22 台精锐风琴炮（显式含 573 双胶囊，仅 1/6 单弹边界）站桩对 22 名法兰克游侠',
    null,
    'b',
    22,
    22,
    ['多弹丸 / 副弹丸', '弹丸追踪与提速 · 火绳枪'],
  ],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '22 台精锐风琴炮（显式含 573 双胶囊，仅 1/6 单弹边界）站桩对 42 名不列颠劲弩手',
    null,
    'b',
    37,
    42,
    ['多弹丸 / 副弹丸', '弹丸追踪与提速 · 火绳枪'],
  ],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '22 台精锐风琴炮（显式含 573 双胶囊，仅 1/6 单弹边界）站桩对 42 名日本冠军剑士',
    null,
    'b',
    37,
    42,
    ['多弹丸 / 副弹丸', '弹丸追踪与提速 · 火绳枪'],
  ],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '22 台精锐风琴炮（显式含 573 双胶囊，仅 1/6 单弹边界）站桩对 50 名法兰克长戟兵',
    null,
    'b',
    28,
    50,
    ['多弹丸 / 副弹丸', '弹丸追踪与提速 · 火绳枪'],
  ],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '22 台精锐风琴炮（显式含 573 双胶囊，仅 1/6 单弹边界）站桩对 50 名西班牙精锐掷矛手',
    null,
    'b',
    29,
    50,
    ['多弹丸 / 副弹丸', '弹丸追踪与提速 · 火绳枪'],
  ],
  [
    'Portuguese',
    'portuguese-cavalier-gunpowder-bbc',
    '22 台精锐风琴炮（显式含 573 双胶囊，仅 1/6 单弹边界）站桩对 30 名日本重装骑射手',
    null,
    'b',
    29,
    30,
    ['多弹丸 / 副弹丸', '弹丸追踪与提速 · 火绳枪'],
  ],

  // Vikings (18)
  ['Vikings', 'vikings-berserk-skirmisher-siege', '35 名酋长精锐狂战士（自动含生命回复胶囊）站桩对 22 名法兰克游侠', null, 'a', 1, 35, ['生命回复']],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '35 名酋长精锐狂战士（自动含生命回复胶囊）站桩对 50 名法兰克长戟兵', null, 'a', 24, 35, ['生命回复']],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '35 名酋长精锐狂战士（自动含生命回复胶囊）站桩对 50 名西班牙精锐掷矛手', null, 'a', 24, 35, ['生命回复']],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '35 名酋长精锐狂战士（自动含生命回复胶囊）站桩对 42 名不列颠劲弩手', null, 'b', 21, 42, ['生命回复']],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '35 名酋长精锐狂战士（自动含生命回复胶囊）站桩对 42 名日本冠军剑士', null, 'b', 3, 42, ['生命回复']],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '42 名酋长冠军剑士 站桩对 22 名法兰克游侠', null, 'a', 3, 42, []],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '42 名纯无城冠军剑士（不研 463 版）站桩对 22 名法兰克游侠', null, 'b', 2, 22, []],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '27 名酋长 96 血精锐瓦兰吉卫队 站桩对 22 名法兰克游侠', null, 'a', 4, 27, []],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '27 名纯无城 96 血精锐瓦兰吉卫队（不研 463 版）站桩对 22 名法兰克游侠', null, 'a', 2, 27, []],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '27 名酋长精锐瓦兰吉卫队 站桩对 30 名日本重装骑射手', null, 'a', 1, 27, []],
  ['Vikings', 'vikings-berserk-skirmisher-siege', '27 名酋长精锐瓦兰吉卫队 站桩对 42 名日本冠军剑士', null, 'b', 11, 42, []],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '42 名博格斯维加尔劲弩手 站桩对 50 名法兰克长戟兵', null, 'a', 39, 42, []],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '42 名博格斯维加尔劲弩手 拉扯对 50 名法兰克长戟兵', [12.7, false], 'a', 42, 42, []],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '42 名博格斯维加尔劲弩手 拉扯对 42 名日本冠军剑士', [23.9, false], 'a', 41, 42, []],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '42 名纯无城维京劲弩手（不研 49 版）拉扯对 42 名日本冠军剑士', [23.9, false], 'a', 31, 42, []],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '42 名博格斯维加尔劲弩手 站桩对 42 名不列颠劲弩手', null, 'b', 21, 42, []],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '42 名博格斯维加尔劲弩手 站桩对 50 名西班牙精锐掷矛手', null, 'b', 36, 50, []],
  ['Vikings', 'vikings-bogsveigar-arbalest-pikeman', '50 名酋长长枪兵 站桩对 22 名法兰克游侠', null, 'a', 3, 50, []],

  // Danes (18; #1656 起丹麦步兵 .f. 满科技自动勾选哈马思克 1484，产出「失血提高攻击 · 哈马思克」)
  ['Danes', 'danes-jomsviking-so-skirmisher', '37 名精锐约姆斯维京（陆地不触发对船充能提示）站桩对 22 名法兰克游侠', null, 'a', 7, 37, ['失血提高攻击 · 哈马思克']],
  ['Danes', 'danes-jomsviking-so-skirmisher', '37 名精锐约姆斯维京 站桩对 50 名法兰克长戟兵', null, 'a', 22, 37, ['失血提高攻击 · 哈马思克']],
  ['Danes', 'danes-jomsviking-so-skirmisher', '37 名精锐约姆斯维京 站桩对 50 名西班牙精锐掷矛手', null, 'a', 31, 37, ['失血提高攻击 · 哈马思克']],
  ['Danes', 'danes-jomsviking-so-skirmisher', '37 名精锐约姆斯维京 站桩对 30 名日本重装骑射手', null, 'a', 4, 37, ['失血提高攻击 · 哈马思克']],
  ['Danes', 'danes-jomsviking-so-skirmisher', '37 名精锐约姆斯维京 站桩对 42 名不列颠劲弩手', null, 'b', 17, 42, ['失血提高攻击 · 哈马思克']],
  ['Danes', 'danes-jomsviking-so-skirmisher', '37 名精锐约姆斯维京 站桩对 42 名日本冠军剑士', null, 'b', 11, 42, ['失血提高攻击 · 哈马思克']],
  ['Danes', 'danes-jomsviking-so-skirmisher', '27 名丹麦高速精锐瓦兰吉卫队 站桩对 42 名不列颠劲弩手', null, 'a', 1, 27, ['失血提高攻击 · 哈马思克']],
  ['Danes', 'danes-jomsviking-so-skirmisher', '27 名丹麦高速精锐瓦兰吉卫队 站桩对 50 名法兰克长戟兵', null, 'a', 17, 27, ['失血提高攻击 · 哈马思克']],
  ['Danes', 'danes-jomsviking-so-skirmisher', '27 名丹麦高速精锐瓦兰吉卫队 站桩对 50 名西班牙精锐掷矛手', null, 'a', 24, 27, ['失血提高攻击 · 哈马思克']],
  ['Danes', 'danes-jomsviking-so-skirmisher', '10 台北方人之怒重型投石车 站桩对 50 名西班牙精锐掷矛手', null, 'a', 7, 10, ['固有溅射伤害']],
  ['Danes', 'danes-jomsviking-so-skirmisher', '10 台北方人之怒重型投石车 站桩对 42 名不列颠劲弩手', null, 'b', 15, 42, ['固有溅射伤害']],
  ['Danes', 'danes-hmc-jomsviking-ram', '28 名丹麦满科技重装骑马弩兵 站桩对 42 名日本冠军剑士', null, 'a', 10, 28, []],
  ['Danes', 'danes-hmc-jomsviking-ram', '28 名丹麦满科技重装骑马弩兵 拉扯对 42 名日本冠军剑士', [22.4, false], 'a', 26, 28, []],
  ['Danes', 'danes-hmc-jomsviking-ram', '28 名丹麦满科技重装骑马弩兵 站桩对 50 名法兰克长戟兵', null, 'a', 15, 28, []],
  ['Danes', 'danes-hmc-jomsviking-ram', '28 名丹麦满科技重装骑马弩兵 拉扯对 50 名法兰克长戟兵', [17.2, false], 'a', 27, 28, []],
  ['Danes', 'danes-hmc-jomsviking-ram', '28 名丹麦满科技重装骑马弩兵 站桩对 22 名法兰克游侠', null, 'b', 6, 22, []],
  ['Danes', 'danes-hmc-jomsviking-ram', '28 名丹麦满科技重装骑马弩兵 站桩对 42 名不列颠劲弩手', null, 'b', 18, 42, []],
  ['Danes', 'danes-hmc-jomsviking-ram', '28 名丹麦满科技重装骑马弩兵 站桩对 50 名西班牙精锐掷矛手', null, 'b', 40, 50, []],

  // Varangians (27)
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 站桩对 22 名法兰克游侠', null, 'a', 13, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 拉扯对 22 名法兰克游侠', [7.5, false], 'a', 14, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 站桩对 42 名不列颠劲弩手', null, 'a', 8, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 站桩对 42 名日本冠军剑士', null, 'a', 18, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 拉扯对 42 名日本冠军剑士', [16.9, false], 'a', 23, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 站桩对 50 名法兰克长戟兵', null, 'a', 14, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 拉扯对 50 名法兰克长戟兵', [15.0, false], 'a', 23, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 站桩对 50 名西班牙精锐掷矛手', null, 'a', 20, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 站桩对 26 名萨拉森重装骆驼兵', null, 'a', 6, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 拉扯对 26 名萨拉森重装骆驼兵', [5.6, false], 'a', 8, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 站桩对 26 名印度斯坦帝王骆驼兵', null, 'a', 1, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 拉扯对 26 名印度斯坦帝王骆驼兵', [5.6, false], 'a', 6, 23, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 站桩对 35 名意大利精锐热那亚弩手', null, 'b', 27, 35, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '23 名精锐首领 站桩对 30 名日本重装骑射手', null, 'b', 3, 30, []],
  ['Varangians', 'varangians-jarl-hussar-siege', '37 名瓦兰吉 105 血翼骑兵 站桩对 50 名西班牙精锐掷矛手', null, 'a', 30, 37, []],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '27 名哥瑟砍精锐瓦兰吉卫队（满科技含 1474 投斧胶囊）站桩对 22 名法兰克游侠',
    null,
    'a',
    3,
    27,
    ['充能远程攻击 · 哥瑟砍'],
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '27 名哥瑟砍精锐瓦兰吉卫队（满科技含 1474 投斧胶囊）站桩对 42 名不列颠劲弩手',
    null,
    'a',
    5,
    27,
    ['充能远程攻击 · 哥瑟砍'],
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '27 名哥瑟砍精锐瓦兰吉卫队（满科技含 1474 投斧胶囊）站桩对 50 名法兰克长戟兵',
    null,
    'a',
    19,
    27,
    ['充能远程攻击 · 哥瑟砍'],
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '27 名哥瑟砍精锐瓦兰吉卫队（满科技含 1474 投斧胶囊）站桩对 50 名西班牙精锐掷矛手',
    null,
    'a',
    24,
    27,
    ['充能远程攻击 · 哥瑟砍'],
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '27 名哥瑟砍精锐瓦兰吉卫队（满科技含 1474 投斧胶囊）站桩对 30 名日本重装骑射手',
    null,
    'a',
    1,
    27,
    ['充能远程攻击 · 哥瑟砍'],
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '27 名哥瑟砍精锐瓦兰吉卫队（满科技含 1474 投斧胶囊）站桩对 42 名日本冠军剑士',
    null,
    'b',
    11,
    42,
    ['充能远程攻击 · 哥瑟砍'],
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '纯无城 27 名精锐瓦兰吉卫队（不研 1474 版）站桩对 22 名法兰克游侠',
    null,
    'a',
    3,
    27,
    [],
  ],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '28 名瓦兰吉 85 血重装骑马弩兵 拉扯对 42 名日本冠军剑士', [33.1, false], 'a', 26, 28, []],
  ['Varangians', 'varangians-gothikon-vg-skirmisher', '28 名瓦兰吉 85 血重装骑马弩兵 拉扯对 50 名法兰克长戟兵', [24.8, false], 'a', 25, 28, []],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '22 名 150 血文德尔传承重装骑士（满科技含 1473 践踏胶囊）站桩对 50 名西班牙精锐掷矛手',
    null,
    'a',
    19,
    22,
    ['践踏 / 溅射伤害 · 文德尔传承'],
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '22 名 150 血文德尔传承重装骑士（满科技含 1473 践踏胶囊）站桩对 22 名法兰克游侠',
    null,
    'b',
    4,
    22,
    ['践踏 / 溅射伤害 · 文德尔传承'],
  ],
  [
    'Varangians',
    'varangians-gothikon-vg-skirmisher',
    '22 名 150 血文德尔传承重装骑士（满科技含 1473 践踏胶囊）站桩对 42 名日本冠军剑士',
    null,
    'b',
    5,
    42,
    ['践踏 / 溅射伤害 · 文德尔传承'],
  ],
];

describe('Issue 1444 地中海火药与北欧五国单兵站桩、拉扯、血统精准血量与未建模胶囊回归', () => {
  it('全部 119 条单兵链接、v0.100.2 六项基线胶囊与瓦兰吉 team=[] 幂等全通过', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const ctx = makeSimContext(core.techs, trees);

    expect(SINGLE_CASES).toHaveLength(119);
    const seen = new Set<string>();
    for (const [civ, routeId, hint, kiteExpected, outcomeExpected, aliveExpected, initExpected, expectedPills] of SINGLE_CASES) {
      const link = uniqueSingleLink(civ, routeId, hint);
      seen.add(`${routeId}|${link.label}`);
      const kaExpected = kiteExpected !== null;
      const params = paramsOf(link.href);
      const dec = decodeDuelParams(params);
      const kite = decodeDuelKite(params);
      expect([dec.mode, dec.bud, kite.a, kite.b], link.label).toEqual(['r', 3000, kaExpected, false]);

      const specA = parseSide(params.get('a') ?? '', { uid: 1, civ: '', age: 4, techs: 'f', team: [] });
      expect(specA.team, `${link.label} canonical empty team`).toEqual([]);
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
    expect(seen.size).toBe(119);

    // Issue 1445：瓦兰吉人血统 +50% 赋予骑乘 +30 生命精准核验
    for (const [uid, expectedHp] of [
      [2709, 105],
      [441, 105],
      [283, 150],
      [2701, 85],
    ] as const) {
      const side = resolve(ctx, core.unitById, { uid, civ: 'Varangians', age: 4, techs: 'f', team: [] }, 1);
      expect(!isUnavail(side) && side.S.hp, `Varangians u:${uid} HP`).toBe(expectedHp);
    }

    // Issue 1481：瓦兰吉重骑 283 下 team=[] 与 team=[21] 逐字段全等幂等守卫
    const var283Auto = resolve(ctx, core.unitById, { uid: 283, civ: 'Varangians', age: 4, techs: 'f', team: [] }, 1);
    const var283Legacy = resolve(ctx, core.unitById, { uid: 283, civ: 'Varangians', age: 4, techs: 'f', team: [21] }, 1);
    expect(!isUnavail(var283Auto) && !isUnavail(var283Legacy)).toBe(true);
    if (!isUnavail(var283Auto) && !isUnavail(var283Legacy)) {
      expect(var283Legacy.S).toEqual(var283Auto.S);
      expect(var283Legacy.F).toEqual(var283Auto.F);
    }
  });
});
