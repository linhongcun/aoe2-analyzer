import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import {
  calculateEcoPayoff,
  DEFAULT_PAYOFF,
  isPayoffCivTechId,
  payoffAvailable,
  payoffCivTargets,
  payoffEntryHref,
  PAYOFF_BASELINE,
  PAYOFF_TARGETS,
  type EcoPayoffConfig,
} from '../../src/domain/ecoPayoff';
import { fmtClock, gatherModel } from '../../src/domain/realCost';
import type { ProductionContext } from '../../src/domain/production';
import { EcoPayoffResult } from '../../src/features/ecoPayoff/EcoPayoffResult';

let ctx: ProductionContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

const EXTRA_NOTE_506 = '圣物 +10%、商路 +10% 与市场交易税降至 10% 属于未计入本次纯采金劳动量回本的额外收益。';
const plan = (values: Partial<EcoPayoffConfig> = {}): EcoPayoffConfig => ({
  ...DEFAULT_PAYOFF,
  known: [],
  workers: { ...DEFAULT_PAYOFF.workers },
  ...values,
});
const workersOf = (key: 'Food' | 'Wood' | 'Gold' | 'Stone', n: string) => ({
  Food: '0',
  Wood: '0',
  Gold: '0',
  Stone: '0',
  [key]: n,
});

