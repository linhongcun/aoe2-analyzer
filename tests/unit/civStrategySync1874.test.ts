import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute } from '../../src/domain/civFormations';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { mixedFighterError } from '../../src/domain/mixedFight';
import { decodeProduction, productionBuildings } from '../../src/domain/production';
import { makeSimContext, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

const trees = treesJson as unknown as Trees;
const catalog = { core: CORE, trees };
const simCtx = makeSimContext(CORE.techs, trees);
const byCiv = new Map(civFormationContent.map((entry) => [entry.civ, entry] as const));

const TARGET_CIV_ORDER: ReadonlyArray<readonly [string, readonly string[], readonly string[]]> = [
  [
    'Incas',
    ['incas-kamayuk-skirmisher', 'incas-halberdier-slinger-zero-gold', 'incas-champi-candidate'],
    ['incas-kamayuk-skirmisher', 'incas-champi-candidate'],
  ],
  ['Bengalis', ['bengalis-light-cav-ratha', 'bengalis-elephant-elephant-archer'], ['bengalis-light-cav-ratha', 'bengalis-elephant-elephant-archer']],
  ['Persians', ['persian-savar-crossbow-bombard', 'persians-castle-parthian-cav-archer'], ['persian-savar-crossbow-bombard']],
  [
    'Jurchens',
    ['jurchens-steppe-siege-field', 'jurchens-fire-lancer-tower', 'jurchens-castle-steppe-siege'],
    ['jurchens-steppe-siege-field', 'jurchens-fire-lancer-tower'],
  ],
  [
    'Berbers',
    ['berbers-hussar-camel-archer', 'berbers-camel-genitour-zero-castle', 'berbers-hussar-genitour-zero-gold'],
    ['berbers-hussar-camel-archer', 'berbers-camel-genitour-zero-castle'],
  ],
  ['Georgians', ['monaspa-towers', 'georgians-monaspa-field'], ['monaspa-towers', 'georgians-monaspa-field']],
  ['Varangians', ['varangians-jarl-hussar-siege', 'varangians-gothikon-vg-skirmisher'], ['varangians-jarl-hussar-siege', 'varangians-gothikon-vg-skirmisher']],
];

const EXPECTED_TOUCHED_ROUTES: ReadonlyArray<readonly [string, CivFormationRoute]> = [
  [
    'Incas',
    {
      id: 'incas-halberdier-slinger-zero-gold',
      title: '折价长戟兵＋零金安第斯投石手',
      age: 4,
      units: { core: [359, 185] },
      techs: [516, 517],
      weakness: '须先补城堡研安第斯弹弓与织物盾；遇精锐掷矛海须切掷矛或蔷琵，遇重骑与重投靠前排长戟顶住',
    },
  ],
  [
    'Bengalis',
    {
      id: 'bengalis-light-cav-ratha',
      title: '零粮精锐战车（近远双态）＋轻型骑兵',
      age: 4,
      units: { core: [546, 1761] },
      techs: [833],
      weakness: '遇常规无折扣精锐掷矛可切近战态反制，遇高折扣或帝王掷矛仍须轻骑清场；无骑士火枪炮冲车，缺扳指帕提亚钢甲',
    },
  ],
  [
    'Bengalis',
    {
      id: 'bengalis-elephant-elephant-archer',
      title: '大乘双象：精锐象兵＋精锐骑象射手',
      age: 4,
      units: { core: [1134, 875] },
      techs: [833, 834],
      weakness: '双象双金耗费极高且大乘腾出的军力槽仍须付费训练，经济受扰或缺城堡点派与大乘时难成型',
    },
  ],
  [
    'Persians',
    {
      id: 'persians-castle-parthian-cav-archer',
      title: '提前帕提亚骑射手（帝王转萨瓦尔＋免金弩）',
      age: 3,
      units: { core: [39] },
      techs: [436],
      weakness: '缺护腕忌拖至帝王死磕骑射，遇成群城堡掷矛须补骑士或轻骑清场，帝王及时转萨瓦尔与免金弩',
    },
  ],
  [
    'Jurchens',
    {
      id: 'jurchens-castle-steppe-siege',
      title: '城堡草原枪兵＋提前攻城技师火箭推车／弩炮',
      age: 3,
      units: { core: [1370], choices: [[1904], [279]] },
      techs: [377],
      weakness: '草原枪依赖窄口与巡逻叠兵且无骑士系，严禁开阔地遭长枪包抄或吃重投溅射，双金线须控金流',
    },
  ],
  [
    'Berbers',
    {
      id: 'berbers-hussar-genitour-zero-gold',
      title: '零城堡断金：折价翼骑兵＋精锐标枪骑兵',
      age: 4,
      units: { core: [441, 1012] },
      weakness: '怕贴身最小射程死区卡位、重步海与缺硬攻城手段，遇波斯免金弩配翼骑须分兵拉扯；断金指补兵阶段',
    },
  ],
  [
    'Georgians',
    {
      id: 'georgians-monaspa-field',
      title: '野战莫纳斯帕／阿兹瑙里全骑乘骑射变体',
      age: 4,
      units: { core: [], choices: [[1805], [441, 474]] },
      buildings: [1806],
      techs: [924],
      weakness: '骑射缺扳指与射手锁甲，等军事人口正拼不占优，须靠阿兹瑙里满人口规模优势；莫纳斯帕忌孤军撞硬阵',
    },
  ],
  [
    'Varangians',
    {
      id: 'varangians-jarl-hussar-siege',
      title: '精锐首领＋高血翼骑兵（混合图可接养鱼场供金）',
      age: 4,
      units: { core: [2709, 441] },
      buildings: [199],
      weakness: '无冠军劲弩火枪炮重投游侠与钻井采金；混合图靠养鱼场配圣物供金须另计续建伐木工，黄金容错极薄',
    },
  ],
];

const FORBIDDEN_UNIT_IDS = new Set([1260, 1738, 1740, 13]);

function routeOf(civ: string, id: string): CivFormationRoute {
  const route = byCiv.get(civ)?.routes.find((candidate) => candidate.id === id);
  expect(route, `${civ}/${id}`).toBeTruthy();
  return route!;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

describe('Issue 1874 seven-civ strategy sync', () => {
  it('locks exact schemas, lengths and zero-digit copy for all 8 added or revised routes', () => {
    expect(EXPECTED_TOUCHED_ROUTES).toHaveLength(8);
    for (const [civ, expected] of EXPECTED_TOUCHED_ROUTES) {
      const actual = routeOf(civ, expected.id);
      expect(actual, `${civ}/${expected.id}`).toEqual(expected);
      expect(actual.title.length, `${expected.id} title`).toBeGreaterThanOrEqual(1);
      expect(actual.title.length, `${expected.id} title`).toBeLessThanOrEqual(60);
      expect(actual.weakness.length, `${expected.id} weakness`).toBeGreaterThanOrEqual(1);
      expect(actual.weakness.length, `${expected.id} weakness`).toBeLessThanOrEqual(60);
      expect(actual.title, `${expected.id} title digits`).not.toMatch(/\d/);
      expect(actual.weakness, `${expected.id} weakness digits`).not.toMatch(/\d/);
    }
  });

  it('preserves all 13 legacy route IDs in relative order and places all 4 new IDs accurately', () => {
    let totalRoutes = 0;
    let totalLegacy = 0;
    for (const [civ, expectedIds, legacyIds] of TARGET_CIV_ORDER) {
      const actualIds = byCiv.get(civ)!.routes.map((route) => route.id);
      expect(actualIds, civ).toEqual(expectedIds);
      const retainedLegacy = actualIds.filter((id) => legacyIds.includes(id));
      expect(retainedLegacy, `${civ} legacy order`).toEqual(legacyIds);
      totalRoutes += actualIds.length;
      totalLegacy += legacyIds.length;
    }
    expect(totalRoutes).toBe(17);
    expect(totalLegacy).toBe(13);
    expect(routeOf('Incas', 'incas-champi-candidate').candidate).toBe(true);
  });

  it('projects all 17 routes across the 7 civs with valid duel, production, supports and early castle unlocks', async () => {
    const def: SideSpec = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] };
    let projectedCount = 0;

    for (const [civ] of TARGET_CIV_ORDER) {
      const entry = byCiv.get(civ)!;
      const views = await projectFormationRoutes(civ, entry.routes, catalog);
      expect(views).toHaveLength(entry.routes.length);

      for (const view of views) {
        projectedCount++;
        const { route } = view;
        expect(view.unavailable, `${civ}/${route.id}`).toBe(false);
        expect(view.duelHref, `${civ}/${route.id}`).toBeTruthy();
        expect(view.productionHref, `${civ}/${route.id}`).toBeTruthy();

        const declaredUnits = [...route.units.core, ...(route.units.choices ?? []).flat()];
        for (const uid of declaredUnits) expect(FORBIDDEN_UNIT_IDS.has(uid), `${route.id} unit ${uid}`).toBe(false);

        const expectedSupports = [
          ...(route.buildings ?? []).map((id) => ({ kind: 'building' as const, id, href: `/building/${id}?civ=${civ}` })),
          ...(route.techs ?? []).map((id) => ({ kind: 'tech' as const, id, href: `/tech/${id}?civ=${civ}` })),
        ];
        expect(view.supportEntities.map(({ kind, id, href }) => ({ kind, id, href }))).toEqual(expectedSupports);
        for (const entity of view.supportEntities) expect(entity.unavailable).toBe(false);

        const duelUrl = new URL(`https://test.local${view.duelHref}`);
        if (duelUrl.searchParams.get('m') === 'mix') {
          const decoded = decodeMixedDuel(duelUrl.searchParams);
          expect(decoded.errors, `${route.id} mixed decode`).toEqual([]);
          expect(decoded.input.a.civ).toBe(civ);
          expect(Number(decoded.input.a.age)).toBe(route.age);
          expect(resolveMixedSide(simCtx, CORE, decoded.input.a, 'a').errors).toEqual([]);
          expect(resolveMixedSide(simCtx, CORE, decoded.input.b, 'b').errors).toEqual([]);
          for (const row of decoded.input.a.rows) expect(FORBIDDEN_UNIT_IDS.has(Number(row.uid))).toBe(false);
          if (route.id === 'jurchens-castle-steppe-siege') {
            expect(decoded.input.a.age).toBe('3');
            expect(decoded.input.a.rows.map((row) => Number(row.uid))).toEqual([1370, 1904]);
            expect(decoded.input.a.techs).toContain('377');
          }
        } else {
          const sideA = parseSide(duelUrl.searchParams.get('a'), def);
          const sideB = parseSide(duelUrl.searchParams.get('b'), def);
          expect(sideA.civ).toBe(civ);
          expect(sideA.age).toBe(route.age);
          expect(FORBIDDEN_UNIT_IDS.has(sideA.uid)).toBe(false);
          for (const side of [sideA, sideB]) {
            const resolved = resolve(simCtx, CORE.unitById, side, side.uid);
            expect(isUnavail(resolved), `${route.id} single resolve`).toBe(false);
            if (!isUnavail(resolved)) {
              expect(mixedFighterError(resolved.F)).toBeNull();
              if (side === sideA && route.id === 'persians-castle-parthian-cav-archer') {
                expect(resolved.age).toBe(3);
                expect(resolved.sel.has(436)).toBe(true);
                expect(resolved.S.hp).toBe(70);
                expect([resolved.S.ma, resolved.S.pa]).toEqual([3, 4]);
              }
            }
          }
        }

        const productionUrl = new URL(`https://test.local${view.productionHref}`);
        const production = decodeProduction(productionUrl.search);
        expect(production.errors, `${route.id} prod decode`).toEqual([]);
        expect(production.config.civ).toBe(civ);
        expect(production.config.age).toBe(route.age);
        expect(production.config.rows.length).toBeGreaterThan(0);
        for (const row of production.config.rows) {
          expect(FORBIDDEN_UNIT_IDS.has(row.unit)).toBe(false);
          const unit = CORE.unitById[row.unit]!;
          expect(productionBuildings(catalog, production.config, unit)).toContain(row.building);
        }
      }
    }
    expect(projectedCount).toBe(17);

    for (const unitId of [1904, 279] as const) {
      const unit = CORE.unitById[unitId]!;
      const selected = presetUpTo(simTechs(simCtx, unit, 'Jurchens'), 3, 'Jurchens');
      expect(selected.has(377), `Jurchens castle ${unitId}`).toBe(true);
      expect(simulate(simCtx, unit, 'Jurchens', 3, selected, new Set()).rng).toBe(8);
    }
  });

  it('keeps the remaining untouched routes across all civs byte-for-byte unchanged', () => {
    const touchedIds = new Set([...EXPECTED_TOUCHED_ROUTES.map(([, route]) => route.id), 'sicilians-serjeant-light-cavalry']);
    const untouched = civFormationContent.map((entry) => ({
      ...entry,
      routes: entry.routes.filter((route) => !touchedIds.has(route.id)),
    }));
    const preservedSevenCivUntouched = [
      'incas-kamayuk-skirmisher',
      'incas-champi-candidate',
      'persian-savar-crossbow-bombard',
      'jurchens-steppe-siege-field',
      'jurchens-fire-lancer-tower',
      'berbers-hussar-camel-archer',
      'berbers-camel-genitour-zero-castle',
      'monaspa-towers',
      'varangians-gothikon-vg-skirmisher',
      'sicilians-donjon-arbalester-light-cavalry',
    ];
    const untouchedIds = new Set(untouched.flatMap((entry) => entry.routes.map((route) => route.id)));
    for (const id of preservedSevenCivUntouched) expect(untouchedIds.has(id), id).toBe(true);
    expect(untouchedIds.size).toBe(117);

    const hash = createHash('sha256')
      .update(JSON.stringify(canonical(untouched)))
      .digest('hex');
    expect(hash).toBe('9ee070cadb20e6d909128318568059f0cb74d8ca7550e991e4f825e9d0dfbfb8');
  });
});
