import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Link, MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import DashboardPage from '../../src/features/dashboard/DashboardPage';
import ScissorsSection from '../../src/features/dashboard/views/ScissorsSection';
import { DASHBOARD_VIEWS, type DashboardViewDef } from '../../src/features/dashboard/dashboardRegistry';
import type { CivEvaluationState } from '../../src/data/civEvaluation';
import type { CivEvalEntry, CivEvaluationData, EvalAge } from '../../src/domain/civEvaluationTypes';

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

function textOfInstance(instance: ReactTestInstance): string {
  const walk = (node: unknown): string => {
    if (typeof node === 'string') return node;
    if (!node || typeof node !== 'object') return '';
    if (Array.isArray(node)) return node.map(walk).join('');
    const children = (node as { children?: unknown }).children;
    return Array.isArray(children) ? children.map(walk).join('') : '';
  };
  return walk(instance);
}

const loadLand = (file: string) => JSON.parse(readFileSync(`data/game/${file}`, 'utf8')) as CivEvaluationData;
const a4Full = loadLand('civ_evaluation.json');
const a4None = loadLand('civ_evaluation_a4_none.json');
const a3Full = loadLand('civ_evaluation_a3_full.json');
const a3None = loadLand('civ_evaluation_a3_none.json');

const fieldMilAxisKeys = ['cavalry', 'ranged', 'infantry', 'siege', 'monk'] as const;
type FieldMilAxisKey = (typeof fieldMilAxisKeys)[number];

const SCISSORS_BANNED = [
  '剪刀差',
  '权力窗口',
  '极化度',
  '极化特征',
  '破阈值',
  '破线榜',
  '天花板',
  '经济杠杆',
  '资源结构异类',
  '确定性评估切片',
  '确定性派生',
  '确定性复用',
  '确定性战斗目录',
  '零手写评语',
  '零手写结果表',
  '带参验算闭环',
  '单排净口径',
  '黄金依赖断崖',
  '主战 4 轴峰值',
  '缺金主战峰',
  '四态互斥分桶',
  '有限值可比',
  '独立施工物理量',
  'float32 伪差异',
  'atheism=none',
  'combatAbility',
  '属性 24',
  'bit 1',
  'bit 2',
  'deltas',
  '验证动作',
  '裸 DPS',
  '。；',
] as const;

function evaluationState(data: CivEvaluationData): CivEvaluationState {
  return { data, error: false, retry: () => undefined };
}

async function renderScissors(full: CivEvaluationData, none: CivEvaluationData, age: EvalAge): Promise<ReactTestRenderer> {
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(
      h(
        MemoryRouter,
        null,
        h(ScissorsSection, {
          full: evaluationState(full),
          none: evaluationState(none),
          age,
          onAgeChange: () => undefined,
        }),
      ),
    );
  });
  return view;
}

async function sortByNoneMilPeak(view: ReactTestRenderer): Promise<void> {
  const group = view.root.findByProps({ role: 'group', 'aria-label': '排序' });
  const button = group.findAllByType('button').find((node) => textOfInstance(node) === '无金主力最强');
  if (!button) throw new Error('missing noneMilPeak sort button');
  await act(async () => {
    button.props.onClick();
  });
}

function peakCells(row: ReactTestInstance): ReactTestInstance[] {
  return row.findAll((node) => typeof node.props.className === 'string' && node.props.className.includes('dash-peak-cell'));
}

function desktopRow(view: ReactTestRenderer, civZh: string): ReactTestInstance {
  const table = view.root.findByProps({ className: 'dash-table dash-scissors-table' });
  const row = table.findAllByType('tr').find((node) => textOfInstance(node).includes(civZh));
  if (!row) throw new Error(`missing desktop row ${civZh}`);
  return row;
}

function firstText(node: ReactTestInstance, classPart: string): string {
  const found = node.find((item) => typeof item.props.className === 'string' && item.props.className.split(/\s+/).includes(classPart));
  return textOfInstance(found);
}

function setSyntheticPeak(entry: CivEvalEntry, axis: FieldMilAxisKey, score: number, unitId: number, unitZh: string): void {
  const index = fieldMilAxisKeys.indexOf(axis);
  entry.scores[index] = score;
  const evidence = entry.axes[axis];
  evidence.score = score;
  evidence.status = 'ok';
  evidence.lines = [{ id: unitId, zh: unitZh, summary: `${unitZh} 合成证据` }];
}

function disableFieldMilAxes(entry: CivEvalEntry): void {
  for (const axis of fieldMilAxisKeys) {
    entry.axes[axis].status = axis === 'monk' ? 'no-free-unit' : 'locked';
  }
  for (let index = 0; index < entry.scores.length; index += 1) entry.scores[index] = 9.5;
}

