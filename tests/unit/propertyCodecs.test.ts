import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import type { MapMatchSize } from '../../src/domain/mapModelTypes';
import {
  clamp, costTotal, finiteOr, fmtFixed, fmtSignedFixed, fmtSignedTrim, fmtTrim,
  MINUS, normalizeCost, normalizeZero, RESOURCE_KEYS, round2, roundTo, toDisplayMinus,
} from '../../src/domain/shared/formatNumbers';
import {
  availableFlankCombatTechs, availableFlankEcoTechs, encodeArabiaFlankQuery,
  freeFlankCombatTechs, freeFlankEcoTechs, parseArabiaFlankQuery, patchArabiaFlankShared,
  toggleFlankTech, type ArabiaFlankState, type FlankDistanceTier,
} from '../../src/domain/strategyArabiaFlankCodec';
import {
  encodeFastImperialQuery, FAST_IMPERIAL_TARGETS, getFastImperialAccess,
  parseFastImperialQuery, patchFastImperialCiv, patchFastImperialQuery, patchFastImperialSize,
  sanitizeFastImperialForCiv, type FastImperialDistTier, type FastImperialRole,
  type FastImperialSiegeUnitId, type FastImperialState, type FastImperialTargetId,
} from '../../src/domain/strategyArenaFastImperialCodec';
import type { StrategyAge } from '../../src/domain/strategyRoute';
import {
  appendExtraParams, asSearchParams, encodeCompactParams, parseBoolParam,
  parseClampedFloorInt, parseEnumParam, parseIdListParam, parseIntInRange,
  parseIntParam, parsePosInt, partitionExtraParams, splitCsvTokens, type CompactParamEntry,
} from '../../src/shared/utils/queryCodec';
import { trees } from './helpers';

const SEED = 2715;
const isNegZero = (n: number): boolean => Object.is(n, -0);
const isValidFiniteNum = (n: number): boolean => Number.isFinite(n) && !isNegZero(n);

const weirdStringArb = fc.oneof(
  fc.string({ maxLength: 80 }),
  fc.string({ unit: 'binary', maxLength: 64 }),
  fc.string({ minLength: 200, maxLength: 512 }),
  fc.constantFrom(
    '', ' ', '\t\n', '-0', '+0', '0', '-0.0', '00012', '1e5', '1e309', '-1e309',
    'NaN', 'Infinity', '-Infinity', '9007199254740992', '-9007199254740992',
    '1,2,3,', 'none', 'true', 'FALSE', '中文参数值', '%E4%B8%AD%E6%96%87&a=1=2',
    'a=1&a=2&a=3', '?__proto__=pollute&constructor=bad&toString=x',
  ),
);

const queryPairsArb = (keys: readonly string[]) =>
  fc.array(fc.tuple(fc.oneof(fc.constantFrom(...keys), fc.string({ maxLength: 16 })), weirdStringArb), { maxLength: 16 });

const paramsFromPairs = (pairs: readonly (readonly [string, string])[]): URLSearchParams => {
  const sp = new URLSearchParams();
  for (const [k, v] of pairs) sp.append(k, v);
  return sp;
};

const toSearchParams = (rec: Readonly<Record<string, string | undefined>>): URLSearchParams => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(rec)) if (v !== undefined) sp.set(k, v);
  return sp;
};

