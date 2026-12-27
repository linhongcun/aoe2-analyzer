/** 类型化只读战略内容入口（仅由懒加载战略模块导入，避免进入主包或非战略路由）。 */
import raw from '../../data/content/map-strategies.json';
import type { MapMatchSize } from '../domain/mapModelTypes';
import type { StrategyAge, StrategyMapId, StrategyTopicSlug } from '../domain/strategyRoute';

export type StrategyEvidenceKind = 'civ-bonus' | 'team-bonus' | 'unit' | 'building' | 'tech' | 'effect';
export type StrategyContentParticipation = 'calculated' | 'reference-only' | 'unverified';
export type StrategyContentColumnKey = 'A' | 'B' | 'C';
export type StrategyContentToolKind = 'maps' | 'sandbox' | 'duel' | 'formations' | 'construction' | 'siege' | 'production' | 'strategy';
export type StrategyCivMode = 'dual' | 'single';

export interface StrategyEvidenceRef {
  readonly kind: StrategyEvidenceKind;
  readonly sourceLabel: string;
  readonly unitIds?: readonly number[];
  readonly buildingIds?: readonly number[];
  readonly techIds?: readonly number[];
  readonly effectIds?: readonly number[];
  readonly minAge?: StrategyAge;
}

export interface StrategyCivHighlight {
  readonly civ: string;
  readonly column: StrategyContentColumnKey;
  readonly summary: string;
  readonly condition: string;
  readonly evidenceRef: StrategyEvidenceRef;
  readonly participates: StrategyContentParticipation;
  readonly uncalculatedReason?: string;
}

export interface StrategyColumnMeta {
  readonly key: StrategyContentColumnKey;
  readonly title: string;
  readonly shortTitle?: string;
  readonly subtitle: string;
  readonly exactCivSet?: readonly string[];
  readonly representativeCivs: readonly string[];
}

export interface StrategyToolLinkPreset {
  readonly tool: StrategyContentToolKind;
  readonly label: string;
  readonly note?: string;
  readonly presetKey?: string;
}

export interface StrategyTopicContent {
  readonly slug: StrategyTopicSlug;
  readonly title: string;
  readonly shortTitle: string;
  readonly searchTitle: string;
  readonly searchSub: string;
  readonly defaultCiv: string;
  readonly defaultOpp?: string;
  readonly civMode?: StrategyCivMode;
  readonly supportedAges: readonly StrategyAge[];
  readonly defaultAge: StrategyAge;
  readonly columns: readonly [StrategyColumnMeta, StrategyColumnMeta, StrategyColumnMeta];
  readonly highlights: readonly StrategyCivHighlight[];
  readonly boundaries: readonly string[];
  readonly methodologyNotes?: readonly string[];
  readonly toolLinks: readonly StrategyToolLinkPreset[];
}

export interface MapStrategyContent {
  readonly mapId: StrategyMapId;
  readonly title: string;
  readonly cardSummary: string;
  readonly defaultSize: MapMatchSize;
  readonly defaultTopic: StrategyTopicSlug;
  readonly topics: readonly [StrategyTopicContent, StrategyTopicContent, ...StrategyTopicContent[]];
}

export interface MapStrategiesDocument {
  readonly schemaVersion: 1;
  readonly maps: readonly MapStrategyContent[];
}

export const MAP_STRATEGIES = raw as unknown as MapStrategiesDocument;

export function getMapStrategyContent(mapId: StrategyMapId): MapStrategyContent | undefined {
  return MAP_STRATEGIES.maps.find((m) => m.mapId === mapId);
}

export function getTopicContent(mapId: StrategyMapId, slug: StrategyTopicSlug): StrategyTopicContent | undefined {
  return getMapStrategyContent(mapId)?.topics.find((t) => t.slug === slug);
}
