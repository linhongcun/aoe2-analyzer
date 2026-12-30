/**
 * 阿拉伯中路骑兵 P1–P5 固定战例展示映射（issue 2689）。
 * 仅引用 ARABIA_POCKET_DUEL_CASES 的稳定 key 与原始 href()，严禁改动 595 行的 strategyArabiaPocket.ts 或源矩阵。
 */
import { ARABIA_POCKET_DUEL_CASES } from '../../../domain/strategyArabiaPocketMatrix';
import {
  NEUTRAL_TARGET_LINE,
  SAMPLE_NOTE_DETERMINISTIC,
  SAMPLE_NOTE_MONTE_CARLO,
  requireSourceCase,
  type StrategyCaseStudyItem,
} from './strategyCaseStudyTypes';

export const POCKET_CASE_STUDIES: readonly StrategyCaseStudyItem[] = [
  {
    id: 'P1',
    sourceKey: 'scouts-vs-skirms',
    question: '零科技斥候冲箭羽掷矛，损失多少？',
    premise: ['12 名零科技斥候骑兵对 16 名箭羽掷矛手', '双方站桩', '纯兵价 960 对 960 资'],
    outcome: {
      kind: 'monte-carlo',
      sides: [{ winner: '斥候骑兵', wins: 10, runs: 10 }],
      metricsLine: '均存 12.0/12 · 零损',
      sampleNote: SAMPLE_NOTE_MONTE_CARLO,
    },
    details: {
      kind: 'monte-carlo',
      matchupLines: ['12 名中国 0 科斥候骑兵 对 16 名中国箭羽掷矛手'],
      techLines: ['斥候：无。掷矛手：箭羽。'],
      costLine: '纯兵价 960 对 960 资，不含研究费。',
      defaultSingleSeed: 188329,
      defaultSingleResult: '斥候骑兵胜 · 28.60 秒 · 存 12/12（零损）',
      batch10Result: '斥候骑兵 10/10 · 均 28.60 秒 · 均存 12.0 / 0.0 · 零损',
      neutralTargetLine: NEUTRAL_TARGET_LINE,
    },
    replay: {
      label: '单位 PK 复跑',
      ariaLabel: '单位 PK 复跑（P1，前往单位 PK）',
      href: requireSourceCase(ARABIA_POCKET_DUEL_CASES, 'scouts-vs-skirms').href,
    },
  },
  {
    id: 'P2',
    sourceKey: 'scout-archer-vs-maa-skirm',
    question: '斥候步弓站桩打武士掷矛，谁赢？',
    premise: ['8 斥候 + 12 步弓对 10 武士 + 13 掷矛', '双方满科站桩', '纯兵价 1,480 对 1,480 资'],
    outcome: {
      kind: 'monte-carlo',
      sides: [{ winner: '弓骑混编', wins: 10, runs: 10 }],
      metricsLine: '均存 12.3/20 · 战损比 2.47×',
      sampleNote: SAMPLE_NOTE_MONTE_CARLO,
    },
    details: {
      kind: 'monte-carlo',
      matchupLines: ['双方均为中国。8 斥候 + 12 步弓（双方满科） 对 10 武士 + 13 掷矛'],
      techLines: [
        '斥候步弓：箭羽、射手软甲、血统、锻造、骑兵鳞甲。',
        '武士掷矛：箭羽、射手软甲、锻造、步兵鳞甲。',
      ],
      costLine: '纯兵价 1,480 对 1,480 资，不含研究费。',
      defaultSingleSeed: 188329,
      defaultSingleResult: '弓骑混编胜 · 55.05 秒 · 存 13/20（2.69×）',
      batch10Result: '弓骑混编 10/10 · 均 58.06 秒 · 均存 12.3 / 0.0 · 战损比 2.47×',
      noteLine: '页底「回查科技体检」只针对单兵入口，不影响混编实算。',
      neutralTargetLine: NEUTRAL_TARGET_LINE,
    },
    replay: {
      label: '单位 PK 复跑',
      ariaLabel: '单位 PK 复跑（P2，前往单位 PK）',
      href: requireSourceCase(ARABIA_POCKET_DUEL_CASES, 'scout-archer-vs-maa-skirm').href,
    },
  },
  {
    id: 'P3',
    sourceKey: 'scout-archer-kite-vs-spear-skirm',
    question: '斥候步弓打长矛掷矛，拉扯稳赢吗？',
    premise: ['8 斥候 + 12 步弓对 11 长矛 + 14 掷矛', '双方满科，斥候清空后步弓拉扯', '纯兵价 1,480 对 1,500 资，差 20 资'],
    outcome: {
      kind: 'monte-carlo',
      sides: [
        { winner: '弓骑混编', wins: 8, runs: 10 },
        { winner: '长矛掷矛', wins: 2, runs: 10 },
      ],
      metricsLine: '均存 4.3 / 0.7 · 战损比 1.24×',
      sampleNote: SAMPLE_NOTE_MONTE_CARLO,
    },
    details: {
      kind: 'monte-carlo',
      matchupLines: ['双方均为中国。8 斥候 + 12 步弓 对 11 长矛 + 14 掷矛'],
      techLines: [
        '斥候步弓：箭羽、射手软甲、血统、锻造、骑兵鳞甲。',
        '长矛掷矛：箭羽、射手软甲、锻造、步兵鳞甲。',
      ],
      costLine: '纯兵价 1,480 对 1,500 资，差 20 资，不含研究费。',
      defaultSingleSeed: 188329,
      defaultSingleResult: '弓骑混编胜 · 124.65 秒 · 存 4/20（1.25×）',
      batch10Result: '弓骑混编 8/10（长矛掷矛 2/10）· 均 114.77 秒 · 均存 4.3 / 0.7 · 战损比 1.24×',
      noteLine: '页底「回查科技体检」只针对单兵入口，不影响混编实算。',
      neutralTargetLine: NEUTRAL_TARGET_LINE,
    },
    replay: {
      label: '单位 PK 复跑',
      ariaLabel: '单位 PK 复跑（P3，前往单位 PK）',
      href: requireSourceCase(ARABIA_POCKET_DUEL_CASES, 'scout-archer-kite-vs-spear-skirm').href,
    },
  },
  {
    id: 'P4',
    sourceKey: 'franks-vs-chinese-scouts',
    question: '法兰克斥候血厚，能赢中国吗？',
    premise: ['法兰克和中国各 12 名零科技斥候', '站桩，法兰克多 20% 血（54 对 45 HP）', '纯兵价 960 对 960 资'],
    outcome: {
      kind: 'deterministic',
      winner: '法兰克斥候胜',
      metricsLine: '存 12/12 · 零损 · 21.90 秒',
      sampleNote: SAMPLE_NOTE_DETERMINISTIC,
    },
    details: {
      kind: 'deterministic',
      matchupLines: ['12 法兰克 0 科斥候（54 血） 对 12 中国 0 科斥候（45 血）'],
      techLines: ['法兰克：无。中国：无。'],
      costLine: '纯兵价 960 对 960 资，不含研究费。',
      deterministicResult: '法兰克斥候胜 · 21.90 秒 · 存 12/12（零损）',
      noteLine: '纯近战，结果确定。无需重复运行。',
      neutralTargetLine: NEUTRAL_TARGET_LINE,
    },
    replay: {
      label: '单位 PK 复跑',
      ariaLabel: '单位 PK 复跑（P4，前往单位 PK）',
      href: requireSourceCase(ARABIA_POCKET_DUEL_CASES, 'franks-vs-chinese-scouts').href,
    },
  },
  {
    id: 'P5',
    sourceKey: 'magyars-vs-chinese-scouts',
    question: '马扎尔斥候靠折扣和锻造能赢中国吗？',
    premise: ['14 名马扎尔斥候对 12 名中国零科技斥候', '站桩，马扎尔每骑 68 食，免费锻造', '纯兵价 952 对 960 资，少花 8 资多 2 骑'],
    outcome: {
      kind: 'deterministic',
      winner: '马扎尔斥候胜',
      metricsLine: '存 13/14 · 战损比 14.12× · 17.00 秒',
      sampleNote: SAMPLE_NOTE_DETERMINISTIC,
    },
    details: {
      kind: 'deterministic',
      matchupLines: ['14 马扎尔斥候（68 食、免费锻造） 对 12 中国 0 科斥候'],
      techLines: ['马扎尔：锻造（免费）。中国：无。'],
      costLine: '纯兵价 952 对 960 资，少花 8 资多 2 骑，不含研究费。',
      deterministicResult: '马扎尔斥候胜 · 17.00 秒 · 存 13/14 · 战损比 14.12×',
      noteLine: '纯近战，结果确定。无需重复运行。',
      neutralTargetLine: NEUTRAL_TARGET_LINE,
    },
    replay: {
      label: '单位 PK 复跑',
      ariaLabel: '单位 PK 复跑（P5，前往单位 PK）',
      href: requireSourceCase(ARABIA_POCKET_DUEL_CASES, 'magyars-vs-chinese-scouts').href,
    },
  },
];
