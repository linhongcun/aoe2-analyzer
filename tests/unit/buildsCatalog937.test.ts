import { createElement as h } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { displayBuildMap } from '../../src/features/builds/buildMapLabel';
import BuildOrderList from '../../src/features/builds/BuildOrderList';
import { listMeta } from '../../src/features/builds/listMeta';

function textOf(node: { children: unknown[] }): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child as { children: unknown[] }))).join('');
}

function LocationProbe() {
  const location = useLocation();
  return h('p', { 'data-t': 'loc' }, `${location.search}|${JSON.stringify(location.state)}`);
}

async function renderAt(entry: string) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(h(MemoryRouter, { initialEntries: [entry] }, h(BuildOrderList), h(LocationProbe)));
  });
  return renderer;
}

describe('#937 开局目录', () => {
  it('Arabia 使用地图目录中文名，中文地图原文保留', () => {
    expect(displayBuildMap('Arabia')).toBe('阿拉伯半岛');
    expect(displayBuildMap('Arabia / 封闭地图')).toBe('阿拉伯半岛 / 封闭地图');
    expect(displayBuildMap('混合图 / 近岸安全渔场')).toBe('混合图 / 近岸安全渔场');
  });

  it('通用预览使用两步式目录，时间按 listMeta 现算且不渲染文明墙', async () => {
    const renderer = await renderAt('/builds');
    for (let i = 0; i < 40 && renderer.root.findAllByProps({ 'data-t': 'bo-time' }).length < buildOrders.length; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
    }
    const times = renderer.root.findAllByProps({ 'data-t': 'bo-time' }).map((node) => textOf(node));
    expect(times).toEqual(buildOrders.map((order) => listMeta(order).time));
    expect(renderer.root.findAllByProps({ 'data-t': 'bo-basis' }).map((node) => textOf(node))).toEqual(buildOrders.map(() => '按通用计'));
    const page = textOf(renderer.root);
    expect(page).toContain('SANDBOX');
    expect(page).toContain('沙盘');
    expect(page).toContain('先选文明与地图环境，再浏览预置经典场景、自由推演开局，或一键固定基线做单变量 A/B 对照。');
    expect(page).toContain('选择文明');
    expect(page).toContain('推演工作区');
    expect(page).toContain(`通用预览 · ${buildOrders.length} 套`);
    expect(page).not.toContain('比较并选择一套开局，再查看时间线。');
    expect(page).not.toContain('资料标注适用文明');
    expect(page).not.toContain('选一个开局，看看你会卡在哪');
    expect(page).not.toMatch(/难度|风格|beginner|intermediate|advanced/);
    const hybrid = buildOrders.find((order) => order.id === 'hybrid-fish-18')!;
    expect(page).toContain(`${hybrid.target.vils} 村民封建`);
    expect(page).toContain('阿拉伯半岛');
    expect(page).toContain('混合图 / 近岸安全渔场');
    expect(renderer.root.findAll((node) => node.props['data-t'] === 'bo-civ')).toHaveLength(0);
    expect(renderer.root.findAllByProps({ 'data-t': 'build-order' })).toHaveLength(buildOrders.length);
    expect(renderer.root.findAllByProps({ className: 'bo-steps' })).toHaveLength(0);
  });

  it('法兰克置顶两套资料标注适用并按法兰克重算，链接保留 civ', async () => {
    const renderer = await renderAt('/builds?civ=Franks');
    for (let i = 0; i < 40 && renderer.root.findAllByProps({ 'data-t': 'bo-time' }).length < buildOrders.length; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
    }
    const page = textOf(renderer.root);
    expect(page).toContain('8 套可用（2 套资料标注适用已置顶）· 到达时间已按法兰克实算');
    expect(renderer.root.findAllByProps({ 'data-t': 'bo-rec' }).map((node) => textOf(node))).toEqual(['资料标注适用', '资料标注适用']);
    expect(renderer.root.findAllByProps({ 'data-t': 'bo-basis' }).map((node) => textOf(node))).toEqual(buildOrders.map(() => '按法兰克计'));
    const firstCards = renderer.root
      .findAllByProps({ 'data-t': 'build-order' })
      .slice(0, 2)
      .map((node) => node.props.id);
    expect(firstCards).toEqual(['bo-scouts-18', 'bo-fast-castle-knights']);
    const links = renderer.root.findAll((node) => node.type === 'a' && String(node.props.href ?? node.props.to ?? '').includes('bo='));
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(String(link.props.href ?? link.props.to)).toContain('civ=Franks');
  });

  it('非法 bo 与旧 view=practice 同时清除并保留其它参数', async () => {
    const renderer = await renderAt('/builds?bo=not-a-build&civ=Franks&dist=7&house=0&step=3&var=aggr&view=practice&ref=catalog');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const probe = textOf(renderer.root.findByProps({ 'data-t': 'loc' }));
    const [search, state] = probe.split('|');
    const params = new URLSearchParams(search);
    expect(params.has('bo')).toBe(false);
    expect(params.get('civ')).toBe('Franks');
    expect(params.get('dist')).toBe('7');
    expect(params.get('house')).toBe('0');
    expect(params.get('step')).toBe('3');
    expect(params.get('var')).toBe('aggr');
    expect(params.has('view')).toBe(false);
    expect(params.get('ref')).toBe('catalog');
    expect(state).toContain('buildsInvalidBo');
    expect(textOf(renderer.root)).toContain('链接中的预置场景无效，已显示全部预置经典场景。');
  });

  it.each(['practice', 'print'])('有效 bo 带旧 view=%s 单次清理 view 并保留模拟参数', async (view) => {
    const renderer = await renderAt(`/builds?bo=scouts-18&civ=Franks&dist=4&house=0&step=1&view=${view}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const [search] = textOf(renderer.root.findByProps({ 'data-t': 'loc' })).split('|');
    const params = new URLSearchParams(search);
    expect(params.get('bo')).toBe('scouts-18');
    expect(params.get('civ')).toBe('Franks');
    expect(params.get('dist')).toBe('4');
    expect(params.get('house')).toBe('0');
    expect(params.get('step')).toBe('1');
    expect(params.has('view')).toBe(false);
  });

  it('未知 view=nope 不被误删', async () => {
    const renderer = await renderAt('/builds?bo=scouts-18&view=nope');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const [search] = textOf(renderer.root.findByProps({ 'data-t': 'loc' })).split('|');
    const params = new URLSearchParams(search);
    expect(params.get('bo')).toBe('scouts-18');
    expect(params.get('view')).toBe('nope');
  });
});
