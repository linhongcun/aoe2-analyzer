/**
 * 无城（0-TC）黑暗时代成对逆乘子门控、首城完工延迟效果去重结算与同刻收支账本记录器。
 * 纯领域模块：零 React、零 features/、零静态 JSON 依赖。
 */
import type { EffectRow, Res, Stock } from './buildSim';
import type { OpeningLedgerSummary, SimCashflowEvent, SimCashflowEventKind } from './buildSimLedgerTypes';
import type { CampAssignmentTask } from './buildSimWoodline';

const RES_LIST: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const EPS = 1e-9;

const cloneStock = (s: Readonly<Stock>): Stock => ({ food: s.food, wood: s.wood, gold: s.gold, stone: s.stone });
const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });

/** 全部城镇中心单位形态目标（含主形态、施工体及各时代变体，用于规则 I 石料成对逆乘子识别） */
export const TC_FORM_TARGETS: ReadonlySet<string> = new Set([
  'unit:109',
  'unit:618',
  'unit:619',
  'unit:620',
  'unit:621',
  'unit:71',
  'unit:614',
  'unit:615',
  'unit:616',
  'unit:617',
  'unit:141',
  'unit:481',
  'unit:482',
  'unit:483',
  'unit:484',
  'unit:142',
  'unit:611',
  'unit:612',
  'unit:613',
  'unit:597',
]);

/** 城镇中心施工体目标（用于规则 II 建造工期成对逆乘子识别） */
export const TC_CONSTRUCTION_TARGETS: ReadonlySet<string> = new Set(['unit:621', 'unit:617', 'unit:484', 'unit:597']);

export interface ZeroTcAge1Partition {
  readonly immediateRows: readonly EffectRow[];
  readonly deferredRows: readonly EffectRow[];
  readonly deferredPairedEffects: readonly EffectRow['effects'][number][];
  readonly deferredTechIds: readonly number[];
}

/**
 * 将 age === 1 的文明效果行按 tech 307（拥有首座城镇中心）传递闭包切分为立即生效行与延迟至首城完工行，
 * 并以数据驱动方式同步延迟未消费建筑类别/建造速抵消的成对逆乘子（如印加 519/158 与西班牙 tree/159）。
 */
export function partitionAge1RowsForZeroTc(rows: readonly EffectRow[], builderMultiplier: number): ZeroTcAge1Partition {
  const age1Rows = rows.filter((r) => r.age === 1);
  const dep307 = new Set<number>([307]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of age1Rows) {
      if (r.tech !== undefined && !dep307.has(r.tech) && (r.requires ?? []).some((id) => dep307.has(id))) {
        dep307.add(r.tech);
        changed = true;
      }
    }
  }

  const rawImmediate: EffectRow[] = [];
  const deferredRows: EffectRow[] = [];
  const deferredTechIds: number[] = [];

  for (const r of age1Rows) {
    const isDeferred = (r.requires ?? []).some((id) => dep307.has(id)) || (r.tech !== undefined && dep307.has(r.tech));
    if (isDeferred) {
      deferredRows.push(r);
      if (r.tech !== undefined && !deferredTechIds.includes(r.tech)) deferredTechIds.push(r.tech);
    } else {
      rawImmediate.push(r);
    }
  }

  const deferredMulByKey = new Map<string, number[]>();
  for (const r of deferredRows) {
    for (const e of r.effects) {
      if (e.kind === 'attr' && e.op === 'mul' && e.target && e.attr && typeof e.v === 'number') {
        const key = `${e.target}|${e.attr}`;
        const list = deferredMulByKey.get(key) ?? [];
        list.push(e.v);
        deferredMulByKey.set(key, list);
      }
    }
  }

  const hasInverseInDeferred = (target: string, attr: string, v: number): boolean => {
    const candidates = deferredMulByKey.get(`${target}|${attr}`);
    if (!candidates) return false;
    return candidates.some((dv) => Math.abs(v * dv - 1) < 1e-3);
  };

  const deferredPairedEffects: EffectRow['effects'][number][] = [];
  const immediateRows: EffectRow[] = [];

  for (const r of rawImmediate) {
    const hasClass3StoneMul = r.effects.some(
      (e) => e.kind === 'attr' && e.target === 'class:3' && e.attr === 'stoneCost' && e.op === 'mul',
    );
    let strippedAny = false;
    const kept: EffectRow['effects'][number][] = [];

    for (const e of r.effects) {
      let deferEffect = false;
      if (e.kind === 'attr' && e.op === 'mul' && e.target && e.attr && typeof e.v === 'number') {
        // 规则 I：未消费建筑类别石料倍率配对（如印加 519 与 158）
        if (hasClass3StoneMul && e.attr === 'stoneCost' && TC_FORM_TARGETS.has(e.target) && hasInverseInDeferred(e.target, 'stoneCost', e.v)) {
          deferEffect = true;
        }
        // 规则 II：未接入建造速倍率配对（如西班牙 tree 与 159）
        if (
          !deferEffect &&
          Math.abs(builderMultiplier - 1) < 1e-6 &&
          e.attr === 'trainTime' &&
          TC_CONSTRUCTION_TARGETS.has(e.target) &&
          hasInverseInDeferred(e.target, 'trainTime', e.v)
        ) {
          deferEffect = true;
        }
      }
      if (deferEffect) {
        deferredPairedEffects.push(e);
        strippedAny = true;
      } else {
        kept.push(e);
      }
    }

    if (strippedAny) {
      if (kept.length > 0) immediateRows.push({ ...r, effects: kept });
    } else {
      immediateRows.push(r);
    }
  }

  return { immediateRows, deferredRows, deferredPairedEffects, deferredTechIds };
}

