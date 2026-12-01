import type { Civ } from '../../../domain/types';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface RegionCamera {
  lat: number;
  lng: number;
  altitude: number;
}

export interface GeoRegion {
  id: string;
  zh: string;
  camera: RegionCamera;
}

export interface CivGeoEntry {
  lat: number;
  lng: number;
  landmark: string;
  region: string;
  era: string;
  note: string;
}

export interface CivGeographyData {
  schemaVersion: number;
  checkedOn: string;
  regions: readonly GeoRegion[];
  civs: Readonly<Record<string, CivGeoEntry>>;
}

export interface CameraPose {
  lat: number;
  lng: number;
  altitude: number;
}

export interface GlobeCivItem {
  civ: Civ;
  geo: CivGeoEntry;
  unitVec: Vec3;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  ndcZ: number;
  dot: number;
}

export interface StageMetrics {
  width: number;
  height: number;
  padX?: number;
  padTop?: number;
  padBottom?: number;
}

export interface SinglePinLayout {
  kind: 'pin';
  id: string;
  en: string;
  anchorX: number;
  anchorY: number;
  x: number;
  y: number;
  matched: boolean;
  selected: boolean;
  leader: boolean;
}

export interface ClusterPinLayout {
  kind: 'cluster';
  id: string;
  representativeEn: string;
  members: readonly string[];
  matchedCount: number;
  totalCount: number;
  x: number;
  y: number;
  lat: number;
  lng: number;
}

export type GlobeMarkerLayout = SinglePinLayout | ClusterPinLayout;

export interface GlobeTextureUrls {
  day: string;
  dayHighRes: string;
  bump: string;
  specular: string;
  clouds: string;
}

export interface GlobeSceneCallbacks {
  onFrame: (
    pose: CameraPose,
    project: (point: Vec3) => ProjectedPoint,
    stage: { width: number; height: number },
    motion: { interacting: boolean; flying: boolean },
  ) => void;
  onUserInteract: () => void;
  onContextLost: () => void;
  onReady: () => void;
  onError: () => void;
}

export interface GlobeSceneHandle {
  flyTo: (target: CameraPose, opts?: { instant?: boolean; durationMs?: number }) => void;
  zoomBy: (deltaAltitude: number) => void;
  setAutoRotate: (enabled: boolean) => void;
  setHoverPaused: (paused: boolean) => void;
  setReducedMotion: (reduced: boolean) => void;
  isInteracting: () => boolean;
  getPose: () => CameraPose;
  dispose: () => void;
}
