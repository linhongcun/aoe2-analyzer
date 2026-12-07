/**
 * Consolidated civAvailability (485 entities + 5 subforms), civRoute casing, CivPicker enterTarget,
 * opening build selection, compare query/facts, and #42/#799 build-sim civ mechanisms (Huns, Spanish,
 * Goths, v0.6/v0.7 civ bonuses & Chinese/Khmer CivModel contract).
 */
import { describe, expect, it } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import unitsRaw from '../../data/game/units.json';
import civContractFixture from '../../data/fixtures/unit/__fixtures__/civContractEquivalence.json';
import currentFinalCivs from '../../data/fixtures/unit/fixtures/final-civs197-v0700.json';
import whitelistV070 from '../../data/fixtures/unit/fixtures/whitelist-v070.json';
import { civs } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import {
  animalFood,
  civNoHouses,
  civSimNotes,
  classifyCivEffect,
  gatherRate,
  noHouseCompare,
  simScope,
  simSupport,
  simulateBuild,
  SOURCE_PENDING_CIVS,
  stripHouses,
  unhandledEffects,
  unknownCivEffects,
  type EcoData,
  type UpgradeData,
} from '../../src/domain/buildSim';
import { chineseModel } from '../../src/domain/chineseEconomy';
import {
  CIV_AVAILABILITY_COLLAPSE_LIMIT,
  classifyCivAvailability,
  resolveCivAvailability,
  sliceCivAvailabilityList,
  type CivAvailabilityState,
} from '../../src/domain/civAvailability';
import { openingBuildIds } from '../../src/domain/civOpening';
import { catalogCivByRouteEn, civEnCasePath } from '../../src/domain/civRoute';
import { resolveCompareQuery, selectCompareCivilization, swapCompareCivilizations } from '../../src/domain/compare';
import { parseCompareFact } from '../../src/domain/compareFactFormat';
import { khmerModel } from '../../src/domain/khmerEconomy';
import { simSupport as simSupportFn, simSupportReasons } from '../../src/domain/simSupport';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { noHouseCompareText, noteParts } from '../../src/features/builds/timelineModel';
import { selectOpeningBuilds } from '../../src/features/civs/openingBuildChoices';
import { COMPARE_LEDE } from '../../src/features/compare/components/Compare';
import { civMatches, enterTarget } from '../../src/shared/ui/CivPicker';

