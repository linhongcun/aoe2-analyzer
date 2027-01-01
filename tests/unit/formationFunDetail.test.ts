/**
 * 趣味阵容详情重排与信息守恒单测（issue 2698）：
 * 核对全部 10 条趣味路线共 173 项科技完整性、10 条 #/duel 链接字节长度与内容、
 * 6 条同题常规互链 / 4 条无互链、4 组超限缩编方案、渲染顺序与去重模拟限制。
 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { allFunFormationEntries, findFormationRoute } from '../../src/domain/civFormations';
import { discountedCost } from '../../src/domain/costDiscount';
import { projectFunFormation } from '../../src/domain/formationFunDuel';
import { explainGeneralGarrison } from '../../src/domain/garrison/calculate';
import { getGarrisonTechs } from '../../src/domain/garrison/techFilter';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { unitCost } from '../../src/domain/unitCost';
import { civs } from '../../src/data';
import { FormationFunDetailCard } from '../../src/features/formations/components/FormationFunDetailCard';
import { FormationModeBar } from '../../src/features/formations/components/FormationModeBar';
import { InvalidModeState } from '../../src/features/formations/components/FormationStateCards';
import { CORE_CATALOG } from './helpers/coreContext';

const PRD_ORDER_EXPECTED: readonly {
  readonly civ: string;
  readonly routeId: string;
  readonly techCount: number;
  readonly duelHrefBytes: number;
  readonly hasSameTopic: boolean;
  readonly entityTotal: number;
  readonly fixedEntity: number;
  readonly sameTopicAge?: 3 | 4;
}[] = [
  { civ: 'Malians', routeId: 'malians-fun-tigui-tc-push', techCount: 26, duelHrefBytes: 710, hasSameTopic: false, entityTotal: 47, fixedEntity: 11 },
  { civ: 'Koreans', routeId: 'koreans-fun-fire-lancer-keep', techCount: 18, duelHrefBytes: 699, hasSameTopic: true, sameTopicAge: 4, entityTotal: 37, fixedEntity: 12 },
  { civ: 'Saxons', routeId: 'saxons-fun-retainer-keep', techCount: 18, duelHrefBytes: 699, hasSameTopic: true, sameTopicAge: 4, entityTotal: 42, fixedEntity: 12 },
  { civ: 'Sicilians', routeId: 'sicilians-fun-donjon-serjeant', techCount: 19, duelHrefBytes: 713, hasSameTopic: true, sameTopicAge: 4, entityTotal: 42, fixedEntity: 12 },
  { civ: 'Bulgarians', routeId: 'bulgarians-fun-krepost-konnik', techCount: 18, duelHrefBytes: 570, hasSameTopic: true, sameTopicAge: 3, entityTotal: 31, fixedEntity: 11 },
  { civ: 'Georgians', routeId: 'georgians-fun-church-svan-monaspa', techCount: 18, duelHrefBytes: 653, hasSameTopic: true, sameTopicAge: 4, entityTotal: 27, fixedEntity: 2 },
  { civ: 'Teutons', routeId: 'teutons-fun-crenellations-tk', techCount: 16, duelHrefBytes: 540, hasSameTopic: false, entityTotal: 31, fixedEntity: 11 },
  { civ: 'Spanish', routeId: 'spanish-fun-supremacy-villagers', techCount: 15, duelHrefBytes: 661, hasSameTopic: false, entityTotal: 72, fixedEntity: 12 },
  { civ: 'Bohemians', routeId: 'bohemians-fun-hussite-fortress', techCount: 10, duelHrefBytes: 426, hasSameTopic: true, sameTopicAge: 4, entityTotal: 68, fixedEntity: 0 },
  { civ: 'Byzantines', routeId: 'byzantines-fun-greek-fire-bbt', techCount: 15, duelHrefBytes: 513, hasSameTopic: false, entityTotal: 26, fixedEntity: 2 },
];

const LIMIT_LINES = [
  '仅带我方（A 方），进 PK 后另配 B 方。',
  '不含前线施工窗口与战中维修。',
  '随机弹道掷骰时，默认单局使用固定种子，结果可能与多局均值不同。',
  '理论 2D 预览不等同实战胜率或整局收益。',
] as const;

describe('issue 2698: 趣味阵容详情信息守恒、层级顺序与 10 条链接字节核对', () => {
  it('全部 10 条路线科技合计 173 项、10 条 #/duel 链接字节与 PRD 2.4 严格一致且无重复边界文案', async () => {
    const entries = allFunFormationEntries();
    expect(entries).toHaveLength(10);

    let totalTechs = 0;
    let sameTopicCount = 0;

    for (const expected of PRD_ORDER_EXPECTED) {
      const route = findFormationRoute(expected.civ, expected.routeId);
      expect(route, expected.routeId).toBeDefined();
      const sameTopicRoute = route!.sameTopicRouteId ? findFormationRoute(expected.civ, route!.sameTopicRouteId) : undefined;
      expect(Boolean(sameTopicRoute), `${expected.civ} sameTopic`).toBe(expected.hasSameTopic);
      if (expected.sameTopicAge) expect(sameTopicRoute?.age).toBe(expected.sameTopicAge);
      if (sameTopicRoute) sameTopicCount++;

      const preview = await projectFunFormation(expected.civ, route!, CORE_CATALOG);
      expect(preview.aTechIds.length, `${expected.civ} techCount`).toBe(expected.techCount);
      expect(preview.aTechNames.length, `${expected.civ} techNames`).toBe(expected.techCount);
      expect(preview.entityCounts.entityTotal, `${expected.civ} entityTotal`).toBe(expected.entityTotal);
      expect(preview.fixedEntityCount, `${expected.civ} fixedEntity`).toBe(expected.fixedEntity);
      totalTechs += preview.aTechNames.length;

      const fullHashHref = `#${preview.duelHref}`;
      expect(Buffer.byteLength(fullHashHref, 'utf8'), `${expected.civ} duelHref bytes`).toBe(expected.duelHrefBytes);
      const params = new URL(`https://test.local${preview.duelHref}`).searchParams;
      expect(params.get('ma'), `${expected.civ} ma`).toBeTruthy();
      expect(params.get('mb'), `${expected.civ} mb`).toBeNull();
      const decoded = decodeMixedDuel(params);
      expect(decoded.bPending, `${expected.civ} bPending`).toBe(true);
      expect(decoded.errors, `${expected.civ} decode errors`).toEqual([]);

      const civZh = civs.find((c) => c.en === expected.civ)?.zh ?? expected.civ;
      const html = renderToStaticMarkup(
        createElement(
          StaticRouter,
          { location: `/formations?civ=${expected.civ}&mode=fun&route=${expected.routeId}` },
          createElement(FormationFunDetailCard, {
            civ: expected.civ,
            civZh,
            preview,
            catalog: CORE_CATALOG,
            sameTopicRoute,
            rawNParam: null,
            onCommitFieldCount: () => {},
          }),
        ),
      );

      // 阅读顺序：标题 -> 何时好玩 -> 怕什么与应对 -> 模拟限制 -> 试打按钮 -> 默认收起科技 -> 延伸节奏/进阶/互链
      const idxTitle = html.indexOf('data-testid="fm-fun-detail-title"');
      const idxWhen = html.indexOf('data-testid="fm-fun-when"');
      const idxWeakness = html.indexOf('data-testid="fm-fun-weakness"');
      const idxLimits = html.indexOf('data-testid="fm-fun-sim-limits"');
      const idxDuelBtn = html.indexOf('data-testid="fm-fun-duel-link"');
      const idxTechDetails = html.indexOf('data-testid="fm-fun-tech-details"');
      const idxKeep = html.indexOf('data-testid="fm-fun-keep"');
      const idxNext = html.indexOf('data-testid="fm-fun-next"');

      expect(idxTitle).toBeGreaterThan(-1);
      expect(idxWhen).toBeGreaterThan(idxTitle);
      expect(idxWeakness).toBeGreaterThan(idxWhen);
      expect(idxLimits).toBeGreaterThan(idxWeakness);
      expect(idxDuelBtn).toBeGreaterThan(idxLimits);
      expect(idxTechDetails).toBeGreaterThan(idxDuelBtn);
      expect(idxKeep).toBeGreaterThan(idxTechDetails);
      expect(idxNext).toBeGreaterThan(idxKeep);

      // 科技默认收起（无 open 属性）且包含完整原序名称
      const detailsTag = html.slice(idxTechDetails, html.indexOf('>', idxTechDetails) + 1);
      expect(detailsTag, `${expected.civ} details closed by default`).not.toMatch(/\bopen(?:=|\b)/);
      expect(html).toContain('与单位 PK「帝王满科」同源');
      for (const name of preview.aTechNames) {
        expect(html, `${expected.civ} tech ${name}`).toContain(name);
      }

      // 模拟限制只出现一次，页尾无旧重复「模型边界：」段落
      expect(html).toContain('本次 2D 试打限制');
      expect(html).toContain('aria-describedby="fm-fun-sim-limits"');
      for (const line of LIMIT_LINES) {
        expect(html.split(line).length - 1, `${expected.civ} limit line once: ${line}`).toBe(1);
      }
      expect(html).not.toContain('模型边界：');

      // 40 段原文保留 + 波希米亚 0.7 格包裹 .num.nw
      if (expected.civ === 'Bohemians') {
        expect(html).toContain('<span class="num nw">0.7 格</span>');
        expect(html).toContain('data-testid="fm-fun-chem-note"');
      }
      if (sameTopicRoute) {
        expect(html).toContain('data-testid="fm-fun-same-topic-link"');
        expect(html).toContain(sameTopicRoute.age === 3 ? '城堡时代' : '帝王时代');
      } else {
        expect(html).not.toContain('data-testid="fm-fun-same-topic-link"');
      }
    }

    expect(totalTechs).toBe(173);
    expect(sameTopicCount).toBe(6);
  });

  it('4 条代表样本超 120 实体警示与缩编双分支仍置于模拟限制之后、科技清单之前', async () => {
    const samples = [
      { civ: 'Malians', routeId: 'malians-fun-tigui-tc-push', n: 115, expectedTotal: 126, expectedAfter: 109, expectedRows: [48, 61], hasBuildings: true },
      { civ: 'Koreans', routeId: 'koreans-fun-fire-lancer-keep', n: 115, expectedTotal: 127, expectedAfter: 108, expectedRows: [108], hasBuildings: true },
      { civ: 'Georgians', routeId: 'georgians-fun-church-svan-monaspa', n: 120, expectedTotal: 122, expectedAfter: 118, expectedRows: [118], hasBuildings: true },
      { civ: 'Bohemians', routeId: 'bohemians-fun-hussite-fortress', n: 200, expectedTotal: 200, expectedAfter: 120, expectedRows: [88, 25, 7], hasBuildings: false },
    ] as const;

    for (const s of samples) {
      const route = findFormationRoute(s.civ, s.routeId)!;
      const preview = await projectFunFormation(s.civ, route, CORE_CATALOG, s.n);
      expect(preview.entityCounts.entityTotal, s.civ).toBe(s.expectedTotal);
      expect(preview.overSim2dCap, s.civ).toBe(true);
      expect(preview.scalePlan.afterTotal, s.civ).toBe(s.expectedAfter);
      expect(preview.scalePlan.afterRows.map((r) => r.qty), s.civ).toEqual([...s.expectedRows]);

      const civZh = civs.find((c) => c.en === s.civ)?.zh ?? s.civ;
      const html = renderToStaticMarkup(
        createElement(
          StaticRouter,
          { location: `/formations?civ=${s.civ}&mode=fun&route=${s.routeId}&n=${s.n}` },
          createElement(FormationFunDetailCard, {
            civ: s.civ,
            civZh,
            preview,
            catalog: CORE_CATALOG,
            rawNParam: String(s.n),
            onCommitFieldCount: () => {},
          }),
        ),
      );
      const idxLimits = html.indexOf('data-testid="fm-fun-sim-limits"');
      const idxWarn = html.indexOf('data-testid="fm-fun-over-cap-warn"');
      const idxScaleBtn = html.indexOf('data-testid="fm-fun-scale-preview-btn"');
      const idxAnalytic = html.indexOf('data-testid="fm-fun-duel-analytic-link"');
      const idxTech = html.indexOf('data-testid="fm-fun-tech-details"');

      expect(idxWarn).toBeGreaterThan(idxLimits);
      expect(idxScaleBtn).toBeGreaterThan(idxWarn);
      expect(idxAnalytic).toBeGreaterThan(idxScaleBtn);
      expect(idxTech).toBeGreaterThan(idxAnalytic);
      if (s.hasBuildings) expect(html).toContain('快速解析不模拟建筑');
      else expect(html).not.toContain('快速解析不模拟建筑');
    }
  });
});

describe('issue 2744: FormationModeBar 趣味合集本页隐藏同名自链接', () => {
  const renderBar = (location: string, activeMode: 'standard' | 'fun', activeCivEn?: string) =>
    renderToStaticMarkup(
      createElement(StaticRouter, { location }, createElement(FormationModeBar, { activeMode, activeCivEn })),
    );

  it('mode=fun 无文明（默认、合法/非法 funCategory 及空串）隐藏自链接并保留双轨切换', () => {
    const cases = [
      { location: '/formations?mode=fun', civ: undefined },
      { location: '/formations?mode=fun&funCategory=tower-push', civ: undefined },
      { location: '/formations?mode=fun&funCategory=invalid', civ: undefined },
      { location: '/formations?mode=fun', civ: '' },
    ] as const;

    for (const c of cases) {
      const html = renderBar(c.location, 'fun', c.civ);
      expect(html, c.location).not.toContain('data-testid="fm-fun-collection-entry"');
      expect(html, c.location).toContain('data-testid="fm-mode-standard"');
      expect(html, c.location).toContain('data-testid="fm-mode-fun"');
      expect(html, c.location).toMatch(/data-testid="fm-mode-fun"[^>]*aria-current="page"|aria-current="page"[^>]*data-testid="fm-mode-fun"/);
      expect(html.match(/<a\b/g)?.length, c.location).toBe(2);
    }
  });

  it('常规默认/单文明、未收录文明空态与单文明趣味详情均保留合集入口，非法模式保留独立恢复入口', () => {
    const cases = [
      { location: '/formations', mode: 'standard' as const, civ: undefined, standardHref: '/formations', funHref: '/formations?mode=fun' },
      { location: '/formations?civ=Franks', mode: 'standard' as const, civ: 'Franks', standardHref: '/formations?civ=Franks', funHref: '/formations?civ=Franks&amp;mode=fun' },
      { location: '/formations?civ=Franks&mode=fun', mode: 'fun' as const, civ: 'Franks', standardHref: '/formations?civ=Franks', funHref: '/formations?civ=Franks&amp;mode=fun' },
      { location: '/formations?civ=Koreans&mode=fun', mode: 'fun' as const, civ: 'Koreans', standardHref: '/formations?civ=Koreans', funHref: '/formations?civ=Koreans&amp;mode=fun' },
    ];

    for (const c of cases) {
      const html = renderBar(c.location, c.mode, c.civ);
      expect(html, c.location).toContain('data-testid="fm-fun-collection-entry"');
      expect(html, c.location).toContain('href="/formations?mode=fun"');
      expect(html, c.location).toContain('data-testid="fm-mode-standard"');
      expect(html, c.location).toContain('data-testid="fm-mode-fun"');
      expect(html, c.location).toContain(`href="${c.standardHref}"`);
      expect(html, c.location).toContain(`href="${c.funHref}"`);
      expect(html.match(/<a\b/g)?.length, c.location).toBe(3);
    }

    const invalidHtml = renderToStaticMarkup(
      createElement(StaticRouter, { location: '/formations?mode=invalid' }, createElement(InvalidModeState)),
    );
    expect(invalidHtml).toContain('data-testid="fm-recover-fun"');
    expect(invalidHtml).toContain('href="/formations?mode=fun"');
  });
});

describe('issue 2774: 趣味阵地建筑折后参考价与驻军文案核对', () => {
  it('unitCost(...).discount.cost 与 discountedCost(...).cost 在 56×9×4 = 2,016 次对照中完全相等且可建折价 30 组', () => {
    const bids = [109, 79, 234, 235, 236, 82, 1251, 1665, 1806];
    let total = 0;
    let buildable = 0;
    const byCiv: Record<string, number> = {};
    for (const c of civs) {
      for (const bid of bids) {
        const b = CORE_CATALOG.core.buildingById[bid]!;
        for (const age of [1, 2, 3, 4] as const) {
          total += 1;
          const viaUnitCost = unitCost(b, c.en, age).discount.cost;
          const viaDiscounted = discountedCost(b, c.en, age).cost;
          expect(viaUnitCost, `${c.en}-${bid}-A${age}`).toEqual(viaDiscounted);
          if (b.civs.includes(c.en) && b.age <= age) {
            buildable += 1;
            if (JSON.stringify(viaUnitCost) !== JSON.stringify(b.cost)) {
              byCiv[c.en] = (byCiv[c.en] ?? 0) + 1;
            }
          }
        }
      }
    }
    expect(total).toBe(2016);
    expect(buildable).toBe(668);
    expect(byCiv).toEqual({ Britons: 2, Bulgarians: 4, Franks: 2, Incas: 12, Malians: 10 });
  });

  it('全部 10 条路线 15 槽仅输出正值折后价，马里 TC 为 234 木 / 100 石且零值键不输出', async () => {
    let slotCount = 0;
    let discountedSlots = 0;
    for (const { civ, route } of allFunFormationEntries()) {
      const preview = await projectFunFormation(civ, route, CORE_CATALOG);
      expect(preview.buildings.length).toBe(route.duelBuildings?.length ?? 0);
      for (const slot of preview.buildings) {
        slotCount += 1;
        const raw = CORE_CATALOG.core.buildingById[slot.bid]!;
        const expectedPositive: Record<string, number> = {};
        for (const [k, v] of Object.entries(unitCost(raw, civ, route.age).discount.cost)) {
          if (typeof v === 'number' && v > 0) expectedPositive[k] = v;
        }
        expect(slot.baseCost, `${civ}-${route.id}-${slot.bid}`).toEqual(expectedPositive);
        for (const val of Object.values(slot.baseCost)) expect(val).toBeGreaterThan(0);
        const rawPositive: Record<string, number> = {};
        for (const [k, v] of Object.entries(raw.cost)) {
          if (typeof v === 'number' && v > 0) rawPositive[k] = v;
        }
        if (JSON.stringify(slot.baseCost) !== JSON.stringify(rawPositive)) {
          discountedSlots += 1;
          expect([civ, route.id, slot.bid]).toEqual(['Malians', 'malians-fun-tigui-tc-push', 109]);
          expect(slot.baseCost).toEqual({ Wood: 234, Stone: 100 });
        }
        if ((civ === 'Teutons' && slot.bid === 82) || (civ === 'Byzantines' && slot.bid === 236)) {
          expect(slot.baseCost).not.toHaveProperty('Wood');
        }
      }
    }
    expect(slotCount).toBe(15);
    expect(discountedSlots).toBe(1);
  });

  it('西西里城楼与保加利亚营垒趣味阵地 when 文案精确匹配 explainGeneralGarrison 实算', async () => {
    const sicRoute = findFormationRoute('Sicilians', 'sicilians-fun-donjon-serjeant')!;
    const bulRoute = findFormationRoute('Bulgarians', 'bulgarians-fun-krepost-konnik')!;
    expect(sicRoute.when).toBe('两座前线城楼各驻五名劲弩手补强齐射（满科单楼七箭，满驻十名十一箭），配三十名精锐萨金特卫兵顶前线抗伤。');
    expect(bulRoute.when).toBe('前线营垒自带五箭，驻十名精锐保加利亚骑兵作伏兵（不增弹）待爆楼弹出接战，马镫大幅提升攻速。');

    const sicPrev = await projectFunFormation('Sicilians', sicRoute, CORE_CATALOG);
    const bulPrev = await projectFunFormation('Bulgarians', bulRoute, CORE_CATALOG);
    const donjon = CORE_CATALOG.core.buildingById[1665]!;
    const krepost = CORE_CATALOG.core.buildingById[1251]!;

    const sicAvail = new Set(getGarrisonTechs(CORE_CATALOG, donjon, { civ: 'Sicilians', age: 4, techs: [], rows: [{ unitId: 492, count: '5', entry: 'enter' }] }).map((t) => t.id));
    const sicTechs = sicPrev.aTechIds.filter((id) => sicAvail.has(id));
    const sic5 = explainGeneralGarrison(CORE_CATALOG, donjon, { civ: 'Sicilians', age: 4, techs: sicTechs, rows: [{ unitId: 492, count: '5', entry: 'enter' }] });
    const sic10 = explainGeneralGarrison(CORE_CATALOG, donjon, { civ: 'Sicilians', age: 4, techs: sicTechs, rows: [{ unitId: 492, count: '10', entry: 'enter' }] });
    expect([sic5.errors, sic5.totalProjectiles, sic5.maxProjectiles]).toEqual([[], 7, 12]);
    expect([sic10.errors, sic10.totalProjectiles, sic10.maxProjectiles]).toEqual([[], 11, 12]);

    const bulAvail = new Set(getGarrisonTechs(CORE_CATALOG, krepost, { civ: 'Bulgarians', age: 4, techs: [], rows: [{ unitId: 1227, count: '10', entry: 'enter' }] }).map((t) => t.id));
    const bulTechs = bulPrev.aTechIds.filter((id) => bulAvail.has(id));
    const bul10 = explainGeneralGarrison(CORE_CATALOG, krepost, { civ: 'Bulgarians', age: 4, techs: bulTechs, rows: [{ unitId: 1227, count: '10', entry: 'enter' }] });
    expect([bul10.errors, bul10.totalProjectiles, bul10.maxProjectiles, bul10.garrisonPower]).toEqual([[], 5, 21, 0]);
  });
});
