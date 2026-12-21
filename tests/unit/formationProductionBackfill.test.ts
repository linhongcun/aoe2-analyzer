import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { findFormationRoute, resolveFormationPick } from '../../src/domain/civFormations';
import { evaluateFormationBatch } from '../../src/domain/formationBatch';
import {
  buildApplyBackfillHref,
  buildFormationBackfillReceipt,
  buildReturnOriginalHref,
  evaluateProductionBackfill,
  verifyFormationProductionOrigin,
} from '../../src/domain/formationProductionBackfill';
import { projectFormationBatch } from '../../src/domain/formationBatchActions';
import {
  decodeFormationProductionOrigin,
  encodeFormationProductionOrigin,
  stripProductionFmFromLegacySearch,
  type FormationProductionOriginV1,
} from '../../src/domain/formationProductionOrigin';
import { resolveDefaultImperialProductionTechs } from '../../src/domain/formationProductionTechs';
import { parseFormationsQuery } from '../../src/domain/formationRoute';
import {
  calculateProduction,
  decodeProductionWithDiagnostics,
  DEFAULT_PRODUCTION,
  productionBuildings,
  type ProductionConfig,
  type ProductionContext,
} from '../../src/domain/production';
import { productionMode } from '../../src/domain/productionMode';
import { encodeProductionPreservingUnfixed, SUPPLY_PARAM_KEYS } from '../../src/domain/productionSupplyCodec';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../src/domain/productionSupplyTypes';

const plan = (override: Partial<ProductionConfig>): ProductionConfig => ({
  ...DEFAULT_PRODUCTION,
  rows: DEFAULT_PRODUCTION.rows.map((r) => ({ ...r })),
  ...override,
});

