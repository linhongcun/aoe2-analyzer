/**
 * 沙盘与时间线按地形分支的地图假设文案（Issue 1958）。
 * 保持 BuildTimelineView.tsx 低于 500 行，区分开放图与封闭图主矿口径且守卫竞技场零回归。
 */
import { BUILD_MAP_TIER_LABELS, mapNominalMineCaps } from '../../domain/buildMapEnv';
import type { DistanceTier, MapPhysicalModel } from '../../domain/mapModelTypes';

export function formatTimelineMapAssumptions(model: MapPhysicalModel, tier: DistanceTier): readonly string[] {
  const tierZh = BUILD_MAP_TIER_LABELS[tier];
  const caps = mapNominalMineCaps(model);
  const goldStr = (caps?.gold ?? 0).toLocaleString('en-US');
  const stoneStr = (caps?.stone ?? 0).toLocaleString('en-US');
  const scriptBase = model.rmsAnchor.scriptFile.split('/').pop() ?? `${model.en}.rms`;

  if (model.topology.enclosedKind === 'open') {
    return [
      `${model.name} 1v1（${tierZh}档位）：开放地形无预置围墙，主矿与主林均暴露须主动布防，资源点直线下界已由地图模型单次注入（不重复扣行军）。`,
      `主矿名义容量取自 ${scriptBase} 开放图主矿估算（${goldStr} 金 / ${stoneStr} 石），超主矿后须转采本侧副/三金或副石。`,
    ];
  }
  return [
    `${model.name} 1v1（${tierZh}档位）：墙内封闭免早期木栅栏围家，金/石站点距离已由地图模型单次注入（不重复扣行军）。`,
    `墙内名义安全矿量取自 ${scriptBase} 簇大小估算（${goldStr} 金 / ${stoneStr} 石），未计极端随机种子矿点刷到墙外或被树阻挡。`,
  ];
}
