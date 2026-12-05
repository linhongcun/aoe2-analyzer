/**
 * 1v1 地图物理工作台与竞技场 5 类实算战术推演卡统一懒加载壳（issue 1868）。
 * 保持 Maps.tsx 主包零增量，仅在已建模地图按需加载时引入 MapArenaTacticsPanel。
 */
import type { MapPhysicalWorkbenchProps } from '../mapWorkbenchContract';
import MapPhysicalWorkbench from './MapPhysicalWorkbench';
import { MapArenaTacticsPanel } from './MapArenaTacticsPanel';

export default function MapPhysicalWorkbenchHost(props: MapPhysicalWorkbenchProps) {
  return (
    <MapPhysicalWorkbench
      {...props}
      renderAfterLedgers={props.mapId === 'arena' ? (ctx) => <MapArenaTacticsPanel ctx={ctx} /> : undefined}
    />
  );
}
