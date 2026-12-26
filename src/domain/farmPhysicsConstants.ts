/** 首圈标准 3x3 农田实战有效效率物理常量（零依赖，供 buildSimPhysics / buildSimMechanisms 共享，issue 2624）。 */
export const FARM_PHYSICS = {
  /** 3x3 农田内单单位食物对应的平均田内挪步/翻地换位距离（tiles / food），按 1/speed 缩放，全文明含高棉适用 */
  inPlotWalkTilesPerFood: 0.25,
  /** 3x3 农田采点相对边缘交仓口的几何偏置（tiles），与 nearTiles 共同按 1/(carry*speed) 缩放，高棉免回仓时为 0 */
  edgeOffsetTiles: 1.0,
  /** 固定 DE 188329 .dat 农田建筑（unit 50 / 1187）基础供给上限（food/s） */
  baseSupplyCap: 0.4,
} as const;
