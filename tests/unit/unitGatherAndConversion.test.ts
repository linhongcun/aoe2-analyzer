import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import eco from '../../src/data/raw/eco';
import {
  ballisticsBoundary,
  ballisticsSentence,
  catalogAccuracyAssumesHit,
  catalogAccuracyFeedsExpectedHit,
  CATALOG_DISTINCT,
  PK_UNSIMULATED,
} from '../../src/domain/accuracyBoundary';
import { ballisticsScope } from '../../src/domain/ballistics';
import { DAT, type DatFile } from '../../src/domain/datEffects';
import { damagePerHit, expectedHit, fighterCanAttack, fighterFrom, unitHasNormalAttack } from '../../src/domain/duel';
import { baseStats } from '../../src/domain/simulator';
import { BallisticsBoundaryNote } from '../../src/features/techs/components/BallisticsBoundaryNote';
import { ConversionTechLink } from '../../src/features/techs/components/ConversionTechLink';
import { AccuracyBoundaryNote } from '../../src/features/units/components/AccuracyBoundaryNote';
import { ConversionMechanics } from '../../src/features/units/components/ConversionMechanics';
import { ConversionTarget } from '../../src/features/units/components/ConversionTarget';
import { FishingGather } from '../../src/features/units/components/FishingGather';
import { UnitNotes } from '../../src/features/units/components/UnitNotes';
import { VillagerGather } from '../../src/features/units/components/VillagerGather';
import {
  baselineChanceText,
  baselineIntervalText,
  conversionFacts,
  CONVERT_RESIST_MAX_RES,
  CONVERT_RESIST_MIN_RES,
  resistDelta,
  showsConversion,
  UPDATE_99311,
} from '../../src/features/units/conversion';
import {
  FISHING_LINES_TECH_ID,
  fishingShipGatherBaseline,
  formatCarryValue,
  formatGatherRate,
  GILLNETS_TECH_ID,
  splitPatchSource,
  type FishingEcoSlice,
} from '../../src/features/units/fishingGather';
import { formatGatherNumber, villagerGatherBaseline, type VillagerEcoSlice } from '../../src/features/units/villagerGather';

const liveEco = eco as unknown as FishingEcoSlice & {
  meta: { patch: string; tasks: string };
  fishingShip: { workRate: number; deepFishMultiplier: number; fishTrapMultiplier: number; carry: number; unit: number };
  ecoTechs: Record<string, { effects: { kind?: string; attr: string; op: string; target: string; v: number }[] }>;
  units: Record<string, { class: number }>;
  villager: { tasks: Record<string, { workRate: number; carry: number }>; female: Record<string, { workRate: number; carry: number }> };
};

const renderAt = (location: string, node: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(StaticRouter, { location }, node));
const visible = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

