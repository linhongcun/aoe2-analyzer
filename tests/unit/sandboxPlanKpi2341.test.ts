/** Issue 2341 页头四格 KPI 映射：军事/纯经济第三格、缺值逐字文案、整格定位与当前项标记。 */
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import type { TimelineSeriesSample } from '../../src/domain/buildSimTimelineSeries';
import type { SandboxMilestoneItem } from '../../src/domain/sandboxReadingModel';
import { SandboxPlanKpiGrid } from '../../src/features/builds/custom/SandboxPlanKpiGrid';

function sample(atSec: number, overrides: Partial<TimelineSeriesSample> = {}): TimelineSeriesSample {
  return {
    atSec,
    reachedAge: 3,
    activeTcCount: 1,
    aliveVillagers: 50,
    villagers: { food: 17, wood: 8, gold: 24, stone: 0, build: 1, harassed: 0, idle: 0 },
    stock: { food: 0, wood: 0, gold: 0, stone: 0 },
    cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
    popUsed: 67,
    popCap: 80,
    combatArmyCount: 17,
    fishingShips: 0,
    ...overrides,
  };
}

const milestones: readonly SandboxMilestoneItem[] = [
  { id: 'click_age', labelZh: '点击城堡', atSec: 931.5, emptyTextZh: '未点击' },
  { id: 'reach_age', labelZh: '到达城堡', atSec: 1091.5, emptyTextZh: '未到达' },
  { id: 'first_unit', labelZh: '首兵', atSec: 1178.4, emptyTextZh: '未成可战兵' },
  { id: 'last_unit', labelZh: '末兵', atSec: 1478.4, emptyTextZh: '未成可战兵' },
  { id: 'end', labelZh: '终点', atSec: 1500, emptyTextZh: '无终点' },
];

function renderGrid(overrides: Partial<Parameters<typeof SandboxPlanKpiGrid>[0]> = {}) {
  const jumps: number[] = [];
  const props: Parameters<typeof SandboxPlanKpiGrid>[0] = {
    milestones,
    clickSample: sample(931.5, { aliveVillagers: 28 }),
    reachSample: sample(1091.5, { aliveVillagers: 34 }),
    endSample: sample(1500),
    effectiveEndSec: 1500,
    hasMilitaryLine: true,
    firstUnitZh: '骑士',
    lastCombatUnitAt: 1478.4,
    activeSec: 931.5,
    onJump: (sec) => jumps.push(sec),
    ...overrides,
  };
  let tree: ReturnType<typeof create>;
  act(() => {
    tree = create(createElement(SandboxPlanKpiGrid, props));
  });
  return { tree: tree!, jumps };
}

describe('SandboxPlanKpiGrid #2341', () => {
  it('有军事产线时第三格为首批出兵，不渲染方案末村民空格', () => {
    const { tree, jumps } = renderGrid();
    expect(tree.root.findAllByProps({ 'data-testid': 'sbx-ms-first_unit' })).toHaveLength(1);
    expect(tree.root.findAllByProps({ 'data-testid': 'sbx-ms-end_vils' })).toHaveLength(0);
    const first = tree.root.findByProps({ 'data-testid': 'sbx-ms-first_unit' });
    expect(JSON.stringify(tree.toJSON())).not.toContain('未取得');
    act(() => first.props.onClick());
    expect(jumps).toEqual([1178.4]);
    expect(tree.root.findByProps({ 'data-testid': 'sbx-ms-click_age' }).props.className).toContain('is-current');
    expect(tree.root.findByProps({ 'data-testid': 'sbx-ms-click_age' }).props.className).toContain('is-primary');
  });

  it('无军事产线时第三格为方案末村民并列出未采集人数', () => {
    const { tree, jumps } = renderGrid({ hasMilitaryLine: false, activeSec: 0 });
    expect(tree.root.findAllByProps({ 'data-testid': 'sbx-ms-first_unit' })).toHaveLength(0);
    const endVils = tree.root.findByProps({ 'data-testid': 'sbx-ms-end_vils' });
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('方案末村民');
    expect(text).toContain('"50"');
    expect(text).toContain(' 人');
    expect(text).toContain('1 人未采集');
    act(() => endVils.props.onClick());
    expect(jumps).toEqual([1500]);
  });

  it('缺时刻使用逐字缺值且不可点击；末期分配保留四资源与末兵副注', () => {
    const emptyMs = milestones.map((item) =>
      item.id === 'click_age'
        ? { ...item, atSec: null }
        : item.id === 'reach_age'
          ? { ...item, atSec: null, emptyTextZh: '观察期未到达' }
          : item.id === 'first_unit'
            ? { ...item, atSec: null }
            : item,
    );
    const { tree } = renderGrid({ milestones: emptyMs });
    expect(tree.root.findByProps({ 'data-testid': 'sbx-ms-click_age' }).props.onClick).toBeUndefined();
    expect(tree.root.findByProps({ 'data-testid': 'sbx-ms-reach_age' }).props.onClick).toBeUndefined();
    expect(tree.root.findByProps({ 'data-testid': 'sbx-ms-first_unit' }).props.onClick).toBeUndefined();
    const allText = JSON.stringify(tree.toJSON());
    expect(allText).toContain('未点击');
    expect(allText).toContain('观察期未到达');
    expect(allText).toContain('未成可战兵');
    expect(allText).toContain('末兵 24:38.4');
    for (const n of ['17', '8', '24', '0']) expect(allText).toContain(n);
  });
});
