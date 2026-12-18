/**
 * 稳态分民卡片「模型说明」条目拼装纯辅助（Issue 2388）：
 * - 桌面侧栏与手机「查看摘要」抽屉共用单一真源；
 * - 严格按 steady.farmNoWalk === true（即本局高棉免回仓实际生效，严禁仅判全局 khmerContext）渲染高棉外圈免回仓句；
 * - 合并去重真实 steady.warnings，并在末尾保留「团队加成默认不计。」。
 */
import type { SteadyStateSummary } from '../../../domain/customBuildPlanner';

export const STEADY_MODEL_LEAD_NOTE =
  '生成前按常规分流和各圈农田占比估算，生成后按落地时各工种已完工的营地和农田分布核对分民。增建、刷新、前移和停采时间以推演为准。';

export const KHMER_FARM_NO_WALK_NOTE =
  '高棉农田直接入库，外圈也不用回仓。仍计田内走动、工作率降低 5% 和每块田 0.40 食/秒的供给上限。';

export const TEAM_BONUS_DEFAULT_NOTE = '团队加成默认不计。';

export function buildSteadyModelNotes(steady: SteadyStateSummary, civ?: string): string[] {
  const out: string[] = [STEADY_MODEL_LEAD_NOTE];
  const seen = new Set<string>(out);
  const khmerActive = steady.farmNoWalk === true && (civ === undefined || civ === 'Khmer');
  if (khmerActive && !seen.has(KHMER_FARM_NO_WALK_NOTE)) {
    out.push(KHMER_FARM_NO_WALK_NOTE);
    seen.add(KHMER_FARM_NO_WALK_NOTE);
  }
  for (let i = 0; i < steady.warnings.length; i++) {
    const line = steady.warnings[i]!;
    if (!line || seen.has(line)) continue;
    out.push(line);
    seen.add(line);
  }
  if (!seen.has(TEAM_BONUS_DEFAULT_NOTE)) {
    out.push(TEAM_BONUS_DEFAULT_NOTE);
  }
  return out;
}