/**
 * 首城完工后对延迟行产出的赠资做严格去重：
 * 优先采用 Post-TC 行经 RES_STOCK 写入的 grant，避免与同源 RES_START 叠加翻倍。
 */
export function computeDeduplicatedPostTcGrant(currentStart: Readonly<Stock>, prevStart: Readonly<Stock>, currentGrant: Readonly<Stock>): Stock {
  const out = zeroStock();
  for (const r of RES_LIST) {
    out[r] = currentGrant[r] !== 0 ? currentGrant[r] : Math.max(0, currentStart[r] - prevStart[r]);
  }
  return out;
}

export interface CashflowEventMeta {
  readonly entityKind?: 'unit' | 'building' | 'tech' | 'resource';
  readonly entityId?: number;
  readonly count?: number;
  readonly labelZh: string;
  readonly campSource?: 'step' | 'auto_camp' | 'secondary_camp' | 'auto_wood_refresh' | 'mule_relocate' | 'auto_farm_anchor';
  readonly campTask?: CampAssignmentTask;
  readonly campId?: number;
  readonly zoneIndex?: number;
  readonly relocateDowntimeSec?: number;
  readonly retiresSettlement?: boolean;
}

const SPEND_KINDS = new Set<SimCashflowEventKind>([
  'build_foundation',
  'auto_house',
  'auto_farm',
  'train_start',
  'research_start',
  'age_up_start',
]);

export interface SimCashflowRecorder {
  recordSpend(atSec: number, stepIndex: number | null, kind: SimCashflowEventKind, before: Readonly<Stock>, cost: Readonly<Stock>, meta: CashflowEventMeta): number | null;
  recordGain(atSec: number, stepIndex: number | null, kind: SimCashflowEventKind, before: Readonly<Stock>, gain: Readonly<Stock>, meta: CashflowEventMeta): number | null;
  recordGatherDeposit(atSec: number, res: Res, stockBeforeRes: number, amount: number, stockAfter: Readonly<Stock>, labelZh: string): number | null;
  recordSignedDelta(atSec: number, stepIndex: number | null, kind: SimCashflowEventKind, before: Readonly<Stock>, delta: Readonly<Stock>, meta: CashflowEventMeta): number | null;
  recordMarker(atSec: number, stepIndex: number | null, kind: SimCashflowEventKind, stock: Readonly<Stock>, meta: CashflowEventMeta): number;
  captureZeroSecEnd(stock: Readonly<Stock>, villagers: OpeningLedgerSummary['zeroSecVillagers']): void;
  noteFirstPaidVillagerQueued(atSec: number): void;
  events(): readonly SimCashflowEvent[];
  buildSummary(): OpeningLedgerSummary;
}

const isZeroStock = (s: Readonly<Stock>) => Math.abs(s.food) <= EPS && Math.abs(s.wood) <= EPS && Math.abs(s.gold) <= EPS && Math.abs(s.stone) <= EPS;
const sameStockExact = (a: Readonly<Stock>, b: Readonly<Stock>, bRes: Res, bResVal: number) =>
  Object.is(a.food, bRes === 'food' ? bResVal : b.food) &&
  Object.is(a.wood, bRes === 'wood' ? bResVal : b.wood) &&
  Object.is(a.gold, bRes === 'gold' ? bResVal : b.gold) &&
  Object.is(a.stone, bRes === 'stone' ? bResVal : b.stone);

