/**
 * 沙盘现金流标签与核账副句本地化（Issue 2387 / Issue 2388）：
 * 1. 先按图鉴中文名本地化实体占位符（建筑/单位/科技/升级 + ID），杜绝漏出数字 ID；
 * 2. 统一五类动作本地化标签与近 5 秒胶囊短标：规划建营 / 自动增营 / 刷新贴林 / 伐木骡车贴林前移 / 补农田交存点；
 * 3. 多用途投放建筑（采矿场/骡车/聚落）按实际归属附「（伐木）/（采金）/（采石）/（采果）/（农田）」，旧记录缺归属省括号；
 * 4. 统一付费流水引用守卫 resolveAutoCampPayment 与零费前移标记守卫 resolveMuleRelocateMarker，禁止缺记录假跳时。
 */
import type { Core } from '../../../data';
import type { Stock } from '../../../domain/buildSim';
import { isMultiTaskCampBuilding } from '../../../domain/buildSimCampSlots';
import type { SimCashflowEvent, SimCashflowEventKind } from '../../../domain/buildSimLedgerTypes';
import { CAMP_ASSIGNMENT_LABEL_ZH, type CampAssignmentTask } from '../../../domain/buildSimWoodline';

const RE_BUILDING = /^建筑\s+(\d+)(\s*×\d+)?$/;
const RE_UNIT = /^单位\s+(\d+)(\s*×\d+)?$/;
const RE_TECH = /^科技\s+(\d+)$/;
const RE_UPGRADE = /^升级\s+(\d+)$/;
const RE_SINGLE_COUNT = /\s*×1$/;

export interface FormatCashflowLabelOptions {
  /** 为真时剥离尾部 ×1，避免聚合计数拼出重复乘数。 */
  readonly stripSingleCount?: boolean;
  /** 为真（默认）时对多用途营地建筑附实际工种括号；胶囊与摘要 1 级缩写传 false。 */
  readonly includeCampTask?: boolean;
  /** 为真时在摘要 2 级空间不足缩写中省略建筑名，仅保留来源前缀。 */
  readonly omitBuildingName?: boolean;
  /** 为真时输出近 5 秒胶囊短标（如「骡车前移 · 0 木 · 停工」）。 */
  readonly forCapsule?: boolean;
}

export interface CashflowLabelEventLike {
  readonly labelZh: string;
  readonly kind?: SimCashflowEventKind;
  readonly entityId?: number;
  readonly campSource?: SimCashflowEvent['campSource'];
  readonly campTask?: CampAssignmentTask | null;
}

export function formatDowntimeSec(sec: number): string {
  if (!Number.isFinite(sec)) return '5';
  const rounded = Math.round(sec * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '');
}

export function formatCashflowLabel(labelZh: string, core?: Core, opts?: FormatCashflowLabelOptions): string {
  let out = labelZh;
  if (core) {
    const bMatch = RE_BUILDING.exec(labelZh);
    if (bMatch) {
      const zh = core.buildingById[Number(bMatch[1])]?.zh;
      if (zh) out = `${zh}${bMatch[2] ?? ''}`;
    } else {
      const uMatch = RE_UNIT.exec(labelZh);
      if (uMatch) {
        const zh = core.unitById[Number(uMatch[1])]?.zh;
        if (zh) out = `${zh}${uMatch[2] ?? ''}`;
      } else {
        const tMatch = RE_TECH.exec(labelZh);
        if (tMatch) {
          const zh = core.techById[Number(tMatch[1])]?.zh;
          if (zh) out = zh;
        } else {
          const upMatch = RE_UPGRADE.exec(labelZh);
          if (upMatch) {
            const zh = core.unitById[Number(upMatch[1])]?.zh;
            if (zh) out = `升级${zh}`;
          }
        }
      }
    }
  }
  return opts?.stripSingleCount ? out.replace(RE_SINGLE_COUNT, '') : out;
}

