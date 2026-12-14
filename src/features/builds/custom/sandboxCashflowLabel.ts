/**
 * 沙盘现金流标签本地化：
 * 仅将求解器发出的原始实体 ID 占位标签（建筑/单位/科技/升级 + ID）翻译为中文名，
 * 完整透传已有中文语义标签（如自动续田、自动补房 ×1、市场买卖手数、次金采矿营地等）。
 */
import type { Core } from '../../../data';

const RE_BUILDING = /^建筑\s+(\d+)(\s*×\d+)?$/;
const RE_UNIT = /^单位\s+(\d+)(\s*×\d+)?$/;
const RE_TECH = /^科技\s+(\d+)$/;
const RE_UPGRADE = /^升级\s+(\d+)$/;
const RE_SINGLE_COUNT = /\s*×1$/;

export interface FormatCashflowLabelOptions {
  /** 为真时剥离尾部 `×1`，避免聚合计数（如 `×2`/`×3`）拼出重复乘数。 */
  readonly stripSingleCount?: boolean;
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
