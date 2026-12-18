/**
 * 沙盘资源库存近 1 分钟 / 开局至今支出用途汇总纯辅助（issue 2387）：
 * 1. 跨资源严格按 SpendPurposeBreakdown.groupKey 合并，杜绝同建筑族多用途/多来源碰撞；
 * 2. 窗口内有建营支出时按 maxSeq 将最近一项建营优先置顶留位，其余项保原序，无建营不改序；
 * 3. 分组排序完成后再生成 1 级（省用途括号）与 2 级（省建筑名保来源与金额）缩写及完整无障碍名。
 */
import type { Core } from '../../data';
import type { Res } from '../../domain/buildSim';
import {
  buildSpendPurposeGroupKey,
  type RollingResourceLedger,
  type SpendPurposeBreakdown,
} from '../../domain/sandboxRollingLedger';
import { formatCashflowEventLabel, isCampBuildCashflow } from './custom/sandboxCashflowLabel';

const RES_META: readonly { readonly key: Res; readonly short: string }[] = [
  { key: 'food', short: '食' },
  { key: 'wood', short: '木' },
  { key: 'gold', short: '金' },
  { key: 'stone', short: '石' },
];

const fmtInt = (n: number) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—');

export interface SandboxSpendSummaryEntry {
  readonly groupKey: string;
  readonly isCamp: boolean;
  readonly maxSeq: number;
  readonly fullLabel: string;
  readonly level1Label: string;
  readonly level2Label: string;
  readonly parts: Readonly<Partial<Record<Res, number>>>;
  readonly amountsText: string;
  readonly ariaLabel: string;
}

function keyForBreakdown(item: SpendPurposeBreakdown): string {
  if (item.groupKey) return item.groupKey;
  if (item.kind !== undefined) {
    return buildSpendPurposeGroupKey({
      kind: item.kind,
      labelZh: item.labelZh,
      ...(item.entityId !== undefined ? { entityId: item.entityId } : {}),
      ...(item.campSource !== undefined ? { campSource: item.campSource } : {}),
      ...(item.campTask !== undefined ? { campTask: item.campTask } : {}),
    });
  }
  return item.labelZh;
}

export function buildSpendSummaryEntries(
  ledgers: Readonly<Record<Res, RollingResourceLedger>>,
  core?: Core,
): SandboxSpendSummaryEntry[] {
  const rows = new Map<
    string,
    {
      groupKey: string;
      sample: SpendPurposeBreakdown;
      parts: Partial<Record<Res, number>>;
      maxSeq: number;
    }
  >();

  for (const meta of RES_META) {
    for (const item of ledgers[meta.key].spendByPurpose) {
      if (item.kind === 'mule_relocate' || item.campSource === 'mule_relocate') continue;
      const groupKey = keyForBreakdown(item);
      let row = rows.get(groupKey);
      if (!row) {
        row = { groupKey, sample: item, parts: {}, maxSeq: item.maxSeq ?? 0 };
        rows.set(groupKey, row);
      }
      row.parts[meta.key] = (row.parts[meta.key] ?? 0) + item.amount;
      if ((item.maxSeq ?? 0) > row.maxSeq) row.maxSeq = item.maxSeq ?? 0;
    }
  }

  const entries: SandboxSpendSummaryEntry[] = [...rows.values()].map(({ groupKey, sample, parts, maxSeq }) => {
    const isCamp = isCampBuildCashflow(sample);
    const fullLabel = formatCashflowEventLabel(sample, core, { stripSingleCount: true, includeCampTask: true });
    const level1Label = formatCashflowEventLabel(sample, core, { stripSingleCount: true, includeCampTask: false });
    const level2Label = isCamp
      ? formatCashflowEventLabel(sample, core, { stripSingleCount: true, omitBuildingName: true })
      : level1Label;
    const amountsText = RES_META.filter((m) => parts[m.key] !== undefined)
      .map((m) => `${m.short} ${fmtInt(parts[m.key] ?? 0)}`)
      .join(' · ');
    return {
      groupKey,
      isCamp,
      maxSeq,
      fullLabel,
      level1Label,
      level2Label,
      parts,
      amountsText,
      ariaLabel: `${fullLabel} ${amountsText}`,
    };
  });

  // 有建营时先给最近一项建营留位（maxSeq 最大者置顶），其余项保持原有顺序；未发生建营不改序
  let latestCampIdx = -1;
  let latestCampSeq = -1;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (!e.isCamp) continue;
    if (latestCampIdx < 0 || e.maxSeq > latestCampSeq) {
      latestCampIdx = i;
      latestCampSeq = e.maxSeq;
    }
  }
  if (latestCampIdx > 0) {
    const [picked] = entries.splice(latestCampIdx, 1);
    entries.unshift(picked!);
  }

  return entries;
}
