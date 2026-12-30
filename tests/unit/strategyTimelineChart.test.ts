/** 共享纯 SVG 时序曲线单测（分段线性 / step-after / 空态禁挂 slider / 零跨度 / 重合 x / 无损 commitText，issue 2681）。 */
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StrategyTimelineChart } from '../../src/features/strategy/components/StrategyTimelineChart';
import type { StrategyTimelinePoint } from '../../src/features/strategy/strategyWorkbenchContract';

const makePoints = (): readonly StrategyTimelinePoint[] => [
  { id: 'p0', x: 0, y: 0, kind: 'origin', xLabel: '0:00', eventLabel: '出发', yLabel: '0.00 金', ariaValueText: '出发 0 金', selectable: false },
  { id: 'p1', x: 31.4, y: 0, kind: 'event', xLabel: '0:31.4', eventLabel: '第 1 件交存', yLabel: '0.00 金', ariaValueText: '第 1 件交存', selectable: false },
  { id: 'p2', x: 600, y: 805.82, kind: 'regular', xLabel: '10:00', eventLabel: '出发 10 分', yLabel: '805.82 金', ariaValueText: '10 分 805.82 金', selectable: true, commitValue: 10, commitText: '10' },
  { id: 'p3', x: 1800, y: 2605.82, kind: 'selected', xLabel: '30:00', eventLabel: '出发 30 分', yLabel: '2,605.82 金', ariaValueText: '30 分 2,605.82 金', selectable: true, commitValue: 30, commitText: '30' },
];

describe('StrategyTimelineChart (issue 2681)', () => {
  it('omits role=slider in empty state and renders action button', () => {
    const html = renderToStaticMarkup(
      createElement(StrategyTimelineChart, {
        id: 'empty-chart',
        title: '累计产金',
        subtitle: '测试空态',
        yUnitLabel: '金',
        xOriginLabel: '己门出发',
        interpolation: 'piecewise-linear',
        points: [],
        selectedX: 0,
        emptyState: { reason: '缺少路程样本。', actionLabel: '更改路程', onAction: () => {} },
      }),
    );
    expect(html).not.toContain('role="slider"');
    expect(html).not.toContain('aria-valuemax="-1"');
    expect(html).toContain('缺少路程样本。');
    expect(html).toContain('更改路程');
  });

  it('handles zero-span post=0 single point and step-after coincident events without NaN', () => {
    const pts: readonly StrategyTimelinePoint[] = [
      { id: 'origin', x: 0, yBefore: 8800, y: 7800, kind: 'origin', xLabel: '0:00', eventLabel: '抵帝', yBeforeLabel: '8,800 金', yLabel: '7,800 金', ariaValueText: '抵帝余 7,800 金', selectable: false },
      { id: 'chem', x: 0, yBefore: 7800, y: 7600, kind: 'event', xLabel: '0:00', eventLabel: '点研化学', yBeforeLabel: '7,800 金', yLabel: '7,600 金', ariaValueText: '化学扣后 7,600 金', selectable: false },
    ];
    const html = renderToStaticMarkup(
      createElement(StrategyTimelineChart, {
        id: 'fi-zero',
        title: '墙内安全金余额',
        subtitle: '零跨度测试',
        yUnitLabel: '金',
        xOriginLabel: '抵帝完成',
        interpolation: 'step-after',
        readOnly: true,
        points: pts,
        selectedX: 0,
      }),
    );
    expect(html).toContain('role="slider"');
    expect(html).not.toContain('NaN');
    expect(html).toContain('aria-valuenow="1"');
    expect(html).toContain('7,600 金');
  });

  it('supports keyboard stepping, non-selectable read-only points, Escape cancel, and lossless commitText', async () => {
    const onSelect = vi.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        createElement(StrategyTimelineChart, {
          id: 'relic-chart',
          title: '累计产金',
          subtitle: '键盘交互',
          yUnitLabel: '金',
          xOriginLabel: '己门出发',
          interpolation: 'piecewise-linear',
          points: [
            ...makePoints(),
            { id: 'precise', x: 60000000, y: 90000000, kind: 'regular', xLabel: '999999.999999999999', eventLabel: '极值点', yLabel: '90,000,000.00 金', ariaValueText: '极值', selectable: true, commitValue: Number('999999.999999999999'), commitText: '999999.999999999999' },
          ],
          selectedX: 1800,
          selectedPointId: 'p3',
          onSelectPoint: onSelect,
        }),
      );
    });
    const slider = renderer.root.findByProps({ role: 'slider' });
    expect(slider.props['aria-valuenow']).toBe(3);

    // Home -> p0 (non-selectable), Enter must NOT call onSelect
    await act(async () => { slider.props.onKeyDown({ key: 'Home', preventDefault: () => {}, stopPropagation: () => {} }); });
    expect(renderer.root.findByProps({ role: 'slider' }).props['aria-valuenow']).toBe(0);
    await act(async () => { renderer.root.findByProps({ role: 'slider' }).props.onKeyDown({ key: 'Enter', preventDefault: () => {}, stopPropagation: () => {} }); });
    expect(onSelect).not.toHaveBeenCalled();

    // End -> precise point, Enter passes lossless commitText
    await act(async () => { renderer.root.findByProps({ role: 'slider' }).props.onKeyDown({ key: 'End', preventDefault: () => {}, stopPropagation: () => {} }); });
    await act(async () => { renderer.root.findByProps({ role: 'slider' }).props.onKeyDown({ key: 'Enter', preventDefault: () => {}, stopPropagation: () => {} }); });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]?.commitText).toBe('999999.999999999999');

    // Escape cancels preview back to selectedPointId (Enter reset activeIdx to defaultIdx=3)
    await act(async () => { renderer.root.findByProps({ role: 'slider' }).props.onKeyDown({ key: 'ArrowLeft', preventDefault: () => {}, stopPropagation: () => {} }); });
    expect(renderer.root.findByProps({ role: 'slider' }).props['aria-valuenow']).toBe(2);
    await act(async () => { renderer.root.findByProps({ role: 'slider' }).props.onKeyDown({ key: 'Escape', preventDefault: () => {}, stopPropagation: () => {} }); });
    expect(renderer.root.findByProps({ role: 'slider' }).props['aria-valuenow']).toBe(3);

    // Toggle points table & verify pointercancel triggers cancel callback
    const cancelSpy = vi.fn();
    await act(async () => {
      renderer.update(
        createElement(StrategyTimelineChart, {
          id: 'relic-chart',
          title: '累计产金',
          subtitle: '键盘交互',
          yUnitLabel: '金',
          xOriginLabel: '己门出发',
          interpolation: 'piecewise-linear',
          points: makePoints(),
          selectedX: 1800,
          selectedPointId: 'p3',
          sliderDataAttrs: { 'data-relic-dur-suppress': 'true' },
          onInteractCancel: cancelSpy,
        }),
      );
    });
    expect(renderer.root.findByProps({ role: 'slider' }).props['data-relic-dur-suppress']).toBe('true');
    await act(async () => { renderer.root.findByProps({ role: 'slider' }).props.onPointerCancel(); });
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    const toggle = renderer.root.findAllByType('button').find((b) => b.findAllByType('span').some((s) => s.children.includes('查看逐点读数')))!;
    await act(async () => { toggle.props.onClick(); });
    expect(renderer.root.findAllByType('table')).toHaveLength(1);
    await act(async () => { renderer.unmount(); });
  });
});
