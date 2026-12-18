/**
 * 沙盘现金流标签本地化（issue 2387）：
 * 1. 先按图鉴中文名本地化实体占位符（建筑/单位/科技/升级 + ID），杜绝漏出数字 ID；
 * 2. 对规划建营与延展自动增营拼装来源前缀「规划建营 · {建筑}」/「自动增营 · {建筑}」，
 *    多用途投放建筑（采矿场/骡车/聚落）按实际归属附「（伐木）/（采金）/（采石）/（采果）」，旧记录缺归属省括号；
 * 3. 普通建筑、住房、农田与骚扰转次金补营保持原标签，绝不改叫「自动增营」。
 */
import type { Core } from '../../../data';
import {
  CAMP_TASK_LABEL_ZH,
  isMultiTaskCampBuilding,
  type CampResourceTask,
} from '../../../domain/buildSimCampSlots';
import type { SimCashflowEventKind } from '../../../domain/buildSimLedgerTypes';

const RE_BUILDING = /^建筑\s+(\d+)(\s*×\d+)?$/;
const RE_UNIT = /^单位\s+(\d+)(\s*×\d+)?$/;
const RE_TECH = /^科技\s+(\d+)$/;
const RE_UPGRADE = /^升级\s+(\d+)$/;
const RE_SINGLE_COUNT = /\s*×1$/;

export interface FormatCashflowLabelOptions {
  /** 为真时剥离尾部 `×1`，避免聚合计数（如 `×2`/`×3`）拼出重复乘数。 */
  readonly stripSingleCount?: boolean;
  /** 为真（默认）时对多用途营地建筑附实际工种括号；胶囊与摘要 1 级缩写传 false。 */
  readonly includeCampTask?: boolean;
  /** 为真时在摘要 2 级空间不足缩写中省略建筑名，仅保留来源前缀。 */
  readonly omitBuildingName?: boolean;
}

export interface CashflowLabelEventLike {
  readonly labelZh: string;
  readonly kind?: SimCashflowEventKind;
  readonly entityId?: number;
  readonly campSource?: 'step' | 'auto_camp' | 'secondary_camp';
  readonly campTask?: CampResourceTask | null;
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

export function isCampBuildCashflow(ev: Pick<CashflowLabelEventLike, 'kind' | 'campSource'>): boolean {
  return ev.kind === 'auto_camp' || ev.campSource === 'step' || ev.campSource === 'auto_camp';
}

export function formatCashflowEventLabel(ev: CashflowLabelEventLike, core?: Core, opts?: FormatCashflowLabelOptions): string {
  if (ev.campSource === 'secondary_camp') {
    return formatCashflowLabel(ev.labelZh, core, opts);
  }
  if (isCampBuildCashflow(ev)) {
    const prefix = ev.kind === 'auto_camp' || ev.campSource === 'auto_camp' ? '自动增营' : '规划建营';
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
    const purposeSuffix = showPurpose ? `（${CAMP_TASK_LABEL_ZH[ev.campTask!]}）` : '';
    return `${prefix} · ${baseName}${purposeSuffix}${multiCount}`;
  }
  return formatCashflowLabel(ev.labelZh, core, opts);
}

export function formatAutoCampBuildingLabel(
  buildingId: number,
  campTask: CampResourceTask | null | undefined,
  core?: Core,
  includeCampTask = true,
): string {
  return formatCashflowEventLabel(
    {
      labelZh: `建筑 ${buildingId}`,
      kind: 'auto_camp',
      entityId: buildingId,
      campSource: 'auto_camp',
      campTask: campTask ?? null,
    },
    core,
    { stripSingleCount: true, includeCampTask },
  );
}

const RES4_LIST: readonly ('food' | 'wood' | 'gold' | 'stone')[] = ['food', 'wood', 'gold', 'stone'];
const SPEND_EPS = 1e-9;

export interface AutoCampPaymentResolution {
  readonly costs: readonly { readonly res: 'food' | 'wood' | 'gold' | 'stone'; readonly amount: number }[];
  readonly missingRecord: boolean;
}

/**
 * 核对单条自动增营的实付流水引用：仅当账本完整、实付时刻合法且全部 cashflowSeqs 均能查到真实扣款记录时，才允许开放核账跳时。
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
