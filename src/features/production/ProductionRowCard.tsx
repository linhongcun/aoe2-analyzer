import { useRef, type ReactNode } from 'react';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { CostView, RK, StatIcon } from '../../shared/ui/art';
import { UnitPicker } from '../../shared/ui/UnitPicker';
import { ToolFooter } from '../../shared/ui/ToolShell';
import {
  BUILDING_LIMIT,
  mapucheSettlementFooterSummary,
  PRODUCTION_RES,
  productionBuildings,
  type ProductionConfig,
  type ProductionContext,
  type ProductionLine,
  type ProductionResult,
  type ProductionRow,
} from '../../domain/production';
import { RES_ZH } from '../../domain/ratings';
import { formatProductionNumber as num } from '../../domain/formatTime';
import { QtyStepper } from './QtyStepper';
import { AppliedText } from './AppliedText';
import type { ProductionControlKind } from './productionStepDiff';

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p className="production-field-error ds-row" id={id}>
      <Icon name="triangle-alert" />
      <span>{children}</span>
    </p>
  );
}

export interface ProductionRowState {
  row: ProductionRow;
  index: number;
  unit: ProductionContext['core']['units'][number] | undefined;
  buildings: number[];
  unitInvalid: boolean;
  buildingInvalid: boolean;
  countInvalid: boolean;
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
      <label>
        木金石单程距离
        <select aria-label="木金石单程距离" value={config.walk} onChange={(e) => onDistanceChange({ walk: Number(e.target.value) })}>
          {[0, 1, 2, 3, 4, 5, 7, 10].map((d) => (
            <option key={d} value={d}>
              {d} 格
            </option>
          ))}
        </select>
      </label>
      <label>
        农田单程距离
        <select aria-label="农田单程距离" value={config.farm} onChange={(e) => onDistanceChange({ farm: Number(e.target.value) })}>
          {[0, 0.5, 1, 2, 3, 5, 10].map((d) => (
            <option key={d} value={d}>
              {d} 格
            </option>
          ))}
        </select>
      </label>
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
  const { row, index, unit, buildings, unitInvalid, buildingInvalid, countInvalid } = state;
  const stepperClickRef = useRef<'count-dec' | 'count-inc' | null>(null);
  const composingRef = useRef(false);
  const rowHasError = unitInvalid || buildingInvalid || countInvalid;
  const isPaused = !rowHasError && line?.count === 0;
  const spendEntries = line
    ? PRODUCTION_RES.map((key) => ({ key, value: line.spend[key] })).filter((item) => item.value > 0)
    : [];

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
            describedBy={unitInvalid ? `production-unit-error-${index}` : undefined}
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
          onClickCapture={(event) => {
            const btn = (event.target as Element | null)?.closest('button.qty-stepper-btn');
            if (!btn) {
              stepperClickRef.current = null;
              return;
            }
            const stepper = btn.closest('.qty-stepper');
            stepperClickRef.current = stepper?.firstElementChild === btn ? 'count-dec' : 'count-inc';
          }}
          onFocusCapture={(event) => {
            const target = event.target as HTMLElement | null;
            if (!target) return;
            if (target.tagName === 'INPUT') onControlFocus(index, 'count-input');
            else if (target.classList.contains('qty-stepper-btn')) {
              const stepper = target.closest('.qty-stepper');
              onControlFocus(index, stepper?.firstElementChild === target ? 'count-dec' : 'count-inc');
            }
          }}
          onCompositionStartCapture={() => {
            composingRef.current = true;
          }}
          onCompositionEndCapture={() => {
            composingRef.current = false;
          }}
          onKeyDownCapture={(event) => {
            if (event.key === 'Enter' && !composingRef.current && !event.nativeEvent.isComposing && (event.target as HTMLElement | null)?.tagName === 'INPUT') {
              onCountCommit(index);
            }
          }}
          onBlurCapture={(event) => {
            if ((event.target as HTMLElement | null)?.tagName === 'INPUT') {
              composingRef.current = false;
              onCountCommit(index);
            }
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
        <select
          id={`production-building-${index}`}
          aria-label={`需求 ${index + 1} 建筑`}
          aria-invalid={buildingInvalid || undefined}
          aria-describedby={buildingInvalid ? `production-building-error-${index}` : undefined}
          value={row.building}
          onChange={(event) => onBuildingChange(index, Number(event.target.value))}
        >
          {buildingInvalid && <option value={row.building}>当前不可用：{ctx.core.buildingById[row.building]?.zh ?? row.building}</option>}
          {buildings.map((id) => (
            <option key={id} value={id}>
              {ctx.core.buildingById[id]?.zh}
            </option>
          ))}
        </select>
        {buildingHint && !buildingInvalid && <p className="production-row-hint">{buildingHint}</p>}
        {buildingInvalid && <FieldError id={`production-building-error-${index}`}>生产建筑在当前单位、文明、时代和科技方案下不可用，请重新选择。</FieldError>}
      </div>
      {!rowHasError && line && (
        <div className="production-line-result" data-testid="production-line-result">
          <div className="production-line-metrics">
            <div className="production-metric-cell">
              <span className="production-metric-label">{line.trainCount > 1 ? '每对造价' : '单个造价'}</span>
              <span className="production-metric-val">
                <CostView c={line.cost} />
              </span>
            </div>
            <div className="production-metric-cell">
              <span className="production-metric-label">实际训练</span>
              <b className="production-metric-val production-number num nw">
                {num(line.seconds)} 秒 / {line.trainCount > 1 ? '对' : '个'}
              </b>
            </div>
            <div className={`production-metric-cell${isPaused ? '' : ' is-output'}`}>
              <span className="production-metric-label">产量</span>
              <b className="production-metric-val production-number num nw">{num(line.perMinute)} 个 / 分钟</b>
            </div>
            <div className={`production-metric-cell${spendEntries.length > 0 ? ' is-spend' : ''}`}>
              <span className="production-metric-label">每分钟开销</span>
              <span className="production-metric-val production-spend-list">
                {spendEntries.length > 0 ? (
                  spendEntries.map(({ key, value }) => {
                    const iconKey = RK[key];
                    return (
                      <span key={key} className="production-spend-item num nw">
                        {iconKey && <StatIcon k={iconKey} t={RES_ZH[key]} />}
                        <span>
                          {num(value)} {RES_ZH[key]}
                        </span>
                      </span>
                    );
                  })
                ) : (
                  <span className="num nw">0</span>
                )}
              </span>
            </div>
          </div>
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
}: {
  config: ProductionConfig;
  result: ProductionResult;
  related: { to?: string; label: string }[];
}) {
  const settlementSummary = config.civ === 'Mapuche' ? mapucheSettlementFooterSummary() : null;
  return (
    <ToolFooter related={{ links: related }}>
      <details className="production-methodology">
        <summary>计算口径与未计入项</summary>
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
