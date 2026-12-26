import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import formations from '../../data/content/civ-formations.json';
import treesJson from '../../data/game/trees.json';
import { validateDocument, formationSkeletonProblems } from '../../scripts/content-schema.mjs';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { civs } from '../../src/data';
import { civFormationContent, civFormationPlaybooks } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { litTreeIds } from '../../src/domain/availabilityAge';
import { formationLineup, type CivFormationRoute } from '../../src/domain/civFormations';
import { FUN_FORMATION_CIVS } from '../../src/domain/civFormationLegacyRedirect';
import type { Trees } from '../../src/domain/types';

const trees = treesJson as unknown as Trees;
const allRoutes = civFormationContent.flatMap((entry) => entry.routes.map((route) => [entry.civ, route] as const));
const playbookIds = new Set(civFormationPlaybooks.map((item) => item.id));
const FORBIDDEN_TEAM_TERMS = ['异教', '信念', '贸易', '商路', '队友', '团战', '同盟', '盟友', '团队', '2v2', '3v3', '4v4'] as const;
const VALID_GOLD_TIERS = new Set(['low', 'balanced', 'high']);

describe('Civ formations data integrity & schema invariants (all 56 civs)', () => {
  it('covers all 56 civs with unique slugs, valid schema, fail-closed mutations & byte budget', () => {
    expect(civFormationContent).toHaveLength(civs.length);
    expect(civFormationContent).toHaveLength(56);
    expect(new Set(civFormationContent.map((entry) => entry.civ))).toEqual(new Set(civs.map((c) => c.en)));
    expect(allRoutes.length).toBeGreaterThanOrEqual(300);

    const globalIds = new Set<string>();
    for (const [civ, route] of allRoutes) {
      expect(globalIds.has(route.id), `duplicate route id ${route.id}`).toBe(false);
      globalIds.add(route.id);
      expect(route.title.trim().length, `${civ}/${route.id} title`).toBeGreaterThan(0);
      expect(route.weakness.length > 0 && route.weakness.length <= 60, `${civ}/${route.id} weakness length`).toBe(true);
      expect([2, 3, 4], `${civ}/${route.id} age`).toContain(route.age);
    }

    expect(
      readFileSync('data/content/civ-formations.json').byteLength + readFileSync('data/content/civ-formation-playbooks.json').byteLength,
    ).toBeLessThanOrEqual(451924);

    expect(validateDocument('data/content/civ-formations.json', formations).valid).toBe(true);
    const mutatesInvalid = (mutate: (route: CivFormationRoute) => void) => {
      const bad = structuredClone(formations);
      mutate(bad[0]!.routes[0]! as CivFormationRoute);
      return validateDocument('data/content/civ-formations.json', bad).valid;
    };
    expect([
      mutatesInvalid((r) => Object.assign(r, { extra: 1 })),
      mutatesInvalid((r) => {
        r.id = 'bad slug';
      }),
      mutatesInvalid((r) => {
        r.weakness = '';
      }),
      mutatesInvalid((r) => {
        r.weakness = '长'.repeat(61);
      }),
      mutatesInvalid((r) => {
        r.units = { core: [] };
      }),
      mutatesInvalid((r) => {
        r.units = { core: [], choices: [[4]] };
      }),
      mutatesInvalid((r) => {
        r.age = 1 as never;
      }),
      mutatesInvalid((r) => {
        r.priorTechs = [];
      }),
    ]).toEqual([false, false, false, false, false, false, false, false]);

    const serialized = JSON.stringify(civFormationContent);
    expect(FORBIDDEN_TEAM_TERMS.filter((term) => serialized.includes(term))).toEqual([]);
  });

  it('verifies every unit, building, tech, priorTech and playbook reference across all 56 civs', () => {
    for (const entry of civFormationContent) {
      const litUnits = litTreeIds(trees, entry.civ, 'u');
      const litTechs = litTreeIds(trees, entry.civ, 't');

      for (const route of entry.routes) {
        const defaultLineup = formationLineup(route);
        expect(defaultLineup.length, `${entry.civ}/${route.id} default lineup`).toBeGreaterThan(0);

        const routeUnitIds = new Set([...route.units.core, ...(route.units.choices?.flat() ?? [])]);
        for (const uid of routeUnitIds) {
          const unit = CORE.unitById[uid];
          expect(unit, `${entry.civ}/${route.id} unit ${uid} in CORE`).toBeDefined();
          expect(litUnits.has(uid) || unit?.civs.includes(entry.civ), `${entry.civ}/${route.id} unit ${uid} available`).toBe(true);
        }

        if (route.units.choices) {
          expect(route.units.choices.length, `${entry.civ}/${route.id} choices >= 2`).toBeGreaterThanOrEqual(2);
          for (const group of route.units.choices) {
            expect(group.length, `${entry.civ}/${route.id} non-empty choice group`).toBeGreaterThan(0);
            expect(new Set(group).size, `${entry.civ}/${route.id} choice dedup`).toBe(group.length);
          }
          expect(formationLineup(route), `${entry.civ}/${route.id} default uses choice[0]`).toEqual([
            ...new Set([...route.units.core, ...route.units.choices[0]!]),
          ]);
        }

        for (const bid of route.buildings ?? []) {
          const building = CORE.buildingById[bid];
          expect(building, `${entry.civ}/${route.id} building ${bid} in CORE`).toBeDefined();
          expect(building?.civs.includes(entry.civ), `${entry.civ}/${route.id} building ${bid} available`).toBe(true);
        }

        for (const tid of route.techs ?? []) {
          const tech = CORE.techById[tid];
          expect(tech, `${entry.civ}/${route.id} tech ${tid} in CORE`).toBeDefined();
          expect(litTechs.has(tid) || tech?.civs.includes(entry.civ), `${entry.civ}/${route.id} tech ${tid} available`).toBe(true);
        }

        for (const tid of route.priorTechs ?? []) {
          expect(
            Boolean(CORE.techById[tid] || ARMY_RESEARCH.nodes[String(tid)]),
            `${entry.civ}/${route.id} priorTech ${tid} in CORE or ARMY_RESEARCH`,
          ).toBe(true);
        }

        if (route.playbook) {
          expect(playbookIds.has(route.playbook), `${entry.civ}/${route.id} playbook ${route.playbook}`).toBe(true);
        }

        if (route.batchRoleOverrides) {
          for (const uidText of Object.keys(route.batchRoleOverrides)) {
            expect(routeUnitIds.has(Number(uidText)), `${entry.civ}/${route.id} override unit ${uidText}`).toBe(true);
          }
        }
      }
    }
  });

  it('enforces tri-age availability, imperial gold tiers/gaps, candidate locks & civ-specific exclusions', () => {
    expect(allRoutes.filter(([, r]) => r.candidate === true).map(([, r]) => r.id)).toEqual([
      'aztecs-eagle-skirmisher',
      'incas-champi-candidate',
    ]);

    for (const entry of civFormationContent) {
      const formalImperial = entry.routes.filter((r) => r.age === 4 && r.candidate !== true && r.style !== 'fun');
      expect(formalImperial.length, `${entry.civ} has formal imperial route`).toBeGreaterThan(0);
      expect(
        entry.routes.some((r) => r.age === 2 && r.candidate !== true),
        `${entry.civ} has formal feudal route`,
      ).toBe(true);
      expect(
        entry.routes.some((r) => r.age === 3 && r.candidate !== true),
        `${entry.civ} has formal castle route`,
      ).toBe(true);

      const mappedTiers = new Set<string>();
      for (const route of formalImperial) {
        if (route.goldTier) {
          expect(VALID_GOLD_TIERS.has(route.goldTier), `${entry.civ}/${route.id} goldTier`).toBe(true);
          mappedTiers.add(route.goldTier);
        }
        if (route.choiceGoldTiers) {
          expect(route.units.choices?.length, `${entry.civ}/${route.id} choiceGoldTiers matches choices`).toBe(route.choiceGoldTiers.length);
          for (const tier of route.choiceGoldTiers) {
            expect(VALID_GOLD_TIERS.has(tier), `${entry.civ}/${route.id} choiceGoldTier`).toBe(true);
            mappedTiers.add(tier);
          }
        }
      }
      expect(mappedTiers.size, `${entry.civ} imperial tiers mapped`).toBeGreaterThanOrEqual(2);

      for (const [tier, gap] of Object.entries(entry.goldTierGaps ?? {})) {
        expect(VALID_GOLD_TIERS.has(tier), `${entry.civ} gap tier ${tier}`).toBe(true);
        expect(mappedTiers.has(tier), `${entry.civ} gap ${tier} does not overlap mapped tier`).toBe(false);
        expect(gap?.reason.trim().length, `${entry.civ} gap ${tier} reason`).toBeGreaterThan(0);
      }
    }

    // Turks lack Pikeman (358), Halberdier (359) and Elite Skirmisher (6)
    const turks = civFormationContent.find((entry) => entry.civ === 'Turks')!;
    const turksUnits = new Set(turks.routes.flatMap((r) => [...r.units.core, ...(r.units.choices?.flat() ?? [])]));
    for (const forbidden of [358, 359, 6]) expect(turksUnits.has(forbidden)).toBe(false);
    expect(turks.goldTierGaps?.low?.kind).toBe('natural-gap');

    // Gurjaras lack Spearman line -> natural-gap on low tier
    const gurjaras = civFormationContent.find((entry) => entry.civ === 'Gurjaras')!;
    expect(gurjaras.goldTierGaps?.low?.kind).toBe('natural-gap');
    expect(gurjaras.routes.every((r) => r.candidate !== true)).toBe(true);
  });

  it('rejects invalid choice/costTech guidance metadata and bare entity IDs without false positives', () => {
    const baseInput = {
      formations: structuredClone(formations),
      civs,
      units: CORE.units,
      buildings: CORE.buildings,
      techs: CORE.techs,
      trees,
      playbooks: civFormationPlaybooks,
      armyResearch: ARMY_RESEARCH,
    };
    expect(formationSkeletonProblems(baseInput)).toEqual([]);

    const checkMutate = (civEn: string, routeId: string, mutate: (route: CivFormationRoute) => void) => {
      const cloned = structuredClone(formations);
      const route = cloned.find((e) => e.civ === civEn)!.routes.find((r) => r.id === routeId)! as CivFormationRoute;
      mutate(route);
      return formationSkeletonProblems({ ...baseInput, formations: cloned });
    };

    expect(checkMutate('Franks', 'franks-paladin-skirmisher', (r) => { r.choiceWeaknesses = ['仅一项']; }).some((p) => p.message.includes('choice-weakness-length'))).toBe(true);
    expect(checkMutate('Franks', 'franks-paladin-skirmisher', (r) => { r.choiceWeaknesses![0] = '与默认不同'; }).some((p) => p.message.includes('choice-weakness-default'))).toBe(true);
    expect(checkMutate('Franks', 'franks-paladin-skirmisher', (r) => { r.choiceWhens![0] = '与默认不同'; }).some((p) => p.message.includes('choice-when-default'))).toBe(true);
    expect(checkMutate('Franks', 'franks-paladin-skirmisher', (r) => { r.choiceWeaknesses![1] = '   '; }).some((p) => p.message.includes('blank-guidance-text'))).toBe(true);
    expect(checkMutate('Franks', 'franks-throwing-axeman-light-cav', (r) => { r.choiceWeaknesses = ['a', 'b']; }).some((p) => p.message.includes('choice-weakness-length'))).toBe(true);
    expect(checkMutate('Persians', 'persians-halberdier-crossbow-zero-gold', (r) => { r.costTechGuidance!.techId = 514; }).some((p) => p.message.includes('invalid-cost-tech-guidance-tech'))).toBe(true);
    expect(checkMutate('Magyars', 'magyars-huszar-trash-zero-gold', (r) => { r.costTechGuidance!.states.pop(); }).some((p) => p.message.includes('cost-tech-guidance-length'))).toBe(true);
    expect(checkMutate('Persians', 'persians-halberdier-crossbow-zero-gold', (r) => { r.costTechGuidance!.states[0]!.weaknessOff = '不一致'; }).some((p) => p.message.includes('cost-tech-guidance-default'))).toBe(true);

    for (const bad of ['须先研 514；免金仅指训练 0 金', '研究488后免金', '单位 531 耗金', '先看科技 #514']) {
      expect(checkMutate('Franks', 'franks-paladin-skirmisher', (r) => { r.weakness = bad; r.choiceWeaknesses![0] = bad; }).some((p) => p.message.includes('bare-entity-id')), bad).toBe(true);
    }
    for (const ok of ['先花300食300金研究', '研究费高达8815，成型慢', '每名50 木、0 金']) {
      expect(checkMutate('Franks', 'franks-paladin-skirmisher', (r) => { r.weakness = ok; r.choiceWeaknesses![0] = ok; }).some((p) => p.message.includes('bare-entity-id')), ok).toBe(false);
    }
  });

  it('issue 2635: enforces 10 fun routes, exact FUN_FORMATION_CIVS match, strict Ajv negatives & semantic garrison checks', () => {
    const funEntries = civFormationContent.flatMap((e) => e.routes.filter((r) => r.style === 'fun').map((r) => [e.civ, r] as const));
    expect(funEntries).toHaveLength(10);
    expect(new Set(funEntries.map(([c]) => c))).toEqual(new Set(FUN_FORMATION_CIVS));

    const baseInput = {
      formations: structuredClone(formations),
      civs,
      units: CORE.units,
      buildings: CORE.buildings,
      techs: CORE.techs,
      trees,
      playbooks: civFormationPlaybooks,
      armyResearch: ARMY_RESEARCH,
    };
    expect(validateDocument('data/content/civ-formations.json', baseInput.formations).valid).toBe(true);
    expect(formationSkeletonProblems(baseInput)).toEqual([]);

    const schemaMut = (civEn: string, routeId: string, mutate: (r: Record<string, unknown>) => void) => {
      const cloned = structuredClone(formations) as unknown as Array<{ civ: string; routes: Array<Record<string, unknown>> }>;
      const target = cloned.find((e) => e.civ === civEn)!.routes.find((r) => r.id === routeId)!;
      mutate(target);
      return validateDocument('data/content/civ-formations.json', cloned);
    };
    expect(schemaMut('Koreans', 'koreans-fun-fire-lancer-keep', (r) => { r.age = 3; }).valid).toBe(false);
    expect(schemaMut('Koreans', 'koreans-fun-fire-lancer-keep', (r) => { r.goldTier = 'balanced'; }).valid).toBe(false);
    expect(schemaMut('Koreans', 'koreans-fun-fire-lancer-keep', (r) => { r.candidate = true; }).valid).toBe(false);
    expect(schemaMut('Koreans', 'koreans-fun-fire-lancer-keep', (r) => { delete r.funCategory; }).valid).toBe(false);
    expect(schemaMut('Bohemians', 'bohemians-fun-hussite-fortress', (r) => { r.duelBuildings = []; }).valid).toBe(false);
    expect(schemaMut('Koreans', 'koreans-fun-fire-lancer-keep', (r) => {
      (r.duelBuildings as Array<Record<string, unknown>>)[0]!.pos = 'mid';
    }).valid).toBe(false);
    expect(schemaMut('Koreans', 'koreans-fun-fire-lancer-keep', (r) => {
      ((r.duelBuildings as Array<Record<string, unknown>>)[0]!.garrison as Array<Record<string, unknown>>)[0]!.entry = 'enter';
    }).valid).toBe(false);
    expect(schemaMut('Franks', 'franks-paladin-skirmisher', (r) => { r.sameTopicRouteId = 'franks-feudal-scouts'; }).valid).toBe(false);

    const semMut = (civEn: string, routeId: string, mutate: (r: Record<string, unknown>) => void) => {
      const cloned = structuredClone(formations) as unknown as Array<{ civ: string; routes: Array<Record<string, unknown>> }>;
      const target = cloned.find((e) => e.civ === civEn)!.routes.find((r) => r.id === routeId)!;
      mutate(target);
      return formationSkeletonProblems({ ...baseInput, formations: cloned });
    };
    // 普通驻军 83 误填 deposit 必须由语义校验拦下
    expect(semMut('Malians', 'malians-fun-tigui-tc-push', (r) => {
      ((r.duelBuildings as Array<Record<string, unknown>>)[0]!.garrison as Array<Record<string, unknown>>)[0]!.entry = 'deposit';
    }).some((p) => p.message.includes('fun-garrison-invalid'))).toBe(true);
    // 圣物 285 缺 deposit 必须被拦下
    expect(semMut('Georgians', 'georgians-fun-church-svan-monaspa', (r) => {
      delete ((r.duelBuildings as Array<Record<string, unknown>>)[0]!.garrison as Array<Record<string, unknown>>)[0]!.entry;
    }).some((p) => p.message.includes('fun-garrison-invalid'))).toBe(true);
    // 圣物 285 放在非强化教堂必须被拦下
    expect(semMut('Koreans', 'koreans-fun-fire-lancer-keep', (r) => {
      ((r.duelBuildings as Array<Record<string, unknown>>)[0]!.garrison as Array<Record<string, unknown>>)[0] = { uid: 285, qty: 1, entry: 'deposit' };
    }).some((p) => p.message.includes('fun-garrison-invalid'))).toBe(true);
    // 保加利亚驻军 1255 非规范主 ID 必须被拦下
    expect(semMut('Bulgarians', 'bulgarians-fun-krepost-konnik', (r) => {
      ((r.duelBuildings as Array<Record<string, unknown>>)[0]!.garrison as Array<Record<string, unknown>>)[0]!.uid = 1255;
    }).some((p) => p.message.includes('fun-garrison-invalid'))).toBe(true);
  });
});