const E = ecoRaw as unknown as EcoData;
const ups = Object.fromEntries((unitsRaw as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const bo = (id: string) => buildOrders.find((b) => b.id === id)!;
const runBuild = (id: string, civ: string, e: EcoData = E, autoHouses = true) => simulateBuild(bo(id), civ, e, ups, { walkTiles: 4, autoHouses });
const without = (civ: string, ...techs: number[]): EcoData => {
  const e = structuredClone(E);
  e.civEco[civ] = e.civEco[civ]!.filter((r) => !techs.includes((r as { tech?: number }).tech as number));
  return e;
};
const noTree = (civ: string): EcoData => {
  const e = structuredClone(E);
  e.civEco[civ] = e.civEco[civ]!.filter((r) => (r as { name?: string }).name !== 'Tech tree');
  return e;
};
const reach = (id: string, civ: string, age: string, e: EcoData = E) => simulateBuild(bo(id), civ, e, ups).ageUps.find((a) => a.age === age)!.reachAt;

describe('civAvailability, civRoute casing, CivPicker enterTarget, opening builds & compare codec (#73 / #480 / #521 / #941 / #974 / #1285 / #1822)', () => {
  it('validates civAvailability 5 states, 12-item collapse, unknown fallback & all 485 real entities + 5 subforms', () => {
    expect([
      classifyCivAvailability(0, 0, 56, 56),
      classifyCivAvailability(56, 56, 0, 56),
      classifyCivAvailability(1, 1, 55, 56),
      classifyCivAvailability(29, 29, 27, 56),
      classifyCivAvailability(28, 28, 28, 56),
      CIV_AVAILABILITY_COLLAPSE_LIMIT,
    ]).toEqual(['empty', 'all', 'unique', 'majority', 'minority', 12]);

    const thirteen = resolveCivAvailability(civs.slice(0, 13).map((c) => c.en), civs).available;
    expect(sliceCivAvailabilityList(thirteen, false)).toMatchObject({ hiddenCount: 1, collapsible: true });
    expect(sliceCivAvailabilityList(thirteen, true)).toMatchObject({ hiddenCount: 0, collapsible: true });
    const mixed = resolveCivAvailability([...civs.slice(0, 55).map((c) => c.en), 'UnknownCiv'], civs);
    expect([mixed.state, mixed.knownAvailableCount, mixed.unknownCount]).toEqual(['majority', 55, 1]);
    expect(resolveCivAvailability(CORE.unitById[77]!.civs, civs, 'Chinese').contextStatus?.available).toBe(true);
    expect(resolveCivAvailability(CORE.unitById[77]!.civs, civs, 'Jurchens').contextStatus?.available).toBe(false);
    expect(resolveCivAvailability(CORE.techById[996]!.civs, civs, 'Jurchens').contextStatus).toBeNull();

    expect([CORE.units.length, CORE.buildings.length, CORE.techs.length]).toEqual([248, 38, 199]);
    for (const entity of [...CORE.units, ...CORE.buildings, ...CORE.techs]) {
      const m = resolveCivAvailability(entity.civs, civs);
      expect([m.unknownCount, m.available.length + m.unavailable.length]).toEqual([0, civs.length]);
    }
    const forms = new Map<number, ReturnType<typeof projectSubformUnit>>();
    for (const owner of CORE.units) if (owner.form && !forms.has(owner.form.id)) forms.set(owner.form.id, projectSubformUnit(owner, owner.form));
    expect(forms.size).toBe(5);
    for (const subform of forms.values()) expect(resolveCivAvailability(subform.civs, civs).state).toBe('unique');
    const states: Record<CivAvailabilityState, number> = { empty: 0, all: 0, unique: 0, majority: 0, minority: 0 };
    for (const u of CORE.units) states[resolveCivAvailability(u.civs, civs).state] += 1;
    expect(states).toEqual({ empty: 0, all: 17, unique: 159, majority: 30, minority: 42 });
  });

  it('enforces civRoute case normalization, CivPicker enterTarget, opening build selection & compare query/facts', () => {
    expect(catalogCivByRouteEn(civs, 'franks')?.en).toBe('Franks');
    expect(catalogCivByRouteEn(civs, 'Tartars')).toBeUndefined();
    expect([civEnCasePath(civs, 'Franks'), civEnCasePath(civs, 'franks'), civEnCasePath(civs, 'FRANKS', '/bonus/team')]).toEqual([
      undefined, '/civ/Franks', '/civ/Franks/bonus/team',
    ]);
    expect(new Set(civs.map((c) => c.en.toLowerCase())).size).toBe(civs.length);

    // CivPicker enterTarget (#73)
    const allOpts = [{ en: '' }, ...civs.map((c) => ({ en: c.en, c }))];
    expect(enterTarget('法兰克', '', allOpts, 0, civs, true)).toBe('Franks');
    expect(enterTarget('zzzz', '', allOpts, 3, civs, true)).toBeUndefined();
    const an = civs.filter((c) => civMatches(c, 'an')).map((c) => ({ en: c.en, c }));
    expect(enterTarget('an', 'an', an, 1, civs, true)).toBe(an[1]!.en);
    expect(enterTarget('', '', allOpts, 0, civs, true)).toBe('');

    // Opening build selection (#480)
    expect(selectOpeningBuilds(civs.find((c) => c.en === 'Tatars')!, buildOrders)).toMatchObject({ kind: 'listed' });
    expect(selectOpeningBuilds(civs.find((c) => c.en === 'Varangians')!, buildOrders)).toMatchObject({ kind: 'generic' });
    for (const c of civs) {
      const res = selectOpeningBuilds(c, buildOrders);
      const listed = buildOrders.filter((b) => b.civs.includes(c.en));
      expect(res.kind, c.en).toBe(listed.length ? 'listed' : 'generic');
      if (!listed.length) expect(res.builds.map((b) => b.id)).toEqual(openingBuildIds(c.op).filter((id) => buildOrders.some((b) => b.id === id)));
    }

    // Compare query, swap & parseCompareFact (#521 / #941 / #1285)
    expect(COMPARE_LEDE.length).toBeGreaterThan(0);
    expect(resolveCompareQuery('?a=Jurchens')).toMatchObject({ a: 'Jurchens', b: 'Armenians', needsReplace: true, autoPicked: true });
    expect(resolveCompareQuery('?b=Chinese')).toMatchObject({ a: 'Armenians', b: 'Chinese', needsReplace: true, autoPicked: true });
    expect(resolveCompareQuery('?a=Unknown')).toMatchObject({ a: 'Franks', b: 'Britons' });
    expect(selectCompareCivilization('?x=1&a=Jurchens', 'b', 'Chinese')).toBe('?x=1&a=Jurchens&b=Chinese');
    expect(swapCompareCivilizations('?a=Franks&b=Britons&x=1')).toBe('?a=Britons&b=Franks&x=1');
    expect(swapCompareCivilizations('?a=Franks&b=Franks')).toBeNull();
    expect(parseCompareFact(civs.find((c) => c.en === 'Sicilians')!.ct)).toMatchObject({ main: '第一次十字军东征', en: 'First Crusade' });
    expect(parseCompareFact('示例科技 (测试效果 -20%)|Sample Tech')).toEqual({ main: '示例科技', en: 'Sample Tech', desc: '测试效果 -20%' });
  });
});

describe('#42 & #799 Build-sim civ mechanics: Huns, Spanish, Goths, v0.6/v0.7 civs & CivModel contract', () => {
  it('models Huns no-house simulation, -100 start wood, horse irrelevant notes & houseText splicing', () => {
    expect([civNoHouses(E, 'Huns'), civNoHouses(E, 'Generic'), simSupportFn('Huns'), simSupportReasons('Huns').length, SOURCE_PENDING_CIVS.Huns]).toEqual([true, false, true, 0, undefined]);
    expect([unhandledEffects(E, 'Huns', buildOrders), unknownCivEffects(E, buildOrders)]).toEqual([[], []]);
    expect(runBuild('scouts-18', 'Huns', E, false).steps[0]!.stock.wood - runBuild('scouts-18', 'Generic', E, false).steps[0]!.stock.wood).toBe(-100);

    for (const b of buildOrders) {
      const h = runBuild(b.id, 'Huns');
      const g = runBuild(b.id, 'Generic');
      expect([h.noHouses, h.housePaidAt.length, h.buildingsDone.filter((x) => x.building === 70).length], b.id).toEqual([true, 0, 0]);
      const tAge = (['', '', 'feudal', 'castle', 'imperial'] as const)[b.target.age]!;
      const cmp = noHouseCompare(h, g, E, 'Huns', tAge)!;
      expect(cmp.earlierSec, b.id).toBeGreaterThan(0);
      expect(cmp.woodNet, b.id).toBe(cmp.housesSaved * 25 - 100);
      for (const s of b.steps) {
        if (s.actions.some((a) => a.type === 'build' && a.building === 70)) expect(s.houseText?.length, b.id).toBeGreaterThan(0);
        for (const f of s.houseText ?? []) expect(s.note).toContain(f);
      }
    }
    const stripped = stripHouses(bo('scouts-18'));
    expect(stripped.steps[0]!.actions).toEqual([{ type: 'gather', task: 'sheep', count: 3 }]);
    expect(noHouseCompareText({ earlierSec: 20.8, startWoodDelta: -100, woodNet: 0 }, '封建')).toBe('比通用：到达封建 早 0:20 · 木材按净值省 0（起始少 100 木）');
    expect(noteParts(bo('scouts-18').steps[0]!.note!, bo('scouts-18').steps[0]!.houseText, true).filter((p) => !p.skip).map((p) => p.text).join('')).toBe('开局 3 个村民：去吃羊；城镇中心立即排村民。');
    expect(civSimNotes(E, 'Huns')).toContain('马的食物未计入');
    expect([reach('scouts-18', 'Huns', 'feudal'), reach('drush-fc', 'Huns', 'castle'), reach('fast-castle-boom', 'Huns', 'castle')]).toEqual([
      expect.closeTo(556.2, 1), expect.closeTo(1055.0, 1), expect.closeTo(946.6, 1),
    ]);
  });

  it('models Spanish +20g tech refund, Goths hunt/loom/militia discounts, v0.6 civ bonuses & 56-civ support', () => {
    const scope = simScope(E, buildOrders);
    for (const r of E.civEco.Spanish!) for (const e of r.effects) expect(['handled', 'irrelevant']).toContain(classifyCivEffect(e, r as { source?: string; tech?: number }, scope).kind);
    expect(runBuild('feudal-drush-18', 'Spanish').steps.at(-1)!.stock.gold - runBuild('feudal-drush-18', 'Generic').steps.at(-1)!.stock.gold).toBe(40);
    expect(runBuild('drush-fc', 'Spanish').ageUps[1]!.clickAt).toBeLessThan(runBuild('drush-fc', 'Generic').ageUps[1]!.clickAt);
    expect(runBuild('maa-archers-18', 'Spanish').steps[8]!.startAt - runBuild('maa-archers-18', 'Generic').steps[8]!.startAt).toBeCloseTo(-36.4, 0);

    // Goths hunt + animalFood + instant Loom (343) + Dark/Feudal militia cost
    const gHunt = gatherRate(E, 'Goths', 'hunt');
    expect([gHunt.carry, gHunt.workRate, gHunt.rate]).toEqual([50, expect.closeTo(0.41, 4), expect.closeTo(0.3939, 4)]);
    expect(animalFood(E, 'Goths', 'boar')).toBeCloseTo(E.animals!.boar!.food * 1.23, 6);
    expect(simulateBuild(bo('drush-fc'), 'Goths', E, ups).steps.find((s) => s.entity?.id === '74')!.cost).toMatchObject({ food: 42.5, gold: 17 });
    expect(simulateBuild(bo('feudal-drush-18'), 'Goths', E, ups).steps.find((s) => s.entity?.id === '74')!.cost).toMatchObject({ food: 40, gold: 16 });
    const loomProbe = { ...bo('scouts-18'), id: 'goths-loom', target: { age: 2 as const, vils: 3 }, steps: [{ vils: 3, actions: [{ type: 'gather' as const, task: 'sheep' as const, count: 3 }, { type: 'research' as const, tech: 22 }], note: 'loom' }] };
    expect(simulateBuild(loomProbe, 'Goths', without('Goths', 343), ups, { walkTiles: 4 }).steps[0]!.doneAt! - simulateBuild(loomProbe, 'Goths', E, ups, { walkTiles: 4 }).steps[0]!.doneAt!).toBeCloseTo(24, 1);

    // Representative v0.6 civ bonuses (Persians, Aztecs, Malay, Italians, Muisca, Burgundians, Vietnamese, Cumans, Danes, Incas)
    const st = (c: string) => runBuild('drush-fc', c).steps[0]!.stock;
    expect([st('Persians').food - st('Generic').food, st('Aztecs').gold - st('Generic').gold, st('Dravidians').wood - st('Generic').wood]).toEqual([50, 50, 200]);
    expect(reach('feudal-drush-18', 'Malay', 'feudal')).toBeLessThan(reach('feudal-drush-18', 'Malay', 'feudal', without('Malay', 634)));
    expect(reach('feudal-drush-18', 'Italians', 'feudal')).toBeLessThan(reach('feudal-drush-18', 'Italians', 'feudal', noTree('Italians')));
    expect(reach('fast-castle-boom', 'Danes', 'feudal')).toBeLessThan(reach('fast-castle-boom', 'Danes', 'feudal', without('Danes', 1494)));
    expect([reach('drush-fc', 'Incas', 'feudal'), reach('drush-fc', 'Incas', 'castle')]).toEqual([expect.closeTo(781.4, 1), expect.closeTo(1070.1, 1)]);
    const persF = runBuild('fast-castle-boom', 'Persians').ageUps.find((a) => a.age === 'feudal')!;
    expect(Math.abs(persF.reachAt - persF.clickAt - 130 / 1.05)).toBeLessThanOrEqual(0.11);

    // All 56 civs supported + unknown effect fail-closed + archived fixture parity (#799 & v0.70.0)
    expect(Object.keys(E.civEco)).toHaveLength(56);
    for (const c of Object.keys(E.civEco)) expect(simSupport(E, c, buildOrders), c).toEqual({ supported: true, reasons: [] });
    const badEco = structuredClone(E);
    badEco.civEco.Danes!.push({ source: 'bonus', tech: -1, name: 'probe', age: 1, requires: [], effects: [{ kind: 'res', res: 9999, op: 'add', v: 1 }] } as never);
    expect(unhandledEffects(badEco, 'Danes').length).toBeGreaterThan(0);

    expect([chineseModel.civ, khmerModel.civ, Object.keys(whitelistV070).length, currentFinalCivs.datBuild]).toEqual(['Chinese', 'Khmer', 19, 188329]);
    const exp799 = civContractFixture as Record<string, Record<string, unknown>>;
    for (const c of ['Chinese', 'Khmer'] as const) for (const b of buildOrders) expect(simulateBuild(b, c, ECO, ups), `${c}/${b.id}`).toEqual(exp799[c]![b.id]);
    const exp70 = currentFinalCivs.scenarios as Record<string, unknown>;
    for (const c of ['Poles', 'Romans']) {
      for (const id of ['archers-19', 'drush-fc', 'fast-castle-boom', 'feudal-drush-18', 'maa-archers-18', 'scouts-18']) {
        const tl = simulateBuild(bo(id), c, E, ups);
        expect({ steps: tl.steps.map((s) => ({ doneAt: s.doneAt, stock: s.stock })), ageUps: tl.ageUps.map((a) => ({ age: a.age, clickAt: a.clickAt, reachAt: a.reachAt })) }, `${c}/${id}`).toEqual(exp70[`${c}/${id}`]);
      }
    }
  });
});
