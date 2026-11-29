/** Issue 1649：地图页文明专属机制概览条与按需卡片插槽（单点导入 map-civ-mechanics.css） */
import { useEffect, useRef, type ComponentType } from 'react';
import { civByEn } from '../../../data';
import type { MapCivMechanicMeta } from '../../../data/mapTacticsIndex';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { MapTacticText } from './MapTacticText';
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
  return (
    <span className="mcm-civ-chip-hint">
      <MapTacticText text={text} />
    </span>
  );
}

function overviewMeta(mapId: string, count: number): { title: string; countLabel: string; desc: string } {
  if (mapId === 'arena') {
    return {
      title: '竞技场文明专属机制',
      countLabel: `${count} 项`,
      desc: '选择文明，查看不挖金直城的黄金收支。',
    };
  }
  if (mapId === 'arabia') {
    return {
      title: '阿拉伯半岛文明专属机制',
      countLabel: `${count} 项`,
      desc: '选择文明，查看开局资源、采集或升时代条件。',
    };
  }
  if (mapId === 'nomad') {
    return {
      title: '游牧文明专属机制',
      countLabel: `${count} 项`,
      desc: '选择文明，查看开局定位、资源到账或建造条件。',
    };
  }
  return {
    title: '本图文明专属机制',
    countLabel: `${count} 项`,
    desc: '选择文明，查看本图的专属机制与适用条件。',
  };
}

function SelectedMechanicCard({ civ, MechanicsSlot }: { civ: string; MechanicsSlot: ComponentType<{ civ: string }> }) {
  const zoneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    zoneRef.current?.querySelector<HTMLElement>('h5[tabindex="-1"]')?.focus({ preventScroll: true });
  }, [civ, MechanicsSlot]);

  return (
    <div className="mcm-zone" data-testid="map-civ-mechanics-zone" ref={zoneRef}>
      <MechanicsSlot civ={civ} />
    </div>
  );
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
          <div className={`mcm-civ-chips is-${mapId}`}>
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

  return <SelectedMechanicCard key={selectedCiv} civ={selectedCiv} MechanicsSlot={MechanicsSlot} />;
}
