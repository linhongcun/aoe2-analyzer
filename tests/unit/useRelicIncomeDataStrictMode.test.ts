import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import relicRaw from '../../data/game/relic_income.json';
import { loadCore, loadTrees } from '../../src/data';
import { emptyArmyCost, type ArmyCostConfig } from '../../src/domain/armyCostConfig';
import { projectArmySupply } from '../../src/domain/armySupply';
import { calculateProduction, DEFAULT_PRODUCTION, type ProductionConfig, type ProductionContext } from '../../src/domain/production';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../src/domain/productionSupplyTypes';
import type { RelicIncomeData } from '../../src/domain/relicIncome';
import { emptyArmySupply } from '../../src/features/production/armySupplyCodec';
import type { RelicIncomeLoadState, RelicIncomeStatus } from '../../src/features/production/useRelicIncomeData';

type HookModule = typeof import('../../src/features/production/useRelicIncomeData');
type ObserveRelic = (relic: RelicIncomeLoadState) => void;

const validRelicRaw = relicRaw as unknown as RelicIncomeData;
const invalidRelicRaw = { invalid: true };
const burgundianRows = [
  { unit: 38, building: 101, count: '2' },
  { unit: 83, building: 109, count: '1' },
];

let ctx: ProductionContext;

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

function burgundianPlan(relics: string, enabled = true): ProductionConfig {
  return {
    ...DEFAULT_PRODUCTION,
    civ: 'Burgundians',
    age: 3,
    walk: 3,
    farm: 1,
    rows: burgundianRows,
    supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled, relics },
  };
}

function totalFor(relic: RelicIncomeLoadState, config: ProductionConfig): number | 'blocked' {
  const relics = Number(config.supply?.relics ?? '0');
  if (config.supply?.enabled && relics > 0 && !relic.data) return 'blocked';
  return calculateProduction(ctx, config, { relicData: relic.data, relicLoadError: relic.error }).total;
}

class FakeNode {
  nodeType: number;
  ownerDocument: FakeDocumentNode;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  nodeValue = '';
  textContent = '';
  nodeName: string;
  tagName?: string;

  constructor(nodeType: number, ownerDocument: FakeDocumentNode, nodeName = '#node') {
    this.nodeType = nodeType;
    this.ownerDocument = ownerDocument;
    this.nodeName = nodeName;
  }

  addEventListener(): void {}
  removeEventListener(): void {}

  appendChild<T extends FakeNode>(node: T): T {
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  insertBefore<T extends FakeNode>(node: T, before: FakeNode | null): T {
    node.parentNode = this;
    const index = before ? this.childNodes.indexOf(before) : -1;
    if (index >= 0) this.childNodes.splice(index, 0, node);
    else this.childNodes.push(node);
    return node;
  }

  removeChild<T extends FakeNode>(node: T): T {
    const index = this.childNodes.indexOf(node);
    if (index >= 0) this.childNodes.splice(index, 1);
    node.parentNode = null;
    return node;
  }

  contains(other: FakeNode | null): boolean {
    let current: FakeNode | null = other;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
}

class FakeDocumentNode extends FakeNode {
  activeElement: FakeNode | null = null;
  documentElement: FakeNode;
  body: FakeNode;

  constructor() {
    super(9, undefined as unknown as FakeDocumentNode, '#document');
    this.ownerDocument = this;
    this.documentElement = new FakeNode(1, this, 'HTML');
    this.documentElement.tagName = 'HTML';
    this.body = new FakeNode(1, this, 'BODY');
    this.body.tagName = 'BODY';
    this.documentElement.appendChild(this.body);
  }

  createElement(tag: string): FakeNode {
    const node = new FakeNode(1, this, tag.toUpperCase());
    node.tagName = tag.toUpperCase();
    return node;
  }

  createTextNode(text: string): FakeNode {
    const node = new FakeNode(3, this, '#text');
    node.nodeValue = text;
    node.textContent = text;
    return node;
  }
}

interface ModuleControl {
  raw: unknown;
  moduleUrl: string | null;
  rawReads: number;
}

interface MountedHook {
  readonly result: RelicIncomeLoadState;
  readonly statuses: readonly RelicIncomeStatus[];
  rerender(active: boolean): void;
  unmount(): void;
  flush(): Promise<void>;
  close(): Promise<void>;
}

async function setupRelicHarness(raw: unknown) {
  vi.resetModules();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  class HtmlIFrameElement {}
  vi.stubGlobal('window', {
    event: undefined,
    HTMLIFrameElement: HtmlIFrameElement,
    location: { href: 'http://127.0.0.1/', origin: 'http://127.0.0.1' },
  });

  class FakePerformanceObserver {
    static instances: FakePerformanceObserver[] = [];
    disconnected = false;
    private queued: PerformanceEntry[] = [];

    constructor(private readonly callback: PerformanceObserverCallback) {
      FakePerformanceObserver.instances.push(this);
    }

    observe(): void {}
    disconnect(): void {
      this.disconnected = true;
    }
    takeRecords(): PerformanceEntryList {
      const entries = this.queued;
      this.queued = [];
      return entries;
    }
    emit(entries: PerformanceEntry[]): void {
      this.callback({ getEntries: () => entries } as PerformanceObserverEntryList, this as unknown as PerformanceObserver);
    }
  }
  vi.stubGlobal('PerformanceObserver', FakePerformanceObserver);

  const control: ModuleControl = { raw, moduleUrl: null, rawReads: 0 };
  vi.doMock('../../src/data/relicIncome', () => ({
    get RELIC_INCOME_RAW() {
      control.rawReads += 1;
      return control.raw;
    },
    get RELIC_INCOME_MODULE_URL() {
      return control.moduleUrl;
    },
  }));

  const [react, dom, hook] = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../../src/features/production/useRelicIncomeData') as Promise<HookModule>,
  ]);
  const { act, createElement, StrictMode } = react;
  const closers: Array<() => Promise<void>> = [];

