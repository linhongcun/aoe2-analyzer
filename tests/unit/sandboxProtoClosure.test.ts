import { Linter } from 'eslint';
import tsParser from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS ESLint 规则模块，没有类型声明
import { noUnguardedCodecLookup } from '../../scripts/eslint-rules/no-unguarded-codec-lookup.mjs';
import { civs } from '../../src/data';
import { ECO } from '../../src/data/eco';
import { decodeHarassmentParam, encodeHarassmentParam, summarizeHarassmentEvent } from '../../src/domain/buildHarassmentCodec';
import type { HarassmentTask } from '../../src/domain/buildHarassmentTypes';
import type { EcoData } from '../../src/domain/buildSim';
import { simScope } from '../../src/domain/buildSimCoverage';
import { mechanismContext } from '../../src/domain/buildSimMechanismMeta';
import { civMechanism, resolveCivBuildingPop } from '../../src/domain/buildSimMechanisms';
import { discountedCost } from '../../src/domain/costDiscount';
import type { DatCostDiscount } from '../../src/domain/datEffects';
import { DEFAULT_PRODUCTION, freeProductionTechs } from '../../src/domain/productionCatalog';
import { decodeProductionBaseWithDiagnostics, encodeProductionPreservingUnfixed } from '../../src/domain/productionSupplyCodec';
import { fishingShipUnitRates, productionSupplyGather } from '../../src/domain/productionSupplyGather';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../src/domain/productionSupplyTypes';
import { evaluateZeroTcOpening, resolveOpeningState, type StartConditionPresetId } from '../../src/domain/sandboxStartConfig';
import { decodeStartQueryGroup, encodeStartQueryGroup } from '../../src/features/builds/custom/sandboxStartCodec';
import { CORE_CATALOG as ctx } from './helpers/coreContext';

const eco = ECO as unknown as EcoData;
const PROTO_KEYS = ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf'] as const;
const BAD_INTS = ['9'.repeat(320), '9007199254740993', '1e309', '-1', 'NaN'] as const;
const validCiv = (c: string) => civs.some((x) => x.en === c);
const hasInfinityText = (v: unknown) => JSON.stringify(v).includes('Infinity');

