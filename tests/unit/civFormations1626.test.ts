import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import formationContract from '../../data/reference/civ-formations-contract.json';
import releaseNote1626 from '../../release-notes/1626.json';
import { formationProblems } from '../../scripts/check-civ-formations.mjs';
import { isPublicSourceUrl } from '../../src/content/schema/policy.mjs';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { DATA_PATCH } from '../../src/data/sources';
import { ARMY_RES, evaluateArmyCost } from '../../src/domain/armyCost';
import { encodeArmyCost } from '../../src/domain/armyCostConfig';
import { simulateBuilding } from '../../src/domain/buildingSim';
import { projectFormation, publishedFormations, type FormationView } from '../../src/domain/civFormations';
import { contactFight } from '../../src/domain/contactFight';
import { costSum, countForBudget, damagePerHit, groupFight } from '../../src/domain/duel';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { dedupeFormationClauses } from '../../src/domain/formationDedup';
import { calculateProduction, decodeProduction, encodeProduction } from '../../src/domain/production';
import { makeSimContext, presetUpTo, simTechs } from '../../src/domain/simulator';
import { unitCost } from '../../src/domain/unitCost';
import { FormationText } from '../../src/features/civs/components/CivFormations';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { decodeArmyCost } from '../../src/features/production/armyCostCodec';

const DOC_SHA_1626 = 'e412963b899215f267ae77b2900585419db658c2';
const REFRESH_VERSION_SUFFIX = '；六国同源刷新复核：v0.102.2 · DE 188329';
const TARGET_CIVS = ['Chinese', 'Sicilians', 'Hindustanis', 'Mapuche', 'Bengalis', 'Malians'] as const;

const EXPECTED_CIV_ANCHORS: Record<(typeof TARGET_CIVS)[number], string> = {
  Chinese: 'L224-L276',
  Hindustanis: 'L278-L331',
  Malians: 'L467-L515',
  Sicilians: 'L567-L603',
  Mapuche: 'L1355-L1391',
  Bengalis: 'L2210-L2248',
};

const EXPECTED_ROUTES: Record<string, { anchor: string; inherited?: boolean; untouchedVersion?: boolean; lines: readonly number[] }> = {
  'china-chu-ko-nu': { anchor: 'L224-L238', lines: [224, 226, 228, 230, 231, 232, 233, 234, 238] },
  'china-fire-lancer-tower': {
    anchor: 'L240-L276',
    untouchedVersion: true,
    lines: [240, 244, 248, 249, 250, 251, 253, 255, 261, 262, 263, 264, 270, 271, 272, 274, 276],
  },
  'china-arbalest-zero-castle': { anchor: 'L224-L238', lines: [224, 228, 236, 238] },
  'hindustani-handcannon-hussar': { anchor: 'L278-L331', lines: [278, 282, 286, 287, 288, 294, 310, 311, 312, 315, 317, 320, 326, 327, 329, 331] },
  'hindustani-camel-ghulam-field': { anchor: 'L278-L331', lines: [278, 296, 300, 301, 302, 303, 304, 310, 311, 312, 313, 318, 319, 326, 327, 329, 331] },
  'malians-light-cavalry-gbeto': {
    anchor: 'L467-L515',
    lines: [467, 471, 475, 476, 477, 478, 480, 482, 492, 493, 499, 500, 501, 502, 508, 509, 510, 511, 513, 515],
  },
  'malians-farimba-cav-champ-field': { anchor: 'L467-L515', lines: [467, 484, 488, 489, 492, 493, 499, 500, 508, 509, 515] },
  'sicilians-serjeant-light-cavalry': { anchor: 'L567-L603', lines: [567, 571, 575, 576, 577, 579, 581, 583, 589, 590, 591, 592, 598, 599, 600, 601, 603] },
  'mapuche-kona-bolas': { anchor: 'L1355-L1391', lines: [1355, 1357, 1361, 1365, 1366, 1368, 1372, 1374, 1380, 1381, 1382, 1389, 1391] },
  'mapuche-kona-slinger': { anchor: 'L1370', lines: [1357, 1361, 1370, 1374, 1381, 1388, 1391] },
  'bengalis-light-cav-ratha': {
    anchor: 'L2210-L2248',
    inherited: true,
    lines: [2210, 2212, 2218, 2219, 2221, 2223, 2225, 2231, 2232, 2234, 2244, 2246, 2248],
  },
  'bengalis-elephant-elephant-archer': {
    anchor: 'L2210-L2248',
    inherited: true,
    untouchedVersion: true,
    lines: [2210, 2212, 2220, 2221, 2223, 2225, 2232, 2233, 2234, 2241, 2244, 2246, 2248],
  },
};

