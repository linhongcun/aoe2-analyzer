/**
 * 攻城拆建筑同预算前置门槛文明折扣与多文明折行回退单测（issue 2770）。
 * 覆盖 56 国全矩阵、7 国 12 条折后真值、ARMY_RESEARCH 升级节点零偏差与动态石耗渲染。
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { CORE } from '../../src/data/core';
import { researchPrice } from '../../src/domain/armyResearchRules';
import { RESOURCE_KEYS, round2 } from '../../src/domain/shared/formatNumbers';
import {
  computeSiegeBudgetCompare,
  SIEGE_BUDGET_CASTLE_UNITS,
  SIEGE_BUDGET_IMPERIAL_UNITS,
  type SiegeBudgetCompareInput,
  type SiegeBudgetRowBase,
  type SiegeBudgetTechPreset,
} from '../../src/domain/siegeBudgetCompare';
import type { Cost } from '../../src/domain/types';
import { PrereqBlock } from '../../src/features/siege/SiegeBudgetZones';
import { TREES } from './helpers/coreContext';

const catalog = {
  units: CORE.units,
  unitById: CORE.unitById,
  buildings: CORE.buildings,
  techs: CORE.techs,
  techById: CORE.techById,
  trees: TREES,
};

const castle = CORE.buildingById[82]!;

function runBudget(opts: {
  eraView: 'imperial' | 'castle';
  techPreset: SiegeBudgetTechPreset;
  onlyCurrentCiv: boolean;
  currentCiv: string;
}) {
  const input: SiegeBudgetCompareInput = {
    targetBuilding: castle,
    defenderCiv: '',
    targetAge: opts.eraView === 'castle' ? 3 : 4,
    armor: [],
    budget: 2000,
    eraView: opts.eraView,
    techPreset: opts.techPreset,
    onlyCurrentCiv: opts.onlyCurrentCiv,
    currentCiv: opts.currentCiv,
    castleFreeOnly: false,
    catalog,
  };
  const res = computeSiegeBudgetCompare(input);
  expect(res.status).toBe('ok');
  if (res.status !== 'ok') throw new Error(res.status);
  return res;
}

function allQuotedRows(res: ReturnType<typeof runBudget>): SiegeBudgetRowBase[] {
  return [...res.breakable, ...res.unbreakable, ...res.insufficientBudget];
}

function genericUpgradeCost(unitId: number): Cost {
  const out: Cost = {};
  const seen = new Set<number>();
  let cur = CORE.unitById[unitId];
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    const up = cur.up?.[0];
    if (up) {
      for (const k of RESOURCE_KEYS) {
        const v = up[k];
        if (typeof v === 'number' && v > 0) out[k] = round2((out[k] ?? 0) + v);
      }
    }
    cur = cur.from_ !== null ? CORE.unitById[cur.from_] : undefined;
  }
  return out;
}

function genericTechCost(techIds: readonly number[]): Cost {
  const out: Cost = {};
  for (const id of techIds) {
    const cost = CORE.techById[id]?.cost;
    if (!cost) continue;
    for (const k of RESOURCE_KEYS) {
      const v = cost[k];
      if (typeof v === 'number' && v > 0) out[k] = round2((out[k] ?? 0) + v);
    }
  }
  return out;
}

const sameCost = (a: Cost, b: Cost) => RESOURCE_KEYS.every((k) => (a[k] ?? 0) === (b[k] ?? 0));
const canonCostJson = (c: Cost) => JSON.stringify(Object.fromEntries(RESOURCE_KEYS.filter((k) => (c[k] ?? 0) > 0).map((k) => [k, c[k]])));

describe('siegeBudgetCompare civ prereq discounts (DE 188329)', () => {
  it('keeps foldKey group counts (27/17/13/11), folds inconsistent multi-civ rows to generic & exposes default Jurchens 1258 discount', () => {
    const impFull = runBudget({ eraView: 'imperial', techPreset: 'full', onlyCurrentCiv: false, currentCiv: '' });
    const impNone = runBudget({ eraView: 'imperial', techPreset: 'none', onlyCurrentCiv: false, currentCiv: '' });
    const casFull = runBudget({ eraView: 'castle', techPreset: 'full', onlyCurrentCiv: false, currentCiv: '' });
    const casNone = runBudget({ eraView: 'castle', techPreset: 'none', onlyCurrentCiv: false, currentCiv: '' });
    expect([impFull.totalCandidateGroups, impNone.totalCandidateGroups, casFull.totalCandidateGroups, casNone.totalCandidateGroups]).toEqual([27, 17, 13, 11]);

    // Castle default full board splits Jurchens 1258 into a single-civ row with discounted Siege Engineers wood cost
    const jurchen1258 = allQuotedRows(casFull).find((r) => r.unitId === 1258 && r.civs.length === 1 && r.civs[0] === 'Jurchens')!;
    expect(jurchen1258).toBeDefined();
    expect(jurchen1258.techCost).toEqual({ Food: 500, Wood: 150 });

    // Multi-civ merged rows with conflicting civ discounts fall back to generic baseline
    for (const res of [impFull, impNone, casFull, casNone]) {
      for (const row of allQuotedRows(res)) {
        if (row.civs.length < 2) continue;
        const singleRows = row.civs.map((c) =>
          allQuotedRows(
            runBudget({
              eraView: row.attackerAge === 3 ? 'castle' : 'imperial',
              techPreset: res === impFull || res === casFull ? 'full' : 'none',
              onlyCurrentCiv: true,
              currentCiv: c,
            }),
          ).find((sr) => sr.unitId === row.unitId)!,
        );
        const first = singleRows[0]!;
        const allSame = singleRows.every(
          (sr) =>
            sr.castleStoneCost === first.castleStoneCost &&
            sr.requiresChemistryUnlock === first.requiresChemistryUnlock &&
            sameCost(sr.upgradeCost, first.upgradeCost) &&
            sameCost(sr.techCost, first.techCost),
        );
        if (!allSame) {
          expect(row.castleStoneCost, row.key).toBe(row.requiresCastle ? 650 : null);
          expect(row.upgradeCost, row.key).toEqual(genericUpgradeCost(row.unitId));
          expect(row.techCost, row.key).toEqual(genericTechCost(row.techIds));
          expect(row.requiresChemistryUnlock, row.key).toBe(row.unitId === 36 || row.unitId === 1709);
        }
      }
    }
  });

  it('reconciles all 56 civs x 9 units (exactly 7 civs / 12 unique diffs), Slavs 650 & ARMY_RESEARCH 0-drift', () => {
    const diffs = new Set<string>();
    const changedCivs = new Set<string>();
    const expectedUpNodes: readonly (readonly [number, readonly number[]])[] = [
      [548, [96, 255]],
      [1746, [838]],
      [1709, [787]],
    ];
    let totalGrid = 0;

    for (const civ of civs) {
      for (const eraView of ['imperial', 'castle'] as const) {
        const units = eraView === 'castle' ? SIEGE_BUDGET_CASTLE_UNITS : SIEGE_BUDGET_IMPERIAL_UNITS;
        const attackerAge = eraView === 'castle' ? 3 : 4;
        for (const techPreset of ['full', 'none'] as const) {
          const res = runBudget({ eraView, techPreset, onlyCurrentCiv: true, currentCiv: civ.en });
          totalGrid += units.length;
          for (const row of allQuotedRows(res)) {
            const gCastle = row.requiresCastle ? 650 : null;
            const gUp = genericUpgradeCost(row.unitId);
            const gTech = genericTechCost(row.techIds);
            const gChem = row.unitId === 36 || row.unitId === 1709;
            if (row.castleStoneCost !== gCastle) { diffs.add(`${civ.en}:${row.unitId}:castle:${row.castleStoneCost}`); changedCivs.add(civ.en); }
            if (!sameCost(row.upgradeCost, gUp)) { diffs.add(`${civ.en}:${row.unitId}:up:${canonCostJson(row.upgradeCost)}`); changedCivs.add(civ.en); }
            if (!sameCost(row.techCost, gTech)) { diffs.add(`${civ.en}:${row.unitId}:tech:${canonCostJson(row.techCost)}`); changedCivs.add(civ.en); }
            if (row.requiresChemistryUnlock !== gChem) { diffs.add(`${civ.en}:${row.unitId}:chem:${row.requiresChemistryUnlock}`); changedCivs.add(civ.en); }

            const nodeEntry = expectedUpNodes.find(([id]) => id === row.unitId);
            if (nodeEntry) {
              const ref: Cost = {};
              let okAll = true;
              for (const nid of nodeEntry[1]) {
                const p = researchPrice(ARMY_RESEARCH, civ.en, attackerAge, nid, new Set());
                if (!p.cost) { okAll = false; break; }
                for (const k of RESOURCE_KEYS) {
                  const v = p.cost[k];
                  if (typeof v === 'number' && v > 0) ref[k] = round2((ref[k] ?? 0) + v);
                }
              }
              if (okAll) expect(row.upgradeCost, `${civ.en}:${row.unitId}:${attackerAge}`).toEqual(ref);
            }
          }
        }
      }
    }

    expect(totalGrid).toBe(56 * 9 * 2);
    expect([...changedCivs].sort()).toEqual(['Bulgarians', 'Chinese', 'Franks', 'Incas', 'Italians', 'Jurchens', 'Turks']);
    expect([...diffs].sort()).toEqual([
      'Bulgarians:548:up:{"Food":650}',
      'Chinese:331:tech:{"Food":255,"Gold":170}',
      'Chinese:548:up:{"Food":1105}',
      'Franks:331:castle:488',
      'Incas:331:castle:553',
      'Italians:331:tech:{"Food":225,"Gold":150}',
      'Jurchens:1258:tech:{"Food":500,"Wood":150}',
      'Jurchens:331:tech:{"Food":800,"Wood":150,"Gold":200}',
      'Jurchens:36:tech:{"Food":500,"Wood":150}',
      'Jurchens:548:tech:{"Food":500,"Wood":150}',
      'Turks:331:tech:{}',
      'Turks:36:chem:false',
    ]);

    // Franks castle-age 331 is 553, Slavs 331 keeps 650 (no Detinets pre-discount), Italians 36 keeps chemistry gate, Jurchens 548 keeps 1300 Food
    const frCas = allQuotedRows(runBudget({ eraView: 'castle', techPreset: 'full', onlyCurrentCiv: true, currentCiv: 'Franks' }));
    expect(frCas.some((r) => r.unitId === 331)).toBe(false);
    const frImp = allQuotedRows(runBudget({ eraView: 'imperial', techPreset: 'full', onlyCurrentCiv: true, currentCiv: 'Franks' })).find((r) => r.unitId === 331)!;
    expect(frImp.castleStoneCost).toBe(488);
    const incImp = allQuotedRows(runBudget({ eraView: 'imperial', techPreset: 'full', onlyCurrentCiv: true, currentCiv: 'Incas' })).find((r) => r.unitId === 331)!;
    expect(incImp.castleStoneCost).toBe(553);
    const slavImp = allQuotedRows(runBudget({ eraView: 'imperial', techPreset: 'full', onlyCurrentCiv: true, currentCiv: 'Slavs' })).find((r) => r.unitId === 331)!;
    expect(slavImp.castleStoneCost).toBe(650);
    const it36 = allQuotedRows(runBudget({ eraView: 'imperial', techPreset: 'full', onlyCurrentCiv: true, currentCiv: 'Italians' })).find((r) => r.unitId === 36)!;
    expect(it36.requiresChemistryUnlock).toBe(true);
    const jur548 = allQuotedRows(runBudget({ eraView: 'imperial', techPreset: 'full', onlyCurrentCiv: true, currentCiv: 'Jurchens' })).find((r) => r.unitId === 548)!;
    expect(jur548.upgradeCost).toEqual({ Food: 1300 });
    const turk36 = allQuotedRows(runBudget({ eraView: 'imperial', techPreset: 'full', onlyCurrentCiv: true, currentCiv: 'Turks' })).find((r) => r.unitId === 36)!;
    expect(turk36.requiresChemistryUnlock).toBe(false);

    // PrereqBlock renders dynamic stone cost with .num.nw and hides chemistry note for Turks
    expect(renderToStaticMarkup(React.createElement(PrereqBlock, { row: frImp }))).toContain('<span class="num nw">488 石</span>');
    expect(renderToStaticMarkup(React.createElement(PrereqBlock, { row: incImp }))).toContain('<span class="num nw">553 石</span>');
    expect(renderToStaticMarkup(React.createElement(PrereqBlock, { row: slavImp }))).toContain('<span class="num nw">650 石</span>');
    expect(renderToStaticMarkup(React.createElement(PrereqBlock, { row: turk36 }))).not.toContain('需先研究化学');
    expect(renderToStaticMarkup(React.createElement(PrereqBlock, { row: it36 }))).toContain('需先研究化学');
  });
});