describe('property: shared/utils/queryCodec', () => {
  it('parseIntParam preserves in-range ints, respects clamp/swapped bounds, and never yields NaN/Infinity/-0', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -100000, max: 100000 }),
        fc.integer({ min: -100000, max: 100000 }),
        fc.integer({ min: -100000, max: 100000 }),
        fc.integer({ min: -100000, max: 100000 }),
        fc.boolean(),
        (a, b, value, fallback, clampMode) => {
          const lo = Math.min(a, b);
          const hi = Math.max(a, b);
          const parsed = parseIntParam(String(value), a, b, fallback, { clamp: clampMode });
          expect(isValidFiniteNum(parsed)).toBe(true);
          if (value >= lo && value <= hi) expect(parsed).toBe(value);
          else if (clampMode) expect(parsed).toBe(Math.min(hi, Math.max(lo, value)));
          else expect(parsed).toBe(fallback);
        },
      ),
      { seed: SEED, numRuns: 300 },
    );
    fc.assert(
      fc.property(weirdStringArb, fc.boolean(), (raw, clampMode) => {
        const parsed = parseIntParam(raw, -50, 50, 0, { clamp: clampMode });
        expect(isValidFiniteNum(parsed) && parsed >= -50 && parsed <= 50).toBe(true);
      }),
      { seed: SEED + 1, numRuns: 300 },
    );
  });

  it('parseIntInRange, parsePosInt, and parseClampedFloorInt stay bounded, non-negative-zero, and throw-free', () => {
    fc.assert(
      fc.property(weirdStringArb, (raw) => {
        const inRange = parseIntInRange(raw, -20, 20);
        if (inRange !== null) {
          expect(isValidFiniteNum(inRange) && Number.isInteger(inRange) && inRange >= -20 && inRange <= 20).toBe(true);
        }
        const pos = parsePosInt(raw, 1, 5000);
        if (pos !== null) {
          expect(isValidFiniteNum(pos) && Number.isInteger(pos) && pos >= 1 && pos <= 5000).toBe(true);
        }
        const floored = parseClampedFloorInt(raw, 1, 200, 10);
        expect(isValidFiniteNum(floored) && Number.isInteger(floored) && floored >= 1 && floored <= 200).toBe(true);
      }),
      { seed: SEED + 2, numRuns: 300 },
    );
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 99999 }), (n) => {
        expect(parsePosInt(String(n))).toBe(n);
        expect(parsePosInt(` ${n}`)).toBeNull();
        expect(parsePosInt(`${n} `)).toBeNull();
      }),
      { seed: SEED + 3, numRuns: 150 },
    );
  });

  it('parseEnumParam, parseBoolParam, parseIdListParam, splitCsvTokens, and extra-param partitioning are safe', () => {
    const allowed = ['alpha', 'beta', ''] as const;
    const allowedSet = new Set<string>(allowed);

    fc.assert(
      fc.property(weirdStringArb, (raw) => {
        const fromArr = parseEnumParam(raw, allowed, 'alpha');
        expect(fromArr).toBe(parseEnumParam(raw, allowedSet, 'alpha'));
        expect(allowedSet.has(fromArr)).toBe(true);
        expect(typeof parseBoolParam(raw, false)).toBe('boolean');
        expect(typeof parseBoolParam(raw, true)).toBe('boolean');
        expect(asSearchParams(raw).toString()).toBeTypeOf('string');
        expect(splitCsvTokens(raw).every((t) => t.length > 0)).toBe(true);

        const ids = parseIdListParam(raw, 8, { sort: true });
        expect(ids.length).toBeLessThanOrEqual(8);
        expect(new Set(ids).size).toBe(ids.length);
        for (let i = 0; i < ids.length; i += 1) {
          const id = ids[i]!;
          expect(Number.isSafeInteger(id) && id >= 1 && !isNegZero(id)).toBe(true);
          if (i > 0) expect(id).toBeGreaterThan(ids[i - 1]!);
        }
      }),
      { seed: SEED + 4, numRuns: 300 },
    );
    expect(parseEnumParam(null, allowed, 'beta')).toBe('beta');
    expect(parseEnumParam(undefined, allowedSet, 'beta')).toBe('beta');

    fc.assert(
      fc.property(fc.uniqueArray(fc.integer({ min: 1, max: 100000 }), { maxLength: 15 }), (ids) => {
        const encoded = ids.join(',');
        expect(parseIdListParam(encoded)).toEqual(ids);
        expect(parseIdListParam(encoded, undefined, { sort: true })).toEqual([...ids].sort((a, b) => a - b));
      }),
      { seed: SEED + 5, numRuns: 150 },
    );

    const reserved = new Set(['civ', 'age']);
    const future = new Set(['fut']);
    fc.assert(
      fc.property(queryPairsArb(['civ', 'age', 'fut', 'ext']), (pairs) => {
        const sp = paramsFromPairs(pairs);
        const { preservedFuture, unknown } = partitionExtraParams(sp, reserved, future);
        const out = new URLSearchParams();
        appendExtraParams(out, preservedFuture, unknown, reserved, future);
        expect(out.has('civ') || out.has('age')).toBe(false);
        expect(out.getAll('fut')).toEqual(sp.getAll('fut'));
        for (const [k] of out.entries()) expect(reserved.has(k)).toBe(false);
      }),
      { seed: SEED + 6, numRuns: 150 },
    );
  });

  it('encodeCompactParams is deterministic, omits defaults/non-finite/empty, and never leaks -0', () => {
    const scalarArb = fc.oneof(
      fc.constant(null), fc.constant(undefined), fc.boolean(), fc.string({ maxLength: 16 }),
      fc.double({ noNaN: false, noDefaultInfinity: false }), fc.constant(-0),
      fc.array(fc.oneof(fc.string({ maxLength: 8 }), fc.double({ noNaN: false, noDefaultInfinity: false })), { maxLength: 5 }),
    );
    const entriesArb: fc.Arbitrary<CompactParamEntry[]> = fc.array(
      fc.record({
        key: fc.constantFrom('a', 'b', 'civ', 'age', 'z', ' ', 'k1'),
        value: scalarArb,
        defaultValue: fc.option(scalarArb, { nil: undefined }),
        omitEmpty: fc.option(fc.boolean(), { nil: undefined }),
      }),
      { maxLength: 10 },
    );

    fc.assert(
      fc.property(entriesArb, (entries) => {
        const q1 = encodeCompactParams(entries);
        expect(q1).toBe(encodeCompactParams(entries));
        const parsed = new URLSearchParams(q1);
        const keys = [...parsed.keys()];
        expect(keys).toEqual([...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
        expect(new Set(keys).size).toBe(keys.length);
        for (const v of parsed.values()) expect(v).not.toBe('-0');
      }),
      { seed: SEED + 7, numRuns: 250 },
    );
  });
});

