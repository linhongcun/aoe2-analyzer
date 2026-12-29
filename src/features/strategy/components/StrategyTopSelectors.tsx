/**
 * 战略页顶部三联单选下拉栏（issue 2677）：
 * 按需懒加载复用共享 EntityOptionPicker，避免扩展入口 index 预加载清单（保持表 A 零增量）。
 */
import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import type { StrategyMapId, StrategyTopicSlug } from '../../../domain/strategyRoute';
import type { EntityOptionItem } from '../../../shared/ui/entityOptionPickerModel';
import { Icon } from '../../../shared/ui/Icon';

const SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
const EMPTY_BROKEN_SET: ReadonlySet<string> = new Set();

const LazyEntityOptionPicker = lazy(() =>
  import('../../../shared/ui/EntityOptionPicker').then((m) => ({ default: m.EntityOptionPicker })),
);

export interface StrategyTopSelectorsProps {
  readonly map: StrategyMapId;
  readonly topic: StrategyTopicSlug;
  readonly size: MapMatchSize;
  readonly mapTitle: string;
  readonly mapOptions?: readonly { readonly mapId: StrategyMapId; readonly title: string }[];
  readonly topicOptions: readonly { readonly slug: StrategyTopicSlug; readonly shortTitle: string; readonly title?: string }[];
  readonly topicPending: boolean;
  readonly invalidParams: { readonly map: boolean; readonly topic: boolean; readonly size: boolean };
  readonly onSelectMap: (map: StrategyMapId) => void;
  readonly onSelectTopic: (topic: StrategyTopicSlug) => void;
  readonly onSelectSize: (size: MapMatchSize) => void;
}

const stripStrategySuffix = (title: string): string => title.replace(/战略$/u, '');

function StrategyTopSelectorsFallback() {
  return (
    <div className="st-top-grid" aria-busy="true">
      <div className="st-top-field is-map">
        <label className="st-top-label">地图</label>
        <div className="st-top-slot" aria-hidden="true" />
      </div>
      <div className="st-top-field is-topic">
        <label className="st-top-label">专题</label>
        <div className="st-top-slot" aria-hidden="true" />
      </div>
      <div className="st-top-field is-size">
        <label className="st-top-label">对局规模</label>
        <div className="st-top-slot" aria-hidden="true" />
      </div>
    </div>
  );
}

export function StrategyTopSelectors({
  map,
  topic,
  size,
  mapTitle,
  mapOptions,
  topicOptions,
  topicPending,
  invalidParams,
  onSelectMap,
  onSelectTopic,
  onSelectSize,
}: StrategyTopSelectorsProps) {
  // 按地图作用域记录失败缩略图，切图时自动复位以允许重新尝试取图。
  const [brokenState, setBrokenState] = useState<{ readonly map: StrategyMapId; readonly ids: ReadonlySet<string> }>(() => ({
    map,
    ids: EMPTY_BROKEN_SET,
  }));
  const brokenMapIds = brokenState.map === map ? brokenState.ids : EMPTY_BROKEN_SET;

  const markMapBroken = useCallback(
    (mapId: string) => {
      setBrokenState((prev) => {
        const base = prev.map === map ? prev.ids : EMPTY_BROKEN_SET;
        if (base.has(mapId)) return prev.map === map ? prev : { map, ids: base };
        const next = new Set(base);
        next.add(mapId);
        return { map, ids: next };
      });
    },
    [map],
  );

  const effectiveMaps = useMemo(
    () => (mapOptions && mapOptions.length > 0 ? mapOptions : [{ mapId: map, title: mapTitle }]),
    [mapOptions, map, mapTitle],
  );

  const mapItems: readonly EntityOptionItem[] = useMemo(
    () =>
      effectiveMaps.map((m) => ({
        value: m.mapId,
        label: stripStrategySuffix(m.title),
        icon: brokenMapIds.has(m.mapId) ? (
          <span className="st-top-map-fallback" aria-hidden="true">
            <Icon name="map" className="ic" />
          </span>
        ) : (
          <img
            src={`${import.meta.env.BASE_URL}img/maps/${m.mapId}.webp`}
            alt=""
            width={26}
            height={26}
            className="st-top-map-thumb"
            onError={() => markMapBroken(m.mapId)}
          />
        ),
      })),
    [effectiveMaps, brokenMapIds, markMapBroken],
  );

  const topicItems: readonly EntityOptionItem[] = useMemo(
    () =>
      topicOptions.map((t) => ({
        value: t.slug,
        label: t.shortTitle,
        ...(t.title && t.title !== t.shortTitle ? { meta: t.title } : {}),
      })),
    [topicOptions],
  );

  const sizeItems: readonly EntityOptionItem[] = useMemo(
    () =>
      SIZES.map((sz) => ({
        value: sz,
        label: sz,
        dataAttrs: { 'data-st-size-opt': sz },
      })),
    [],
  );

  const handleMapChange = useCallback(
    (next: string) => {
      const hit = effectiveMaps.find((m) => m.mapId === next);
      if (hit) onSelectMap(hit.mapId);
    },
    [effectiveMaps, onSelectMap],
  );

  const handleTopicChange = useCallback(
    (next: string) => {
      const hit = topicOptions.find((t) => t.slug === next);
      if (hit) onSelectTopic(hit.slug);
    },
    [topicOptions, onSelectTopic],
  );

  const handleSizeChange = useCallback(
    (next: string) => {
      const hit = SIZES.find((sz) => sz === next);
      if (hit) onSelectSize(hit);
    },
    [onSelectSize],
  );

  return (
    <section className="st-card st-top-strip" aria-label="地图与专题选择">
      <Suspense fallback={<StrategyTopSelectorsFallback />}>
        <div className="st-top-grid">
          <div className="st-top-field is-map">
            <label htmlFor="st-map" className="st-top-label">地图</label>
            <LazyEntityOptionPicker
              id="st-map"
              label="地图"
              dialogTitle="选择地图"
              value={map}
              options={mapItems}
              onChange={handleMapChange}
              placeholderIcon="map"
              popoverPreset="site"
              searchable={false}
              widthMode="full"
              invalid={invalidParams.map}
            />
          </div>

          <div className="st-top-field is-topic">
            <label htmlFor="st-topic" className="st-top-label">专题</label>
            <LazyEntityOptionPicker
              id="st-topic"
              label="专题"
              dialogTitle="选择专题"
              value={topic}
              options={topicItems}
              onChange={handleTopicChange}
              placeholderIcon="flag"
              popoverPreset="site"
              searchable={false}
              widthMode="full"
              disabled={topicPending}
              invalid={invalidParams.topic}
            />
          </div>

          <div className="st-top-field is-size">
            <label htmlFor="st-size" className="st-top-label">对局规模</label>
            <LazyEntityOptionPicker
              id="st-size"
              label="对局规模"
              dialogTitle="选择对局规模"
              value={size}
              options={sizeItems}
              onChange={handleSizeChange}
              placeholderIcon="users"
              popoverPreset="site"
              searchable={false}
              widthMode="full"
              invalid={invalidParams.size}
            />
          </div>
        </div>
      </Suspense>
    </section>
  );
}
