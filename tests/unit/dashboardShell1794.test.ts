import { createElement as h } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import DashboardPage from '../../src/features/dashboard/DashboardPage';
import { DASHBOARD_VIEWS, type DashboardViewDef } from '../../src/features/dashboard/dashboardRegistry';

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

const Probe = ({ label }: { label: string }) => h('div', null, label);
const injectedViews: readonly DashboardViewDef[] = [
  { key: 'windows', label: '各时代强势', shortDesc: '窗口', ownedParams: ['theater'], component: () => h(Probe, { label: 'windows-probe' }), headerDesc: 'windows-desc', renderScopeDetail: () => 'windows-scope' },
  { key: 'ceilings', label: '满科之最', shortDesc: '阈值', ownedParams: [], component: () => h(Probe, { label: 'ceilings-probe' }), headerDesc: 'ceilings-desc', renderScopeDetail: () => 'ceilings-scope' },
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