/** 是否为付费营地或农田交存点动作（用于支出摘要首槽留位；严格排除 mule_relocate 与 secondary_camp）。 */
export function isCampBuildCashflow(ev: Pick<CashflowLabelEventLike, 'kind' | 'campSource'>): boolean {
  if (ev.kind === 'mule_relocate' || ev.campSource === 'mule_relocate' || ev.campSource === 'secondary_camp') return false;
  return (
    ev.kind === 'auto_camp' ||
    ev.kind === 'auto_wood_refresh' ||
    ev.kind === 'auto_farm_anchor' ||
    ev.campSource === 'step' ||
    ev.campSource === 'auto_camp' ||
    ev.campSource === 'auto_wood_refresh' ||
    ev.campSource === 'auto_farm_anchor'
  );
}

function resolveCampActionPrefix(ev: Pick<CashflowLabelEventLike, 'kind' | 'campSource'>): string | null {
  if (ev.kind === 'auto_wood_refresh' || ev.campSource === 'auto_wood_refresh') return '刷新贴林';
  if (ev.kind === 'auto_farm_anchor' || ev.campSource === 'auto_farm_anchor') return '补农田交存点';
  if (ev.kind === 'auto_camp' || ev.campSource === 'auto_camp') return '自动增营';
  if (ev.campSource === 'step') return '规划建营';
  return null;
}

export function formatCashflowEventLabel(ev: CashflowLabelEventLike, core?: Core, opts?: FormatCashflowLabelOptions): string {
  if (ev.kind === 'mule_relocate' || ev.campSource === 'mule_relocate') {
    return opts?.forCapsule ? '骡车前移 · 0 木 · 停工' : '伐木骡车贴林前移';
  }
  if (ev.campSource === 'secondary_camp') {
    return formatCashflowLabel(ev.labelZh, core, opts);
  }
  const prefix = resolveCampActionPrefix(ev);
  if (prefix) {
    if (opts?.omitBuildingName) return prefix;
    const rawLocalized = formatCashflowLabel(ev.labelZh, core, { stripSingleCount: true });
    const countSuffix = /\s*×(\d+)$/.exec(rawLocalized);
    const localizedById = ev.entityId !== undefined ? core?.buildingById[ev.entityId]?.zh : undefined;
    const baseName = localizedById ?? (countSuffix ? rawLocalized.slice(0, countSuffix.index) : rawLocalized);
    const multiCount = !opts?.stripSingleCount && countSuffix && Number(countSuffix[1]) > 1 ? countSuffix[0] : '';
    const showPurpose =
      opts?.includeCampTask !== false &&
      ev.entityId !== undefined &&
      isMultiTaskCampBuilding(ev.entityId) &&
      ev.campTask !== undefined &&
      ev.campTask !== null;
    const purposeSuffix = showPurpose ? `（${CAMP_ASSIGNMENT_LABEL_ZH[ev.campTask!]}）` : '';
    return `${prefix} · ${baseName}${purposeSuffix}${multiCount}`;
  }
  return formatCashflowLabel(ev.labelZh, core, opts);
}

export function formatExtensionBuildingLabel(
  source: 'auto_camp' | 'auto_wood_refresh' | 'auto_farm_anchor',
  buildingId: number,
  campTask: CampAssignmentTask | null | undefined,
  core?: Core,
  includeCampTask = true,
): string {
  return formatCashflowEventLabel(
    {
      labelZh: `建筑 ${buildingId}`,
      kind: source,
      entityId: buildingId,
      campSource: source,
      campTask: campTask ?? null,
    },
    core,
    { stripSingleCount: true, includeCampTask },
  );
}

export function formatAutoCampBuildingLabel(
  buildingId: number,
  campTask: CampAssignmentTask | null | undefined,
  core?: Core,
  includeCampTask = true,
): string {
  return formatExtensionBuildingLabel('auto_camp', buildingId, campTask, core, includeCampTask);
}

/** 逐笔核账事件说明副句（仅二期三类事件展示，与 UX 逐字规格一致）。 */
export function formatCashflowEventSubnote(
  ev: Pick<SimCashflowEvent, 'kind' | 'relocateDowntimeSec' | 'retiresSettlement'>,
): string | null {
  if (ev.kind === 'mule_relocate') {
    return `本区伐木暂停 ${formatDowntimeSec(ev.relocateDowntimeSec ?? 5)} 秒，不计支出。`;
  }
  if (ev.kind === 'auto_wood_refresh') {
    return ev.retiresSettlement ? '原聚落退出伐木分流，农田首圈不变。' : '完工后只重置这片林区，分流点不增加。';
  }
  if (ev.kind === 'auto_farm_anchor') {
    return '完工后首圈多 8 块，二圈多 12 块。';
  }
  return null;
}