describe('渔船与村民基准采集（只读 eco.json 与降级防御）', () => {
  it('渔船三档升级路径、养鱼场/深海倍率、格式化与异常级联阻断', () => {
    const before = structuredClone(liveEco);
    const data = fishingShipGatherBaseline();
    expect(liveEco).toEqual(before);
    expect([liveEco.units['13']!.class, liveEco.ecoTechs[FISHING_LINES_TECH_ID]!.effects.find((e) => e.attr === 'workRate')?.target, liveEco.ecoTechs[GILLNETS_TECH_ID]!.effects.find((e) => e.attr === 'workRate')?.target]).toEqual([21, 'class:21', 'class:21']);
    expect([data.deepMultiplier, data.fishTrapMultiplier, data.fishingLines, data.gillnets]).toEqual([1.75, 1.45, { workMul: 1.1, carryAdd: 5 }, { workMul: 1.1, carryAdd: 5 }]);
    expect(data.base).toEqual({ shoreWorkRate: 0.24, deepWorkRate: 0.42, fishTrapWorkRate: 0.348, carry: 15 });
    expect(data.afterFishingLines).toEqual({ shoreWorkRate: 0.264, deepWorkRate: 0.462, fishTrapWorkRate: 0.3828, carry: 20 });
    expect(data.afterGillnets).toEqual({ shoreWorkRate: 0.2904, deepWorkRate: 0.5082, fishTrapWorkRate: 0.42108, carry: 25 });
    expect([formatGatherRate(0.24), formatGatherRate(0.42108), formatGatherRate(-0), formatCarryValue(-0)]).toEqual(['0.2400', '0.4211', '0.0000', '0']);
    expect(splitPatchSource('DE Update 188329 (2026-10-28)')).toEqual({ label: 'DE Update 188329', date: '（2026-10-28）' });
    expect(splitPatchSource('DE Update 188329')).toEqual({ label: 'DE Update 188329', date: null });

    const noTrap = structuredClone(liveEco);
    delete (noTrap.fishingShip as { fishTrapMultiplier?: unknown }).fishTrapMultiplier;
    const dNoTrap = fishingShipGatherBaseline(noTrap);
    expect([dNoTrap.fishTrapMultiplier, dNoTrap.afterGillnets.fishTrapWorkRate, dNoTrap.afterGillnets.deepWorkRate]).toEqual([null, null, 0.5082]);

    const badGill = structuredClone(liveEco);
    badGill.ecoTechs['65']!.effects.push({ kind: 'attr', attr: 'speed', op: 'mul', target: 'class:21', v: 1.05 });
    expect([fishingShipGatherBaseline(badGill).afterFishingLines.shoreWorkRate, fishingShipGatherBaseline(badGill).afterGillnets.shoreWorkRate]).toEqual([0.264, null]);

    const noLines = structuredClone(liveEco);
    delete noLines.ecoTechs['906'];
    expect([fishingShipGatherBaseline(noLines).afterFishingLines.shoreWorkRate, fishingShipGatherBaseline(noLines).afterGillnets.shoreWorkRate]).toEqual([null, null]);

    const zero = structuredClone(liveEco);
    zero.fishingShip.workRate = zero.fishingShip.carry = zero.fishingShip.deepFishMultiplier = zero.fishingShip.fishTrapMultiplier = 0;
    expect(renderAt('/unit/13', createElement(FishingGather, { unitId: 13, source: zero }))).not.toContain('待确认');

    const html13 = renderAt('/unit/13', createElement(FishingGather, { unitId: 13 }));
    expect(html13).toContain('0.4211');
    expect(html13).toContain('href="/tech/906"');
    expect(html13).toContain('href="/tech/65"');
    expect(renderAt('/unit/83', createElement(FishingGather, { unitId: 83 }))).toBe('');
  });

  it('村民 9 项任务基准采集与未知/非法值待确认防御', () => {
    const data = villagerGatherBaseline();
    const expected: Record<string, [number, number]> = {
      wood: [0.39, 10], farm: [0.53, 10], gold: [0.38, 10], stone: [0.36, 10], berries: [0.31, 10],
      hunt: [0.41, 35], sheep: [0.33, 10], fish: [0.43, 10], build: [1, 10],
    };
    expect(data.rows.map((r) => r.key)).toEqual(Object.keys(expected));
    for (const [k, [rate, carry]] of Object.entries(expected)) {
      const row = data.rows.find((r) => r.key === k)!;
      expect([row.workRate, row.carry, row.femaleWorkRate, row.femaleCarry]).toEqual([rate, carry, liveEco.villager.female[k]!.workRate, liveEco.villager.female[k]!.carry]);
    }
    expect([data.femaleSame, formatGatherNumber(0.39), formatGatherNumber(1)]).toEqual([true, '0.39', '1']);

    const bad: VillagerEcoSlice = {
      meta: { patch: '  ', tasks: '' },
      villager: { tasks: { wood: { workRate: Number.NaN, carry: 10 }, relic: { workRate: 0.2, carry: '5' } }, female: { wood: { workRate: 0.39, carry: 10 } } },
    };
    const dBad = villagerGatherBaseline(bad);
    expect([dBad.patch, dBad.femaleSame, dBad.rows[0]?.workRate, dBad.rows[1]?.label, dBad.rows[1]?.carry]).toEqual([null, false, null, '待确认', null]);
    const html83 = renderAt('/unit/83', createElement(VillagerGather, { unitId: 83 }));
    expect(html83).toContain('0.39');
    expect(html83).toContain('href="/production"');
    expect(renderAt('/unit/293', createElement(VillagerGather, { unitId: 293 }))).toBe('');
  });
});