describe('property: domain/shared/formatNumbers', () => {
  it('numeric helpers avoid -0, NaN, and Infinity overflow across arbitrary floats and swapped bounds', () => {
    const numArb = fc.oneof(
      fc.double({ noNaN: false, noDefaultInfinity: false }),
      fc.integer({ min: -1_000_000, max: 1_000_000 }),
      fc.constant(-0), fc.constant(0), fc.constant(Number.NaN),
      fc.constant(Number.POSITIVE_INFINITY), fc.constant(Number.NEGATIVE_INFINITY),
    );
    fc.assert(
      fc.property(numArb, fc.integer({ min: -3, max: 16 }), numArb, numArb, (v, d, b1, b2) => {
        expect(isNegZero(normalizeZero(v))).toBe(false);
        expect(isValidFiniteNum(finiteOr(v, 0)) || v === 0).toBe(true);
        const r = roundTo(v, d);
        expect(isValidFiniteNum(r) && isValidFiniteNum(round2(v))).toBe(true);
        if (Number.isFinite(v) && Math.abs(v) < 1e9) expect(Object.is(roundTo(r, d), r)).toBe(true);
        if (Number.isFinite(b1) && Number.isFinite(b2)) {
          const c = clamp(v, b1, b2);
          expect(!Number.isNaN(c) && c >= Math.min(b1, b2) && c <= Math.max(b1, b2)).toBe(true);
        }
        const outs = [fmtTrim(v, d), fmtFixed(v, d), fmtSignedTrim(v, d), fmtSignedFixed(v, d)];
        for (const s of outs) expect(s).not.toMatch(/NaN|Infinity|^-0(\.0+)?$|^−0(\.0+)?$/);
        if (!Number.isFinite(v)) expect(outs).toEqual(['—', '—', '—', '—']);
      }),
      { seed: SEED + 10, numRuns: 300 },
    );
  });

  it('toDisplayMinus removes ASCII hyphens and negative zeros, and cost helpers stay valid', () => {
    fc.assert(
      fc.property(weirdStringArb, (s) => {
        const out = toDisplayMinus(s);
        expect(out.includes('-')).toBe(false);
        expect(out).not.toBe(`${MINUS}0`);
      }),
      { seed: SEED + 11, numRuns: 200 },
    );
    const optNum = fc.option(
      fc.oneof(fc.double({ min: -1e9, max: 1e9, noNaN: false, noDefaultInfinity: false }), fc.constant(-0)),
      { nil: undefined },
    );
    fc.assert(
      fc.property(fc.record({ Food: optNum, Wood: optNum, Gold: optNum, Stone: optNum }), (cost) => {
        const norm = normalizeCost(cost);
        for (const k of RESOURCE_KEYS) expect(isValidFiniteNum(norm[k])).toBe(true);
        expect(isValidFiniteNum(costTotal(cost))).toBe(true);
      }),
      { seed: SEED + 12, numRuns: 200 },
    );
  });
});

