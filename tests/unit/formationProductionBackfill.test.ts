import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { findFormationRoute, resolveFormationPick } from '../../src/domain/civFormations';
import { evaluateFormationBatch } from '../../src/domain/formationBatch';
import {
  buildApplyBackfillHref,
  buildFormationBackfillReceipt,
  buildReturnOriginalHref,
  collectIgnoredExternalSupplies,
  evaluateProductionBackfill,
  extractCarriedFormationSupply,
  FORMATION_CARRIED_SUPPLY_QUERY_KEYS,
  verifyFormationProductionOrigin,
} from '../../src/domain/formationProductionBackfill';
import { projectFormationBatch } from '../../src/domain/formationBatchActions';
import {
  decodeFormationProductionOrigin,
  encodeFormationProductionOrigin,
  stripProductionFmFromLegacySearch,
  type FormationProductionOriginV1,
} from '../../src/domain/formationProductionOrigin';
import { defaultFormationSteadyValues } from '../../src/domain/formationSteadyRoute';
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

const relicData = validRelicIncomeData(RELIC_INCOME_RAW) ? (RELIC_INCOME_RAW as RelicIncomeData) : undefined;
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
    expect(SUPPLY_PARAM_KEYS).toHaveLength(16);
  });

  it('27 套付费解锁的反事实校验、gtr 归一 506、波斯 488 切换、10 类外供忽略与 techs=x 阻断', () => {
    const coreCatalog = { ...ctx, data: civFormationContent };
    let unlockCount = 0;
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        if (route.age !== 4 || route.style === 'fun') continue;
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
              steadyQuery: { kind: 'valid', values: defaultFormationSteadyValues(true) },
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
              batchQuery: { kind: 'valid', values: { total: 70, hasExplicitTotal: false, unlockTechIds: unlockIds, costTechIds: [] } },
              queueQuery: { kind: 'explicit', rows: lockedProj.production.activeQueue },
              steadyQuery: { kind: 'valid', values: defaultFormationSteadyValues(true) },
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
  }, 15_000);

  it('carryExtendedSupply 缺省零回归、opt-in 承接 10 键协议、R2 6 组负例防复活与 3 组正例提取', () => {
    // 6 组负例：勃艮第 754（128村）、越南 629（119村）、魏 1061（67村）× (supply undefined / { enabled: false })
    const negCases = [
      {
        civ: 'Burgundians', route: 'burgundians-halberdier-handcannon-bbc', tech: 754, key: 'vin',
        rows: [{ unit: 359, building: 12, count: 5 }, { unit: 5, building: 87, count: 7 }, { unit: 36, building: 49, count: 2 }],
        expectedVillagers: 128,
        expectedOnVillagers: 126,
      },
      {
        civ: 'Vietnamese', route: 'vietnamese-halberdier-rattan', tech: 629, key: 'pm',
        rows: [{ unit: 359, building: 12, count: 4 }, { unit: 1131, building: 82, count: 5 }],
        expectedVillagers: 119,
        expectedOnVillagers: 117,
      },
      {
        civ: 'Wei', route: 'wei-hussar-elite-skirmisher', tech: 1061, key: 'tuntian',
        rows: [{ unit: 441, building: 101, count: 4 }, { unit: 6, building: 87, count: 5 }],
        expectedVillagers: 67,
        expectedOnVillagers: 61,
      },
    ] as const;

    for (const tc of negCases) {
      const entry = civFormationContent.find((c) => c.civ === tc.civ)!;
      const route = entry.routes.find((r) => r.id === tc.route)!;
      const unitIds = tc.rows.map((r) => r.unit);
      const evalBase = evaluateFormationBatch({ civ: tc.civ, age: 4, effectiveOurUnits: unitIds, catalog: { ...ctx, data: civFormationContent } as never, batchRoleOverrides: route.batchRoleOverrides });
      const unlockIds = evalBase.requiredUnlocks.map((u) => u.techId);
      const defaults = resolveDefaultImperialProductionTechs({ ctx, civ: tc.civ, refillUnitIds: unitIds, rowBuildings: tc.rows.map((r) => r.building), activePaidUnlockIds: unlockIds });
      const origin: FormationProductionOriginV1 = {
        v: 1, civ: tc.civ, route: route.id, age: 4, unitIds,
        prevMode: 'pace', prevPace: '3', ...(unlockIds.length ? { unlockIds } : {}),
        sentRows: tc.rows.map((r) => ({ ...r })),
        sentTechs: [...new Set([...defaults.techIds, tc.tech])].sort((a, b) => a - b),
        sentWalk: 3, sentFarm: 1, sentMaha: false,
      };
      const ver = verifyFormationProductionOrigin(ctx, origin, catalogIndex);
      expect(ver.ok, `${tc.civ} origin`).toBe(true);
      if (!ver.ok) continue;

      for (const supplyMode of ['undefined', 'disabled'] as const) {
        const cfg = plan({
          civ: tc.civ, age: 4, techs: [...origin.sentTechs],
          rows: tc.rows.map((r) => ({ ...r, count: String(r.count) })),
          ...(supplyMode === 'disabled' ? { supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: false } } : {}),
        });
        const effTechs = new Set([...origin.sentTechs, tc.tech]);
        const extracted = extractCarriedFormationSupply(cfg, tc.civ, effTechs);
        expect(extracted, `${tc.civ}/${supplyMode}`).toEqual({ carriedSupply: undefined, remainingIgnored: [], summaryLabels: [] });
        expect(collectIgnoredExternalSupplies(cfg, effTechs, { carryExtendedSupply: true })).toEqual([]);
        const calcRes = calculateProduction(ctx, cfg);
        expect(calcRes.total, `${tc.civ}/${supplyMode} vils`).toBe(tc.expectedVillagers);
        const evalRes = evaluateProductionBackfill({
          ctx, originState: { kind: 'verified', rawFm: 'raw', verified: ver.verified },
          currentConfig: cfg, currentResult: calcRes,
          linkErrors: [], hasInvalidDraft: false,
          carryExtendedSupply: true,
        });
        expect(evalRes.canApply, `${tc.civ}/${supplyMode} apply`).toBe(true);
        if (!evalRes.canApply) continue;
        expect(evalRes.carriedSupply).toBeUndefined();
        expect(evalRes.ignoredExternalSupplies).toEqual([]);
        const href = buildApplyBackfillHref(ctx, ver.verified, evalRes, { carryExtendedSupply: true });
        for (const k of ['vin', 'pm', 'tuntian', 'tunt'] as const) expect(new URLSearchParams(href.split('?')[1]).has(k), `${tc.civ}/${supplyMode}/${k}`).toBe(false);
        const receipt = buildFormationBackfillReceipt(ctx, ver.verified, evalRes, { carryExtendedSupply: true });
        expect(receipt.carriedSupplies).toEqual([]);
        expect(receipt.changes.some((line) => line.includes('当前外部供给'))).toBe(false);
      }

      // 3 组正例：supply.enabled === true 且对应布尔字段缺省，仅 effectiveTechs 含同文明供给科技 ID
      const posSupply = tc.civ === 'Wei'
        ? { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: { tuntianSoldiers: '100' } }
        : { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true };
      const posCfg = plan({
        civ: tc.civ, age: 4, techs: [...origin.sentTechs],
        rows: tc.rows.map((r) => ({ ...r, count: String(r.count) })),
        supply: posSupply,
      });
      const posCalc = calculateProduction(ctx, posCfg);
      expect(posCalc.total, `${tc.civ} pos vils`).toBe(tc.expectedOnVillagers);
      const posExtracted = extractCarriedFormationSupply(posCfg, tc.civ, new Set([tc.tech]));
      expect(posExtracted.carriedSupply?.enabled, `${tc.civ} positive`).toBe(true);
      const posEval = evaluateProductionBackfill({
        ctx, originState: { kind: 'verified', rawFm: 'raw', verified: ver.verified },
        currentConfig: posCfg, currentResult: posCalc, linkErrors: [], hasInvalidDraft: false,
        carryExtendedSupply: true,
      });
      expect(posEval.canApply, `${tc.civ} pos apply`).toBe(true);
      if (posEval.canApply) {
        expect(posEval.carriedSupply?.enabled).toBe(true);
        const href = buildApplyBackfillHref(ctx, ver.verified, posEval, { carryExtendedSupply: true });
        const qp = new URLSearchParams(href.split('?')[1]);
        expect(qp.get(tc.key), `${tc.civ} pos key`).toBe('1');
        if (tc.civ === 'Wei') expect(qp.get('tunt')).toBe('100');
        const receipt = buildFormationBackfillReceipt(ctx, ver.verified, posEval, { carryExtendedSupply: true });
        expect(receipt.carriedSupplies?.length).toBeGreaterThan(0);
        expect(receipt.changes.some((line) => line.startsWith('当前外部供给：'))).toBe(true);
      }
    }

    // 确认默认 carryExtendedSupply=false 零回归 + 葡萄牙全供给 + 10 键协议完整导出
    expect(FORMATION_CARRIED_SUPPLY_QUERY_KEYS).toEqual(['relics', 'ath', 'feit', 'fc', 'msheep', 'mcow', 'tunt', 'vin', 'pm', 'tuntian']);
    const ptCfg = plan({
      civ: 'Portuguese', age: 4, techs: [],
      rows: [{ unit: 492, building: 87, count: '2' }],
      supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '3', atheism: true, ships: '2', foodTask: 'berries', civSpecific: { feitoria: '2', vineyards: true } },
    });
    const ptExt = extractCarriedFormationSupply(ptCfg, 'Portuguese', new Set([754]));
    expect(ptExt.carriedSupply?.civSpecific).toEqual({ feitoria: '2' });
    expect(ptExt.carriedSupply?.ships).toBe('0');
    expect(ptExt.carriedSupply?.foodTask).toBe('farm');
    expect(ptExt.remainingIgnored).toEqual(['捕鱼船（2 艘）', '非农田食物采集（浆果丛）']);
    expect(ptExt.summaryLabels).toEqual(['圣物（3 件）', '无神论', '大商站（2 座）']);
    expect(collectIgnoredExternalSupplies(ptCfg, new Set(), { carryExtendedSupply: true })).toEqual(ptExt.remainingIgnored);
    // 缺省 carryExtendedSupply 仍保留所有外供于 ignored
    const legacyIgnored = collectIgnoredExternalSupplies(ptCfg, new Set());
    expect(legacyIgnored).toContain('圣物（3 件）');
    expect(legacyIgnored).toContain('大商站');
  });

  it('issue 2584: prevReseed/prevSupply/sentSupply whitelist, mode preservation, leading zeros & civ-supply reset', () => {
    const bgOrigin: FormationProductionOriginV1 = {
      v: 1, civ: 'Burgundians', route: 'burgundians-halberdier-handcannon-bbc', age: 4, unitIds: [359, 5, 36],
      prevMode: 'pace', prevPace: '2', prevWalk: 3, prevFarm: 1, prevStech: 'default', prevReseed: true,
      prevSupply: { relics: '2' }, sentSupply: { relics: '2' }, unlockIds: [47],
      sentRows: [{ unit: 359, building: 12, count: 4 }, { unit: 5, building: 87, count: 7 }, { unit: 36, building: 49, count: 3 }],
      sentTechs: [47], sentWalk: 3, sentFarm: 1, sentMaha: false,
    };
    const dec = decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin(bgOrigin)}`);
    expect(dec.kind).toBe('parsed');
    if (dec.kind !== 'parsed') return;
    const ver = verifyFormationProductionOrigin(ctx, dec.origin, catalogIndex);
    expect(ver.ok).toBe(true);
    if (!ver.ok) return;
    const retUrl = new URL(buildReturnOriginalHref(ver.verified), 'https://example.com');
    expect(retUrl.searchParams.get('reseed')).toBe('1');
    expect(retUrl.searchParams.get('relics')).toBe('2');
    expect(retUrl.searchParams.get('pace')).toBe('2');

    // 仅改供给（含前导零 05）：保留原模式 pace=2 与 reseed=1，不写 queue
    const cfgLeadZero = plan({
      civ: 'Burgundians', age: 4, techs: [47],
      rows: [{ unit: 359, building: 12, count: '4' }, { unit: 5, building: 87, count: '7' }, { unit: 36, building: 49, count: '3' }],
      supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '05', civSpecific: { vineyards: true } },
    });
    const rLeadZero = calculateProduction(ctx, cfgLeadZero, { relicData });
    const evKeep = evaluateProductionBackfill({ ctx, originState: { kind: 'verified', rawFm: dec.rawFm, verified: ver.verified }, currentConfig: cfgLeadZero, currentResult: rLeadZero, linkErrors: [], hasInvalidDraft: false, carryExtendedSupply: true });
    expect(evKeep.canApply).toBe(true);
    if (!evKeep.canApply) return;
    expect(evKeep.queueChanged).toBe(false);
    expect(evKeep.targetMode).toBe('pace');
    const keepHref = new URL(buildApplyBackfillHref(ctx, ver.verified, evKeep, { carryExtendedSupply: true }), 'https://example.com');
    expect(keepHref.searchParams.get('queue')).toBeNull();
    expect(keepHref.searchParams.get('pace')).toBe('2');
    expect(keepHref.searchParams.get('reseed')).toBe('1');
    expect(keepHref.searchParams.get('relics')).toBe('5');
    expect(keepHref.searchParams.get('vin')).toBe('1');
    const keepRec = buildFormationBackfillReceipt(ctx, ver.verified, evKeep, { carryExtendedSupply: true });
    expect(keepRec.changes).toContain('圣物从 2 件调到 5 件');
    expect(keepRec.changes).toContain('勃艮第葡萄园从 关 调到 开');

    // 改队列：切为 sm=bldg 并记录模式变化
    const cfgQueue = { ...cfgLeadZero, rows: [{ unit: 359, building: 12, count: '5' }, { unit: 5, building: 87, count: '7' }, { unit: 36, building: 49, count: '3' }] };
    const evQueue = evaluateProductionBackfill({ ctx, originState: { kind: 'verified', rawFm: dec.rawFm, verified: ver.verified }, currentConfig: cfgQueue, currentResult: calculateProduction(ctx, cfgQueue, { relicData }), linkErrors: [], hasInvalidDraft: false, carryExtendedSupply: true });
    expect(evQueue.canApply && evQueue.queueChanged && evQueue.targetMode === 'bldg').toBe(true);
    if (evQueue.canApply) {
      expect(buildFormationBackfillReceipt(ctx, ver.verified, evQueue, { carryExtendedSupply: true }).changes).toContain('计算模式从 按战损节奏 调到 按建筑座数');
    }

    // 异文明专属快照字段拦截 + tunt 无 tuntian 拦截
    const badSupply = { ...bgOrigin, prevSupply: { feit: '1' } };
    const badDec = decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin(badSupply)}`);
    expect(badDec.kind).toBe('parsed');
    if (badDec.kind === 'parsed') expect(verifyFormationProductionOrigin(ctx, badDec.origin, catalogIndex).ok).toBe(false);
    const badTunt = { ...bgOrigin, prevSupply: { tunt: '10' } };
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin(badTunt)}`).kind).toBe('invalid');
    // 越界前导零不归零
    const badRelicCfg = { ...cfgLeadZero, supply: { ...cfgLeadZero.supply!, relics: '21' } };
    expect(evaluateProductionBackfill({ ctx, originState: { kind: 'verified', rawFm: dec.rawFm, verified: ver.verified }, currentConfig: badRelicCfg, currentResult: calculateProduction(ctx, badRelicCfg, { relicData }), linkErrors: [], hasInvalidDraft: false, carryExtendedSupply: true }).canApply).toBe(false);
  });

  it('issue 2621: 哥特 prevSplit=190 放行、法兰克 prevSplit=181 拒绝与 prevManualN=30 双路还原', () => {
    const gothOrigin: FormationProductionOriginV1 = {
      v: 1, civ: 'Goths', route: 'goths-huskarl-halberdier', age: 4, unitIds: [761, 359],
      prevMode: 'split', prevSplit: 190, prevWalk: 3, prevFarm: 1, prevStech: 'default',
      unlockIds: [16], sentRows: [{ unit: 761, building: 12, count: 4 }, { unit: 359, building: 12, count: 5 }],
      sentTechs: [16], sentWalk: 3, sentFarm: 1, sentMaha: false,
    };
    const gDec = decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin(gothOrigin)}`);
    expect(gDec.kind).toBe('parsed');
    if (gDec.kind === 'parsed') expect(verifyFormationProductionOrigin(ctx, gDec.origin, catalogIndex).ok).toBe(true);

    const frBadSplit: FormationProductionOriginV1 = {
      v: 1, civ: 'Franks', route: 'franks-paladin-skirmisher', age: 4, unitIds: [569, 6],
      prevMode: 'split', prevSplit: 181, prevWalk: 3, prevFarm: 1, prevStech: 'default',
      sentRows: [{ unit: 569, building: 101, count: 4 }, { unit: 6, building: 87, count: 5 }],
      sentTechs: [], sentWalk: 3, sentFarm: 1, sentMaha: false,
    };
    const fDec = decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin(frBadSplit)}`);
    expect(fDec.kind).toBe('parsed');
    if (fDec.kind === 'parsed') expect(verifyFormationProductionOrigin(ctx, fDec.origin, catalogIndex).ok).toBe(false);

    const frManualOrigin: FormationProductionOriginV1 = {
      v: 1, civ: 'Franks', route: 'franks-paladin-skirmisher', age: 4, unitIds: [569, 6],
      prevMode: 'pace', prevPace: '3', prevManualN: 30, prevWalk: 3, prevFarm: 1, prevStech: 'default',
      sentRows: [{ unit: 569, building: 101, count: 4 }, { unit: 6, building: 87, count: 5 }],
      sentTechs: [], sentWalk: 3, sentFarm: 1, sentMaha: false,
    };
    const mDec = decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin(frManualOrigin)}`);
    expect(mDec.kind).toBe('parsed');
    if (mDec.kind !== 'parsed') return;
    const mVer = verifyFormationProductionOrigin(ctx, mDec.origin, catalogIndex);
    expect(mVer.ok).toBe(true);
    if (!mVer.ok) return;
    expect(new URL(buildReturnOriginalHref(mVer.verified), 'https://example.com').searchParams.get('n')).toBe('30');
    const cfg = plan({ civ: 'Franks', age: 4, techs: [], rows: [{ unit: 569, building: 101, count: '4' }, { unit: 6, building: 87, count: '5' }], supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '1', ships: '1' } });
    const ev = evaluateProductionBackfill({ ctx, originState: { kind: 'verified', rawFm: mDec.rawFm, verified: mVer.verified }, currentConfig: cfg, currentResult: calculateProduction(ctx, cfg, { relicData }), linkErrors: [], hasInvalidDraft: false, carryExtendedSupply: true });
    expect(ev.canApply).toBe(true);
    if (ev.canApply) {
      expect(new URL(buildApplyBackfillHref(ctx, mVer.verified, ev, { carryExtendedSupply: true }), 'https://example.com').searchParams.get('n')).toBe('30');
      expect(ev.ignoredExternalSupplies).toEqual(['捕鱼船（1 艘）']);
    }
    const funOrigin: FormationProductionOriginV1 = { ...frManualOrigin, civ: 'Bohemians', route: 'bohemians-fun-hussite-fortress', unitIds: [359, 1706, 1709], sentRows: [{ unit: 359, building: 12, count: 1 }, { unit: 1706, building: 82, count: 1 }, { unit: 1709, building: 49, count: 1 }] };
    expect(verifyFormationProductionOrigin(ctx, funOrigin, catalogIndex)).toEqual({ ok: false, reason: 'route-not-found-or-not-imperial' });
  });
});