const RES4_LIST: readonly ('food' | 'wood' | 'gold' | 'stone')[] = ['food', 'wood', 'gold', 'stone'];
const SPEND_EPS = 1e-9;

export interface AutoCampPaymentResolution {
  readonly costs: readonly { readonly res: 'food' | 'wood' | 'gold' | 'stone'; readonly amount: number }[];
  readonly missingRecord: boolean;
}

/**
 * 核对单条自动付费建造（auto_camp / auto_wood_refresh / auto_farm_anchor）的实付流水引用：
 * 仅当账本完整、实付时刻合法且全部 cashflowSeqs 均能查到真实扣款记录时，才允许开放核账跳时。
 */
export function resolveAutoCampPayment(
  record: { readonly paidAt: number | null; readonly cashflowSeqs?: readonly number[] },
  cfBySeq: ReadonlyMap<number, { readonly delta: Readonly<Record<'food' | 'wood' | 'gold' | 'stone', number>> }>,
  ledgerComplete: boolean,
): AutoCampPaymentResolution {
  const seqs = record.cashflowSeqs ?? [];
  const costsMap: Partial<Record<'food' | 'wood' | 'gold' | 'stone', number>> = {};
  let matched = 0;
  for (const seq of seqs) {
    const ev = cfBySeq.get(seq);
    if (!ev) continue;
    matched++;
    for (const r of RES4_LIST) {
      if (ev.delta[r] < -SPEND_EPS) costsMap[r] = (costsMap[r] ?? 0) + -ev.delta[r];
    }
  }
  const costs = RES4_LIST.filter((r) => (costsMap[r] ?? 0) > SPEND_EPS).map((r) => ({ res: r, amount: costsMap[r]! }));
  const hasVerifiableSpend = seqs.length > 0 && matched === seqs.length && costs.length > 0;
  const missingRecord = !ledgerComplete || record.paidAt === null || !Number.isFinite(record.paidAt) || !hasVerifiableSpend;
  return { costs: missingRecord ? [] : costs, missingRecord };
}

export interface MuleRelocateMarkerResolution {
  readonly missingRecord: boolean;
  readonly downtimeSec: number;
}

/**
 * 核对单条伐木骡车贴林前移（mule_relocate）零费标记引用：
 * 仅当账本完整、起移时刻合法且 cashflowSeq 命中真实、同刻、同区、同营地且零变动的 mule_relocate 标记事件时，才允许开放核账跳时。
 */
export function resolveMuleRelocateMarker(
  record: {
    readonly startedAt: number;
    readonly downtimeSec: number;
    readonly cashflowSeq: number;
    readonly campId?: number;
    readonly zoneIndex?: number;
  },
  cfBySeq: ReadonlyMap<
    number,
    {
      readonly kind: SimCashflowEventKind;
      readonly atSec?: number;
      readonly campId?: number;
      readonly zoneIndex?: number;
      readonly delta?: Readonly<Stock>;
      readonly relocateDowntimeSec?: number;
    }
  >,
  ledgerComplete: boolean,
): MuleRelocateMarkerResolution {
  const ev = cfBySeq.get(record.cashflowSeq);
  const timeMatches = ev?.atSec === undefined || (Number.isFinite(ev.atSec) && Math.abs(ev.atSec - record.startedAt) <= 1e-6);
  const zoneMatches = ev?.zoneIndex === undefined || record.zoneIndex === undefined || ev.zoneIndex === record.zoneIndex;
  const campMatches = ev?.campId === undefined || record.campId === undefined || ev.campId === record.campId;
  const zeroDelta =
    ev?.delta === undefined || RES4_LIST.every((r) => Number.isFinite(ev.delta![r]) && Math.abs(ev.delta![r]) <= SPEND_EPS);
  const validEv = Boolean(ev && ev.kind === 'mule_relocate' && timeMatches && zoneMatches && campMatches && zeroDelta);
  const missingRecord = !ledgerComplete || !Number.isFinite(record.startedAt) || !validEv;
  const downtimeSec = !missingRecord && ev?.relocateDowntimeSec !== undefined ? ev.relocateDowntimeSec : record.downtimeSec;
  return { missingRecord, downtimeSec };
}
