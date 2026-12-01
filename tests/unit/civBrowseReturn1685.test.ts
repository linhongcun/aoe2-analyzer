import { describe, expect, it } from 'vitest';
import {
  captureCivBrowseReturnSnapshot,
  consumeStoredCivBrowseReturnSnapshot,
  findCivBrowseReturnForPop,
  parseCivBrowseReturnSnapshots,
  readCivBrowseRestoreState,
  readCivBrowseReturnSnapshots,
  resolveCivBrowseRestoreRequest,
  updateStoredCivBrowseReturnSnapshotCiv,
  upsertCivBrowseReturnSnapshot,
  validateCivBrowseReturnSnapshot,
} from '../../src/features/civs/logic/browseReturnSnapshot';

const base = {
  version: 1 as const,
  id: 'a',
  sourceKey: 'key-a',
  sourceIdx: 2,
  view: 'list' as const,
  search: 'q=%E4%B8%8D%E5%88%97%E9%A2%A0',
  civ: 'Britons',
  createdAt: 100,
};

describe('Issue 1685 文明回程快照', () => {
  it('序列化校验、坏数据丢弃、LRU 与一次性 consume', () => {
    expect(validateCivBrowseReturnSnapshot(base)).toMatchObject({ id: 'a', civ: 'Britons', view: 'list' });
    for (const bad of [null, {}, { ...base, version: 2 }, { ...base, civ: '' }, { ...base, view: 'bad' }, { ...base, view: 'globe' }]) {
      expect(validateCivBrowseReturnSnapshot(bad)).toBeNull();
    }
    expect(validateCivBrowseReturnSnapshot({ ...base, pose: { lat: 51, lng: 1, altitude: 1 }, poseCiv: 'Britons' })).not.toHaveProperty('pose');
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
    const mixed = parseCivBrowseReturnSnapshots(JSON.stringify([{ ...base, view: 'globe', pose: { lat: 1, lng: 2, altitude: 1 } }, base]));
    expect(mixed).toHaveLength(1);
    expect(mixed[0]).toMatchObject({ id: 'a', view: 'list' });
  });

  it('state 只接受合法文明与 list 视图，旧 globe 标记静默失效', () => {
    expect(readCivBrowseRestoreState({ civBrowseRestore: { targetCiv: 'Britons', sourceView: 'list', originId: 'a' } })).toMatchObject({
      targetCiv: 'Britons',
      sourceView: 'list',
    });
    expect(readCivBrowseRestoreState({ civBrowseRestore: { targetCiv: 'NoSuchCiv' } })).toBeNull();
    expect(readCivBrowseRestoreState({ civBrowseRestore: { targetCiv: 'Britons', sourceView: 'globe', originId: 'a' } })).toEqual({
      targetCiv: 'Britons',
      originId: 'a',
    });
  });

  it('POP 按 key/idx/search 精确匹配，PUSH state 优先，consume-once 不重放', () => {
    expect(findCivBrowseReturnForPop([base], { sourceKey: 'key-a', sourceIdx: 2, search: base.search })).toMatchObject({ id: 'a' });
    expect(findCivBrowseReturnForPop([base], { sourceKey: 'key-a', sourceIdx: 3, search: base.search })).toBeNull();
    const stateArgs = {
      state: { civBrowseRestore: { targetCiv: 'Britons', sourceView: 'list', originId: 'a' } },
      navigationType: 'PUSH' as const,
      locationKey: 'new-key',
      locationSearch: `?${base.search}`,
      sourceKey: null,
      sourceIdx: 3,
      snapshots: [base],
    };
    expect(resolveCivBrowseRestoreRequest(stateArgs)).toMatchObject({ targetCiv: 'Britons', source: 'state', originId: 'a' });
    expect(resolveCivBrowseRestoreRequest({ ...stateArgs, state: { civBrowseRestore: { targetCiv: 'Britons', sourceView: 'list' } } })).toBeNull();
    expect(resolveCivBrowseRestoreRequest({ ...stateArgs, snapshots: [{ ...base, consumed: true }] })).toBeNull();

    const pickerUpdated = { ...base, civ: 'Poles' };
    expect(
      resolveCivBrowseRestoreRequest({
        state: stateArgs.state,
        navigationType: 'POP',
        locationKey: 'key-a',
        locationSearch: `?${base.search}`,
        sourceKey: 'key-a',
        sourceIdx: 2,
        snapshots: [pickerUpdated],
      }),
    ).toMatchObject({ targetCiv: 'Poles', source: 'pop', originId: 'a' });
    expect(
      resolveCivBrowseRestoreRequest({
        state: null,
        navigationType: 'POP',
        locationKey: 'key-a',
        locationSearch: `?${base.search}`,
        sourceKey: 'key-a',
        sourceIdx: 2,
        snapshots: [base],
      }),
    ).toMatchObject({ targetCiv: 'Britons', source: 'pop', originId: 'a' });
  });

  it('storage capture/consume 在 sessionStorage 不可用/抛错时仍可内存读写，CivPicker 更新不复活已消费快照', () => {
    const snap = captureCivBrowseReturnSnapshot({ ...base, id: 'mem-fallback' });
    expect(snap.id).toBe('mem-fallback');
    consumeStoredCivBrowseReturnSnapshot('mem-fallback');
    updateStoredCivBrowseReturnSnapshotCiv('mem-fallback', 'Poles');
    expect(readCivBrowseReturnSnapshots().find((item) => item.id === 'mem-fallback')).toMatchObject({ civ: 'Britons', consumed: true });
  });

  it('CivPicker 只改 POP 目标，不改原归属', () => {
    captureCivBrowseReturnSnapshot({ ...base, id: 'picker-list' });
    const read = () => readCivBrowseReturnSnapshots().find((item) => item.id === 'picker-list');
    updateStoredCivBrowseReturnSnapshotCiv('picker-list', 'Britons');
    expect(read()).toMatchObject({ civ: 'Britons' });
    updateStoredCivBrowseReturnSnapshotCiv('picker-list', 'Poles');
    expect(read()).toMatchObject({ civ: 'Poles' });
  });
});
