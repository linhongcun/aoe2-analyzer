import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { buildingAge } from '../../src/domain/availabilityAge';
import { buildingBase, buildingSimTechs, simulateBuilding } from '../../src/domain/buildingSim';
import {
  calculateConstruction,
  CONSTRUCTION_DATA,
  constructionShapeUnlockChain,
  DEFAULT_CONSTRUCTION,
  type ConstructionContext,
} from '../../src/domain/construction';
import { bonusAffects, civBonuses } from '../../src/domain/civBonus';
import { TEAM_BUILDING_BONUSES } from '../../src/domain/effects';
import { makeSimContext, type SimContext } from '../../src/domain/simulator';
import BuildingSimulator from '../../src/features/buildings/components/BuildingSimulator';

const visible = (html: string) => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

const TC_BASIS_TEXT =
  '单个村民建造城镇中心的基础工期为 150 秒，黑暗时代按首座计算，封建时代库曼按增建、其余文明按首座，城堡时代起均按增建计算。';

let simCtx: SimContext;
let conCtx: ConstructionContext;

function renderSim(buildingId: number, search: string): string {
  const b = CORE.buildingById[buildingId]!;
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [`/building/${buildingId}${search}`] },
      createElement(Routes, null, createElement(Route, { path: '/building/:id', element: createElement(BuildingSimulator, { b }) })),
    ),
  );
}

function btRowHtml(html: string): string {
  return html.match(/<tr><td>(?:(?!<\/tr>)[\s\S])*?建造时间<\/td>((?:(?!<\/tr>)[\s\S])*?)<\/tr>/)?.[1] ?? '';
}

