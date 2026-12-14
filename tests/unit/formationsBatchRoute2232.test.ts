import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { civs, loadTrees } from '../../src/data';
import { findFormationRoute, projectFormationWithEnemy, type FormationCatalog } from '../../src/domain/civFormations';
import { validateProductionQueueDraft } from '../../src/domain/formationBatchAlloc';
import {
  buildFormationsSearch,
  buildProductionTargetHref,
  parseFormationsQuery,
} from '../../src/domain/formationRoute';
import { encodeProduction } from '../../src/domain/production';
import { batchToSearchParams } from '../../src/features/formations/logic/formationQueryParams';

const trees = await loadTrees();
const catalog: FormationCatalog = { core: CORE, trees };

describe('阵容推荐 8 个新增批次与队列 URL 编解码与三类错误分流', () => {
  it('默认态洁净省略与完整分享链自校验编码', () => {
    expect(batchToSearchParams({ total: 30, shift: 1, tier: 'base', roster: [{ uid: 531, qty: 15 }, { uid: 546, qty: 15 }] })).toEqual({});
    expect(
      batchToSearchParams(
        { total: 30, shift: 1, tier: 'base', roster: [{ uid: 531, qty: 15 }, { uid: 546, qty: 15 }] },
        { fullShare: true },
      ),
    ).toEqual({
      n: 30,
      k: 1,
      tier: 'base',
      roster: '531:15,546:15',
    });

    const search = buildFormationsSearch({
      civ: 'Franks',
      age: 4,
      route: 'franks-throwing-axeman-light-cav',
      n: 30,
      k: 5,
      tier: 'low',
      roster: '531:10,546:20',
      queue: '531:82:1,546:101:2',
    });
    const parsed = parseFormationsQuery(search, civs);
    expect(parsed.kind).toBe('civ');
    if (parsed.kind === 'civ') {
      expect(parsed.batch).toMatchObject({
        kind: 'valid',
        values: {
          total: 30,
          shift: 5,
          tier: 'low',
          roster: [
            { uid: 531, qty: 10 },
            { uid: 546, qty: 20 },
          ],
        },
      });
      expect(parsed.queue).toEqual({
        kind: 'explicit',
        rows: [
          { unit: 531, building: 82, count: 1 },
          { unit: 546, building: 101, count: 2 },
        ],
      });
    }
  });

  it('缺 civ 携带批次键返回 invalid-civ，重复键/非法语法返回 invalid', () => {
    expect(parseFormationsQuery('?n=30', civs)).toMatchObject({ kind: 'invalid-civ', reason: 'missing-with-batch' });
    expect(parseFormationsQuery('?queue=531:82:1', civs)).toMatchObject({ kind: 'invalid-civ', reason: 'missing-with-batch' });

    for (const bad of [
      '?civ=Franks&n=0',
      '?civ=Franks&n=201',
      '?civ=Franks&n=10&n=20',
      '?civ=Franks&k=0',
      '?civ=Franks&k=200',
      '?civ=Franks&tier=super',
      '?civ=Franks&n=30&roster=531:10,546:10',
      '?civ=Franks&n=30&roster=531:15,531:15',
      '?civ=Franks&lock=36:0',
      '?civ=Franks&unlock=47.47',
      '?civ=Franks&ctech=abc',
    ]) {
      const res = parseFormationsQuery(bad, civs);
      expect(res.kind, bad).toBe('civ');
      if (res.kind === 'civ') expect(res.batch.kind, bad).toBe('invalid');
    }

    for (const badQueue of [
      '?civ=Franks&queue=',
      '?civ=Franks&queue=531:82:101',
      '?civ=Franks&queue=531:82:0,546:101:0',
      '?civ=Franks&queue=531:82:1,531:82:1',
      '?civ=Franks&queue=531:82:1&queue=546:101:1',
    ]) {
      const res = parseFormationsQuery(badQueue, civs);
      expect(res.kind, badQueue).toBe('civ');
      if (res.kind === 'civ') {
        expect(res.batch.kind, badQueue).toBe('valid');
        expect(res.queue.kind, badQueue).toBe('invalid');
      }
    }
  });

  it('二类原位越界（tier=base 且 k > maxShift）与三类坏链（显式 tier=high 或损坏 roster）严格区分', async () => {
    const route = findFormationRoute('Franks', 'franks-throwing-axeman-light-cav')!;
    const inPlace = (await projectFormationWithEnemy('Franks', route, catalog, {
      batchQuery: { kind: 'valid', values: { total: 8, shift: 5, tier: 'base', hasExplicitTotal: true, hasExplicitShift: true, hasExplicitTier: false } },
    }))!;
    expect(inPlace.batch!.evaluation.linkError).toBeNull();
    expect(inPlace.batch!.evaluation.inPlaceError?.kind).toBe('shift-out-of-range');
    expect(inPlace.batch!.evaluation.inPlaceError?.maxShift).toBe(3);

    const badTier = (await projectFormationWithEnemy('Franks', route, catalog, {
      batchQuery: { kind: 'valid', values: { total: 8, shift: 5, tier: 'high', hasExplicitTotal: true, hasExplicitShift: true, hasExplicitTier: true } },
    }))!;
    expect(badTier.batch!.evaluation.linkError).not.toBeNull();

    const badRoster = (await projectFormationWithEnemy('Franks', route, catalog, {
      batchQuery: {
        kind: 'valid',
        values: {
          total: 30,
          shift: 1,
          tier: 'base',
          roster: [
            { uid: 546, qty: 15 },
            { uid: 531, qty: 15 },
          ],
          hasExplicitTotal: true,
          hasExplicitShift: false,
          hasExplicitTier: false,
        },
      },
    }))!;
    expect(badRoster.batch!.evaluation.linkError).not.toBeNull();
  });

  it('损坏 queue 仅隔离持续生产，不阻断训练总价核费与单位 PK', async () => {
    const route = findFormationRoute('Franks', 'franks-throwing-axeman-light-cav')!;
    const res = (await projectFormationWithEnemy('Franks', route, catalog, {
      enemy: { mode: 'specific', civ: 'Japanese', age: 4, mainUnitId: 283, partnerMode: 'known', partnerUnitId: 359, testSeenOnly: false },
      queueQuery: { kind: 'invalid', reason: '生产建筑队列参数格式无效。' },
      includeBatch: true,
    }))!;
    expect(res.batch!.production.queueError).toBe('生产建筑队列参数格式无效。');
    expect(res.batch!.production.href).toBeUndefined();
    expect(res.batch!.production.canOpenModal).toBe(true);
    expect(res.batch!.trainTotal.href).toBeDefined();
    expect(res.batch!.duel.href).toBeDefined();
  });

  it('生产建筑草稿实时校验与 buildProductionTargetHref 逐字节对齐 encodeProduction', () => {
    const sites = { 2706: [82], 331: [82], 2587: [12, 104] };
    const names = { 82: '城堡', 12: '兵营', 104: '修道院' };

    const repeated = validateProductionQueueDraft(
      [
        { unit: 2706, building: 82, count: '1' },
        { unit: 331, building: 82, count: '1' },
      ],
      sites,
      names,
    );
    expect(repeated.ok).toBe(true);
    expect(repeated.repeatedBuildings).toEqual([{ buildingId: 82, buildingZh: '城堡', totalCount: 2, activeRowCount: 2, repeated: true }]);

    const pausedOne = validateProductionQueueDraft(
      [
        { unit: 2706, building: 82, count: '1' },
        { unit: 331, building: 82, count: '0' },
      ],
      sites,
      names,
    );
    expect(pausedOne.ok).toBe(true);
    expect(pausedOne.repeatedBuildings).toEqual([]);

    const allZero = validateProductionQueueDraft(
      [
        { unit: 2706, building: 82, count: '0' },
        { unit: 331, building: 82, count: '0' },
      ],
      sites,
      names,
    );
    expect(allZero.ok).toBe(false);
    expect(allZero.allPaused).toBe(true);

    const over100 = validateProductionQueueDraft([{ unit: 2587, building: 104, count: '101' }], sites, names);
    expect(over100.ok).toBe(false);
    expect(over100.rowErrors[0]).toContain('0–100');

    const href = buildProductionTargetHref('Saxons', 4, [], [
      { unit: 2706, building: 82, count: 1 },
      { unit: 331, building: 82, count: 0 },
    ]);
    const official = `/production?${encodeProduction({
      civ: 'Saxons',
      age: 4,
      walk: 3,
      farm: 1,
      techs: [],
      rows: [
        { unit: 2706, building: 82, count: '1' },
        { unit: 331, building: 82, count: '0' },
      ],
    })}`;
    expect(href).toBe(official);
  });
});
