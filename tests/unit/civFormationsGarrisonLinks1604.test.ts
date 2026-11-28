/**
 * Issue 1604: 推荐阵容驻军深链防回归守卫单测。
 *
 * 1. 单源防漂移：校验 scripts/check-civ-formations.mjs 规则常量与 src/domain/garrison/variants.ts
 *    及 snapshot.ts 禁用/非代表牲畜/次要变体 ID 集合 100% 一致；
 * 2. 静态守卫正反例：校验 garrisonLinkProblems 与 formationProblems 精准拦截禁用/次要 ID 并放行合法深链；
 * 3. 动态全量遍历：动态收集 civ-formations.json 全量 ?tab=garrison 深链并通过 readGeneralGarrison +
 *    calculateGeneralGarrison 验证零报错，特别断言保加利亚营垒 20 名精锐保加利亚骑兵深链为 5/21 箭。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import formationContract from '../../data/reference/civ-formations-contract.json';
import { formationProblems, GARRISON_LINK_UNIT_RULES, garrisonLinkProblems } from '../../scripts/check-civ-formations.mjs';
import { civs, loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../src/domain/gameIds';
import { calculateGeneralGarrison, readGeneralGarrison, type GeneralGarrisonContext } from '../../src/domain/garrisonGeneral';
import { isSuppressedGarrisonUnit, unitAvailable } from '../../src/domain/garrison/snapshot';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrison/types';
import { SECONDARY_GARRISON_PRIMARY, suppressedHerdableIds } from '../../src/domain/garrison/variants';

let ctx: GeneralGarrisonContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

const toSortedNumberEntries = (record: Readonly<Record<number, number>>): [number, number][] =>
  Object.entries(record)
    .map(([key, value]): [number, number] => [Number(key), value])
    .sort((a, b) => a[0] - b[0]);

const makeGarrisonHref = (bid: number, age: number | null, army: string, encoded = true, civ = 'Bulgarians') => {
  const agePart = age === null ? '' : `&age=${age}`;
  const armyPart = encoded ? encodeURIComponent(army) : army;
  return `https://linhongcun.github.io/aoe2-analyzer/#/building/${bid}?tab=garrison&gv=2&civ=${civ}${agePart}&gtechs=&army=${armyPart}`;
};

describe('Issue 1604: 推荐阵容驻军深链静态校验、单源同步与全量动态回归守卫', () => {
  it('1. 静态校验规则集合与 garrison/variants.ts 及 snapshot.ts 单一事实源 100% 一致', () => {
    // 禁用 ID：持圣物占位 286 与库曼雇佣兵 1260
    expect([...GARRISON_LINK_UNIT_RULES.disabledIds].sort((a, b) => a - b)).toEqual([286, CUMAN_MERCENARY_KIPCHAK_ID].sort((a, b) => a - b));

    // 同源牲畜非代表皮肤 ID：与 suppressedHerdableIds(GENERAL_GARRISON_DATA) 100% 一致
    expect([...GARRISON_LINK_UNIT_RULES.suppressedHerdableIds].sort((a, b) => a - b)).toEqual(
      [...suppressedHerdableIds(GENERAL_GARRISON_DATA)].sort((a, b) => a - b),
    );

    // 全部 11 个次要变体 ID -> 规范主 ID 映射与 SECONDARY_GARRISON_PRIMARY 100% 一致且无重叠
    const unconditionalEntries = toSortedNumberEntries(GARRISON_LINK_UNIT_RULES.unconditionalSecondaryToPrimary);
    const feudalOnlyEntries = toSortedNumberEntries(GARRISON_LINK_UNIT_RULES.feudalOnlySecondaryToPrimary);
    const unconditionalIds = new Set(unconditionalEntries.map(([id]) => id));
    for (const [id] of feudalOnlyEntries) {
      expect(unconditionalIds.has(id), `duplicate secondary id ${id}`).toBe(false);
    }
    const mergedSecondary = [...unconditionalEntries, ...feudalOnlyEntries].sort((a, b) => a[0] - b[0]);
    const domainSecondary = [...SECONDARY_GARRISON_PRIMARY.entries()].sort((a, b) => a[0] - b[0]);
    expect(mergedSecondary).toEqual(domainSecondary);

    // 双向核验：全站 56 文明 x 4 时代内，只有 feudalOnlySecondaryToPrimary(1660) 在 age=2 放行，其余次要 ID 均无可用且不被抑制的时代
    const civNames = civs.map((c) => c.en);
    for (const [secondaryId] of domainSecondary) {
      const allowedAges = new Set<number>();
      for (const civ of civNames) {
        for (let age = 1; age <= 4; age++) {
          const cfg = { civ, age, techs: [], rows: [] };
          if (unitAvailable(ctx, secondaryId, cfg, GENERAL_GARRISON_DATA) && !isSuppressedGarrisonUnit(ctx, secondaryId, cfg, GENERAL_GARRISON_DATA)) {
            allowedAges.add(age);
          }
        }
      }
      if (Object.hasOwn(GARRISON_LINK_UNIT_RULES.feudalOnlySecondaryToPrimary, secondaryId)) {
        expect([...allowedAges], `feudal-only secondary ${secondaryId}`).toEqual([2]);
      } else {
        expect([...allowedAges], `unconditional secondary ${secondaryId}`).toEqual([]);
      }
    }

    // 双向兜底：扫描 GENERAL_GARRISON_DATA 全部单位 ID，确认不存在未被静态规则收录的新抑制单位
    const knownGuardedIds = new Set<number>([
      ...GARRISON_LINK_UNIT_RULES.disabledIds,
      ...GARRISON_LINK_UNIT_RULES.suppressedHerdableIds,
      ...mergedSecondary.map(([id]) => id),
    ]);
    const allUnitIds = new Set<number>([
      ...GENERAL_GARRISON_DATA.rosterIds,
      ...GENERAL_GARRISON_DATA.herdableIds,
      ...(GENERAL_GARRISON_DATA.specialOccupantIds ?? []),
      ...(GENERAL_GARRISON_DATA.relicIds ?? []),
      ...Object.keys(GENERAL_GARRISON_DATA.units).map(Number),
    ]);
    for (const id of allUnitIds) {
      if (knownGuardedIds.has(id)) continue;
      for (const civ of civNames) {
        for (let age = 1; age <= 4; age++) {
          expect(isSuppressedGarrisonUnit(ctx, id, { civ, age, techs: [], rows: [] }, GENERAL_GARRISON_DATA), `unguarded suppressed unit ${id}`).toBe(false);
        }
      }
    }
  });

  it('2. 静态守卫精准拦截禁用/牲畜/次要变体 ID（含编码与未编码），同时放行合法驻军与非驻军深链', () => {
    // 拦截 1255（URL 编码 %3A 与未编码 : 均拦截）
    for (const encoded of [true, false]) {
      const problems = garrisonLinkProblems(makeGarrisonHref(1251, 4, '1255:20:e', encoded), '/0/href');
      expect(problems, `1255 encoded=${encoded}`).toHaveLength(1);
      expect(problems[0]!.message).toContain('1255');
      expect(problems[0]!.message).toContain('1227');
    }

    // 拦截 286 与 1260
    for (const disabledId of [286, 1260]) {
      const problems = garrisonLinkProblems(makeGarrisonHref(82, 4, `${disabledId}:1:e`, true, 'Cumans'));
      expect(problems, `disabled ${disabledId}`).toHaveLength(1);
      expect(problems[0]!.message).toContain(String(disabledId));
    }

    // 拦截全部 6 个非代表牲畜 ID
    for (const herdableId of [1596, 1598, 1600, 1963, 2085, 2087]) {
      const problems = garrisonLinkProblems(makeGarrisonHref(68, 1, `${herdableId}:1:e`, true, 'Gurjaras'));
      expect(problems, `herdable ${herdableId}`).toHaveLength(1);
      expect(problems[0]!.message).toContain(String(herdableId));
    }

    // 拦截全部无条件次要变体 ID
    for (const [secondaryId, primaryId] of toSortedNumberEntries(GARRISON_LINK_UNIT_RULES.unconditionalSecondaryToPrimary)) {
      const problems = garrisonLinkProblems(makeGarrisonHref(1251, 4, `${secondaryId}:1:c`, false));
      expect(problems, `secondary ${secondaryId}`).toHaveLength(1);
      expect(problems[0]!.message).toContain(String(secondaryId));
      expect(problems[0]!.message).toContain(String(primaryId));
    }

    // 拦截 1660 在非封建期（age=4 / age=3 / age=1 / 未指定 age），放行 age=2
    for (const badAge of [4, 3, 1, null] as const) {
      const problems = garrisonLinkProblems(makeGarrisonHref(1665, badAge, '1660:1:e', true, 'Sicilians'));
      expect(problems, `1660 at age=${badAge}`).toHaveLength(1);
      expect(problems[0]!.message).toContain('1660');
      expect(problems[0]!.message).toContain('1658');
    }
    expect(garrisonLinkProblems(makeGarrisonHref(1665, 2, '1660:1:e', true, 'Sicilians'))).toEqual([]);
    expect(garrisonLinkProblems(makeGarrisonHref(1665, 2, '1660:1:e', false, 'Sicilians'))).toEqual([]);

    // 放行规范主 ID 1227（age=4）与 1658（age=3/4）及多单位合法编组、空 army
    expect(garrisonLinkProblems(makeGarrisonHref(1251, 4, '1227:20:e', true))).toEqual([]);
    expect(garrisonLinkProblems(makeGarrisonHref(1251, 4, '1227:20:e', false))).toEqual([]);
    expect(garrisonLinkProblems(makeGarrisonHref(1665, 4, '1658:5:e', true, 'Sicilians'))).toEqual([]);
    expect(garrisonLinkProblems(makeGarrisonHref(1251, 4, '', true))).toEqual([]);

    // 多项 army 中混入非法次要 ID 也必须拦截
    expect(garrisonLinkProblems(makeGarrisonHref(1251, 4, '83:10:e,1255:5:e', true))).toHaveLength(1);
    expect(garrisonLinkProblems(makeGarrisonHref(1251, 4, '83:10:e,1255:5:e', false))).toHaveLength(1);

    // 畸形 army 项必须拦截
    expect(garrisonLinkProblems(makeGarrisonHref(1251, 4, 'bad-token', false))).toHaveLength(1);

    // 非驻军深链（duel / production / unit）原样放行
    expect(garrisonLinkProblems('https://linhongcun.github.io/aoe2-analyzer/#/unit/1255?civ=Bulgarians')).toEqual([]);
    expect(garrisonLinkProblems('https://linhongcun.github.io/aoe2-analyzer/#/duel?a=1255.Bulgarians.4.f.&b=569.Spanish.4.f.&m=r&bud=3000')).toEqual([]);
    expect(
      garrisonLinkProblems('https://linhongcun.github.io/aoe2-analyzer/#/production?civ=Bulgarians&age=4&walk=3&farm=1&techs=315&rows=1255%3A1251%3A3'),
    ).toEqual([]);

    // 集成进 formationProblems：真实数据 0 报错，注入 1255 驻军深链立即报错
    expect(formationProblems(civFormationContent, formationContract)).toEqual([]);
    const badContent = structuredClone(civFormationContent);
    const badContract = structuredClone(formationContract);
    const bulContent = badContent.find((entry) => entry.civ === 'Bulgarians')!;
    const bulContract = badContract.civs.find((entry) => entry.civ === 'Bulgarians')!;
    const bulRoute = bulContent.routes.find((entry) => entry.id === 'bulgarians-krepost-konnik')!;
    const bulContractRoute = bulContract.routes.find((entry) => entry.id === 'bulgarians-krepost-konnik')!;
    const linkIdx = bulRoute.evidence.links!.findIndex((item) => item.label === '满科技驻军 · 营垒 20 名精锐保加利亚骑兵 5/21 箭');
    expect(linkIdx).toBeGreaterThanOrEqual(0);
    const brokenHref = bulRoute.evidence.links![linkIdx]!.href.replace('army=1227%3A20%3Ae', 'army=1255%3A20%3Ae');
    bulRoute.evidence.links![linkIdx]!.href = brokenHref;
    bulContractRoute.evidenceLinks![linkIdx] = brokenHref;
    const injectedProblems = formationProblems(badContent, badContract);
    expect(injectedProblems.some((item) => item.message.includes('1255') && item.message.includes('1227'))).toBe(true);
  });

  it('3. 动态全量遍历 civ-formations.json 所有 ?tab=garrison 深链，readGeneralGarrison + calculateGeneralGarrison 全部零报错', () => {
    interface GarrisonLinkEntry {
      civ: string;
      routeId: string;
      label: string;
      href: string;
    }

    const garrisonLinks: GarrisonLinkEntry[] = [];
    for (const civEntry of civFormationContent) {
      for (const routeEntry of civEntry.routes) {
        for (const link of routeEntry.evidence.links ?? []) {
          const [, query = ''] = new URL(link.href).hash.split('?');
          if (new URLSearchParams(query).get('tab') === 'garrison') {
            garrisonLinks.push({ civ: civEntry.civ, routeId: routeEntry.id, label: link.label, href: link.href });
          }
        }
      }
    }

    expect(garrisonLinks.length).toBeGreaterThan(0);

    let verifiedBulgarianKonnik = false;
    for (const item of garrisonLinks) {
      const desc = `${item.civ}/${item.routeId}: ${item.label}`;
      expect(garrisonLinkProblems(item.href), `static guard ${desc}`).toEqual([]);

      const [hashPath, query = ''] = new URL(item.href).hash.split('?');
      const match = /^#\/building\/(\d+)$/.exec(hashPath ?? '');
      expect(match, `building path ${desc}`).not.toBeNull();
      const buildingId = Number(match![1]);
      const building = ctx.core.buildingById[buildingId];
      expect(building, `building ${buildingId} ${desc}`).toBeDefined();

      const parsed = readGeneralGarrison(new URLSearchParams(query), building!);
      expect(parsed.errors, `decode ${desc}`).toEqual([]);

      const calc = calculateGeneralGarrison(ctx, building!, parsed.config);
      expect(calc.errors, `calculate ${desc}`).toEqual([]);

      if (item.civ === 'Bulgarians' && item.routeId === 'bulgarians-krepost-konnik' && item.label === '满科技驻军 · 营垒 20 名精锐保加利亚骑兵 5/21 箭') {
        verifiedBulgarianKonnik = true;
        expect(item.href).toContain('army=1227%3A20%3Ae');
        expect(item.href).not.toContain('1255');
        expect(parsed.config.rows).toEqual([{ unitId: 1227, count: '20', entry: 'enter' }]);
        expect([calc.totalProjectiles, calc.maxProjectiles]).toEqual([5, 21]);
      }
    }
    expect(verifiedBulgarianKonnik).toBe(true);

    // 确认保加利亚路线 1 其余非驻军 1255 深链原样保留未改动
    const bulRoute1 = civFormationContent.find((c) => c.civ === 'Bulgarians')!.routes.find((r) => r.id === 'bulgarians-krepost-konnik')!;
    const nonGarrison1255 = (bulRoute1.evidence.links ?? []).filter((link) => {
      const [, query = ''] = new URL(link.href).hash.split('?');
      return new URLSearchParams(query).get('tab') !== 'garrison' && link.href.includes('1255');
    });
    expect(nonGarrison1255.length).toBeGreaterThanOrEqual(9);
  });
});
