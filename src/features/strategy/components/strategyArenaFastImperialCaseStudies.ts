/**
 * 竞技场直帝 2 组双方案固定战例展示映射（issue 2695）。
 * 仅引用 FAST_IMPERIAL_SELF_CHECK_SCENARIOS 的稳定 key 与 primaryHref / altHref，不改动源样本或战斗数据。
 */
import { FAST_IMPERIAL_SELF_CHECK_SCENARIOS } from '../../../domain/strategyArenaFastImperialEco';
import {
  ARENA_SAMPLE_NOTE_MONTE_CARLO,
  requireSourceCase,
  type StrategyDualSchemeCaseStudy,
} from './strategyCaseStudyTypes';

const screenSrc = requireSourceCase(FAST_IMPERIAL_SELF_CHECK_SCENARIOS, 'screen');
const techSrc = requireSourceCase(FAST_IMPERIAL_SELF_CHECK_SCENARIOS, 'tech');

export const ARENA_FAST_IMPERIAL_CASE_STUDIES: readonly StrategyDualSchemeCaseStudy[] = [
  {
    id: '1',
    displayId: '第 1 组',
    sourceKey: 'screen',
    groupLabel: '配兵自检 · 护炮前排',
    question: '土耳其火枪推炮打西班牙轻骑轻投，加翼骑护炮有用吗？',
    premise: [
      '土耳其帝王对西班牙城堡。对手 16 轻骑、4 轻投，满城堡骑科，约 2,460 资。',
      '兵种、科技和造价都不同，差异不能全归因于前排。',
    ],
    outcome: {
      kind: 'dual-scheme-monte-carlo',
      sampleNote: ARENA_SAMPLE_NOTE_MONTE_CARLO,
      schemes: [
        {
          key: 'primary',
          idSuffix: 'primary',
          name: '护炮',
          costText: '约 2,490 资',
          conditionLines: ['8 翼骑、10 火枪、2 炮', '二级弓甲、骑兵攻防、血统、畜牧'],
          sides: [
            { winner: '土耳其', wins: 6, runs: 10 },
            { winner: '西班牙', wins: 4, runs: 10 },
          ],
          avgSurvivors: ['均存 1.2', '均存 0.8'],
          defaultSingleText: '土耳其胜 37.35 秒',
          replayLabel: '带入单位 PK',
          replaySchemeText: '（护炮）',
          replayAriaLabel: '带入单位 PK（护炮）',
          href: screenSrc.primaryHref,
        },
        {
          key: 'alt',
          idSuffix: 'alt',
          name: '无前排',
          costText: '约 2,515 资',
          conditionLines: ['17 火枪、2 炮', '仅火枪二级弓甲，无骑兵科技'],
          sides: [
            { winner: '土耳其', wins: 2, runs: 10 },
            { winner: '西班牙', wins: 8, runs: 10 },
          ],
          avgSurvivors: ['均存 0.4', '均存 1.5'],
          defaultSingleText: '土耳其胜 30.50 秒',
          replayLabel: '带入单位 PK',
          replaySchemeText: '（无前排）',
          replayAriaLabel: '带入单位 PK（无前排）',
          href: screenSrc.altHref,
        },
      ],
    },
    details: {
      kind: 'dual-scheme-monte-carlo',
      rows: [
        {
          label: '双方编组',
          lines: [
            '土耳其帝王时代，护炮用 8 翼骑、10 火枪手、2 手推炮，无前排用 17 火枪手、2 手推炮。',
            '西班牙城堡时代，16 轻骑、4 轻投。',
          ],
        },
        {
          label: '双方科技',
          lines: [
            '护炮用锻造、铸铁、骑兵鳞甲、骑兵锁甲、射手软甲、射手皮甲、血统、畜牧。',
            '无前排仅用射手软甲、射手皮甲。',
            '西班牙用锻造、铸铁、骑兵鳞甲、骑兵锁甲、血统、畜牧。',
          ],
        },
        {
          label: '近似造价',
          lines: ['护炮 2,490 资，无前排 2,515 资，比西班牙 2,460 资分别多 30 资、55 资。无前排比护炮多 25 资。'],
        },
        {
          label: '默认单局 · 种子 188329',
          lines: [
            '护炮 · 37.35 秒，土耳其胜。土耳其剩 2/20，西班牙剩 0/20。',
            '无前排 · 30.50 秒，土耳其胜。土耳其剩 2/19，西班牙剩 0/20。',
          ],
        },
        {
          label: '另跑 10 局随机模拟（不含默认局）',
          lines: [
            '护炮 · 土耳其 6 胜，均存 1.2。西班牙 4 胜，均存 0.8。',
            '无前排 · 土耳其 2 胜，均存 0.4。西班牙 8 胜，均存 1.5。',
          ],
        },
        {
          label: '如何读这组结果',
          lines: ['兵种、科技和造价都不同，差异不能全归因于前排。默认单局不计入 10 局，样本不代表实战胜率。'],
        },
      ],
    },
  },
  {
    id: '2',
    displayId: '第 2 组',
    sourceKey: 'tech',
    groupLabel: '科技自检 · 前排科技',
    question: '土耳其翼骑火枪打西班牙骑士，能省前排科技吗？',
    premise: [
      '土耳其帝王 10 翼骑、10 火枪，约 1,750 资。西班牙城堡 11 骑士，满城堡骑科，约 1,485 资。',
      '只变土耳其科技。配兵不变，造价仍差 265 资。',
    ],
    outcome: {
      kind: 'dual-scheme-monte-carlo',
      sampleNote: ARENA_SAMPLE_NOTE_MONTE_CARLO,
      schemes: [
        {
          key: 'primary',
          idSuffix: 'primary',
          name: '满科技',
          conditionLines: ['满城堡骑科', '火枪二级弓甲'],
          sides: [
            { winner: '土耳其', wins: 10, runs: 10 },
            { winner: '西班牙', wins: 0, runs: 10 },
          ],
          avgSurvivors: ['均存 7.9', '均存 0.0'],
          defaultSingleText: '土耳其胜 43.90 秒',
          replayLabel: '带入单位 PK',
          replaySchemeText: '（满科技）',
          replayAriaLabel: '带入单位 PK（满科技）',
          href: techSrc.primaryHref,
        },
        {
          key: 'alt',
          idSuffix: 'alt',
          name: '裸直帝',
          conditionLines: ['仅骑甲、火枪一级防', '缺血统、攻击、畜牧与二级弓甲'],
          sides: [
            { winner: '土耳其', wins: 0, runs: 10 },
            { winner: '西班牙', wins: 10, runs: 10 },
          ],
          avgSurvivors: ['均存 0.0', '均存 3.5'],
          defaultSingleText: '西班牙胜 45.95 秒',
          replayLabel: '带入单位 PK',
          replaySchemeText: '（裸直帝）',
          replayAriaLabel: '带入单位 PK（裸直帝）',
          href: techSrc.altHref,
        },
      ],
    },
    details: {
      kind: 'dual-scheme-monte-carlo',
      rows: [
        {
          label: '双方编组',
          lines: ['土耳其帝王时代，10 翼骑、10 火枪手。西班牙城堡时代，11 骑士。'],
        },
        {
          label: '双方科技',
          lines: [
            '土耳其满科技用锻造、铸铁、骑兵鳞甲、骑兵锁甲、射手软甲、射手皮甲、血统、畜牧。',
            '裸直帝仅用骑兵鳞甲、骑兵锁甲、射手软甲。',
            '西班牙用锻造、铸铁、骑兵鳞甲、骑兵锁甲、血统、畜牧。',
          ],
        },
        {
          label: '近似造价',
          lines: ['土耳其 1,750 资，西班牙 1,485 资，相差 265 资。两套编组不变，只变土耳其科技。'],
        },
        {
          label: '默认单局 · 种子 188329',
          lines: [
            '满科技 · 43.90 秒，土耳其胜。土耳其剩 8/20，西班牙剩 0/11。',
            '裸直帝 · 45.95 秒，西班牙胜。土耳其剩 0/20，西班牙剩 3/11。',
          ],
        },
        {
          label: '另跑 10 局随机模拟（不含默认局）',
          lines: [
            '满科技 · 土耳其 10 胜，均存 7.9。西班牙 0 胜，均存 0.0。',
            '裸直帝 · 土耳其 0 胜，均存 0.0。西班牙 10 胜，均存 3.5。',
          ],
        },
        {
          label: '如何读这组结果',
          lines: ['默认单局不计入 10 局，样本不代表实战胜率。'],
        },
      ],
    },
  },
];