describe('建筑施工工期单源对齐（#2764）：养鱼场、罗马建造工与城镇中心', () => {
  beforeAll(async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    simCtx = makeSimContext(core.techs, trees);
    conCtx = { core, trees };
  });

  it('养鱼场 199 全 56 国 × 3 时代（168 组）：不含脚踏起重机，强传 54 与玛雅加成均恒为 40s', () => {
    const fishTrap = CORE.buildingById[199]!;
    let checks = 0;
    for (const c of civs) {
      expect(buildingSimTechs(simCtx, fishTrap, c.en).some((x) => x.t.id === 54), c.en).toBe(false);
      for (const age of [2, 3, 4]) {
        checks++;
        expect(simulateBuilding(simCtx, fishTrap, c.en, age, new Set()).bt, `${c.en}/a${age}/empty`).toBe(40);
        expect(simulateBuilding(simCtx, fishTrap, c.en, age, new Set([54])).bt, `${c.en}/a${age}/t54`).toBe(40);
      }
    }
    const mayanB1 = civBonuses(civs.find((c) => c.en === 'Mayans')!)[1]!;
    expect(bonusAffects(mayanB1, conCtx.core.units, conCtx.core.buildings).flatMap((g) => g.rows.flatMap((r) => r.buildings.map((b) => b.id)))).not.toContain(199);
    expect(checks).toBe(168);
  });

  it('全 56 国 × 37 村民建筑 × 合法 (age, T54) 共 6,072 组与 calculateConstruction 对账（6,017 直对 + 55 非库曼封建 TC 守卫）', () => {
    const villagerBuildings = CORE.buildings.filter((b) => b.id !== 199);
    expect(villagerBuildings).toHaveLength(37);
    let total = 0;
    let directCount = 0;
    let blockedTcCount = 0;
    let maxDiff = 0;
    let romansDirect = 0;
    let romansSimulated = 0;
    const romansSet = new Set<number>();

    for (const c of civs) {
      const civData = CONSTRUCTION_DATA.civs[c.en]!;
      const autoRules = civData.automatic;
      for (const b of villagerBuildings) {
        if (!b.civs.includes(c.en)) continue;
        const minAge = buildingAge(b, c.en, conCtx.trees);
        const canT54 = buildingSimTechs(simCtx, b, c.en).some((x) => x.t.id === 54);
        const unlockChain = constructionShapeUnlockChain(conCtx, b.id);
        for (let age = minAge; age <= 4; age++) {
          if (c.en === 'Romans') {
            romansSet.add(b.id);
            romansSimulated++;
          }
          const t54States = canT54 && age >= 3 ? [false, true] : [false];
          for (const useT54 of t54States) {
            total++;
            const sel = useT54 ? new Set([54]) : new Set<number>();
            const simBt = simulateBuilding(simCtx, b, c.en, age, sel).bt;
            const hasTownCenter = b.id !== 109 || age >= 3 || (age === 2 && c.en === 'Cumans');

            if (b.id === 109 && age === 2 && c.en !== 'Cumans') {
              blockedTcCount++;
              expect(useT54).toBe(false);
              const blockedFalse = calculateConstruction(conCtx, { ...DEFAULT_CONSTRUCTION, buildingId: 109, civ: c.en, age: 2, hasTownCenter: false, techs: [] });
              const blockedTrue = calculateConstruction(conCtx, { ...DEFAULT_CONSTRUCTION, buildingId: 109, civ: c.en, age: 2, hasTownCenter: true, techs: [] });
              expect(blockedFalse.errors.length, `${c.en}/false`).toBeGreaterThan(0);
              expect(blockedTrue.errors.length, `${c.en}/true`).toBeGreaterThan(0);
              const darkCon = calculateConstruction(conCtx, { ...DEFAULT_CONSTRUCTION, buildingId: 109, civ: c.en, age: 1, hasTownCenter: false, techs: [] });
              expect(darkCon.errors, c.en).toEqual([]);
              expect(Math.abs(simBt - darkCon.single!), c.en).toBeLessThanOrEqual(0.1);
              const badFeudalRules = autoRules.filter(
                (r) => r.requires.includes(101) && !r.requires.includes(722) && r.commands.some((cmd) => cmd.C === 13 || cmd.C === 101),
              );
              expect(badFeudalRules, c.en).toEqual([]);
            } else {
              directCount++;
              if (c.en === 'Romans' && !useT54) romansDirect++;
              const con = calculateConstruction(conCtx, {
                ...DEFAULT_CONSTRUCTION,
                buildingId: b.id,
                civ: c.en,
                age,
                hasTownCenter,
                techs: [...unlockChain, ...(useT54 ? [54] : [])],
              });
              expect(con.errors, `${c.en}/b${b.id}/a${age}/t54=${useT54}`).toEqual([]);
              const diff = Math.abs(simBt - con.single!);
              if (diff > maxDiff) maxDiff = diff;
              expect(diff, `${c.en}/b${b.id}/a${age}/t54=${useT54}: sim=${simBt} con=${con.single}`).toBeLessThanOrEqual(0.1);
            }
          }
        }
      }
    }

    expect([total, directCount, blockedTcCount]).toEqual([6072, 6017, 55]);
    expect(maxDiff).toBeLessThanOrEqual(0.1);
    expect([romansSet.size, romansDirect, romansSimulated]).toEqual([26, 78, 79]);
  });

  it('关键文明抽检与团队开关对城镇中心 109 零额外漂移', () => {
    const tc = CORE.buildingById[109]!;
    expect(buildingBase(tc).bt).toBe(150);

    expect([1, 2, 3, 4].map((age) => simulateBuilding(simCtx, tc, 'Romans', age, new Set()).bt)).toEqual([142.9, 142.9, 142.9, 142.9]);
    expect([
      simulateBuilding(simCtx, CORE.buildingById[82]!, 'Romans', 3, new Set()).bt,
      simulateBuilding(simCtx, CORE.buildingById[12]!, 'Romans', 1, new Set()).bt,
      simulateBuilding(simCtx, CORE.buildingById[45]!, 'Romans', 1, new Set()).bt,
      simulateBuilding(simCtx, CORE.buildingById[70]!, 'Romans', 1, new Set()).bt,
      simulateBuilding(simCtx, CORE.buildingById[276]!, 'Romans', 4, new Set()).bt,
    ]).toEqual([190.5, 47.6, 33.3, 23.8, 3333.3]);

    expect([1, 2, 3, 4].map((age) => simulateBuilding(simCtx, tc, 'Sicilians', age, new Set()).bt)).toEqual([150, 150, 75, 75]);
    expect([1, 2, 3, 4].map((age) => simulateBuilding(simCtx, tc, 'Cumans', age, new Set()).bt)).toEqual([150, 270, 150, 150]);
    expect([1, 2, 3, 4].map((age) => simulateBuilding(simCtx, tc, 'Spanish', age, new Set()).bt)).toEqual([150, 150, 115.4, 115.4]);
    expect(simulateBuilding(simCtx, CORE.buildingById[276]!, 'Spanish', 4, new Set()).bt).toBe(2916.7);

    expect([
      simulateBuilding(simCtx, CORE.buildingById[70]!, 'Wu', 1, new Set()).bt,
      simulateBuilding(simCtx, CORE.buildingById[70]!, 'Wu', 3, new Set([54])).bt,
    ]).toEqual([12.5, 10.4]);

    const t54Civs = civs.filter((c) => buildingSimTechs(simCtx, tc, c.en).some((x) => x.t.id === 54));
    expect(t54Civs).toHaveLength(36);
    for (const c of t54Civs) {
      const expected = c.en === 'Spanish' ? 96.2 : c.en === 'Sicilians' ? 62.5 : c.en === 'Romans' ? 119 : 125;
      expect(simulateBuilding(simCtx, tc, c.en, 3, new Set([54])).bt, `${c.en}/a3`).toBe(expected);
      expect(simulateBuilding(simCtx, tc, c.en, 4, new Set([54])).bt, `${c.en}/a4`).toBe(expected);
    }

    const allTeam = new Set(TEAM_BUILDING_BONUSES.map((_, i) => i));
    let tcCombos = 0;
    for (const c of civs) {
      const canT54 = buildingSimTechs(simCtx, tc, c.en).some((x) => x.t.id === 54);
      for (const age of [1, 2, 3, 4]) {
        for (const useT54 of canT54 && age >= 3 ? [false, true] : [false]) {
          tcCombos++;
          const sel = useT54 ? new Set([54]) : new Set<number>();
          expect(simulateBuilding(simCtx, tc, c.en, age, sel, allTeam).bt, `${c.en}/a${age}/t54=${useT54}`).toBe(
            simulateBuilding(simCtx, tc, c.en, age, sel).bt,
          );
        }
      }
    }
    expect(tcCombos).toBe(296);
  });

  it('BuildingSimulator SSR：sim-tc-basis 文案位置、非 TC 不渲染与 SimPanelStats 差值展示', () => {
    const unselected = renderSim(109, '?tab=sim');
    expect(unselected).toContain('data-t="sim-tc-basis"');
    expect(unselected).toContain('<span class="num nw">150 秒</span>');
    expect(visible(unselected.match(/<p[^>]*data-t="sim-tc-basis"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? '')).toBe(TC_BASIS_TEXT);
    expect(unselected.indexOf('class="bd-sim-inline-picker"')).toBeLessThan(unselected.indexOf('data-t="sim-tc-basis"'));
    expect(unselected).not.toContain('data-t="sim-headings"');

    const nonTc = renderSim(82, '?tab=sim&civ=Romans&age=3');
    expect(nonTc).not.toContain('data-t="sim-tc-basis"');
    expect(visible(btRowHtml(nonTc))).toContain('190.5s');

    const cases: [string, string, string | null][] = [
      ['?tab=sim&civ=Britons&age=3&profile=base', '150s', null],
      ['?tab=sim&civ=Spanish&age=1&profile=base', '150s', null],
      ['?tab=sim&civ=Sicilians&age=3&profile=base', '150s -75', 'up'],
      ['?tab=sim&civ=Cumans&age=2&profile=base', '150s +120', 'dn'],
      ['?tab=sim&civ=Spanish&age=3&profile=base', '150s -34.6', 'up'],
    ];
    for (const [search, expectedBase, deltaCls] of cases) {
      const html = renderSim(109, search);
      const noticeIdx = html.indexOf('data-t="sim-tc-basis"');
      const headingsIdx = html.indexOf('data-t="sim-headings"');
      expect(noticeIdx, search).toBeGreaterThan(-1);
      expect(noticeIdx, search).toBeLessThan(headingsIdx);
      expect(visible(html.match(/<p[^>]*data-t="sim-tc-basis"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? ''), search).toBe(TC_BASIS_TEXT);
      const row = btRowHtml(html);
      expect(row, search).not.toContain('100s +50');
      expect(visible(row), search).toContain(expectedBase);
      if (deltaCls) expect(row, search).toContain(`class="${deltaCls}`);
      else expect(row, search).not.toMatch(/class="(?:up|dn)/);
    }
  });
});
