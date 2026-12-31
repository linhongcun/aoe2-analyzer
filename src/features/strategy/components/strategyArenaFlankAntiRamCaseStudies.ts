/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」8 组固定战例展示映射（issue 2725）。
 * 全部 15 条复跑链来自 strategyArenaFlankAntiRamCases.ts（已校准 issue 2726 多弹丸连射周期）。
 * 主视图严格去 A/B 代号，确定性局禁造 10 局均值，随机局严分另跑 10 局与默认单局（种子 188329）。
 */
import { findFlankAntiRamDuelSpec } from '../../../domain/strategyArenaFlankAntiRamCases';
import {
  ARENA_SAMPLE_NOTE_DETERMINISTIC,
  type StrategyArenaDeterministicCaseStudy,
  type StrategyFlexibleDualSchemeCaseStudy,
} from './strategyCaseStudyTypes';

export type ArenaFlankAntiRamCaseStudy =
  | StrategyArenaDeterministicCaseStudy
  | StrategyFlexibleDualSchemeCaseStudy;

export const ARENA_FLANK_ANTI_RAM_CASE_STUDIES: readonly ArenaFlankAntiRamCaseStudy[] = [
  {
    id: 'R1',
    displayId: '第 1 组',
    sourceKey: 'r1-xbow-baseline',
    question: '城堡纯弓反证：24 弩手能挡 3 轻冲 + 14 弩手吗？',
    premise: [
      '中国城堡 24 名弩手（1,680 资）迎战萨拉森 3 台轻型冲车加 14 名弩手（1,685 资），双方满城堡弓科。',
      '验证常规纯穿刺步弓在等造价下能否独自守住冲车推进。',
    ],
    outcome: {
      kind: 'deterministic-arena',
      winner: '萨拉森攻方胜',
      metricsLines: [
        '耗时 34.90 秒 · 中国弩手全灭 0/24',
        '萨拉森全员存活 17/17（余 736 HP）· 战损比 0.00×',
      ],
      sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
    },
    details: {
      kind: 'deterministic-arena',
      rows: [
        {
          label: '双方编组与费用',
          lines: [
            '中国城堡时代 24 名弩手，1,680 资。',
            '萨拉森城堡时代 3 台轻型冲车加 14 名弩手，1,685 资，仅差 5 资。',
          ],
        },
        {
          label: '双方科技',
          lines: [
            '双方均为箭羽、锥子箭、射手软甲、射手皮甲、弹道学、扳指。',
          ],
        },
        {
          label: '确定性终局',
          lines: [
            '耗时 34.90 秒，萨拉森攻方胜。中国弩手全灭 0/24（损失 1,680 资），萨拉森存活 17/17、余 736 HP（损失 0 资），战损比 0.00×。',
          ],
        },
        {
          label: '对照说明',
          lines: [
            '常规纯弓单箭打轻冲仅 1 伤，推进火力完全被冲车吸收；另测 17 名满科中国弩手拆 3 台空轻冲也需 53.55 秒。',
          ],
        },
        { label: '样本', lines: [ARENA_SAMPLE_NOTE_DETERMINISTIC] },
      ],
    },
    replay: {
      label: '复跑弩手对照',
      ariaLabel: '复跑弩手对照（第 1 组）',
      href: findFlankAntiRamDuelSpec('r1-xbow-baseline').href,
    },
  },
  {
    id: 'R2',
    displayId: '第 2 组',
    sourceKey: 'r2-ratha-vs-chukonu',
    question: '城堡硬拆双主角：战车·近 vs 诸葛弩防 3 轻冲 + 14 弩手谁更稳？',
    premise: [
      '同对萨拉森 3 台轻型冲车加 14 名弩手（1,685 资，满城堡弓科）。',
      '比较孟加拉 14 名近战战车（1,680 资）与中国 22 名诸葛弩（1,650 资）的正面硬拆表现。',
    ],
    outcome: {
      kind: 'dual-scheme',
      schemes: [
        {
          key: 'primary',
          idSuffix: 'primary',
          sampleKind: 'deterministic',
          name: '战车·近战',
          costText: '1,680 资',
          conditionLines: ['孟加拉 14 名战车（近战形态）', '血统、畜牧、二阶攻防与派系'],
          winner: '孟加拉胜',
          metricsLines: ['21.15 秒 · 存 11/14（余 1,192 HP）', '战损比 4.68×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '战车·近战',
          replayAriaLabel: '复跑战车·近战（第 2 组）',
          href: findFlankAntiRamDuelSpec('r2-ratha-melee').href,
        },
        {
          key: 'alt',
          idSuffix: 'alt',
          sampleKind: 'deterministic',
          name: '诸葛弩',
          costText: '1,650 资',
          conditionLines: ['中国 22 名诸葛弩', '满城堡弓科（含连射周期校准）'],
          winner: '中国胜',
          metricsLines: ['24.80 秒 · 存 12/22（余 513 HP）', '战损比 2.25×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '诸葛弩',
          replayAriaLabel: '复跑诸葛弩（第 2 组）',
          href: findFlankAntiRamDuelSpec('r2-chukonu').href,
        },
      ],
    },
    details: {
      kind: 'dual-scheme',
      rows: [
        {
          label: '双方编组与费用',
          lines: [
            '战车·近战：孟加拉 14 名近战战车，1,680 资。诸葛弩：中国 22 名诸葛弩，1,650 资。',
            '对手均为萨拉森 3 台轻型冲车加 14 名弩手，1,685 资。',
          ],
        },
        {
          label: '双方科技',
          lines: [
            '孟加拉用畜牧、锻造、铸铁、箭羽、锥子箭、射手软甲、射手皮甲、血统、派系。',
            '中国与萨拉森均用箭羽、锥子箭、射手软甲、射手皮甲、弹道学、扳指。',
          ],
        },
        {
          label: '确定性结果',
          lines: [
            '战车·近战：21.15 秒孟加拉胜，存 11/14（余 1,192 HP），损失 360 对 1,685 资，战损比 4.68×。',
            '诸葛弩（校准连射周期）：24.80 秒中国胜，存 12/22（余 513 HP），损失 750 对 1,685 资，战损比 2.25×。',
          ],
        },
        {
          label: '胡斯派补充对照',
          lines: [
            '另测波希米亚 9 辆城堡胡斯派战车（大车阵，1,710 资）迎战同组：随机样本另跑 10 局波希米亚 10 胜 0 负，均时 43.91 秒（41.75–46.25 秒），均存 8.0/9，战损比 8.87×（默认单局 43.90 秒，存 8/9，588 次掷骰）。集群集火稳胜，忌 1v1 贴脸站桩。',
          ],
        },
      ],
    },
  },
  {
    id: 'R3',
    displayId: '第 3 组',
    sourceKey: 'r3-mangudai-kite-vs-stand',
    question: '城堡蒙古突骑：14 突骑防 3 轻冲 + 14 弩手，拉扯和站桩差多少？',
    premise: [
      '蒙古城堡 14 名蒙古突骑（1,680 资）迎战萨拉森 3 台轻型冲车加 14 名弩手（1,685 资）。',
      '兵力与科技完全一致，仅切换拉扯与站桩操作。',
    ],
    outcome: {
      kind: 'dual-scheme',
      schemes: [
        {
          key: 'primary',
          idSuffix: 'primary',
          sampleKind: 'deterministic',
          name: '突骑拉扯',
          costText: '1,680 资',
          conditionLines: ['蒙古 14 名突骑 · 开启拉扯', '满城堡骑射科技'],
          winner: '蒙古胜',
          metricsLines: ['53.55 秒 · 存 3/14（余 195 HP）', '战损比 1.28×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '突骑拉扯',
          replayAriaLabel: '复跑突骑拉扯（第 3 组）',
          href: findFlankAntiRamDuelSpec('r3-mangudai-kite').href,
        },
        {
          key: 'alt',
          idSuffix: 'alt',
          sampleKind: 'deterministic',
          name: '突骑站桩',
          costText: '1,680 资',
          conditionLines: ['蒙古 14 名突骑 · 关闭拉扯', '满城堡骑射科技'],
          winner: '萨拉森攻方胜',
          metricsLines: ['41.00 秒 · 突骑全灭 0/14', '萨拉森余 8/17（274 HP）· 战损比 0.67×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '突骑站桩',
          replayAriaLabel: '复跑突骑站桩（第 3 组）',
          href: findFlankAntiRamDuelSpec('r3-mangudai-stand').href,
        },
      ],
    },
    details: {
      kind: 'dual-scheme',
      rows: [
        {
          label: '双方编组与费用',
          lines: [
            '蒙古城堡时代 14 名蒙古突骑，1,680 资。萨拉森城堡时代 3 台轻型冲车加 14 名弩手，1,685 资。',
          ],
        },
        {
          label: '双方科技',
          lines: [
            '蒙古用畜牧、弹道学、箭羽、锥子箭、射手软甲、射手皮甲、血统、扳指。',
            '萨拉森用箭羽、锥子箭、射手软甲、射手皮甲、弹道学、扳指。',
          ],
        },
        {
          label: '拉扯与站桩对照',
          lines: [
            '拉扯：53.55 秒蒙古胜，存 3/14（余 195 HP），战损比 1.28×。',
            '站桩：41.00 秒萨拉森攻方胜，蒙古全灭 0/14，萨拉森余 8/17（274 HP），战损比 0.67×。',
          ],
        },
      ],
    },
  },
  {
    id: 'R4',
    displayId: '第 4 组',
    sourceKey: 'r4-garrison-rams',
    question: '城堡驻兵冲车：防 3 轻冲（各驻 4 长枪），战车·近与突骑拉扯怎么打？',
    premise: [
      '对手为萨拉森 3 台轻型冲车，每台满驻 4 名长枪兵（总 1,425 资，二阶步兵攻防与护卫、纵火）。',
      '比较孟加拉 10 名近战战车（1,200 资）与蒙古 10 名突骑拉扯（1,200 资）。',
    ],
    outcome: {
      kind: 'dual-scheme',
      schemes: [
        {
          key: 'primary',
          idSuffix: 'primary',
          sampleKind: 'deterministic',
          name: '战车·近战',
          costText: '1,200 资',
          conditionLines: ['孟加拉 10 名近战战车', '顶住弹出长枪硬拆'],
          winner: '孟加拉胜',
          metricsLines: ['23.75 秒 · 存 8/10（余 472 HP）', '战损比 5.94×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '战车·近战',
          replayAriaLabel: '复跑战车·近战（第 4 组）',
          href: findFlankAntiRamDuelSpec('r4-ratha-gar').href,
        },
        {
          key: 'alt',
          idSuffix: 'alt',
          sampleKind: 'deterministic',
          name: '突骑拉扯',
          costText: '1,200 资',
          conditionLines: ['蒙古 10 名突骑 · 开启拉扯', '拆车后风筝弹出长枪'],
          winner: '蒙古零损胜',
          metricsLines: ['44.15 秒 · 全员存活 10/10（余 800 HP）', '损失 0 对 1,425 资'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '突骑拉扯',
          replayAriaLabel: '复跑突骑拉扯（第 4 组）',
          href: findFlankAntiRamDuelSpec('r4-mangudai-gar').href,
        },
      ],
    },
    details: {
      kind: 'dual-scheme',
      rows: [
        {
          label: '双方编组与费用',
          lines: [
            '孟加拉 10 名近战战车与蒙古 10 名突骑均为 1,200 资。',
            '萨拉森 3 台轻型冲车各驻 4 名长枪兵（共 15 实体），总造价 1,425 资。',
          ],
        },
        {
          label: '双方科技',
          lines: [
            '孟加拉用畜牧、锻造、铸铁、箭羽、锥子箭、射手软甲、射手皮甲、血统、派系。',
            '蒙古用畜牧、弹道学、箭羽、锥子箭、射手软甲、射手皮甲、血统、扳指。',
            '萨拉森用锻造、铸铁、步兵鳞甲、步兵锁甲、护卫、纵火。',
          ],
        },
        {
          label: '16 诸葛弩校准对照',
          lines: [
            '另测中国 16 名满科城堡诸葛弩（1,200 资，计入连射周期校准）迎战同组：站桩确定性中国零损胜，耗时 24.10 秒，全存 16/16（余 626 HP）；开启拉扯同样零损胜，耗时 26.85 秒，全存 16/16（余 720 HP）。',
          ],
        },
      ],
    },
  },
  {
    id: 'R5',
    displayId: '第 5 组',
    sourceKey: 'r5-imp-siege-ram-arb',
    question: '帝王重冲 + 劲弩：防 5 重冲 + 25 劲弩，精锐战车·近与精锐突骑拉扯谁更稳？',
    premise: [
      '对手为萨拉森帝王 5 台重型冲车加 25 名劲弩手（2,925 资，满帝王弓科与攻城技师）。',
      '比较孟加拉 25 名精锐近战战车（3,000 资）与蒙古 25 名精锐突骑拉扯（3,000 资）。',
    ],
    outcome: {
      kind: 'dual-scheme',
      schemes: [
        {
          key: 'primary',
          idSuffix: 'primary',
          sampleKind: 'deterministic',
          name: '精锐战车·近战',
          costText: '3,000 资',
          conditionLines: ['孟加拉 25 名精锐战车（近战）', '满帝王双形态科技'],
          winner: '孟加拉胜',
          metricsLines: ['31.25 秒 · 存 20/25（余 2,295 HP）', '战损比 4.88×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '精锐战车·近战',
          replayAriaLabel: '复跑精锐战车·近战（第 5 组）',
          href: findFlankAntiRamDuelSpec('r5-elite-ratha-arb').href,
        },
        {
          key: 'alt',
          idSuffix: 'alt',
          sampleKind: 'deterministic',
          name: '精锐突骑拉扯',
          costText: '3,000 资',
          conditionLines: ['蒙古 25 名精锐突骑 · 开启拉扯', '满帝王骑射科技（缺射手锁甲）'],
          winner: '蒙古胜',
          metricsLines: ['45.70 秒 · 存 8/25（余 541 HP）', '战损比 1.43×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '精锐突骑拉扯',
          replayAriaLabel: '复跑精锐突骑拉扯（第 5 组）',
          href: findFlankAntiRamDuelSpec('r5-elite-mangudai-arb').href,
        },
      ],
    },
    details: {
      kind: 'dual-scheme',
      rows: [
        {
          label: '双方编组与费用',
          lines: [
            '孟加拉 25 名精锐近战战车与蒙古 25 名精锐突骑均为 3,000 资。',
            '萨拉森 5 台重型冲车加 25 名劲弩手，2,925 资。',
          ],
        },
        {
          label: '双方科技',
          lines: [
            '孟加拉用畜牧、锻造、铸铁、鼓风炉、箭羽、锥子箭、护腕、射手软甲、射手皮甲、射手锁甲、血统、派系。',
            '蒙古用畜牧、化学、弹道学、箭羽、锥子箭、护腕、射手软甲、射手皮甲、血统、帕提亚战术、扳指。',
            '萨拉森用化学、弹道学、箭羽、锥子箭、护腕、射手软甲、射手皮甲、射手锁甲、攻城技师、扳指。',
          ],
        },
        {
          label: '40 精锐诸葛弩翻负边界',
          lines: [
            '重冲近甲升至 −1 且计入连射间隔校准后，另测中国 40 名满科精锐诸葛弩（3,000 资）迎战同组 5 重冲加 25 劲弩：确定性萨拉森攻方胜，耗时 37.75 秒，诸葛弩全灭 0/40，对手存活 26/30（余 1,040 HP），战损比 0.31×。',
          ],
        },
      ],
    },
  },
  {
    id: 'R6',
    displayId: '第 6 组',
    sourceKey: 'r6-imp-siege-ram-paladin',
    question: '帝王重冲 + 游侠：防 5 重冲 + 20 游侠，精锐战车·近与精锐突骑拉扯能顶住吗？',
    premise: [
      '对手为匈奴帝王 5 台重型冲车加 20 名满科游侠（3,875 资）。',
      '比较孟加拉 32 名精锐近战战车（3,840 资）与蒙古 32 名精锐突骑拉扯（3,840 资）。',
    ],
    outcome: {
      kind: 'dual-scheme',
      schemes: [
        {
          key: 'primary',
          idSuffix: 'primary',
          sampleKind: 'deterministic',
          name: '精锐战车·近战',
          costText: '3,840 资',
          conditionLines: ['孟加拉 32 名精锐战车（近战）', '满帝王双形态科技'],
          winner: '孟加拉胜',
          metricsLines: ['29.45 秒 · 存 26/32（余 1,787 HP）', '战损比 5.38×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '精锐战车·近战',
          replayAriaLabel: '复跑精锐战车·近战（第 6 组）',
          href: findFlankAntiRamDuelSpec('r6-elite-ratha-pal').href,
        },
        {
          key: 'alt',
          idSuffix: 'alt',
          sampleKind: 'deterministic',
          name: '精锐突骑拉扯',
          costText: '3,840 资',
          conditionLines: ['蒙古 32 名精锐突骑 · 开启拉扯', '满帝王骑射科技'],
          winner: '蒙古胜',
          metricsLines: ['65.35 秒 · 存 20/32（余 1,362 HP）', '战损比 2.69×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '精锐突骑拉扯',
          replayAriaLabel: '复跑精锐突骑拉扯（第 6 组）',
          href: findFlankAntiRamDuelSpec('r6-elite-mangudai-pal').href,
        },
      ],
    },
    details: {
      kind: 'dual-scheme',
      rows: [
        {
          label: '双方编组与费用',
          lines: [
            '孟加拉 32 名精锐近战战车与蒙古 32 名精锐突骑均为 3,840 资。',
            '匈奴 5 台重型冲车加 20 名游侠，3,875 资。',
          ],
        },
        {
          label: '双方科技',
          lines: [
            '孟加拉与蒙古科技同第 5 组。',
            '匈奴用畜牧、锻造、铸铁、鼓风炉、骑兵鳞甲、骑兵锁甲、骑兵板甲、血统。',
          ],
        },
        {
          label: '确定性结果',
          lines: [
            '精锐战车·近战：29.45 秒孟加拉胜，存 26/32（余 1,787 HP），战损比 5.38×。',
            '精锐突骑拉扯：65.35 秒蒙古胜，存 20/32（余 1,362 HP），战损比 2.69×。',
          ],
        },
      ],
    },
  },
  {
    id: 'R7',
    displayId: '第 7 组',
    sourceKey: 'r7-ratha-stance-halb',
    question: '战车切形生死线：20 精锐战车打 40 长戟，切远拉扯和留近硬撞差多少？',
    premise: [
      '孟加拉帝王 20 名精锐战车（2,400 资）对阵中国 40 名满科长戟兵（2,400 资）。',
      '远近战分局实测，不模拟战中切换；切远拉扯因缺扳指存在命中掷骰，留近硬撞为确定性样本。',
    ],
    outcome: {
      kind: 'dual-scheme',
      schemes: [
        {
          key: 'primary',
          idSuffix: 'primary',
          sampleKind: 'monte-carlo',
          name: '切远拉扯',
          costText: '2,400 资',
          conditionLines: ['孟加拉 20 名精锐战车（远程）· 开启拉扯', '满帝王远程科技（缺扳指）'],
          sampleNote: '另跑 10 局（不含默认局）',
          sides: [
            { winner: '孟加拉', wins: 10, runs: 10 },
            { winner: '中国', wins: 0, runs: 10 },
          ],
          avgSurvivors: ['均存 19.5/20', '均存 0.0/40'],
          batchMetricsLine: '均时 38.25 秒 · 战损比 40.00×',
          defaultSingleSeed: 188329,
          defaultSingleText: '孟加拉胜 39.10 秒 · 存 18/20 · 10.00× · 433 次掷骰',
          replayLabel: '复跑',
          replaySchemeText: '切远拉扯',
          replayAriaLabel: '复跑切远拉扯（第 7 组）',
          href: findFlankAntiRamDuelSpec('r7-ratha-ranged-kite').href,
        },
        {
          key: 'alt',
          idSuffix: 'alt',
          sampleKind: 'deterministic',
          name: '留近硬撞',
          costText: '2,400 资',
          conditionLines: ['孟加拉 20 名精锐战车（近战）', '未切远程直撞长戟阵'],
          winner: '中国长戟胜',
          metricsLines: ['10.35 秒 · 战车全灭 0/20', '长戟余 35/40（1,273 HP）· 战损比 0.13×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '留近硬撞',
          replayAriaLabel: '复跑留近硬撞（第 7 组）',
          href: findFlankAntiRamDuelSpec('r7-ratha-melee-halb').href,
        },
      ],
    },
    details: {
      kind: 'dual-scheme',
      rows: [
        {
          label: '双方编组与费用',
          lines: [
            '孟加拉帝王时代 20 名精锐战车（远程或近战形态），2,400 资。中国帝王时代 40 名长戟兵，2,400 资。',
          ],
        },
        {
          label: '双方科技',
          lines: [
            '切远拉扯用畜牧、化学、弹道学、箭羽、锥子箭、护腕、射手软甲、射手皮甲、射手锁甲、血统、派系。',
            '留近硬撞用畜牧、锻造、铸铁、鼓风炉、箭羽、锥子箭、护腕、射手软甲、射手皮甲、射手锁甲、血统、派系。',
            '中国用锻造、铸铁、鼓风炉、步兵鳞甲、步兵锁甲、步兵板甲、护卫、纵火。',
          ],
        },
        {
          label: '切远随机与留近确定性',
          lines: [
            '切远拉扯另跑 10 局（不含默认局）：孟加拉 10 胜 0 负，均时 38.25 秒（35.70–43.05 秒），均存 19.5/20，战损比 40.00×。',
            '默认单局（种子 188329）：孟加拉胜，39.10 秒，存 18/20（余 2,286 HP），战损比 10.00×，433 次掷骰。',
            '留近硬撞（确定性）：10.35 秒中国长戟胜，战车全灭 0/20，长戟余 35/40（余 1,273 HP），战损比 0.13×。',
          ],
        },
        {
          label: '反掷矛切近对照',
          lines: [
            '面对 40 名精锐掷矛兵时局面完全相反：切近战确定性胜出（战损比 3.33×），留远程则 10 局全败（战损比 0.27×）。',
          ],
        },
      ],
    },
  },
  {
    id: 'R8',
    displayId: '第 8 组',
    sourceKey: 'r8-mangudai-vs-arbs',
    question: '突骑缺锁甲短板：20 精锐突骑对 34 劲弩，不拉扯站桩能赢吗？',
    premise: [
      '蒙古帝王 20 名精锐突骑（2,400 资，缺射手锁甲）对阵萨拉森 34 名满科劲弩手（2,380 资）。',
      '验证纯远程对射且无冲车吸收时，突骑缺锁甲对站桩与拉扯的影响。',
    ],
    outcome: {
      kind: 'dual-scheme',
      schemes: [
        {
          key: 'primary',
          idSuffix: 'primary',
          sampleKind: 'deterministic',
          name: '突骑拉扯',
          costText: '2,400 资',
          conditionLines: ['蒙古 20 名精锐突骑 · 开启拉扯', '满帝王骑射科技（缺射手锁甲）'],
          winner: '蒙古胜',
          metricsLines: ['33.25 秒 · 存 6/20（余 396 HP）', '战损比 1.42×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '突骑拉扯',
          replayAriaLabel: '复跑突骑拉扯（第 8 组）',
          href: findFlankAntiRamDuelSpec('r8-mangudai-arb-kite').href,
        },
        {
          key: 'alt',
          idSuffix: 'alt',
          sampleKind: 'deterministic',
          name: '突骑站桩',
          costText: '2,400 资',
          conditionLines: ['蒙古 20 名精锐突骑 · 关闭拉扯', '满帝王骑射科技（缺射手锁甲）'],
          winner: '萨拉森劲弩胜',
          metricsLines: ['29.45 秒 · 突骑全灭 0/20', '劲弩余 10/34（336 HP）· 战损比 0.70×'],
          sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
          replayLabel: '复跑',
          replaySchemeText: '突骑站桩',
          replayAriaLabel: '复跑突骑站桩（第 8 组）',
          href: findFlankAntiRamDuelSpec('r8-mangudai-arb-stand').href,
        },
      ],
    },
    details: {
      kind: 'dual-scheme',
      rows: [
        {
          label: '双方编组与费用',
          lines: [
            '蒙古帝王时代 20 名精锐突骑，2,400 资。萨拉森帝王时代 34 名劲弩手，2,380 资。',
          ],
        },
        {
          label: '双方科技',
          lines: [
            '蒙古用畜牧、化学、弹道学、箭羽、锥子箭、护腕、射手软甲、射手皮甲、血统、帕提亚战术、扳指。',
            '萨拉森用化学、弹道学、箭羽、锥子箭、护腕、射手软甲、射手皮甲、射手锁甲、扳指。',
          ],
        },
        {
          label: '确定性结果',
          lines: [
            '拉扯：33.25 秒蒙古胜，存 6/20（余 396 HP），战损比 1.42×。',
            '站桩：29.45 秒萨拉森劲弩胜，突骑全灭 0/20，劲弩余 10/34（余 336 HP），战损比 0.70×。',
          ],
        },
      ],
    },
  },
];
