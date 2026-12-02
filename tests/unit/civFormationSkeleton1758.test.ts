import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import formations from '../../data/content/civ-formations.json';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { CORE } from '../../src/data/core';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { projectFormationRoutes, type CivFormationRoute } from '../../src/domain/civFormations';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { mixedFighterError } from '../../src/domain/mixedFight';
import { decodeProduction, productionBuildings } from '../../src/domain/production';
import { makeSimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

const trees = treesJson as unknown as Trees;
const catalog = { core: CORE, trees };
const simCtx = makeSimContext(CORE.techs, trees);
const ROUTE_IDS = [
  'conquistador-hussar',
  'paladin-skirmisher',
  'handcannon-halberdier',
  'spanish-hmc-hussar',
  'monaspa-towers',
  'georgians-monaspa-field',
  'china-chu-ko-nu',
  'china-fire-lancer-tower',
  'china-arbalest-zero-castle',
  'hindustani-handcannon-hussar',
  'hindustani-camel-ghulam-field',
  'turks-hussar-handcannon',
  'turks-sipahi-cav-archer-field',
  'turks-existing-line-choice',
  'byzantines-cataphract',
  'byzantines-halberdier-handcannon-arbalest',
  'malians-light-cavalry-gbeto',
  'malians-farimba-cav-champ-field',
  'malay-battle-elephant-progression',
  'malay-two-handed-swordsman-sustain',
  'sicilians-serjeant-light-cavalry',
  'goths-huskarl-halberdier',
  'koreans-war-wagon-halberdier',
  'koreans-fire-lancer-garrison',
  'jurchens-steppe-siege-field',
  'jurchens-fire-lancer-tower',
  'saxons-mounted-crossbow-field',
  'saxons-retainer-tower',
  'teutons-paladin-skirmisher',
  'teutons-halberdier-handcannon',
  'teutons-elite-knight-skirmisher',
  'franks-paladin-skirmisher',
  'franks-heavy-mounted-crossbow-light-cav',
  'franks-throwing-axeman-light-cav',
  'vietnamese-light-cav-rattan',
  'vietnamese-elephant-skirmisher',
  'vietnamese-defensive-tower',
  'lithuanians-leitis-skirmisher',
  'lithuanians-winged-hussar-handcannon',
  'poles-obuch-winged-hussar',
  'poles-arbalest-winged-hussar',
  'poles-discount-knights',
  'bulgarians-krepost-konnik',
  'bulgarians-stirrups-cav-hca-siege',
  'bulgarians-bagains-ths-siege',
  'magyars-huszar-hca',
  'bohemians-handcannon-halberdier',
  'aztecs-garland-infantry',
  'aztecs-eagle-skirmisher',
  'incas-kamayuk-skirmisher',
  'incas-champi-candidate',
  'mayans-arbalester-eagle-field',
  'mayans-plumed-archer-halberdier',
  'mapuche-kona-bolas',
  'mapuche-kona-slinger',
  'muisca-temple-guard-slinger',
  'muisca-arbalester-temple-champi',
  'muisca-arbalester-skirmisher',
  'muisca-champi-barracks',
  'tupi-blackwood-halberdier',
  'tupi-champi-slinger',
  'japanese-samurai-light-cavalry',
  'japanese-halberdier-hca-trebuchet',
  'wei-heavy-cavalry-heavy-scorpion',
  'wei-heavy-cavalry-elite-skirmisher',
  'wei-hussar-elite-skirmisher',
  'wei-hussar-xianbei',
  'shu-crossbow-arbalester',
  'wu-ranged-by-opponent',
  'wu-jian-heiguang-frontline',
  'britons-archer-progression',
  'persian-savar-crossbow-bombard',
  'mongols-mangudai-steppe-siege',
  'mongols-hca-zero-castle',
  'huns-paladin-hca',
  'huns-hussar-hca',
  'tatars-keshik-hca-trebuchet',
  'tatars-steppe-hca-zero-castle',
  'khitans-steppe-mounted-trebuchet',
  'khitans-liaodao-rocket-cart',
  'berbers-hussar-camel-archer',
  'berbers-camel-genitour-zero-castle',
  'burgundians-paladin-handcannon-bbc',
  'burgundians-halberdier-handcannon-bbc',
  'cumans-hussar-kipchak',
  'cumans-paladin-skirmisher',
  'khmer-hussar-heavy-scorpion',
  'khmer-elephant-skirmisher',
  'saracens-hussar-mameluke',
  'saracens-hussar-arbalester-zero-castle',
  'bengalis-light-cav-ratha',
  'bengalis-elephant-elephant-archer',
  'burmese-elephant-skirmisher',
  'burmese-champion-skirmisher',
  'dravidians-champion-skirmisher',
  'dravidians-halberdier-elephant-archer',
  'gurjaras-hussar-elephant-archer',
  'gurjaras-camel-chakram',
  'armenians-composite-bowman-infantry',
  'armenians-fereters-champion-skirmisher',
  'celts-halberdier-siege-deathball',
  'celts-woad-raider-skirmisher',
  'ethiopians-arbalester-halberdier-bbc',
  'ethiopians-siege-onager-skirmisher',
  'romans-halberdier-heavy-scorpion',
  'romans-legionary-centurion-push',
  'slavs-boyar-heavy-scorpion',
  'slavs-druzhina-infantry-hussar-siege',
  'italians-genoese-hussar-bbc',
  'italians-pirotechnia-hc-hussar-bbc',
  'portuguese-arbalest-halberdier-bbc',
  'portuguese-cavalier-gunpowder-bbc',
  'vikings-berserk-skirmisher-siege',
  'vikings-bogsveigar-arbalest-pikeman',
  'danes-jomsviking-so-skirmisher',
  'danes-hmc-jomsviking-ram',
  'varangians-jarl-hussar-siege',
  'varangians-gothikon-vg-skirmisher',
];

const routes = civFormationContent.flatMap((entry) => entry.routes.map((route) => [entry.civ, route] as const));
const clone = <T>(value: T): T => structuredClone(value);

describe('Issue 1758 minimal civ formation skeleton', () => {
  it('keeps exact 56 civ and 118 route manifest, ordering, taxonomy, weakness and byte budget', () => {
    expect(civFormationContent).toHaveLength(56);
    expect(routes).toHaveLength(118);
    expect(routes.map(([, route]) => route.id)).toEqual(ROUTE_IDS);
    for (const entry of civFormationContent) expect(new Set(entry.routes.map((route) => route.id)).size).toBe(entry.routes.length);
    for (const [, route] of routes) {
      expect(route.weakness.length).toBeGreaterThan(0);
      expect(route.weakness.length).toBeLessThanOrEqual(60);
    }
    expect(routes.filter(([, r]) => !r.units.core.length && r.units.choices?.length)).toHaveLength(7);
    expect(routes.filter(([, r]) => r.units.core.length && r.units.choices?.length)).toHaveLength(10);
    expect(routes.filter(([, r]) => r.buildings?.length || r.techs?.length)).toHaveLength(8);
    expect(routes.filter(([, r]) => r.candidate === true).map(([, r]) => r.id)).toEqual(['aztecs-eagle-skirmisher', 'incas-champi-candidate']);
    expect(readFileSync('data/content/civ-formations.json').byteLength).toBeLessThanOrEqual(451924);
  });

  it('passes schema and rejects malformed minimal skeleton variants', () => {
    expect(validateDocument('data/content/civ-formations.json', formations).valid).toBe(true);
    const mutate = (fn: (route: CivFormationRoute) => void) => {
      const bad = clone(formations);
      fn(bad[0]!.routes[0]! as CivFormationRoute);
      return validateDocument('data/content/civ-formations.json', bad).valid;
    };
    expect(mutate((route) => Object.assign(route, { extra: 1 }))).toBe(false);
    expect(
      mutate((route) => {
        route.id = 'bad slug';
      }),
    ).toBe(false);
    expect(
      mutate((route) => {
        route.weakness = '';
      }),
    ).toBe(false);
    expect(
      mutate((route) => {
        route.weakness = '长'.repeat(61);
      }),
    ).toBe(false);
    expect(
      mutate((route) => {
        route.units = { core: [] };
      }),
    ).toBe(false);
    expect(
      mutate((route) => {
        route.units = { core: [], choices: [[4]] };
      }),
    ).toBe(false);
    expect(
      mutate((route) => {
        route.age = 1 as never;
      }),
    ).toBe(false);
  });

  it('projects and validates all 118 runtime duel and production links', async () => {
    const forbidden = ['#/construction', '#/team-plan', '#/matchup', '#/maps'];
    const originallyUnlinked = new Set([
      'monaspa-towers',
      'koreans-fire-lancer-garrison',
      'saxons-retainer-tower',
      'vietnamese-elephant-skirmisher',
      'aztecs-eagle-skirmisher',
      'incas-champi-candidate',
      'mapuche-kona-slinger',
      'wei-heavy-cavalry-elite-skirmisher',
      'wei-hussar-elite-skirmisher',
    ]);
    let mixed = 0;
    let single = 0;
    for (const entry of civFormationContent) {
      const views = await projectFormationRoutes(entry.civ, entry.routes, catalog);
      expect(views).toHaveLength(entry.routes.length);
      for (const view of views) {
        expect(view.unavailable).toBe(false);
        expect(view.duelHref).toBeTruthy();
        expect(view.productionHref).toBeTruthy();
        for (const href of [view.duelHref!, view.productionHref!]) expect(forbidden.some((item) => href.includes(item))).toBe(false);
        const duelUrl = new URL(`https://test.local${view.duelHref}`);
        if (duelUrl.searchParams.get('m') === 'mix') {
          mixed++;
          const decoded = decodeMixedDuel(duelUrl.searchParams);
          expect(decoded.errors).toEqual([]);
          expect(resolveMixedSide(simCtx, CORE, decoded.input.a, 'a').errors).toEqual([]);
          expect(resolveMixedSide(simCtx, CORE, decoded.input.b, 'b').errors).toEqual([]);
        } else {
          single++;
          const def: SideSpec = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] };
          for (const key of ['a', 'b'] as const) {
            const side = parseSide(duelUrl.searchParams.get(key), def);
            const resolved = resolve(simCtx, CORE.unitById, side, side.uid);
            expect(isUnavail(resolved)).toBe(false);
            if (!isUnavail(resolved)) expect(mixedFighterError(resolved.F)).toBeNull();
          }
        }
        const productionUrl = new URL(`https://test.local${view.productionHref}`);
        const production = decodeProduction(productionUrl.search);
        expect(production.errors).toEqual([]);
        expect(production.config.civ).toBe(entry.civ);
        expect(production.config.age).toBe(view.route.age);
        expect(production.config.rows.length).toBeGreaterThan(0);
        for (const row of production.config.rows) {
          const unit = CORE.unitById[row.unit]!;
          expect(productionBuildings(catalog, production.config, unit)).toContain(row.building);
        }
        expect(view.duelHref).not.toContain('1260');
        expect(view.productionHref).not.toContain('1260');
      }
    }
    expect({ single, mixed }).toEqual({ single: 19, mixed: 99 });
    for (const id of originallyUnlinked) expect(ROUTE_IDS).toContain(id);
  }, 30000);
});