describe('property: strategyArabiaFlankCodec', () => {
  const FLANK_CIVS = ['Britons', 'Chinese', 'Burmese', 'Khitans', 'Saxons', 'Franks', 'Koreans', 'Tatars'] as const;
  const FLANK_KEYS = ['map', 'topic', 'size', 'civ', 'opp', 'age', 'ranges', 'tc', 'dtier', 'ctech', 'etech', 'stc'] as const;
  const FLANK_AGES: readonly StrategyAge[] = [2, 3];
  const DTIERS: readonly FlankDistanceTier[] = ['p10', 'p50', 'p90'];

  const validFlankCaseArb = fc
    .record({
      civ: fc.constantFrom(...FLANK_CIVS),
      age: fc.constantFrom(...FLANK_AGES),
      ranges: fc.constantFrom<1 | 2>(1, 2),
      tc: fc.boolean(),
      dtier: fc.constantFrom(...DTIERS),
      rawC: fc.array(fc.integer({ min: 0, max: 1000 }), { maxLength: 6 }),
      rawE: fc.array(fc.integer({ min: 0, max: 1000 }), { maxLength: 6 }),
      stc: fc.integer({ min: 0, max: 4 }),
    })
    .map((cfg) => {
      const cAvail = availableFlankCombatTechs(CORE, trees, cfg.civ, cfg.age);
      const eAvail = availableFlankEcoTechs(CORE, trees, cfg.civ, cfg.age);
      const cSet = new Set<number>(freeFlankCombatTechs(CORE, trees, cfg.civ, cfg.age));
      for (const n of cfg.rawC) { const id = cAvail[n % cAvail.length]; if (id !== undefined) cSet.add(id); }
      if (cSet.has(200)) cSet.add(199);
      if (cSet.has(212)) cSet.add(211);
      const eSet = new Set<number>(freeFlankEcoTechs(CORE, trees, cfg.civ, cfg.age));
      for (const n of cfg.rawE) { const id = eAvail[n % eAvail.length]; if (id !== undefined) eSet.add(id); }
      if (eSet.has(203)) eSet.add(202);
      const state: ArabiaFlankState = {
        ranges: cfg.ranges, tc: cfg.tc, dtier: cfg.dtier,
        ctech: [...cSet].sort((a, b) => a - b), etech: [...eSet].sort((a, b) => a - b),
        stc: cfg.civ === 'Saxons' ? cfg.stc : 0,
      };
      return { civ: cfg.civ, age: cfg.age, state };
    });

  it('decode(encode(state)) round-trips cleanly and stays idempotent', () => {
    fc.assert(
      fc.property(validFlankCaseArb, ({ civ, age, state }) => {
        const enc1 = encodeArabiaFlankQuery(state, CORE, trees, civ, age);
        const parsed = parseArabiaFlankQuery(toSearchParams(enc1), CORE, trees, civ, age);
        expect(parsed.invalidFields).toEqual([]);
        expect(parsed.state).toEqual(state);
        expect(encodeArabiaFlankQuery(parsed.state, CORE, trees, civ, age)).toEqual(enc1);
      }),
      { seed: SEED + 20, numRuns: 200 },
    );
  });

  it('malformed/Unicode queries never throw and always yield bounded valid state', () => {
    fc.assert(
      fc.property(fc.constantFrom(...FLANK_CIVS), fc.constantFrom(...FLANK_AGES), queryPairsArb(FLANK_KEYS), (civ, age, pairs) => {
        const { state } = parseArabiaFlankQuery(paramsFromPairs(pairs), CORE, trees, civ, age);
        expect([1, 2]).toContain(state.ranges);
        expect(typeof state.tc).toBe('boolean');
        expect(DTIERS).toContain(state.dtier);
        expect(isValidFiniteNum(state.stc) && Number.isInteger(state.stc) && state.stc >= 0 && state.stc <= 4).toBe(true);
        expect(state.ctech.every((id) => Number.isSafeInteger(id) && id > 0)).toBe(true);
        expect(state.etech.every((id) => Number.isSafeInteger(id) && id > 0)).toBe(true);
      }),
      { seed: SEED + 21, numRuns: 200 },
    );
  });

  it('toggleFlankTech keeps free techs locked and patchArabiaFlankShared preserves unknown params', () => {
    fc.assert(
      fc.property(
        validFlankCaseArb, fc.constantFrom<'combat' | 'eco'>('combat', 'eco'),
        fc.integer({ min: 0, max: 500 }), fc.constantFrom(...FLANK_CIVS), fc.constantFrom(...FLANK_AGES),
        (c, kind, pick, nextCiv, nextAge) => {
          const avail = kind === 'combat' ? availableFlankCombatTechs(CORE, trees, c.civ, c.age) : availableFlankEcoTechs(CORE, trees, c.civ, c.age);
          const free = kind === 'combat' ? freeFlankCombatTechs(CORE, trees, c.civ, c.age) : freeFlankEcoTechs(CORE, trees, c.civ, c.age);
          const toggled = toggleFlankTech(kind === 'combat' ? c.state.ctech : c.state.etech, avail[pick % avail.length]!, kind, CORE, trees, c.civ, c.age);
          for (const fid of free) expect(toggled).toContain(fid);
          for (const id of toggled) expect(avail).toContain(id);
          const sp = toSearchParams(encodeArabiaFlankQuery(c.state, CORE, trees, c.civ, c.age));
          sp.set('keep_unknown', 'xyz');
          expect(patchArabiaFlankShared(sp, { civ: nextCiv, age: nextAge }, c.civ, c.age, CORE, trees).nextSp.get('keep_unknown')).toBe('xyz');
        },
      ),
      { seed: SEED + 22, numRuns: 150 },
    );
  });
});

