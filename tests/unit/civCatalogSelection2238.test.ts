import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import treesJson from '../../data/game/trees.json';
import { parseRequirements } from '../../src/domain/civRequirements';
import type { Trees } from '../../src/domain/types';
import { resolveCatalogSelection, transitionCatalogViewport } from '../../src/shared/utils/catalogSelection';
import {
  browseCivs,
  browseDetailPath,
  formatRequirementError,
  hasNonCanonicalSortParam,
  readBrowseReturn,
  readBrowseSort,
  sortCivs,
  writeBrowseQuery,
} from '../../src/features/civs/logic/browse';
import {
  captureCivBrowseReturnSnapshot,
  readCivBrowseReturnSnapshots,
  updateStoredCivBrowseReturnSnapshotCiv,
  validateCivBrowseReturnSnapshot,
} from '../../src/features/civs/logic/browseReturnSnapshot';

const trees = treesJson as unknown as Trees;
const browseCtx = { units: CORE.units, techs: CORE.techs, trees };

describe('shared catalogSelection contract (#2238 / #2239 / #2240)', () => {
  const sample = [{ id: 'Armenians' }, { id: 'Berbers' }, { id: 'Chinese' }];
  const getId = (x: { id: string }) => x.id;

  it('selects first item and opens preview on desktop initial load, keeps narrow idle', () => {
    expect(
      resolveCatalogSelection(sample, getId, {
        selectedId: null,
        previewOpen: true,
        userClosed: false,
        isDesktop: true,
        blockedOrLoading: false,
      }),
    ).toEqual({ selectedId: 'Armenians', previewOpen: true });

    expect(
      resolveCatalogSelection(sample, getId, {
        selectedId: null,
        previewOpen: false,
        userClosed: false,
        isDesktop: false,
        blockedOrLoading: false,
      }),
    ).toEqual({ selectedId: null, previewOpen: false });
  });

  it('keeps stable ID across reorders, falls back to first on desktop and clears on narrow when filtered out', () => {
    const reordered = [{ id: 'Chinese' }, { id: 'Berbers' }, { id: 'Armenians' }];
    expect(
      resolveCatalogSelection(reordered, getId, {
        selectedId: 'Berbers',
        previewOpen: true,
        userClosed: false,
        isDesktop: true,
        blockedOrLoading: false,
      }),
    ).toEqual({ selectedId: 'Berbers', previewOpen: true });

    const onlyChinese = [{ id: 'Chinese' }];
    expect(
      resolveCatalogSelection(onlyChinese, getId, {
        selectedId: 'Berbers',
        previewOpen: true,
        userClosed: false,
        isDesktop: true,
        blockedOrLoading: false,
      }),
    ).toEqual({ selectedId: 'Chinese', previewOpen: true });

    expect(
      resolveCatalogSelection(onlyChinese, getId, {
        selectedId: 'Berbers',
        previewOpen: true,
        userClosed: true,
        isDesktop: true,
        blockedOrLoading: false,
      }),
    ).toEqual({ selectedId: 'Chinese', previewOpen: false });

    expect(
      resolveCatalogSelection(onlyChinese, getId, {
        selectedId: 'Berbers',
        previewOpen: true,
        userClosed: false,
        isDesktop: false,
        blockedOrLoading: false,
      }),
    ).toEqual({ selectedId: null, previewOpen: false });
  });

  it('clears selection and preview on empty, loading, or blocked states and handles 1024px crossing', () => {
    expect(
      resolveCatalogSelection([], getId, {
        selectedId: 'Berbers',
        previewOpen: true,
        userClosed: false,
        isDesktop: true,
        blockedOrLoading: false,
      }),
    ).toEqual({ selectedId: null, previewOpen: false });

    expect(
      resolveCatalogSelection(sample, getId, {
        selectedId: 'Berbers',
        previewOpen: true,
        userClosed: false,
        isDesktop: true,
        blockedOrLoading: true,
      }),
    ).toEqual({ selectedId: null, previewOpen: false });

    expect(
      transitionCatalogViewport(true, false, { selectedId: 'Berbers', previewOpen: true, userClosed: false }),
    ).toEqual({ selectedId: 'Berbers', previewOpen: false, userClosed: false });

    expect(
      transitionCatalogViewport(false, true, { selectedId: 'Berbers', previewOpen: false, userClosed: false }),
    ).toEqual({ selectedId: 'Berbers', previewOpen: true, userClosed: false });

    expect(
      transitionCatalogViewport(false, true, { selectedId: 'Berbers', previewOpen: false, userClosed: true }),
    ).toEqual({ selectedId: 'Berbers', previewOpen: false, userClosed: true });
  });
});

