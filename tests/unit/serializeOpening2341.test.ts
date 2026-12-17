/** Issue 2341「复制为文字」纯序列化：同刻全保留、确定性重复、匈奴/黑森林/观察期外与延展摘要。 */
import { describe, expect, it } from 'vitest';
import type { SandboxOrderedStepItem } from '../../src/domain/sandboxTimelineContract';
import { serializeOpeningPlan, type OpeningTextFacts } from '../../src/features/builds/custom/serializeOpening';

const stock = { food: 0, wood: 0, gold: 0, stone: 0 };
const villagers = { food: 0, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 };

function step(overrides: Partial<SandboxOrderedStepItem>): SandboxOrderedStepItem {
  const stepIndex = overrides.stepIndex ?? 0;
  return {
    resultGeneration: 1,
    stepIndex,
    displayStepNo: stepIndex + 1,
    startAtSec: 0,
    startAtTenth: 0,
    timePrecision: 'exact_0_1s',
    startAge: 1,
    sameTickGroupKey: '0',
    sameTickPos: 1,
    sameTickTotal: 1,
    isKeyNode: true,
    noteZh: `步骤 ${stepIndex + 1}`,
    stepVillagers: villagers,
    deltaFromPrevStep: null,
    preStock: stock,
    actions: [],
    subEvents: [],
    cashflowEvents: [],
    ...overrides,
  };
}

function facts(overrides: Partial<OpeningTextFacts> = {}): OpeningTextFacts {
  return {
    civZh: '法兰克',
    targetZh: '城堡',
    openingTitle: '标准开局',
    mapLabel: '阿拉伯半岛 · 中档位',
    clickAgeAtSec: 931.5,
    reachAgeAtSec: 1091.5,
    firstUnitAtSec: 1178.4,
    firstUnitZh: '骑士',
    hasMilitaryLine: true,
    effectiveEndSec: 1500,
    endAllocation: [17, 8, 24, 0],
    endVillagers: 50,
    endNonGatherers: 1,
    combatArmyDone: 17,
    lastUnitAtSec: 1478.4,
    bottleneck: { label: '卡在木材', totalSec: 362, stepNo: 24 },
    isHunsNoHouse: false,
    hasHorizonExtension: true,
    patchBuild: '188329',
    steps: [],
    ...overrides,
  };
}

describe('serializeOpeningPlan #2341', () => {
  it('按时代分组并保留同刻全部原序步骤，重复导出逐字节一致且只使用 LF', () => {
    const input = facts({
      steps: [
        step({ stepIndex: 0, startAtSec: 0, startAtTenth: 0, noteZh: '开始', stepVillagers: { ...villagers, food: 3 }, startAge: 1 }),
        step({ stepIndex: 1, startAtSec: 601.1, startAtTenth: 6011, noteZh: '伐木', stepVillagers: { ...villagers, food: 7, wood: 2 }, startAge: 2 }),
        step({ stepIndex: 2, startAtSec: 601.1, startAtTenth: 6011, noteZh: '建房', stepVillagers: { ...villagers, food: 7, wood: 1, build: 1 }, startAge: 2 }),
        step({ stepIndex: 3, startAtSec: 931.5, startAtTenth: 9315, noteZh: '点击城堡', stepVillagers: { ...villagers, food: 18, wood: 4 }, startAge: 2 }),
      ],
    });
    const first = serializeOpeningPlan(input);
    const second = serializeOpeningPlan(input);
    expect(second).toBe(first);
    expect(first).not.toContain('\r');
    expect(first).toContain('法兰克 · 城堡 · 标准开局 · 阿拉伯半岛 · 中档位');
    expect(first).toContain('点击城堡 15:31.5 · 到达城堡 18:11.5 · 首批出兵 19:38.4 骑士 · 终点 25:00 · 末期分配 17/8/24/0');
    expect(first).toContain('主卡点 · 卡在木材 · 同类累计约 6:02 · 第 24 步');
    expect(first).toContain('分民顺序为食物 / 木材 / 黄金 / 石料。');
    expect(first).toContain('黑暗时代\n1. [0:00] 开始（3/0/0/0）\n\n封建时代');
    expect(first.indexOf('2. [10:01.1] 伐木')).toBeLessThan(first.indexOf('3. [10:01.1] 建房'));
    expect(first).toContain('延展至 25:00 · 村民 50 人 · 已成军 17 · 末兵 24:38.4');
    expect(first.trimEnd().endsWith('AoE2 DE 188329 · 确定性经济模拟，仅供方案分析与比较。')).toBe(true);
  });

  it('匈奴免造房、黑森林试算声明、近似与观察期外标记如实输出', () => {
    const text = serializeOpeningPlan(
      facts({
        civZh: '匈奴',
        openingTitle: '无需造房开局',
        mapLabel: '黑森林 1v1 单局样本试算 · 单局中位',
        isHunsNoHouse: true,
        hasHorizonExtension: false,
        steps: [
          step({ stepIndex: 0, startAtSec: 10.04, startAtTenth: 100, timePrecision: 'approx', noteZh: '近似步', startAge: 1 }),
          step({ stepIndex: 1, startAtSec: 1500.1, startAtTenth: 15001, noteZh: '窗外步', startAge: 1 }),
        ],
      }),
    );
    expect(text).toContain('匈奴 · 城堡 · 无需造房开局 · 黑森林 1v1 单局样本试算 · 单局中位');
    expect(text).toContain('匈奴无需造房。');
    expect(text).toContain('1. [约 0:10] 近似步');
    expect(text).toContain('2. [25:00.1] 窗外步（0/0/0/0）（观察期外）');
    expect(text).not.toContain('延展至');
  });

  it('无军事产线第三项写方案末村民，无卡点时写无卡点', () => {
    const text = serializeOpeningPlan(
      facts({
        hasMilitaryLine: false,
        firstUnitAtSec: null,
        firstUnitZh: null,
        bottleneck: null,
        steps: [step({ stepIndex: 0 })],
      }),
    );
    expect(text).toContain('方案末村民 50 人（1 人未采集）');
    expect(text).toContain('主卡点 · 无卡点');
    expect(text).not.toContain('首批出兵');
  });

  it('延展摘要即使纯经济零成军也逐字保留已成军项', () => {
    const text = serializeOpeningPlan(facts({ combatArmyDone: 0, lastUnitAtSec: null, steps: [step({ stepIndex: 0 })] }));
    expect(text).toContain('延展至 25:00 · 村民 50 人 · 已成军 0');
    expect(text).not.toContain('末兵');
  });

  it('缺失时代时刻使用逐字缺值', () => {
    const text = serializeOpeningPlan(facts({ clickAgeAtSec: null, reachAgeAtSec: null, steps: [step({ stepIndex: 0 })] }));
    expect(text).toContain('点击城堡 未点击');
    expect(text).toContain('到达城堡 观察期未到达');
  });
});
