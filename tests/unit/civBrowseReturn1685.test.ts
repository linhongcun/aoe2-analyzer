import { describe, expect, it } from 'vitest';
import {
  captureCivBrowseReturnSnapshot,
  consumeStoredCivBrowseReturnSnapshot,
  findCivBrowseReturnForPop,
  isCivFrontVisibleFromPose,
  parseCivBrowseReturnSnapshots,
  readCivBrowseRestoreState,
  readCivBrowseReturnSnapshots,
  resolveCivBrowseRestoreRequest,
  updateStoredCivBrowseReturnSnapshotCiv,
  upsertCivBrowseReturnSnapshot,
  validateCivBrowseReturnSnapshot,
} from '../../src/features/civs/logic/browseReturnSnapshot';
import { focusPoseForCard } from '../../src/features/civs/globe/math';

const base = {
  version: 1 as const,
  id: 'a',
  sourceKey: 'key-a',
  sourceIdx: 2,
  view: 'globe' as const,
  search: 'view=globe&q=%E4%B8%8D%E5%88%97%E9%A2%A0',
  civ: 'Britons',
  createdAt: 100,
};

describe('Issue 1685 文明回程快照', () => {
  it('序列化校验、坏数据丢弃、LRU 与一次性 consume', () => {
    expect(validateCivBrowseReturnSnapshot(base)).toMatchObject({ id: 'a', civ: 'Britons' });
    expect(validateCivBrowseReturnSnapshot({ ...base, pose: { lat: 91, lng: 0, altitude: 99 } })?.pose).toEqual({ lat: 76, lng: 0, altitude: 3.1 });
    for (const bad of [null, {}, { ...base, version: 2 }, { ...base, civ: '' }, { ...base, view: 'bad' }]) {
      expect(validateCivBrowseReturnSnapshot(bad)).toBeNull();
    }
    expect(validateCivBrowseReturnSnapshot({ ...base, pose: { lat: Number.NaN } })).not.toHaveProperty('pose');
    const pose = { lat: 51, lng: 1, altitude: 1 };
    expect(validateCivBrowseReturnSnapshot({ ...base, pose })).toMatchObject({ pose, poseCiv: 'Britons' });
    expect(validateCivBrowseReturnSnapshot({ ...base, pose, poseCiv: 'NoSuchCiv' })).not.toHaveProperty('pose');
    let items: ReturnType<typeof validateCivBrowseReturnSnapshot>[] = [];
    for (let index = 0; index < 14; index += 1) {
      const snap = validateCivBrowseReturnSnapshot({ ...base, id: `s${index}`, createdAt: index });
      if (snap)
        items = upsertCivBrowseReturnSnapshot(
          items.filter((x): x is NonNullable<typeof x> => x !== null),
          snap,
        );
    }
    expect(items).toHaveLength(12);
    expect(items[0]?.id).toBe('s13');
    expect(parseCivBrowseReturnSnapshots('not json')).toEqual([]);
  });

  it('state 只接受合法文明/视图，POP 按 key/idx/search/view 精确匹配', () => {
    expect(readCivBrowseRestoreState({ civBrowseRestore: { targetCiv: 'Britons', sourceView: 'globe', originId: 'a' } })).toMatchObject({
      targetCiv: 'Britons',
    });
    expect(readCivBrowseRestoreState({ civBrowseRestore: { targetCiv: 'NoSuchCiv' } })).toBeNull();
    expect(findCivBrowseReturnForPop([base], { sourceKey: 'key-a', sourceIdx: 2, view: 'globe', search: base.search })).toMatchObject({ id: 'a' });
    expect(findCivBrowseReturnForPop([base], { sourceKey: 'key-a', sourceIdx: 3, view: 'globe', search: base.search })).toBeNull();
    const stateRequest = resolveCivBrowseRestoreRequest({
      state: { civBrowseRestore: { targetCiv: 'Britons', sourceView: 'globe', originId: 'a' } },
      navigationType: 'PUSH',
      locationKey: 'new-key',
      locationSearch: `?${base.search}`,
      sourceKey: null,
      sourceIdx: 3,
      view: 'globe',
      snapshots: [base],
    });
    expect(stateRequest).toMatchObject({ targetCiv: 'Britons', source: 'state' });
    const pickerUpdated = { ...base, civ: 'Poles' };
    const pickerStateRequest = resolveCivBrowseRestoreRequest({
      state: { civBrowseRestore: { targetCiv: 'Britons', sourceView: 'globe', originId: 'a' } },
      navigationType: 'POP',
      locationKey: 'key-a',
      locationSearch: `?${base.search}`,
      sourceKey: 'key-a',
      sourceIdx: 2,
      view: 'globe',
      snapshots: [pickerUpdated],
    });
    expect(pickerStateRequest).toMatchObject({ targetCiv: 'Poles', source: 'pop', originId: 'a' });
    expect(
      resolveCivBrowseRestoreRequest({
        state: { civBrowseRestore: { targetCiv: 'Britons', sourceView: 'globe', originId: 'a' } },
        navigationType: 'PUSH',
        locationKey: 'new-key',
        locationSearch: `?${base.search}`,
        sourceKey: null,
        sourceIdx: 3,
        view: 'globe',
        snapshots: [pickerUpdated],
      }),
    ).toMatchObject({ targetCiv: 'Britons', source: 'state', originId: 'a' });
    for (const snapshots of [[{ ...base, consumed: true }], []] as const) {
      expect(
        resolveCivBrowseRestoreRequest({
          state: { civBrowseRestore: { targetCiv: 'Britons', sourceView: 'globe', originId: 'a' } },
          navigationType: 'POP',
          locationKey: 'key-a',
          locationSearch: `?${base.search}`,
          sourceKey: 'key-a',
          sourceIdx: 2,
          view: 'globe',
          snapshots,
        }),
      ).toBeNull();
    }
    expect(
      resolveCivBrowseRestoreRequest({
        state: { civBrowseRestore: { targetCiv: 'Britons', sourceView: 'globe' } },
        navigationType: 'PUSH',
        locationKey: 'new-key',
        locationSearch: `?${base.search}`,
        sourceKey: null,
        sourceIdx: 3,
        view: 'globe',
        snapshots: [base],
      }),
    ).toBeNull();
    const popRequest = resolveCivBrowseRestoreRequest({
      state: null,
      navigationType: 'POP',
      locationKey: 'key-a',
      locationSearch: `?${base.search}`,
      sourceKey: 'key-a',
      sourceIdx: 2,
      view: 'globe',
      snapshots: [base],
    });
    expect(popRequest).toMatchObject({ targetCiv: 'Britons', source: 'pop', originId: 'a' });
  });

  it('正面半球同文明可原位恢复，背面或异文明走 focusPoseForCard 降级', () => {
    const pose = { lat: 52, lng: 0, altitude: 1.24 };
    expect(isCivFrontVisibleFromPose(52, 0, pose)).toBe(true);
    expect(isCivFrontVisibleFromPose(52, 178, pose)).toBe(false);
    const fallback = focusPoseForCard(52, 0, false);
    expect(fallback.lat).toBe(52);
    expect(fallback.lng).toBe(7.5);
    expect(fallback.altitude).toBeGreaterThanOrEqual(0.72);
    expect(fallback.altitude).toBeLessThanOrEqual(3.1);
  });

  it('storage capture/consume 在 sessionStorage 不可用/抛错时仍可内存读写，CivPicker 更新不复活已消费快照', () => {
    const snap = captureCivBrowseReturnSnapshot({ ...base, id: 'mem-fallback' });
    expect(snap.id).toBe('mem-fallback');
    consumeStoredCivBrowseReturnSnapshot('mem-fallback');
    updateStoredCivBrowseReturnSnapshotCiv('mem-fallback', 'Poles');
    expect(readCivBrowseReturnSnapshots().find((item) => item.id === 'mem-fallback')).toMatchObject({ civ: 'Britons', consumed: true });
  });

  it('CivPicker 只改 POP 目标，不改原镜头或归属', () => {
    const pose = { lat: 51, lng: 4, altitude: 1 };
    captureCivBrowseReturnSnapshot({ ...base, id: 'picker-pose', pose });
    const read = () => readCivBrowseReturnSnapshots().find((item) => item.id === 'picker-pose');
    updateStoredCivBrowseReturnSnapshotCiv('picker-pose', 'Britons');
    expect(read()?.pose).toEqual(pose);
    updateStoredCivBrowseReturnSnapshotCiv('picker-pose', 'Poles');
    expect(read()).toMatchObject({ civ: 'Poles', pose, poseCiv: 'Britons' });
  });
});
