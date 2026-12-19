import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports } from '../../scripts/check-layers.mjs';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { buildSimResearchPrices, formatSimResearchPricesJson, isPureVariableIncrease } from '../../scripts/sim_research_prices_lib';
import { civs } from '../../src/data';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { CORE } from '../../src/data/core';
import { SIM_RESEARCH_PRICES, type SimResearchPricesData } from '../../src/data/simResearchPrices';
import { addArmyCost, ARMY_RES, researchPrice } from '../../src/domain/armyResearchRules';
import { buildingSimTechs } from '../../src/domain/buildingSim';
import { applicableTrainingTechs } from '../../src/domain/duelTrainingCost';
import { applicableSimCostTechs, mergeSimCostTechs } from '../../src/domain/simEffectiveCost';
import {
  baseStats,
  detectOrderConflicts,
  formatBaseCostText,
  quoteSimTechPrice,
  simTechs,
  summarizeSimResearch,
  totalCost,
} from '../../src/domain/simulator';
import type { Cost } from '../../src/domain/types';
import SimPanel from '../../src/shared/ui/sim/SimPanel';
import { SIM_CTX as ctx } from './helpers/coreContext';

const execFileAsync = promisify(execFile);
const viteNodeBin = resolve('node_modules/.bin', process.platform === 'win32' ? 'vite-node.cmd' : 'vite-node');
const visible = (html: string) => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const costTuple = (c: Cost | null | undefined) => ARMY_RES.map((r) => c?.[r] ?? 0);
const availOf = (ids: number[]) => ids.map((id) => ({ t: CORE.techById[id]!, ef: null }));

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('科技模拟器同源研究费用计算', () => {
  it('全站 56 文明 × 全目录单位/PK/建筑模拟器科技池 × 时代 1-4 与 researchPrice() 零偏差对账', () => {
    const affectedCivs = new Set<string>();
    const checkableDiffPairs = new Set<string>();
    const unitCheckablePairs = new Set<string>();
    const bldgCheckablePairs = new Set<string>();
    const renderedDiffPairs = new Set<string>();
    const unitRenderedPairs = new Set<string>();
    const bldgRenderedPairs = new Set<string>();
    const freePairs = new Set<string>();
    const decimalPairs = new Set<string>();
    const variableIncreases: string[] = [];
    const passiveUnverified: string[] = [];

    for (const { en: civEn } of civs) {
      const unitCheckable = new Set<number>();
      const unitRendered = new Set<number>();
      for (const u of CORE.units) {
        if (!u.civs.includes(civEn)) continue;
        const simCost = applicableSimCostTechs(ctx, u, civEn);
        const simCostIds = new Set(simCost.map((x) => x.tech.id));
        for (const item of mergeSimCostTechs(simTechs(ctx, u, civEn), simCost)) {
          unitRendered.add(item.t.id);
          if (item.ef || simCostIds.has(item.t.id)) unitCheckable.add(item.t.id);
        }
        for (const item of applicableTrainingTechs(ctx, u, civEn, 4)) {
          unitRendered.add(item.tech.id);
          unitCheckable.add(item.tech.id);
        }
      }
      const bldgCheckable = new Set<number>();
      const bldgRendered = new Set<number>();
      for (const b of CORE.buildings) {
        if (!b.civs.includes(civEn)) continue;
        const simCost = applicableSimCostTechs(ctx, b, civEn);
        const simCostIds = new Set(simCost.map((x) => x.tech.id));
        for (const item of mergeSimCostTechs(buildingSimTechs(ctx, b, civEn), simCost)) {
          bldgRendered.add(item.t.id);
          if (item.ef || simCostIds.has(item.t.id)) bldgCheckable.add(item.t.id);
        }
      }

      const allTechIds = new Set<number>([...unitRendered, ...bldgRendered]);
      const avail = availOf([...allTechIds]);
      for (const age of [1, 2, 3, 4] as const) {
        const expectedTotal: Cost = {};
        const sel = new Set<number>();
        for (const tid of allTechIds) {
          const tech = CORE.techById[tid]!;
          const ref = researchPrice(ARMY_RESEARCH, civEn, age, tid, new Set([tid]), new Set());
          const got = quoteSimTechPrice(tech, civEn, age);
          if (!ref.cost) {
            passiveUnverified.push(`${civEn}:${age}:${tid}`);
            expect([got.state, got.cost]).toEqual(['unverified', null]);
            continue;
          }
          if (isPureVariableIncrease(ref.cost, tech.cost)) {
            if (age === 4) variableIncreases.push(`${civEn}:${tid}`);
            expect([got.state, costTuple(got.cost)]).toEqual(['normal', costTuple(tech.cost)]);
            sel.add(tid);
            addArmyCost(expectedTotal, tech.cost);
            continue;
          }
          expect(costTuple(got.cost)).toEqual(costTuple(ref.cost));
          expect(got.state === 'free').toBe(ref.free || ref.zero);
          sel.add(tid);
          addArmyCost(expectedTotal, ref.cost);

          if (age === 4 && (ARMY_RES.some((r) => (ref.cost![r] ?? 0) !== (tech.cost[r] ?? 0)) || ref.free || ref.zero)) {
            const pairKey = `${civEn}:${tid}`;
            affectedCivs.add(civEn);
            renderedDiffPairs.add(pairKey);
            if (unitRendered.has(tid)) unitRenderedPairs.add(pairKey);
            if (bldgRendered.has(tid)) bldgRenderedPairs.add(pairKey);
            if (unitCheckable.has(tid)) unitCheckablePairs.add(pairKey);
            if (bldgCheckable.has(tid)) bldgCheckablePairs.add(pairKey);
            if (unitCheckable.has(tid) || bldgCheckable.has(tid)) checkableDiffPairs.add(pairKey);
            if (ref.free || ref.zero) freePairs.add(pairKey);
            if (got.hasDecimal) decimalPairs.add(pairKey);
          }
        }
        expect(costTuple(summarizeSimResearch(avail, sel, civEn, age).cost), `${civEn} age ${age}`).toEqual(costTuple(expectedTotal));
      }
    }

    expect([passiveUnverified, variableIncreases, affectedCivs.size]).toEqual([[], ['Burgundians:755'], 24]);
    expect(checkableDiffPairs.size).toBeGreaterThanOrEqual(132);
    expect(unitCheckablePairs.size).toBeGreaterThanOrEqual(110);
    expect(bldgCheckablePairs.size).toBeGreaterThanOrEqual(37);
    expect(renderedDiffPairs.size).toBeGreaterThanOrEqual(151);
    expect(unitRenderedPairs.size).toBeGreaterThanOrEqual(115);
    expect(bldgRenderedPairs.size).toBeGreaterThanOrEqual(55);
    expect(freePairs.size).toBeGreaterThanOrEqual(25);
    expect(decimalPairs.size).toBeGreaterThanOrEqual(47);
  });

  it('核心锚点、时代联动、边界反例与波希米亚 785 顺序冲突', () => {
    const itChem = quoteSimTechPrice(CORE.techById[47]!, 'Italians', 4);
    expect([itChem.state, costTuple(itChem.cost), formatBaseCostText(itChem.baseCost)]).toEqual(['discounted', [225, 0, 150, 0], '300 食物 / 200 黄金']);

    const it868Ids = [437, 199, 211, 200, 212, 201, 219, 47];
    const castleIds = [47, 50, 51, 199, 200, 201, 322, 380];
    const hussarIds = [435, 39, 67, 81, 68, 82, 75, 80];
    const anchorRows: readonly [string, number, number[], number[], number, number?][] = [
      ['Italians', 4, it868Ids, [1625, 250, 900, 0], 415, 0],
      ['Italians', 4, castleIds, [1575, 281.25, 575, 75], 390, 2],
      ['Chinese', 4, castleIds, [1615, 318.75, 552.5, 85], 390, 3],
      ['Chinese', 4, it868Ids, [1445, 212.5, 807.5, 0], 415, 4],
      ['Chinese', 3, [437, 199, 211, 200, 212], [765, 225, 270, 0], 205],
      ['Chinese', 2, [199, 211], [190, 0, 47.5, 0], 70],
      ['Magyars', 4, hussarIds, [1050, 0, 450, 0], 495],
      ['Spanish', 4, hussarIds, [1695, 0, 100, 0], 495],
      ['Burgundians', 4, [39, 67, 81, 68, 82, 75, 80], [1470, 0, 695, 0], 445],
      ['Italians', 4, [373, 374, 375, 908], [1087.5, 75, 675, 0], 220, 1],
    ];
    for (const [civEn, age, ids, wantCost, wantTime, wantDec] of anchorRows) {
      const s = summarizeSimResearch(availOf(ids), new Set(ids), civEn, age);
      expect(costTuple(s.cost), `${civEn} a${age}`).toEqual(wantCost);
      expect(s.time, `${civEn} a${age}`).toBe(wantTime);
      if (wantDec !== undefined) expect(s.decimalCount, `${civEn} a${age}`).toBe(wantDec);
    }
    expect(costTuple(totalCost(availOf(it868Ids), new Set(it868Ids), 'Italians', 4).baseCost)).toEqual([1700, 250, 950, 0]);
    expect([1, 2, 3, 4].map((age) => quoteSimTechPrice(CORE.techById[22]!, 'Chinese', age).cost?.Gold)).toEqual([50, 47.5, 45, 42.5]);

    for (const tid of [67, 68, 75]) expect(quoteSimTechPrice(CORE.techById[tid]!, 'Magyars', 4).state).toBe('free');
    const mag3 = summarizeSimResearch(availOf(hussarIds), new Set([67, 68, 75]), 'Magyars', 4);
    expect([mag3.state, mag3.allFree, costTuple(mag3.cost), costTuple(mag3.baseCost), mag3.time]).toEqual(['free', true, [0, 0, 0, 0], [645, 0, 345, 0], 225]);
    expect([quoteSimTechPrice(CORE.techById[67]!, 'Spanish', 4).state, quoteSimTechPrice(CORE.techById[68]!, 'Spanish', 4).cost?.Gold]).toEqual(['normal', 0]);
    expect(costTuple(quoteSimTechPrice(CORE.techById[39]!, 'Burgundians', 4).cost)).toEqual([75, 0, 0, 0]);

    const frAvail = simTechs(ctx, CORE.unitById[569]!, 'Franks');
    expect(summarizeSimResearch(frAvail, new Set(), 'Franks', 4)).toMatchObject({ state: 'empty', discounted: false, decimalCount: 0 });
    expect(summarizeSimResearch(frAvail, new Set(frAvail.filter((x) => x.ef).map((x) => x.t.id)), 'Franks', 4)).toMatchObject({ state: 'normal', discounted: false });
    expect(quoteSimTechPrice(CORE.techById[755]!, 'Burgundians', 4)).toMatchObject({ state: 'normal', cost: { Food: 200, Gold: 150 } });
    expect(costTuple(summarizeSimResearch(availOf([213, 249]), new Set([213, 249]), 'Burgundians', 4).cost)).toEqual([285, 250, 0, 0]);

    const bohAvail = simTechs(ctx, CORE.unitById[125]!, 'Bohemians');
    const bohFull = summarizeSimResearch(bohAvail, new Set([231, 252, 230, 785]), 'Bohemians', 4);
    expect([costTuple(bohFull.cost), bohFull.time]).toEqual([[500, 0, 965, 0], 210]);
    expect(bohFull.orderConflict).toEqual({
      modifierIds: [785],
      modifierNames: ['胡斯革新'],
      affectedIds: bohAvail.filter((x) => [231, 252, 230].includes(x.t.id)).map((x) => x.t.id),
      affectedNames: bohAvail.filter((x) => [231, 252, 230].includes(x.t.id)).map((x) => x.t.zh),
    });
    expect([detectOrderConflicts(bohAvail, new Set([231, 252, 230]), 'Bohemians'), detectOrderConflicts(bohAvail, new Set([785]), 'Bohemians')]).toEqual([null, null]);
    expect(quoteSimTechPrice(CORE.techById[322]!, 'Teutons', 4)).toMatchObject({ state: 'discounted', free: false, cost: { Food: 200, Stone: 0 } });
    const cnSumInt = summarizeSimResearch(availOf([212, 219]), new Set([212, 219]), 'Chinese', 4);
    expect([costTuple(cnSumInt.cost), cnSumInt.decimalCount]).toEqual([[340, 0, 340, 0], 2]);
  });

  it('fail-closed：模拟 cost: null 排除合计与 SimPanel SSR 部分小计/全未核实态', () => {
    const mockedPrices: SimResearchPricesData = {
      meta: SIM_RESEARCH_PRICES.meta,
      civs: {
        ...SIM_RESEARCH_PRICES.civs,
        Italians: { ...SIM_RESEARCH_PRICES.civs.Italians, '47': { kind: 'all', entry: { cost: null, reason: '模拟夹具：条件未核实' } } },
      },
      orderModifiers: SIM_RESEARCH_PRICES.orderModifiers,
    };
    const u = CORE.unitById[868]!;
    const avail = simTechs(ctx, u, 'Italians');
    const sel8 = new Set([437, 199, 211, 200, 212, 201, 219, 47]);
    const partial = summarizeSimResearch(avail, sel8, 'Italians', 4, mockedPrices);
    expect([partial.state, partial.unverifiedCount, partial.verifiedCount, costTuple(partial.cost)]).toEqual(['partial', 1, 7, [1400, 250, 750, 0]]);

    const stats = baseStats(u);
    const renderSim = (sel: Set<number>) =>
      renderToStaticMarkup(
        createElement(
          StaticRouter,
          { location: '/unit/868' },
          createElement(SimPanel, {
            civs: u.civs, minAge: 3, civ: 'Italians', age: 4, sel, cmp: '', avail, techById: CORE.techById,
            rows: [['hp', '生命值', 'hp']], base: stats, cur: stats, cmpStats: null, civNotes: [], teamBonuses: [],
            go: () => {}, setCmp: () => {}, researchCostNote: '一次性研究投入，不计入单兵训练价', researchPrices: mockedPrices,
          }),
        ),
      );
    const partialHtml = renderSim(sel8);
    for (const marker of ['data-price-state="unverified"', 'data-t="sim-row-unverified"', 'data-t="sim-summary-partial-badge"', 'data-state="partial"']) {
      expect(partialHtml).toContain(marker);
    }
    expect(visible(partialHtml)).toContain('有 1 项已选研究费用未核实，未计入上方小计（不按 0 或目录原价补算）。');
    const onlyUnverified = renderSim(new Set([47]));
    expect(onlyUnverified).toContain('data-state="unverified-only"');
    expect(visible(onlyUnverified)).toContain('当前已选 1 项研究费用均未核实，暂不展示累计金额（不按 0 或目录原价补算）。');
  });

  it('派生索引零漂移、army_research.json 传递闭包隔离与 CLI 守卫', async () => {
    const built = buildSimResearchPrices(CORE, ARMY_RESEARCH);
    const committed = readFileSync(resolve('data/game/sim_research_prices.json'), 'utf8');
    expect(formatSimResearchPricesJson(built)).toBe(committed);
    for (const forbidden of ['"buildingTriggers"', '"chargeOnlyCombatUnits"', '"fxTriggeredTechs"']) expect(committed).not.toContain(forbidden);
    expect(validateDocument('data/game/sim_research_prices.json', built).valid).toBe(true);
    expect(validateDocument('data/game/sim_research_prices.json', { ...built, unexpected: 1 }).valid).toBe(false);

    const transitiveClosure = (entries: string[]) => {
      const seen = new Set<string>();
      const queue = [...entries];
      while (queue.length) {
        const cur = queue.shift()!;
        if (seen.has(cur)) continue;
        seen.add(cur);
        if (!/\.(?:ts|tsx|mjs|js)$/.test(cur)) continue;
        for (const edge of parseImports(resolve(cur))) {
          if (edge.typeOnly || !edge.to || seen.has(edge.to)) continue;
          queue.push(edge.to);
        }
      }
      return seen;
    };
    const uiClosure = transitiveClosure([
      'src/shared/ui/sim/SimPanel.tsx', 'src/domain/simulator.ts', 'src/domain/simResearchCost.ts',
      'src/domain/civBonus.ts', 'src/domain/civBonusTechFx.ts', 'src/shared/ui/BonusBody.tsx',
    ]);
    expect([uiClosure.has('data/game/army_research.json'), uiClosure.has('src/data/armyResearch.ts'), uiClosure.has('data/game/sim_research_prices.json')]).toEqual([
      false, false, true,
    ]);
    const genClosure = transitiveClosure(['scripts/sim_research_prices_build.ts', 'scripts/sim_research_prices_lib.ts']);
    expect([genClosure.has('data/game/sim_research_prices.json'), genClosure.has('src/data/simResearchPrices.ts')]).toEqual([false, false]);

    const tempDir = mkdtempSync(join(tmpdir(), 'sim-research-prices-'));
    tempDirs.push(tempDir);
    for (const sub of ['scripts', 'data/game', 'node_modules']) mkdirSync(join(tempDir, sub), { recursive: true });
    cpSync(resolve('scripts/sim_research_prices_build.ts'), join(tempDir, 'scripts/sim_research_prices_build.ts'));
    cpSync(resolve('scripts/sim_research_prices_lib.ts'), join(tempDir, 'scripts/sim_research_prices_lib.ts'));
    symlinkSync(resolve('scripts/lib'), join(tempDir, 'scripts/lib'));
    for (const rel of ['src', 'data/sources', 'data/patch-notes', 'package.json', 'tsconfig.json', 'vite.config.ts']) symlinkSync(resolve(rel), join(tempDir, rel));
    for (const e of readdirSync(resolve('node_modules'))) if (!e.startsWith('.vite')) symlinkSync(resolve('node_modules', e), join(tempDir, 'node_modules', e));
    for (const n of readdirSync(resolve('data/game'))) if (n !== 'sim_research_prices.json') symlinkSync(resolve('data/game', n), join(tempDir, 'data/game', n));

    const subsetOut = join(tempDir, 'subset.json');
    await expect(execFileAsync(viteNodeBin, ['scripts/sim_research_prices_build.ts', '--civ', 'Spanish'], { cwd: tempDir })).rejects.toThrow(/--civ requires an explicit --out/);
    await execFileAsync(viteNodeBin, ['scripts/sim_research_prices_build.ts', '--civ', 'Spanish', '--out', subsetOut], { cwd: tempDir });
    await execFileAsync(viteNodeBin, ['scripts/sim_research_prices_build.ts', '--civ', 'Spanish', '--check', '--out', subsetOut], { cwd: tempDir });
    writeFileSync(subsetOut, '{"tampered":true}\n', 'utf8');
    await expect(execFileAsync(viteNodeBin, ['scripts/sim_research_prices_build.ts', '--civ', 'Spanish', '--check', '--out', subsetOut], { cwd: tempDir })).rejects.toThrow(/drift/);
  }, 30000);
});
