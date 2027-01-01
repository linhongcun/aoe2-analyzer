import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { BuildingThumb } from '../../shared/ui/art';
import { CivPicker } from '../../shared/ui/CivPicker';
import { EntityOptionPicker, EntityReadonlyField, type EntityOptionItem } from '../../shared/ui/EntityOptionPicker';
import { Icon } from '../../shared/ui/Icon';
import { UnitPicker } from '../../shared/ui/UnitPicker';
import { ToolFooter } from '../../shared/ui/ToolShell';
import type { ToolRelatedLayout, ToolRelatedLink } from '../../shared/ui/ToolPageHeader';
import {
  BUILDING_LIMIT,
  mapucheSettlementFooterSummary,
  PRODUCTION_LIMIT,
  productionBuildings,
  type ProductionConfig,
  type ProductionContext,
  type ProductionLine,
  type ProductionResult,
  type ProductionRow,
} from '../../domain/production';
import { formatProductionNumber as num } from '../../domain/formatTime';
import { QtyStepper } from './QtyStepper';
import { AppliedText, ProductionFieldError as FieldError, ProductionLineMetrics } from './ProductionResources';
import type { LegacyHeroRowIssue } from './productionHeroPolicy';
import type { ProductionControlKind } from './productionStepDiff';

export interface ProductionRowState {
  row: ProductionRow;
  index: number;
  unit: ProductionContext['core']['units'][number] | undefined;
  buildings: number[];
  heroIssue?: LegacyHeroRowIssue;
  unitInvalid: boolean;
  buildingInvalid: boolean;
  countInvalid: boolean;
}

/** issue 2614：为非离散预设但合法的实数距离动态补入 <option> 并去重排序。 */
export function buildDistanceOptions(presets: readonly number[], current: number): number[] {
  const list = [...presets];
  if (Number.isFinite(current) && current >= 0 && current <= 10 && !list.includes(current)) {
    list.push(current);
  }
  return [...new Set(list)].sort((a, b) => a - b);
}

export function ProductionSettingsCard({
  config,
  onContextChange,
  onDistanceChange,
}: {
  config: ProductionConfig;
  onContextChange: (part: Partial<ProductionConfig>) => void;
  onDistanceChange: (part: Partial<ProductionConfig>) => void;
}) {
  return (
    <div className="production-settings">
      <div className="production-field">
        <label htmlFor="production-civ">文明</label>
        <CivPicker id="production-civ" label="生产文明" value={config.civ} onChange={(civ) => onContextChange({ civ })} />
      </div>
      <div className="production-field">
        <label htmlFor="production-age">时代</label>
        <AgePicker
          variant="popover"
          id="production-age"
          label="生产时代"
          value={String(config.age)}
          options={buildAgeOptions()}
          onChange={(v) => onContextChange({ age: Number(v) })}
        />
      </div>
      {[
        ['木金石单程距离', config.walk, [0, 1, 2, 3, 4, 5, 7, 10], (walk: number) => onDistanceChange({ walk })],
        ['农田单程距离', config.farm, [0, 0.5, 1, 2, 3, 5, 10], (farm: number) => onDistanceChange({ farm })],
      ].map(([label, val, opts, onChange]) => (
        <label key={label as string}>
          {label as string}
          <select aria-label={label as string} value={val as number} onChange={(e) => (onChange as (n: number) => void)(Number(e.target.value))}>
            {buildDistanceOptions(opts as number[], val as number).map((d) => <option key={d} value={d}>{d} 格</option>)}
          </select>
        </label>
      ))}
    </div>
  );
}