const byCiv = (civ: string) => civFormationContent.find((entry) => entry.civ === civ)!;
const route = (civ: string, id: string) => byCiv(civ).routes.find((entry) => entry.id === id)!;
const contractRoute = (civ: string, id: string) => formationContract.civs.find((entry) => entry.civ === civ)!.routes.find((entry) => entry.id === id)!;
const renderFormationText = (text: string) => renderToStaticMarkup(createElement(FormationText, { text }));

// 采用 Issue 1442 / Issue 1444 的四组 FormationText 拆词守卫
const BOUNDARY_SPLIT_RE =
  /<span class="num nw">[^<]*\d+\s*(?:个|名|只|座|条|辆)<\/span>\s*(?:[\u4e00-\u9fff]{1,10}?(?:兵|弩|炮|车|塔|民|船|象|士|手|侣|机|城|堡|从|厩|场|营|厂))|<span class="num nw">\d+\s*座[\u4e00-\u9fff]*(?:骑兵|火枪手|劲弩手|弩手|长戟兵|诸葛弩|飞刀女兵|冠军剑士|双手剑士|象兵|手推炮|骑射手)<\/span>|<span class="num nw">[+\-−]?\d+(?:\.\d+)?<\/span>\s*(?:远甲|移速|增箭|项|农|厩|厂|营|场)|<span class="num nw">[^<]*\d+\s*人<\/span>\s*口/g;
const UNWRAPPED_RELIC_OR_JIAN = /<span class="num nw">[^<]*\d[^<]*<\/span>\s*(?:圣物|件)/g;
const UNWRAPPED_ZHI = /<span class="num nw">[^<]*\d[^<]*<\/span>\s*只/g;
const BARE_NUM_DUI = /<span class="num nw">[+\-−]?\d+(?:\.\d+)?(?:\s*(?:\/|:|–|—|-|至|\u2192)\s*[+\-−]?\d+(?:\.\d+)?)*<\/span>\s*对/g;

function findFormationViolations(html: string): string[] {
  const hits: string[] = [];
  for (const m of html.matchAll(BOUNDARY_SPLIT_RE)) hits.push(m[0]);
  for (const m of html.matchAll(UNWRAPPED_RELIC_OR_JIAN)) hits.push(m[0]);
  for (const m of html.matchAll(UNWRAPPED_ZHI)) {
    const idx = m.index ?? 0;
    const before = html.slice(0, idx);
    const after = html.slice(idx + m[0].length);
    if (!(/预算\s*$/.test(before) && /^够/.test(after))) hits.push(m[0]);
  }
  for (const m of html.matchAll(BARE_NUM_DUI)) {
    const idx = m.index ?? 0;
    const before = html.slice(0, idx);
    const after = html.slice(idx + m[0].length);
    const allowed = /预算\s*$/.test(before) && /^\s*<span class="num nw">/.test(after);
    if (!allowed) hits.push(m[0]);
  }
  return hits;
}

