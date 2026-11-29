import { renderToStaticMarkup } from 'react-dom/server';
import { createElement, StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { civs, loadCore } from '../../src/data';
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
import { useBonusDialogRecovery } from '../../src/features/civs/components/BonusRows';
import { CivBonusText } from '../../src/features/civs/components/civBonusText';
import { createEvidenceLoader } from '../../src/features/civs/components/evidenceLoader';
import { civBonuses } from '../../src/domain/civBonus';
import { BonusBodyContent } from '../../src/shared/ui/BonusBody';
import { committedDestination, isUnmodifiedPrimaryClick, matchesBonusReturn, type BonusSnapshot } from '../../src/features/civs/components/useCivBonusReturn';

describe('civ bonus evidence formatting and loading', () => {
  it('keeps signed, slash-age and complete unit phrases in one nowrap span', () => {
    const source = '+25% / −10/15%：+1/+2射程，1.2/1.11/1.05；2 个村民、9 格范围内、2片果树丛、+15生命值、+2秒、+50黄金';
    const markup = renderToStaticMarkup(createElement(CivBonusText, { text: source }));
    expect(markup.replace(/<[^>]*>/g, '')).toBe(source);
    expect(markup).toContain('class="num nw">2 个村民</span>');
    expect(markup).toContain('class="num nw">1.2/1.11/1.05</span>');
    expect(markup).toContain('class="num nw">9 格范围内</span>');
    expect(markup).toContain('class="num nw">2片果树丛</span>');
    expect(markup).toContain('class="num nw">+1/+2射程</span>');
    expect(markup).toContain('class="num nw">+15生命值</span>');
    expect(markup).toContain('class="num nw">+2秒</span>');
    expect(markup).toContain('class="num nw">+50黄金</span>');
  });

  it('retries a rejected cold core load and caches only a successful bundle', async () => {
    const loadCore = vi.fn().mockRejectedValueOnce(new Error('fixture: simulated cold core chunk failure')).mockResolvedValue('core');
    const loadRenderer = vi.fn().mockResolvedValue('renderer');
    const load = createEvidenceLoader(loadCore, loadRenderer);
    await expect(load()).rejects.toThrow('fixture: simulated cold core chunk failure');
    await expect(load()).resolves.toEqual({ core: 'core', renderer: 'renderer' });
    await expect(load()).resolves.toEqual({ core: 'core', renderer: 'renderer' });
    expect(loadCore).toHaveBeenCalledTimes(2);
    expect(loadRenderer).toHaveBeenCalledTimes(2);
  });

  it('retries a rejected renderer import without caching partial core data', async () => {
    const loadCore = vi.fn().mockResolvedValue('core');
    const loadRenderer = vi.fn().mockRejectedValueOnce(new Error('fixture: simulated evidence chunk failure')).mockResolvedValue('renderer');
    const load = createEvidenceLoader(loadCore, loadRenderer);
    await expect(load()).rejects.toThrow('fixture: simulated evidence chunk failure');
    await expect(load()).resolves.toEqual({ core: 'core', renderer: 'renderer' });
    expect(loadCore).toHaveBeenCalledTimes(2);
    expect(loadRenderer).toHaveBeenCalledTimes(2);
  });

  it('renders each raw rule and every repeated target occurrence from a synthetic fixture', async () => {
    const core = await loadCore();
    const gurjaras = civs.find((civ) => civ.en === 'Gurjaras')!;
    const bonus = civBonuses(gurjaras).find((item) => item.id === 'Gurjaras-2')!;
    const entry = bonus.dat.find((item) => item.rules.length > 0)!;
    const sourceRule = entry.rules[0]!;
    const target = sourceRule.t[0]!;
    const repeatedRule = { ...sourceRule, b: 1 as const, t: [target, target] };
    const sample = { ...bonus, dat: [{ ...entry, rules: [repeatedRule, { ...repeatedRule }] }] };
    const markup = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(BonusBodyContent, { b: sample, core, variant: 'evidence' })));

    expect(markup).toContain('data-raw-rule-index="0" data-raw-target-count="2"');
    expect(markup).toContain('data-raw-rule-index="1" data-raw-target-count="2"');
    expect(markup.match(new RegExp(`data-raw-target-id="${target}"`, 'gu'))).toHaveLength(4);
    expect(markup).toContain('s=bonus');
    expect(markup).toContain('op=mul');
    expect(markup).toContain('v=1.2');
    expect(markup).toContain('vs=僧侣');
    expect(markup).toContain('b=1');
  });

  it('renders the complete empty raw-record message for a fixed team bonus', async () => {
    const core = await loadCore();
    const berbers = civs.find((civ) => civ.en === 'Berbers')!;
    const bonus = civBonuses(berbers).find((item) => item.id === 'Berbers-team')!;
    expect(bonus.dat).toHaveLength(0);
    expect(bonus.eco).toHaveLength(0);
    const markup = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(BonusBodyContent, { b: bonus, core, variant: 'evidence' })));

    expect(markup).toContain('暂无本条对应的原始数据记录；英文说明仍可阅读。');
  });

  it('preserves the fixed Britons sample in the existing default-detail renderer', async () => {
    const core = await loadCore();
    const britons = civs.find((civ) => civ.en === 'Britons')!;
    const bonus = civBonuses(britons).find((item) => item.id === 'Britons-2')!;
    const markup = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(BonusBodyContent, { b: bonus, core })));
    const text = markup.replace(/<[^>]+>/gu, ' ').replace(/\s+/gu, ' ');
    const compactText = text.replace(/\s+/gu, '');

    expect(compactText).toContain('步弓手在城堡/帝王时代的射程+1/+2');
    expect(text).toContain('Foot Archers +1/+2 range in Castle/Imperial Age');
    expect(text).toContain('（帝王时代数值）');
    expect(text).toContain('游戏数据原始效果');
  });
});

