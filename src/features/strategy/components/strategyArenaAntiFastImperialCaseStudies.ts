/**
 * 竞技场反直帝 5 组固定战例展示映射（issue 2695）。
 * 仅引用 ANTI_FI_DUEL_CASES 的稳定 key 与原 href()，第 3 组复用 monte-carlo 结局，其余为 deterministic-siege。
 */
import { ANTI_FI_DUEL_CASES } from '../../../domain/strategyArenaAntiFastImperialMatrix';
import {
  ARENA_SAMPLE_NOTE_DETERMINISTIC,
  ARENA_SAMPLE_NOTE_MONTE_CARLO,
  requireSourceCase,
  type StrategyArenaMonteCarloCaseStudy,
  type StrategyDeterministicSiegeCaseStudy,
} from './strategyCaseStudyTypes';

export type ArenaAntiFiCaseStudy = StrategyArenaMonteCarloCaseStudy | StrategyDeterministicSiegeCaseStudy;

export const ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES: readonly ArenaAntiFiCaseStudy[] = [
  {
    id: '1',
    displayId: '第 1 组',
    sourceKey: 'tarkan-tc',
    question: '匈奴答刺罕拆土耳其锥子箭城镇中心，能拆掉并打赢吗？',
    premise: [
      '匈奴 8 名答刺罕，血统、畜牧、二阶攻防，960 资。',
      '土耳其城堡城镇中心驻 10 民，箭羽、锥子箭。',
    ],
    outcome: {
      kind: 'deterministic-siege',
      buildingLabel: '建筑状态',
      buildingHeadline: '城镇中心倒塌',
      buildingLines: ['55.90 秒', '答刺罕受 540 箭伤'],
      endLabel: '终局与幸存',
      endHeadline: '匈奴答刺罕胜',
      endLines: ['70.85 秒', '活 4/8，余 372 HP'],
      sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
    },
    details: {
      kind: 'deterministic-siege',
      rows: [
        {
          label: '双方编组与费用',
          lines: ['匈奴城堡时代 8 名答刺罕骑兵，960 资。土耳其城堡时代城镇中心，驻 10 民，箭羽、锥子箭。'],
        },
        {
          label: '双方科技',
          lines: ['匈奴用畜牧、锻造、铸铁、骑兵鳞甲、骑兵锁甲、血统。', '土耳其用箭羽、锥子箭。'],
        },
        {
          label: '拆城与终局',
          lines: ['城镇中心 55.90 秒倒塌，答刺罕受 540 箭伤。70.85 秒匈奴胜，答刺罕活 4/8，余 372 HP。'],
        },
        {
          label: '无箭羽对照',
          lines: ['城镇中心 46.10 秒倒塌，55.65 秒终局，答刺罕活 7/8。'],
        },
        { label: '样本', lines: [ARENA_SAMPLE_NOTE_DETERMINISTIC] },
      ],
    },
    replay: {
      label: '带入单位 PK',
      ariaLabel: '带入单位 PK（第 1 组）',
      href: requireSourceCase(ANTI_FI_DUEL_CASES, 'tarkan-tc').href,
    },
  },
  {
    id: '2',
    displayId: '第 2 组',
    sourceKey: 'knight-tc',
    question: '同升级匈奴骑士多花 120 资，能拆土耳其锥子箭城镇中心吗？',
    premise: [
      '匈奴 8 名骑士，血统、畜牧、二阶攻防，1,080 资。',
      '土耳其城堡城镇中心驻 10 民，箭羽、锥子箭。',
    ],
    outcome: {
      kind: 'deterministic-siege',
      buildingLabel: '建筑状态',
      buildingHeadline: '城镇中心未倒',
      buildingLines: ['余 1,149/2,400 HP', '造伤 960'],
      endLabel: '终局与幸存',
      endHeadline: '土耳其守方胜',
      endLines: ['64.95 秒', '骑士全灭 0/8', '守方 10 民零损'],
      warningLine: '同升级比答刺罕多花 120 资，仍未拆城。',
      sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
    },
    details: {
      kind: 'deterministic-siege',
      rows: [
        {
          label: '双方编组与费用',
          lines: ['匈奴城堡时代 8 名骑士，1,080 资。土耳其城堡时代城镇中心，驻 10 民，箭羽、锥子箭。'],
        },
        {
          label: '双方科技',
          lines: ['匈奴用畜牧、锻造、铸铁、骑兵鳞甲、骑兵锁甲、血统。', '土耳其用箭羽、锥子箭。'],
        },
        {
          label: '建筑与终局',
          lines: ['城镇中心未倒，余 1,149/2,400 HP，造伤 960。64.95 秒土耳其守方胜，骑士全灭 0/8，守方 10 民零损。'],
        },
        {
          label: '同升级对照',
          lines: ['第 1 组答刺罕花 960 资拆掉城镇中心。骑士多花 120 资仍未拆掉。'],
        },
        { label: '样本', lines: [ARENA_SAMPLE_NOTE_DETERMINISTIC] },
      ],
    },
    replay: {
      label: '带入单位 PK',
      ariaLabel: '带入单位 PK（第 2 组）',
      href: requireSourceCase(ANTI_FI_DUEL_CASES, 'knight-tc').href,
    },
  },
  {
    id: '3',
    displayId: '第 3 组',
    sourceKey: 'tarkan-gunpowder',
    question: '匈奴答刺罕突袭刚到帝王的土耳其火枪推炮，能打赢吗？',
    premise: [
      '随机交战 · 无建筑目标',
      '匈奴 8 名答刺罕，满城堡科技，960 资。',
      '土耳其帝王 8 火枪手、1 手推炮，无额外护甲，1,210 资。',
    ],
    outcome: {
      kind: 'monte-carlo',
      sides: [
        { winner: '匈奴答刺罕', wins: 10, runs: 10 },
        { winner: '土耳其', wins: 0, runs: 10 },
      ],
      metricsLine: '答刺罕均活 6.8/8，均时 28.65 秒',
      sampleNote: ARENA_SAMPLE_NOTE_MONTE_CARLO,
    },
    details: {
      kind: 'monte-carlo-arena',
      defaultSingleSeed: 188329,
      batch10Result: '匈奴答刺罕 10 胜，土耳其 0 胜。均时 28.65 秒（27.10–31.40 秒），答刺罕均活 6.8/8（5–8）。',
      rows: [
        {
          label: '双方编组与费用',
          lines: ['匈奴城堡时代 8 名答刺罕骑兵，960 资。土耳其帝王时代 8 火枪手、1 手推炮，1,210 资。相差 250 资。'],
        },
        {
          label: '双方科技',
          lines: ['匈奴用畜牧、锻造、铸铁、骑兵鳞甲、骑兵锁甲、血统。', '土耳其无额外护甲，已移除无效化学科技。'],
        },
        {
          label: '默认单局 · 种子 188329',
          lines: ['无建筑目标，38 次掷骰。27.70 秒匈奴答刺罕胜，活 7/8，余 594 HP。'],
        },
        {
          label: '另跑 10 局随机模拟（不含默认局）',
          lines: ['匈奴答刺罕 10 胜，土耳其 0 胜。均时 28.65 秒（27.10–31.40 秒），答刺罕均活 6.8/8（5–8）。'],
        },
        { label: '统计口径', lines: ['随机命中交战，默认单局不并入 10 局均值。'] },
      ],
    },
    replay: {
      label: '带入单位 PK',
      ariaLabel: '带入单位 PK（第 3 组）',
      href: requireSourceCase(ANTI_FI_DUEL_CASES, 'tarkan-gunpowder').href,
    },
  },
  {
    id: '4',
    displayId: '第 4 组',
    sourceKey: 'korea-tower-blind',
    question: '高丽封建裸塔驻 5 民，挡得住土耳其 10 民强拆吗？',
    premise: ['高丽封建瞭望箭塔驻 5 民，无近射孔。土耳其 10 名村民有织布机。'],
    outcome: {
      kind: 'deterministic-siege',
      buildingLabel: '建筑状态',
      buildingHeadline: '箭塔倒塌',
      buildingLines: ['29.90 秒', '进入盲区前仅造 74.5 伤'],
      endLabel: '终局与幸存',
      endHeadline: '土耳其村民胜',
      endLines: ['40.45 秒', '守塔方全灭 0/6', '土耳其活 9/10'],
      warningLine: '无近射孔有 1 格盲区，单塔必须贴脚木墙或双塔互保。',
      sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
    },
    details: {
      kind: 'deterministic-siege',
      rows: [
        {
          label: '双方编组',
          lines: ['高丽封建时代 1 座瞭望箭塔，驻 5 民。土耳其封建时代 10 名村民。'],
        },
        {
          label: '双方科技',
          lines: ['高丽无近射孔。土耳其用织布机。'],
        },
        {
          label: '建筑与终局',
          lines: ['进 1 格盲区前箭塔仅造约 75 伤，精确值为 74.5 伤。箭塔 29.90 秒倒塌，40.45 秒土耳其村民胜，活 9/10。'],
        },
        {
          label: '守塔方统计',
          lines: ['高丽全灭 0/6，含 1 塔和 5 名驻民。单塔必须贴脚木墙或双塔互保。'],
        },
        { label: '样本', lines: [ARENA_SAMPLE_NOTE_DETERMINISTIC] },
      ],
    },
    replay: {
      label: '带入单位 PK',
      ariaLabel: '带入单位 PK（第 4 组）',
      href: requireSourceCase(ANTI_FI_DUEL_CASES, 'korea-tower-blind').href,
    },
  },
  {
    id: '5',
    displayId: '第 5 组',
    sourceKey: 'bengali-elephant-tc',
    question: '孟加拉战象无护航拆土耳其城镇中心，拆完能活吗？',
    premise: [
      '孟加拉城堡 3 头装甲战象，无护航，二阶防，645 资。',
      '土耳其城堡城镇中心驻 10 民，箭羽、锥子箭。',
    ],
    outcome: {
      kind: 'deterministic-siege',
      buildingLabel: '建筑状态',
      buildingHeadline: '城镇中心倒塌',
      buildingLines: ['39.00 秒', '战象仅受 181 箭伤'],
      endLabel: '终局与幸存',
      endHeadline: '土耳其守方胜',
      endLines: ['66.55 秒', '战象全灭 0/3', '出驻村民活 9/10'],
      warningLine: '战象被出驻村民反砍全灭，拆城必须配近战护航。',
      sampleNote: ARENA_SAMPLE_NOTE_DETERMINISTIC,
    },
    details: {
      kind: 'deterministic-siege',
      rows: [
        {
          label: '双方编组与费用',
          lines: ['孟加拉城堡时代 3 头装甲战象，645 资，无护航。土耳其城堡时代城镇中心，驻 10 民，箭羽、锥子箭。'],
        },
        {
          label: '双方科技',
          lines: ['孟加拉用骑兵鳞甲、骑兵锁甲。', '土耳其用箭羽、锥子箭。'],
        },
        {
          label: '拆城与终局',
          lines: ['城镇中心 39.00 秒倒塌，战象仅受 181 箭伤。66.55 秒土耳其守方胜，出驻村民活 9/10。'],
        },
        {
          label: '护航条件',
          lines: ['战象拆城后被 10 名出驻村民反砍全灭，剩 0/3。必须配近战护航。'],
        },
        { label: '样本', lines: [ARENA_SAMPLE_NOTE_DETERMINISTIC] },
      ],
    },
    replay: {
      label: '带入单位 PK',
      ariaLabel: '带入单位 PK（第 5 组）',
      href: requireSourceCase(ANTI_FI_DUEL_CASES, 'bengali-elephant-tc').href,
    },
  },
];
