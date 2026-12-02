import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { allNumeric, makeSimContext, simTechs, simulate, type SimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import ShareImage from '../../src/shared/ui/ShareImage';
import { ArmorClasses, BonusTable } from '../../src/shared/ui/sim/SimPanel';
import { BONUS_EPS, fmtBonusDelta, fmtBonusNum, hasBonusDelta } from '../../src/shared/utils/simFormat';

let core: Core;
let trees: Trees;
let ctx: SimContext;

beforeAll(async () => {
  core = await loadCore();
  trees = await loadTrees();
  ctx = makeSimContext(core.techs, trees);
});

describe('issue 1780 展示层浮点格式化与 BonusTable / ArmorClasses', () => {
  it('fmtBonusNum / hasBonusDelta / fmtBonusDelta 正确处理攻城技师浮点尾差、负零与噪声', () => {
    expect(fmtBonusNum(6)).toBe('6');
    expect(fmtBonusNum(7.199999999999999)).toBe('7.2');
    expect(fmtBonusNum(1.2000000000000002)).toBe('1.2');
    expect(fmtBonusNum(1.1999999999999993)).toBe('1.2');
    expect(fmtBonusNum(-0)).toBe('0');
    expect(fmtBonusNum(-1e-12)).toBe('0');
    expect(fmtBonusNum(-0.001)).toBe('0');
    expect(fmtBonusNum(0.333333)).toBe('0.33');
    expect(fmtBonusNum(2.5)).toBe('2.5');
    expect(fmtBonusNum(-3)).toBe('-3');
    expect(fmtBonusNum(Number.NaN)).toBe('0');
    expect(fmtBonusNum(Number.POSITIVE_INFINITY)).toBe('0');

    expect(hasBonusDelta(7.199999999999999, 6)).toBe(true);
    expect(hasBonusDelta(6 + BONUS_EPS * 0.5, 6)).toBe(false);
    expect(fmtBonusDelta(7.199999999999999, 6)).toBe('+1.2');
    expect(fmtBonusDelta(6, 7.199999999999999)).toBe('-1.2');
    expect(fmtBonusDelta(6 + 1e-12, 6)).toBe('');
    expect(fmtBonusDelta(6.001, 6)).toBe('');
  });

  it('罗马重型弩炮帝王满科：simulator.ts 底层精度零改动，BonusTable 输出 6 / +1.2 / 7.2 且包在可聚焦横滚容器内', () => {
    const unit = core.unitById[542]!;
    const avail = simTechs(ctx, unit, 'Romans');
    const base = simulate(ctx, unit, 'Romans', 4, new Set(), new Set());
    const full = simulate(ctx, unit, 'Romans', 4, allNumeric(avail), new Set());

    // 底层 simulator.ts 仍保留原始 IEEE 754 计算结果，未做截断
    const buildingKey = Object.keys(full.bonus).find((k) => k.includes('建筑') && full.bonus[k]! > (base.bonus[k] ?? 0));
    expect(buildingKey).toBeDefined();
    expect(base.bonus[buildingKey!]).toBe(6);
    expect(full.bonus[buildingKey!]).toBeCloseTo(7.2, 10);

    const html = renderToStaticMarkup(
      createElement(BonusTable, {
        B: base.bonus,
        S: full.bonus,
        scrollLabel: 'A 方克制加成表',
      }),
    );
    expect(html).toContain('class="sim-table-scroll"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('aria-label="A 方克制加成表"');
    expect(html).toContain('<span class="num nw">6</span>');
    expect(html).toContain('<span class="up num nw">+1.2</span>');
    expect(html).toContain('<b class="num nw">7.2</b>');
    expect(html).not.toMatch(/\.\d{3,}/);
  });

  it('ArmorClasses 对浮点值做展示层格式化，同时保留 CLASS_AKA 条件 aria-label', () => {
    const html = renderToStaticMarkup(
      createElement(ArmorClasses, {
        list: [
          ['攻城武器', 7.199999999999999],
          ['冲击步兵', 0],
        ],
      }),
    );
    expect(html).toContain('攻城武器 <span class="num nw">7.2</span>');
    expect(html).toContain('aria-label="冲击步兵 0（旧称：鹰战士类）"');
    expect(html).not.toMatch(/\.\d{3,}/);
    // 无旧称的普通类别不应无条件附带 aria-label
    expect(html).not.toContain('aria-label="攻城武器');
  });
});

describe('issue 1780 ShareImage P2-3 !error 重绘守卫', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete (globalThis as Record<string, unknown>).document;
    delete (globalThis as Record<string, unknown>).window;
    delete (globalThis as Record<string, unknown>).getComputedStyle;
    delete (globalThis as Record<string, unknown>).MutationObserver;
    delete (globalThis as Record<string, unknown>).__DATA_SOURCES__;
  });

  it('主题切换自动重绘抛错后不会在 error 非空状态下死循环重试', async () => {
    vi.useFakeTimers();
    let observerCb: (() => void) | null = null;
    const dataset: Record<string, string> = { theme: 'light' };
    let drawCalls = 0;
    let shouldFail = false;

    const fakeCtx = {
      fillStyle: '',
      strokeStyle: '',
      font: '',
      fillRect: () => {},
      strokeRect: () => {},
      fillText: () => {},
      drawImage: () => {},
      measureText: (value: string) => ({ width: value.length * 10 }),
    };

    const fakeDoc = {
      baseURI: 'https://example.com/aoe2-analyzer/',
      documentElement: { dataset },
      fonts: { ready: Promise.resolve() },
      createElement: (tag: string) => {
        if (tag === 'canvas') {
          drawCalls += 1;
          return {
            width: 0,
            height: 0,
            getContext: () => (shouldFail ? null : fakeCtx),
            toDataURL: () => 'data:image/png;base64,OK',
          };
        }
        return {};
      },
    };

    (globalThis as Record<string, unknown>).document = fakeDoc;
    (globalThis as Record<string, unknown>).window = {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };
    (globalThis as Record<string, unknown>).getComputedStyle = () => ({
      getPropertyValue: () => '#000000',
    });
    (globalThis as Record<string, unknown>).MutationObserver = class {
      constructor(cb: () => void) {
        observerCb = cb;
      }
      observe() {}
      disconnect() {}
    };
    (globalThis as Record<string, unknown>).__DATA_SOURCES__ = { patch: { build: '188329' } };

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        createElement(MemoryRouter, { initialEntries: ['/duel'] }, createElement(ShareImage, { title: '测试对决', stats: [['胜方', 'A']], note: '测试备注' })),
      );
    });

    const genBtn = renderer.root.findAllByType('button')[0]!;
    await act(async () => {
      genBtn.props.onClick();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(drawCalls).toBe(1);

    // 切换主题触发自动重绘，本次强制失败
    shouldFail = true;
    dataset.theme = 'dark';
    await act(async () => {
      observerCb?.();
    });
    await act(async () => {
      vi.advanceTimersByTime(10);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(drawCalls).toBe(2);

    // 继续推进定时器，绝不能进入无限重绘死循环
    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(drawCalls).toBe(2);

    await act(async () => {
      renderer.unmount();
    });
  });
});