describe('fm= 来源核验、逐键解析错误留存与主动回填联动', () => {
  let ctx: ProductionContext;
  const catalogIndex = {
    findFormationRoute,
    resolveFormationPick: resolveFormationPick as unknown as Parameters<typeof verifyFormationProductionOrigin>[2]['resolveFormationPick'],
  };

  beforeAll(async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    ctx = { core, trees };
  });

  it('fm= 仅 legacy 拆离、两层真值核验、prev* 跨字段与重复/转义键拦截', () => {
    const reservedCases = [
      '?mode=train-total&fm=%ZZ',
      '?mode=train-compare&v=1&unit=38&age=3&n=10&fm=%ZZ',
      '?%6dode=train-total&fm=%ZZ',
      '?mode=army-cost&fm=%ZZ',
      '?mode=army-supply&fm=%ZZ',
      '?asv=1&fm=%ZZ',
      '?ac1=1&fm=%ZZ',
      '?v=1&fm=%ZZ',
    ];
    for (const s of reservedCases) {
      expect(stripProductionFmFromLegacySearch(s), s).toBe(s);
      expect(decodeFormationProductionOrigin(s).kind, s).toBe('absent');
      expect(productionMode(s).kind, s).not.toBe('legacy');
    }
    expect(productionMode('?fm=%ZZ').kind).toBe('legacy');
    expect(decodeFormationProductionOrigin('?fm=%ZZ').kind).toBe('invalid');
    expect(decodeFormationProductionOrigin('?%66m=%ZZ').kind).toBe('invalid');
    expect(decodeFormationProductionOrigin('?fm=%7B%7D&%66m=%7B%7D').kind).toBe('invalid');

    const baseOrigin: FormationProductionOriginV1 = {
      v: 1, civ: 'Franks', route: 'franks-paladin-skirmisher', age: 4, unitIds: [569, 6],
      prevMode: 'pace', prevPace: '3', prevWalk: 3, prevFarm: 1, prevStech: 'default',
      sentRows: [{ unit: 569, building: 101, count: 4 }, { unit: 6, building: 87, count: 4 }],
      sentTechs: [13, 14, 55, 182, 202, 203, 213, 249, 278, 315, 493],
      sentWalk: 3, sentFarm: 1, sentMaha: false,
    };
    const okParsed = decodeFormationProductionOrigin(`?civ=Franks&age=4&fm=${encodeFormationProductionOrigin(baseOrigin)}`);
    expect(okParsed.kind).toBe('parsed');
    if (okParsed.kind === 'parsed') expect(verifyFormationProductionOrigin(ctx, okParsed.origin, catalogIndex).ok).toBe(true);

    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({ ...baseOrigin, extra: 1 } as unknown as FormationProductionOriginV1)}`).kind).toBe('invalid');
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({ ...baseOrigin, prevMode: 'split' })}`).kind).toBe('invalid');
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({ ...baseOrigin, prevMode: 'bldg', prevQueue: [{ unit: 569, building: 101, count: 0 }, { unit: 6, building: 87, count: 0 }] })}`).kind).toBe('invalid');
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({ ...baseOrigin, prevSites: [{ unit: 569, building: 101, count: 4 }] as unknown as FormationProductionOriginV1['prevSites'] })}`).kind).toBe('invalid');

    expect(verifyFormationProductionOrigin(ctx, { ...baseOrigin, pick: '531' }, catalogIndex).ok).toBe(false);
    expect(verifyFormationProductionOrigin(ctx, { ...baseOrigin, route: 'britons-imperial-arbalester-halberdier' }, catalogIndex).ok).toBe(false);
    expect(verifyFormationProductionOrigin(ctx, { ...baseOrigin, prevSites: [{ unit: 569, building: 87 }] }, catalogIndex).ok).toBe(false);
    expect(verifyFormationProductionOrigin(ctx, { ...baseOrigin, prevMode: 'bldg', prevPace: undefined, prevQueue: [{ unit: 359, building: 12, count: 2 }, { unit: 6, building: 87, count: 4 }] }, catalogIndex).ok).toBe(false);
    expect(verifyFormationProductionOrigin(ctx, { ...baseOrigin, prevMaha: false }, catalogIndex).ok).toBe(false);

    const geoDefaults = resolveDefaultImperialProductionTechs({ ctx, civ: 'Georgians', refillUnitIds: [441, 474], rowBuildings: [101, 87] });
    const geoOrigin: FormationProductionOriginV1 = {
      v: 1, civ: 'Georgians', route: 'georgians-monaspa-field', pick: '441.474', age: 4, unitIds: [441, 474],
      prevMode: 'bldg', prevQueue: [{ unit: 441, building: 101, count: 5 }, { unit: 474, building: 87, count: 5 }],
      prevWalk: 3, prevFarm: 1, prevStech: 'default', prevManualN: 100, ctechIds: [924],
      sentRows: [{ unit: 441, building: 101, count: 5 }, { unit: 474, building: 87, count: 5 }],
      sentTechs: [...geoDefaults.techIds],
      sentWalk: 3, sentFarm: 1, sentMaha: false,
    };
    const geoVer = verifyFormationProductionOrigin(ctx, geoOrigin, catalogIndex);
    expect(geoVer.ok).toBe(true);
    if (geoVer.ok) {
      const modCfg = plan({
        civ: 'Georgians', age: 4, walk: 4, farm: 0.5,
        techs: [...geoDefaults.techIds],
        rows: [{ unit: 441, building: 101, count: '6' }, { unit: 474, building: 87, count: '5' }],
      });
      const evalRes = evaluateProductionBackfill({
        ctx, originState: { kind: 'verified', rawFm: 'raw', verified: geoVer.verified },
        currentConfig: modCfg, currentResult: calculateProduction(ctx, modCfg), linkErrors: [], hasInvalidDraft: false,
      });
      expect(evalRes.canApply).toBe(true);
      if (evalRes.canApply) {
        const applyHref = buildApplyBackfillHref(ctx, geoVer.verified, evalRes);
        expect(applyHref).toContain('sm=bldg');
        expect(applyHref).toContain('ctech=924');
        expect(applyHref).toContain('sw=4');
        expect(applyHref).toContain('sf=0.5');
        expect(applyHref).not.toContain('stech=');
        const returnHref = buildReturnOriginalHref(geoVer.verified);
        expect(returnHref).toContain('n=100');
        expect(returnHref).not.toContain('sw=4');
        expect(parseFormationsQuery(applyHref.replace(/^\/formations/, ''), civs).kind).toBe('civ');
      }
    }
  });

  it('逐字段 rawInvalid 留存、供给逐键隔离与重设供给清整组', () => {
    const rawBroken = decodeProductionWithDiagnostics('?civ=Franks&age=4&walk=99&rows=569:101:4,broken');
    const afterRowEdit = encodeProductionPreservingUnfixed(
      { ...rawBroken.config, rows: [{ unit: 569, building: 101, count: '5' }] },
      rawBroken.rawInvalid,
      { kind: 'rows-edit' },
      'RAWFM',
    );
    expect(afterRowEdit).toContain('rows=569%3A101%3A5%2Cbroken');
    expect(afterRowEdit).toContain('walk=99');
    expect(afterRowEdit).toContain('&fm=RAWFM');
    expect(decodeProductionWithDiagnostics(afterRowEdit).errors.length).toBeGreaterThanOrEqual(2);

    const afterDiscard = encodeProductionPreservingUnfixed(
      { ...rawBroken.config, rows: [{ unit: 569, building: 101, count: '5' }] },
      rawBroken.rawInvalid,
      { kind: 'rows-discard-dropped' },
      'RAWFM',
    );
    expect(afterDiscard).not.toContain('broken');
    expect(afterDiscard).toContain('walk=99');

    const benBad = decodeProductionWithDiagnostics('?civ=Bengalis&age=4&walk=99&sup=1&maha=bad&ftech=bad&rows=359:12:6,6:87:6');
    expect(Object.keys(benBad.rawInvalid.supply ?? {}).sort()).toEqual(['ftech', 'maha']);
    const afterShips = encodeProductionPreservingUnfixed(
      { ...benBad.config, supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships: '1' } },
      benBad.rawInvalid,
      { kind: 'supply-keys', keys: ['ships'] },
      null,
    );
    expect(afterShips).toContain('maha=bad');
    expect(afterShips).toContain('ftech=bad');
    const afterMaha = encodeProductionPreservingUnfixed(
      { ...benBad.config, supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships: '1', mahayana: true } },
      decodeProductionWithDiagnostics(afterShips).rawInvalid,
      { kind: 'supply-keys', keys: ['maha'] },
      null,
    );
    expect(afterMaha).not.toContain('maha=bad');
    expect(afterMaha).toContain('ftech=bad');
    const afterResetSupply = encodeProductionPreservingUnfixed(
      { ...benBad.config, supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true } },
      benBad.rawInvalid,
      { kind: 'supply-reset-all' },
      null,
    );
    expect(afterResetSupply).not.toContain('maha=bad');
    expect(afterResetSupply).not.toContain('ftech=bad');
    expect(afterResetSupply).toContain('walk=99');
    expect(SUPPLY_PARAM_KEYS).toHaveLength(15);
  });

  it('27 套付费解锁的反事实校验、gtr 归一 506、波斯 488 切换、10 类外供忽略与 techs=x 阻断', () => {
    const coreCatalog = { ...ctx, data: civFormationContent };
    let unlockCount = 0;
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        if (route.age !== 4) continue;
        const groups = route.units.choices?.length ? route.units.choices : [[]];
        for (const group of groups) {
          const unitIds = [...new Set([...route.units.core, ...group])];
          const baseEval = evaluateFormationBatch({ civ: entry.civ, age: 4, effectiveOurUnits: unitIds, catalog: coreCatalog as never, batchRoleOverrides: route.batchRoleOverrides });
          if (!baseEval.requiredUnlocks.length) continue;
          unlockCount += 1;
          const unlockIds = baseEval.requiredUnlocks.map((u) => u.techId);
          const sentRows = unitIds.map((uid) => {
            const unit = ctx.core.unitById[uid]!;
            const bld = productionBuildings(ctx, { civ: entry.civ, age: 4, walk: 3, farm: 1, techs: unlockIds, rows: [] }, unit)[0]!;
            return { unit: uid, building: bld, count: 2 };
          });
          const origin: FormationProductionOriginV1 = {
            v: 1, civ: entry.civ, route: route.id,
            ...(group.length && group !== route.units.choices?.[0] ? { pick: group.join('.') } : {}),
            age: 4, unitIds, prevMode: 'pace', prevPace: '3', unlockIds,
            sentRows, sentTechs: [...unlockIds, 315], sentWalk: 3, sentFarm: 1, sentMaha: entry.civ === 'Bengalis',
          };
          const ver = verifyFormationProductionOrigin(ctx, origin, catalogIndex);
          expect(ver.ok, `${entry.civ}/${route.id}`).toBe(true);
          if (!ver.ok) continue;

          const unlockedOffCfg = plan({ civ: entry.civ, age: 4, techs: [315], rows: sentRows.map((r) => ({ ...r, count: String(r.count) })) });
          const allowed = evaluateProductionBackfill({
            ctx, originState: { kind: 'verified', rawFm: 'raw', verified: ver.verified },
            currentConfig: unlockedOffCfg, currentResult: calculateProduction(ctx, unlockedOffCfg), linkErrors: [], hasInvalidDraft: false,
          });
          expect(allowed.canApply, `${entry.civ}/${route.id} counterfactual`).toBe(true);
          if (allowed.canApply) expect(allowed.missingPaidUnlocks).toEqual(unlockIds);

          const badTech = decodeProductionWithDiagnostics(`?civ=${entry.civ}&age=4&techs=x&rows=${sentRows.map((r) => `${r.unit}:${r.building}:${r.count}`).join(',')}`);
          const persisted = encodeProductionPreservingUnfixed(badTech.config, badTech.rawInvalid, { kind: 'rows-edit' }, 'RAWFM');
          expect(persisted).toContain('techs=x');
          const blocked = evaluateProductionBackfill({
            ctx, originState: { kind: 'verified', rawFm: 'RAWFM', verified: ver.verified },
            currentConfig: badTech.config, currentResult: calculateProduction(ctx, badTech.config), linkErrors: decodeProductionWithDiagnostics(persisted).errors, hasInvalidDraft: false,
          });
          expect(blocked.canApply).toBe(false);

          // P1-1: 缺解锁落地与恢复解锁时完整保留待恢复队列（含 0 座暂停受限行）
          const queueCases = sentRows.length >= 2
            ? [sentRows, sentRows.map((row, idx) => (idx === 0 ? { ...row, count: 0 } : row))]
            : [sentRows];
          for (const rows of queueCases) {
            const lockedProj = projectFormationBatch({
              civ: entry.civ,
              route,
              effectiveUnitIds: unitIds,
              activePick: group.length && group !== route.units.choices?.[0] ? group.join('.') : '',
              catalog: coreCatalog as never,
              queueQuery: { kind: 'explicit', rows },
              steadyQuery: { kind: 'valid', values: { mode: 'bldg', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: true } },
            });
            expect(lockedProj.production.needsUnlock, `${entry.civ}/${route.id} locked`).toBe(true);
            expect(lockedProj.production.queueError, `${entry.civ}/${route.id} queueError`).toBeNull();
            expect(lockedProj.production.isCustomQueue, `${entry.civ}/${route.id} isCustomQueue`).toBe(true);
            expect(lockedProj.production.activeQueue, `${entry.civ}/${route.id} pending queue`).toEqual(rows);

            const unlockedProj = projectFormationBatch({
              civ: entry.civ,
              route,
              effectiveUnitIds: unitIds,
              activePick: group.length && group !== route.units.choices?.[0] ? group.join('.') : '',
              catalog: coreCatalog as never,
              batchQuery: { kind: 'valid', values: { total: 70, age: 4, hasExplicitTotal: false, unlockTechIds: unlockIds, costTechIds: [] } },
              queueQuery: { kind: 'explicit', rows: lockedProj.production.activeQueue },
              steadyQuery: { kind: 'valid', values: { mode: 'bldg', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: true } },
            });
            expect(unlockedProj.production.queueError, `${entry.civ}/${route.id} restored queueError`).toBeNull();
            expect(unlockedProj.production.activeQueue, `${entry.civ}/${route.id} restored queue`).toEqual(rows);
            expect(unlockedProj.production.steady?.ok, `${entry.civ}/${route.id} restored steady`).toBe(true);
          }
        }
      }
    }
    expect(unlockCount).toBe(27);

    // P1-4: 法兰克 4+4 -> 5+4、取消征招与外供捕鱼船的回填摘要回执
    const frDefaults = resolveDefaultImperialProductionTechs({ ctx, civ: 'Franks', refillUnitIds: [569, 6], rowBuildings: [101, 87] });
    const frOrigin: FormationProductionOriginV1 = {
      v: 1, civ: 'Franks', route: 'franks-paladin-skirmisher', age: 4, unitIds: [569, 6],
      prevMode: 'pace', prevPace: '3', prevWalk: 3, prevFarm: 1, prevStech: 'default',
      sentRows: [{ unit: 569, building: 101, count: 4 }, { unit: 6, building: 87, count: 4 }],
      sentTechs: [...frDefaults.techIds], sentWalk: 3, sentFarm: 1, sentMaha: false,
    };
    const frVer = verifyFormationProductionOrigin(ctx, frOrigin, catalogIndex);
    expect(frVer.ok).toBe(true);
    if (frVer.ok) {
      const frCfg = plan({
        civ: 'Franks', age: 4,
        techs: frDefaults.techIds.filter((id) => id !== 315),
        rows: [{ unit: 569, building: 101, count: '5' }, { unit: 6, building: 87, count: '4' }],
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships: '1' },
      });
      const frEval = evaluateProductionBackfill({
        ctx, originState: { kind: 'verified', rawFm: 'raw', verified: frVer.verified },
        currentConfig: frCfg, currentResult: calculateProduction(ctx, frCfg), linkErrors: [], hasInvalidDraft: false,
      });
      expect(frEval.canApply).toBe(true);
      if (frEval.canApply) {
        const receipt = buildFormationBackfillReceipt(ctx, frVer.verified, frEval);
        expect(receipt.changes.some((line) => line.includes('5 座'))).toBe(true);
        expect(receipt.changes.some((line) => line.includes('征招'))).toBe(true);
        expect(receipt.ignoredExternalSupplies.some((line) => line.includes('捕鱼船'))).toBe(true);
      }
    }

    const hinOrigin: FormationProductionOriginV1 = {
      v: 1, civ: 'Hindustanis', route: 'hindustani-camel-handcannon', age: 4, unitIds: [330, 5],
      prevMode: 'pace', prevPace: '3', unlockIds: [47],
      sentRows: [{ unit: 330, building: 101, count: 4 }, { unit: 5, building: 87, count: 4 }],
      sentTechs: [47, 315], sentWalk: 3, sentFarm: 1, sentMaha: false,
    };
    const hinVer = verifyFormationProductionOrigin(ctx, hinOrigin, catalogIndex);
    if (hinVer.ok) {
      const hinCfg = plan({
        civ: 'Hindustanis', age: 4, techs: [47, 315],
        rows: [{ unit: 330, building: 101, count: '4' }, { unit: 5, building: 87, count: '4' }],
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '2', atheism: true, ships: '3', foodTask: 'fish', grandTrunkRoad: true },
      });
      const hinEval = evaluateProductionBackfill({
        ctx, originState: { kind: 'verified', rawFm: 'raw', verified: hinVer.verified },
        currentConfig: hinCfg, currentResult: calculateProduction(ctx, hinCfg), linkErrors: [], hasInvalidDraft: false,
      });
      expect(hinEval.canApply).toBe(true);
      if (hinEval.canApply) {
        expect(Array.isArray(hinEval.nextStech) && hinEval.nextStech.includes(506)).toBe(true);
        expect(hinEval.ignoredExternalSupplies.length).toBeGreaterThanOrEqual(4);
      }
    }

    const persOn = calculateProduction(ctx, plan({ civ: 'Persians', age: 4, techs: [13, 14, 55, 182, 202, 203, 213, 221, 249, 278, 279, 315, 488], rows: [{ unit: 359, building: 12, count: '6' }, { unit: 24, building: 87, count: '7' }] }));
    const persOff = calculateProduction(ctx, plan({ civ: 'Persians', age: 4, techs: [13, 14, 55, 182, 202, 203, 213, 221, 249, 278, 279, 315], rows: [{ unit: 359, building: 12, count: '6' }, { unit: 24, building: 87, count: '7' }] }));
    expect([persOn.total, persOff.total]).toEqual([78, 97]);
  });
});
