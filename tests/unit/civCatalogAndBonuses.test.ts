/**
 * Consolidated civ catalog, browse/filter/return snapshot, kit assembly, civ_meta,
 * bonus level/techFx/evidence loader & float bonus formatting tests
 * (#518 / #833 / #857 / #872 / #965 / #1030 / #1122 / #1440 / #1490 / #1513 / #1685 / #1780 / #1831).
 */
import { resolve } from 'node:path';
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
import { BONUS_EPS, fmtBonusDelta, fmtBonusNum, fmtStat, hasBonusDelta } from '../../src/shared/utils/simFormat';
import { ctx as simCtx, techs, trees, units } from './helpers';

const browseCtx = { units, techs, trees };
const emptyFilters: BrowseFilters = { q: '', ty: '', dlc: '' };
const bonusById = (civEn: string, idx: number) => civBonuses(civByEn(civEn)!)[idx]!;
const none = new Set<number>();

describe('Civ bonuses: level classification, techFx simulation parity & float formatting (#965 / #1513 / #1780)', () => {
  it('classifies all 281 bonuses (180/18/83) and validates all 6 techFx bonuses against simulator.ts without bundling trees', () => {
    const all = allCivBonuses(civs);
    const counts = { all: 0, part: 0, none: 0 };
    for (const b of all) counts[bonusLevel(b)] += 1;
    expect([all.length, counts, bonusLevel(bonusById('Romans', 0))]).toEqual([281, { all: 180, part: 18, none: 83 }, 'part']);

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

    // Jurchens #518 & Tatars #1440 Silk Armor (687, 30 targets)
    const jur = civsJson.find((c) => c.en === 'Jurchens')!;
    const tat = civsJson.find((c) => c.en === 'Tatars')!;
    expect(jur.ct).toBe('强化堡垒 (防御工事每分钟恢复 500 生命值)｜Fortified Bastions');
    expect(tat.ct).toBe('丝护甲 (斥候骑兵系、草原枪兵和骑射手近战护甲 +1/远程护甲 +1)｜Silk Armor');
    const silkTargets = new Set(effectsJson.techs['Silk Armor'].rules.flatMap((r: { t: number[] }) => r.t));
    expect([silkTargets.size, silkTargets.has(39), silkTargets.has(474), silkTargets.has(1738)]).toEqual([30, true, true, true]);
  });
});
