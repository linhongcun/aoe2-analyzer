import { encodeStatsSearch, type LadderIdentity, type StatsView } from '../../domain/ladderQuery';

/** 分享当前已支持的切片/视图，保留实际托管子路径。排序与低样本开关仍是页内状态。 */
export function ladderShareUrl(base: string, state: LadderIdentity, view: StatsView = 'table'): string {
  const url = new URL(base);
  url.hash = '/ladder' + encodeStatsSearch(state, view);
  return url.href;
}
