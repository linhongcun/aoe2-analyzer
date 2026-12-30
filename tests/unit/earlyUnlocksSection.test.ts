/** Component-level rendering checks for CeilingsEarlySection dynamic branches (issue 2690). */
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import type { EarlyUnlockItem } from '../../src/domain/dashboardCeilings';
import CeilingsEarlySection from '../../src/features/dashboard/views/CeilingsEarlySection';

function renderSection(items: readonly EarlyUnlockItem[], ageFilter: 'all' | 1 | 2 | 3 = 'all', kindFilter: 'all' | 'building' | 'unit' | 'tech' = 'all') {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      createElement(
        MemoryRouter,
        null,
        createElement(CeilingsEarlySection, {
          items,
          ageFilter,
          kindFilter,
          onAgeFilterChange: () => {},
          onKindFilterChange: () => {},
          onResetFilters: () => {},
        }),
      ),
    );
  });
  return renderer;
}

const textOf = (node: ReactTestInstance | string): string => {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
};

const sampleBase = (overrides: Partial<EarlyUnlockItem>): EarlyUnlockItem => ({
  key: 'unit:93:Armenians',
  kind: 'unit',
  id: 93,
  zh: '长矛兵',
  pic: 93,
  civ: 'Armenians',
  civZh: '亚美尼亚',
  earlyAge: 1,
  modeAge: 2,
  modeCount: 55,
  totalCivs: 56,
  catalogAge: 2,
  canDuel: false,
  opponentCiv: null,
  opponentCivZh: null,
  simHref: '/simulator?u=93&civ=Armenians&age=1&techs=',
  detailHref: '/unit/93',
  techTreeHref: null,
  techHref: null,
  duelHref: null,
  ...overrides,
});

describe('CeilingsEarlySection dynamic branches (issue 2690)', () => {
  it('renders sr-only sole-civ label only when totalCivs - modeCount === 1 and computes dynamic age lead', () => {
    const renderer = renderSection([
      sampleBase({ key: 'unit:93:Armenians', modeCount: 55, totalCivs: 56, earlyAge: 1, modeAge: 2 }),
      sampleBase({ key: 'unit:93:Cumans', civ: 'Cumans', civZh: '库曼', modeCount: 50, totalCivs: 56, earlyAge: 1, modeAge: 3 }),
    ]);
    const cards = renderer.root.findAll((el) => el.type === 'li' && el.props.className === 'ceil-early-card');
    expect(cards).toHaveLength(2);
    const firstAhead = cards[0]!.findByProps({ className: 'ceil-early-ahead' });
    expect(textOf(firstAhead)).toBe('仅该文明提前 1 时代');
    expect(firstAhead.findAllByProps({ className: 'sr-only' })).toHaveLength(1);
    const secondAhead = cards[1]!.findByProps({ className: 'ceil-early-ahead' });
    expect(textOf(secondAhead)).toBe('提前 2 时代');
    expect(secondAhead.findAllByProps({ className: 'sr-only' })).toHaveLength(0);
    renderer.unmount();
  });

  it('shows duel link and hides hint only when both duelHref and opponentCivZh exist', () => {
    const duelHref = '/duel?a=93.Armenians.1.f&b=93.Goths.1.f&m=1';
    const renderer = renderSection([
      sampleBase({ key: 'u:with-duel', duelHref, opponentCiv: 'Goths', opponentCivZh: '哥特', canDuel: true }),
      sampleBase({ key: 'u:missing-name', duelHref, opponentCiv: 'Goths', opponentCivZh: null, canDuel: true }),
      sampleBase({ key: 'u:no-duel', duelHref: null, opponentCiv: null, opponentCivZh: null }),
      sampleBase({
        key: 'tech:202:Burgundians',
        kind: 'tech',
        id: 202,
        zh: '双刃斧',
        pic: 202,
        civ: 'Burgundians',
        civZh: '勃艮第',
        simHref: null,
        detailHref: '/tech/202',
        techTreeHref: '/civ/Burgundians?tab=techtree',
        techHref: '/tech/202?civ=Burgundians',
      }),
    ]);
    const cards = renderer.root.findAll((el) => el.type === 'li' && el.props.className === 'ceil-early-card');
    expect(cards).toHaveLength(4);

    // Duel link present, no-duel hint absent
    const c0Links = cards[0]!.findAllByType('a');
    expect(c0Links).toHaveLength(3);
    expect(c0Links[2]!.props.href).toBe(duelHref);
    expect(c0Links[2]!.props.title).toBe('单位单挑 PK（亚美尼亚 对 哥特）');
    expect(textOf(c0Links[2]!)).toBe('单位单挑 PK（vs 哥特）');
    expect(cards[0]!.findAllByProps({ className: 'ceil-early-no-duel' })).toHaveLength(0);

    // Missing opponentCivZh: no empty parens, no PK link, hint shown
    const c1Links = cards[1]!.findAllByType('a');
    expect(c1Links).toHaveLength(2);
    expect(textOf(cards[1]!)).not.toContain('vs ');
    expect(textOf(cards[1]!)).not.toContain('（）');
    expect(textOf(cards[1]!.findByProps({ className: 'ceil-early-no-duel' }))).toBe('无合适单挑对照');

    // Null duelHref: hint shown
    expect(cards[2]!.findAllByType('a')).toHaveLength(2);
    expect(textOf(cards[2]!.findByProps({ className: 'ceil-early-no-duel' }))).toBe('无合适单挑对照');

    // Tech card: exact accessible labels, no PK, no hint
    const c3Links = cards[3]!.findAllByType('a');
    expect(c3Links).toHaveLength(2);
    expect(c3Links[0]!.props['aria-label']).toBe('看文明科技树（勃艮第，核对双刃斧的提前解锁位置）');
    expect(c3Links[1]!.props['aria-label']).toBe('科技详情（双刃斧的效果与费用）');
    expect(cards[3]!.findAllByProps({ className: 'ceil-early-no-duel' })).toHaveLength(0);

    // Status line contains only hit readout, not shared guide or static counts
    const status = renderer.root.findByProps({ role: 'status' });
    expect(status.props['aria-atomic']).toBe('true');
    expect(textOf(status)).toBe('命中 4 / 4 项同时符合时代和类型');
    renderer.unmount();
  });
});
