import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import civs from '../../data/game/civs.json';
import { CORE } from '../../src/data/core';
import { buildOrders } from '../../src/data/buildOrders';
import { classifyCivBuilds, isBuildFeasible, missingCoreUnits, requiredCoreUnitIds } from '../../src/domain/buildFeasibility';

const civ = (en: string) => civs.find((entry) => entry.en === en)!;
const order = (id: string) => buildOrders.find((entry) => entry.id === id)!;
const ids = (entries: readonly { id: string }[]) => entries.map((entry) => entry.id);

describe('issue 1824 build feasibility', () => {
  it('extracts core train/upgrade unit ids in first-use order without economic buildings or research', () => {
    expect(requiredCoreUnitIds(order('maa-archers-18'))).toEqual([74, 75, 4, 93]);
    expect(requiredCoreUnitIds(order('scouts-18'))).toEqual([448, 93]);
    expect(requiredCoreUnitIds(order('fast-castle-knights'))).toEqual([38]);
    expect(requiredCoreUnitIds(order('fast-castle-boom'))).toEqual([]);
  });

  it('covers all 56 × 8 civilization/build combinations', () => {
    expect(civs).toHaveLength(56);
    expect(buildOrders).toHaveLength(8);
    const matrix = civs.flatMap((entry) => buildOrders.map((bo) => isBuildFeasible(bo, entry.en, CORE.unitById)));
    expect(matrix).toHaveLength(448);
  });

  it.each([
    ['Aztecs', 2, ['scouts-18', 'fast-castle-knights']],
    ['Hindustanis', 1, ['fast-castle-knights']],
    ['Bengalis', 1, ['fast-castle-knights']],
    ['Shu', 1, ['fast-castle-knights']],
    ['Khitans', 1, ['fast-castle-knights']],
    ['Incas', 5, ['feudal-drush-18', 'maa-archers-18', 'scouts-18', 'fast-castle-knights', 'drush-fc']],
    ['Mapuche', 5, ['feudal-drush-18', 'maa-archers-18', 'scouts-18', 'fast-castle-knights', 'drush-fc']],
  ])('%s folds the expected missing-core-unit openings', (en, count, expected) => {
    const catalog = classifyCivBuilds(civ(en), buildOrders, CORE.unitById);
    expect(catalog.infeasible).toHaveLength(count);
    expect(ids(catalog.infeasible.map((entry) => entry.order))).toEqual(expected);
    expect(catalog.feasible).toHaveLength(8 - count);
  });

  it.each(['Huns', 'Poles', 'Armenians', 'Georgians'])('%s keeps all eight builds feasible despite economic building substitutions', (en) => {
    const catalog = classifyCivBuilds(civ(en), buildOrders, CORE.unitById);
    expect(catalog.feasible).toHaveLength(8);
    expect(catalog.infeasible).toHaveLength(0);
  });

  it('Mapuche is never recommended scouts-18 and keeps exactly three usable openings', () => {
    const catalog = classifyCivBuilds(civ('Mapuche'), buildOrders, CORE.unitById);
    expect(ids(catalog.feasible)).toEqual(['hybrid-fish-18', 'archers-19', 'fast-castle-boom']);
    expect(ids(catalog.recommended)).not.toContain('scouts-18');
    expect(catalog.recommended).toHaveLength(0);
    expect(catalog.recommendKind).toBe('none');
  });

  it('reports missing units with stable ids and Chinese names', () => {
    expect(missingCoreUnits(order('scouts-18'), 'Aztecs', CORE.unitById)).toEqual([{ id: 448, zh: '斥候骑兵' }]);
    expect(missingCoreUnits(order('fast-castle-knights'), 'Hindustanis', CORE.unitById)).toEqual([{ id: 38, zh: '骑士' }]);
    expect(missingCoreUnits(order('maa-archers-18'), 'Incas', CORE.unitById).map((unit) => unit.zh)).toEqual(['民兵', '武士']);
    expect(missingCoreUnits(order('scouts-18'), '', CORE.unitById)).toEqual([]);
    expect(missingCoreUnits(order('scouts-18'), 'Generic', CORE.unitById)).toEqual([]);
  });

  it('recommendation kinds cover the documented 13 listed / 39 generic / 4 empty split', () => {
    const counts = { listed: 0, generic: 0, none: 0 };
    for (const entry of civs) counts[classifyCivBuilds(entry, buildOrders, CORE.unitById).recommendKind] += 1;
    expect(counts).toEqual({ listed: 13, generic: 39, none: 4 });
  });

  it('listMeta keeps one-argument compatibility and memoizes per simulated civilization/build pair', async () => {
    const { listMeta } = await import('../../src/features/builds/listMeta');
    const bo = buildOrders.find((order) => order.id === 'scouts-18')!;
    const generic = listMeta(bo);
    expect(generic.simCiv).toBe('Generic');
    expect(generic.basis).toBe('按通用计');
    expect(generic.time).toMatch(/^约 \d+:\d\d 到达封建$/);
    expect(listMeta(bo, 'Franks').simCiv).toBe('Franks');
    expect(listMeta(bo, 'Franks').basis).toBe('按法兰克计');
    expect(listMeta(bo, 'Aztecs').missingUnits.length).toBeGreaterThan(0);
    expect(listMeta(bo, 'Mapuche').missingUnits.length).toBeGreaterThan(0);
    expect(listMeta(bo, 'Franks')).toEqual(listMeta(bo, 'Franks'));
    expect(listMeta(bo, 'Franks').time).toMatch(/^约/);
    expect(listMeta(bo, 'Aztecs').missingUnits.map((unit) => unit.id)).toEqual(listMeta(bo, 'Aztecs').missingUnits.map((unit) => unit.id));
  });

  it('domain module has no React or CORE dependency', () => {
    const src = readFileSync('src/domain/buildFeasibility.ts', 'utf8');
    expect(src).not.toMatch(/from 'react'|from "react"/);
    expect(src).not.toContain('data/core');
    expect(src).not.toContain('CORE');
  });
});
