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
import { calculateGeneralGarrison, readGeneralGarrison } from '../../src/domain/garrisonGeneral';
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
  'sicilians-donjon-arbalester-light-cavalry',
  'goths-huskarl-halberdier',
  'koreans-war-wagon-halberdier',
  'koreans-fire-lancer-garrison',
  'jurchens-steppe-siege-field',
  'jurchens-fire-lancer-tower',
  'jurchens-castle-steppe-siege',
  'saxons-mounted-crossbow-field',
  'saxons-retainer-tower',
  'saxons-arbalester-tower',
  'teutons-paladin-skirmisher',
  'teutons-halberdier-handcannon',
  'teutons-elite-knight-skirmisher',
  'teutons-handcannon-tower-heavy-cavalry',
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
  'incas-halberdier-slinger-zero-gold',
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
  'japanese-arbalester-tower',
  'wei-heavy-cavalry-heavy-scorpion',
  'wei-heavy-cavalry-elite-skirmisher',
  'wei-hussar-elite-skirmisher',
  'wei-hussar-xianbei',
  'shu-crossbow-arbalester',
  'wu-ranged-by-opponent',
  'wu-jian-heiguang-frontline',
  'britons-archer-progression',
  'persian-savar-crossbow-bombard',
  'persians-castle-parthian-cav-archer',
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
  'berbers-hussar-genitour-zero-gold',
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
  it('keeps exact 56 civ and 126 route manifest, ordering, taxonomy, weakness and byte budget', () => {
    expect(civFormationContent).toHaveLength(56);
    expect(routes).toHaveLength(126);
    expect(routes.map(([, route]) => route.id)).toEqual(ROUTE_IDS);
    for (const entry of civFormationContent) expect(new Set(entry.routes.map((route) => route.id)).size).toBe(entry.routes.length);
    for (const [, route] of routes) {
      expect(route.weakness.length).toBeGreaterThan(0);
      expect(route.weakness.length).toBeLessThanOrEqual(60);
    }
    expect(routes.filter(([, r]) => !r.units.core.length && r.units.choices?.length)).toHaveLength(8);
    expect(routes.filter(([, r]) => r.units.core.length && r.units.choices?.length)).toHaveLength(12);
    expect(routes.filter(([, r]) => r.buildings?.length || r.techs?.length)).toHaveLength(22);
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

  it('locks #1858 Japanese, Saxons and Shu route skeletons without villager production pollution', async () => {
    const byCiv = new Map(civFormationContent.map((entry) => [entry.civ, entry] as const));
    const japanese = byCiv.get('Japanese')!;
    const saxons = byCiv.get('Saxons')!;
    const shu = byCiv.get('Shu')!;

    expect(japanese.routes.slice(0, 2)).toEqual([
      {
        id: 'japanese-samurai-light-cavalry',
        title: '精锐日本武士＋轻型骑兵＋巨投',
        age: 4,
        units: { core: [560, 546, 331] },
        weakness: '缺轮作使后期食物线偏弱，轻骑封顶且精锐武士与巨投争城堡队列',
      },
      {
        id: 'japanese-halberdier-hca-trebuchet',
        title: '长戟兵＋重装骑射手＋弹射器巨型投石机',
        age: 4,
        units: { core: [359, 474, 331] },
        weakness: '纯野战研究费高达8815，成型速度明显慢于武士＋轻骑',
      },
    ]);
    expect(saxons.routes.slice(0, 2)).toEqual([
      {
        id: 'saxons-mounted-crossbow-field',
        title: '满配重装骑马弩兵／精锐瓦兰吉卫队或劲弩手',
        age: 4,
        units: { core: [], choices: [[2701], [2704], [492]] },
        weakness: '撒克逊无手推炮，缺鼓风炉与骑兵钢甲',
      },
      {
        id: 'saxons-retainer-tower',
        title: '前线箭塔（后期大型箭塔）＋精锐扈从＋巨投',
        age: 4,
        units: { core: [2706, 331] },
        buildings: [235],
        weakness: '前线箭塔投入受石料、安全施工窗口和城堡产能限制',
      },
    ]);
    expect(japanese.routes[2]).toEqual({
      id: 'japanese-arbalester-tower',
      title: '射箭孔大型箭塔＋劲弩手＋轻型骑兵',
      age: 4,
      units: { core: [492, 546] },
      buildings: [235],
      techs: [484],
      weakness: '缺建筑学、加热射击与轮作；轻骑封顶，重骑射不可驻塔，枪兵封侧路时难清攻城器，拆防须另配巨投',
    });
    expect(saxons.routes[2]).toEqual({
      id: 'saxons-arbalester-tower',
      title: '大型箭塔＋劲弩手＋翼骑兵',
      age: 4,
      units: { core: [492, 441] },
      buildings: [235],
      weakness: '无手推炮，缺鼓风炉与骑兵钢甲；枪兵封侧路时翼骑难切入，拆防仍须预留城堡队列出巨投',
    });
    expect(shu.routes).toEqual([
      {
        id: 'shu-crossbow-arbalester',
        title: '已有步弓转劲弩（可配警戒箭塔＋轻型骑兵）',
        age: 4,
        units: { core: [492, 546] },
        buildings: [234],
        techs: [1069],
        weakness: '无现成步弓不强转；最高仅警戒箭塔，缺铸铁、鼓风炉与血统，弩箭匣占城堡科研且不享弓科折扣，轻骑封顶',
      },
    ]);

    const touched = [japanese.routes[2]!, saxons.routes[2]!, shu.routes[0]!];
    const bareNumberWithUnit = /\d\s*(?:食|木|金|名|个|条|箭|村民|劲弩|骑兵|精锐扈从)/u;
    for (const route of touched) {
      expect(route.title.length).toBeGreaterThan(0);
      expect(route.title.length).toBeLessThanOrEqual(60);
      expect(route.weakness.length).toBeGreaterThan(0);
      expect(route.weakness.length).toBeLessThanOrEqual(60);
      expect(route.title).not.toMatch(bareNumberWithUnit);
      expect(route.weakness).not.toMatch(bareNumberWithUnit);
    }
    expect(japanese.routes[2]!.units.core).not.toContain(83);

    const projections = [
      {
        entry: japanese,
        routeId: 'japanese-arbalester-tower',
        core: [492, 546],
        support: [
          { kind: 'building', id: 235, href: '/building/235?civ=Japanese' },
          { kind: 'tech', id: 484, href: '/tech/484?civ=Japanese' },
        ],
      },
      {
        entry: saxons,
        routeId: 'saxons-arbalester-tower',
        core: [492, 441],
        support: [{ kind: 'building', id: 235, href: '/building/235?civ=Saxons' }],
      },
      {
        entry: shu,
        routeId: 'shu-crossbow-arbalester',
        core: [492, 546],
        support: [
          { kind: 'building', id: 234, href: '/building/234?civ=Shu' },
          { kind: 'tech', id: 1069, href: '/tech/1069?civ=Shu' },
        ],
      },
    ] as const;
    for (const item of projections) {
      const route = item.entry.routes.find((candidate) => candidate.id === item.routeId)!;
      const view = (await projectFormationRoutes(item.entry.civ, [route], catalog))[0]!;
      expect(view.unavailable).toBe(false);
      expect(view.coreUnits.map((unit) => unit.id)).toEqual(item.core);
      expect(view.supportEntities.map(({ kind, id, href }) => ({ kind, id, href }))).toEqual(item.support);
      expect(view.duelHref).toBeTruthy();
      expect(view.productionHref).toBeTruthy();

      const duelUrl = new URL(`https://test.local${view.duelHref}`);
      expect(duelUrl.searchParams.get('m')).toBe('mix');
      const decoded = decodeMixedDuel(duelUrl.searchParams);
      expect(decoded.errors).toEqual([]);
      expect(decoded.input.a.civ).toBe(item.entry.civ);
      expect(decoded.input.a.rows.map((row) => Number(row.uid))).toEqual(item.core);
      expect(decoded.input.a.rows.map((row) => Number(row.uid))).not.toContain(83);

      const productionUrl = new URL(`https://test.local${view.productionHref}`);
      const production = decodeProduction(productionUrl.search);
      expect(production.errors).toEqual([]);
      expect(production.config.rows.map((row) => row.unit)).toEqual(item.core);
      expect(production.config.rows.map((row) => row.unit)).not.toContain(83);
      for (const row of production.config.rows) {
        const unit = CORE.unitById[row.unit]!;
        expect(productionBuildings(catalog, production.config, unit)).toContain(row.building);
      }
    }
  });

  it('locks #1857 Sicilians donjon route skeleton, support link and mixed projections', async () => {
    const sicilians = civFormationContent.find((entry) => entry.civ === 'Sicilians')!;
    expect(sicilians.routes).toHaveLength(2);
    expect(sicilians.routes[0]).toEqual({
      id: 'sicilians-serjeant-light-cavalry',
      title: '精锐萨金特卫兵＋前线城楼＋轻骑兵＋巨投',
      age: 4,
      units: { core: [1661, 546, 331] },
      buildings: [1665],
      weakness: '前推衍生高度依赖石源，卫兵驻楼不增箭仅保基础齐射；怕高射程攻城拆楼与远程拉扯，且出巨投与研征招仍须城堡',
    });
    expect(sicilians.routes[1]).toEqual({
      id: 'sicilians-donjon-arbalester-light-cavalry',
      title: '前线城楼＋劲弩手＋轻型骑兵',
      age: 4,
      units: { core: [492, 546] },
      buildings: [1665],
      weakness: '持续前推须有石源，村民久留塔内会损工时；遇长戟严密护炮或墙后巨投时轻骑难直切，且西西里止于轻型骑兵',
    });

    const route = sicilians.routes[1]!;
    expect(route).not.toHaveProperty('techs');
    expect(route).not.toHaveProperty('candidate');
    expect(route.units.core).not.toContain(83);
    expect(route.units.core).not.toContain(1659);
    expect(route.units.core).not.toContain(331);
    expect(route.title.length).toBeLessThanOrEqual(60);
    expect(route.weakness).toHaveLength(49);
    const bareNumberWithUnit = /\d\s*(?:食|木|金|名|个|条|箭|村民|劲弩|骑兵)/u;
    expect(route.title).not.toMatch(bareNumberWithUnit);
    expect(route.weakness).not.toMatch(bareNumberWithUnit);

    const view = (await projectFormationRoutes('Sicilians', [route], catalog))[0]!;
    expect(view.unavailable).toBe(false);
    expect(view.coreUnits.map((unit) => unit.id)).toEqual([492, 546]);
    expect(view.supportEntities.map(({ kind, id, href }) => ({ kind, id, href }))).toEqual([
      { kind: 'building', id: 1665, href: '/building/1665?civ=Sicilians' },
    ]);

    const duelUrl = new URL(`https://test.local${view.duelHref}`);
    expect(duelUrl.searchParams.get('m')).toBe('mix');
    const decoded = decodeMixedDuel(duelUrl.searchParams);
    expect(decoded.errors).toEqual([]);
    expect(decoded.input.a.civ).toBe('Sicilians');
    expect(decoded.input.a.rows.map((row) => Number(row.uid))).toEqual([492, 546]);
    expect(decoded.input.a.rows.map((row) => Number(row.uid))).not.toContain(83);

    const productionUrl = new URL(`https://test.local${view.productionHref}`);
    const production = decodeProduction(productionUrl.search);
    expect(production.errors).toEqual([]);
    expect(production.config.rows).toEqual([
      { unit: 492, building: 87, count: '1' },
      { unit: 546, building: 101, count: '1' },
    ]);
    expect(production.config.rows.map((row) => row.unit)).not.toContain(83);
  });

  it('locks #1858 real garrison thresholds, less-one boundaries, counterexample and cavalry exclusion', () => {
    const calcFromQuery = (buildingId: number, query: string) => {
      const building = CORE.buildingById[buildingId]!;
      const parsed = readGeneralGarrison(new URLSearchParams(query), building);
      expect(parsed.errors).toEqual([]);
      const result = calculateGeneralGarrison({ core: CORE, trees }, building, parsed.config);
      expect(result.errors).toEqual([]);
      return result;
    };
    const japaneseTechs = '484,437,199,200,201,47,608';
    const saxonsTechs = '437,199,200,201,47,608';
    const shuBaseTechs = '437,199,200,201,47,608';
    const cases = [
      ['日本 4 劲弩', 235, `gv=2&civ=Japanese&age=4&gtechs=${japaneseTechs}&army=492:4:e`, 6, 7, 3],
      ['日本 3 劲弩少一人', 235, `gv=2&civ=Japanese&age=4&gtechs=${japaneseTechs}&army=492:3:e`, 5, 7, 3],
      ['日本 5 劲弩上限不增', 235, `gv=2&civ=Japanese&age=4&gtechs=${japaneseTechs}&army=492:5:e`, 6, 7, 3],
      ['日本 5 村民', 235, `gv=2&civ=Japanese&age=4&gtechs=${japaneseTechs}&army=83:5:e`, 6, 7, 3],
      ['日本 4 村民少一人', 235, `gv=2&civ=Japanese&age=4&gtechs=${japaneseTechs}&army=83:4:e`, 5, 7, 3],
      ['撒克逊 4 劲弩', 235, `gv=2&civ=Saxons&age=4&gtechs=${saxonsTechs}&army=492:4:e`, 5, 6, 2],
      ['撒克逊 3 劲弩少一人', 235, `gv=2&civ=Saxons&age=4&gtechs=${saxonsTechs}&army=492:3:e`, 4, 6, 2],
      ['撒克逊 5 劲弩上限不增', 235, `gv=2&civ=Saxons&age=4&gtechs=${saxonsTechs}&army=492:5:e`, 5, 6, 2],
      ['撒克逊 5 精锐扈从', 235, `gv=2&civ=Saxons&age=4&gtechs=${saxonsTechs}&army=2706:5:e`, 4, 6, 2],
      ['撒克逊 4 精锐扈从少一人', 235, `gv=2&civ=Saxons&age=4&gtechs=${saxonsTechs}&army=2706:4:e`, 3, 6, 2],
      ['蜀 3 劲弩含弩箭匣', 234, `gv=2&civ=Shu&age=4&gtechs=1069,${shuBaseTechs}&army=492:3:e`, 5, 5, 1],
      ['蜀 2 劲弩少一人含弩箭匣', 234, `gv=2&civ=Shu&age=4&gtechs=1069,${shuBaseTechs}&army=492:2:e`, 3, 5, 1],
      ['蜀取消弩箭匣 3 劲弩反例', 234, `gv=2&civ=Shu&age=4&gtechs=${shuBaseTechs}&army=492:3:e`, 3, 5, 1],
    ] as const;
    for (const [label, buildingId, query, totalProjectiles, maxProjectiles, baseProjectiles] of cases) {
      const result = calcFromQuery(buildingId, query);
      expect(result, label).toMatchObject({ totalProjectiles, maxProjectiles, baseProjectiles });
      expect(result.rows[0]?.canEnter, label).toBe(true);
    }

    const forbidden = [
      [235, 'Japanese', 546, japaneseTechs],
      [235, 'Japanese', 474, japaneseTechs],
      [235, 'Saxons', 441, saxonsTechs],
      [234, 'Shu', 546, `1069,${shuBaseTechs}`],
    ] as const;
    for (const [buildingId, civ, unitId, techs] of forbidden) {
      const building = CORE.buildingById[buildingId]!;
      const parsed = readGeneralGarrison(new URLSearchParams(`gv=2&civ=${civ}&age=4&gtechs=${techs}&army=${unitId}:1:e`), building);
      expect(parsed.errors).toEqual([]);
      const result = calculateGeneralGarrison({ core: CORE, trees }, building, parsed.config);
      expect(result.rows[0]?.canEnter).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  it('locks #1857 Sicilians donjon mixed garrison thresholds and entry boundaries', () => {
    const calcFromQuery = (query: string) => {
      const building = CORE.buildingById[1665]!;
      const parsed = readGeneralGarrison(new URLSearchParams(query), building);
      expect(parsed.errors).toEqual([]);
      return calculateGeneralGarrison({ core: CORE, trees }, building, parsed.config);
    };
    const techs = '199,200,201,47,608';
    const cases = [
      ['空城楼', 'army=', 3, 12, 3, 0, 0],
      ['10 劲弩', 'army=492:10:e', 11, 12, 3, 8, 50],
      ['6 劲弩＋4 村民', 'army=492:6:e,83:4:e', 11, 12, 3, 8, 48],
      ['5 劲弩＋5 村民', 'army=492:5:e,83:5:e', 10, 12, 3, 7, 47.5],
    ] as const;
    for (const [label, army, totalProjectiles, maxProjectiles, baseProjectiles, extraProjectiles, garrisonPower] of cases) {
      const result = calcFromQuery(`gv=2&civ=Sicilians&age=4&gtechs=${techs}&${army}`);
      expect(result.errors, label).toEqual([]);
      expect(result, label).toMatchObject({ totalProjectiles, maxProjectiles, baseProjectiles, extraProjectiles, garrisonPower });
      for (const row of result.rows) expect(row.canEnter, label).toBe(true);
    }

    const serjeant = calcFromQuery(`gv=2&civ=Sicilians&age=4&gtechs=${techs}&army=1659:10:e`);
    expect(serjeant.errors).toEqual([]);
    expect(serjeant).toMatchObject({ totalProjectiles: 3, maxProjectiles: 12, baseProjectiles: 3, extraProjectiles: 0, garrisonPower: 0 });
    expect(serjeant.rows[0]).toMatchObject({ unitId: 1659, canEnter: true, powerEach: 0, powerTotal: 0 });

    const lightCavalry = calcFromQuery(`gv=2&civ=Sicilians&age=4&gtechs=${techs}&army=546:1:e`);
    expect(lightCavalry.rows[0]?.canEnter).toBe(false);
    expect(lightCavalry.errors.length).toBeGreaterThan(0);
  });

  it('projects and validates all 126 runtime duel and production links', async () => {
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
    expect({ single, mixed }).toEqual({ single: 19, mixed: 107 });
    for (const id of originallyUnlinked) expect(ROUTE_IDS).toContain(id);
  }, 30000);
});