const Probe = ({ label }: { label: string }) => h('div', null, label);
const injectedViews: readonly DashboardViewDef[] = [
  {
    key: 'windows',
    label: '各时代强势',
    shortDesc: '窗口',
    ownedParams: ['theater'],
    component: () => h(Probe, { label: 'windows-probe' }),
    headerDesc: 'windows-desc',
    renderScopeDetail: () => 'windows-scope',
  },
  {
    key: 'ceilings',
    label: '满科之最',
    shortDesc: '阈值',
    ownedParams: [],
    component: () => h(Probe, { label: 'ceilings-probe' }),
    headerDesc: 'ceilings-desc',
    renderScopeDetail: () => 'ceilings-scope',
  },
];
const singleView: readonly DashboardViewDef[] = injectedViews.slice(0, 1);

describe('issue 1794 dashboard shell injected multi-view protocol', () => {
  it('首发单视图不渲染 tablist，多视图注入渲染完整 WAI-ARIA tab 协议', async () => {
    let single!: ReactTestRenderer;
    await act(async () => {
      single = create(h(MemoryRouter, { initialEntries: ['/dashboard'] }, h(DashboardPage, { views: singleView })));
    });
    expect(single.root.findAllByProps({ role: 'tablist' })).toHaveLength(0);
    single.unmount();

    let multi!: ReactTestRenderer;
    await act(async () => {
      multi = create(h(MemoryRouter, { initialEntries: ['/dashboard'] }, h(DashboardPage, { views: injectedViews })));
    });
    expect(multi.root.findAllByProps({ role: 'tablist' })).toHaveLength(1);
    expect(multi.root.findAllByProps({ role: 'tab' })).toHaveLength(2);
    expect(multi.root.findAllByProps({ role: 'tabpanel' })).toHaveLength(1);
    expect(textOf(multi)).toContain('windows-probe');
    expect(multi.root.findAllByProps({ 'aria-current': 'page' })).toHaveLength(0);
    multi.unmount();

    let registered!: ReactTestRenderer;
    await act(async () => {
      registered = create(h(MemoryRouter, { initialEntries: ['/dashboard'] }, h(DashboardPage)));
    });
    expect(registered.root.findAllByProps({ role: 'tablist' })).toHaveLength(1);
    expect(registered.root.findAllByProps({ role: 'tab' })).toHaveLength(DASHBOARD_VIEWS.length);
    expect(DASHBOARD_VIEWS.map((view) => view.key)).toEqual(['windows', 'nogold', 'ceilings', 'early', 'economy', 'combat']);
    registered.unmount();
  });

  it('未知 tab 在同挂载期保留一次性回退提示且规范 URL 后仍可关闭', async () => {
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(h(MemoryRouter, { initialEntries: ['/dashboard?tab=nope'] }, h(DashboardPage, { views: injectedViews })));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(textOf(view)).toContain('未找到「nope」专题');
    const close = view.root.findByProps({ 'aria-label': '关闭提示' });
    await act(async () => {
      close.props.onClick();
    });
    expect(textOf(view)).not.toContain('未找到「nope」专题');
    view.unmount();
  });

  it('键盘 Home/End/Arrow 切换更新 tab 并清理旧视图 theater 参数', async () => {
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(h(MemoryRouter, { initialEntries: ['/dashboard?theater=naval'] }, h(DashboardPage, { views: injectedViews })));
    });
    const tabs = view.root.findAllByProps({ role: 'tab' });
    expect(tabs[0]!.props.tabIndex).toBe(0);
    expect(tabs[1]!.props.tabIndex).toBe(-1);
    await act(async () => {
      tabs[0]!.props.onKeyDown({ key: 'End', preventDefault: () => undefined });
    });
    expect(textOf(view)).toContain('ceilings-probe');
    expect(textOf(view)).not.toContain('windows-probe');
    view.unmount();
  });
});

