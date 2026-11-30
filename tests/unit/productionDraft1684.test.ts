import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { DEFAULT_PRODUCTION as initial, type ProductionContext } from '../../src/domain/production';
import { applyProductionDraft, applyTrainTotalDraft, draftKeyFor, isValidArmyCostForDraft, sanitizeProductionForDraft } from '../../src/domain/productionDraft';
import { emptyTrainTotal } from '../../src/domain/trainTotal';
import { emptyArmyCost, encodeArmyCost } from '../../src/domain/armyCostConfig';
import { TRAIN_COMPARE_ENTRY } from '../../src/domain/productionMode';
import { buildProductionTargets } from '../../src/features/production/productionTargets';
import { decodeTrainTotal } from '../../src/features/production/trainTotalCodec';
import { decodeArmyCost } from '../../src/features/production/armyCostCodec';
import {
  markProductionControlledEdit,
  productionContextChangeFor,
  readProductionDrafts,
  resetProductionDraft,
  saveArmyCostDraft,
  saveProductionDraft,
  saveTrainCompareDraft,
  saveTrainTotalDraft,
  syncProductionControlledArrival,
} from '../../src/features/production/productionDrafts';
import { readProductionTransfer } from '../../src/shared/utils/productionTransferState';
import { sessionSlot } from '../../src/shared/utils/sessionSlot';

