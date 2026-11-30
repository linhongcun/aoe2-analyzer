import { decodeProduction, DEFAULT_PRODUCTION, encodeProduction, type ProductionConfig } from '../../domain/production';
import { isDefaultProduction, type ProductionContextChange } from '../../domain/productionTransfer';
import {
  draftKeyFor,
  isEmptyArmyCost,
  isValidArmyCostForDraft,
  sanitizeArmyCostForDraft,
  sanitizeProductionForDraft,
  sanitizeTrainTotalForDraft,
} from '../../domain/productionDraft';
import { encodeTrainTotal, type TrainTotalConfig } from '../../domain/trainTotal';
import { sessionSlot } from '../../shared/utils/sessionSlot';
import { decodeArmyCost, encodeArmyCost } from './armyCostCodec';
import { decodeTrainCompare } from './trainCompareCodec';
import { decodeTrainTotal } from './trainTotalCodec';

type Slot = { search: string; updatedAt: number };
type ContextMode = 'production' | 'train-total';
type Change = Omit<ProductionContextChange, 'kind'> & { v: 1; mode: ContextMode; at: number };
export interface ProductionDrafts {
  v: 1;
  production: Record<string, Slot>;
  trainTotal: Record<string, Slot>;
  trainCompare?: Slot;
  armyCost?: Slot;
  lastContextChange?: Change;
}
const store = sessionSlot('aoe2-production-drafts-v1');
const emptyDrafts = (): ProductionDrafts => ({ v: 1, production: {}, trainTotal: {} });
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const slot = (v: unknown): v is Slot => record(v) && typeof v.search === 'string' && !!v.search && !v.search.startsWith('?') && Number.isFinite(v.updatedAt);
const makeSlot = (search: string): Slot => ({ search, updatedAt: Date.now() });