describe('Issue 1477 经济科技收益接入印度斯坦大干道（506）与零漂移隔离', () => {
  it.each([
    {
      name: '帝王 28 金农研究大干道（UX 图 1/2/3）',
      age: 4,
      target: 506,
      known: [55, 182, 202, 203, 221, 213, 249],
      workers: workersOf('Gold', '28'),
      beforeMin: 25.91,
      afterMin: 28.11,
      gainPerMin: 61.49,
      gain: 573.94,
      investment: 860.55,
      windowLabourGain: 1328.88,
      balSec: 402.64,
      balClock: '6:42',
      expectExtraNote: true,
    },
    {
      name: '帝王 15 金农研究大干道',
      age: 4,
      target: 506,
      known: [55, 182, 202, 203, 221, 213, 249],
      workers: workersOf('Gold', '15'),
      beforeMin: 25.91,
      afterMin: 28.11,
      gainPerMin: 32.94,
      gain: 307.47,
      investment: 860.55,
      windowLabourGain: 711.9,
      balSec: 716.93,
      balClock: '11:56',
      expectExtraNote: true,
    },
    {
      name: '帝王 46 金农研究大干道',
      age: 4,
      target: 506,
      known: [55, 182, 202, 203, 221, 213, 249],
      workers: workersOf('Gold', '46'),
      beforeMin: 25.91,
      afterMin: 28.11,
      gainPerMin: 101.03,
      gain: 942.91,
      investment: 860.55,
      windowLabourGain: 2183.16,
      balSec: 260.74,
      balClock: '4:20',
      expectExtraNote: true,
    },
    {
      name: '帝王已研大干道后评估钻井采金法 182（UX 图 3 下左）',
      age: 4,
      target: 182,
      known: [55, 202, 203, 221, 213, 249, 506],
      workers: workersOf('Gold', '28'),
      beforeMin: 24.94,
      afterMin: 28.11,
      gainPerMin: 88.77,
      gain: 776.77,
      investment: 476.01,
      windowLabourGain: 1868.74,
      balSec: 208.73,
      balClock: '3:28',
      expectExtraNote: false,
    },
    {
      name: '帝王未研大干道评估钻井采金法 182 对照',
      age: 4,
      target: 182,
      known: [55, 202, 203, 221, 213, 249],
      workers: workersOf('Gold', '28'),
      beforeMin: 22.95,
      afterMin: 25.91,
      gainPerMin: 82.86,
      gain: 724.99,
      investment: 476.01,
      windowLabourGain: 1895.01,
      balSec: 206.87,
      balClock: '3:26',
      expectExtraNote: false,
    },
    {
      name: '城堡已研大干道后评估金矿开采 55（20 金农）',
      age: 3,
      target: 55,
      known: [506],
      workers: workersOf('Gold', '20'),
      beforeMin: 19.09,
      afterMin: 21.2,
      gainPerMin: 42.1,
      gain: 399.98,
      investment: 437.24,
      windowLabourGain: 1256.87,
      balSec: 228.29,
      balClock: '3:48',
      expectExtraNote: false,
    },
  ])(
    '印度斯坦 $name 精确吻合固定数据与非阻断说明口径',
    ({ age, target, known, workers, beforeMin, afterMin, gainPerMin, gain, investment, windowLabourGain, balSec, balClock, expectExtraNote }) => {
      const r = calculateEcoPayoff(ctx, plan({ civ: 'Hindustanis', age, target, known, workers, distance: '3', minutes: '10' }));
      expect(r.errors).toEqual([]);
      expect(r.warnings).toEqual([]);
      expect(r.complete).toBe(true);
      expect(r.state).toBe('ready');
      const gold = r.resources.find((x) => x.key === 'Gold')!;
      expect(gold.beforeRate * 60).toBeCloseTo(beforeMin, 2);
      expect(gold.afterRate * 60).toBeCloseTo(afterMin, 2);
      expect(gold.gainPerMinute).toBeCloseTo(gainPerMin, 2);
      expect(gold.gain).toBeCloseTo(gain, 2);
      expect(r.investment).toBeCloseTo(investment, 2);
      expect(r.windowLabourGain).toBeCloseTo(windowLabourGain, 2);
      expect(r.balance).toBeCloseTo(balSec, 2);
      expect(fmtClock(r.balance!)).toBe(balClock);
      expect(r.extraNotes).toEqual(expectExtraNote ? [EXTRA_NOTE_506] : []);
    },
  );

  it('已研究大干道且目标为 506 时走标准 already 态且不重复输出额外收益提示；#/tech/506 落地默认金农为 0 正常出 ready 态', () => {
    const already = calculateEcoPayoff(ctx, plan({ civ: 'Hindustanis', age: 4, target: 506, known: [506], workers: workersOf('Gold', '28') }));
    expect(already.errors).toEqual([]);
    expect(already.warnings).toEqual([]);
    expect(already.state).toBe('already');
    expect(already.cost).toEqual({});
    expect(already.time).toBe(0);
    expect(already.balance).toBeNull();
    expect(already.extraNotes).toEqual([]);

    const landing = calculateEcoPayoff(ctx, plan({ civ: 'Hindustanis', age: 3, target: 506 }));
    expect(landing.errors).toEqual([]);
    expect(landing.warnings).toEqual([]);
    expect(landing.complete).toBe(true);
    expect(landing.state).toBe('ready');
    expect(landing.balance).toBeNull();
    expect(landing.investment).toBeCloseTo(1134.52, 2);
    const gold = landing.resources.find((x) => x.key === 'Gold')!;
    expect(gold.beforeRate * 60).toBeCloseTo(17.74, 2);
    expect(gold.afterRate * 60).toBeCloseTo(19.09, 2);
    expect(landing.extraNotes).toEqual([EXTRA_NOTE_506]);
  });

  it('全 56 文明 × 4 时代严格门控，且印度斯坦城堡基准分组稳定置后防跳动', () => {
    const hits: string[] = [];
    for (const civ of civs) {
      for (const age of [1, 2, 3, 4]) {
        const civTargets = payoffCivTargets(ctx, { civ: civ.en, age });
        const avail = payoffAvailable(ctx, { civ: civ.en, age });
        if (civTargets.length) hits.push(`${civ.en}@${age}:${civTargets.map((t) => t.id).join(',')}`);
        if (civ.en === 'Hindustanis' && age >= 3) {
          expect(avail.map((t) => t.id)).toContain(506);
          const groups = [...new Set(avail.map((t) => t.bz.replace(/\n/g, '')))];
          expect(groups.at(-1)).toBe('城堡');
          expect(groups.slice(0, 3)).toEqual(['城镇中心', '伐木场', '采矿场']);
        } else {
          expect(avail.map((t) => t.id)).not.toContain(506);
        }
      }
    }
    expect(hits).toEqual(['Hindustanis@3:506', 'Hindustanis@4:506']);
  });

  it('不可用文明/时代携带 target=506 与 known=506 显式报中文错误，非法科技号保留兜底文案', () => {
    for (const cfg of [
      { civ: 'Byzantines', age: 4, target: 506, known: [506] },
      { civ: 'Hindustanis', age: 2, target: 506, known: [506] },
    ]) {
      const r = calculateEcoPayoff(ctx, plan(cfg));
      expect(r.state).toBe('invalid');
      expect(r.balance).toBeNull();
      expect(r.extraNotes).toEqual([]);
      expect(r.errors).toEqual(['大干道在当前文明或时代不可用。', '已有科技「大干道」在当前文明或时代不可用。']);
    }

    const unknownTarget = calculateEcoPayoff(ctx, plan({ target: 999999, known: [999999] }));
    expect(unknownTarget.state).toBe('invalid');
    expect(unknownTarget.errors).toEqual(['请选择支持的伐木、采金、采石或适用文明采集科技作为目标。', '已有科技 ID 999999 在当前文明或时代不可用。']);

    const baselineOnly = calculateEcoPayoff(ctx, plan({ target: 213 }));
    expect(baselineOnly.state).toBe('invalid');
    expect(baselineOnly.errors).toEqual(['请选择支持的伐木、采金、采石或适用文明采集科技作为目标。']);
  });

  it('isPayoffCivTechId、payoffEntryHref、零硬编码守卫、默认 gatherModel 隔离与 SSR 格式验证', () => {
    expect(PAYOFF_TARGETS).toEqual([202, 203, 221, 55, 182, 278, 279]);
    expect(PAYOFF_BASELINE).toEqual([202, 203, 221, 55, 182, 278, 279, 213, 249]);

    expect(isPayoffCivTechId(506)).toBe(true);
    for (const id of [...PAYOFF_BASELINE, 0, 999999, Number.NaN]) expect(isPayoffCivTechId(id)).toBe(false);

    expect(payoffEntryHref(ctx.core.techById[506]!)).toBe('/eco-payoff?civ=Hindustanis&target=506&age=3');
    for (const id of PAYOFF_TARGETS) {
      const t = ctx.core.techById[id]!;
      expect(payoffEntryHref(t)).toBe(`/eco-payoff?civ=Byzantines&target=${id}&age=${t.age}`);
    }
    for (const id of [213, 249, 13, 34]) expect(payoffEntryHref(ctx.core.techById[id]!)).toBeNull();

    // 默认 gatherModel() 不启用 civEcoTechs
    const gBase = gatherModel(4, 'Hindustanis', { techIds: new Set([55, 182]) });
    const gWith506Default = gatherModel(4, 'Hindustanis', { techIds: new Set([55, 182, 506]) });
    expect(gWith506Default.rate).toEqual(gBase.rate);

    // 生产源码去注释后不得硬编码 506
    for (const file of [
      'src/domain/ecoPayoff.ts',
      'src/features/ecoPayoff/EcoPayoff.tsx',
      'src/features/ecoPayoff/EcoPayoffResult.tsx',
      'src/features/techs/components/TechDetail.tsx',
    ]) {
      const codeOnly = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      expect(codeOnly, `${file} must not hardcode 506`).not.toMatch(/\b506\b/);
    }

    // SSR 核对 .eco-extra-note 逐字文案、.num.nw 包装与去尾零格式（711.9）
    const r15 = calculateEcoPayoff(
      ctx,
      plan({ civ: 'Hindustanis', age: 4, target: 506, known: [55, 182, 202, 203, 221, 213, 249], workers: workersOf('Gold', '15') }),
    );
    const html = renderToStaticMarkup(createElement(StaticRouter, { location: '/eco-payoff' }, createElement(EcoPayoffResult, { result: r15, errors: [] })));
    expect(html).toContain('data-testid="eco-extra-note" role="note"');
    expect(html).toContain(
      '<strong>额外未计入收益：</strong>圣物 <span class="num nw">+10%</span>、商路 <span class="num nw">+10%</span> 与市场交易税降至 <span class="num nw">10%</span> 属于未计入本次纯采金劳动量回本的额外收益。',
    );
    expect(html).toContain('711.9 村民秒');
    expect(html).toContain('单村民：<span class="num nw">25.91</span> 至 <span class="num nw">28.11 / 分钟</span>');
    expect(html).toContain('<strong class="num nw" data-testid="eco-research-time">40 秒</strong>');
  });
});
