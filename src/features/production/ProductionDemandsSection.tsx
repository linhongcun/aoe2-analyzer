import { BUILDING_LIMIT, PRODUCTION_LIMIT, type ProductionConfig, type ProductionContext, type ProductionLine } from '../../domain/production';
import { Icon } from '../../shared/ui/Icon';
import { ProductionRowCard, type ProductionRowState } from './ProductionRowCard';
import type { ProductionControlKind } from './productionStepDiff';

export function ProductionDemandsSection({
  ctx,
  config,
  rowStates,
  rowKeys,
  rowLines,
  unitEntries,
  buildingHints,
  onAddRow,
  onUnitChange,
  onBuildingChange,
  onCountStep,
  onCountInput,
  onCountCommit,
  onControlFocus,
  onDelete,
}: {
  ctx: ProductionContext;
  config: ProductionConfig;
  rowStates: readonly ProductionRowState[];
  rowKeys: readonly string[];
  rowLines: readonly (ProductionLine | undefined)[];
  unitEntries: { u: NonNullable<ProductionRowState['unit']> }[];
  buildingHints: Record<number, string>;
  onAddRow: () => void;
  onUnitChange: (index: number, unitId: number, nextBuilding: number) => void;
  onBuildingChange: (index: number, buildingId: number) => void;
  onCountStep: (index: number, count: string, control: 'count-dec' | 'count-inc') => void;
  onCountInput: (index: number, count: string) => void;
  onCountCommit: (index: number) => void;
  onControlFocus: (index: number, control: ProductionControlKind) => void;
  onDelete: (index: number) => void;
}) {
  return (
    <section className="production-demands" aria-labelledby="production-demands-title">
      <div className="production-section-title">
        <h2 id="production-demands-title">
          生产需求 <span className="production-demands-count num nw">{config.rows.length} / {PRODUCTION_LIMIT} 行</span>
        </h2>
        <button
          id="production-add-row"
          type="button"
          className="btn"
          disabled={config.rows.length >= PRODUCTION_LIMIT}
          onClick={onAddRow}
        >
          <Icon name="plus" />
          添加需求
        </button>
      </div>
      <p className="note">
        每行最多 <span className="num nw">{BUILDING_LIMIT} 座</span>专用建筑，填 <span className="num nw">0 座</span>暂停。
        {config.rows.length >= PRODUCTION_LIMIT ? '已达上限，删除一行后可添加。' : '单位随文明、时代和科技变化。'}
      </p>
      {config.rows.length === 0 ? (
        <div className="production-demands-empty">
          <strong>暂无需求</strong>
          <p className="note">添加生产需求后查看配置。</p>
        </div>
      ) : (
        rowStates.map((state) => (
          <ProductionRowCard
            key={rowKeys[state.index] ?? state.index}
            ctx={ctx}
            config={config}
            state={state}
            unitEntries={unitEntries}
            line={rowLines[state.index]}
            buildingHint={buildingHints[state.index]}
            onUnitChange={onUnitChange}
            onBuildingChange={onBuildingChange}
            onCountStep={onCountStep}
            onCountInput={onCountInput}
            onCountCommit={onCountCommit}
            onControlFocus={onControlFocus}
            onDelete={onDelete}
          />
        ))
      )}
    </section>
  );
}
