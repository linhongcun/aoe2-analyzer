import { createElement as h } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DominanceItem, DominanceView, RangeBreakersResult } from '../../src/domain/dashboardCeilings';
import CeilingsView from '../../src/features/dashboard/views/CeilingsView';
import CeilingsRangeSection from '../../src/features/dashboard/views/CeilingsRangeSection';
import CeilingsDominanceSection, { dominanceMetricColsForCategory } from '../../src/features/dashboard/views/CeilingsDominanceSection';
import { CeilingsCivChips } from '../../src/features/dashboard/views/CeilingsShared';

const coreTreesMock = vi.hoisted(() => ({ useCoreTrees: vi.fn() }));
vi.mock('../../src/shared/utils/useCoreTrees', () => ({ useCoreTrees: coreTreesMock.useCoreTrees }));
vi.mock('../../src/domain/dashboardCeilings', () => ({}));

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
  if (Array.isArray(node)) return node.map(instanceText).join('');
  if (!node || typeof node !== 'object') return '';
  const children = (node as { children?: unknown }).children;
  return instanceText(children);
}

function resource(data: unknown, pending: boolean, error: boolean) {
  return { data, pending, error, retry: vi.fn() };
}
function mockCoreTrees(state: { pending?: boolean; error?: boolean; retry?: ReturnType<typeof vi.fn> }) {
  coreTreesMock.useCoreTrees.mockReturnValue({
    core: resource(null, state.pending ?? false, state.error ?? false),
    trees: resource(null, false, false),
    retry: state.retry ?? vi.fn(),
  });
}

describe('issue 1795 CeilingsView 加载与错误状态', () => {
  beforeEach(() => {
    coreTreesMock.useCoreTrees.mockReset();
  });

  it('核心目录未就绪时渲染独立骨架，不输出残缺榜单', async () => {
    mockCoreTrees({ pending: true });
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(h(MemoryRouter, null, h(CeilingsView)));
    });
    expect(view.root.findByProps({ role: 'status' }).props['aria-busy']).toBe('true');
    expect(textOf(view)).toContain('正在加载「满科之最」数据…');
    expect(textOf(view)).not.toContain('射程破线榜');
    view.unmount();
  });

  it('核心目录失败时渲染独立错误面板且重试调用共享资源槽', async () => {
    const retry = vi.fn();
    mockCoreTrees({ error: true, retry });
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(h(MemoryRouter, null, h(CeilingsView)));
    });
    expect(view.root.findByProps({ role: 'alert' })).toBeTruthy();
    expect(textOf(view)).toContain('核心目录或科技树数据未能加载');
    const button = view.root.findAllByType('button').find((x) => instanceText(x).includes('重新加载'))!;
    await act(async () => {
      button.props.onClick();
    });
    expect(retry).toHaveBeenCalledTimes(1);
    view.unmount();
  });
});

