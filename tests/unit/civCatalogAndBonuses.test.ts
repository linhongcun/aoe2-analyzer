/**
 * Consolidated civ catalog, browse/filter/return snapshot, kit assembly, civ_meta,
 * bonus level/techFx/evidence loader & float bonus formatting tests
 * (#518 / #833 / #857 / #872 / #965 / #1030 / #1122 / #1440 / #1490 / #1513 / #1685 / #1780 / #1831).
 */
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NavigationType } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports } from '../../scripts/check-layers.mjs';
import civsJson from '../../data/game/civs.json';
import effectsJson from '../../data/game/effects.json';
import techsJson from '../../data/game/techs.json';
import civMeta from '../../data/sources/civ_meta.json';
import { civByEn, civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { bonusLevel } from '../../src/domain/bonusUsage';
import {
  allCivBonuses,
  bonusAffects,
  bonusExample,
  bonusUnavailableTechs,
  buildTechByEn,
  civBonuses,
  datEntryUnavailableTechs,
} from '../../src/domain/civBonus';
import {
  BONUS_DIALOG_RECOVERY_STORAGE_KEY,
  BONUS_DIALOG_RECOVERY_WINDOW_MS,
  clearBonusDialogRecoveryIntent,
  consumeBonusDialogRecoveryIntent,
  isValidBonusDialogRecoveryIntent,
  parseBonusDialogRecoveryIntent,
  peekBonusDialogRecoveryIntent,
  saveBonusDialogRecoveryIntent,
  serializeBonusDialogRecoveryIntent,
  type ReloadStorageLike,
} from '../../src/domain/chunkRecovery';
import { civRegionalUnitItems, civUniqueTechs, civUniqueUnitItems, civUniqueUnits, kitUpgradeLabel, relatedRegionalLines } from '../../src/domain/civKit';
import { parseRequirements } from '../../src/domain/civRequirements';
import { regionalUnitLines } from '../../src/domain/civUnits';
import { DLCS } from '../../src/domain/dlc';
import { TECH_EFFECTS } from '../../src/domain/effects';
import { civStatus, simulate } from '../../src/domain/simulator';
import { createEvidenceLoader } from '../../src/features/civs/components/evidenceLoader';
import { committedDestination, isUnmodifiedPrimaryClick, matchesBonusReturn, type BonusSnapshot } from '../../src/features/civs/components/useCivBonusReturn';
import {
  civCatalogRevealDelta,
  matchesCivCatalogReturn,
  focusCatalogTarget,
  claimCatalogArrival,
  type CivCatalogSnapshot,
} from '../../src/features/civs/components/useCivCatalogReturn';
import {
  browseCivs,
  browseDetailPath,
  coveredCivTypesFromDesc,
  readBrowseReturn,
  splitUniqueUnitLabel,
  suggestedRequirements,
  supplementalCivTypes,
  uniqueUnitLabel,
  writeBrowseQuery,
  type BrowseFilters,
} from '../../src/features/civs/logic/browse';
import {
  captureEntityReturnSnapshot,
  consumeEntityReturnSnapshot,
  ENTITY_CATALOG_RETURN_LIMIT,
  findEntityReturnById,
  makeEntityReturnState,
  parseEntityReturnSnapshots,
  readEntityReturnSnapshots,
  readEntityReturnState,
  resolveEntityReturnRequest,
  validateEntityReturnSnapshot,
} from '../../src/shared/utils/entityCatalogReturn';
import { filterCivs } from '../../src/features/civs/logic/filter';
import { civBonusIcon, civBonusIconMatch } from '../../src/features/civs/logic/civBonusIcon';
import { CivBonusText } from '../../src/features/civs/components/civBonusText';
import { BonusRowText } from '../../src/features/bonuses/components/bonusRowText';
import { BONUS_EPS, fmtBonusDelta, fmtBonusNum, fmtStat, hasBonusDelta } from '../../src/shared/utils/simFormat';
import { ctx as simCtx, techs, trees, units } from './helpers';

const browseCtx = { units, techs, trees };
const emptyFilters: BrowseFilters = { q: '', ty: '', dlc: '' };
const bonusById = (civEn: string, idx: number) => civBonuses(civByEn(civEn)!)[idx]!;
const none = new Set<number>();

describe('Civ bonuses: level classification, techFx simulation parity & float formatting (#965 / #1513 / #1780)', () => {
  it('classifies all 281 bonuses (200/41/40) and validates all 6 techFx bonuses against simulator.ts without bundling trees', () => {
    const all = allCivBonuses(civs);
    const counts = { all: 0, part: 0, none: 0 };
    for (const b of all) counts[bonusLevel(b)] += 1;
    expect([all.length, counts, bonusLevel(bonusById('Romans', 0))]).toEqual([281, { all: 200, part: 41, none: 40 }, 'part']);

    const techFxBonuses = all.filter((b) => b.techFx.length > 0);
    expect(techFxBonuses.map((b) => b.id).sort()).toEqual(['Aztecs-3', 'Bohemians-3', 'Incas-3', 'Khitans-1', 'Romans-1', 'Varangians-1']);
    expect(techFxBonuses.reduce((n, b) => n + b.techFx.length, 0)).toBe(27);
    for (const b of all.filter((x) => x.encoded)) expect(bonusAffects(b, CORE.units, CORE.buildings, true, CORE.techs).length, b.id).toBeGreaterThan(0);
    for (const b of techFxBonuses) expect(bonusExample(b, CORE.units, CORE.buildings, undefined, CORE.techs)?.techBlocks?.length ?? 0, b.id).toBeGreaterThan(0);

    // Omitting techs keeps legacy callers intact
    expect(bonusAffects(bonusById('Varangians', 1), CORE.units, CORE.buildings)).toEqual([]);
    expect(bonusExample(bonusById('Varangians', 1), CORE.units, CORE.buildings)).toBeNull();

    // Varangians-1, Khitans-1, Romans-1, Incas-3, Bohemians-3, Aztecs-3 parity with simulate()
    const varEx = bonusExample(bonusById('Varangians', 1), CORE.units, CORE.buildings, undefined, CORE.techs)!;
    expect(varEx.techBlocks![0]!.rows[1]!.civValues).toEqual([simulate(simCtx, CORE.unitById[283]!, 'Varangians', 4, new Set([435]), none).hp]);
    expect(varEx.techBlocks![1]!.rows[1]!.civValues[0]).toBeCloseTo(simulate(simCtx, CORE.unitById[128]!, 'Varangians', 4, new Set([48]), none).spd, 8);

    const khiB = bonusById('Khitans', 1);
    expect(bonusUnavailableTechs(khiB, CORE.techs).map((t) => t.id)).toEqual([75]);
    expect(datEntryUnavailableTechs(khiB.dat.find((d) => d.req.includes('Blast Furnace'))!.req, khiB, buildTechByEn(CORE.techs)).map((t) => t.id)).toEqual([75]);
    expect(bonusExample(khiB, CORE.units, CORE.buildings, undefined, CORE.techs)!.techBlocks![0]!.rows[2]!.civValues).toEqual([
      simulate(simCtx, CORE.unitById[330]!, 'Khitans', 4, new Set([67, 68]), none).atk,
    ]);

    const romB = bonusById('Romans', 1);
    expect(bonusUnavailableTechs(romB, CORE.techs).map((t) => t.id)).toEqual([77]);
    const romEx = bonusExample(romB, CORE.units, CORE.buildings, undefined, CORE.techs)!;
    const romS2 = simulate(simCtx, CORE.unitById[1793]!, 'Romans', 4, new Set([74, 76]), none);
    expect(romEx.techBlocks![0]!.rows[2]!.civValues).toEqual([romS2.ma, romS2.pa]);
    // Pre-req missing fails closed; dynamic TECH_EFFECTS mutation propagates
    const noScale = structuredClone(CORE.techs);
    noScale.find((t) => t.id === 74)!.civs = noScale.find((t) => t.id === 74)!.civs.filter((c) => c !== 'Romans');
    expect(bonusExample(romB, CORE.units, CORE.buildings, undefined, noScale)).toBeNull();
    const saved = TECH_EFFECTS[CORE.techById[74]!.en]!;
    try {
      TECH_EFFECTS[CORE.techById[74]!.en] = [[() => true, [{ s: 'ma', op: 'add', v: 3 }, { s: 'pa', op: 'add', v: 4 }]]];
      expect(bonusExample(romB, CORE.units, CORE.buildings, undefined, CORE.techs)!.techBlocks![0]!.rows[1]!.civValues).toEqual([6, 7]);
    } finally {
      TECH_EFFECTS[CORE.techById[74]!.en] = saved;
    }

    const incEx = bonusExample(bonusById('Incas', 3), CORE.units, CORE.buildings, undefined, CORE.techs)!;
    const incSim = simulate(simCtx, CORE.unitById[83]!, 'Incas', 4, new Set([67, 68, 75, 74, 76, 77]), none);
    expect([incEx.techBlocks![0]!.rows[3]!.civValues[0], ...incEx.techBlocks![1]!.rows[3]!.civValues]).toEqual([incSim.atk, incSim.ma, incSim.pa]);

    const bohEx = bonusExample(bonusById('Bohemians', 3), CORE.units, CORE.buildings, undefined, CORE.techs)!;
    expect([bohEx.techBlocks![0]!.rows[0]!.civValues[0], fmtStat('spd', bohEx.techBlocks![0]!.rows[1]!.civValues[0]!)]).toEqual([40, '0.92']);

    const aztAff = bonusAffects(bonusById('Aztecs', 3), CORE.units, CORE.buildings, true, CORE.techs)[0]!.rows[0]!.techTrigger!;
    const aztEx = bonusExample(bonusById('Aztecs', 3), CORE.units, CORE.buildings, undefined, CORE.techs)!;
    expect([aztAff.techs.length, aztAff.totalAddText, aztEx.techBlocks![0]!.selfOverlap?.combinedTotal]).toEqual([11, '+55', 100]);
    expect(simulate(simCtx, CORE.unitById[125]!, 'Aztecs', 4, new Set(aztAff.techs.map((x) => x.tech.id)), none).hp).toBe(100);

    // Static closure of bonus components never pulls trees.json
    const roots = ['src/domain/civBonus.ts', 'src/domain/civBonusTechFx.ts', 'src/shared/ui/BonusBody.tsx', 'src/features/civs/components/BonusEvidenceDialog.tsx'];
    const seen = new Set<string>();
    const queue = [...roots];
    while (queue.length) {
      const cur = queue.shift()!;
      if (seen.has(cur) || !/\.(?:ts|tsx|mjs|js)$/.test(cur)) continue;
      seen.add(cur);
      for (const edge of parseImports(resolve(cur)) as { typeOnly?: boolean; dynamic?: boolean; to?: string }[]) {
        if (!edge.typeOnly && !edge.dynamic && edge.to && !seen.has(edge.to)) queue.push(edge.to);
      }
    }
    expect([...seen].some((p) => p.includes('trees'))).toBe(false);

    // Float bonus formatters (#1780)
    expect([fmtBonusNum(7.199999999999999), fmtBonusNum(-0), fmtBonusNum(-1e-12), fmtBonusNum(Number.NaN)]).toEqual(['7.2', '0', '0', '0']);
    expect([hasBonusDelta(7.199999999999999, 6), hasBonusDelta(6 + BONUS_EPS * 0.5, 6), fmtBonusDelta(7.199999999999999, 6), fmtBonusDelta(6.001, 6)]).toEqual([true, false, '+1.2', '']);
  });

  it('retries failed evidence chunk loads and enforces bonus return & chunk recovery storage invariants (#1122 / #1669)', async () => {
    const loadCoreFn = vi.fn().mockRejectedValueOnce(new Error('cold fail')).mockResolvedValue('core');
    const loadRenFn = vi.fn().mockResolvedValue('renderer');
    const load = createEvidenceLoader(loadCoreFn, loadRenFn);
    await expect(load()).rejects.toThrow('cold fail');
    await expect(load()).resolves.toEqual({ core: 'core', renderer: 'renderer' });
    await expect(load()).resolves.toEqual({ core: 'core', renderer: 'renderer' });
    expect(loadCoreFn).toHaveBeenCalledTimes(2);

    const snap: BonusSnapshot = {
      sourceKey: 'src', sourcePath: '/civ/Gurjaras', sourceSearch: '', sourceHash: '#bonuses', sourceIdx: 7,
      civ: 'Gurjaras', bonusId: 'Gurjaras-2', scrollY: 520, expectedUrl: 'http://localhost/#/civ/Gurjaras/bonus/2',
      destinationKey: 'dst', destinationIdx: 8,
    };
    expect(committedDestination(snap.expectedUrl, 'src', 7, snap.expectedUrl, { key: 'dst', idx: 8 })).toEqual({ key: 'dst', idx: 8 });
    expect(committedDestination(snap.expectedUrl, 'src', 7, 'http://localhost/#/civ/Gurjaras', { key: 'dst', idx: 8 })).toBeUndefined();
    expect(isUnmodifiedPrimaryClick({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false })).toBe(true);
    expect(isUnmodifiedPrimaryClick({ button: 1, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false })).toBe(false);
    const srcLoc = { civ: 'Gurjaras', key: 'src', pathname: '/civ/Gurjaras', search: '', hash: '#bonuses' };
    expect(matchesBonusReturn(snap, srcLoc, { key: 'dst', idx: 8 }, { key: 'src', idx: 7 })).toBe(true);
    expect(matchesBonusReturn(snap, { ...srcLoc, civ: 'Romans' }, { key: 'dst', idx: 8 }, { key: 'src', idx: 7 })).toBe(false);

    // Chunk recovery intent roundtrip
    const storeMap = new Map<string, string>();
    const storage: ReloadStorageLike = {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => { storeMap.set(k, v); },
      removeItem: (k) => { storeMap.delete(k); },
    };
    const t0 = 1_700_000_000_000;
    const britonsIds = new Set(civBonuses(civByEn('Britons')!).map((b) => b.id));
    const parsed = parseBonusDialogRecoveryIntent(serializeBonusDialogRecoveryIntent({ civ: 'Britons', bonusId: 'Britons-0', scrollY: 318.6, ts: t0 }));
    expect(parsed).toEqual({ civ: 'Britons', bonusId: 'Britons-0', scrollY: 319, ts: t0 });
    expect(isValidBonusDialogRecoveryIntent(parsed, 'Britons', t0 + BONUS_DIALOG_RECOVERY_WINDOW_MS - 1)).toBe(true);
    expect(saveBonusDialogRecoveryIntent(storage, { civ: 'Britons', bonusId: 'Britons-0', scrollY: 240 }, t0)).toBe(true);
    expect(storeMap.has(BONUS_DIALOG_RECOVERY_STORAGE_KEY)).toBe(true);
    expect(peekBonusDialogRecoveryIntent(storage, 'Britons', britonsIds, t0 + 10)).toEqual({ status: 'matched', intent: { civ: 'Britons', bonusId: 'Britons-0', scrollY: 240, ts: t0 } });
    expect(consumeBonusDialogRecoveryIntent(storage, 'Britons', britonsIds, t0 + 500)).toEqual({ civ: 'Britons', bonusId: 'Britons-0', scrollY: 240, ts: t0 });
    expect(peekBonusDialogRecoveryIntent(storage, 'Britons', britonsIds, t0 + 600)).toEqual({ status: 'empty' });
    clearBonusDialogRecoveryIntent(storage);
  });

  it('matches the full civ source and committed catalog destination', () => {
    const expectedUrl = 'http://localhost/#/bonuses?q=%E6%B3%95%E5%85%B0%E5%85%8B';
    const snap: CivCatalogSnapshot = {
      sourceKey: 'src', sourcePath: '/civ/Franks', sourceSearch: '?civList=ty%3Dcav', sourceHash: '#bonuses', sourceIdx: 4,
      civ: 'Franks', scrollY: 210, destinationSearch: '?q=%E6%B3%95%E5%85%B0%E5%85%8B',
      destinationKey: 'dst', destinationIdx: 5,
    };
    const srcLoc = { civ: 'Franks', key: 'src', pathname: '/civ/Franks', search: '?civList=ty%3Dcav', hash: '#bonuses' };
    const validPrev = { key: 'dst', idx: 5, pathname: '/bonuses', search: snap.destinationSearch, hash: '' };
    const validHistory = { key: 'src', idx: 4 };
    expect(committedDestination(expectedUrl, 'src', 4, expectedUrl, { key: 'dst', idx: 5 })).toEqual({ key: 'dst', idx: 5 });
    expect(committedDestination(expectedUrl, 'src', 4, 'http://localhost/#/bonuses?q=%E4%B8%8D%E5%88%97%E9%A2%A0', { key: 'dst', idx: 5 })).toBeUndefined();
    expect(committedDestination(expectedUrl, 'src', 4, expectedUrl, { key: 'src', idx: 5 })).toBeUndefined();
    expect(matchesCivCatalogReturn(snap, srcLoc, validPrev, validHistory)).toBe(true);
    for (const current of [
      { ...srcLoc, civ: 'Britons' },
      { ...srcLoc, key: 'other-source' },
      { ...srcLoc, pathname: '/civ/Britons' },
      { ...srcLoc, search: '' },
      { ...srcLoc, hash: '' },
    ]) {
      expect(matchesCivCatalogReturn(snap, current, validPrev, validHistory)).toBe(false);
    }
    for (const previous of [
      undefined,
      { key: 'replaced-branch', idx: 5 },
      { key: 'dst', idx: 6 },
      { ...validPrev, pathname: '/bonus/Franks/0' },
      { ...validPrev, search: '?q=Britons' },
      { ...validPrev, hash: '#other' },
    ]) {
      expect(matchesCivCatalogReturn(snap, srcLoc, previous, validHistory)).toBe(false);
    }
    expect(matchesCivCatalogReturn(snap, srcLoc, validPrev, { key: 'src', idx: 3 })).toBe(false);
    expect(matchesCivCatalogReturn(snap, srcLoc, validPrev, { key: 'other', idx: 4 })).toBe(false);
    expect(matchesCivCatalogReturn(snap, srcLoc, validPrev, null)).toBe(false);
    const native = { ...snap, sourceIdx: null, destinationIdx: 1 };
    const firstPush = { ...validPrev, idx: 1 };
    expect(matchesCivCatalogReturn(native, srcLoc, firstPush, { key: 'src', idx: null })).toBe(true);
    expect(matchesCivCatalogReturn(native, srcLoc, firstPush, { key: 'other', idx: null })).toBe(false);
    expect(matchesCivCatalogReturn(native, srcLoc, firstPush, { key: 'src', idx: 0 })).toBe(false);
  });

  it('consumes each catalog POP once, including a fresh back after forward', () => {
    const arrival = { navType: NavigationType.Pop };
    expect(claimCatalogArrival(arrival)).toBe(true);
    expect(claimCatalogArrival(arrival)).toBe(false);
    expect(claimCatalogArrival({ ...arrival })).toBe(true);
  });

  it('falls back to the chapter title and reveals only the clipped edge', () => {
    expect(focusCatalogTarget('link', 'title', () => true)).toBe('link');
    expect(focusCatalogTarget(null, 'title', () => true)).toBe('title');
    expect(focusCatalogTarget('link', 'title', (el) => el === 'title')).toBe('title');
    expect(focusCatalogTarget('link', 'title', () => false)).toBeNull();
    expect(focusCatalogTarget(null, null, () => true)).toBeNull();

    expect(civCatalogRevealDelta({ top: 120, bottom: 164 }, 100, 800, 4)).toBe(0);
    expect(civCatalogRevealDelta({ top: 96.2, bottom: 140 }, 100, 800, 4)).toBe(-8);
    expect(civCatalogRevealDelta({ top: 700, bottom: 796.2 }, 100, 800, 4)).toBe(1);
    expect(civCatalogRevealDelta({ top: 96, bottom: 140 }, 100, 90, 4)).toBe(0);
  });
});

describe('Civ browse, type taxonomy, return snapshot, kit assembly & metadata (#518 / #833 / #857 / #872 / #1030 / #1440 / #1685 / #1831)', () => {
  it('filters civs by pinyin/req/DLC, balances 56 civs x 104 types (32/18/6/0) & validates browseReturn + LRU snapshot', () => {
    expect(browseCivs(civs, emptyFilters, [], null).civs).toHaveLength(56);
    expect(browseCivs(civs, { q: 'falanke', ty: '', dlc: '' }, [], null).civs.map((c) => c.en)).toContain('Franks');
    expect(filterCivs(civs, { q: '法兰克', ty: 'cav', dlc: '' }).map((c) => c.en)).toEqual(['Franks']);
    const west = String(DLCS.findIndex((d) => d.zh === '西方霸主'));
    const u38 = civs.filter((c) => civStatus(trees, c.en).u38 === 1);
    expect(browseCivs(civs, { q: '', ty: '', dlc: west }, parseRequirements(['u:38']), browseCtx).civs.map((c) => c.en).sort()).toEqual(
      u38.filter((c) => String(c.dlc) === west).map((c) => c.en).sort(),
    );
    expect(browseCivs(civs, emptyFilters, parseRequirements(['bad']), browseCtx)).toMatchObject({ civs: [], blocked: true, loading: false });
    expect(suggestedRequirements(browseCtx).map((i) => `${i.ref.kind}:${i.ref.id}`)).toEqual(['unit:38', 'unit:24', 'unit:359', 'tech:435', 'tech:437']);
    expect(writeBrowseQuery(new URLSearchParams('q=法兰克&ty=cav&view=globe&foo=bar'), emptyFilters, []).toString()).toBe('foo=bar');

    // 56 civs uniqueUnitLabel + 104 type mutual-exclusion closure (32/18/6/0)
    let uuEntries = 0;
    let totalTypes = 0;
    const buckets = [0, 0, 0, 0];
    for (const c of civs) {
      const label = uniqueUnitLabel(c.uu);
      const parts = splitUniqueUnitLabel(label);
      uuEntries += parts.length;
      expect(parts.map((p) => p.raw).join(''), c.en).toBe(label);
      const cov = coveredCivTypesFromDesc(c.desc);
      const sup = supplementalCivTypes(c);
      buckets[Math.min(sup.length, 3)]! += 1;
      for (const ty of c.ty) {
        totalTypes += 1;
        expect(cov.has(ty) !== sup.includes(ty), `${c.en}:${ty}`).toBe(true);
      }
    }
    expect([uuEntries, totalTypes, buckets]).toEqual([86, 104, [32, 18, 6, 0]]);
    expect(new Set(coveredCivTypesFromDesc('constructor文明'))).toEqual(new Set());

    // browseDetailPath & readBrowseReturn (valid, pending, invalid, legacy view=globe)
    const path = browseDetailPath('Aztecs', { q: ' 阿兹特克 ', ty: 'inf', dlc: '1' }, parseRequirements(['u:24', 't:437']));
    expect(readBrowseReturn(new URLSearchParams(path.split('?')[1]), browseCtx, false).kind).toBe('filtered');
    expect(readBrowseReturn(new URLSearchParams({ civList: 'ty=inf&req=u:24' }), null, true).kind).toBe('pending');
    expect(readBrowseReturn(new URLSearchParams({ civList: 'view=globe&q=Britons' }), browseCtx, false)).toMatchObject({ kind: 'filtered', to: '/civs?q=Britons' });
    for (const bad of ['', 'https://example.com/#/civs', 'ty=constructor', 'view=foo', 'ty=inf&req=u:999999999']) {
      expect(readBrowseReturn(new URLSearchParams({ civList: bad }), browseCtx, false), bad).toEqual({ kind: 'invalid' });
    }

    // entityCatalogReturn (catalog: 'civs') LRU & consume-once
    const base = { version: 1 as const, id: 'a', sourceKey: 'k', sourceIdx: 2, catalog: 'civs' as const, search: 'q=a', entityId: 'Britons', listView: 'grid' as const, createdAt: 100 };
    expect(validateEntityReturnSnapshot({ ...base, catalog: 'unknown' })).toBeNull();
    expect(parseEntityReturnSnapshots('bad')).toEqual([]);
    expect(readEntityReturnState(makeEntityReturnState({ originId: 'a', catalog: 'civs', entityId: 'Britons' }))).toMatchObject({ entityId: 'Britons' });
    expect(resolveEntityReturnRequest({ catalog: 'civs', state: null, navigationType: 'POP', locationKey: 'n', locationSearch: '?q=a', sourceKey: 'k', sourceIdx: 2, snapshots: [base] })?.originId).toBe('a');
    expect(resolveEntityReturnRequest({ catalog: 'civs', state: makeEntityReturnState({ originId: 'a', catalog: 'civs', entityId: 'Britons' }), navigationType: 'PUSH', locationKey: 'n', locationSearch: '?q=a', sourceKey: null, sourceIdx: 3, snapshots: [base] })).toMatchObject({ entityId: 'Britons', source: 'state' });
    for (let i = 0; i < ENTITY_CATALOG_RETURN_LIMIT + 2; i++) captureEntityReturnSnapshot({ ...base, id: `s${i}`, createdAt: i });
    expect([readEntityReturnSnapshots().length, readEntityReturnSnapshots()[0]?.id]).toEqual([ENTITY_CATALOG_RETURN_LIMIT, `s${ENTITY_CATALOG_RETURN_LIMIT + 1}`]);
    const cap = captureEntityReturnSnapshot({ ...base, id: 'mem-fallback', createdAt: 9999 });
    expect(cap.id).toBe('mem-fallback');
    consumeEntityReturnSnapshot('mem-fallback');
    expect(findEntityReturnById(readEntityReturnSnapshots(), 'mem-fallback', 'civs')).toBeNull();
    expect(readEntityReturnSnapshots().find((x) => x.id === 'mem-fallback')).toMatchObject({ entityId: 'Britons', consumed: true });
  });

  it('verifies civByEn, civ_meta schema, civKit full regional lines, Jurchens #518 & Tatars #1440', () => {
    for (const c of civs) expect(civByEn(c.en)).toBe(c);
    expect([civByEn(''), civByEn('Unknown')]).toEqual([undefined, undefined]);

    // civ_meta.json schema (#833)
    const meta = civMeta as Record<string, { ty: string[]; op: string }>;
    const validTypes = new Set(['cav', 'arch', 'inf', 'naval', 'monk', 'siege', 'def', 'eco']);
    expect(Object.keys(meta).sort()).toEqual(civs.map((c) => c.en).sort());
    for (const c of civs) {
      expect(Object.keys(meta[c.en]!).sort()).toEqual(['op', 'ty']);
      expect(meta[c.en]!.ty.every((t) => validTypes.has(t))).toBe(true);
      expect(c).not.toHaveProperty('fl');
    }

    // civKit assembly (#872 / #1490)
    expect(relatedRegionalLines(civByEn('Mongols')!, CORE.units, CORE.techs).map((l) => l[0]!.zh)).toEqual(['草原枪兵']);
    expect(regionalUnitLines('Mongols', CORE.units).some((l) => l[0]?.zh === '骆驼兵')).toBe(true);
    expect(civUniqueUnits('Mongols', CORE.units, CORE.fam)[0]?.elite?.id).toBe(561);
    expect(civUniqueTechs('Byzantines', CORE.techs).map((t) => t.zh)).toEqual(['希腊之火', '后勤学']);
    expect(kitUpgradeLabel(CORE.unitById[329]!, undefined, CORE.fam)).toBeUndefined();

    const allRegional = new Map(civs.map((c) => [c.en, civRegionalUnitItems(c, CORE.units, CORE.techs)]));
    for (const c of civs) {
      expect(civUniqueUnitItems(c.en, CORE.units, CORE.fam)).toHaveLength(civUniqueUnits(c.en, CORE.units, CORE.fam).length);
      const expectedUts = techsJson.filter((t) => t.type === 'UniqueTech' && t.civs.includes(c.en)).map((t) => t.id).sort((a, b) => a - b);
      expect(civUniqueTechs(c.en, CORE.techs).map((t) => t.id).sort((a, b) => a - b), c.en).toEqual(expectedUts);
      const items = allRegional.get(c.en)!;
      expect(items.map((item) => item.stages.map((stage) => stage.id).join(',')).sort(), c.en).toEqual(
        regionalUnitLines(c.en, CORE.units).map((line) => line.map((stage) => stage.id).join(',')).sort(),
      );
      const firstPlain = items.findIndex((item) => !item.related);
      expect(items.slice(firstPlain < 0 ? items.length : firstPlain).every((item) => !item.related), c.en).toBe(true);
      for (let i = 1; i < items.length; i++) {
        const prev = items[i - 1]!;
        const cur = items[i]!;
        if (prev.related === cur.related) expect(prev.root.age < cur.root.age || (prev.root.age === cur.root.age && prev.root.id < cur.root.id), c.en).toBe(true);
      }
    }
    const flat = [...allRegional.values()].flat();
    expect([...allRegional.values()].filter((items) => items.length > 0)).toHaveLength(51);
    expect(flat).toHaveLength(103);
    expect(flat.reduce((n, item) => n + item.stages.length, 0)).toBe(179);
    expect([1, 2, 3, 4].map((len) => flat.filter((item) => item.stages.length === len).length)).toEqual([37, 60, 2, 4]);
    expect([flat.filter((item) => item.related).length, flat.filter((item) => !item.related).length]).toEqual([57, 46]);
    for (const en of ['Bulgarians', 'Georgians', 'Japanese', 'Magyars', 'Slavs']) expect(allRegional.get(en), en).toEqual([]);
    expect(allRegional.get('Aztecs')![0]!.stages.map((u) => u.id)).toEqual([751, 753, 752]);
    expect(allRegional.get('Incas')![0]!.stages.map((u) => u.id)).toEqual([2550, 2588, 2552, 2554]);
    expect(allRegional.get('Portuguese')!.map((item) => item.stages.map((u) => u.id))).toEqual([[2700]]);
    expect(allRegional.get('Cumans')!.find((item) => item.root.id === 329)!.stages.map((u) => u.id)).toEqual([329]);
    expect(allRegional.get('Dravidians')!.find((item) => item.root.id === 1132)!.stages.map((u) => u.id)).toEqual([1132]);

    // Jurchens #518, Tatars #1440 Silk Armor (687, 30 targets) & Varangians Vendel Legacy (issue 2745)
    const jur = civsJson.find((c) => c.en === 'Jurchens')!;
    const tat = civsJson.find((c) => c.en === 'Tatars')!;
    const varangians = civsJson.find((c) => c.en === 'Varangians')!;
    expect(jur.ct).toBe('强化堡垒 (防御工事每分钟恢复 500 生命值)｜Fortified Bastions');
    expect(tat.ct).toBe('丝护甲 (斥候骑兵系、草原枪兵和骑射手近战护甲 +1/远程护甲 +1)｜Silk Armor');
    expect(varangians.ct).toBe('文德尔传承 (骑士系可造成践踏伤害)｜Vendel Legacy');
    expect(JSON.stringify(civsJson)).not.toContain('文德尔之遗');
    const silkTargets = new Set(effectsJson.techs['Silk Armor'].rules.flatMap((r: { t: number[] }) => r.t));
    expect([silkTargets.size, silkTargets.has(39), silkTargets.has(474), silkTargets.has(1738)]).toEqual([30, true, true, true]);
  });

  it('maps 225 civ bonus object icons (221 keyword / 4 category, 19/56 dup civs) & 56 team Users (#2439)', () => {
    const all = allCivBonuses(civs);
    const regular = all.filter((b) => !b.team);
    const team = all.filter((b) => b.team);
    expect([regular.length, team.length]).toEqual([225, 56]);
    expect(team.every((b) => civBonusIcon(b) === 'users')).toBe(true);

    const via = { keyword: 0, category: 0, fallback: 0 };
    for (const b of regular) {
      const v = civBonusIconMatch(b).via;
      if (v !== 'team') via[v] += 1;
    }
    expect(via).toEqual({ keyword: 221, category: 4, fallback: 0 });

    // 同文明重复图标 19/56 国
    const dupCivs = civs.filter((c) => {
      const icons = regular.filter((b) => b.civ === c.en).map((b) => civBonusIcon(b));
      return new Set(icons).size < icons.length;
    });
    expect(dupCivs).toHaveLength(19);

    // 代表文明逐条图标（对象优先 + 时代词剥离 + 分类兜底）
    const iconsOf = (en: string) => regular.filter((b) => b.civ === en).map((b) => civBonusIcon(b));
    expect(iconsOf('Armenians')).toEqual(['shopping-cart', 'flask-conical', 'chevrons-up', 'church', 'ship']);
    expect(iconsOf('Franks')).toEqual(['apple', 'wheat', 'chess-knight', 'castle']);
    expect(new Set(iconsOf('Aztecs'))).toEqual(new Set(['coins', 'backpack', 'swords', 'church']));
    expect(civBonusIcon(bonusById('Goths', 0))).toBe('backpack');
    expect(civBonusIcon(bonusById('Malay', 0))).toBe('chevrons-up');
    expect(civBonusIcon(bonusById('Varangians', 1))).toBe('chess-knight');
    expect([civBonusIcon(bonusById('Britons', 0)), civBonusIcon(bonusById('Slavs', 0))]).toEqual(['wheat', 'wheat']);
    expect([civBonusIcon(bonusById('Bulgarians', 3)), civBonusIcon(bonusById('Portuguese', 2))]).toEqual(['landmark', 'landmark']);

    // 时代词剥离：仅「城堡时代」不命中城堡；合成未知兜底 Sparkles
    expect(civBonusIcon({ zh: '城堡时代单位生命值 +10%', cats: ['军事'], team: false })).toBe('shield');
    expect(civBonusIcon({ zh: '完全看不懂的机制描述', cats: ['其他'], team: false })).toBe('sparkles');
    expect(civBonusIcon({ zh: '完全看不懂的机制描述', cats: [], team: false })).toBe('sparkles');
  });

  it('highlights 免费 and keeps .num.nw round-trip for all 281 bonus texts without polluting default rendering (#2439)', () => {
    const all = allCivBonuses(civs);
    expect(all).toHaveLength(281);
    const html = (text: string, emphasis = false) => renderToStaticMarkup(createElement(CivBonusText, { text, emphasis }));
    const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'");

    // 默认关闭：不产出强调标记，与共享渲染一致
    expect(html('磨坊科技免费')).not.toContain('civ-bonus-free');
    expect(html('骡车费用 -25%')).toContain('num nw');
    expect(html('磨坊科技免费', true)).toContain('civ-bonus-free');

    // 私有高亮：免费整词强调不折行；数字/符号/空格负号/斜杠组/紧跟单位保持 .num.nw
    const free = html('建造首座强化教堂可免费获得一件圣物', true);
    expect(free).toContain('civ-bonus-free');
    expect(free).toContain('免费');
    expect(html('马厩科技费用 - 50%', true)).toContain('- 50%');
    expect(html('城堡在城堡/帝王时代的费用 -15/25%', true)).toContain('-15/25%');
    expect(html('骑乘单位在封建/城堡/帝王时代每分钟恢复 2/8/14 生命值', true)).toContain('2/8/14 生命值');
    expect(html('初始村民数 +3，但是木材 -50 且食物 -200', true)).toContain('+3');
    // 纯机制句不误高亮中文短语
    expect(html('箭船系和德罗蒙战舰可额外发射一颗炮弹', true)).not.toContain('civ-bonus-free');
    expect((html('箭船系和德罗蒙战舰可额外发射一颗炮弹', true).match(/num nw/g) ?? [])).toHaveLength(0);

    // 281 条原文 round-trip：去标签后与 b.zh 完全一致
    for (const b of all) {
      const text = unescape(html(b.zh, true).replace(/<[^>]+>/g, ''));
      expect(text, b.id).toBe(b.zh);
    }
  });

  it('renders effect-first catalog BonusRowText: non-linked round-trip, team 3-tier counts, key phrases & decimal-unit samples', () => {
    const all = allCivBonuses(civs);
    const team = all.filter((b) => b.team);
    const countLevels = (list: typeof all) =>
      list.reduce(
        (acc, b) => {
          acc[bonusLevel(b)] += 1;
          return acc;
        },
        { all: 0, part: 0, none: 0 },
      );
    expect([all.length, countLevels(all)]).toEqual([281, { all: 200, part: 41, none: 40 }]);
    expect([team.length, countLevels(team)]).toEqual([56, { all: 27, part: 10, none: 19 }]);
    expect(bonusLevel(all.find((b) => b.id === 'Aztecs-team')!)).toBe('part');
    expect(bonusLevel(all.find((b) => b.id === 'Armenians-3')!)).toBe('none');
    expect(bonusLevel(all.find((b) => b.id === 'Franks-1')!)).toBe('all');

    const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
    const render = (b: (typeof all)[number]) => renderToStaticMarkup(createElement(BonusRowText, { b }));
    const nums = (markup: string) => [...markup.matchAll(/<span class="num nw">([^<]+)<\/span>/g)].map((m) => unescape(m[1]!));
    const keys = (markup: string) => [...markup.matchAll(/<span class="bg-key nw">([^<]+)<\/span>/g)].map((m) => unescape(m[1]!));

    for (const b of all) {
      const markup = render(b);
      expect(markup, `${b.id} non-linked`).not.toContain('<a ');
      expect(unescape(markup.replace(/<[^>]+>/g, '')), `${b.id} round-trip`).toBe(b.zh);
      if (/\d/.test(b.zh)) {
        expect(nums(markup).length, `${b.id} has num.nw`).toBeGreaterThan(0);
        expect(keys(markup), `${b.id} digit bonus skips bg-key`).toEqual([]);
      }
    }

    const byId = (id: string) => all.find((b) => b.id === id)!;
    expect(nums(render(byId('Persians-1')))).toEqual(['+100%', '+5/10/15/20%']);
    expect(nums(render(byId('Jurchens-3')))).toEqual(['-75%', '+100%']);
    expect(nums(render(byId('Aztecs-0')))).toEqual(['+50']);
    expect(nums(render(byId('Aztecs-team')))).toEqual(['+33%']);
    expect(keys(render(byId('Armenians-2')))).toEqual(['提前一个时代']);
    expect(keys(render(byId('Armenians-3')))).toEqual(['免费']);
    expect(keys(render(byId('Franks-1')))).toEqual(['免费']);
    expect(keys(render(byId('Khitans-0')))).toEqual([]);
    expect(nums(render(byId('Khitans-0')))).toEqual([]);
    expect(nums(render(byId('Burgundians-0')))).toEqual(['-40%']);
    expect(keys(render(byId('Burgundians-0')))).toEqual([]);
    expect(nums(render(byId('Turks-1')))).toEqual(['+1']);
    expect(keys(render(byId('Turks-1')))).toEqual([]);
    expect(nums(render(byId('Turks-2')))).toEqual(['-50%']);
    expect(keys(render(byId('Turks-2')))).toEqual([]);

    // 构造小数+符号+单位样例：数字与单位保持在同一 .num.nw 内不拆
    const sample = { ...byId('Aztecs-0'), id: 'Synthetic-0', zh: '单位攻击间隔 -0.25 秒，生命值 +12.5%，射程 +1.5 格' };
    expect(nums(render(sample))).toEqual(['-0.25 秒', '+12.5%', '+1.5 格']);
  });
});
