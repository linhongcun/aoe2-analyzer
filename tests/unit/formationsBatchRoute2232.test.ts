import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { civs, loadTrees } from '../../src/data';
import { findFormationRoute, projectFormationWithEnemy, type FormationCatalog } from '../../src/domain/civFormations';
import { validateProductionQueueDraft } from '../../src/domain/formationProductionQueue';
import { buildFormationsSearch, buildProductionTargetHref, parseFormationsQuery } from '../../src/domain/formationRoute';
import { encodeProduction } from '../../src/domain/production';
import { batchToSearchParams, serializeBatchKey } from '../../src/features/formations/logic/formationQueryParams';

const trees = await loadTrees();
const catalog: FormationCatalog = { core: CORE, trees };

describe('阵容推荐批次与队列 URL 编解码、旧键剥离与三类错误分流', () => {
  it('默认态洁净省略，完整分享链仅写 n/lock/unlock/ctech/queue 且绝不复活 k/tier/roster', () => {
    expect(batchToSearchParams({ total: 30 })).toEqual({});
    expect(batchToSearchParams({ total: 30 }, { fullShare: true })).toEqual({ n: 30 });
    expect(
      batchToSearchParams(
        { total: 32, locks: [{ uid: 36, qty: 9 }], unlockTechIds: [47], costTechIds: [488] },
        { fullShare: true },
      ),
    ).toEqual({ n: 32, lock: '36:9', unlock: '47', ctech: '488' });

    const search = buildFormationsSearch({
      civ: 'Franks',
      age: 4,
      route: 'franks-throwing-axeman-light-cav',
      n: 30,
      lock: '531:10',
      unlock: '47',
      ctech: '488',
      queue: '531:82:1,546:101:2',
    });
    expect(search).not.toMatch(/[?&]k=/);
    expect(search).not.toContain('tier=');
    expect(search).not.toContain('roster=');
    const parsed = parseFormationsQuery(search, civs);
    expect(parsed.kind).toBe('civ');
    if (parsed.kind === 'civ') {
      expect(parsed.batch).toMatchObject({
        kind: 'valid',
        values: {
          total: 30,
          locks: [{ uid: 531, qty: 10 }],
          unlockTechIds: [47],
          costTechIds: [488],
        },
      });
      expect(serializeBatchKey(parsed.batch)).toBe('v:30|531:10|47|488');
      expect(parsed.queue).toEqual({
        kind: 'explicit',
        rows: [
          { unit: 531, building: 82, count: 1 },
          { unit: 546, building: 101, count: 2 },
        ],
      });
    }
  });

  it('缺 civ 携带新批次键返回 invalid-civ；仅旧键静默剥成 empty 且无孤立问号', () => {
    expect(parseFormationsQuery('?n=30', civs)).toMatchObject({ kind: 'invalid-civ', reason: 'missing-with-batch' });
    expect(parseFormationsQuery('?queue=531:82:1', civs)).toMatchObject({ kind: 'invalid-civ', reason: 'missing-with-batch' });
    expect(parseFormationsQuery('?k=2&tier=high', civs)).toEqual({
      kind: 'empty',
      age: { kind: 'default' },
      needsCanonicalize: true,
      canonicalSearch: '',
    });
    expect(parseFormationsQuery('?age=4&roster=bad', civs)).toEqual({
      kind: 'empty',
      age: { kind: 'explicit', age: 4 },
      needsCanonicalize: true,
      canonicalSearch: '?age=4',
    });
  });

  it('重复键、非法语法与坏 queue 分流保持隔离', () => {
    for (const bad of [
      '?civ=Franks&n=0',
      '?civ=Franks&n=201',
      '?civ=Franks&n=10&n=20',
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

  it('旧 k/tier/roster 在有效文明、重复、空值与新旧坏参共存时静默剥离，真实坏参仍报错', () => {
    const legacyOnly = parseFormationsQuery('?civ=Chinese&age=4&k=2&tier=high&roster=559:10,546:8,331:12', civs);
    expect(legacyOnly).toMatchObject({
      kind: 'civ',
      civ: 'Chinese',
      needsCanonicalize: true,
      canonicalSearch: '?civ=Chinese&age=4',
      batch: { kind: 'valid', values: { total: 30, hasExplicitTotal: false } },
    });

    const repeated = parseFormationsQuery('?civ=Franks&k=&tier=&roster=&k=1&k=2&tier=high&tier=low', civs);
    expect(repeated).toMatchObject({
      kind: 'civ',
      needsCanonicalize: true,
      canonicalSearch: '?civ=Franks',
      batch: { kind: 'valid' },
    });

    const badTotal = parseFormationsQuery('?civ=Franks&k=999&tier=bad&n=0', civs);
    expect(badTotal.kind).toBe('civ');
    if (badTotal.kind === 'civ') {
      expect(badTotal.batch.kind).toBe('invalid');
      expect(badTotal.canonicalSearch).toBe('?civ=Franks&n=0');
    }

    const badLock = parseFormationsQuery('?civ=Franks&roster=bad&lock=36:0', civs);
    expect(badLock.kind).toBe('civ');
    if (badLock.kind === 'civ') {
      expect(badLock.batch.kind).toBe('invalid');
      expect(badLock.queue.kind).toBe('default');
    }

    const enemyPreserved = parseFormationsQuery('?civ=Chinese&age=4&k=2&ec=Franks&ea=4&enemy=569&partner=none&n=32', civs);
    expect(enemyPreserved.kind).toBe('civ');
    if (enemyPreserved.kind === 'civ') {
      expect(enemyPreserved.batch).toMatchObject({ kind: 'valid', values: { total: 32 } });
      expect(enemyPreserved.enemy.kind).toBe('valid');
      expect(enemyPreserved.canonicalSearch).toContain('ec=Franks');
      expect(enemyPreserved.canonicalSearch).not.toContain('k=');
    }
  });

  it('低于职责下限是二类原位纠错，坏锁定参数是三类坏链，严格区分', async () => {
    const route = findFormationRoute('Franks', 'franks-throwing-axeman-light-cav')!;
    const inPlace = (await projectFormationWithEnemy('Franks', route, catalog, {
      batchQuery: { kind: 'valid', values: { total: 1, hasExplicitTotal: true } },
      includeBatch: true,
    }))!;
    expect(inPlace.batch!.evaluation.linkError).toBeNull();
    expect(inPlace.batch!.evaluation.inPlaceError?.kind).toBe('total-out-of-range');
    expect(inPlace.batch!.evaluation.inPlaceError?.minTotal).toBe(2);
    expect(inPlace.batch!.evaluation.inPlaceError?.suggestedTotal).toBe(2);
    expect(inPlace.batch!.evaluation.rows).toBeNull();
    expect(inPlace.batch!.evaluation.totals).toBeNull();

    const badLock = (await projectFormationWithEnemy('Franks', route, catalog, {
      batchQuery: { kind: 'valid', values: { total: 30, locks: [{ uid: 531, qty: 10 }], hasExplicitTotal: true } },
      includeBatch: true,
    }))!;
    expect(badLock.batch!.evaluation.linkError).toBe('链接里的小队锁定参数与当前组合不符。');
    expect(badLock.batch!.evaluation.inPlaceError).toBeNull();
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