describe('招降机制与准确度 / 弹道学边界', () => {
  it('虔诚/信念资源 178/179 增量、施术者限制、改写检测与抗性缺失不补零', () => {
    const facts = conversionFacts(CORE.techs);
    expect(facts.devotion).toMatchObject({ id: 46, delta: { min: 1, max: 1 } });
    expect(facts.faith).toMatchObject({ id: 45, delta: { min: 4, max: 4 } });
    expect([facts.matchesOfficial, baselineIntervalText(), baselineChanceText(), UPDATE_99311.date]).toEqual([true, '5–9 秒', '40%', '2023-12-11']);
    expect([showsConversion(125), showsConversion(775), showsConversion(1811), showsConversion(38)]).toEqual([true, true, false, false]);

    const file = structuredClone(DAT);
    const dev = Object.values(file.techs).find((t) => t.id === 46)!;
    dev.eco.find((e) => e.res === CONVERT_RESIST_MIN_RES)!.v = 9;
    expect(conversionFacts(CORE.techs, file)).toMatchObject({ matchesOfficial: false, devotion: { delta: { min: 9, max: 1 } } });
    expect(renderAt('/unit/125', createElement(ConversionMechanics, { unitId: 125, units: CORE.unitById, techs: CORE.techs, source: file }))).toContain('当前增量以站内数据为准');
    dev.eco.push({ res: 1, op: 'add', v: 1 });
    expect(resistDelta(dev)).toBeNull();

    const badFaith = structuredClone(DAT);
    const faith = Object.values(badFaith.techs).find((t) => t.id === 45)!;
    faith.eco = faith.eco.map((e) => (e.res === CONVERT_RESIST_MAX_RES ? { ...e, op: 'set' } : e));
    expect(conversionFacts(CORE.techs, badFaith).faith).toBeNull();

    const page125 = renderAt('/unit/125', createElement(ConversionMechanics, { unitId: 125, units: CORE.unitById, techs: CORE.techs }));
    expect(page125).toContain('href="/tech/46"');
    expect(page125).toContain('href="/tech/45"');
    expect(renderAt('/tech/46', createElement(ConversionTechLink))).toContain('href="/unit/125#conversion"');

    const targetHtml = renderAt('/unit/38', createElement(ConversionTarget, { unit: { ...CORE.unitById[38]!, conversionResistance: { chanceMod: 0, minTimeMod: 2 } }, techs: CORE.techs }));
    expect(targetHtml).toContain('部分抗性数据缺失');
    expect(targetHtml).toContain('暂无数据');
    expect(targetHtml).toContain('+2');
  });

  it('全库 248 单位准确度与弹道学 103(64/39) / 138 / 7 精确分流及边界说明', () => {
    expect(CORE.units).toHaveLength(248);
    for (const u of CORE.units) {
      const f = fighterFrom(u, baseStats(u));
      expect(catalogAccuracyFeedsExpectedHit(u)).toBe(fighterCanAttack(f) && f.ranged);
      expect(catalogAccuracyFeedsExpectedHit(u)).toBe(unitHasNormalAttack(u) && u.rng > 1);
    }
    expect([catalogAccuracyFeedsExpectedHit({ rng: 9, atks: [] }), catalogAccuracyAssumesHit({ rng: 9, acc: 0, atks: [] })]).toEqual([false, false]);
    const archer = fighterFrom(CORE.unitById[4]!, baseStats(CORE.unitById[4]!));
    const knight = fighterFrom(CORE.unitById[38]!, baseStats(CORE.unitById[38]!));
    expect([expectedHit(archer, knight), expectedHit(knight, archer)]).toEqual([damagePerHit(archer, knight) * archer.acc, damagePerHit(knight, archer)]);

    const ranged = CORE.units.filter(catalogAccuracyFeedsExpectedHit);
    const applicable = ranged.filter((u) => ballisticsScope(u.id) === 'normal');
    const notApplicable = ranged.filter((u) => ballisticsScope(u.id) === null);
    const melee = CORE.units.filter((u) => unitHasNormalAttack(u) && u.rng <= 1);
    const noNormal = CORE.units.filter((u) => !unitHasNormalAttack(u));
    expect([ranged.length, applicable.length, notApplicable.length, melee.length, noNormal.map((u) => u.id).sort((a, b) => a - b)]).toEqual([
      103, 64, 39, 138, [13, 17, 125, 128, 545, 775, 1105],
    ]);

    expect(visible(renderAt('/', createElement(AccuracyBoundaryNote, { unit: CORE.unitById[4]!, techs: CORE.techs })))).toContain('受弹道学影响');
    expect(visible(renderAt('/', createElement(AccuracyBoundaryNote, { unit: CORE.unitById[1911]!, techs: CORE.techs })))).toContain('目录 0% 不表示打不中，主弹照常命中主目标。');
    expect(renderAt('/', createElement(AccuracyBoundaryNote, { unit: CORE.unitById[331]!, techs: CORE.techs }))).toContain('（打包记录）');
    expect(renderAt('/', createElement(AccuracyBoundaryNote, { unit: CORE.unitById[38]!, techs: CORE.techs }))).toBe('');
    expect(renderAt('/', createElement(AccuracyBoundaryNote, { unit: { ...CORE.unitById[4]!, acc: 101 }, techs: CORE.techs }))).toContain('目录准确度待确认。');
    expect(renderAt('/', createElement(UnitNotes, { u: { ...CORE.unitById[38]!, acc: 85 }, relation: null, techs: CORE.techs }))).toContain('data-accuracy="melee-fallback"');
    expect(renderAt('/', createElement(UnitNotes, { u: CORE.unitById[38]!, relation: null, techs: CORE.techs }))).not.toContain('data-accuracy="melee-fallback"');

    const bFacts = ballisticsBoundary(CORE.techs);
    expect(bFacts).toMatchObject({ found: true, id: 93, rules: 0, eco: 0, preview: '待确认' });
    expect(ballisticsSentence(bFacts)).toBe('弹道学跟踪移动目标，站内未量化。站内效果表没有可量化规则，量化预判待确认。');
    const modDat = structuredClone(DAT) as DatFile;
    Object.values(modDat.techs).find((r) => r.id === 93)!.rules.push({ t: [4], fx: [{ s: 'acc', v: 15 }] });
    expect(ballisticsSentence(ballisticsBoundary(CORE.techs, modDat))).toContain('不换算预判公式');
    const bPage = renderAt('/', createElement(BallisticsBoundaryNote, { techs: CORE.techs }));
    expect(bPage).toContain(CATALOG_DISTINCT);
    expect(bPage).toContain(PK_UNSIMULATED);
    expect(bPage).toContain('href="/duel#duel-model"');
  });
});
