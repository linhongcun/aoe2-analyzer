import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { GARRISON_BUILDINGS, GARRISON_DATA, calculateGarrison, garrisonFreeTechs, garrisonTechs, type GarrisonContext } from '../../src/domain/garrison';
import {
  calculateGeneralGarrison,
  explainGeneralGarrison,
  GENERAL_GARRISON_DATA,
  getFreeGarrisonTechs,
  getGarrisonBuildingAge,
  getGarrisonBuildings,
  getGarrisonTechs,
  partitionGarrisonTechs,
  type GeneralGarrisonContext,
} from '../../src/domain/garrisonGeneral';
import { GARRISON_COVERAGE, GARRISON_GENERAL_ONLY_MODES, GARRISON_MODE_COVERAGE } from '../../src/domain/garrisonCoverage';
import { FEMALE_VILLAGER_ID, VILLAGER_UNIT_ID } from '../../src/domain/gameIds';

let ctx: GarrisonContext & GeneralGarrisonContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

describe('驻军覆盖契约（issue 905）', () => {
  it('legacy 覆盖范围来自实际常量，而不是另写一份', () => {
    expect(GARRISON_COVERAGE.legacyArrowBuildings).toEqual([...GARRISON_BUILDINGS].sort((a, b) => a - b));
    expect([...GARRISON_COVERAGE.legacyVillagerIds]).toEqual([VILLAGER_UNIT_ID, FEMALE_VILLAGER_ID]);
    expect(Object.keys(GARRISON_DATA.units).sort()).toEqual(['109', '234', '235', '293', '79', '83']);
  });

  it('全部 legacy 建筑都必须出现在通用 host 与通用建筑表', () => {
    const hosts = new Set(getGarrisonBuildings(ctx).map((b) => b.id));
    expect(GARRISON_COVERAGE.overlapBuildings).toEqual([...GARRISON_COVERAGE.legacyArrowBuildings]);
    for (const id of GARRISON_COVERAGE.legacyArrowBuildings) {
      expect(GENERAL_GARRISON_DATA.buildings[String(id)], `general building ${id}`).toBeDefined();
      expect(hosts.has(id), `garrison host ${id}`).toBe(true);
    }
    expect([...GARRISON_GENERAL_ONLY_MODES]).toEqual(['cannon', 'shelter', 'economic']);
    expect(Object.keys(GARRISON_MODE_COVERAGE).sort()).toEqual(['arrows', 'cannon', 'economic', 'shelter']);
  });

  it('tech 47 的 attack/firepower 精确目标被锁定', () => {
    const tech = GARRISON_DATA.techs['47']!;
    expect(
      tech.effects
        .filter((e) => e.stat === 'attack')
        .map((e) => e.unit)
        .sort((a, z) => a - z),
    ).toEqual([79, 109, 234, 235]);
    expect(
      tech.effects
        .filter((e) => e.stat === 'firepower')
        .map((e) => e.unit)
        .sort((a, z) => a - z),
    ).toEqual([83, 293]);
  });

  it('免费科技来源允许不同，且不是一个文明的孤例', () => {
    const b = ctx.core.buildingById[109]!;
    const differing = b.civs.filter((civ) => {
      const legacy = garrisonFreeTechs(ctx, b, { civ, age: 4, techs: [], villagers: '0' });
      const general = getFreeGarrisonTechs(ctx, b, { civ, age: 4, techs: [], rows: [] });
      return JSON.stringify([...legacy].sort((a, z) => a - z)) !== JSON.stringify([...general].sort((a, z) => a - z));
    });
    expect(garrisonFreeTechs(ctx, b, { civ: 'Franks', age: 4, techs: [], villagers: '0' })).toEqual([]);
    expect([...getFreeGarrisonTechs(ctx, b, { civ: 'Franks', age: 4, techs: [], rows: [] })].sort((a, z) => a - z)).toEqual([12, 13, 14]);
    expect(differing.length).toBeGreaterThan(1);
    expect(GARRISON_COVERAGE.freeTechSources).toEqual({ legacy: 'garrison.json', general: 'garrison_techs.json' });
  });

  it('四座重叠建筑的村民容量与箭数仍与通用模型一致', () => {
    for (const id of GARRISON_COVERAGE.overlapBuildings) {
      const b = ctx.core.buildingById[id];
      expect(b, `building ${id}`).toBeDefined();
      const civ = 'Britons';
      const age = 4;
      const techs = garrisonTechs(ctx, b!, civ, age).map((t) => t.id);
      const legacy = calculateGarrison(ctx, b!, { civ, age, techs, villagers: '5' });
      expect(legacy.errors, `legacy ${id}`).toEqual([]);
      const general = calculateGeneralGarrison(ctx, b!, { civ, age, techs, rows: [{ unitId: 83, count: '5', entry: 'enter' }] });
      expect(general.errors, `general ${id}`).toEqual([]);
      expect(general.capacity, `capacity ${id}`).toBe(legacy.capacity);
      expect(general.totalProjectiles, `arrows ${id}`).toBe(legacy.totalArrows);
      expect(general.maxProjectiles, `max ${id}`).toBe(legacy.maxArrows);
      const legacyIds = garrisonTechs(ctx, b!, civ, age)
        .map((t) => t.id)
        .sort((a, z) => a - z);
      const generalIds = getGarrisonTechs(ctx, b!, { civ, age, techs: [], rows: [] })
        .map((t) => t.id)
        .sort((a, z) => a - z);
      expect(
        legacyIds.every((id) => generalIds.includes(id)),
        `tech subset ${id}`,
      ).toBe(true);
      // 过滤无关科技（Issue 1404）后，不列颠四座重叠建筑的通用模型不再泄漏启发 233，集合与建筑页村民模型一致。
      expect(
        generalIds.filter((id) => !legacyIds.includes(id)),
        `general-only tech ${id}`,
      ).toEqual([]);
    }
    // 含有效可驻兵种火力科技的文明仍保留通用模型专属科技（如日本大型箭塔的扳指 437、中国城镇中心的炮塔 64 与扳指 437）。
    const jpnKeep = ctx.core.buildingById[235]!;
    const jpnLegacy = garrisonTechs(ctx, jpnKeep, 'Japanese', 4).map((t) => t.id);
    const jpnGeneral = getGarrisonTechs(ctx, jpnKeep, { civ: 'Japanese', age: 4, techs: [], rows: [] }).map((t) => t.id);
    expect(jpnGeneral.filter((id) => !jpnLegacy.includes(id))).toEqual([437]);
  });
});