const DELTA_INTERN_LIMIT_PER_RES = 4096;

export function createCashflowRecorder(preSpendStock: Readonly<Stock>, preSpendPop: { readonly used: number; readonly cap: number }): SimCashflowRecorder {
  const list: SimCashflowEvent[] = [];
  // 轻量非采集事件索引：供 buildSummary 按原谓词提取零秒与延迟首付同刻全量非采集明细，避免扫描海量采集事件
  const nonGatherEvents: SimCashflowEvent[] = [];
  const initStock = cloneStock(preSpendStock);
  const initPop = { used: preSpendPop.used, cap: preSpendPop.cap };
  let seq = 0;
  let zeroSecCaptured = false;
  let zeroSecAfterStock: Stock = cloneStock(preSpendStock);
  let zeroSecVillagers: OpeningLedgerSummary['zeroSecVillagers'] = { food: 0, wood: 0, gold: 0, stone: 0, build: 0, idle: 0 };
  let firstPaidVillagerQueuedAt: number | null = null;
  let prevAfter: Stock = initStock;
  // O(1) 累计首笔合格 SPEND_KINDS 支出前的入账，遇首付立即停止
  let firstPaySeen = false;
  const depositsBeforePay: Stock = zeroStock();
  // 单资源不可变 delta 对象有界复用（调用方仅只读消费 Readonly<Stock>）
  const deltaIntern: Record<Res, Map<number, Readonly<Stock>>> = {
    food: new Map(),
    wood: new Map(),
    gold: new Map(),
    stone: new Map(),
  };

  const internDelta = (res: Res, amount: number): Readonly<Stock> => {
    const map = deltaIntern[res];
    let hit = map.get(amount);
    if (!hit) {
      hit = {
        food: res === 'food' ? amount : 0,
        wood: res === 'wood' ? amount : 0,
        gold: res === 'gold' ? amount : 0,
        stone: res === 'stone' ? amount : 0,
      };
      if (map.size < DELTA_INTERN_LIMIT_PER_RES) map.set(amount, hit);
    }
    return hit;
  };

  const pushEvent = (atSec: number, stepIndex: number | null, kind: SimCashflowEventKind, before: Readonly<Stock>, delta: Readonly<Stock>, meta: CashflowEventMeta): number => {
    seq += 1;
    const after: Stock = {
      food: before.food + delta.food,
      wood: before.wood + delta.wood,
      gold: before.gold + delta.gold,
      stone: before.stone + delta.stone,
    };
    const ev: SimCashflowEvent = {
      atSec,
      seq,
      stepIndex,
      kind,
      ...(meta.entityKind !== undefined ? { entityKind: meta.entityKind } : {}),
      ...(meta.entityId !== undefined ? { entityId: meta.entityId } : {}),
      ...(meta.count !== undefined ? { count: meta.count } : {}),
      before: cloneStock(before),
      delta: cloneStock(delta),
      after,
      labelZh: meta.labelZh,
      ...(meta.campSource !== undefined ? { campSource: meta.campSource } : {}),
      ...(meta.campTask !== undefined ? { campTask: meta.campTask } : {}),
      ...(meta.campId !== undefined ? { campId: meta.campId } : {}),
      ...(meta.zoneIndex !== undefined ? { zoneIndex: meta.zoneIndex } : {}),
      ...(meta.relocateDowntimeSec !== undefined ? { relocateDowntimeSec: meta.relocateDowntimeSec } : {}),
      ...(meta.retiresSettlement !== undefined ? { retiresSettlement: meta.retiresSettlement } : {}),
    };
    list.push(ev);
    prevAfter = after;
    if (kind !== 'gather_deposit') nonGatherEvents.push(ev);
    if (!firstPaySeen) {
      if (atSec > EPS && SPEND_KINDS.has(kind)) {
        firstPaySeen = true;
      } else if (kind === 'gather_deposit' || kind === 'post_tc_grant' || kind === 'age_up_grant' || kind === 'tech_reward') {
        depositsBeforePay.food += ev.delta.food;
        depositsBeforePay.wood += ev.delta.wood;
        depositsBeforePay.gold += ev.delta.gold;
        depositsBeforePay.stone += ev.delta.stone;
      }
    }
    return seq;
  };

  return {
    recordSpend(atSec, stepIndex, kind, before, cost, meta) {
      if (isZeroStock(cost)) return null;
      return pushEvent(
        atSec,
        stepIndex,
        kind,
        before,
        {
          food: cost.food ? -cost.food : 0,
          wood: cost.wood ? -cost.wood : 0,
          gold: cost.gold ? -cost.gold : 0,
          stone: cost.stone ? -cost.stone : 0,
        },
        meta,
      );
    },
    recordGain(atSec, stepIndex, kind, before, gain, meta) {
      if (isZeroStock(gain)) return null;
      return pushEvent(atSec, stepIndex, kind, before, gain, meta);
    },
    recordGatherDeposit(atSec, res, stockBeforeRes, amount, stockAfter, labelZh) {
      if (!(amount > EPS)) return null;
      seq += 1;
      const before = sameStockExact(prevAfter, stockAfter, res, stockBeforeRes)
        ? prevAfter
        : {
            food: res === 'food' ? stockBeforeRes : stockAfter.food,
            wood: res === 'wood' ? stockBeforeRes : stockAfter.wood,
            gold: res === 'gold' ? stockBeforeRes : stockAfter.gold,
            stone: res === 'stone' ? stockBeforeRes : stockAfter.stone,
          };
      // 非入账通道显式加 0，使 -0 + 0 归一化为 +0，与常规 pushEvent 保持 Object.is 逐位一致
      const after: Stock = {
        food: res === 'food' ? before.food + amount : before.food + 0,
        wood: res === 'wood' ? before.wood + amount : before.wood + 0,
        gold: res === 'gold' ? before.gold + amount : before.gold + 0,
        stone: res === 'stone' ? before.stone + amount : before.stone + 0,
      };
      const delta = internDelta(res, amount);
      const ev: SimCashflowEvent = {
        atSec,
        seq,
        stepIndex: null,
        kind: 'gather_deposit',
        entityKind: 'resource',
        before,
        delta,
        after,
        labelZh,
      };
      list.push(ev);
      prevAfter = after;
      if (!firstPaySeen) depositsBeforePay[res] += amount;
      return seq;
    },
    recordSignedDelta(atSec, stepIndex, kind, before, delta, meta) {
      if (isZeroStock(delta)) return null;
      return pushEvent(atSec, stepIndex, kind, before, delta, meta);
    },
    recordMarker(atSec, stepIndex, kind, stock, meta) {
      return pushEvent(atSec, stepIndex, kind, stock, zeroStock(), meta);
    },
    captureZeroSecEnd(stock, villagers) {
      if (zeroSecCaptured) return;
      zeroSecCaptured = true;
      zeroSecAfterStock = cloneStock(stock);
      zeroSecVillagers = { ...villagers };
    },
    noteFirstPaidVillagerQueued(atSec) {
      if (firstPaidVillagerQueuedAt === null) firstPaidVillagerQueuedAt = Math.round(atSec * 10) / 10;
    },
    events: () => list,
    buildSummary(): OpeningLedgerSummary {
      const zeroSecEvents = nonGatherEvents.filter((e) => e.atSec <= EPS);
      let firstDeferredPayment: OpeningLedgerSummary['firstDeferredPayment'] = null;
      if (zeroSecEvents.length === 0) {
        const firstPay = nonGatherEvents.find((e) => e.atSec > EPS && SPEND_KINDS.has(e.kind));
        if (firstPay) {
          const eventsAtPaymentSec = nonGatherEvents.filter((e) => Math.abs(e.atSec - firstPay.atSec) <= EPS);
          const lastAtPay = eventsAtPaymentSec[eventsAtPaymentSec.length - 1] ?? firstPay;
          firstDeferredPayment = {
            atSec: Math.round(firstPay.atSec * 10) / 10,
            depositsBeforePayment: cloneStock(depositsBeforePay),
            eventsAtPaymentSec,
            afterStock: cloneStock(lastAtPay.after),
          };
        }
      }
      return {
        preSpendStock: initStock,
        preSpendPop: initPop,
        zeroSecEvents,
        zeroSecAfterStock,
        zeroSecVillagers,
        firstDeferredPayment,
        firstPaidVillagerQueuedAt,
      };
    },
  };
}
