/**
 * Consolidated architectural layer boundaries, core data cache, data-family registration,
 * cross-catalog data alignment, input validation & site metadata domain tests
 * (#3 / #279 / #280 / #281 / #282 / #288 / #338 / #820 / #1029 / #1403 / #1445).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { checkDataFamilies } from '../../scripts/check-data-families.mjs';
// @ts-expect-error 纯 JS 分层脚本
import { classify, CORE_ISOLATED, CORE_MODULE, coreStaticViolations, layerViolations, LOADERS, RULES } from '../../scripts/check-layers.mjs';
// @ts-expect-error 纯 JS 静态命令
import { STATIC_CHECKS } from '../../scripts/ci-commands.mjs';
import { civByEn, civs, coreCache, loadCore, loadTrees } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { buildCore, CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { ARMC_CLASS_NOTE, MOUNTED_REDUCTION_CLASS } from '../../src/domain/affects';
import { armyResearchChoices, emptyArmyCost, evaluateArmyCost } from '../../src/domain/armyCost';
import { bonusLevel, bonusUsage } from '../../src/domain/bonusUsage';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { civBonuses } from '../../src/domain/civBonus';
import { formatClock } from '../../src/domain/formatTime';
import { simSupport } from '../../src/domain/simSupport';
import type { Trees } from '../../src/domain/types';
import { isUnitCostAttribute, UNIT_COST_RESOURCES } from '../../src/domain/unitCost';
import { hasExactKeys, isClockText, isRecord, textCharacterProblem, textLength } from '../../src/domain/validate';
import { commitUrl, versionLabel, type DataSources } from '../../src/shared/utils/dataInfo';
import { appVersion } from '../../src/shared/utils/feedback';

let trees: Trees;

beforeAll(async () => {
  trees = await loadTrees();
});

describe('Architecture layer boundaries, data families & core singleton (#281 / #820 / #1029)', () => {
  it('enforces zero layer/coreStatic violations, valid data families & CORE cache identity', async () => {
    expect(layerViolations()).toEqual([]);
    expect(coreStaticViolations([{ from: 'src/app/App.tsx', to: CORE_MODULE, typeOnly: false, dynamic: false }]).length).toBe(1);
    expect([
      LOADERS.size,
      Object.keys(RULES).length > 0,
      CORE_ISOLATED.length > 0,
      STATIC_CHECKS.length > 0,
      classify({ from: 'src/shared/ui/Icon.tsx', to: 'src/features/duel/Duel.tsx', typeOnly: false, dynamic: false }),
    ]).toEqual([7, true, true, true, expect.any(String)]);
    expect(checkDataFamilies().errors).toEqual([]);

    const loaded = await loadCore();
    expect(loaded).toBe(CORE);
    expect(coreCache).toBe(CORE);
    expect(buildCore(CORE.units, CORE.techs, CORE.buildings).units.length).toBe(CORE.units.length);
  });
});

describe('Cross-catalog data alignment, input validation & metadata helpers (#3 / #279 / #1403 / #1445)', () => {
  it('verifies unit-cost attributes, armor class notes, bonus alignment, validate helpers & site info', () => {
    expect([
      UNIT_COST_RESOURCES.length,
      isUnitCostAttribute(103),
      isUnitCostAttribute(999),
      MOUNTED_REDUCTION_CLASS.length > 0,
      Object.keys(ARMC_CLASS_NOTE).length > 0,
    ]).toEqual([4, true, false, true, true]);

    // Cross-catalog alignment: civs/bonuses/armyCost/buildSim/simSupport
    expect(civs.length).toBe(56);
    const fr = civByEn('Franks')!;
    const bonuses = civBonuses(fr);
    expect(bonuses.length).toBeGreaterThan(0);
    expect([typeof bonusLevel(bonuses[0]!), Array.isArray(bonusUsage(bonuses[0]!)), typeof simSupport('Franks')]).toEqual([
      'string', true, 'boolean',
    ]);
    const acCfg = emptyArmyCost('Franks', '4');
    expect(armyResearchChoices({ core: CORE, trees }, acCfg).length).toBeGreaterThan(0);
    expect(evaluateArmyCost({ core: CORE, trees }, { ...acCfg, rows: [{ unit: 569, qty: '10' }] }).blocked).toEqual([]);

    const ups = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
    const tl = simulateBuild(buildOrders[0]!, 'Franks', ECO as unknown as EcoData, ups);
    expect([tl.steps.length > 0, formatClock(125)]).toEqual([true, '2:05']);

    // validate.ts pure validators
    expect([
      isRecord({ a: 1 }),
      isRecord(null),
      hasExactKeys({ a: 1, b: 2 }, ['a', 'b']),
      hasExactKeys({ a: 1, c: 2 }, ['a', 'b']),
      textLength('abc'),
      textCharacterProblem('normal'),
      textCharacterProblem('\u0000'),
      isClockText('12:34', { minuteDigits: 2, hourDigits: 2 }),
      isClockText('bad', { minuteDigits: 2, hourDigits: 2 }),
    ]).toEqual([true, false, true, false, 3, null, 'control', true, false]);

    // dataInfo & appVersion
    const ds: DataSources = {
      patch: { build: 188329, date: '2026-10-01', name: 'Update 188329', detectedFrom: 'test' },
      updated: '2026-10-01',
      sources: { a: { repo: 'SiegeEngineers/aoe2techtree', commit: 'abc', path: 'data/data.json', date: '2026-10-01', use: 'test' } },
    };
    expect([versionLabel(ds), commitUrl(ds.sources.a!), typeof appVersion()]).toEqual([
      'DE 188329（2026-10-01）',
      'https://github.com/SiegeEngineers/aoe2techtree/tree/abc/data/data.json',
      'string',
    ]);
  });
});
