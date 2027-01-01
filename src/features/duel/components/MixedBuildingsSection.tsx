/**
 * issue 2075：混编单侧防御建筑槽容器（零建筑默认折叠单行轻入口 + 1–3 座紧凑摘要卡 + 超 120 实体警示条）。
 */
import { useEffect, useMemo, useState } from 'react';
import type { Core } from '../../../data';
import { MIXED_MAX_BUILDINGS_PER_SIDE, type MixedBuildingInput, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/client';
import type { Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { availableDefenseBuildings, defaultDefenseBuildingId, type MixedResolvedBuildingSlot, type MixedSideEntityCounts } from '../logic/mixedBuildings';
import { MixedBuildingSlotCard } from './MixedBuildingSlotCard';

interface MixedBuildingsSectionProps {
  readonly side: 'a' | 'b';
  readonly input: MixedSideInput;
  readonly core: Core;
  readonly trees: Trees;
  readonly buildingViews: readonly MixedResolvedBuildingSlot[];
  readonly entityCounts: MixedSideEntityCounts;
  readonly onChangeBuildings: (next: MixedBuildingInput[] | undefined, announcement?: string) => void;
  readonly onJumpTech: (buildingIndex: number, hasMurderHoles: boolean) => void;
  readonly onDraftInvalidChange?: (slotIndex: number, invalid: boolean) => void;
}

export function MixedBuildingsSection({
  side,
  input,
  core,
  trees,
  buildingViews,
  entityCounts,
  onChangeBuildings,
  onJumpTech,
  onDraftInvalidChange,
}: MixedBuildingsSectionProps) {
  const sideLabel = `${side.toUpperCase()} 方`;
  const age = /^[1-4]$/.test(input.age) ? Number(input.age) : 4;
  const buildings = input.buildings ?? [];
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ side: 'a' | 'b'; index: number }>).detail;
      if (detail && detail.side === side && Number.isInteger(detail.index)) setExpandedIdx(detail.index);
    };
    window.addEventListener('mix-expand-bldg', handler);
    return () => window.removeEventListener('mix-expand-bldg', handler);
  }, [side]);

  const availBuildings = useMemo(
    () => availableDefenseBuildings({ core, trees }, input.civ, age),
    [core, trees, input.civ, age],
  );

  const addBuilding = () => {
    if (buildings.length >= MIXED_MAX_BUILDINGS_PER_SIDE) return;
    const defId = defaultDefenseBuildingId({ core, trees }, input.civ, age);
    if (defId === null) return;
    const nextIdx = buildings.length;
    const nextList: MixedBuildingInput[] = [...buildings, { bid: String(defId), pos: 'front' }];
    const bName = core.buildingById[defId]?.zh ?? String(defId);
    setExpandedIdx(nextIdx);
    onChangeBuildings(nextList, `${sideLabel}已添加第 ${nextIdx + 1} 座防御建筑：${bName}`);
    requestAnimationFrame(() => document.getElementById(`mix-${side}-bldg-${nextIdx}`)?.focus());
  };

  if (buildings.length === 0) {
    return (
      <div className="mix-bldg-empty" data-t={`mix-${side}-bldg-empty`}>
        <button
          type="button"
          id={`mix-${side}-bldg-add`}
          className="mix-bldg-entry-btn"
          disabled={!availBuildings.length}
          onClick={addBuilding}
        >
          <Icon name="castle" />
          <span>
            + 防御建筑（<span className="num nw">0/{MIXED_MAX_BUILDINGS_PER_SIDE}</span>）
          </span>
        </button>
        <span className="note mix-bldg-empty-sub">支持 0 兵纯守波 · 驻军齐射与爆塔弹兵</span>
      </div>
    );
  }

  const isOverCap = entityCounts.entityTotal > SIM2D_MAX_PER_SIDE;

  return (
    <div className="mix-bldg-section" data-t={`mix-${side}-bldg-section`}>
      <div className="mix-bldg-head">
        <div className="mix-bldg-head-left">
          <Icon name="castle" className="ic" />
          <strong>防御建筑</strong>
          <span className="mix-bldg-count num nw">
            {buildings.length} / {MIXED_MAX_BUILDINGS_PER_SIDE}
          </span>
        </div>
        <button
          type="button"
          id={`mix-${side}-bldg-add`}
          className="mix-bldg-add-btn"
          disabled={buildings.length >= MIXED_MAX_BUILDINGS_PER_SIDE || !availBuildings.length}
          onClick={addBuilding}
        >
          <Icon name="plus" />
          <span>{buildings.length >= MIXED_MAX_BUILDINGS_PER_SIDE ? `已达 ${MIXED_MAX_BUILDINGS_PER_SIDE} 座上限` : '添加建筑'}</span>
        </button>
      </div>

      {isOverCap && (
        <p className="mix-bldg-overcap" role="status" data-t={`mix-${side}-bldg-overcap`}>
          本方 2D 实体合计 <span className="num nw">{entityCounts.entityTotal}</span>（含野战兵、建筑与可战斗驻军），超过单侧{' '}
          <span className="num nw">{SIM2D_MAX_PER_SIDE}</span> 上限；计算时将回落快速解析且不计入建筑与驻军。
        </p>
      )}

      <div className="mix-bldg-list">
        {buildingViews.map((slotView, i) => (
          <MixedBuildingSlotCard
            key={i}
            side={side}
            index={i}
            civ={input.civ}
            core={core}
            trees={trees}
            sideInput={input}
            selectedTechIds={input.techs}
            availableBuildings={availBuildings}
            slotView={slotView}
            expanded={expandedIdx === i}
            onToggleExpand={() => setExpandedIdx((cur) => (cur === i ? null : i))}
            onChange={(nextSlot, msg) => onChangeBuildings(buildings.map((item, k) => (k === i ? nextSlot : item)), msg)}
            onDelete={() => {
              onDraftInvalidChange?.(i, false);
              const nextList = buildings.filter((_, k) => k !== i);
              setExpandedIdx((cur) => (cur === i ? null : cur !== null && cur > i ? cur - 1 : cur));
              onChangeBuildings(nextList.length ? nextList : undefined, `${sideLabel}已删除第 ${i + 1} 座防御建筑`);
              requestAnimationFrame(() => document.getElementById(`mix-${side}-bldg-add`)?.focus());
            }}
            onJumpTech={onJumpTech}
            onDraftInvalidChange={onDraftInvalidChange}
          />
        ))}
      </div>
    </div>
  );
}
