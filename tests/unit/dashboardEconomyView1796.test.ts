import { createElement as h } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Core } from '../../src/data/core';
import type { Trees } from '../../src/domain/types';

const state = vi.hoisted(() => ({
  core: null as Core | null,
  trees: null as Trees | null,
  relicRaw: { invalid: true } as unknown,
}));

vi.mock('../../src/shared/utils/useCoreTrees', () => ({
  useCoreTrees: () => ({
    core: { data: state.core, pending: false, error: false, retry: vi.fn() },
    trees: { data: state.trees, pending: false, error: false, retry: vi.fn() },
    retry: vi.fn(),
  }),
}));

vi.mock('../../src/data/relicIncome', () => ({
  get RELIC_INCOME_RAW() {
    return state.relicRaw;
  },
}));

function textOf(view: ReactTestRenderer): string {
  const walk = (node: unknown): string => {
    if (typeof node === 'string') return node;
    if (!node || typeof node !== 'object') return '';
    if (Array.isArray(node)) return node.map(walk).join('');
    const children = (node as { children?: unknown }).children;
    return Array.isArray(children) ? children.map(walk).join('') : '';
  };
  return walk(view.toJSON());
}

const mounted: ReactTestRenderer[] = [];
async function render(node: Parameters<typeof h>[1] extends never ? never : ReturnType<typeof h>) {
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(h(MemoryRouter, { initialEntries: ['/dashboard?tab=economy'] }, node));
  });
  mounted.push(view);
  return view;
}
function hostSections(view: ReactTestRenderer, id: string) {
  return view.root.findAllByProps({ id }).filter((node) => node.type === 'section');
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeAll(async () => {
  const data = await vi.importActual<typeof import('../../src/data')>('../../src/data');
  const relic = await vi.importActual<typeof import('../../src/data/relicIncome')>('../../src/data/relicIncome');
  [state.core, state.trees] = await Promise.all([data.loadCore(), data.loadTrees()]);
  state.relicRaw = relic.RELIC_INCOME_RAW;
}, 30000);

afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

describe('issue 1796 economy dashboard shell and slice isolation components', () => {
  it('挂载全部经济板块、快跳锚点与有效圣物切片', async () => {
    const { default: EconomyView } = await import('../../src/features/dashboard/views/EconomyView');
    const view = await render(h(EconomyView));
    await flush();
    await flush();
    const text = textOf(view);
    for (const item of [
      '省钱与免金',
      '科技回本',
      '双建筑爆兵',
      '产金与圣物',
      '人口与混合图',
      '不花食物的兵线',
      '免金转化科技',
      '4 村民同建耗时对比',
      '非金矿产金与圣物杠杆',
      '200 人口空间效率与混合图食物木耗',
    ])
      expect(text).toContain(item);
    expect(hostSections(view, 'dash-econ-resources')).toHaveLength(1);
    expect(hostSections(view, 'dash-econ-payoff')).toHaveLength(1);
    expect(hostSections(view, 'dash-econ-production')).toHaveLength(1);
    expect(hostSections(view, 'dash-econ-construction')).toHaveLength(1);
    expect(hostSections(view, 'dash-econ-relic')).toHaveLength(1);
    expect(hostSections(view, 'dash-econ-pop-hybrid')).toHaveLength(1);
    expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  }, 30000);

  it('通道 2 错误只替换工期卡，石料/耐久保留且重试按钮回调', async () => {
    const { default: EconomyConstructionSection } = await import('../../src/features/dashboard/views/economy/EconomyConstructionSection');
    const retry = vi.fn();
    const ctx = { core: state.core!, trees: state.trees! };
    const view = await render(h(EconomyConstructionSection, {
      ctx,
      constructionResults: null,
      donjon: null,
      constructionPending: false,
      constructionError: true,
      onRetryConstruction: retry,
    }));
    const text = textOf(view);
    expect(text).toContain('数据加载失败');
    expect(text).toContain('石料减免');
    expect(text).toContain('建筑血量排行');
    expect(text).toContain('拜占庭');
    expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
    const button = view.root.findAllByType('button').find((node) => String(node.children.map((child) => (typeof child === 'string' ? child : '')).join('')).includes('重新加载') || textOf(view).includes('重新加载'));
    const retryButton = view.root.findAllByType('button').at(-1)!;
    await act(async () => {
      (button ?? retryButton).props.onClick();
    });
    expect(retry).toHaveBeenCalledTimes(1);
  }, 30000);

  it('通道 3 数据校验失败只显示圣物局部 alert，其余板块保持渲染', async () => {
    state.relicRaw = { invalid: true };
    const { default: EconomyView } = await import('../../src/features/dashboard/views/EconomyView');
    const view = await render(h(EconomyView));
    await flush();
    await flush();
    const text = textOf(view);
    expect(text).toContain('数据加载失败');
    expect(text).toContain('1v1 圣物收益');
    expect(text).toContain('按经济人口持续产金榜');
    expect(text).toContain('200 人口空间效率与混合图食物木耗');
    expect(text).toContain('胡斯革新');
    expect(text).toContain('石料减免');
    expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
    expect(text).not.toContain('贸易收入');
  }, 30000);
});