export function readProductionDrafts(): ProductionDrafts {
  const raw = store.read();
  const result = emptyDrafts();
  if (!raw) return result;
  try {
    const obj: unknown = JSON.parse(raw);
    if (!record(obj) || obj.v !== 1) throw new Error();
    for (const mode of ['production', 'trainTotal'] as const) {
      const rows = obj[mode];
      if (!record(rows)) continue;
      for (const [key, value] of Object.entries(rows)) {
        if (!slot(value)) continue;
        if (mode === 'production') {
          const { config, errors } = decodeProduction(value.search);
          if (!errors.length && draftKeyFor(config.civ, config.age) === key && !isDefaultProduction(config))
            result.production[key] = { ...value, search: encodeProduction(sanitizeProductionForDraft(config)) };
        } else {
          const { config, warnings } = decodeTrainTotal(value.search);
          if (!warnings.length && config.rows.length && draftKeyFor(config.civ, config.age) === key)
            result.trainTotal[key] = { ...value, search: encodeTrainTotal(sanitizeTrainTotalForDraft(config)) };
        }
      }
    }
    if (slot(obj.trainCompare) && decodeTrainCompare(obj.trainCompare.search).config) result.trainCompare = obj.trainCompare;
    if (slot(obj.armyCost)) {
      const { config, dataChanged } = decodeArmyCost(obj.armyCost.search);
      if (config && !dataChanged && isValidArmyCostForDraft(config) && !isEmptyArmyCost(config))
        result.armyCost = { ...obj.armyCost, search: encodeArmyCost(sanitizeArmyCostForDraft(config)) };
    }
    const c = obj.lastContextChange;
    if (
      record(c) &&
      c.v === 1 &&
      (c.mode === 'production' || c.mode === 'train-total') &&
      Number.isFinite(c.at) &&
      typeof c.fromCiv === 'string' &&
      typeof c.toCiv === 'string' &&
      typeof c.fromAge === 'number' &&
      typeof c.toAge === 'number' &&
      draftKeyFor(c.fromCiv, c.fromAge) &&
      draftKeyFor(c.toCiv, c.toAge)
    )
      result.lastContextChange = c as Change;
  } catch {
    store.write(null);
    return result;
  }
  const normalized = JSON.stringify(result);
  if (normalized !== raw) store.write(normalized);
  return result;
}
function mutate(change: (drafts: ProductionDrafts) => void) {
  const drafts = readProductionDrafts();
  change(drafts);
  store.write(JSON.stringify(drafts));
}
export function saveProductionDraft(config: ProductionConfig) {
  const key = draftKeyFor(config.civ, config.age);
  if (key && !isDefaultProduction(config))
    mutate((d) => {
      d.production[key] = makeSlot(encodeProduction(sanitizeProductionForDraft(config)));
    });
}
export function markLegacyProductionEdit(search: string, from: ProductionConfig, to: ProductionConfig) {
  markProductionControlledEdit(search, 'production', from, to);
  // A deliberate return to the default supersedes this slot; merely visiting the placeholder does not.
  if (from.civ === to.civ && from.age === to.age && !isDefaultProduction(from) && isDefaultProduction(to)) {
    const key = draftKeyFor(to.civ, to.age);
    if (key)
      mutate((drafts) => {
        delete drafts.production[key];
      });
  }
}
export function resetProductionDraft(config: ProductionConfig) {
  mutate((d) => {
    for (const ctx of [config, DEFAULT_PRODUCTION]) {
      const key = draftKeyFor(ctx.civ, ctx.age);
      if (key) delete d.production[key];
    }
    delete d.lastContextChange;
  });
}
export function saveTrainTotalDraft(config: TrainTotalConfig) {
  const key = draftKeyFor(config.civ, config.age);
  if (key)
    mutate((d) => {
      if (config.rows.length) d.trainTotal[key] = makeSlot(encodeTrainTotal(sanitizeTrainTotalForDraft(config)));
      else delete d.trainTotal[key];
    });
}
export function saveTrainCompareDraft(search: string) {
  const query = search.replace(/^\?/, '');
  if (decodeTrainCompare(query).config)
    mutate((d) => {
      d.trainCompare = makeSlot(query);
    });
}
export function saveArmyCostDraft({ config, dataChanged }: ReturnType<typeof decodeArmyCost>) {
  // Do not silently confirm a recalculation by re-encoding an older data version.
  if (!config || dataChanged || !isValidArmyCostForDraft(config)) return;
  mutate((d) => {
    if (isEmptyArmyCost(config)) delete d.armyCost;
    else d.armyCost = makeSlot(encodeArmyCost(sanitizeArmyCostForDraft(config)));
  });
}
let controlledEditToken: { search: string } | null = null;
type Context = Pick<TrainTotalConfig, 'civ' | 'age'>;
export function markProductionControlledEdit(search: string, mode: ContextMode, { civ: fromCiv, age: fromAge }: Context, { civ: toCiv, age: toAge }: Context) {
  controlledEditToken = { search };
  if (fromAge !== null && toAge !== null && (fromCiv !== toCiv || fromAge !== toAge) && draftKeyFor(fromCiv, fromAge) && draftKeyFor(toCiv, toAge))
    mutate((d) => {
      d.lastContextChange = { v: 1, mode, fromCiv, fromAge, toCiv, toAge, at: Date.now() };
    });
}
export function syncProductionControlledArrival(search: string) {
  const matched = controlledEditToken?.search === search;
  controlledEditToken = null;
  if (!matched && readProductionDrafts().lastContextChange)
    mutate((d) => {
      delete d.lastContextChange;
    });
}
export function productionContextChangeFor(c: Change | undefined, mode: ContextMode, civ: string, age: number | null): ProductionContextChange | undefined {
  if (!c || c.mode !== mode || c.toCiv !== civ || c.toAge !== age || (c.fromCiv === civ && c.fromAge === age)) return undefined;
  return { kind: c.fromCiv === civ ? 'age' : c.fromAge === age ? 'civ' : 'both', fromCiv: c.fromCiv, fromAge: c.fromAge, toCiv: civ, toAge: age };
}