describe('issue 1795 静态子组件交互契约', () => {
  it('封建射程精确空态提供帝王与城堡恢复按钮', async () => {
    const result: RangeBreakersResult = { age: 2, folded: [], unfolded: [] };
    const onAgeChange = vi.fn();
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(
        h(
          MemoryRouter,
          null,
          h(CeilingsRangeSection, {
            result,
            age: 2,
            category: 'all',
            showLowerForms: false,
            cachedCounts: { 4: 23 },
            onAgeChange,
            onCategoryChange: vi.fn(),
            onShowLowerFormsChange: vi.fn(),
          }),
        ),
      );
    });
    expect(textOf(view)).toContain('封建时代暂无射程领先条目');
    expect(textOf(view)).toContain('切回帝王时代（23 条）');
    expect(textOf(view)).toContain('查看城堡时代');
    const buttons = view.root.findAllByType('button');
    await act(async () => {
      buttons.find((x) => instanceText(x).includes('切回帝王时代'))?.props.onClick();
    });
    expect(onAgeChange).toHaveBeenCalledWith(4);
    view.unmount();
  });

  it('并列文明原地展开按钮同步切换文案与 aria-expanded', async () => {
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(h(MemoryRouter, null, h(CeilingsCivChips, { civs: ['Britons', 'Danes', 'Saxons', 'Sicilians', 'Varangians'] })));
    });
    const button = view.root.findByType('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(textOf(view)).toContain('+2 文明');
    await act(async () => {
      button.props.onClick();
    });
    expect(view.root.findByType('button').props['aria-expanded']).toBe(true);
    expect(textOf(view)).toContain('收起');
    expect(textOf(view)).toContain('西西里');
    view.unmount();
  });

  function fixture(): { view: DominanceView; item: DominanceItem } {
    const item = {
      key: 'u:1:hp',
      age: 4,
      category: 'land',
      entityKind: 'unit',
      id: 1,
      zh: '测试单位',
      pic: 1,
      rootKey: 'u:1',
      rootId: 1,
      rootZh: '测试单位',
      tier: 0,
      col: 'hp',
      colLabel: '生命最高',
      metricShortLabel: '生命',
      value: 100,
      formattedValue: '100',
      unitLabel: 'HP',
      leaders: ['Aztecs', 'Celts', 'Teutons', 'Vikings'],
      leaderZhs: ['阿兹特克', '凯尔特', '条顿', '维京'],
      totalCivs: 20,
      canDuel: true,
      primaryCiv: 'Aztecs',
      primaryCivZh: '阿兹特克',
      opponentCiv: 'Celts',
      opponentCivZh: '凯尔特',
      simHref: '/unit/1/Aztecs/4/?tab=sim',
      detailHref: '/unit/1',
      duelHref: '/duel?a=1.Aztecs.4.f&b=1.Celts.4.f&m=1',
    } as DominanceItem;
    const view: DominanceView = {
      items: [item],
      scopeItems: [item],
      summaries: [{ civ: 'Aztecs', civZh: '阿兹特克', lines: 1, solo: 0, tied: 1, total: 1 }],
      totalCount: 1,
      matchedCount: 1,
      selectedCiv: null,
    };
    return { view, item };
  }

  it('文明卡按钮与详情链接不嵌套，all 指标 15 键去重且工期合并标签', async () => {
    expect(dominanceMetricColsForCategory('all')).toHaveLength(15);
    const { view: data } = fixture();
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(
        h(
          MemoryRouter,
          null,
          h(CeilingsDominanceSection, {
            view: data,
            age: 4,
            category: 'all',
            metricCol: 'all',
            selectedCiv: null,
            showLowerForms: false,
            onAgeChange: vi.fn(),
            onCategoryChange: vi.fn(),
            onMetricChange: vi.fn(),
            onSelectedCivChange: vi.fn(),
            onShowLowerFormsChange: vi.fn(),
            onResetFilters: vi.fn(),
          }),
        ),
      );
    });
    for (const button of view.root.findAllByType('button')) expect(button.findAllByType('a')).toHaveLength(0);
    const select = view.root.findByType('select');
    const bt = select.findAllByType('option').find((x) => x.props.value === 'bt');
    expect(bt?.children.join('')).toBe('训练 / 工期');
    expect(textOf(view)).toContain('1v1 单挑 PK（vs 凯尔特）');
    expect(textOf(view)).toContain('+1 文明');
    view.unmount();
  });
});


describe('issue 1807 EarlyView module isolation', () => {
  afterEach(() => {
    vi.doUnmock('../../src/shared/utils/useCoreTrees');
    vi.doUnmock('../../src/domain/dashboardCeilingsPool');
    vi.doUnmock('../../src/domain/dashboardCeilingsEarly');
    vi.doUnmock('../../src/domain/dashboardCeilings');
    vi.resetModules();
  });

  it('冷开只消费 pool 与 early 模块并保留 ceil-view 样式容器', async () => {
    vi.resetModules();
    vi.doMock('../../src/shared/utils/useCoreTrees', () => ({
      useCoreTrees: () => ({
        core: { data: { marker: 'core' }, pending: false, error: false, retry: vi.fn() },
        trees: { data: { marker: 'trees' }, pending: false, error: false, retry: vi.fn() },
        retry: vi.fn(),
      }),
    }));
    vi.doMock('../../src/domain/dashboardCeilingsPool', () => ({ getCeilingsPool: vi.fn(() => ({ marker: 'pool' })) }));
    vi.doMock('../../src/domain/dashboardCeilingsEarly', () => ({
      computeEarlyUnlocks: vi.fn(() => [
        {
          key: 'unit:93:Armenians', kind: 'unit', id: 93, zh: '长矛兵', pic: 93, civ: 'Armenians', civZh: '亚美尼亚',
          earlyAge: 1, modeAge: 2, modeCount: 50, totalCivs: 55, catalogAge: 2, canDuel: false,
          opponentCiv: null, opponentCivZh: null, simHref: '/unit/93/Armenians/1/?tab=sim', detailHref: '/unit/93',
          techTreeHref: '/civ/Armenians?tab=techtree', techHref: null, duelHref: null,
        },
      ]),
    }));
    vi.doMock('../../src/domain/dashboardCeilings', () => {
      throw new Error('full ceilings engine must stay cold');
    });
    const { default: IsolatedEarlyView } = await import('../../src/features/dashboard/views/EarlyView');
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(h(MemoryRouter, null, h(IsolatedEarlyView)));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(view.root.findAllByProps({ className: 'ceil-view' })).toHaveLength(1);
    expect(textOf(view)).toContain('早一时代解锁清单');
    expect(textOf(view)).toContain('多数文明解锁');
    expect(view.root.findAllByProps({ className: 'ceil-early-grid' })).toHaveLength(1);
    view.unmount();
  });
});