  async function flush(): Promise<void> {
    await act(async () => {});
  }

  async function mount(active: boolean, observe?: ObserveRelic): Promise<MountedHook> {
    const documentNode = new FakeDocumentNode();
    const container = documentNode.createElement('div');
    documentNode.body.appendChild(container);
    const root = dom.createRoot(container as unknown as Element);
    let latest: RelicIncomeLoadState | null = null;
    const statusSequence: RelicIncomeStatus[] = [];
    let open = true;

    const Probe = (props: { active: boolean }) => {
      const relic = hook.useRelicIncomeData(props.active);
      latest = relic;
      if (statusSequence[statusSequence.length - 1] !== relic.status) statusSequence.push(relic.status);
      observe?.(relic);
      return null;
    };
    const render = (nextActive: boolean) => {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(Probe, { active: nextActive })));
      });
    };
    render(active);
    const mounted: MountedHook = {
      get result() {
        if (!latest) throw new Error('hook probe has not rendered');
        return latest;
      },
      get statuses() {
        return statusSequence;
      },
      rerender: render,
      unmount() {
        if (!open) return;
        open = false;
        act(() => root.unmount());
      },
      flush,
      async close() {
        if (open) this.unmount();
        await flush();
      },
    };
    closers.push(() => mounted.close());
    return mounted;
  }

  return {
    control,
    observers: FakePerformanceObserver.instances,
    mount,
    flush,
    actSync(callback: () => void) {
      act(callback);
    },
    async closeAll() {
      for (const close of closers.splice(0)) await close();
    },
  };
}

type RelicHarness = Awaited<ReturnType<typeof setupRelicHarness>>;
const harnesses: RelicHarness[] = [];

async function startHarness(raw: unknown = validRelicRaw): Promise<RelicHarness> {
  const harness = await setupRelicHarness(raw);
  harnesses.push(harness);
  return harness;
}

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.closeAll();
  vi.doUnmock('../../src/data/relicIncome');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

function pushObserved<T>(items: T[], item: T): void {
  if (items[items.length - 1] !== item) items.push(item);
}

function expectStatusSubsequence(statuses: readonly RelicIncomeStatus[], expected: readonly RelicIncomeStatus[]) {
  let position = -1;
  for (const status of expected) {
    const found = statuses.findIndex((item, index) => index > position && item === status);
    expect(found, `状态顺序缺少 ${status}；实际 ${statuses.join('>')}`).toBeGreaterThan(position);
    position = found;
  }
}