let ctx: ProductionContext;
const stored = new Map<string, string>();
const rows = (...pairs: [number, string][]) => pairs.map(([unit, qty]) => ({ unit, qty }));
const total = { ...emptyTrainTotal('Franks', 3), rows: rows([38, '10'], [93, '12']) };
const army = { ...emptyArmyCost(), rows: rows([38, '11']), done: ['t:67'], targets: ['t:68'] };
const targets = (productionConfig = initial) =>
  buildProductionTargets({ ctx, current: 'legacy', search: '?age=3', productionConfig, drafts: readProductionDrafts() });
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});
beforeEach(() => {
  stored.clear();
  vi.stubGlobal('window', {
    sessionStorage: {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => stored.set(k, v),
      removeItem: (k: string) => stored.delete(k),
    },
  });
  syncProductionControlledArrival('');
});
describe('context and canonical draft storage', () => {
  it.each([
    ['Unknown', 3],
    ['Franks', null],
    ['Franks', 1.5],
    ['Franks', 5],
  ] as const)('rejects %s/%s without disturbing known slots', (civ, age) => {
    saveTrainTotalDraft(total);
    saveTrainTotalDraft({ ...total, civ, age, rows: [] });
    expect(draftKeyFor(civ, age)).toBeNull();
    expect(Object.keys(readProductionDrafts().trainTotal)).toEqual(['Franks:3']);
  });
  it('matches decoded defaults, not an incidental explicit age or another slot', () => {
    saveTrainTotalDraft({ ...total, age: 4 });
    expect(targets().total).toMatchObject({ to: '/production?mode=train-total&civ=Franks&age=4', state: null });
    saveTrainTotalDraft(total);
    const dest = targets().total!;
    expect(decodeTrainTotal(dest.to.split('?')[1]!).config.rows).toEqual(total.rows);
    expect(readProductionTransfer(dest.state)).toMatchObject({ transferKind: 'restored' });
    saveTrainTotalDraft({ ...total, rows: [] });
    expect(targets().total!.state).toBeNull();
  });
  it('preserves the first valid per-unit quantity in source order, without resurrecting rows or techs', () => {
    const base = { ...total, techs: [67], rows: rows([93, ''], [38, ''], [4, '']) };
    const draft = { ...total, techs: [68], rows: rows([38, 'abc'], [4, '-1'], [93, '1000'], [38, '1'], [38, '9'], [74, '10']) };
    expect(applyTrainTotalDraft(base, draft).config).toEqual({ ...base, rows: rows([93, '1000'], [38, '1'], [4, '']) });
  });
  it('restores zero and valid buildings, falls back from obsolete buildings, retains distance on zero matches', () => {
    const base = { ...initial, rows: [{ unit: 38, building: 101, count: '1' }] };
    const draft = { ...base, farm: 0.5, walk: 4, rows: [{ unit: 38, building: 82, count: '0' }] };
    expect(applyProductionDraft(ctx, base, draft)).toMatchObject({
      config: { rows: [{ unit: 38, count: '0', building: 101 }], walk: 4, farm: 0.5 },
      facts: { lines: [{ paused: true, originalBuildingUnavailable: true }] },
    });
    expect(applyProductionDraft(ctx, base, { ...draft, rows: [] }).config).toEqual({ ...base, walk: 4, farm: 0.5 });
    const back = buildProductionTargets({ ctx, current: 'total', search: '', trainTotalConfig: total, drafts: readProductionDrafts() }).legacy!;
    expect(new URLSearchParams(back.to.split('?')[1]).get('walk')).toBe(String(initial.walk));
    expect(
      sanitizeProductionForDraft({ ...base, rows: ['0', '100', '101', '1,2', '', 'a'].map((count) => ({ ...base.rows[0]!, count })) }).rows.map((r) => r.count),
    ).toEqual(['0', '100', '', '', '', '']);
  });
  it('explicit reset physically clears source and default, preserving other slots', () => {
    [initial, { ...initial, age: 4 }, { ...initial, civ: 'Britons' }].forEach((c) => saveProductionDraft({ ...c, walk: 4 }));
    resetProductionDraft({ ...initial, age: 4 });
    saveProductionDraft(initial);
    expect(Object.keys(readProductionDrafts().production)).toEqual(['Britons:3']);
  });
  it('compares original valid search; reset replaces customization with the fixed entry', () => {
    saveTrainCompareDraft('?mode=train-compare&unit=283&v=1&age=3&n=18&civs=Franks');
    expect(targets().compare!.to).toContain('unit=283&v=1');
    expect(targets().compare!.to).not.toContain('??');
    saveTrainCompareDraft(TRAIN_COMPARE_ENTRY.split('?')[1]!);
    expect(targets().compare).toEqual({ to: TRAIN_COMPARE_ENTRY, state: null });
  });
  it('uses the new value after quota failure even if the old value remains readable', () => {
    const api = {
      getItem: () => 'old',
      setItem: () => {
        throw Error('quota');
      },
      removeItem: () => {
        throw Error('disabled');
      },
    };
    const value = sessionSlot('k', () => api as unknown as Storage);
    value.write('new');
    expect(value.read()).toBe('new');
    value.write(null);
    expect(value.read()).toBeNull();
  });
});
describe('controlled migration provenance', () => {
  it.each([
    ['Britons', 3, 'civ'],
    ['Franks', 4, 'age'],
    ['Britons', 4, 'both'],
  ] as const)('keeps %s/%d through no-op and rapid edits; a same-search new entry clears it', (civ, age, kind) => {
    const next = { ...initial, civ, age, walk: 4 };
    markProductionControlledEdit('?a', 'production', initial, next);
    markProductionControlledEdit('?b', 'production', next, next);
    syncProductionControlledArrival('?b');
    markProductionControlledEdit('?b', 'production', next, next);
    syncProductionControlledArrival('?b');
    const meta = readProductionDrafts().lastContextChange;
    expect(productionContextChangeFor(meta, 'production', civ, age)?.kind).toBe(kind);
    expect(productionContextChangeFor(meta, 'production', 'Mayans', 2)).toBeUndefined();
    expect(readProductionTransfer(targets(next).total!.state)).toMatchObject({ contextChange: { kind } });
    syncProductionControlledArrival('?b');
    expect(readProductionDrafts().lastContextChange).toBeUndefined();
    expect(readProductionTransfer(targets(next).total!.state)).not.toHaveProperty('contextChange');
  });
  it.each(['?asPlan=x', '?mode=bad', '?civ=Mayans'])('clears evidence on mismatched arrival %s', (search) => {
    markProductionControlledEdit('?next', 'production', initial, { ...initial, civ: 'Britons' });
    syncProductionControlledArrival(search);
    expect(readProductionDrafts().lastContextChange).toBeUndefined();
  });
});
describe('army semantic gate, independent of URL codec', () => {
  it.each(['abc', '-1', '0', '1001', '1.5', '', '1', '1000'])('persists a sanitized row for %j', (qty) => {
    saveArmyCostDraft(decodeArmyCost(encodeArmyCost({ ...army, rows: rows([38, qty]) })));
    const slot = readProductionDrafts().armyCost!;
    expect(decodeArmyCost(slot.search).config).toEqual({ ...army, rows: rows([38, ['1', '1000'].includes(qty) ? qty : '']) });
    expect(slot.search.startsWith('?')).toBe(false);
  });
  it.each([
    { civ: 'Unknown' },
    { age: '9' },
    { rows: rows([999999, '1']) },
    { done: ['t:0'] },
    { targets: ['67'] },
    { targets: ['t:999999'] },
    { done: ['t:2.3'] },
  ])('rejects semantic errors after successful decode: %j', (patch) => {
    const decoded = decodeArmyCost(encodeArmyCost({ ...army, ...patch }));
    expect(decoded.config).not.toBeNull();
    expect(isValidArmyCostForDraft(decoded.config!)).toBe(false);
    saveArmyCostDraft(decoded);
    expect(readProductionDrafts().armyCost).toBeUndefined();
  });
  it('ignores unconfirmed old-data and broken URLs; a valid explicit empty ledger deletes the slot', () => {
    saveArmyCostDraft(decodeArmyCost(encodeArmyCost(army)));
    const saved = readProductionDrafts().armyCost!;
    saveArmyCostDraft(decodeArmyCost(encodeArmyCost(emptyArmyCost(), 'old-version')));
    saveArmyCostDraft(decodeArmyCost('?mode=army-cost&acv=broken'));
    expect(readProductionDrafts().armyCost).toEqual(saved);
    saveArmyCostDraft(decodeArmyCost('?mode=army-cost&age=3'));
    expect(readProductionDrafts().armyCost).toBeUndefined();
  });
  it('discards damaged stored army records without clearing a good sibling slot', () => {
    saveTrainTotalDraft(total);
    const drafts = readProductionDrafts();
    stored.set('aoe2-production-drafts-v1', JSON.stringify({ ...drafts, armyCost: { search: encodeArmyCost({ ...army, done: ['x:67'] }), updatedAt: 1 } }));
    expect(readProductionDrafts()).toEqual(drafts);
    expect(JSON.parse(stored.get('aoe2-production-drafts-v1')!)).not.toHaveProperty('armyCost');
  });
});
it('rejects incomplete extended transfer notices rather than partially rendering them', () => {
  const v = { source: 'production', count: 1, skipped: [], transferKind: 'mixed', civ: 'Franks', age: 3, techNames: [], restoredLines: [], pendingLines: [] };
  expect(readProductionTransfer({ productionTransfer: v })).toEqual(v);
  for (const key of Object.keys(v))
    expect(readProductionTransfer({ productionTransfer: Object.fromEntries(Object.entries(v).filter(([k]) => k !== key)) })).toBeNull();
  expect(readProductionTransfer({ productionTransfer: { ...v, pendingLines: [{ unitId: 1, name: 'x', kind: 'wrong' }] } })).toBeNull();
});