describe('Issue 1626 六国策略与站内阵容同源刷新、引擎复算与零漂移守卫', () => {
  it('契约与 56 国零漂移总守卫：仅六国钉 DOC_SHA_1626，去重计数与链接规范守恒', async () => {
    expect(formationProblems(civFormationContent, formationContract)).toEqual([]);
    expect(formationContract.fixedSourceCommit).toBe('8d1adeacc7c97374ee6d95d9cabfceb793d080d3');
    expect(civFormationContent).toHaveLength(56);
    expect(civFormationContent.flatMap(({ routes }) => routes)).toHaveLength(114);

    const targetSet = new Set<string>(TARGET_CIVS);
    let checkedRoutes = 0;
    for (const civ of civFormationContent) {
      if (targetSet.has(civ.civ)) {
        const expectedAnchor = EXPECTED_CIV_ANCHORS[civ.civ as (typeof TARGET_CIVS)[number]];
        expect(civ.source.content, civ.civ).toBe(`https://github.com/linhongcun/aoe2-analyzer/blob/${DOC_SHA_1626}/role/game-strategy.md#${expectedAnchor}`);
        for (const r of civ.routes) {
          checkedRoutes += 1;
          const spec = EXPECTED_ROUTES[r.id]!;
          const k = contractRoute(civ.civ, r.id);
          const expectedUrl = `https://github.com/linhongcun/aoe2-analyzer/blob/${DOC_SHA_1626}/role/game-strategy.md#${spec.anchor}`;
          if (spec.inherited) expect(r.source, `${civ.civ}/${r.id}`).toBeUndefined();
          else expect(r.source?.content, `${civ.civ}/${r.id}`).toBe(expectedUrl);
          expect(k.source.content, `${civ.civ}/${r.id} contract.source`).toBe(expectedUrl);
          expect(r.evidence.sourceLines, `${civ.civ}/${r.id} sourceLines`).toEqual(spec.lines);
          expect(k.sourceLines, `${civ.civ}/${r.id} contract.sourceLines`).toEqual(spec.lines);
          if (!spec.untouchedVersion) {
            expect(r.revised, `${civ.civ}/${r.id} revised`).toBe('2026-11-29');
            expect(r.evidence.recordedVersion.endsWith(REFRESH_VERSION_SUFFIX), `${civ.civ}/${r.id} recordedVersion`).toBe(true);
          }
          const hrefs = (r.evidence.links ?? []).map(({ href }) => href);
          expect(new Set(hrefs).size, `${civ.civ}/${r.id} unique href`).toBe(hrefs.length);
          for (const href of hrefs) {
            expect(isPublicSourceUrl(href), `${civ.civ}/${r.id} ${href}`).toBe(true);
            expect(href, `${civ.civ}/${r.id} tool ? delimiter`).not.toMatch(/#\/(?:duel|production|siege)(?!\?)/);
            expect(href, `${civ.civ}/${r.id} building ? delimiter`).not.toMatch(/#\/building\/\d+(?![\d?])(?![\s)]|$)/);
          }
        }
      } else {
        expect(civ.source.content, civ.civ).not.toContain(DOC_SHA_1626);
        for (const r of civ.routes) expect(r.source?.content ?? '', `${civ.civ}/${r.id}`).not.toContain(DOC_SHA_1626);
      }
    }
    expect(checkedRoutes).toBe(12);
    expect(byCiv('Malay').source.content).toContain('/blob/54f7f61d762a5ec6bf665431c28f549df43681f9/');
    expect(byCiv('Turks').source.content).toContain('/blob/54f7f61d762a5ec6bf665431c28f549df43681f9/');

    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const sharedCounts: Record<string, number> = {};
    for (const civ of civFormationContent) {
      const views: FormationView[] = publishedFormations(civ).map((r) => projectFormation(r, civ.civ, DATA_PATCH, { core, trees }, civ.routes, civ.source));
      expect(
        views.every((v) => v.status === 'current'),
        civ.civ,
      ).toBe(true);
      const deduped = dedupeFormationClauses(views);
      if (deduped.shared.length > 0) sharedCounts[civ.civ] = deduped.shared.length;
    }
    expect(sharedCounts).toEqual({ Teutons: 1, Franks: 2, Poles: 2, Mapuche: 5 });
  });

  it('中国研究账本解封实算：3 条新增 army-cost 规范往返、19/20/21 项合计与 +1360 差额精确一致', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const cases = [
      {
        routeId: 'china-chu-ko-nu',
        index: 8,
        label: '研究账本 · 精锐诸葛弩＋轻型骑兵＋巨型投石机（不含征招与抗招降，合计 7365.25）',
        count: 19,
        cost: { Food: 4118.25, Wood: 467.5, Gold: 2779.5, Stone: 0 },
        total: 7365.25,
      },
      {
        routeId: 'china-arbalest-zero-castle',
        index: 4,
        label: '研究账本 · 劲弩手＋轻型骑兵（不含征招与抗招降，合计 6069）',
        count: 20,
        cost: { Food: 3544.5, Wood: 467.5, Gold: 2057, Stone: 0 },
        total: 6069,
      },
      {
        routeId: 'china-arbalest-zero-castle',
        index: 5,
        label: '研究账本 · 劲弩手＋长戟兵（不含征招与抗招降，合计 6494）',
        count: 21,
        cost: { Food: 3574.25, Wood: 467.5, Gold: 2452.25, Stone: 0 },
        total: 6494,
      },
    ] as const;

    for (const c of cases) {
      const link = route('Chinese', c.routeId).evidence.links?.[c.index];
      expect(link?.label, c.routeId).toBe(c.label);
      const [hashPath, query = ''] = new URL(link!.href).hash.split('?');
      expect(hashPath).toBe('#/production');
      const dec = decodeArmyCost(`?${query}`);
      expect([dec.errors, dec.dataChanged], c.label).toEqual([[], false]);
      expect(dec.config).not.toBeNull();
      expect(encodeArmyCost(dec.config!), `${c.label} canonical roundtrip`).toBe(query);
      expect(dec.config!.civ).toBe('Chinese');
      expect(dec.config!.targets).not.toContain('t:315');
      expect(dec.config!.targets).not.toContain('t:45');
      expect(dec.config!.targets).not.toContain('t:46');
      for (const target of dec.config!.targets) {
        const tid = Number(target.slice(2));
        expect(core.techById[tid]?.b, `${c.label} no castle tech ${tid}`).not.toBe(82);
      }

      const ev = evaluateArmyCost({ core, trees }, dec.config!);
      expect([ev.partial, ev.blocked, ev.ledger.length], c.label).toEqual([false, [], c.count]);
      const actualCost = {
        Food: ev.researchTotal.Food ?? 0,
        Wood: ev.researchTotal.Wood ?? 0,
        Gold: ev.researchTotal.Gold ?? 0,
        Stone: ev.researchTotal.Stone ?? 0,
      };
      expect(actualCost, c.label).toEqual(c.cost);
      const sum = ARMY_RES.reduce((acc, res) => acc + (ev.researchTotal[res] ?? 0), 0);
      expect(sum, c.label).toBe(c.total);

      const withFaith = evaluateArmyCost({ core, trees }, { ...dec.config!, targets: [...dec.config!.targets, 't:45', 't:46'] });
      const sumWithFaith = ARMY_RES.reduce((acc, res) => acc + (withFaith.researchTotal[res] ?? 0), 0);
      expect(sumWithFaith - sum, `${c.label} +45,46 delta`).toBe(1360);
    }

    const cnMain = route('Chinese', 'china-chu-ko-nu');
    expect(cnMain.evidence.scope).toContain('原讨论的完整站点版本和构建未记录');
    expect(cnMain.evidence.scope).toContain('62 名村民');
    const cnZero = route('Chinese', 'china-arbalest-zero-castle');
    expect(cnZero.scenarios?.find((s) => s.id === 'vs-archers')?.links?.map(({ index }) => index)).toContain(4);
    expect(cnZero.scenarios?.find((s) => s.id === 'vs-cavalry')?.links?.map(({ index }) => index)).toContain(5);
    expect(JSON.stringify(byCiv('Chinese'))).not.toContain('#1409');
  });

  it('西西里重测 2/50、4000 造价、城楼 1665 满科技 3575/12 攻与 1661 保留边界', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const ctx = makeSimContext(core.techs, trees);
    const full = (uid: number, civ: string) => {
      const res = resolve(ctx, core.unitById, { uid, civ, age: 4, techs: 'f', team: [] }, uid);
      if (isUnavail(res)) throw new Error(`${civ}/${uid} unavailable`);
      return res;
    };

    const cav = full(283, 'Sicilians');
    const frkHalb = full(359, 'Franks');
    expect([damagePerHit(cav.F, frkHalb.F), damagePerHit(frkHalb.F, cav.F)]).toEqual([13, 23.2]);
    const duel = groupFight(cav.F, 22, frkHalb.F, 50);
    expect(duel.status).toBe('win');
    if (duel.status === 'win') {
      expect([duel.winner, duel.bAlive, Number(duel.hpLeft.toFixed(1))]).toEqual(['b', 2, 94]);
    }

    const serj = full(1659, 'Sicilians');
    const lcab = full(546, 'Sicilians');
    const skirm = full(6, 'Sicilians');
    expect(serj.training.price.cost).toEqual({ Food: 55, Gold: 25 });
    expect(25 * costSum(serj.training.price.cost) + 25 * costSum(lcab.training.price.cost)).toBe(4000);
    expect(18 * costSum(cav.training.price.cost) + 26 * costSum(skirm.training.price.cost)).toBe(3990);

    const britArmy = [
      { uid: 359, count: 33, fighter: full(359, 'Britons').F },
      { uid: 492, count: 28, fighter: full(492, 'Britons').F },
    ];
    const frankArmy = [
      { uid: 569, count: 15, fighter: full(569, 'Franks').F },
      { uid: 359, count: 33, fighter: full(359, 'Franks').F },
    ];
    const cavSkirm = [
      { uid: 283, count: 18, fighter: cav.F },
      { uid: 6, count: 26, fighter: skirm.F },
    ];
    const serjLcab = [
      { uid: 1659, count: 25, fighter: serj.F },
      { uid: 546, count: 25, fighter: lcab.F },
    ];
    const f1 = contactFight(cavSkirm, britArmy);
    const f2 = contactFight(cavSkirm, frankArmy);
    const f3 = contactFight(serjLcab, britArmy);
    const f4 = contactFight(serjLcab, frankArmy);
    expect([f1.status, f1.status === 'win' ? f1.winner : null, f1.status === 'win' ? f1.a.rows.map((r) => r.alive) : []]).toEqual(['win', 'a', [4, 26]]);
    expect([f2.status, f2.status === 'win' ? f2.winner : null, f2.status === 'win' ? f2.a.rows.map((r) => r.alive) : []]).toEqual(['win', 'a', [1, 26]]);
    expect([f3.status, f3.status === 'win' ? f3.winner : null, f3.status === 'win' ? f3.b.rows.map((r) => r.alive) : []]).toEqual(['win', 'b', [10, 28]]);
    expect([f4.status, f4.status === 'win' ? f4.winner : null, f4.status === 'win' ? f4.b.rows.map((r) => r.alive) : []]).toEqual(['win', 'b', [0, 14]]);

    const donjon = core.buildingById[1665]!;
    const donjonFull = simulateBuilding(ctx, donjon, 'Sicilians', 4, new Set([8, 47, 50, 199, 200, 201, 280, 322, 379, 380, 608]));
    const donjonNoSlits = simulateBuilding(ctx, donjon, 'Sicilians', 4, new Set([8, 47, 50, 199, 200, 201, 280, 322, 379, 380]));
    expect([Math.round(donjonFull.hp), donjonFull.atk, donjonFull.ma, donjonFull.pa, donjonFull.rng]).toEqual([3575, 12, 4, 10, 11]);
    expect(donjonNoSlits.atk).toBe(9);

    const sic = route('Sicilians', 'sicilians-serjeant-light-cavalry');
    expect(sic.evidence.links).toHaveLength(12);
    expect(sic.evidence.links![11]!.href).toBe('https://linhongcun.github.io/aoe2-analyzer/#/building/1665?civ=Sicilians&age=4');
    expect(sic.scenarios?.find((s) => s.id === 'donjon-forward')?.links).toContainEqual({ index: 11, whenAvailable: { kind: 'supplement', index: 1 } });
    expect(sic.supplements[1]?.mode).toBe('position-variant');
    expect(sic.supplements[1]?.entities.map(({ id }) => id)).toEqual([1665, 1661]);
    for (const link of sic.evidence.links!) expect(link.href).not.toContain('1661');
    const sicJson = JSON.stringify(byCiv('Sicilians'));
    expect(sicJson).not.toContain('16/50');
    expect(sicJson).not.toContain('3875');
  });

  it('印度斯坦 506、马普切 1380/2568、孟加拉 1738/1740 与马里去重告警实算一致', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const ctx = makeSimContext(core.techs, trees);

    // Hindustanis 506 Grand Trunk Road
    const hiMain = route('Hindustanis', 'hindustani-handcannon-hussar');
    for (const [idx, expectedWith506, expectedGold, expectedWithout506] of [
      [14, 60, 16.7, 62],
      [15, 77, 25.27, 79],
    ] as const) {
      const href = hiMain.evidence.links![idx]!.href;
      const query = new URL(href).hash.split('?')[1] ?? '';
      const dec = decodeProduction(`?${query}`);
      expect(dec.errors).toEqual([]);
      expect(dec.config.techs).toContain(506);
      expect(encodeProduction(dec.config)).toBe(query);
      const resWith = calculateProduction({ core, trees }, dec.config);
      expect([resWith.errors, resWith.total]).toEqual([[], expectedWith506]);
      const goldRow = resWith.resources.find((r) => r.key === 'Gold')!;
      expect(Number(goldRow.villagers.toFixed(2))).toBe(expectedGold);
      const resWithout = calculateProduction({ core, trees }, { ...dec.config, techs: dec.config.techs.filter((id) => id !== 506) });
      expect([resWithout.errors, resWithout.total]).toEqual([[], expectedWithout506]);
    }
    expect(JSON.stringify(byCiv('Hindustanis'))).not.toContain('#1410');

    // Mapuche 1380 Butalmapu & 2568 Elite Kona
    const konaBase = unitCost(core.unitById[2568]!, 'Mapuche', 4, []).cost;
    const konaDisc = unitCost(core.unitById[2568]!, 'Mapuche', 4, [core.techById[1380]!]).cost;
    expect(konaBase).toEqual({ Food: 65, Gold: 40 });
    expect(konaDisc).toEqual({ Food: 55, Gold: 34 });
    expect([countForBudget(konaBase, 3000), countForBudget(konaDisc, 3000)]).toEqual([28, 33]);
    expect(presetUpTo(simTechs(ctx, core.unitById[2568]!, 'Mapuche'), 4, 'Mapuche').has(1380)).toBe(false);
    const mapucheCost = evaluateArmyCost(
      { core, trees },
      {
        civ: 'Mapuche',
        age: '4',
        rows: [
          { unit: 2568, qty: '1' },
          { unit: 2571, qty: '1' },
        ],
        done: [],
        targets: ['t:1380'],
      },
    );
    expect([mapucheCost.partial, mapucheCost.blocked]).toEqual([false, []]);
    const mapucheJson = JSON.stringify(byCiv('Mapuche'));
    for (const stale of ['res:33 仍未解码', '全站自动预设跳过', '默认跳过 1380', '默认预设跳过 1380']) {
      expect(mapucheJson).not.toContain(stale);
    }

    // Bengalis 1738/1740 Ratha melee subforms
    const ratha1738 = resolve(ctx, core.unitById, { uid: 1738, civ: 'Bengalis', age: 4, techs: 'f', team: [] }, 1738);
    const ratha1740 = resolve(ctx, core.unitById, { uid: 1740, civ: 'Bengalis', age: 4, techs: 'f', team: [] }, 1740);
    if (isUnavail(ratha1738) || isUnavail(ratha1740)) throw new Error('Ratha melee unavailable');
    expect([ratha1738.S.hp, ratha1738.S.atk, ratha1738.S.ma, ratha1738.S.pa]).toEqual([120, 14, 6, 5]);
    expect([ratha1740.S.hp, ratha1740.S.atk, ratha1740.S.ma, ratha1740.S.pa]).toEqual([135, 16, 6, 7]);
    const ratha1740Techs = [...ratha1740.sel].map((id) => core.techById[id]!).filter(Boolean);
    expect(detectUnitUnmodeled({ unit: ratha1740.u, civ: 'Bengalis', age: 4, selectedTechs: ratha1740Techs }).map((m) => m.pill)).toEqual([
      '固有溅射伤害',
      '可切换形态',
    ]);
    const spaSkirm = resolve(ctx, core.unitById, { uid: 6, civ: 'Spanish', age: 4, techs: 'f', team: [] }, 6);
    if (isUnavail(spaSkirm)) throw new Error('Spanish skirm unavailable');
    const rathaDuel = groupFight(ratha1740.F, 25, spaSkirm.F, 50);
    expect(rathaDuel.status).toBe('win');
    if (rathaDuel.status === 'win') expect([rathaDuel.winner, rathaDuel.aAlive, Number(rathaDuel.hpLeft.toFixed(1))]).toEqual(['a', 6, 810]);
    const benJson = JSON.stringify(byCiv('Bengalis'));
    expect(benJson).toContain('额外伤害减免 25% 已正式建模');
    for (const stale of ['仅按远程态结算', '可切换近战态未建模', '近战形态尚未建模', '近战态切换']) {
      expect(benJson).not.toContain(stale);
    }

    // Malians 4 production links deduplicated warnings
    const malProdLinks = [
      ...route('Malians', 'malians-light-cavalry-gbeto').evidence.links!.slice(-2),
      ...route('Malians', 'malians-farimba-cav-champ-field').evidence.links!.slice(-2),
    ];
    const malTotals: number[] = [];
    for (const link of malProdLinks) {
      const query = new URL(link.href).hash.split('?')[1] ?? '';
      const dec = decodeProduction(`?${query}`);
      expect(dec.errors).toEqual([]);
      const res = calculateProduction({ core, trees }, dec.config);
      expect([res.errors, res.warnings.length]).toEqual([[], 2]);
      malTotals.push(res.total);
    }
    expect(malTotals).toEqual([59, 77, 83, 56]);
    expect(JSON.stringify(byCiv('Malians'))).not.toContain('#1410');
  });

  it('双边 FormationText 零拆词守卫与 release-notes/1626.json 口径通过', () => {
    expect(findFormationViolations(renderFormationText('研究条目 19 项，采金 16.70 农')).length).toBeGreaterThanOrEqual(2);
    expect(findFormationViolations(renderFormationText('研究条目共 19，采金村民 16.70，预算 3000 数量由 28 升至 33'))).toEqual([]);

    const violations: string[] = [];
    for (const civName of TARGET_CIVS) {
      const civ = byCiv(civName);
      for (const text of [civ.lead, civ.source.boundary]) {
        for (const hit of findFormationViolations(renderFormationText(text))) violations.push(`${civName}: ${hit}`);
      }
      for (const r of civ.routes) {
        const texts = [
          r.title,
          r.tabHint,
          r.condition,
          r.reason,
          r.limitation,
          r.attack,
          r.defense,
          r.alternatives,
          r.evidence.scope,
          r.evidence.recognition,
          r.evidence.playtest,
          r.evidence.recordedVersion,
          ...r.required.flatMap(({ role, research }) => [role, research?.effect, research?.caveat]),
          ...(r.supplements ?? []).flatMap(({ condition, label, entities }) => [condition, label, ...entities.map(({ role }) => role)]),
          ...(r.adjustments ?? []).flatMap(({ when, text, fallback }) => [when, text, fallback]),
          ...(r.scenarios ?? []).flatMap(({ chipLabel, actionHint, title, when, summary, caveats }) => [
            chipLabel,
            actionHint,
            title,
            when,
            summary,
            ...(caveats ?? []).map(({ text }) => text),
          ]),
          ...(r.evidence.links ?? []).map(({ label }) => label),
        ].filter((v): v is string => Boolean(v));
        for (const text of texts) {
          for (const hit of findFormationViolations(renderFormationText(text))) violations.push(`${civName}/${r.id}: ${hit}`);
        }
      }
    }
    // 仅允许既有未改动路线 china-fire-lancer-tower 的历史基线条目，零新增拆词
    expect(violations.every((v) => v.startsWith('Chinese/china-fire-lancer-tower:') && v.includes('3 个') && v.includes('精锐诸葛弩'))).toBe(true);

    expect(Object.keys(releaseNote1626).sort()).toEqual(['bump', 'issue', 'summary']);
    expect(releaseNote1626.issue).toBe(1626);
    expect(releaseNote1626.bump).toBe('patch');
    expect(releaseNote1626.summary).toContain('#1626');
    expect(releaseNote1626.summary.trim().length).toBeGreaterThan(10);
  });
});
