import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Core } from '../../src/data';
import type { Trees } from '../../src/domain/types';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

const CORE = { resource: 'core' } as unknown as Core;
const TREES = { resource: 'trees' } as unknown as Trees;
const chunkError = () => new TypeError('Failed to fetch dynamically imported module: https://example.test/assets/core-test.js');

afterEach(() => {
  vi.doUnmock('../../src/data');
  vi.doUnmock('../../src/data/core');
  vi.doUnmock('../../data/game/trees.json');
  vi.resetModules();
  vi.unstubAllGlobals();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

describe('loadCore/loadTrees 失败不缓存', () => {
  it('核心与科技树首次拒绝后重试可成功', async () => {
    vi.resetModules();
    let coreReads = 0;
    let treesReads = 0;
    const coreFailure = chunkError();
    const treesFailure = chunkError();
    vi.doMock('../../src/data/core', () => ({
      get CORE() {
        coreReads += 1;
        if (coreReads === 1) throw coreFailure;
        return CORE;
      },
    }));
    vi.doMock('../../data/game/trees.json', () => ({
      get default() {
        treesReads += 1;
        if (treesReads === 1) throw treesFailure;
        return TREES;
      },
    }));
    const data = await import('../../src/data');

    await expect(data.loadCore()).rejects.toBe(coreFailure);
    await expect(data.loadCore()).resolves.toBe(CORE);
    expect(coreReads).toBe(2);

    await expect(data.loadTrees()).rejects.toBe(treesFailure);
    await expect(data.loadTrees()).resolves.toBe(TREES);
    expect(treesReads).toBe(2);
  });
});

interface MountOptions {
  blocking?: boolean;
  coreLoader?: () => Promise<Core>;
  treesLoader?: () => Promise<Trees>;
  caches?: { core?: Core; trees?: Trees };
}

async function mountProbe({ blocking = false, coreLoader, treesLoader, caches = {} }: MountOptions = {}) {
  vi.resetModules();
  vi.doMock('../../src/data', () => ({
    coreCache: caches.core ?? null,
    treesCache: caches.trees ?? null,
    loadCore: coreLoader ?? (async () => CORE),
    loadTrees: treesLoader ?? (async () => TREES),
  }));
  const [{ createElement }, { act, create }, hooks] = await Promise.all([
    import('react'),
    import('react-test-renderer'),
    import('../../src/data/hooks'),
  ]);
  const Probe = () => {
    const core = blocking ? hooks.useCore({ blocking: true }) : hooks.useCore();
    const trees = blocking ? hooks.useTrees({ blocking: true }) : hooks.useTrees();
    return createElement('span', { 'data-core': core ? 'yes' : 'no', 'data-trees': trees ? 'yes' : 'no' }, core && trees ? 'ready' : 'waiting');
  };
  let view!: import('react-test-renderer').ReactTestRenderer;
  await act(async () => {
    view = create(createElement(Probe));
  });
  return {
    act,
    create,
    createElement,
    hooks,
    get view() {
      return view;
    },
    async remount() {
      await act(async () => view.unmount());
      await act(async () => {
        view = create(createElement(Probe));
      });
    },
    async close() {
      await act(async () => view.unmount());
    },
  };
}

describe('useCore/useTrees 失败分流', () => {
  it('默认局部补充口径静默捕获失败，重挂后可重新加载成功', async () => {
    const firstCore = deferred<Core>();
    const firstTrees = deferred<Trees>();
    let coreCalls = 0;
    let treesCalls = 0;
    const mounted = await mountProbe({
      coreLoader: () => {
        coreCalls += 1;
        return coreCalls === 1 ? firstCore.promise : Promise.resolve(CORE);
      },
      treesLoader: () => {
        treesCalls += 1;
        return treesCalls === 1 ? firstTrees.promise : Promise.resolve(TREES);
      },
    });
    try {
      expect(mounted.view.root.findByType('span').props).toMatchObject({ 'data-core': 'no', 'data-trees': 'no' });
      await mounted.act(async () => {
        firstCore.reject(chunkError());
        firstTrees.reject(chunkError());
      });
      expect(mounted.view.root.findByType('span').props).toMatchObject({ 'data-core': 'no', 'data-trees': 'no' });
      expect(mounted.view.root.findByType('span').children).toEqual(['waiting']);

      await mounted.remount();
      expect(mounted.view.root.findByType('span').props).toMatchObject({ 'data-core': 'yes', 'data-trees': 'yes' });
      expect(mounted.view.root.findByType('span').children).toEqual(['ready']);
      expect([coreCalls, treesCalls]).toEqual([2, 2]);
    } finally {
      await mounted.close().catch(() => {});
    }
  });

  it.each([
    ['core', true, false],
    ['trees', false, true],
  ] as const)('整页阻塞口径把 %s 失败抛给路由级 ErrorBoundary', async (_label, failCore, failTrees) => {
    vi.resetModules();
    vi.doMock('../../src/data', () => ({
      coreCache: null,
      treesCache: null,
      loadCore: () => (failCore ? Promise.reject(chunkError()) : Promise.resolve(CORE)),
      loadTrees: () => (failTrees ? Promise.reject(chunkError()) : Promise.resolve(TREES)),
    }));
    const [{ createElement }, { act, create }, hooks, { ErrorBoundary }] = await Promise.all([
      import('react'),
      import('react-test-renderer'),
      import('../../src/data/hooks'),
      import('../../src/shared/ui/ErrorRecovery'),
    ]);
    const BlockingProbe = () => {
      const core = hooks.useCore({ blocking: true });
      const trees = hooks.useTrees({ blocking: true });
      return createElement('span', null, core && trees ? 'ready' : 'waiting');
    };
    let view!: import('react-test-renderer').ReactTestRenderer;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => {
      view = create(
        createElement(
          ErrorBoundary,
          {
            shell: 'route',
            getStorage: () => null,
            getHashPath: () => '#/building/82',
          },
          createElement(BlockingProbe),
        ),
      );
    });
    try {
      const recovery = view.root.findByProps({ 'data-testid': 'error-recovery' });
      expect(recovery.props).toMatchObject({ 'data-error-kind': 'chunk', 'data-error-shell': 'route' });
      const text = JSON.stringify(view.toJSON());
      expect(text).toContain('站点资源加载失败');
      expect(text).toContain('站点已更新，或页面资源暂时无法加载');
      expect(text).toContain('请手动刷新页面以获取最新资源。');
      expect(text).toContain('刷新页面');
      expect(text).toContain('返回首页');
      expect(text).not.toContain('waiting');
    } finally {
      errorSpy.mockRestore();
      await act(async () => view.unmount());
    }
  });

  it('已缓存资源不重复请求', async () => {
    let coreCalls = 0;
    let treesCalls = 0;
    const mounted = await mountProbe({
      caches: { core: CORE, trees: TREES },
      coreLoader: () => {
        coreCalls += 1;
        return Promise.resolve(CORE);
      },
      treesLoader: () => {
        treesCalls += 1;
        return Promise.resolve(TREES);
      },
    });
    try {
      expect(mounted.view.root.findByType('span').children).toEqual(['ready']);
      expect([coreCalls, treesCalls]).toEqual([0, 0]);
    } finally {
      await mounted.close();
    }
  });
});
