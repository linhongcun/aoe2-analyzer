/** 地图百科入口协调器：按 URL 是否含 map 参数分流至目录分级视图或单图完整详情视图。 */
import { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MAP_CATALOG as catalog } from '../../data/mapCatalog';
import { MapCatalogView } from './components/MapCatalogView';
import { MapDetailView } from './components/MapDetailView';
import { resolveMapDetailTarget } from './mapAnalysisParams';
import { cleanOuterStaticSearchForMaps } from './mapCatalogParams';
import './maps.css';
import './maps-detail.css';

const KNOWN_IDS = catalog.maps.map((map) => map.id);
const TOTAL_MAP_COUNT = catalog.maps.length;

export default function Maps() {
  const [params] = useSearchParams();
  const target = useMemo(() => resolveMapDetailTarget(params, KNOWN_IDS), [params]);

  if (typeof window !== 'undefined') {
    cleanOuterStaticSearchForMaps();
  }

  useEffect(() => {
    cleanOuterStaticSearchForMaps();
  }, [params]);

  if (target.kind === 'catalog' && TOTAL_MAP_COUNT >= 0) {
    return <MapCatalogView />;
  }

  return <MapDetailView target={target.kind === 'catalog' ? { kind: 'error', reason: 'missing', rawMap: '' } : target} />;
}
