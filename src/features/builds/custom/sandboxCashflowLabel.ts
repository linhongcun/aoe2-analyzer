/**
 * 沙盘现金流标签与核账副句本地化：
 * 实体 ID 本地化、营地/骡车五类动作标签与胶囊短标、多用途投放建筑工种后缀，以及付费流水/零费前移守卫。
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
const RES4_LIST = ['food', 'wood', 'gold', 'stone'] as const;
const SPEND_EPS = 1e-9;

export interface FormatCashflowLabelOptions {
  readonly stripSingleCount?: boolean;
  readonly includeCampTask?: boolean;
  readonly omitBuildingName?: boolean;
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
    let m: RegExpExecArray | null;
    if ((m = RE_BUILDING.exec(labelZh))) { const zh = core.buildingById[Number(m[1])]?.zh; if (zh) out = `${zh}${m[2] ?? ''}`; }
    else if ((m = RE_UNIT.exec(labelZh))) { const zh = core.unitById[Number(m[1])]?.zh; if (zh) out = `${zh}${m[2] ?? ''}`; }
    else if ((m = RE_TECH.exec(labelZh))) { const zh = core.techById[Number(m[1])]?.zh; if (zh) out = zh; }
    else if ((m = RE_UPGRADE.exec(labelZh))) { const zh = core.unitById[Number(m[1])]?.zh; if (zh) out = `升级${zh}`; }
  }
  return opts?.stripSingleCount ? out.replace(RE_SINGLE_COUNT, '') : out;
}

const CAMP_PREFIX: Partial<Record<string, string>> = {
  auto_wood_refresh: '刷新贴林',
  auto_farm_anchor: '补农田交存点',
  auto_camp: '自动增营',
  step: '规划建营',
};

/** 是否为付费营地或农田交存点动作（严格排除 mule_relocate 与 secondary_camp）。 */
export function isCampBuildCashflow(ev: Pick<CashflowLabelEventLike, 'kind' | 'campSource'>): boolean {
  if (ev.kind === 'mule_relocate' || ev.campSource === 'mule_relocate' || ev.campSource === 'secondary_camp') return false;
  return Boolean((ev.kind && CAMP_PREFIX[ev.kind]) || (ev.campSource && CAMP_PREFIX[ev.campSource]));
}

export function formatCashflowEventLabel(ev: CashflowLabelEventLike, core?: Core, opts?: FormatCashflowLabelOptions): string {
  if (ev.kind === 'mule_relocate' || ev.campSource === 'mule_relocate') return opts?.forCapsule ? '骡车前移 · 0 木 · 停工' : '伐木骡车贴林前移';
  if (ev.campSource === 'secondary_camp') return formatCashflowLabel(ev.labelZh, core, opts);
  const prefix = (ev.kind && CAMP_PREFIX[ev.kind]) || (ev.campSource && CAMP_PREFIX[ev.campSource]) || null;
  if (!prefix) return formatCashflowLabel(ev.labelZh, core, opts);
  if (opts?.omitBuildingName) return prefix;
  const rawLocalized = formatCashflowLabel(ev.labelZh, core, { stripSingleCount: true });
  const countSuffix = /\s*×(\d+)$/.exec(rawLocalized);
  const baseName = (ev.entityId !== undefined ? core?.buildingById[ev.entityId]?.zh : undefined) ?? (countSuffix ? rawLocalized.slice(0, countSuffix.index) : rawLocalized);
  const multiCount = !opts?.stripSingleCount && countSuffix && Number(countSuffix[1]) > 1 ? countSuffix[0] : '';
  const showPurpose = opts?.includeCampTask !== false && ev.entityId !== undefined && isMultiTaskCampBuilding(ev.entityId) && ev.campTask != null;
  return `${prefix} · ${baseName}${showPurpose ? `（${CAMP_ASSIGNMENT_LABEL_ZH[ev.campTask!]}）` : ''}${multiCount}`;
}

