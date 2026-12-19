/** 单位与建筑「各文明满科技对照」共享纯领域工具（向后兼容薄委托层）。 */
export { finiteOr, fmtTrim } from './shared/formatNumbers';
export {
  cmpNum,
  computeChampions as computeCivRankSummary,
  computeRankAgeBounds,
  extractCommonRankTags,
  filterRankRows as filterCivRankRows,
  formatCivList,
  isRankBestCell as isCivRankBestCell,
  matchesCivQuery,
  RANK_EPS,
  sortRankRows as sortCivRankRows,
  splitMechTagSegments,
  type MechTagSegment,
  type RankChampionItem as CivRankChampionItem,
  type RankColMetaBase as CivRankColMetaBase,
  type RankFilterResult as CivRankFilterResult,
  type SortDir,
} from './shared/rankViewHelpers';
