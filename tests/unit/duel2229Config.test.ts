/** Issue 2229：四模式数值记忆、投入读数与混编失效科技去重清理的纯逻辑回归。 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { decodeDuelParams } from '../../src/domain/duelParams';
import type { MixedSideInput } from '../../src/domain/mixedDuelParams';
import {
  createDuelModeMemory,
  markDuelInternalNavigation,
  memoryDecodedDuelParams,
  reconcileDuelModeMemory,
  recordDuelNumericEdit,
  recordMixedFirstRowsAsGroup,
  seedDuelModeMemory,
  setMixedEntryQuantities,
  setMixedRowQtySource,
  swapDuelGroupMemory,
} from '../../src/features/duel/logic/duelModeMemory';
import {
  buildMixedSummaryViewModel,
  formatCostParts,
  isMixedTechErrorField,
  mixedSideInvestment,
  singleInvestmentDetailText,
  singleSideInvestment,
} from '../../src/features/duel/logic/duelInvestment';
import { aggregateMixedTechFieldErrors, analyzeMixedTechIssues, mixedObjectChangeHint, removeMixedInapplicableTechs } from '../../src/features/duel/logic/mixedInvalidTechs';
import { resolveExitDroppedTechs, resolveExitRetainedTechs, resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { ctx } from './helpers';

const franks531Input = (): MixedSideInput => ({
  civ: 'Franks',
  age: '4',
  techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'],
  rows: [
    { uid: '569', qty: '10' },
    { uid: '531', qty: '10' },
  ],
});

describe('issue 2229 mode memory', () => {
  it('keeps group, budget and time memories independent across round trips', () => {
    const memory = createDuelModeMemory();
    recordDuelNumericEdit(memory, 'na', 7);
    recordDuelNumericEdit(memory, 'nb', 10);
    expect(memoryDecodedDuelParams(memory, { mode: 'n', na: 10, nb: 10, bud: 3000, vils: 10, mins: 10 })).toMatchObject({ na: 7, nb: 10 });

    recordDuelNumericEdit(memory, 'bud', 1500);
    expect(memoryDecodedDuelParams(memory, { mode: 'r', na: 10, nb: 10, bud: 3000, vils: 10, mins: 10 })).toMatchObject({ bud: 1500 });
    expect(memoryDecodedDuelParams(memory, { mode: 'n', na: 10, nb: 10, bud: 3000, vils: 10, mins: 10 })).toMatchObject({ na: 7, nb: 10 });

    recordDuelNumericEdit(memory, 'vil', 9);
    recordDuelNumericEdit(memory, 'min', 8);
    expect(memoryDecodedDuelParams(memory, { mode: 't', na: 10, nb: 10, bud: 3000, vils: 10, mins: 10 })).toMatchObject({ vils: 9, mins: 8 });
  });

  it('carries budget-derived mixed first rows back as the remembered group counts', () => {
    const memory = createDuelModeMemory();
    setMixedEntryQuantities(memory, 'r', 11, 25);
    expect(memory.mixedQty).toMatchObject({ a: { qty: '11', source: 'budget' }, b: { qty: '25', source: 'budget' } });
    setMixedRowQtySource(memory, 'a', '12');
    recordMixedFirstRowsAsGroup(memory, {
      rule: 'frontline-v3',
      data: 'test',
      a: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '12' }] },
      b: { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '25' }] },
    });
    expect(memory.group).toEqual({ na: 12, nb: 25, source: 'mixed' });
  });




  it('does not reseed page memory twice for the same internal history entry', () => {
    const memory = createDuelModeMemory();
    expect(
      recordMixedFirstRowsAsGroup(memory, {
        rule: 'frontline-v3',
        data: 'test',
        a: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '12' }] },
        b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '25' }] },
      }),
    ).toBe(true);
    const target = new URLSearchParams('m=1&a=569.Franks.4.&b=569.Franks.4.');
    markDuelInternalNavigation(memory, target);
    reconcileDuelModeMemory(memory, target, 'PUSH', 'entry-1');
    reconcileDuelModeMemory(memory, target, 'PUSH', 'entry-1');
    expect(memory.group).toEqual({ na: 12, nb: 25, source: 'mixed' });
    reconcileDuelModeMemory(memory, target, 'POP', 'entry-2');
    expect(memory.group).toEqual({ na: 10, nb: 10, source: 'default' });
  });

  it('lets explicit valid URL numbers win while absent values fall back to page memory', () => {
    const memory = createDuelModeMemory();
    recordDuelNumericEdit(memory, 'na', 7);
    recordDuelNumericEdit(memory, 'nb', 10);
    const decode = (query: string) => decodeDuelParams(new URLSearchParams(query));
    expect(memoryDecodedDuelParams(memory, decode('m=n'), new URLSearchParams('m=n'))).toMatchObject({ na: 7, nb: 10 });
    expect(memoryDecodedDuelParams(memory, decode('m=n&na=18&nb=12'), new URLSearchParams('m=n&na=18&nb=12'))).toMatchObject({ na: 18, nb: 12 });
    expect(memoryDecodedDuelParams(memory, decode('m=n&na=0&nb=201'), new URLSearchParams('m=n&na=0&nb=201'))).toMatchObject({ na: 10, nb: 200 });
  });

  it('rebuilds external equal-time links from the target URL only', () => {
    const memory = createDuelModeMemory();
    seedDuelModeMemory(memory, new URLSearchParams('m=t&vil=9&min=8'));
    expect(memory.time).toEqual({ vils: 9, mins: 8, source: 'link' });
    seedDuelModeMemory(memory, new URLSearchParams('m=r&bud=1500'));
    expect(memory.budget).toEqual({ value: 1500, source: 'link' });
    expect(memory.time).toEqual({ vils: 10, mins: 10, source: 'default' });
  });
});

describe('issue 2229 investment readouts', () => {
  it('uses effective batch cost for group and equal-budget single-side totals', () => {
    const knight = resolve(ctx, CORE.unitById, { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, 569) as Resolved;
    expect(singleSideInvestment(knight, 'n', 11, null)).toMatchObject({ batches: 11, rawTotal: 1485 });
    expect(singleSideInvestment(knight, 'r', 11, 11)).toMatchObject({ rawTotal: 1485 });
  });


  it('marks pair-trained one-v-one and odd group quantities as whole-batch spending', () => {
    const blackwood = resolve(ctx, CORE.unitById, { uid: 2581, civ: 'Tupi', age: 4, techs: 'f' }, 2581) as Resolved;
    const one = singleSideInvestment(blackwood, '1', 1, null);
    const eleven = singleSideInvestment(blackwood, 'n', 11, null);
    expect(one).toMatchObject({ batches: 1, rawTotal: 85, pairBatchSize: 2 });
    expect(singleInvestmentDetailText(one, '1')).toBe('1 批计费');
    expect(eleven).toMatchObject({ batches: 6, rawTotal: 510 });
    expect(singleInvestmentDetailText(eleven, 'n')).toBe('6 批计费');
  });

  it('keeps mixed field, building and garrison costs separate', () => {
    const input: MixedSideInput = {
      civ: 'Franks',
      age: '4',
      techs: [],
      rows: [{ uid: '569', qty: '10' }],
      buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '5' }] }],
    };
    const view = resolveMixedSide(ctx, CORE, input, 'a');
    const investment = mixedSideInvestment(view, input);
    expect(investment.complete).toBe(true);
    expect(investment.field.total).toBe(1350);
    expect(investment.buildings.total).toBeGreaterThan(0);
    expect(investment.garrison.total).toBeGreaterThan(0);
    expect(investment.total.total).toBe(investment.field.total + investment.buildings.total + investment.garrison.total);
  });

  it('charges pair-trained garrison by whole batches', () => {
    const input: MixedSideInput = {
      civ: 'Tupi',
      age: '4',
      techs: [],
      rows: [],
      buildings: [
        {
          bid: '82',
          pos: 'front',
          garrison: [{ uid: '2581', qty: '5' }],
        },
      ],
    };
    const investment = mixedSideInvestment(resolveMixedSide(ctx, CORE, input, 'a'), input);
    expect(investment.complete).toBe(true);
    expect(investment.field.total).toBe(0);
    expect(investment.garrison.total).toBe(255);
    expect(investment.total.total).toBe(investment.buildings.total + 255);
  });

  it('keeps stored relics outside entity-cost accounting', () => {
    const input: MixedSideInput = {
      civ: 'Armenians',
      age: '4',
      techs: [],
      rows: [],
      buildings: [{ bid: '1806', pos: 'front', garrison: [{ uid: '285', qty: '1', entry: 'deposit' }] }],
    };
    const investment = mixedSideInvestment(resolveMixedSide(ctx, CORE, input, 'a'), input);
    expect(investment.complete).toBe(true);
    expect(investment.buildings.total).toBe(200);
    expect(investment.garrison.total).toBe(0);
    expect(investment.total.total).toBe(200);
  });

  it('rejects empty, blank, over-cap, duplicate and invalid building sides while keeping tech-only totals', () => {
    const cases: MixedSideInput[] = [
      { civ: 'Franks', age: '4', techs: [], rows: [] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '', qty: '' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '', qty: '1' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '0' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '201' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '120' }, { uid: '6', qty: '90' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '569', qty: '5' }] },
      { civ: 'Franks', age: '2', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '21', entry: 'enter' }] }] },
    ];
    for (const input of cases) {
      expect(mixedSideInvestment(resolveMixedSide(ctx, CORE, input, 'a'), input).complete).toBe(false);
    }

    const techOnlyInput: MixedSideInput = {
      civ: 'Franks',
      age: '4',
      techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'],
      rows: [{ uid: '569', qty: '10' }],
    };
    const rawView = resolveMixedSide(ctx, CORE, techOnlyInput, 'a');
    expect(mixedSideInvestment(rawView, techOnlyInput)).toMatchObject({ complete: true, total: { total: 1350 } });
    const aggView = { ...rawView, errors: aggregateMixedTechFieldErrors('a', rawView.errors, analyzeMixedTechIssues(CORE, techOnlyInput, rawView)) };
    expect(mixedSideInvestment(aggView, techOnlyInput)).toMatchObject({ complete: true, total: { total: 1350 } });

    const overAgeTechInput: MixedSideInput = { civ: 'Franks', age: '3', techs: ['75'], rows: [{ uid: '38', qty: '10' }] };
    const overAgeRaw = resolveMixedSide(ctx, CORE, overAgeTechInput, 'a');
    const overAgeAgg = { ...overAgeRaw, errors: aggregateMixedTechFieldErrors('a', overAgeRaw.errors, analyzeMixedTechIssues(CORE, overAgeTechInput, overAgeRaw)) };
    expect(mixedSideInvestment(overAgeAgg, overAgeTechInput).complete).toBe(true);
    expect(isMixedTechErrorField('mix-a-techs')).toBe(true);
    expect(isMixedTechErrorField('mix-a-invalid-tech-summary')).toBe(true);
    expect(isMixedTechErrorField('mix-b-tech-conditions-summary')).toBe(true);
    expect(isMixedTechErrorField('mix-a-qty-0')).toBe(false);
  });

  it('formats pure resource parts and builds mixed summary view models across all states', () => {
    expect(formatCostParts({ Food: 600, Wood: 0, Gold: 750, Stone: 0, total: 1350 })).toBe('600食 + 750金');
    expect(formatCostParts({ Food: 0, Wood: 275, Gold: 0, Stone: 100, total: 375 })).toBe('275木 + 100石');
    expect(formatCostParts({ Food: 0, Wood: 0, Gold: 0, Stone: 650, total: 650 })).toBe('650石');
    expect(formatCostParts({ Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 })).toBe('0');

    const summarize = (input: MixedSideInput, pending = false) => {
      const raw = resolveMixedSide(ctx, CORE, input, 'a');
      const view = { ...raw, errors: aggregateMixedTechFieldErrors('a', raw.errors, analyzeMixedTechIssues(CORE, input, raw)) };
      return buildMixedSummaryViewModel(input, view, mixedSideInvestment(view, input), pending);
    };

    expect(summarize({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] })).toMatchObject({
      kind: 'pure-field', isPureField: true, kindLabel: '纯野战', extraRowsLabel: null, compItems: [],
      countLabel: '野战兵力', countValue: '10 名', investmentValue: '1350',
      breakdownItems: [{ key: 'field', label: null, value: '600食 + 750金' }],
    });
    expect(summarize({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '6', qty: '10' }] })).toMatchObject({
      kind: 'pure-field', kindLabel: '纯野战', extraRowsLabel: '另 1 行', countLabel: '野战兵力', countValue: '20 名',
      investmentValue: '1950', breakdownItems: [{ key: 'field', label: null, value: '850食 + 350木 + 750金' }],
    });
    expect(summarize({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }], buildings: [{ bid: '82', pos: 'front' }] })).toMatchObject({
      kind: 'field-buildings', kindLabel: '阵地混编', compItems: ['10 野战', '1 建筑'], countLabel: '配置实体', countValue: '11 个',
      investmentValue: '2000', breakdownItems: [{ key: 'field', label: '野战', value: '1350（600食 + 750金）' }, { key: 'buildings', label: '建筑', value: '650石' }],
    });
    expect(summarize({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }] })).toMatchObject({
      kind: 'field-buildings', kindLabel: '阵地混编', compItems: ['10 野战', '1 建筑', '5 驻军'], countLabel: '配置实体', countValue: '16 个',
      investmentValue: '2350', breakdownItems: [
        { key: 'field', label: '野战', value: '1350（600食 + 750金）' },
        { key: 'buildings', label: '建筑', value: '650石' },
        { key: 'garrison', label: '驻军', value: '350（125木 + 225金）' },
      ],
    });
    expect(summarize({ civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '109', pos: 'front' }] })).toMatchObject({
      kind: 'pure-building', kindLabel: '纯建筑', compItems: [], countLabel: '配置实体', countValue: '1 个',
      investmentValue: '375', breakdownItems: [{ key: 'buildings', label: '建筑', value: '275木 + 100石' }],
    });
    expect(summarize({ civ: 'Armenians', age: '4', techs: [], rows: [], buildings: [{ bid: '1806', pos: 'front', garrison: [{ uid: '285', qty: '1', entry: 'deposit' }] }] })).toMatchObject({
      kind: 'pure-building', kindLabel: '纯建筑', compItems: ['1 圣物'], countLabel: '配置实体', countValue: '1 个',
      investmentValue: '200', breakdownItems: [{ key: 'buildings', label: '建筑', value: '200木' }],
    });
    expect(summarize({ civ: 'Franks', age: '4', techs: [], rows: [] })).toMatchObject({
      kind: 'empty', kindLabel: '待配置', countValue: '待修正', investmentValue: '暂无法核算', breakdownItems: [], showWarning: true,
    });
    expect(summarize({ civ: 'Franks', age: '4', techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'], rows: [{ uid: '569', qty: '10' }] })).toMatchObject({
      kind: 'invalid', kindLabel: '配置待修正', countValue: '待修正', investmentValue: '1350', investmentInvalid: false, breakdownItems: [], showWarning: true,
    });
    expect(summarize({ civ: '', age: '4', techs: [], rows: [] }, true)).toMatchObject({ kind: 'pending', isPureField: false });
  });


});

describe('issue 2229 mixed invalid-tech correction', () => {
  it('deduplicates the Frank 531 regression to exactly five inapplicable techs and preserves valid seven', () => {
    const input = franks531Input();
    const view = resolveMixedSide(ctx, CORE, input, 'a');
    const analysis = analyzeMixedTechIssues(CORE, input, view);
    expect(analysis.inapplicable.map((item) => item.id)).toEqual([47, 199, 200, 211, 212]);
    expect(analysis.inapplicable).toHaveLength(5);
    expect(analysis.inapplicable.find((item) => item.id === 199)?.dependentZh).toEqual(['锥子箭']);
    expect(analysis.inapplicable.find((item) => item.id === 211)?.dependentZh).toEqual(['射手皮甲']);
    expect(removeMixedInapplicableTechs(input.techs, analysis.inapplicable)).toEqual(['39', '67', '68', '75', '80', '81', '82']);
  });


  it('describes the removed or replaced object when the page can know it', () => {
    const before: MixedSideInput = {
      civ: 'Franks',
      age: '4',
      techs: [],
      rows: [
        { uid: '569', qty: '10' },
        { uid: '6', qty: '10' },
      ],
    };
    const replaced = { ...before, rows: [before.rows[0]!, { uid: '531', qty: '10' }] };
    const removed = { ...before, rows: [before.rows[0]!] };
    expect(mixedObjectChangeHint(CORE, before, replaced)).toBe('原第 2 行「精锐掷矛手」已更换。');
    expect(mixedObjectChangeHint(CORE, before, removed)).toBe('原第 2 行「精锐掷矛手」已移除。');
    expect(mixedObjectChangeHint(CORE, before, { ...before, rows: [before.rows[1]!, before.rows[0]!] })).toBeNull();
  });

  it('does not double-count a duplicated inapplicable tech', () => {
    const input = { ...franks531Input(), techs: [...franks531Input().techs, '47'] };
    const analysis = analyzeMixedTechIssues(CORE, input, resolveMixedSide(ctx, CORE, input, 'a'));
    expect(analysis.inapplicable.map((item) => item.id)).toEqual([47, 199, 200, 211, 212]);
    expect(analysis.inapplicable.filter((item) => item.id === 47)).toHaveLength(1);
    expect(analysis.conditional.filter((item) => item.kind === 'duplicate' && item.id === 47)).toHaveLength(1);
  });

  it('separates prerequisite, age, duplicate and unknown conditions from directional removal', () => {
    const input: MixedSideInput = {
      civ: 'Franks',
      age: '3',
      techs: ['68', '75', '81', '81', '999', ''],
      rows: [{ uid: '569', qty: '10' }],
    };
    const analysis = analyzeMixedTechIssues(CORE, input, resolveMixedSide(ctx, CORE, input, 'a'));
    expect(analysis.inapplicable).toEqual([]);
    expect(analysis.conditional.map((item) => item.kind)).toEqual(['missing-prereq', 'over-age', 'duplicate', 'unknown', 'unknown']);
    expect(analysis.conditional[0]?.message).toBe('铸铁缺少锻造');
    expect(analysis.conditional[1]?.message).toBe('鼓风炉需要帝王时代');
  });

  it('keeps usable building techs while removing unit-only techs in a pure-building side', () => {
    const input: MixedSideInput = {
      civ: 'Franks',
      age: '4',
      techs: ['67', '322'],
      rows: [],
      buildings: [{ bid: '82', pos: 'front', garrison: [] }],
    };
    const analysis = analyzeMixedTechIssues(CORE, input, resolveMixedSide(ctx, CORE, input, 'a'));
    expect(analysis.inapplicable.map((item) => item.id)).toEqual([67]);
    expect(removeMixedInapplicableTechs(input.techs, analysis.inapplicable)).toEqual(['322']);
  });
});

describe('issue 2229 follow-up navigation and swap integrity', () => {
  it('keeps reconcile strictly idempotent under StrictMode double renders with the same composite signature', () => {
    const memory = createDuelModeMemory();
    recordMixedFirstRowsAsGroup(memory, {
      rule: 'frontline-v3',
      data: 'test',
      a: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '12' }] },
      b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '25' }] },
    });
    recordDuelNumericEdit(memory, 'bud', 1500);
    const target = new URLSearchParams('m=1&a=569.Franks.4.&b=569.Franks.4.');
    markDuelInternalNavigation(memory, target);
    for (let round = 0; round < 4; round += 1) reconcileDuelModeMemory(memory, target, 'PUSH', 'entry-1', 3);
    expect(memory.group).toEqual({ na: 12, nb: 25, source: 'mixed' });
    expect(memory.budget).toEqual({ value: 1500, source: 'manual' });
  });

  it('does not consume internalTarget on intermediate renders before the marked navigation arrives', () => {
    const memory = createDuelModeMemory();
    recordMixedFirstRowsAsGroup(memory, {
      rule: 'frontline-v3',
      data: 'test',
      a: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '12' }] },
      b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '25' }] },
    });
    const before = new URLSearchParams('m=mix&a=569.Franks.4.f&b=569.Franks.4.f');
    reconcileDuelModeMemory(memory, before, 'PUSH', 'entry-0', 2);
    recordMixedFirstRowsAsGroup(memory, {
      rule: 'frontline-v3',
      data: 'test',
      a: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '12' }] },
      b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '25' }] },
    });
    const target = new URLSearchParams('m=1&a=569.Franks.4.&b=569.Franks.4.');
    markDuelInternalNavigation(memory, target);
    // 导航尚未到达：同一地址同一签名的中间渲染重复多少次都不消费 internalTarget、不重建记忆
    reconcileDuelModeMemory(memory, before, 'PUSH', 'entry-0', 2);
    reconcileDuelModeMemory(memory, before, 'PUSH', 'entry-0', 2);
    expect(memory.internalTarget).toBe(target.toString());
    // 目标导航到达前的 REPLACE 地址规整同样不得消费 internalTarget
    reconcileDuelModeMemory(memory, before, 'REPLACE', 'entry-0', 2);
    expect(memory.internalTarget).toBe(target.toString());
    // 目标导航到达：命中并保留页内记忆
    reconcileDuelModeMemory(memory, target, 'PUSH', 'entry-1', 3);
    expect(memory.group).toEqual({ na: 12, nb: 25, source: 'mixed' });
  });

  it('distinguishes keyless hash entries by composite signature so pop back rebuilds like cold open', () => {
    const memory = createDuelModeMemory();
    const franks = new URLSearchParams('m=1&a=569.Franks.4.f&b=359.Japanese.4.f');
    const britons = new URLSearchParams('m=n&a=531.Britons.4.f&b=359.Japanese.4.f&na=7&nb=10');
    // 初次进入法兰克 1v1（keyless default）
    reconcileDuelModeMemory(memory, franks, 'POP', 'default', 0);
    // 外部直跳不列颠 7 对 10 并留下页内手填痕迹
    reconcileDuelModeMemory(memory, britons, 'PUSH', 'default', 1);
    expect(memory.group).toEqual({ na: 7, nb: 10, source: 'link' });
    recordDuelNumericEdit(memory, 'bud', 1500);
    recordDuelNumericEdit(memory, 'vil', 9);
    // 后退回法兰克 m=1：location.key 同为 default，但 idx/raw/type 复合签名不同，必须按目标地址重建
    reconcileDuelModeMemory(memory, franks, 'POP', 'default', 0);
    expect(memory.group).toEqual({ na: 10, nb: 10, source: 'default' });
    expect(memory.budget).toEqual({ value: 3000, source: 'default' });
    expect(memory.time).toEqual({ vils: 10, mins: 10, source: 'default' });
  });

  it('flips remembered group counts on swap while preserving the source label', () => {
    const memory = createDuelModeMemory();
    recordDuelNumericEdit(memory, 'na', 7);
    recordDuelNumericEdit(memory, 'nb', 10);
    swapDuelGroupMemory(memory);
    expect(memory.group).toEqual({ na: 10, nb: 7, source: 'manual' });
    swapDuelGroupMemory(memory);
    expect(memory.group).toEqual({ na: 7, nb: 10, source: 'manual' });
  });
});

describe('issue 2229 mixed exit dropped-tech precision', () => {
  const frankRows = (first: string, second: string): MixedSideInput => ({
    civ: 'Franks',
    age: '4',
    techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'],
    rows: [
      { uid: first, qty: '12' },
      { uid: second, qty: '8' },
    ],
  });

  it('drops exactly the five inapplicable techs in original row order', () => {
    const input = frankRows('569', '6');
    const view = resolveMixedSide(ctx, CORE, input, 'a');
    expect(resolveExitRetainedTechs(CORE, input, view)).toEqual([39, 67, 68, 75, 80, 81, 82]);
    expect(resolveExitDroppedTechs(CORE, input, view)).toEqual([47, 199, 200, 211, 212]);
  });

  it('drops exactly the seven cavalry techs when the skirmisher row is moved first', () => {
    const input = frankRows('6', '569');
    const view = resolveMixedSide(ctx, CORE, input, 'a');
    expect(resolveExitRetainedTechs(CORE, input, view)).toEqual([47, 199, 200, 211, 212]);
    expect(resolveExitDroppedTechs(CORE, input, view)).toEqual([39, 67, 68, 75, 80, 81, 82]);
  });

  it('lists nothing when every selected tech survives on the first row', () => {
    const input: MixedSideInput = {
      civ: 'Franks',
      age: '4',
      techs: ['39', '67', '68', '75', '80', '81', '82'],
      rows: [
        { uid: '569', qty: '12' },
        { uid: '531', qty: '8' },
      ],
    };
    const view = resolveMixedSide(ctx, CORE, input, 'a');
    expect(resolveExitDroppedTechs(CORE, input, view)).toEqual([]);
  });
});