export function formatExtensionBuildingLabel(
  source: 'auto_camp' | 'auto_wood_refresh' | 'auto_farm_anchor',
  buildingId: number, campTask: CampAssignmentTask | null | undefined, core?: Core, includeCampTask = true,
): string {
  return formatCashflowEventLabel({ labelZh: `建筑 ${buildingId}`, kind: source, entityId: buildingId, campSource: source, campTask: campTask ?? null }, core, { stripSingleCount: true, includeCampTask });
}

export const formatAutoCampBuildingLabel = (buildingId: number, campTask: CampAssignmentTask | null | undefined, core?: Core, includeCampTask = true) =>
  formatExtensionBuildingLabel('auto_camp', buildingId, campTask, core, includeCampTask);

/** 逐笔核账事件说明副句。 */
export function formatCashflowEventSubnote(ev: Pick<SimCashflowEvent, 'kind' | 'relocateDowntimeSec' | 'retiresSettlement'>): string | null {
  if (ev.kind === 'mule_relocate') return `本区伐木暂停 ${formatDowntimeSec(ev.relocateDowntimeSec ?? 5)} 秒，不计支出。`;
  if (ev.kind === 'auto_wood_refresh') return ev.retiresSettlement ? '原聚落退出伐木分流，农田首圈不变。' : '完工后只重置这片林区，分流点不增加。';
  if (ev.kind === 'auto_farm_anchor') return '完工后首圈多 8 块，二圈多 12 块。';
  return null;
}

export interface AutoCampPaymentResolution {
  readonly costs: readonly { readonly res: 'food' | 'wood' | 'gold' | 'stone'; readonly amount: number }[];
  readonly missingRecord: boolean;
}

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
    for (const r of RES4_LIST) if (ev.delta[r] < -SPEND_EPS) costsMap[r] = (costsMap[r] ?? 0) + -ev.delta[r];
  }
  const costs = RES4_LIST.filter((r) => (costsMap[r] ?? 0) > SPEND_EPS).map((r) => ({ res: r, amount: costsMap[r]! }));
  const missingRecord = !ledgerComplete || record.paidAt === null || !Number.isFinite(record.paidAt) || !(seqs.length > 0 && matched === seqs.length && costs.length > 0);
  return { costs: missingRecord ? [] : costs, missingRecord };
}

export interface MuleRelocateMarkerResolution {
  readonly missingRecord: boolean;
  readonly downtimeSec: number;
}

export function resolveMuleRelocateMarker(
  record: { readonly startedAt: number; readonly downtimeSec: number; readonly cashflowSeq: number; readonly campId?: number; readonly zoneIndex?: number },
  cfBySeq: ReadonlyMap<number, { readonly kind: SimCashflowEventKind; readonly atSec?: number; readonly campId?: number; readonly zoneIndex?: number; readonly delta?: Readonly<Stock>; readonly relocateDowntimeSec?: number }>,
  ledgerComplete: boolean,
): MuleRelocateMarkerResolution {
  const ev = cfBySeq.get(record.cashflowSeq);
  const timeMatches = ev?.atSec === undefined || (Number.isFinite(ev.atSec) && Math.abs(ev.atSec - record.startedAt) <= 1e-6);
  const zoneMatches = ev?.zoneIndex === undefined || record.zoneIndex === undefined || ev.zoneIndex === record.zoneIndex;
  const campMatches = ev?.campId === undefined || record.campId === undefined || ev.campId === record.campId;
  const zeroDelta = ev?.delta === undefined || RES4_LIST.every((r) => Number.isFinite(ev.delta![r]) && Math.abs(ev.delta![r]) <= SPEND_EPS);
  const missingRecord = !ledgerComplete || !Number.isFinite(record.startedAt) || !(ev && ev.kind === 'mule_relocate' && timeMatches && zoneMatches && campMatches && zeroDelta);
  return { missingRecord, downtimeSec: !missingRecord && ev?.relocateDowntimeSec !== undefined ? ev.relocateDowntimeSec : record.downtimeSec };
}