describe('civ bonus return commits and POP matching', () => {
  const snapshot: BonusSnapshot = {
    sourceKey: 'source',
    sourcePath: '/civ/Gurjaras',
    sourceSearch: '',
    sourceHash: '#bonuses',
    sourceIdx: 7,
    civ: 'Gurjaras',
    bonusId: 'Gurjaras-2',
    scrollY: 520,
    expectedUrl: 'http://localhost/#/civ/Gurjaras/bonus/2',
    destinationKey: 'destination',
    destinationIdx: 8,
  };

  it('arms only for the expected URL, fresh key and idx+1 commit', () => {
    expect(committedDestination(snapshot.expectedUrl, 'source', 7, snapshot.expectedUrl, { key: 'destination', idx: 8 })).toEqual({
      key: 'destination',
      idx: 8,
    });
    expect(committedDestination(snapshot.expectedUrl, 'source', 7, 'http://localhost/#/civ/Gurjaras', { key: 'destination', idx: 8 })).toBeUndefined();
    expect(committedDestination(snapshot.expectedUrl, 'source', 7, snapshot.expectedUrl, { key: 'destination', idx: 9 })).toBeUndefined();
    expect(committedDestination(snapshot.expectedUrl, 'source', 7, snapshot.expectedUrl, { key: 'source', idx: 8 })).toBeUndefined();
  });

  it('does not capture modified clicks or non-primary buttons', () => {
    expect(isUnmodifiedPrimaryClick({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false })).toBe(true);
    for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const)
      expect(
        isUnmodifiedPrimaryClick({ button: 0, metaKey: key === 'metaKey', ctrlKey: key === 'ctrlKey', shiftKey: key === 'shiftKey', altKey: key === 'altKey' }),
      ).toBe(false);
    expect(isUnmodifiedPrimaryClick({ button: 1, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false })).toBe(false);
  });

  it('consumes only the exact source POP preceded by the committed destination', () => {
    const source = { civ: 'Gurjaras', key: 'source', pathname: '/civ/Gurjaras', search: '', hash: '#bonuses' };
    expect(matchesBonusReturn(snapshot, source, { key: 'destination', idx: 8 }, { key: 'source', idx: 7 })).toBe(true);
    expect(matchesBonusReturn(snapshot, { ...source, civ: 'Romans' }, { key: 'destination', idx: 8 }, { key: 'source', idx: 7 })).toBe(false);
    expect(matchesBonusReturn(snapshot, source, { key: 'other', idx: 8 }, { key: 'source', idx: 7 })).toBe(false);
    expect(matchesBonusReturn(snapshot, source, { key: 'destination', idx: 8 }, { key: 'source', idx: 6 })).toBe(false);
  });
});

