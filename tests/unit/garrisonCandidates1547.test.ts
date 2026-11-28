/**
 * Issue 1547: 驻军预览与驻军回血候选集全站 35/35 去重、西西里封建 1660 边界、
 * 保加利亚 1251/西西里 1665 权限合并、库曼 1260 排除、单位详情规范映射与严格旧 URL 拦截。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { CUMAN_MERCENARY_KIPCHAK_ID, ELITE_KIPCHAK_ID } from '../../src/domain/gameIds';
import {
  calculateGeneralGarrison,
  getFreeGarrisonTechs,
  getGarrisonBuildingAge,
  getGarrisonBuildings,
  getGarrisonCandidates,
  getGarrisonTechs,
  readGeneralGarrison,
  type GeneralGarrisonConfig,
  type GeneralGarrisonContext,
} from '../../src/domain/garrisonGeneral';
import {
  availableHealingTechs,
  calculateGarrisonHealing,
  DEFAULT_HEALING_CONFIG,
  freeHealingTechs,
  getHealingCandidates,
  readHealingConfig,
  type HealingConfig,
} from '../../src/domain/garrisonHealing';
import { canonicalGarrisonUnitId, unitGarrisonSummary } from '../../src/features/units/garrisonSummary';

let ctx: GeneralGarrisonContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

const gCfg = (civ: string, age = 4, techs: number[] = [], rows: GeneralGarrisonConfig['rows'] = []): GeneralGarrisonConfig => ({
  civ,
  age,
  techs,
  rows,
});

const hCfg = (overrides: Partial<HealingConfig>): HealingConfig => ({
  ...DEFAULT_HEALING_CONFIG,
  ...overrides,
});

function assertNoDuplicateCandidates(list: ReturnType<typeof getGarrisonCandidates>, label: string) {
  const byZh = new Map<string, number[]>();
  const byLabel = new Map<string, number[]>();
  for (const item of list) {
    expect(item.id, `${label} leaked Cuman mercenary 1260`).not.toBe(CUMAN_MERCENARY_KIPCHAK_ID);
    const zhIds = byZh.get(item.zh) ?? [];
    zhIds.push(item.id);
    byZh.set(item.zh, zhIds);
    const full = `${item.zh} · ${item.category}`;
    const labelIds = byLabel.get(full) ?? [];
    labelIds.push(item.id);
    byLabel.set(full, labelIds);
  }
  const dupZh = [...byZh.entries()].filter(([, ids]) => ids.length > 1);
  const dupLabel = [...byLabel.entries()].filter(([, ids]) => ids.length > 1);
  expect(dupZh, `${label} duplicate zh: ${JSON.stringify(dupZh)}`).toEqual([]);
  expect(dupLabel, `${label} duplicate label: ${JSON.stringify(dupLabel)}`).toEqual([]);
}

describe('Issue 1547: 驻军候选去重、双建筑权限合并、库曼 1260 排除与单位详情规范映射', () => {
  it('1. 全站 56 文明 x 20 宿主 x 4 时代 x {空科技, 全可用手动科技} 零重名且不含 1260，瞿折罗磨坊 68 精确 10 项去重牲畜', () => {
    expect(CUMAN_MERCENARY_KIPCHAK_ID).toBe(1260);
    expect(ELITE_KIPCHAK_ID).toBe(1233);
    expect(civs).toHaveLength(56);
    const hosts = getGarrisonBuildings(ctx);
    expect(hosts).toHaveLength(20);

    let checked = 0;
    for (const civ of civs.map((c) => c.en)) {
      for (const b of hosts) {
        if (!b.civs.includes(civ)) continue;
        const minAge = getGarrisonBuildingAge(b, civ, ctx.trees);
        for (let age = minAge; age <= 4; age++) {
          checked++;
          const base = gCfg(civ, age, []);
          const allKept = getGarrisonTechs(ctx, b, base).map((t) => t.id);
          const free0 = new Set(getFreeGarrisonTechs(ctx, b, base));
          const manual0 = allKept.filter((id) => !free0.has(id));
          const free1 = new Set(getFreeGarrisonTechs(ctx, b, gCfg(civ, age, manual0)));
          const manualGarrison = manual0.filter((id) => !free1.has(id));

          const baseHeal = hCfg({ buildingId: b.id, civ, age, techs: [] });
          const allHeal = availableHealingTechs(ctx, baseHeal).map((t) => t.id);
          const freeHeal = new Set(freeHealingTechs(ctx, baseHeal));
          const manualHeal = allHeal.filter((id) => !freeHeal.has(id));

          assertNoDuplicateCandidates(getGarrisonCandidates(ctx, b, base), `garrison ${civ}/${b.id}/a${age}/empty`);
          if (manualGarrison.length) {
            assertNoDuplicateCandidates(getGarrisonCandidates(ctx, b, gCfg(civ, age, manualGarrison)), `garrison ${civ}/${b.id}/a${age}/all`);
          }
          assertNoDuplicateCandidates(getHealingCandidates(ctx, baseHeal), `healing ${civ}/${b.id}/a${age}/empty`);
          if (manualHeal.length) {
            assertNoDuplicateCandidates(
              getHealingCandidates(ctx, hCfg({ buildingId: b.id, civ, age, techs: manualHeal })),
              `healing ${civ}/${b.id}/a${age}/all`,
            );
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(2200);

    // 瞿折罗磨坊 68：精确 10 项去重牲畜（保留最小代表 ID 305/705/2083，剔除 6 个皮肤重复 ID）
    const mill = ctx.core.buildingById[68]!;
    const expectedHerdables = [305, 594, 705, 833, 1060, 1142, 1243, 1245, 2083, 2590];
    const droppedHerdables = [1596, 1598, 1600, 1963, 2085, 2087];
    const millCands = getGarrisonCandidates(ctx, mill, gCfg('Gurjaras', 1));
    const millHealCands = getHealingCandidates(ctx, hCfg({ buildingId: 68, civ: 'Gurjaras', age: 1, techs: [] }));
    expect(millCands.map((c) => c.id)).toEqual(expectedHerdables);
    expect(millHealCands.map((c) => c.id)).toEqual(expectedHerdables);
    for (const dropped of droppedHerdables) {
      expect(millCands.some((c) => c.id === dropped)).toBe(false);
    }
  }, 30_000);

  it('2. 5 国权限矩阵与西西里封建 age=2 边界精确无误', () => {
    const barracks = ctx.core.buildingById[12]!;
    const tower = ctx.core.buildingById[79]!;
    const castle = ctx.core.buildingById[82]!;
    const stable = ctx.core.buildingById[101]!;
    const tc = ctx.core.buildingById[109]!;
    const krepost = ctx.core.buildingById[1251]!;
    const donjon = ctx.core.buildingById[1665]!;

    // 匈奴：马厩 101 未勾 483 不含答刺罕、勾选 483 仅列 755/757(canCreate)；城堡 82 未勾 483 仅列 755/757(enter+created)
    const hunStableNo = getGarrisonCandidates(ctx, stable, gCfg('Huns', 4, []));
    for (const id of [755, 757, 886, 887]) expect(hunStableNo.find((c) => c.id === id)).toBeUndefined();
    const hunStableYes = getGarrisonCandidates(ctx, stable, gCfg('Huns', 4, [483]));
    expect(hunStableYes.find((c) => c.id === 755)).toMatchObject({ canEnter: false, canCreate: true });
    expect(hunStableYes.find((c) => c.id === 757)).toMatchObject({ canEnter: false, canCreate: true });
    for (const id of [886, 887]) expect(hunStableYes.find((c) => c.id === id)).toBeUndefined();
    const hunCastle = getGarrisonCandidates(ctx, castle, gCfg('Huns', 4, []));
    expect(hunCastle.find((c) => c.id === 755)).toMatchObject({ canEnter: true, canCreate: true });
    expect(hunCastle.find((c) => c.id === 757)).toMatchObject({ canEnter: true, canCreate: true });
    for (const id of [886, 887]) expect(hunCastle.find((c) => c.id === id)).toBeUndefined();
    const hunStableHeal = calculateGarrisonHealing(
      ctx,
      hCfg({ buildingId: 101, civ: 'Huns', age: 4, unitId: 757, entry: 'created', techs: [483], currentHp: '50', targetHp: '150' }),
    );
    expect(hunStableHeal.errors).toEqual([]);
    expect(hunStableHeal.status).toBe('valid');

    // 哥特：兵营 12 未勾 16 不含近卫军、勾选 16 仅列 41/555(canCreate)；城堡 82 / TC 109 / 瞭望箭塔 79 仅列 41/555
    const gothBarracksNo = getGarrisonCandidates(ctx, barracks, gCfg('Goths', 4, []));
    for (const id of [41, 555, 759, 761]) expect(gothBarracksNo.find((c) => c.id === id)).toBeUndefined();
    const gothBarracksYes = getGarrisonCandidates(ctx, barracks, gCfg('Goths', 4, [16]));
    expect(gothBarracksYes.find((c) => c.id === 41)).toMatchObject({ canEnter: false, canCreate: true });
    expect(gothBarracksYes.find((c) => c.id === 555)).toMatchObject({ canEnter: false, canCreate: true });
    for (const id of [759, 761]) expect(gothBarracksYes.find((c) => c.id === id)).toBeUndefined();
    for (const [b, expectCreate] of [
      [castle, true],
      [tc, false],
      [tower, false],
    ] as const) {
      const list = getGarrisonCandidates(ctx, b, gCfg('Goths', 4, []));
      expect(
        list.find((c) => c.id === 41),
        `Goths/${b.id}/41`,
      ).toMatchObject({ canEnter: true, canCreate: expectCreate });
      expect(
        list.find((c) => c.id === 555),
        `Goths/${b.id}/555`,
      ).toMatchObject({ canEnter: true, canCreate: expectCreate });
      for (const id of [759, 761])
        expect(
          list.find((c) => c.id === id),
          `Goths/${b.id}/${id}`,
        ).toBeUndefined();
    }

    // 保加利亚：营垒 1251 与城堡 82 均仅列 1225/1227 且同时具备 canEnter + canCreate
    for (const b of [krepost, castle]) {
      const list = getGarrisonCandidates(ctx, b, gCfg('Bulgarians', 4, []));
      expect(
        list.find((c) => c.id === 1225),
        `Bulgarians/${b.id}/1225`,
      ).toMatchObject({ canEnter: true, canCreate: true });
      expect(
        list.find((c) => c.id === 1227),
        `Bulgarians/${b.id}/1227`,
      ).toMatchObject({ canEnter: true, canCreate: true });
      for (const id of [1254, 1255])
        expect(
          list.find((c) => c.id === id),
          `Bulgarians/${b.id}/${id}`,
        ).toBeUndefined();
      for (const uid of [1225, 1227]) {
        for (const entry of ['enter', 'created'] as const) {
          expect(calculateGeneralGarrison(ctx, b, gCfg('Bulgarians', 4, [], [{ unitId: uid, count: '1', entry }])).errors).toEqual([]);
        }
      }
    }

    // 西西里：城楼 1665 封建 age=2 仅列 93 与 1660(均 enter+created，无 1658/1786)；城堡/帝王合并至 1658/1659/93/358/359
    const donjonFeudal = getGarrisonCandidates(ctx, donjon, gCfg('Sicilians', 2, []));
    expect(donjonFeudal.find((c) => c.id === 93)).toMatchObject({ canEnter: true, canCreate: true });
    expect(donjonFeudal.find((c) => c.id === 1660)).toMatchObject({ canEnter: true, canCreate: true });
    for (const id of [1658, 1786, 358, 1787]) expect(donjonFeudal.find((c) => c.id === id)).toBeUndefined();
    for (const entry of ['enter', 'created'] as const) {
      expect(calculateGeneralGarrison(ctx, donjon, gCfg('Sicilians', 2, [], [{ unitId: 1660, count: '1', entry }])).errors).toEqual([]);
      const feudalHeal = calculateGarrisonHealing(
        ctx,
        hCfg({ buildingId: 1665, civ: 'Sicilians', age: 2, unitId: 1660, entry, techs: [], currentHp: '20', targetHp: '50' }),
      );
      expect(feudalHeal.errors).toEqual([]);
      expect(feudalHeal.status).toBe('valid');
      expect(feudalHeal.maxHp).toBe(50);
    }

    const tcFeudal = getGarrisonCandidates(ctx, tc, gCfg('Sicilians', 2, []));
    expect(tcFeudal.find((c) => c.id === 1660)).toMatchObject({ canEnter: true, canCreate: false });
    expect(tcFeudal.find((c) => c.id === 1658)).toBeUndefined();

    const donjonCastle = getGarrisonCandidates(ctx, donjon, gCfg('Sicilians', 3, []));
    for (const id of [93, 358, 1658]) expect(donjonCastle.find((c) => c.id === id)).toMatchObject({ canEnter: true, canCreate: true });
    for (const id of [1786, 1787, 1660]) expect(donjonCastle.find((c) => c.id === id)).toBeUndefined();

    const donjonImp = getGarrisonCandidates(ctx, donjon, gCfg('Sicilians', 4, []));
    for (const id of [93, 358, 359, 1658, 1659]) {
      expect(
        donjonImp.find((c) => c.id === id),
        `Donjon/a4/${id}`,
      ).toMatchObject({ canEnter: true, canCreate: true });
      expect(calculateGeneralGarrison(ctx, donjon, gCfg('Sicilians', 4, [], [{ unitId: id, count: '1', entry: 'created' }])).errors).toEqual([]);
    }
    for (const id of [1786, 1787, 1788, 1660, 1661]) expect(donjonImp.find((c) => c.id === id)).toBeUndefined();

    const sicCastle = getGarrisonCandidates(ctx, castle, gCfg('Sicilians', 4, []));
    for (const id of [93, 358, 359]) expect(sicCastle.find((c) => c.id === id)).toMatchObject({ canEnter: true, canCreate: false });
    for (const id of [1658, 1659]) expect(sicCastle.find((c) => c.id === id)).toMatchObject({ canEnter: true, canCreate: true });
    for (const id of [1786, 1787, 1788, 1660, 1661]) expect(sicCastle.find((c) => c.id === id)).toBeUndefined();

    const sicTc = getGarrisonCandidates(ctx, tc, gCfg('Sicilians', 4, []));
    for (const id of [93, 358, 359, 1658, 1659]) expect(sicTc.find((c) => c.id === id)).toMatchObject({ canEnter: true, canCreate: false });
    for (const id of [1786, 1787, 1788, 1660, 1661]) expect(sicTc.find((c) => c.id === id)).toBeUndefined();

    // 库曼：城堡 82 仅列 1233(enter+created)，排除 1260
    const cumanCastle = getGarrisonCandidates(ctx, castle, gCfg('Cumans', 4, []));
    expect(cumanCastle.find((c) => c.id === ELITE_KIPCHAK_ID)).toMatchObject({ canEnter: true, canCreate: true });
    expect(cumanCastle.find((c) => c.id === CUMAN_MERCENARY_KIPCHAK_ID)).toBeUndefined();
    expect(getGarrisonTechs(ctx, castle, gCfg('Cumans', 4, [])).some((t) => t.id === 690)).toBe(false);
  });

  it('3. 12 个次要/雇佣兵单位详情页 unitGarrisonSummary 零待核实退化且生成规范外链 100% 闭环', () => {
    // 直接核对 canonicalGarrisonUnitId 时代边界
    expect(canonicalGarrisonUnitId(ctx, 1660, 'Sicilians', 2)).toBe(1660);
    expect(canonicalGarrisonUnitId(ctx, 1660, 'Sicilians', 3)).toBe(1658);
    expect(canonicalGarrisonUnitId(ctx, 1660, 'Sicilians', 4)).toBe(1658);
    expect(canonicalGarrisonUnitId(ctx, 1260, 'Cumans', 4)).toBe(1233);
    expect(canonicalGarrisonUnitId(ctx, 887, 'Huns', 4)).toBe(757);
    expect(canonicalGarrisonUnitId(ctx, 759, 'Goths', 3)).toBe(41);
    expect(canonicalGarrisonUnitId(ctx, 1254, 'Bulgarians', 3)).toBe(1225);

    const cases: readonly (readonly [unitId: number, civ: string, expectedCanonicalAtImp: number])[] = [
      [886, 'Huns', 755],
      [887, 'Huns', 757],
      [759, 'Goths', 41],
      [761, 'Goths', 555],
      [1254, 'Bulgarians', 1225],
      [1255, 'Bulgarians', 1227],
      [1786, 'Sicilians', 93],
      [1787, 'Sicilians', 358],
      [1788, 'Sicilians', 359],
      [1660, 'Sicilians', 1658],
      [1661, 'Sicilians', 1659],
      [1260, 'Cumans', 1233],
    ];

    for (const [unitId, civ, expectedImp] of cases) {
      const summary = unitGarrisonSummary(ctx, unitId, civ);
      expect(summary.kind, `${civ}/${unitId}`).toBe('hosts');
      expect(summary.rows.length, `${civ}/${unitId}`).toBeGreaterThan(0);
      for (const row of summary.rows) {
        expect(row.age, `${civ}/${unitId}@${row.building.id}`).not.toBeNull();
        expect(row.config, `${civ}/${unitId}@${row.building.id}`).not.toBeNull();
        expect(row.result, `${civ}/${unitId}@${row.building.id}`).not.toBeNull();
        expect(row.href, `${civ}/${unitId}@${row.building.id}`).not.toBeNull();
        expect(row.result!.errors, `${civ}/${unitId}@${row.building.id}`).toEqual([]);

        const params = new URLSearchParams(row.href!.split('?')[1]);
        const decoded = readGeneralGarrison(params, row.building);
        expect(decoded, `${civ}/${unitId}@${row.building.id} decode`).toEqual({ config: row.config, errors: [] });
        expect(calculateGeneralGarrison(ctx, row.building, decoded.config), `${civ}/${unitId}@${row.building.id} recalc`).toEqual(row.result);

        const expectedRowId = unitId === 1660 && row.age === 2 ? 1660 : expectedImp;
        expect(row.config!.rows[0]!.unitId, `${civ}/${unitId}@${row.building.id}/a${row.age}`).toBe(expectedRowId);
      }
    }

    // 专项核对西西里 1660：封建 TC/城楼留 1660，城堡时代城堡映为 1658
    const serjeantRows = unitGarrisonSummary(ctx, 1660, 'Sicilians').rows;
    const byBld = new Map(serjeantRows.map((r) => [r.building.id, r]));
    expect(byBld.get(109)?.age).toBe(2);
    expect(byBld.get(109)?.config?.rows[0]?.unitId).toBe(1660);
    expect(byBld.get(1665)?.age).toBe(2);
    expect(byBld.get(1665)?.config?.rows[0]?.unitId).toBe(1660);
    expect(byBld.get(82)?.age).toBe(3);
    expect(byBld.get(82)?.config?.rows[0]?.unitId).toBe(1658);

    // 专项核对库曼 1260：城堡映为 1233，不可训练文明仍返回 unavailable
    const cumanRows = unitGarrisonSummary(ctx, 1260, 'Cumans').rows;
    expect(cumanRows.find((r) => r.building.id === 82)?.config?.rows[0]?.unitId).toBe(1233);
    expect(unitGarrisonSummary(ctx, 1260, 'Franks')).toEqual({ kind: 'unavailable', rows: [] });
  });

  it('4. 严格 URL 契约：旧次要 ID / 1260 / 非代表牲畜链接走既有不可用报错锁定态，零静默改写', () => {
    const garrisonLegacyCases: readonly (readonly [bid: number, query: string, rawUnitId: number])[] = [
      [101, 'tab=garrison&gv=2&civ=Huns&age=4&gtechs=483&army=887:1:c', 887],
      [12, 'tab=garrison&gv=2&civ=Goths&age=4&gtechs=16&army=761:1:c', 761],
      [1251, 'tab=garrison&gv=2&civ=Bulgarians&age=4&gtechs=&army=1254:1:c', 1254],
      [1665, 'tab=garrison&gv=2&civ=Sicilians&age=3&gtechs=&army=1660:1:e', 1660],
      [1665, 'tab=garrison&gv=2&civ=Sicilians&age=4&gtechs=&army=1661:1:e', 1661],
      [82, 'tab=garrison&gv=2&civ=Cumans&age=4&gtechs=&army=1260:1:c', 1260],
      [68, 'tab=garrison&gv=2&civ=Gurjaras&age=1&gtechs=&army=1596:1:e', 1596],
    ];
    for (const [bid, query, rawUnitId] of garrisonLegacyCases) {
      const b = ctx.core.buildingById[bid]!;
      const parsed = readGeneralGarrison(new URLSearchParams(query), b);
      expect(parsed.errors, query).toEqual([]);
      // 严禁静默改写单位 ID
      expect(parsed.config.rows[0]?.unitId, query).toBe(rawUnitId);
      const calc = calculateGeneralGarrison(ctx, b, parsed.config);
      expect(calc.errors.length, query).toBeGreaterThan(0);
    }

    const healingLegacyCases: readonly (readonly [query: string, rawUnitId: number])[] = [
      ['hv=1&b=101&civ=Huns&age=4&u=887&entry=created&techs=483&current=50&target=150', 887],
      ['hv=1&b=12&civ=Goths&age=4&u=761&entry=created&techs=16&current=20&target=70', 761],
      ['hv=1&b=1665&civ=Sicilians&age=3&u=1660&entry=created&techs=&current=20&target=75', 1660],
      ['hv=1&b=82&civ=Cumans&age=4&u=1260&entry=enter&techs=&current=10&target=45', 1260],
      ['hv=1&b=68&civ=Gurjaras&age=1&u=1596&entry=enter&techs=&current=5&target=14', 1596],
    ];
    for (const [query, rawUnitId] of healingLegacyCases) {
      const parsed = readHealingConfig(new URLSearchParams(query), ctx, query);
      // 严禁静默改写单位 ID，同时锁定报错
      expect(parsed.config.unitId, query).toBe(rawUnitId);
      expect(parsed.errors.length, query).toBeGreaterThan(0);
      const calc = calculateGarrisonHealing(ctx, parsed.config);
      expect(calc.status, query).toBe('ineligible');
    }
  });
});
