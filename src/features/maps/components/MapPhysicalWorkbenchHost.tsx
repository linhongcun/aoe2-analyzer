/**
 * 地图物理工作台与 1v1 竞技场 5 类实算战术推演卡统一懒加载壳（Issue 1868 / Issue 1952）。
 * 保持 Maps.tsx 主包零增量；双重守卫仅在 1v1 封闭竞技场挂载战术卡，2v2–4v4 与后续开放图零挂载。
 */
import type { MapPhysicalWorkbenchProps } from '../mapWorkbenchContract';
import MapPhysicalWorkbench from './MapPhysicalWorkbench';
import { MapArenaTacticsPanel } from './MapArenaTacticsPanel';

export default function MapPhysicalWorkbenchHost(props: MapPhysicalWorkbenchProps) {
  const allowArenaTactics = props.mapId === 'arena' && props.model.matchSize === '1v1' && props.model.topology.enclosedKind !== 'open';

  return (
    <MapPhysicalWorkbench
      {...props}
      renderAfterLedgers={
        allowArenaTactics
          ? (ctx) =>
              ctx.mapId === 'arena' && ctx.state.size === '1v1' && ctx.model.topology.enclosedKind !== 'open' ? <MapArenaTacticsPanel ctx={ctx} /> : null
          : undefined
      }
    />
  );
}