function createMemoryStore(initial: Record<string, string> = {}): ReloadStorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('civ bonus dialog recovery intent and StrictMode consumption (Issue 1669)', () => {
  const t0 = 1_700_000_000_000;
  const britons = civs.find((civ) => civ.en === 'Britons')!;
  const britonsList = civBonuses(britons);
  const britonsIds = new Set(britonsList.map((b) => b.id));

  it('serializes, parses, validates TTL/civ/bonusId and consumes once', () => {
    const serialized = serializeBonusDialogRecoveryIntent({ civ: 'Britons', bonusId: 'Britons-0', scrollY: 318.6, ts: t0 });
    expect(serialized).not.toBeNull();
    const parsed = parseBonusDialogRecoveryIntent(serialized);
    expect(parsed).toEqual({ civ: 'Britons', bonusId: 'Britons-0', scrollY: 319, ts: t0 });
    expect(isValidBonusDialogRecoveryIntent(parsed, 'Britons', t0 + BONUS_DIALOG_RECOVERY_WINDOW_MS - 1)).toBe(true);
    expect(isValidBonusDialogRecoveryIntent(parsed, 'Britons', t0 + BONUS_DIALOG_RECOVERY_WINDOW_MS)).toBe(false);
    expect(isValidBonusDialogRecoveryIntent(parsed, 'Britons', t0 - 1)).toBe(false);
    expect(isValidBonusDialogRecoveryIntent(parsed, 'Romans', t0 + 100)).toBe(false);

    expect(serializeBonusDialogRecoveryIntent({ civ: ' ', bonusId: 'Britons-0', scrollY: 0, ts: t0 })).toBeNull();
    expect(parseBonusDialogRecoveryIntent('{bad')).toBeNull();
    expect(parseBonusDialogRecoveryIntent(JSON.stringify({ civ: 'Britons', bonusId: 'Britons-0', scrollY: -5, ts: t0 }))).toBeNull();

    const store = createMemoryStore();
    expect(saveBonusDialogRecoveryIntent(store, { civ: 'Britons', bonusId: 'Britons-0', scrollY: 240 }, t0)).toBe(true);
    expect(consumeBonusDialogRecoveryIntent(store, 'Britons', britonsIds, t0 + 500)).toEqual({
      civ: 'Britons',
      bonusId: 'Britons-0',
      scrollY: 240,
      ts: t0,
    });
    expect(store.getItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY)).toBeNull();
    expect(consumeBonusDialogRecoveryIntent(store, 'Britons', britonsIds, t0 + 500)).toBeNull();

    // 过期、跨文明、无效 bonusId 与损坏 JSON 均静默丢弃并移除记录
    for (const [raw, civ, now] of [
      [JSON.stringify({ civ: 'Britons', bonusId: 'Britons-0', scrollY: 100, ts: t0 }), 'Britons', t0 + BONUS_DIALOG_RECOVERY_WINDOW_MS],
      [JSON.stringify({ civ: 'Romans', bonusId: 'Romans-0', scrollY: 100, ts: t0 }), 'Britons', t0 + 100],
      [JSON.stringify({ civ: 'Britons', bonusId: 'Britons-999', scrollY: 100, ts: t0 }), 'Britons', t0 + 100],
      ['{broken', 'Britons', t0 + 100],
    ] as const) {
      store.setItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY, raw);
      expect(consumeBonusDialogRecoveryIntent(store, civ, britonsIds, now)).toBeNull();
      expect(store.getItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY)).toBeNull();
    }

    const brokenStore: ReloadStorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(saveBonusDialogRecoveryIntent(brokenStore, { civ: 'Britons', bonusId: 'Britons-0', scrollY: 120 }, t0)).toBe(false);
    expect(consumeBonusDialogRecoveryIntent(brokenStore, 'Britons', britonsIds, t0)).toBeNull();
  });

  it('useBonusDialogRecovery survives React 18 StrictMode double invocation, restores scroll and clears once', async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('window', { scrollTo });
    try {
      const store = createMemoryStore();
      saveBonusDialogRecoveryIntent(store, { civ: 'Britons', bonusId: 'Britons-team', scrollY: 360 });
      // 只读 peek 可重复调用而不清库，保证 StrictMode 双调惰性初始化不丢状态
      expect(peekBonusDialogRecoveryIntent(store, 'Britons', britonsIds).status).toBe('matched');
      expect(peekBonusDialogRecoveryIntent(store, 'Britons', britonsIds).status).toBe('matched');
      expect(store.getItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY)).not.toBeNull();

      const ops: string[] = [];
      const tracedStore: ReloadStorageLike = {
        getItem: (key) => {
          ops.push('get');
          return store.getItem(key);
        },
        setItem: (key, value) => store.setItem(key, value),
        removeItem: (key) => {
          ops.push('remove');
          store.removeItem(key);
        },
      };
      const getStorage = () => tracedStore;
      let latest: { bonusId: string | null; scrollY: number } = { bonusId: null, scrollY: 0 };

      function Probe({ civ }: { civ: string }) {
        const recovered = useBonusDialogRecovery(civ, britonsList, getStorage);
        latest = { bonusId: recovered.bonus?.id ?? null, scrollY: recovered.scrollY };
        return null;
      }

      let renderer!: ReactTestRenderer;
      await act(async () => {
        renderer = create(createElement(StrictMode, null, createElement(Probe, { civ: 'Britons' })));
      });
      // 初始化阶段仅读取，提交期 effect 再移除，顺序严格不倒置（确保 StrictMode 双调用不丢状态）
      expect(ops.filter((op) => op === 'get').length).toBeGreaterThanOrEqual(1);
      expect(ops.lastIndexOf('get')).toBeLessThan(ops.indexOf('remove'));
      expect(latest).toEqual({ bonusId: 'Britons-team', scrollY: 360 });
      expect(store.getItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY)).toBeNull();
      expect(scrollTo).toHaveBeenCalledWith(0, 360);
      await act(async () => renderer.unmount());

      // 二次挂载不会重复打开
      scrollTo.mockClear();
      await act(async () => {
        renderer = create(createElement(StrictMode, null, createElement(Probe, { civ: 'Britons' })));
      });
      expect(latest).toEqual({ bonusId: null, scrollY: 0 });
      expect(scrollTo).not.toHaveBeenCalled();
      await act(async () => renderer.unmount());

      // 跨文明或无效记录静默清除且不干扰滚动
      saveBonusDialogRecoveryIntent(store, { civ: 'Romans', bonusId: 'Romans-0', scrollY: 200 });
      await act(async () => {
        renderer = create(createElement(StrictMode, null, createElement(Probe, { civ: 'Britons' })));
      });
      expect(latest).toEqual({ bonusId: null, scrollY: 0 });
      expect(store.getItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY)).toBeNull();
      expect(scrollTo).not.toHaveBeenCalled();
      await act(async () => renderer.unmount());
      expect(clearBonusDialogRecoveryIntent(null)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
