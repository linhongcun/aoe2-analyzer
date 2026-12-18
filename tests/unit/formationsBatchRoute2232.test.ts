import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { civs, loadTrees } from '../../src/data';
import { findFormationRoute, projectFormationBundle, type FormationCatalog } from '../../src/domain/civFormations';
import { validateProductionQueueDraft } from '../../src/domain/formationProductionQueue';
import { buildFormationsSearch, buildProductionTargetHref, parseFormationsQuery } from '../../src/domain/formationRoute';
import { encodeProduction } from '../../src/domain/production';
import { batchToSearchParams, serializeBatchKey } from '../../src/features/formations/logic/formationQueryParams';

const trees = await loadTrees();
const catalog: FormationCatalog = { core: CORE, trees };

describe('阵容推荐批次与队列 URL 编解码、旧键剥离与三类错误分流', () => {
  it('默认态洁净省略，完整分享链仅写 n/unlock/ctech/queue 且绝不复活 17 个退役键', () => {
    expect(batchToSearchParams({ total: 30 })).toEqual({});
    expect(batchToSearchParams({ total: 30 }, { fullShare: true })).toEqual({ n: 30 });
    expect(
      batchToSearchParams(
        { total: 32, unlockTechIds: [47], costTechIds: [488] },
        { fullShare: true },
      ),
    ).toEqual({ n: 32, unlock: '47', ctech: '488' });

    const search = buildFormationsSearch({
      civ: 'Franks',
      age: 4,
      route: 'franks-throwing-axeman-light-cav',
      n: 30,
      unlock: '47',
      ctech: '488',
      queue: '531:82:1,546:101:2',
    });
    expect(search).not.toMatch(/[?&](?:k|tier|roster|lock|kind|ec|enemy|act)=/);
    const parsed = parseFormationsQuery(search, civs);
    expect(parsed.kind).toBe('civ');
    if (parsed.kind === 'civ') {
      expect(parsed.batch).toMatchObject({
        kind: 'valid',
        values: {
          total: 30,
          unlockTechIds: [47],
          costTechIds: [488],
        },
      });
      expect(serializeBatchKey(parsed.batch)).toBe('v:30|47|488');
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

  it('全部 17 个退役键（含 lock 与敌情/调整）静默剥离，真实合法键重复/坏参仍报错', () => {
    const legacyOnly = parseFormationsQuery('?civ=Chinese&age=4&k=2&tier=high&roster=559:10,546:8,331:12', civs);
    expect(legacyOnly).toMatchObject({
      kind: 'civ',
      civ: 'Chinese',
      needsCanonicalize: true,
      canonicalSearch: '?civ=Chinese&age=4',
      batch: { kind: 'valid', values: { total: 30, hasExplicitTotal: false } },
    });

    const repeated = parseFormationsQuery('?civ=Franks&k=&tier=&roster=&k=1&k=2&tier=high&tier=low&lock=36:0&lock=531:10&kind=rush&kind=archer', civs);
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

    // Legal duplicate key alongside retired keys must still report invalid (not swallowed)
    const dupNWithRetired = parseFormationsQuery('?civ=Franks&n=10&n=20&kind=rush&lock=1:2', civs);
    expect(dupNWithRetired.kind).toBe('civ');
    if (dupNWithRetired.kind === 'civ') {
      expect(dupNWithRetired.needsCanonicalize).toBe(true);
      expect(dupNWithRetired.canonicalSearch).toBe('?civ=Franks&n=10&n=20');
      expect(dupNWithRetired.batch.kind).toBe('invalid');
    }

    // Story 6: Wei 40-unit old bookmark with retired enemy/act/lock keys canonicalizes cleanly
    const weiStory6 = parseFormationsQuery('?civ=Wei&age=4&kind=rush&eg=1&ec=Franks&ea=4&enemy=569&partner=none&act=tight&lock=2567:20&n=40', civs);
    expect(weiStory6).toMatchObject({
      kind: 'civ',
      civ: 'Wei',
      needsCanonicalize: true,
      canonicalSearch: '?civ=Wei&age=4&n=40',
      batch: { kind: 'valid', values: { total: 40, hasExplicitTotal: true } },
    });

    // Retired keys only without civ return clean empty state
    expect(parseFormationsQuery('?kind=rush&ec=Franks&lock=36:0&act=tight', civs)).toEqual({
      kind: 'empty',
      age: { kind: 'default' },
      needsCanonicalize: true,
      canonicalSearch: '',
    });
  });

  it('低于职责下限是二类原位纠错，不产生旧链接锁定报错', async () => {
    const route = findFormationRoute('Franks', 'franks-throwing-axeman-light-cav')!;
    const inPlace = (await projectFormationBundle('Franks', route, catalog, {
      batchQuery: { kind: 'valid', values: { total: 1, hasExplicitTotal: true } },
    }))!;
    expect(inPlace.batch.evaluation.linkError).toBeNull();
    expect(inPlace.batch.evaluation.inPlaceError?.kind).toBe('total-out-of-range');
    expect(inPlace.batch.evaluation.inPlaceError?.minTotal).toBe(2);
    expect(inPlace.batch.evaluation.inPlaceError?.suggestedTotal).toBe(2);
    expect(inPlace.batch.evaluation.rows).toBeNull();
    expect(inPlace.batch.evaluation.totals).toBeNull();
  });

  it('损坏 queue 仅隔离持续生产，不阻断训练总价核费与单侧单位 PK', async () => {
    const route = findFormationRoute('Franks', 'franks-throwing-axeman-light-cav')!;
    const res = (await projectFormationBundle('Franks', route, catalog, {
      queueQuery: { kind: 'invalid', reason: '生产建筑队列参数格式无效。' },
    }))!;
    expect(res.batch.production.queueError).toBe('生产建筑队列参数格式无效。');
    expect(res.batch.production.href).toBeUndefined();
    expect(res.batch.production.canOpenModal).toBe(true);
    expect(res.batch.trainTotal.href).toBeDefined();
    expect(res.batch.duel.href).toBeDefined();
    expect(res.batch.duel.href).not.toContain('mb=');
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