describe('property: strategyArenaFastImperialCodec', () => {
  const FI_CIVS = ['Bohemians', 'Turks', 'Franks', 'Italians', 'Britons', 'Aztecs', 'Portuguese', 'Khmer'] as const;
  const FI_SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
  const FI_KEYS = ['map', 'topic', 'size', 'civ', 'opp', 'age', 'aimp', 'post', 'ar', 'sw', 'pre', 'gtgt', 'gsu', 'gsn', 'se', 'gart', 'dtier', 'drole', 'dimp', 'dtcs', 'ctr'] as const;
  const TARGET_IDS: readonly FastImperialTargetId[] = FAST_IMPERIAL_TARGETS.map((t) => t.id);
  const DTIERS: readonly FastImperialDistTier[] = ['p10', 'p50', 'p90'];
  const DROLES: readonly FastImperialRole[] = ['flank', 'pocket'];

  const validFiCaseArb = fc
    .record({
      civ: fc.constantFrom(...FI_CIVS), size: fc.constantFrom(...FI_SIZES),
      aimp100: fc.integer({ min: 1800, max: 2400 }), post100: fc.integer({ min: 0, max: 1000 }),
      ar: fc.integer({ min: 1, max: 4 }), sw: fc.integer({ min: 1, max: 2 }),
      pre: fc.boolean(), gtgt: fc.constantFrom(...TARGET_IDS),
      gsu: fc.constantFrom<FastImperialSiegeUnitId>(36, 1709), gsn: fc.integer({ min: 1, max: 4 }),
      se: fc.boolean(), gart: fc.boolean(), dtier: fc.constantFrom(...DTIERS), drole: fc.constantFrom(...DROLES),
    })
    .map((cfg) => {
      const access = getFastImperialAccess(CORE, trees, cfg.civ);
      const isTeam = cfg.size === '3v3' || cfg.size === '4v4';
      const state: FastImperialState = {
        aimp: cfg.aimp100 / 100, post: cfg.post100 / 100, ar: cfg.ar, sw: cfg.sw,
        pre: cfg.civ === 'Bohemians' ? cfg.pre : false,
        preExplicit: cfg.civ === 'Bohemians' ? !cfg.pre : false,
        gtgt: cfg.gtgt, gsu: access.hasBombard ? cfg.gsu : 36, gsn: cfg.gsn,
        se: access.hasSe ? cfg.se : false, gart: access.hasArtillery ? cfg.gart : false,
        dtier: cfg.dtier, drole: isTeam ? cfg.drole : 'flank',
      };
      return { civ: cfg.civ, size: cfg.size, state };
    });

  it('decode(encode(state)) round-trips cleanly and stays idempotent', () => {
    fc.assert(
      fc.property(validFiCaseArb, ({ civ, size, state }) => {
        const enc1 = encodeFastImperialQuery(state, size, civ);
        const parsed = parseFastImperialQuery(toSearchParams(enc1), size, CORE, trees, civ);
        expect(parsed.invalidFields).toEqual([]);
        expect(parsed.conflicts).toEqual([]);
        expect(parsed.state).toEqual(state);
        expect(encodeFastImperialQuery(parsed.state, size, civ)).toEqual(enc1);
      }),
      { seed: SEED + 30, numRuns: 200 },
    );
  });

  it('malformed/retired/Unicode queries never throw and always yield bounded finite non-negative-zero state', () => {
    fc.assert(
      fc.property(fc.constantFrom(...FI_CIVS), fc.constantFrom(...FI_SIZES), queryPairsArb(FI_KEYS), (civ, size, pairs) => {
        const { state } = parseFastImperialQuery(paramsFromPairs(pairs), size, CORE, trees, civ);
        expect(isValidFiniteNum(state.aimp) && state.aimp >= 18 && state.aimp <= 24).toBe(true);
        expect(isValidFiniteNum(state.post) && state.post >= 0 && state.post <= 10).toBe(true);
        expect(isValidFiniteNum(state.ar) && Number.isInteger(state.ar) && state.ar >= 1 && state.ar <= 4).toBe(true);
        expect(isValidFiniteNum(state.sw) && Number.isInteger(state.sw) && state.sw >= 1 && state.sw <= 2).toBe(true);
        expect(isValidFiniteNum(state.gsn) && Number.isInteger(state.gsn) && state.gsn >= 1 && state.gsn <= 4).toBe(true);
        expect(TARGET_IDS).toContain(state.gtgt);
        expect([36, 1709]).toContain(state.gsu);
        expect(DTIERS).toContain(state.dtier);
        expect(DROLES).toContain(state.drole);
      }),
      { seed: SEED + 31, numRuns: 200 },
    );
  });

  it('sanitizeFastImperialForCiv enforces access bounds and patch helpers preserve untouched bad params', () => {
    fc.assert(
      fc.property(validFiCaseArb, fc.constantFrom(...FI_CIVS), fc.constantFrom(...FI_SIZES), (c, nextCiv, nextSize) => {
        const sanitized = sanitizeFastImperialForCiv(c.state, nextCiv, CORE, trees).state;
        const access = getFastImperialAccess(CORE, trees, nextCiv);
        if (!access.hasBombard) expect(sanitized.gsu).toBe(36);
        if (!access.hasSe) expect(sanitized.se).toBe(false);
        if (!access.hasArtillery) expect(sanitized.gart).toBe(false);
        if (nextCiv !== 'Bohemians') expect(sanitized.pre).toBe(false);
        const sp = toSearchParams(encodeFastImperialQuery(c.state, c.size, c.civ));
        sp.set('dimp', 'bad');
        const afterCiv = patchFastImperialCiv(sp, nextCiv, CORE, trees).nextSp;
        expect(afterCiv.get('dimp')).toBe('bad');
        const afterSize = patchFastImperialSize(afterCiv, nextSize).nextSp;
        expect(afterSize.get('dimp')).toBe('bad');
        expect(patchFastImperialQuery(afterSize, sanitized, ['ar'], nextSize, nextCiv).get('dimp')).toBe('bad');
      }),
      { seed: SEED + 32, numRuns: 150 },
    );
  });
});
