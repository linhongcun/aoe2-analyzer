/** Issue 1685：工具页返回原地图战术卡的上下文条。 */
import { useCallback, useEffect } from 'react';
import { Link, useLocation, useSearchParams, type SetURLSearchParams } from 'react-router-dom';
import type { MapTacticReturnSnapshot } from '../../domain/mapTacticReturn';
import { discardStoredMapTacticReturnSnapshot, getMapTacticReturnSnapshot } from '../utils/mapTacticReturnStorage';
import { Icon } from './Icon';
import './map-tactic-return-bar.css';

function readReturnId(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const id = (state as Record<string, unknown>).mapTacticReturnId;
  return typeof id === 'string' && id ? id : null;
}

export function mapTacticToolState(id: string | undefined) {
  return id ? { mapTacticReturnId: id } : undefined;
}

/** Only callers editing or switching modes within an existing tool visit use this setter. */
export function useMapTacticToolSearchParams(id: string | undefined): ReturnType<typeof useSearchParams> {
  const [params, setParams] = useSearchParams();
  const update = useCallback<SetURLSearchParams>(
    (next, options) => setParams(next, id ? { ...options, state: { ...options?.state, ...mapTacticToolState(id) } } : options),
    [id, setParams],
  );
  return [params, update];
}

export function useMapTacticReturnSnapshot(): MapTacticReturnSnapshot | null {
  const location = useLocation();
  const { pathname } = location;
  const snapshot = getMapTacticReturnSnapshot(readReturnId(location.state));
  const id = snapshot?.id;

  useEffect(() => {
    if (!id) return;
    return () => {
      const nextPath = window.location.hash.slice(1).split(/[?#]/u, 1)[0];
      if (nextPath !== '/maps' && nextPath !== pathname) discardStoredMapTacticReturnSnapshot(id);
    };
  }, [id, pathname]);

  return snapshot;
}

export function MapTacticReturnBar({ snapshot }: { snapshot: MapTacticReturnSnapshot }) {
  const to = `/maps${snapshot.originSearch ? `?${snapshot.originSearch}` : ''}`;
  const title = `返回${snapshot.mapNameZh}原战术卡`;
  return (
    <div className="map-tactic-return-bar" data-testid="map-tactic-return-bar">
      <Link
        className="map-tactic-return-link"
        to={to}
        state={{ mapTacticReturnId: snapshot.id, mapTacticReturnExplicit: true }}
        aria-label={`${title}：${snapshot.originTacticTitle}`}
      >
        <Icon name="arrow-left" />
        <span className="map-tactic-return-main">{title}</span>
        <span className="map-tactic-return-source" aria-hidden="true">
          {snapshot.originTacticTitle}
        </span>
      </Link>
    </div>
  );
}