describe('civ browse sorting, DE 188329 Knight+Bloodlines intersection, share query & return whitelist (#2238)', () => {
  it('verifies full 56 and Knight (41) + Bloodlines (31) counts and 3 sort orders', () => {
    expect(sortCivs(civs, 'az')[0]?.en).toBe('Armenians');
    expect(sortCivs(civs, 'type')[0]?.en).toBe('Bengalis');
    expect(sortCivs(civs, 'dlc')[0]?.en).toBe('Britons');

    const knightOnly = browseCivs(civs, { q: '', ty: '', dlc: '', sort: 'az' }, parseRequirements(['u:38']), browseCtx);
    expect(knightOnly.civs).toHaveLength(41);

    const knightBlood = browseCivs(civs, { q: '', ty: '', dlc: '', sort: 'az' }, parseRequirements(['u:38', 't:435']), browseCtx);
    expect(knightBlood.civs).toHaveLength(31);
    const ens = knightBlood.civs.map((c) => c.en);
    expect(ens[0]).toBe('Armenians');
    expect(ens).toContain('Berbers');
    expect(ens).toContain('Chinese');
    expect(ens).toContain('Magyars');
    expect(ens).not.toContain('Franks');
    expect(ens).not.toContain('Bengalis');

    const byType = browseCivs(civs, { q: '', ty: '', dlc: '', sort: 'type' }, parseRequirements(['u:38', 't:435']), browseCtx).civs.map((c) => c.en);
    expect(byType[0]).toBe('Berbers');
    expect(byType.indexOf('Berbers')).toBeLessThan(byType.indexOf('Chinese'));

    const byDlc = browseCivs(civs, { q: '', ty: '', dlc: '', sort: 'dlc' }, parseRequirements(['u:38', 't:435']), browseCtx).civs.map((c) => c.en);
    expect(byDlc[0]).toBe('Chinese');
    expect(byDlc.indexOf('Chinese')).toBeLessThan(byDlc.indexOf('Berbers'));
  });

  it('normalizes sort params, writes canonical share queries, and validates civList return whitelist', () => {
    expect(readBrowseSort(new URLSearchParams(''))).toBe('az');
    expect(readBrowseSort(new URLSearchParams('sort=type'))).toBe('type');
    expect(readBrowseSort(new URLSearchParams('sort=dlc'))).toBe('dlc');
    expect(readBrowseSort(new URLSearchParams('sort=unknown'))).toBe('az');
    expect(readBrowseSort(new URLSearchParams('sort=type&sort=dlc'))).toBe('az');
    expect(hasNonCanonicalSortParam(new URLSearchParams('sort=az'))).toBe(true);
    expect(hasNonCanonicalSortParam(new URLSearchParams('sort=type&sort=dlc'))).toBe(true);
    expect(hasNonCanonicalSortParam(new URLSearchParams('sort=dlc'))).toBe(false);

    expect(writeBrowseQuery(new URLSearchParams('view=compact&pos=fl'), { q: '', ty: '', dlc: '', sort: 'az' }, []).toString()).toBe('');
    expect(
      writeBrowseQuery(new URLSearchParams(), { q: '', ty: '', dlc: '', sort: 'dlc' }, parseRequirements(['u:38', 't:435'])).toString(),
    ).toBe('req=u%3A38%2Ct%3A435&sort=dlc');

    const detailUrl = browseDetailPath('Magyars', { q: '', ty: '', dlc: '', sort: 'dlc' }, parseRequirements(['u:38', 't:435']));
    expect(readBrowseReturn(new URLSearchParams(detailUrl.split('?')[1]), browseCtx, false)).toEqual({
      kind: 'filtered',
      to: '/civs?req=u%3A38%2Ct%3A435&sort=dlc',
      listQuery: 'req=u%3A38%2Ct%3A435&sort=dlc',
    });

    const sortOnly = browseDetailPath('Chinese', { q: '', ty: '', dlc: '', sort: 'type' }, []);
    expect(readBrowseReturn(new URLSearchParams(sortOnly.split('?')[1]), browseCtx, false)).toEqual({
      kind: 'filtered',
      to: '/civs?sort=type',
      listQuery: 'sort=type',
    });

    for (const bad of ['sort=az', 'sort=bad', 'sort=type&sort=dlc', 'sort=', 'req=u:999999']) {
      expect(readBrowseReturn(new URLSearchParams({ civList: bad }), browseCtx, false), bad).toEqual({ kind: 'invalid' });
    }

    expect(formatRequirementError({ token: 'bad', ref: null })).toBe('条件格式无效，请移除后重新添加。');
    expect(formatRequirementError({ token: 'u:999999', ref: { kind: 'unit', id: 999999 } })).toBe('找不到该单位，请重新选择。');
    expect(formatRequirementError({ token: 't:999999', ref: { kind: 'tech', id: 999999 } })).toBe('找不到该科技，请重新选择。');
  });

  it('persists layout geometry in return snapshot and flags civChanged when switching civ on detail', () => {
    const snap = validateCivBrowseReturnSnapshot({
      version: 1,
      id: 'ret-2238',
      sourceKey: 'k1',
      sourceIdx: 3,
      view: 'list',
      search: 'req=u%3A38%2Ct%3A435&sort=dlc',
      civ: 'Magyars',
      createdAt: 1000,
      listView: 'compact',
      scrollY: 640,
      cardTop: 446.5,
      viewportWidth: 390,
      viewportHeight: 844,
    });
    expect(snap).toMatchObject({ listView: 'compact', scrollY: 640, cardTop: 446.5, viewportWidth: 390, viewportHeight: 844 });
    captureCivBrowseReturnSnapshot({
      id: 'ret-2238-switch',
      sourceKey: 'k2',
      sourceIdx: 4,
      view: 'list',
      search: 'ty=cav',
      civ: 'Berbers',
      listView: 'grid',
      cardTop: 320,
      viewportWidth: 1280,
      viewportHeight: 900,
    });
    updateStoredCivBrowseReturnSnapshotCiv('ret-2238-switch', 'Chinese');
    expect(readCivBrowseReturnSnapshots().find((s) => s.id === 'ret-2238-switch')).toMatchObject({
      civ: 'Chinese',
      civChanged: true,
    });
  });
});