describe('issue 1818 scissors no-gold peak unit rendering contract', () => {
  it('帝王真实分片卡 3、代表兵种、僧侣同名去重、纯文字单元格与逐字注脚正确', async () => {
    const view = await renderScissors(a4Full, a4None, 4);
    try {
      const kpis = view.root.findAllByProps({ className: 'dash-kpi' });
      expect(kpis).toHaveLength(3);
      expect(textOfInstance(kpis[0]!)).toContain('断金后均分掉最多');
      expect(textOfInstance(kpis[1]!)).toContain('没金时 7 项均分最高');
      const card3 = kpis[2]!;
      expect(textOfInstance(card3)).toContain('没金时主力最高分');
      expect(textOfInstance(card3)).toContain('9.6');
      expect(textOfInstance(card3)).toContain('马扎尔');
      expect(textOfInstance(card3)).toContain('精锐马扎尔骠骑');
      const small = card3.findByType('small');
      expect(small.findAllByType('strong')).toHaveLength(0);
      expect(small.findAll((node) => node.props.className === 'dash-civ-item')).toHaveLength(1);
      expect(small.findAll((node) => node.props.className === 'dash-kpi-unit')).toHaveLength(1);
      expect(small.findAll((node) => node.props.className === 'dash-kpi-entry nw')).toHaveLength(1);

      await sortByNoneMilPeak(view);
      const magyars = desktopRow(view, '马扎尔');
      expect(firstText(magyars, 'dash-peak-score')).toBe('9.6');
      expect(firstText(magyars, 'dash-peak-unit')).toBe('精锐马扎尔骠骑');
      expect(firstText(magyars, 'dash-peak-axis')).toBe('（骑兵）');

      const bohemians = desktopRow(view, '波希米亚');
      expect(textOfInstance(bohemians)).toContain('第 5');
      expect(firstText(bohemians, 'dash-peak-score')).toBe('8.8');
      expect(firstText(bohemians, 'dash-peak-unit')).toBe('僧侣');
      expect(bohemians.findAll((node) => typeof node.props.className === 'string' && node.props.className.includes('dash-peak-axis'))).toHaveLength(0);
      expect(textOfInstance(bohemians)).not.toContain('僧侣（僧侣）');
      const bohemiansCivLink = bohemians.find((node) => node.type === Link && node.props.className === 'dash-civ-link');
      expect(bohemiansCivLink.props['aria-label']).toBe('波希米亚，文明详情');
      expect(bohemiansCivLink.props.to).toBe('/civ/Bohemians');
      expect(bohemiansCivLink.findByType('img').props.alt).toBe('');
      const bohemiansCompareLink = bohemians.find((node) => node.type === Link && node.props.className === 'dash-row-compare');
      expect(bohemiansCompareLink.props['aria-label']).toBe('去对比：波希米亚（帝王缺金）');
      expect(view.root.findAll((node) => node.props.className === 'dash-row-actions')).toHaveLength(0);

      const table = view.root.findByProps({ className: 'dash-table dash-scissors-table' });
      const cells = table.findAll((node) => typeof node.props.className === 'string' && node.props.className.includes('dash-peak-cell'));
      expect(cells).toHaveLength(8);
      for (const cell of cells) {
        expect(cell.findAllByType('a')).toHaveLength(0);
        expect(textOfInstance(cell)).not.toMatch(/（[^）]*，[+−-]\d+\.\d）/);
      }

      const mobile = view.root.findByProps({ className: 'dash-mobile-list' });
      const mobilePeakDd = mobile.findAllByType('dd').filter((node) => node.props.className === 'dash-peak-dd');
      expect(mobilePeakDd).toHaveLength(5);
      expect(mobilePeakDd.every((node) => peakCells(node).length === 1)).toBe(true);
      const mobileBohemians = mobile.findAllByType('li').find((node) => textOfInstance(node).includes('波希米亚'));
      expect(mobileBohemians).toBeDefined();
      expect(mobileBohemians!.find((node) => node.type === Link && node.props.className === 'dash-civ-link').props.to).toBe('/civ/Bohemians');
      expect(mobileBohemians!.find((node) => node.type === Link && node.props.className === 'dash-row-compare').props['aria-label']).toBe(
        '去对比：波希米亚（帝王缺金）',
      );

      const expand = view.root.findByProps({ className: 'btn btn-secondary dash-expand-btn' });
      await act(async () => {
        expand.props.onClick();
      });
      const collapse = view.root.findByProps({ className: 'btn btn-secondary dash-expand-btn' });
      expect(collapse.props['aria-expanded']).toBe(true);
      expect(firstText(collapse, 'dash-cap-wide')).toBe('8');
      expect(firstText(collapse, 'dash-cap-narrow')).toBe('5');

      const note = view.root.findByProps({ className: 'dash-list-note' });
      expect(textOfInstance(note)).toBe(
        '主力列兵种为该轴首推免金代表，分数反映整条轴无金表现；免金转化科技按已研究生效计。点文明名看文明详情；点行尾「去对比」会带入缺金状态，可在文明对比页看科技前提与逐轴相对有金的分差，对侧文明自动补齐。',
      );
      const allText = textOf(view);
      for (const term of SCISSORS_BANNED) expect(allText, term).not.toContain(term);
    } finally {
      view.unmount();
    }
  });

  it('城堡蜀双轴并列按固定顺序渲染，后置顿号与 wbr 结构完整，最怕没金手机列表保留并列第 5 显 6 行', async () => {
    const view = await renderScissors(a3Full, a3None, 3);
    try {
      const mobileDropItems = view.root.findByProps({ className: 'dash-mobile-list' }).findAllByType('li');
      expect(mobileDropItems).toHaveLength(6);
      const mobileDropText = mobileDropItems.map(textOfInstance).join(' ');
      expect(mobileDropText).toContain('印度斯坦');
      expect(mobileDropText).toContain('波希米亚');
      const castleBohemians = mobileDropItems.find((node) => textOfInstance(node).includes('波希米亚'))!;
      expect(castleBohemians.find((node) => node.type === Link && node.props.className === 'dash-row-compare').props['aria-label']).toBe(
        '去对比：波希米亚（城堡缺金）',
      );
      await sortByNoneMilPeak(view);
      const expand = view.root.findAllByType('button').find((node) => textOfInstance(node).includes('展开全部'));
      if (!expand) throw new Error('missing expand button');
      await act(async () => {
        expand.props.onClick();
      });
      const shu = desktopRow(view, '蜀');
      expect(textOfInstance(shu)).toContain('第 55');
      expect(firstText(shu, 'dash-peak-score')).toBe('4.1');
      const items = shu.findAll((node) => node.props.className === 'dash-peak-item nw');
      expect(items.map(textOfInstance)).toEqual(['精锐掷矛手（远程）、', '长枪兵（步兵）']);
      expect(shu.findAllByType('wbr')).toHaveLength(1);
      expect(textOfInstance(shu)).not.toMatch(/^\s*、/);
    } finally {
      view.unmount();
    }
  });

  it('单轴空 lines 合成回退仅显示轴名，无空括号或 undefined', async () => {
    const none = structuredClone(a4None);
    none.civs.Magyars!.axes.cavalry.lines = [];
    const view = await renderScissors(a4Full, none, 4);
    try {
      await sortByNoneMilPeak(view);
      const magyars = desktopRow(view, '马扎尔');
      expect(firstText(magyars, 'dash-peak-score')).toBe('9.6');
      expect(firstText(magyars, 'dash-peak-axis')).toBe('骑兵');
      expect(magyars.findAll((node) => node.props.className === 'dash-peak-unit')).toHaveLength(0);
      expect(textOfInstance(magyars)).not.toContain('（）');
      expect(textOfInstance(magyars)).not.toContain('undefined');
    } finally {
      view.unmount();
    }
  });

  it('全 5 轴非 ok 合成回退显示 0.0 暂无免金主力且卡 3 不输出空括号', async () => {
    const none = structuredClone(a4None);
    for (const entry of Object.values(none.civs)) disableFieldMilAxes(entry);
    const view = await renderScissors(a4Full, none, 4);
    try {
      const table = view.root.findByProps({ className: 'dash-table dash-scissors-table' });
      const firstCell = table.findAll((node) => typeof node.props.className === 'string' && node.props.className.includes('dash-peak-cell'))[0]!;
      expect(firstText(firstCell, 'dash-peak-score')).toBe('0.0');
      expect(firstText(firstCell, 'dash-peak-empty')).toBe('暂无免金主力');
      const card3 = view.root.findAllByProps({ className: 'dash-kpi' })[2]!;
      const small = card3.findByType('small');
      expect(small.findAll((node) => node.props.className === 'dash-kpi-unit')).toHaveLength(0);
      expect(textOfInstance(small)).not.toContain('（）');
      expect(textOfInstance(small)).not.toContain('undefined');
    } finally {
      view.unmount();
    }
  });

  it('卡 3 多国并列完整列出且多轴文明括号内按固定顺序拼接', async () => {
    const none = structuredClone(a4None);
    setSyntheticPeak(none.civs.Bengalis!, 'cavalry', 9.9, 9101, '合成骠骑');
    setSyntheticPeak(none.civs.Aztecs!, 'cavalry', 9.9, 9102, '合成步骑');
    setSyntheticPeak(none.civs.Celts!, 'cavalry', 9.9, 9103, '合成骑士');
    setSyntheticPeak(none.civs.Celts!, 'infantry', 9.9, 9104, '合成剑士');
    const view = await renderScissors(a4Full, none, 4);
    try {
      const card3 = view.root.findAllByProps({ className: 'dash-kpi' })[2]!;
      const small = card3.findByType('small');
      const entries = small.findAll((node) => node.props.className === 'dash-kpi-entry nw');
      expect(entries).toHaveLength(3);
      expect(entries.map(textOfInstance)).toEqual(['阿兹特克（合成步骑）、', '孟加拉（合成骠骑）、', '凯尔特（合成骑士、合成剑士）']);
      expect(small.findAllByType('wbr')).toHaveLength(2);
      expect(small.findAllByType('strong')).toHaveLength(0);
    } finally {
      view.unmount();
    }
  });
});
