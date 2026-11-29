/** Issue 1649：地图页文明专属机制概览条与按需卡片插槽（单点导入 map-civ-mechanics.css） */
import type { ComponentType } from 'react';
import { civByEn } from '../../../data';
import type { MapCivMechanicMeta } from '../../../data/mapTacticsIndex';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import './map-civ-mechanics.css';

interface MapCivMechanicsZoneProps {
  mapId: string;
  mechanics: readonly MapCivMechanicMeta[];
  selectedCiv: string;
  hideSelectedCard: boolean;
  MechanicsSlot?: ComponentType<{ civ: string }>;
  onSelectCiv: (civEn: string) => void;
}

function ChipHint({ text }: { text: string }) {
  const parts = text.split(/((?:[+-]\s*)?\d+(?:\.\d+)?(?:\s*%|\s*金)?)/gu);
  return (
    <span className="mcm-civ-chip-hint">
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <span className="num nw" key={index}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </span>
  );
}

function overviewMeta(mapId: string, count: number): { title: string; countLabel: string; desc: string } {
  if (mapId === 'arena') {
    return {
      title: '竞技场文明专属机制：不挖金直城黄金收支',
      countLabel: `${count} 国`,
      desc: '点选下方文明，或直接在上方「按文明反查」中切换，即可查看不安排村民挖金直城的黄金收支测算。',
    };
  }
  if (mapId === 'nomad') {
    return {
      title: '已收录游牧文明专属机制',
      countLabel: `${count} 项`,
      desc: '点选下方文明，或在上方「按文明查看本图专属机制」中切换，即可查看开局定位与揭示边界。',
    };
  }
  return {
    title: '已收录本图文明专属机制',
    countLabel: `${count} 项`,
    desc: '点选下方文明即可查看本图专属机制详情。',
  };
}

export function MapCivMechanicsZone({ mapId, mechanics, selectedCiv, hideSelectedCard, MechanicsSlot, onSelectCiv }: MapCivMechanicsZoneProps) {
  if (mechanics.length === 0) return null;

  if (!selectedCiv) {
    const meta = overviewMeta(mapId, mechanics.length);
    return (
      <div className="mcm-zone" data-testid="map-civ-mechanics-zone">
        <div className="mcm-overview-bar" data-testid="map-civ-mechanics-overview">
          <div className="mcm-overview-head">
            <div className="mcm-overview-title">
              <Icon name={mapId === 'arena' ? 'scale' : 'map'} className="ic" />
              <h5>{meta.title}</h5>
            </div>
            <span className="mcm-count-pill num nw">{meta.countLabel}</span>
          </div>
          <p className="mcm-overview-desc">{meta.desc}</p>
          <div className="mcm-civ-chips">
            {mechanics.map((item) => {
              const zh = civByEn(item.civEn)?.zh ?? item.civEn;
              return (
                <button key={item.civEn} type="button" className="mcm-civ-chip" data-testid={`mcm-chip-${item.civEn}`} onClick={() => onSelectCiv(item.civEn)}>
                  <CivIcon c={{ en: item.civEn }} alt="" />
                  <span className="mcm-civ-chip-text">
                    <span className="mcm-civ-chip-name">{zh}</span>
                    <ChipHint text={item.chipHint} />
                  </span>
                  <Icon name="arrow-right" className="ic mcm-civ-chip-arrow" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const matched = mechanics.some((item) => item.civEn === selectedCiv);
  if (!matched || hideSelectedCard || !MechanicsSlot) return null;

  return (
    <div className="mcm-zone" data-testid="map-civ-mechanics-zone">
      <MechanicsSlot civ={selectedCiv} />
    </div>
  );
}