describe('useRelicIncomeData React StrictMode 生命周期', () => {
  it('直启方案在首次 cleanup 与二次执行后仍把已返回数据入账，且保持单请求时序', async () => {
    const rig = await startHarness();
    const view = await rig.mount(true);
    expect(view.result.status).toBe('loading');

    await view.flush();

    expect(view.result.status).toBe('ready');
    expect(view.result.data).toBe(validRelicRaw);
    expect(rig.control.rawReads).toBe(1);
    expectStatusSubsequence(view.statuses, ['idle', 'loading', 'ready']);
    expect(view.result.error).toBe(false);
    expect(rig.observers.length).toBe(1);
    expect(rig.observers[0]!.disconnected).toBe(false);
    const result = calculateProduction(ctx, burgundianPlan('4'), { relicData: view.result.data });
    expect(result.total).toBe(21);
    expect(result.supply?.resources.find((resource) => resource.key === 'Food')).toMatchObject({ netGap: 280, rounded: 10 });
    expect(result.supply?.resources.find((resource) => resource.key === 'Gold')).toMatchObject({ netGap: 180, rounded: 11 });
  });

  it('resource timing 满 250 条且无圣物条目时，坏数据失败、重试与恢复仍按序完成', async () => {
    const filler = Array.from({ length: 250 }, (_, index) => ({ name: `http://127.0.0.1/assets/filler-${index}.js` }) as PerformanceEntry);
    vi.spyOn(performance, 'getEntriesByType').mockImplementation((type: string) => (type === 'resource' ? filler : []) as PerformanceEntryList);
    const rig = await startHarness(invalidRelicRaw);
    const view = await rig.mount(true);
    await view.flush();

    expect(view.result.status).toBe('error');
    expect(view.result.error).toBe(true);
    expectStatusSubsequence(view.statuses, ['idle', 'loading', 'error']);

    rig.control.raw = validRelicRaw;
    view.rerender(true);
    rig.actSync(() => view.result.retry());
    await view.flush();

    expect(view.result.status).toBe('ready');
    expect(view.result.data).toBe(validRelicRaw);
    expect(rig.control.rawReads).toBe(2);
    expectStatusSubsequence(view.statuses, ['idle', 'loading', 'error', 'retrying', 'ready']);
    expect(rig.observers.length).toBeGreaterThan(0);
    expect(rig.observers[0]!.disconnected).toBe(false);
  });

  it('首载与重试放行前改成 2 件时首个净账就是 26 人，改回 4 件后为 21 人', async () => {
    const rig = await startHarness();
    let relics = '4';
    const totals: Array<number | 'blocked'> = [];
    const view = await rig.mount(true, (relic) => pushObserved(totals, totalFor(relic, burgundianPlan(relics))));

    relics = '2';
    view.rerender(true);
    await view.flush();

    expect(view.result.status).toBe('ready');
    expect(totals.filter((item) => item !== 'blocked')).toEqual([26]);
    expect(totals).not.toContain(21);

    relics = '4';
    view.rerender(true);
    expect(totals[totals.length - 1]).toBe(21);
  });

  it('在途清零或关闭供给后以 30 人为准；仅收起再展开不取消也不重复首载', async () => {
    for (const mode of ['zero', 'disabled'] as const) {
      const rig = await startHarness();
      let relics = '4';
      let enabled = true;
      const totals: Array<number | 'blocked'> = [];
      const view = await rig.mount(true, (relic) => pushObserved(totals, totalFor(relic, burgundianPlan(relics, enabled))));

      if (mode === 'zero') relics = '0';
      else enabled = false;
      view.rerender(true);
      await view.flush();

      expect(view.result.status, mode).toBe('ready');
      expect(
        totals.filter((item) => item !== 'blocked'),
        mode,
      ).toEqual([30]);
      expect(totals, mode).not.toContain(21);
      await rig.closeAll();
    }

    const rig = await startHarness();
    const view = await rig.mount(true);
    view.rerender(false);
    view.rerender(true);
    await view.flush();
    expect(view.result.status).toBe('ready');
    expect(rig.control.rawReads).toBe(1);
  });

  it.each(['success', 'failure'] as const)('真实卸载后迟到%s不复活旧实例，再开方案可加载或重试', async (outcome) => {
    const rig = await startHarness(outcome === 'success' ? validRelicRaw : invalidRelicRaw);
    const first = await rig.mount(true);
    first.unmount();
    const second = await rig.mount(false);
    await second.flush();

    expect(first.result.status).toBe('loading');
    expect(second.result.status).toBe('idle');
    expect(rig.control.rawReads).toBe(1);

    second.rerender(true);
    await second.flush();

    if (outcome === 'success') {
      expect(second.result.status).toBe('ready');
      expect(second.result.data).toBe(validRelicRaw);
      return;
    }

    expect(second.result.status).toBe('error');
    rig.control.raw = validRelicRaw;
    rig.actSync(() => second.result.retry());
    await second.flush();
    expect(second.result.status).toBe('ready');
    expect(second.result.data).toBe(validRelicRaw);
    expectStatusSubsequence(second.statuses, ['idle', 'loading', 'error', 'retrying', 'ready']);
  });

  it('未展开且未启用冷开零读取；共用阵容持续供给样本仍验算 69 人', async () => {
    const rig = await startHarness();
    const view = await rig.mount(false);
    await view.flush();

    expect(view.result.status).toBe('idle');
    expect(rig.control.rawReads).toBe(0);
    expect(rig.observers.length).toBe(0);

    view.rerender(true);
    await view.flush();
    expect(view.result.status).toBe('ready');
    expect(rig.control.rawReads).toBe(1);

    const ledger: ArmyCostConfig = {
      ...emptyArmyCost('Goths', '4'),
      rows: [
        { unit: 761, qty: '1' },
        { unit: 359, qty: '1' },
        { unit: 36, qty: '1' },
      ],
    };
    const settings = {
      ...emptyArmySupply(ledger),
      stance: 'plan' as const,
      planned: [16, 47],
      rows: [
        { building: 12, count: '2', confirmed: true },
        { building: 12, count: '3', confirmed: true },
        { building: 49, count: '1', confirmed: true },
      ],
      supply: {
        ...DEFAULT_PRODUCTION_SUPPLY,
        enabled: true,
        relics: '4',
      },
    };
    const projected = projectArmySupply(ctx, ledger, settings).config;
    expect(projected).not.toBeNull();
    expect(calculateProduction(ctx, projected!, { relicData: view.result.data }).total).toBe(69);
  });
});
