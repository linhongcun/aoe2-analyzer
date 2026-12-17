/** 基地建筑与军队图标卡片网格：实体按整方案首次出现固定槽位，未来实体用不可聚焦同尺寸占位。 */
import type { Core } from '../../../data';
import type { BaseBuildingGroup, BaseUnitGroup } from '../../../domain/sandboxRollingLedger';
import { BuildingIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { growthActivationTenth, growthForEntity, sandboxGrowthKeys, type SandboxGrowthDiff } from './sandboxGrowth';

const zhCount = (n: number) => Math.round(n).toLocaleString('en-US');

function growthBadgeText(kind: 'building' | 'unit', phase: string, delta: number): string {
  if (delta < 0) return String(delta);
  const label =
    kind === 'building'
      ? phase === 'done'
        ? '建成'
        : phase === 'building'
          ? '开工'
          : '待建'
      : phase === 'done'
        ? '成军'
        : phase === 'training'
          ? '在训'
          : '排队';
  return `${label} +${delta}`;
}

function entityGrowthAtTenth(kind: 'building' | 'unit', id: number, growth: SandboxGrowthDiff): number {
  return growthActivationTenth(growth, kind === 'building' ? sandboxGrowthKeys.building(id) : sandboxGrowthKeys.unit(id));
}

function GrowthBadge({ kind, id, growth }: { readonly kind: 'building' | 'unit'; readonly id: number; readonly growth: SandboxGrowthDiff }) {
  const row = growthForEntity(kind === 'building' ? growth.buildings : growth.units, kind, id);
  if (!row) return null;
  return (
    <span
      key={`${kind}-${id}-${row.phase}-${row.delta}-${entityGrowthAtTenth(kind, id, growth)}`}
      className={`sbx-entity-growth${row.delta > 0 ? ' is-plus' : ' is-minus'}`}
      aria-hidden="true"
      data-testid={`sbx-growth-${kind}-${id}`}
    >
      {growthBadgeText(kind, row.phase, row.delta)}
    </span>
  );
}

export interface BuildingSlot {
  readonly buildingId: number;
  readonly row: BaseBuildingGroup | null;
  readonly visible: boolean;
}

export function SandboxBuildingGrid({
  slots,
  core,
  growth,
}: {
  readonly slots: readonly BuildingSlot[];
  readonly core: Core;
  readonly growth: SandboxGrowthDiff;
}) {
  return (
    <div className={`sbx-entity-grid${slots.length === 1 ? ' is-single' : ''}`} data-testid="sbx-building-icon-grid">
      {slots.map((slot) => {
        const row = slot.row;
        const name = core.buildingById[slot.buildingId]?.zh ?? `建筑 ${slot.buildingId}`;
        const visible = Boolean(slot.visible && row);
        const entityGrowth = row ? growthForEntity(growth.buildings, 'building', slot.buildingId) : null;
        const stateClass = entityGrowth?.delta ? ' is-grow-hit' : '';
        return (
          <div
            key={slot.buildingId}
            className={`sbx-entity-card${visible ? '' : ' is-ghost'}${stateClass}`}
            data-building-id={slot.buildingId}
            aria-hidden={visible ? undefined : true}
          >
            {visible && row && (
              <>
                <span className="sbx-entity-icon" key={`building-icon-${entityGrowth ? `${entityGrowth.phase}-${entityGrowth.delta}-${entityGrowthAtTenth('building', slot.buildingId, growth)}` : 'stable'}`}>
                  {core.buildingById[slot.buildingId]?.pic !== undefined && core.buildingById[slot.buildingId]?.pic !== null ? (
                    <BuildingIcon b={core.buildingById[slot.buildingId]!} />
                  ) : (
                    <Icon name="hammer" />
                  )}
                </span>
                <span className="sbx-entity-name">{name}</span>
                {row.done > 0 && (
                  <strong className="sbx-entity-count num nw">
                    <span className="sr-only">已建成 </span>×{zhCount(row.done)}
                  </strong>
                )}
                <span className="sbx-entity-badges">
                  <GrowthBadge kind="building" id={slot.buildingId} growth={growth} />
                  {row.building > 0 && (
                    <span className="sbx-entity-badge is-building num nw">
                      施工 {zhCount(row.building)}
                    </span>
                  )}
                  {row.pending > 0 && (
                    <span className="sbx-entity-badge is-pending num nw">
                      待建 {zhCount(row.pending)}
                    </span>
                  )}
                </span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export interface UnitSlot {
  readonly unitId: number;
  readonly row: BaseUnitGroup | null;
  readonly visible: boolean;
  readonly initialCount: number;
}

export function SandboxUnitGrid({
  slots,
  core,
  growth,
}: {
  readonly slots: readonly UnitSlot[];
  readonly core: Core;
  readonly growth: SandboxGrowthDiff;
}) {
  const slotVisible = (slot: UnitSlot) => Boolean(slot.visible && (slot.row || slot.initialCount > 0));
  const visibleCount = slots.filter(slotVisible).length;
  const singleVisibleFirst = slots.length > 1 && visibleCount === 1 && slots[0] !== undefined && slotVisible(slots[0]);
  return (
    <div className={`sbx-entity-grid${slots.length === 1 ? ' is-single' : ''}${singleVisibleFirst ? ' is-single-visible' : ''}`} data-testid="sbx-unit-icon-grid">
      {slots.map((slot) => {
        const row = slot.row;
        const name = core.unitById[slot.unitId]?.zh ?? `单位 ${slot.unitId}`;
        const visible = slotVisible(slot);
        const entityGrowth = row ? growthForEntity(growth.units, 'unit', slot.unitId) : null;
        const stateClass = entityGrowth?.delta ? ' is-grow-hit' : '';
        return (
          <div key={slot.unitId} className={`sbx-entity-card is-unit${visible ? '' : ' is-ghost'}${stateClass}`} data-unit-id={slot.unitId} aria-hidden={visible ? undefined : true}>
            {visible && (
              <>
                <span className="sbx-entity-icon" key={`unit-icon-${entityGrowth ? `${entityGrowth.phase}-${entityGrowth.delta}-${entityGrowthAtTenth('unit', slot.unitId, growth)}` : 'stable'}`}>
                  {core.unitById[slot.unitId]?.pic !== undefined && core.unitById[slot.unitId]?.pic !== null ? (
                    <UnitIcon u={core.unitById[slot.unitId]!} />
                  ) : (
                    <Icon name="swords" />
                  )}
                </span>
                <span className="sbx-entity-name">{name}</span>
                <span className="sbx-entity-badges">
                  <GrowthBadge kind="unit" id={slot.unitId} growth={growth} />
                  {slot.initialCount > 0 && (
                    <span className="sbx-entity-badge is-initial num nw" data-testid={`sbx-initial-scout-${slot.unitId}`}>
                      初始 {zhCount(slot.initialCount)}
                    </span>
                  )}
                  {row && row.done > 0 && (
                    <span className="sbx-entity-badge is-done num nw">
                      成军 {zhCount(row.done)}
                    </span>
                  )}
                  {row && row.training > 0 && (
                    <span className="sbx-entity-badge is-building num nw">
                      在训 {zhCount(row.training)}
                    </span>
                  )}
                  {row && row.queued > 0 && (
                    <span className="sbx-entity-badge is-pending num nw">
                      排队 {zhCount(row.queued)}
                    </span>
                  )}
                </span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