export function ProductionRowCard({
  ctx,
  config,
  state,
  line,
  unitEntries,
  buildingHint,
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
  state: ProductionRowState;
  line: ProductionLine | undefined;
  unitEntries: { u: NonNullable<ProductionRowState['unit']> }[];
  buildingHint?: string;
  onUnitChange: (index: number, unitId: number, nextBuilding: number) => void;
  onBuildingChange: (index: number, buildingId: number) => void;
  onCountStep: (index: number, count: string, control: 'count-dec' | 'count-inc') => void;
  onCountInput: (index: number, count: string) => void;
  onCountCommit: (index: number) => void;
  onControlFocus: (index: number, control: ProductionControlKind) => void;
  onDelete: (index: number) => void;
}) {
  const { row, index, unit, buildings, heroIssue, unitInvalid, buildingInvalid, countInvalid } = state;
  const stepperClickRef = useRef<'count-dec' | 'count-inc' | null>(null);
  const composingRef = useRef(false);
  const stepperSide = (el: Element | null): 'count-dec' | 'count-inc' =>
    el?.closest('.qty-stepper')?.firstElementChild === el ? 'count-dec' : 'count-inc';

  const rowHasError = Boolean(heroIssue) || unitInvalid || buildingInvalid || countInvalid;
  const isPaused = !rowHasError && line?.count === 0;
  return (
    <article
      className={`production-row${rowHasError ? ' is-invalid' : isPaused ? ' is-paused' : ''}`}
      data-testid="production-row"
    >
      <div className="production-section-title production-row-head">
        <div className="production-row-title-wrap">
          <h3 className="num nw">需求 {index + 1}</h3>
          <span className="production-row-unit-name">{unit?.zh ?? `未知单位 ${row.unit}`}</span>
          {isPaused && <span className="production-row-badge is-paused">已暂停</span>}
          {rowHasError && (
            <span className="production-row-badge is-error">
              <Icon name="triangle-alert" />
              待修正
            </span>
          )}
        </div>
        <button type="button" className="btn production-delete" aria-label={`删除需求 ${index + 1}`} onClick={() => onDelete(index)}>
          <Icon name="x" />
          删除
        </button>
      </div>
      <div className="production-row-primary">
        <div className="production-field" onFocusCapture={() => onControlFocus(index, 'unit')}>
          <label htmlFor={`production-unit-${index}`}>单位</label>
          <UnitPicker
            id={`production-unit-${index}`}
            label={`需求 ${index + 1} 单位`}
            value={unit}
            rawValue={row.unit}
            civ={config.civ}
            allowUnavailable={false}
            list={unitEntries}
            invalid={unitInvalid}
            describedBy={unitInvalid ? `production-unit-error-${index}` : heroIssue ? `production-hero-error-${index}` : undefined}
            unavailableText={unitInvalid ? `当前不可用：${unit?.zh ?? row.unit}` : undefined}
            onChange={(u) => {
              if (u.id === row.unit) return;
              onUnitChange(index, u.id, productionBuildings(ctx, config, u)[0]!);
            }}
          />
          {unitInvalid && <FieldError id={`production-unit-error-${index}`}>单位在当前文明、时代和科技方案下不可用，请重新选择。</FieldError>}
        </div>
        <div
          className="production-field production-row-count-field"
          onClickCapture={(e) => {
            const btn = (e.target as Element | null)?.closest('button.qty-stepper-btn');
            stepperClickRef.current = btn ? stepperSide(btn) : null;
          }}
          onFocusCapture={(e) => {
            const target = e.target as HTMLElement | null;
            if (target?.tagName === 'INPUT') onControlFocus(index, 'count-input');
            else if (target?.classList.contains('qty-stepper-btn')) onControlFocus(index, stepperSide(target));
          }}
          onCompositionStartCapture={() => { composingRef.current = true; }}
          onCompositionEndCapture={() => { composingRef.current = false; }}
          onKeyDownCapture={(e) => {
            if (e.key === 'Enter' && !composingRef.current && !e.nativeEvent.isComposing && (e.target as HTMLElement | null)?.tagName === 'INPUT') onCountCommit(index);
          }}
          onBlurCapture={(e) => {
            if ((e.target as HTMLElement | null)?.tagName === 'INPUT') { composingRef.current = false; onCountCommit(index); }
          }}
        >
          <label htmlFor={`production-count-${index}`}>建筑数量</label>
          <QtyStepper
            id={`production-count-${index}`}
            value={row.count}
            bounds={{ min: 0, max: BUILDING_LIMIT }}
            inputLabel={`需求 ${index + 1} 建筑数量`}
            decrementLabel={`需求 ${index + 1} 建筑数减 1`}
            incrementLabel={`需求 ${index + 1} 建筑数加 1`}
            invalid={countInvalid}
            describedBy={countInvalid ? `production-count-error-${index}` : undefined}
            onChange={(count) => {
              const stepControl = stepperClickRef.current;
              stepperClickRef.current = null;
              if (stepControl) onCountStep(index, count, stepControl);
              else onCountInput(index, count);
            }}
          />
          {countInvalid && (
            <FieldError id={`production-count-error-${index}`}>
              建筑数量须为 <span className="num nw">0–{BUILDING_LIMIT}</span> 的整数。
            </FieldError>
          )}
        </div>
      </div>
      <div className="production-field production-row-building-field" onFocusCapture={() => onControlFocus(index, 'building')}>
        <label htmlFor={`production-building-${index}`}>专用生产建筑</label>
        {!buildingInvalid && buildings.length === 1 ? (
          <EntityReadonlyField
            id={`production-building-${index}`}
            label={`需求 ${index + 1} 建筑`}
            valueText={ctx.core.buildingById[buildings[0]!]?.zh ?? `建筑 ${buildings[0]}`}
            icon={<BuildingThumb pic={ctx.core.buildingById[buildings[0]!]?.pic} />}
          />
        ) : (
          <EntityOptionPicker
            id={`production-building-${index}`}
            label={`需求 ${index + 1} 建筑`}
            dialogTitle="选择生产建筑"
            searchable={false}
            popoverPreset="site"
            value={String(row.building)}
            options={buildings.map<EntityOptionItem>((bid) => {
              const b = ctx.core.buildingById[bid];
              return {
                value: String(bid),
                label: b?.zh ?? `建筑 ${bid}`,
                icon: <BuildingThumb pic={b?.pic} />,
                dataAttrs: { 'data-building': String(bid) },
              };
            })}
            invalid={buildingInvalid}
            describedBy={buildingInvalid ? `production-building-error-${index}` : undefined}
            fallback={
              buildingInvalid
                ? {
                    label: ctx.core.buildingById[row.building]?.zh ?? `建筑 ${row.building}`,
                    icon: <BuildingThumb pic={ctx.core.buildingById[row.building]?.pic} invalid />,
                    badges: [{ text: '当前不可用', tone: 'bad' }],
                    statusText: '当前不可用',
                    invalid: true,
                  }
                : undefined
            }
            onChange={(val) => onBuildingChange(index, Number(val))}
          />
        )}
        {buildingHint && !buildingInvalid && <p className="production-row-hint">{buildingHint}</p>}
        {buildingInvalid && <FieldError id={`production-building-error-${index}`}>生产建筑在当前单位、文明、时代和科技方案下不可用，请重新选择。</FieldError>}
      </div>
      {heroIssue && (
        <div className="production-hero-row-notice" data-testid="production-hero-row-notice">
          <p id={`production-hero-error-${index}`} className="production-field-error ds-row">
            <Icon name="triangle-alert" />
            <span>{heroIssue.rowReason}</span>
          </p>
          <div className="production-hero-row-actions">
            <Link className="production-hero-link" to={heroIssue.trainTotalHref}>
              {heroIssue.linkLabel}
            </Link>
            <Link className="production-hero-link" to={heroIssue.trainTotalHref}>
              带入 <span className="num nw">{heroIssue.limit} 名</span>
            </Link>
          </div>
        </div>
      )}
      {!rowHasError && line && (
        <div className="production-line-result" data-testid="production-line-result">
          <ProductionLineMetrics line={line} />
          {(line.trainCount > 1 || line.applied.length > 0 || line.rowWarnings.length > 0) && (
            <div className="production-line-notes">
              {line.trainCount > 1 && (
                <small>
                  每次训练 <span className="num nw">{line.trainCount} 只</span>，合{' '}
                  <span className="num nw">{num(line.batchesPerMinute)} 对 / 分钟</span>。
                </small>
              )}
              {line.applied.length > 0 && (
                <small>
                  已计入：
                  <AppliedText items={line.applied} />
                </small>
              )}
              {line.rowWarnings.map((note) => (
                <small key={note} className="production-line-warn ds-row">
                  <Icon name="triangle-alert" />
                  <span>{note}</span>
                </small>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function ProductionFooter({
  config,
  result,
  related,
  relatedLayout,
}: {
  config: ProductionConfig;
  result: ProductionResult;
  related: ToolRelatedLink[];
  relatedLayout?: ToolRelatedLayout;
}) {
  const settlementSummary = config.civ === 'Mapuche' ? mapucheSettlementFooterSummary() : null;
  return (
    <ToolFooter related={{ label: '相关工具', links: related, layout: relatedLayout }}>
      <details className="production-methodology ds-disclosure">
        <summary>
          <span>计算口径与未计入项</span>
          <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
        </summary>
        <div className="production-methodology-body">
          <p>每分钟批数等于建筑座数乘 60，再除以实际训练秒数。产量按每批产出计算，费用按批次计。</p>
          {settlementSummary && (
            <p data-testid="production-mapuche-settlement-note">
              马普切在聚落训练掷矛手系、长矛兵系时，训练时间按时代倍率计算：封建时代 <span className="num nw">×{num(settlementSummary.feudal)}</span>
              ，城堡时代累计 <span className="num nw">×{num(settlementSummary.castle)}</span>，帝王时代累计
              {settlementSummary.imperialApproxOne ? (
                <span className="num nw">约 ×{num(settlementSummary.imperial)}</span>
              ) : (
                <>
                  {' '}
                  <span className="num nw">×{num(settlementSummary.imperial)}</span>
                </>
              )}
              ；征招不作用于聚落。兵营、靶场不受这些倍率影响。
            </p>
          )}
          <p>
            实际时间按单位训练倍率和建筑工作效率计算；同资源先合计，再除以每村民的有效分钟采集量。采集包含所选往返距离、携带量和移速，不模拟碰撞、农田布局或整趟交付。农田距离为
            0 时，模型不体现推车移速和携带量对农田的实际收益，不能据此认定推车科技无用。
          </p>
          <p>
            仅估算持续训练：不含农田补种、住房扩建、建筑建设和研究投入；不计资源耗尽、自动赠送单位及额外资源产出。按所选单位形态已解锁计算。数据：DE Update{' '}
            {__DATA_SOURCES__.patch.build}。
          </p>
          {result.applied.length > 0 && <p>已计入采集加成：{result.applied.join('；')}</p>}
          {result.warnings.length === 0 && <p>当前方案没有额外的已知未支持机制。仍受上述训练与采集模型限制。</p>}
        </div>
      </details>
    </ToolFooter>
  );
}

export interface ProductionRowHandlers {
  onUnitChange: (index: number, unitId: number, nextBuilding: number) => void;
  onBuildingChange: (index: number, buildingId: number) => void;
  onCountStep: (index: number, count: string, control: 'count-dec' | 'count-inc') => void;
  onCountInput: (index: number, count: string) => void;
  onCountCommit: (index: number) => void;
  onControlFocus: (index: number, control: ProductionControlKind) => void;
  onDelete: (index: number) => void;
}

export function ProductionDemandsSection({
  ctx,
  config,
  rowStates,
  rowKeys,
  rowLines,
  unitEntries,
  buildingHints,
  droppedRowCount = 0,
  onAddRow,
  ...handlers
}: ProductionRowHandlers & {
  ctx: ProductionContext;
  config: ProductionConfig;
  rowStates: readonly ProductionRowState[];
  rowKeys: readonly string[];
  rowLines: readonly (ProductionLine | undefined)[];
  unitEntries: { u: NonNullable<ProductionRowState['unit']> }[];
  buildingHints: Record<number, string>;
  droppedRowCount?: number;
  onAddRow: () => void;
}) {
  const usedRows = config.rows.length + droppedRowCount;
  return (
    <section className="production-demands" aria-labelledby="production-demands-title">
      <div className="production-section-title">
        <h2 id="production-demands-title">
          生产需求 <span className="production-demands-count num nw">{usedRows} / {PRODUCTION_LIMIT} 行</span>
        </h2>
        <button id="production-add-row" type="button" className="btn" disabled={usedRows >= PRODUCTION_LIMIT} onClick={onAddRow}>
          <Icon name="plus" />添加需求
        </button>
      </div>
      <p className="note">
        每行最多 <span className="num nw">{BUILDING_LIMIT} 座</span>专用建筑，填 <span className="num nw">0 座</span>暂停。
        {usedRows >= PRODUCTION_LIMIT ? '已达上限，删除一行或忽略损坏行后可添加。' : '单位随文明、时代和科技变化。'}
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
            {...handlers}
          />
        ))
      )}
    </section>
  );
}