describe('自动文明加成免费科技驻军预览回归（Issue 1535）', () => {
  it('鞑靼 5 组核心驻军场景自动计入免费扳指 437，状态栏仅显 437 不外露帕提亚战术 436', () => {
    const cases = [
      { bid: 82, age: 3, techs: [199, 200], unitId: 24, count: '20', powerEach: 4.117647, totalPow: 82.352939, shots: 17, max: 21, sat: null, rawFree: [437] },
      { bid: 234, age: 3, techs: [199, 200], unitId: 24, count: '5', powerEach: 4.117647, totalPow: 20.588235, shots: 5, max: 5, sat: 5, rawFree: [437] },
      {
        bid: 82,
        age: 4,
        techs: [47, 199, 200, 201],
        unitId: 474,
        count: '15',
        powerEach: 6.111111,
        totalPow: 91.666659,
        shots: 17,
        max: 21,
        sat: 20,
        rawFree: [436, 437],
      },
      {
        bid: 82,
        age: 4,
        techs: [47, 199, 200, 201],
        unitId: 474,
        count: '20',
        powerEach: 6.111111,
        totalPow: 122.222212,
        shots: 21,
        max: 21,
        sat: 20,
        rawFree: [436, 437],
      },
      { bid: 82, age: 3, techs: [199, 200], unitId: 39, count: '20', powerEach: 4.444459, totalPow: 88.889182, shots: 18, max: 21, sat: null, rawFree: [437] },
      { bid: 109, age: 3, techs: [199, 200], unitId: 24, count: '9', powerEach: 4.117647, totalPow: 37.058822, shots: 10, max: 10, sat: 9, rawFree: [437] },
    ] as const;

    for (const c of cases) {
      const b = ctx.core.buildingById[c.bid]!;
      const cfg = { civ: 'Tatars', age: c.age, techs: [...c.techs], rows: [{ unitId: c.unitId, count: c.count, entry: 'enter' as const }] };
      const res = explainGeneralGarrison(ctx, b, cfg);
      expect(res.errors, `${c.bid}/age${c.age}/${c.unitId}x${c.count}`).toEqual([]);
      expect(res.rows[0]!.powerEach).toBeCloseTo(c.powerEach, 5);
      expect(res.garrisonPower).toBeCloseTo(c.totalPow, 4);
      expect(res.totalProjectiles).toBe(c.shots);
      expect(res.maxProjectiles).toBe(c.max);
      expect(res.singleUnitSaturationAt).toBe(c.sat);
      const rawFree = getFreeGarrisonTechs(ctx, b, cfg);
      expect(rawFree).toEqual([...c.rawFree]);
      const part = partitionGarrisonTechs(getGarrisonTechs(ctx, b, cfg), rawFree);
      expect(part.automatic.map((t) => t.id)).toEqual([437]);
      expect(part.manual.map((t) => t.id)).not.toContain(437);
      expect(part.automatic.map((t) => t.id)).not.toContain(436);
    }
  });

  it('缅甸/高丽/穆伊斯卡/吴 10 项与鞑靼 436 在全部 20 宿主 × 有效时代 × 空选/[47] UI 零泄漏', () => {
    const hosts = getGarrisonBuildings(ctx);
    expect(hosts).toHaveLength(20);
    const castle = ctx.core.buildingById[82]!;
    expect(getFreeGarrisonTechs(ctx, castle, { civ: 'Burmese', age: 4, techs: [], rows: [] })).toEqual([202, 203, 221]);
    expect(getFreeGarrisonTechs(ctx, castle, { civ: 'Koreans', age: 4, techs: [], rows: [] })).toEqual([211, 212, 219]);
    expect(getFreeGarrisonTechs(ctx, castle, { civ: 'Muisca', age: 4, techs: [], rows: [] })).toEqual([15, 48]);
    expect(getFreeGarrisonTechs(ctx, castle, { civ: 'Wu', age: 4, techs: [], rows: [] })).toEqual([374, 375]);

    const tatarThumbRingHosts = new Set([79, 82, 109, 234, 236]);
    const bannedUiIds = new Set([15, 48, 202, 203, 211, 212, 219, 221, 374, 375, 436]);
    for (const civ of ['Burmese', 'Koreans', 'Muisca', 'Wu', 'Tatars'] as const) {
      for (const b of hosts) {
        if (!b.civs.includes(civ)) continue;
        const minAge = getGarrisonBuildingAge(b, civ, ctx.trees);
        for (let age = minAge; age <= 4; age++) {
          for (const techs of [[], [47]]) {
            const cfg = { civ, age, techs, rows: [] };
            const part = partitionGarrisonTechs(getGarrisonTechs(ctx, b, cfg), getFreeGarrisonTechs(ctx, b, cfg));
            const autoIds = part.automatic.map((t) => t.id);
            const label = `${civ}/${b.id}/age${age}/techs=${techs.join(',')}`;
            for (const id of autoIds) expect(bannedUiIds.has(id), `${label} leaked ${id}`).toBe(false);
            if (civ === 'Burmese' || civ === 'Muisca' || civ === 'Wu') {
              expect(autoIds, label).toEqual([]);
            } else if (civ === 'Koreans') {
              expect(autoIds, label).toEqual(b.id === 109 && age === 4 && techs.includes(47) ? [64] : []);
            } else {
              const expectThumbRing = tatarThumbRingHosts.has(b.id) && (b.id === 236 ? age === 4 : age >= 3);
              expect(autoIds, label).toEqual(expectThumbRing ? [437] : []);
            }
          }
        }
      }
    }
  });
});
