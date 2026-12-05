import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { computeDashboardCombatData } from '../../src/domain/dashboardCombat';
import { makeSimContext } from '../../src/domain/simulator';
import { bonusLevel } from '../../src/domain/bonusUsage';
import { CombatBreakpointsSection } from '../../src/features/dashboard/views/CombatBreakpointsSection';
import { CombatMechanismsSection } from '../../src/features/dashboard/views/CombatMechanismsSection';
import { CombatTeamBonusSection } from '../../src/features/dashboard/views/CombatTeamBonusSection';
import type { Trees } from '../../src/domain/types';

const trees = JSON.parse(readFileSync('data/game/trees.json', 'utf8')) as Trees;
const data = computeDashboardCombatData({
  ctx: makeSimContext(CORE.techs, trees),
  civs,
  units: CORE.units,
  unitById: CORE.unitById,
  techs: CORE.techs,
  trees,
  resolveBonusLevel: bonusLevel,
});

function textOf(root: ReactTestRenderer): string {
  const walk = (node: unknown): string => {
    if (typeof node === 'string') return node;
    if (!node || typeof node !== 'object') return '';
    if (Array.isArray(node)) return node.map(walk).join('');
    const children = (node as { children?: unknown }).children;
    return Array.isArray(children) ? children.map(walk).join('') : '';
  };
  return walk(root.toJSON());
}

function instanceText(node: unknown): string {
  if (typeof node === 'string') return node;
  if (!node || typeof node !== 'object') return '';
  const children = (node as { children?: unknown[] }).children;
  return Array.isArray(children) ? children.map(instanceText).join('') : '';
}

function buttonsByText(root: ReactTestRenderer, text: string) {
  return root.root.findAllByType('button').filter((button) => instanceText(button).includes(text));
}

describe('issue 1797 combat dashboard section components', () => {
  it('断点板块渲染红线、双口径、近战提示与四类复核入口，并可按时代筛选', async () => {
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(h(MemoryRouter, null, h(CombatBreakpointsSection, { cards: data.breakpoints })));
    });
    const text = textOf(view);
    expect(text).toContain('单挑次数只看一对一打死对手要几下');
    expect(text).toContain('满命中理论次数（100% 命中）');
    expect(text).toContain('含命中率期望出手（对齐 PK 结果表）');
    expect(text).toContain('近战必中，两口径一致。');
    expect(text).toContain('15.2 点');
    expect(text).toContain('次数不变');
    expect(view.root.findAllByProps({ 'data-breakpoint-id': 'knight-forge' })).toHaveLength(1);
    expect(view.root.findAll((node) => node.type === 'a' && node.props.href === '/duel?a=38.Huns.3.67&b=38.Persians.3.&m=1')).toHaveLength(1);

    await act(async () => {
      buttonsByText(view, '封建')[0]!.props.onClick();
    });
    expect(view.root.findAllByProps({ 'data-breakpoint-id': 'loom-villager-defense' })).toHaveLength(1);
    expect(view.root.findAllByProps({ 'data-breakpoint-id': 'knight-forge' })).toHaveLength(0);
    view.unmount();
  });

  it('机制板块默认 14 组、展开 25 条，负护甲双切与特殊机制边界可见', async () => {
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(
        h(MemoryRouter, null, h(CombatMechanismsSection, {
          highCounters: data.highCounters,
          negativeArmor: data.negativeArmor,
          specialMechanisms: data.specialMechanisms,
        })),
      );
    });
    expect(textOf(view)).toContain('整理只看面板攻防容易看走眼的实战机制');
    expect(textOf(view)).toContain('20.0×');
    expect(textOf(view)).not.toContain('20.0x');
    expect(view.root.findAllByType('tr')).toHaveLength(15);
    await act(async () => {
      buttonsByText(view, '展开全部 25 条')[0]!.props.onClick();
    });
    expect(view.root.findAllByType('tr')).toHaveLength(26);

    expect(textOf(view)).toContain('负近战护甲 (6)');
    expect(textOf(view)).toContain('任意类别负甲 (22)');
    await act(async () => {
      buttonsByText(view, '任意类别负甲')[0]!.props.onClick();
    });
    expect(textOf(view)).toContain('骑乘减伤 (12)');
    expect(textOf(view)).toContain('骑射手 (4)');

    expect(textOf(view)).toContain('先扣对应类别护甲');
    expect(textOf(view)).toContain('同线 3 形态');
    expect(textOf(view)).toContain('西西里额外伤害减免');
    expect(textOf(view)).toContain('孟加拉额外伤害减免');
    expect(textOf(view)).toContain('能挡住「无视护甲」的单位');
    expect(view.root.findAll((node) => node.type === 'a' && node.props.href === '/duel?a=1802.Armenians.4.f&b=548.Celts.4.f&m=1')).toHaveLength(1);
    expect(textOf(view)).toContain('主箭 1 伤');
    expect(textOf(view)).toContain('7 个锚点组');
    expect(textOf(view)).toContain('10 条去重短句');
    view.unmount();
  });

  it('团队加成板块默认确定性 12 条，展开 54 条并渲染排除说明、标签与直达链接', async () => {
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(h(MemoryRouter, null, h(CombatTeamBonusSection, { catalog: data.teamBonuses })));
    });
    const text = textOf(view);
    expect(text).toContain('54/56');
    expect(text).toContain('已排除纯贸易团队加成：孟加拉、西班牙');
    expect(text).toContain('工具已计入 27');
    expect(text).toContain('部分计入 2');
    expect(text).toContain('仅文字说明 25');
    expect(view.root.findAllByProps({ 'data-team-civ': 'Gurjaras' })).toHaveLength(1);
    expect(view.root.findAll((node) => typeof node.props['data-team-civ'] === 'string')).toHaveLength(12);

    await act(async () => {
      buttonsByText(view, '展开全部 54 条')[0]!.props.onClick();
    });
    expect(view.root.findAll((node) => typeof node.props['data-team-civ'] === 'string')).toHaveLength(54);
    expect(view.root.findAll((node) => node.type === 'a' && node.props.href === '/civ/Persians/bonus/team').length).toBeGreaterThan(0);

    const search = view.root.findAllByType('input').find((input) => input.props.type !== 'checkbox')!;
    await act(async () => {
      search.props.onChange({ target: { value: '水图' } });
    });
    expect(view.root.findAll((node) => typeof node.props['data-team-civ'] === 'string')).toHaveLength(5);
    expect(textOf(view)).toContain('运输船');
    view.unmount();
  });
});