describe('sandbox prototype-chain closure and safe integer guards', () => {
  it('guards start query codec, preset normalization, and zero-tc dark cost', () => {
    const invStart = decodeStartQueryGroup(new URLSearchParams('sv=1&sp=invalid'), null);
    const invOpening = resolveOpeningState({ civ: 'InvalidCiv', effectiveMapId: null, core: ctx.core, eco });
    const zeroOpening = resolveOpeningState({ config: { version: 1, preset: 'zero', overrides: {} }, civ: 'Generic', effectiveMapId: null, eco });
    const invZeroTc = evaluateZeroTcOpening(zeroOpening, 'InvalidCiv', eco, ctx.trees);
    const stdWithFood = resolveOpeningState({ config: { version: 1, preset: 'standard', overrides: { food: 500 } }, civ: 'Franks', effectiveMapId: null, eco });
    const invScope = simScope(eco, [], 'InvalidCiv');
    const ecoInherited = { ...eco, civEco: Object.create({ constructor: [{ age: 1, source: 'civ', effects: [{ kind: 'res', res: 0, op: 'add', v: 999 }] }] }) } as EcoData;

    for (const key of PROTO_KEYS) {
      const dec = decodeStartQueryGroup(new URLSearchParams(`sv=1&sp=${key}`), null);
      expect(dec.error?.code, key).toBe('unknown_version_or_preset');
      expect(dec, key).toEqual(invStart);
      const sp = new URLSearchParams();
      encodeStartQueryGroup(sp, { version: 1, preset: key as StartConditionPresetId, overrides: { wood: 500 } });
      expect(sp.get('sp'), key).toBe('std');
      expect(sp.get('so_w'), key).toBe('500');
      expect(sp.toString(), key).not.toContain('undefined');

      const resolvedPreset = resolveOpeningState({ config: { version: 1, preset: key as StartConditionPresetId, overrides: { food: 500 } }, civ: 'Franks', effectiveMapId: null, eco });
      expect(resolvedPreset.config.preset, key).toBe('standard');
      expect(resolvedPreset.stock.food, key).toBe(500);
      expect(resolvedPreset, key).toEqual(stdWithFood);

      expect(resolveOpeningState({ civ: key, effectiveMapId: null, core: ctx.core, eco }), key).toEqual(invOpening);
      expect(evaluateZeroTcOpening(zeroOpening, key, eco, ctx.trees), key).toEqual(invZeroTc);
      expect(evaluateZeroTcOpening(zeroOpening, key, ecoInherited, ctx.trees), key).toEqual(invZeroTc);

      // Verify echoed scope.civ explicitly before comparing remaining scope fields.
      const protoScope = simScope(eco, [], key);
      expect(protoScope.civ, key).toBe(key);
      expect({ ...protoScope, civ: 'InvalidCiv' }, key).toEqual(invScope);
    }

    expect(decodeStartQueryGroup(new URLSearchParams('sv=1&sp=std&so_w=500'), null).opening.overrides.wood).toBe(500);
    expect(decodeStartQueryGroup(new URLSearchParams('sv=1&sp=std&so_w=500&so_w=600'), null).error?.code).toBe('duplicate_key');
  });

  it('guards harassment codec, mechanism context, and building population', () => {
    const invHarass = decodeHarassmentParam('rs:600:invalid:2:30');
    const invCtx = mechanismContext(eco, 'InvalidCiv');
    const invMech = civMechanism('InvalidCiv');
    const inheritedPop = Object.fromEntries(PROTO_KEYS.map((k) => [k, { buildings: { '70': 99 } }]));
    const inheritedTeam = Object.fromEntries(PROTO_KEYS.map((k) => [k, { '70': 88 }]));
    const ecoPop = {
      ...eco,
      buildingPop: {
        base: { '70': 5, '109': 5, '2556': 5 },
        civAdd: Object.create(inheritedPop),
        team: Object.create(inheritedTeam),
      },
    } as unknown as EcoData;
    const invPop = resolveCivBuildingPop(ecoPop, 'InvalidCiv', 70, undefined, true);

    expect(invCtx).toEqual({ weiRewards: null });
    for (const key of PROTO_KEYS) {
      const dec = decodeHarassmentParam(`rs:600:${key}:2:30`);
      // Verify echoed raw token in notice explicitly before normalizing it to compare remaining fields.
      expect(dec.notices, key).toEqual([`外部骚扰项「rs:600:${key}:2:30」参数无效或越界，已移除该子项。`]);
      expect(dec.events, key).toEqual(invHarass.events);
      expect(dec.notices.map((n) => n.replace(`rs:600:${key}:2:30`, 'rs:600:invalid:2:30')), key).toEqual(invHarass.notices);

      const badEv = { type: 'raid_shelter' as const, atSec: 600, task: key as HarassmentTask, count: 2, durationSec: 30 };
      const goodEv = { type: 'raid_shelter' as const, atSec: 300, task: 'wood' as const, count: 3, durationSec: 20 };
      expect(encodeHarassmentParam([badEv]), key).toBe('');
      expect(encodeHarassmentParam([badEv, goodEv]), key).toBe('rs:300:w:3:20');
      const summary = summarizeHarassmentEvent(badEv);
      expect(summary, key).toBe('');
      expect(summary.includes('undefined') || summary.includes('[native code]'), key).toBe(false);

      expect(mechanismContext(eco, key), key).toEqual(invCtx);
      expect(civMechanism(key), key).toBe(invMech);
      expect(resolveCivBuildingPop(ecoPop, key, 70, undefined, true), key).toBe(invPop);
    }
    expect(summarizeHarassmentEvent({ type: 'raid_shelter', atSec: 600, task: 'wood', count: 2, durationSec: 30 })).toBe('10:00 伐木2人躲TC 30秒');
    expect(Object.keys(mechanismContext(eco, 'Romans'))).toContain('romans');
  });

  it('rejects prototype church auras and unsafe integer techs/rows without Infinity', () => {
    const fcMsg = '链接中的强化教堂光环格式无效，已使用默认值。';
    for (const key of PROTO_KEYS) {
      for (const [civ, rawFc] of [['Armenians', key], ['Georgians', `food,${key}`]] as const) {
        const res = decodeProductionBaseWithDiagnostics(`civ=${civ}&age=4&sup=1&fc=${encodeURIComponent(rawFc)}`, DEFAULT_PRODUCTION, 12, validCiv);
        expect(res.errors, `${civ}:${rawFc}`).toEqual([fcMsg]);
        expect(res.rawInvalid.supply?.fc, `${civ}:${rawFc}`).toBe(rawFc);
        expect(res.config.supply?.civSpecific?.churchAura, `${civ}:${rawFc}`).toBeUndefined();
      }
    }
    for (const bad of [...BAD_INTS, '9007199254740992']) {
      const tRes = decodeProductionBaseWithDiagnostics(`civ=Franks&age=4&techs=${encodeURIComponent(bad)}`, DEFAULT_PRODUCTION, 12, validCiv);
      expect(tRes.errors, `techs=${bad}`).toEqual(['链接中的科技格式无效，已清空。']);
      expect(tRes.config.techs, `techs=${bad}`).toEqual([]);
      expect(tRes.rawInvalid.techs, `techs=${bad}`).toBe(bad);
      const tOut = encodeProductionPreservingUnfixed({ ...tRes.config, age: 3 }, tRes.rawInvalid, { kind: 'age' });
      expect(tOut, `techs roundtrip ${bad}`).not.toContain('Infinity');
      expect(hasInfinityText(tRes), `techs struct ${bad}`).toBe(false);

      for (const rawRow of [`${bad}:109:1`, `83:${bad}:1`]) {
        const rRes = decodeProductionBaseWithDiagnostics(`civ=Franks&age=4&rows=${encodeURIComponent(rawRow)}`, DEFAULT_PRODUCTION, 12, validCiv);
        expect(rRes.errors, `rows=${rawRow}`).toEqual(['链接中的生产需求格式无效，该项已移除。']);
        expect(rRes.config.rows, `rows=${rawRow}`).toEqual([]);
        expect(rRes.rawInvalid.droppedRows, `rows=${rawRow}`).toEqual([rawRow]);
        const rOut = encodeProductionPreservingUnfixed({ ...rRes.config, age: 3 }, rRes.rawInvalid, { kind: 'age' });
        expect(rOut, `rows roundtrip ${rawRow}`).not.toContain('Infinity');
      }

      const fRes = decodeProductionBaseWithDiagnostics(`civ=Franks&age=4&sup=1&ftech=${encodeURIComponent(bad)}`, DEFAULT_PRODUCTION, 12, validCiv);
      expect(fRes.errors, `ftech=${bad}`).toEqual(['链接中的捕鱼科技格式无效，已使用默认值。']);
      expect(fRes.rawInvalid.supply?.ftech, `ftech=${bad}`).toBe(bad);
    }
    const maxSafeTech = decodeProductionBaseWithDiagnostics('civ=Franks&age=4&techs=9007199254740991', DEFAULT_PRODUCTION, 12, validCiv);
    expect(maxSafeTech.errors).toEqual([]);
    expect(maxSafeTech.config.techs).toEqual([9007199254740991]);
    const mixed = decodeProductionBaseWithDiagnostics(`civ=Franks&age=4&rows=83:109:1,9007199254740993:109:1,4:109:2`, DEFAULT_PRODUCTION, 12, validCiv);
    expect(mixed.config.rows).toEqual([{ unit: 83, building: 109, count: '1' }, { unit: 4, building: 109, count: '2' }]);
    expect(mixed.rawInvalid.droppedRows).toEqual(['9007199254740993:109:1']);
  });

  it('guards cost discounts, supply gather, and production catalog across prototype keys and valid civs', () => {
    const villager = ctx.core.unitById[83]!;
    const techIds = new Set([101, 213]);
    const invDisc = discountedCost(villager, 'InvalidCiv', 3, { techIds });
    const inheritedTable = Object.create(
      Object.fromEntries(PROTO_KEYS.map((k) => [k, [{ idx: 0, techs: [], groups: [{ units: [villager.id], tiers: { '3': 0.5 }, res: ['Food'] }] }]])),
    ) as Record<string, DatCostDiscount[]>;
    const invFish = fishingShipUnitRates('InvalidCiv', 4, { fishSource: 'shore', fishWalk: 3, fishTechs: [906] });
    const invGather = productionSupplyGather({ ...DEFAULT_PRODUCTION, civ: 'InvalidCiv', age: 4, supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true } }, new Set());
    const invFree = freeProductionTechs(ctx, { civ: 'InvalidCiv', age: 4 });

    for (const key of PROTO_KEYS) {
      // Verify echoed civ explicitly before comparing remaining discount fields.
      const disc = discountedCost(villager, key, 3, { techIds });
      expect(disc.civ, key).toBe(key);
      expect({ ...disc, civ: 'InvalidCiv' }, key).toEqual(invDisc);
      const discTable = discountedCost(villager, key, 3, { table: inheritedTable });
      expect(discTable.civ, key).toBe(key);
      expect(discTable.applied, key).toEqual([]);
      expect(fishingShipUnitRates(key, 4, { fishSource: 'shore', fishWalk: 3, fishTechs: [906] }), key).toEqual(invFish);
      expect(productionSupplyGather({ ...DEFAULT_PRODUCTION, civ: key, age: 4, supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true } }, new Set()), key).toEqual(invGather);
      expect(freeProductionTechs(ctx, { civ: key, age: 4 }), key).toEqual(invFree);
    }
    expect(civs.length).toBe(56);
    for (const c of civs) {
      expect(resolveOpeningState({ civ: c.en, effectiveMapId: null, core: ctx.core, eco }).civ).toBe(c.en);
      expect(productionSupplyGather({ ...DEFAULT_PRODUCTION, civ: c.en, age: 4, supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true } }, new Set()).ratesPerMinute.Food).toBeGreaterThan(0);
    }
  });

  it('enforces the static AST guard on positive and negative codec snippets', () => {
    const linter = new Linter({ configType: 'flat' });
    const run = (code: string) =>
      linter.verify(code, [{
        files: ['**/*.ts'],
        languageOptions: { parser: tsParser.parser, parserOptions: { ecmaVersion: 'latest', sourceType: 'module' } },
        plugins: { maintenance: { rules: { 'no-unguarded-codec-lookup': noUnguardedCodecLookup } } },
        rules: { 'maintenance/no-unguarded-codec-lookup': 'error' },
      }], 'src/domain/sampleCodec.ts').map((m) => m.ruleId);

    const shouldReport = [
      "const CODE_TO_MODE: Readonly<Record<string, string>> = { a: 'x' }; export const f = (raw: string) => CODE_TO_MODE[raw];",
      "const TASK_TO_CODE = { wood: 'w' }; export const f = (t: string) => TASK_TO_CODE[t];",
      "const LABELS: Record<string, string> = { a: '1' }; export const f = (k: string) => LABELS[k];",
      "declare const DAT: { civs: Record<string, unknown> }; export const f = (k: string) => DAT.civs[k];",
      "const MAP = { a: 1 }; export const f = (k: string) => k in MAP;",
      "const M: Record<string, number> = { a: 1 }; export const f = (k: string) => Object.hasOwn(M, k) ? 0 : M[k];",
      "const M: Record<string, number> = { a: 1 }; const O = {}; export const f = (k: string, j: string) => Object.hasOwn(O, k) ? M[j] : 0;",
    ];
    const shouldAllow = [
      "const M: Readonly<Record<string, number>> = { a: 1 }; export const f = (k: string) => (Object.hasOwn(M, k) ? M[k] : 0);",
      "declare const own: <T>(r: Record<string, T>, k: string) => T | undefined; const M: Record<string, number> = { a: 1 }; export const f = (k: string) => own(M, k);",
      "const M = new Map<string, number>(); export const f = (raw: string) => M.get(raw);",
      "const M = Object.create(null) as Record<string, number>; export const f = (k: string) => M[k];",
      "const N: Readonly<Record<'a' | 'b', Readonly<Record<string, string>>>> = { a: { x: '1' }, b: {} }; export const f = (k: 'a' | 'b') => N[k];",
      "const M: Record<string, number> = { a: 1 }; export function f(k: string) { if (!Object.hasOwn(M, k)) return 0; return M[k]; }",
      "const M: Record<string, number> = { a: 1 }; export function f(k: string) { const ok = Object.hasOwn(M, k); return ok ? M[k] : 0; }",
    ];

    for (const s of shouldReport) expect(run(s), s).toEqual(['maintenance/no-unguarded-codec-lookup']);
    for (const s of shouldAllow) expect(run(s), s).toEqual([]);
  });
});
