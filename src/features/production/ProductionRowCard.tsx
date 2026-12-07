import type { ReactNode } from 'react';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { CostView } from '../../shared/ui/art';
import { UnitPicker } from '../../shared/ui/UnitPicker';
import { ToolFooter } from '../../shared/ui/ToolShell';
import {
  BUILDING_LIMIT,
  mapucheSettlementFooterSummary,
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
  onEdit,
  onDelete,
}: {
  ctx: ProductionContext;
  config: ProductionConfig;
  state: ProductionRowState;
  line: ProductionLine | undefined;
  unitEntries: { u: NonNullable<ProductionRowState['unit']> }[];
  onEdit: (index: number, fields: Partial<ProductionRow>, forceKey?: string) => void;
  onDelete: (index: number) => void;
}) {
  const { row, index, unit, buildings, unitInvalid, buildingInvalid, countInvalid } = state;
  return (
    <article className="production-row" data-testid="production-row">
      <div className="production-section-title">
        <h3>需求 {index + 1}</h3>
        <button type="button" className="btn production-delete" aria-label={`删除需求 ${index + 1}`} onClick={() => onDelete(index)}>
          <Icon name="x" />
          删除
        </button>
      </div>
      <div className="production-field">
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
            onEdit(index, { unit: u.id, building: productionBuildings(ctx, config, u)[0]! });
          }}
        />
        {unitInvalid && <FieldError id={`production-unit-error-${index}`}>单位在当前文明、时代和科技方案下不可用，请重新选择。</FieldError>}
      </div>
      <div className="production-row-controls ds-grid-2">
        <div className="production-field">
          <label htmlFor={`production-building-${index}`}>专用生产建筑</label>
          <select
            id={`production-building-${index}`}
            aria-label={`需求 ${index + 1} 建筑`}
            aria-invalid={buildingInvalid || undefined}
            aria-describedby={buildingInvalid ? `production-building-error-${index}` : undefined}
            value={row.building}
            onChange={(event) => onEdit(index, { building: Number(event.target.value) })}
          >
            {buildingInvalid && <option value={row.building}>当前不可用：{ctx.core.buildingById[row.building]?.zh ?? row.building}</option>}
            {buildings.map((id) => (
              <option key={id} value={id}>
                {ctx.core.buildingById[id]?.zh}
              </option>
            ))}
          </select>
          {buildingInvalid && <FieldError id={`production-building-error-${index}`}>生产建筑在当前单位、文明、时代和科技方案下不可用，请重新选择。</FieldError>}
        </div>
        <div className="production-field">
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
            onChange={(count) => onEdit(index, { count }, !/^\d+$/.test(count) || +count > BUILDING_LIMIT ? `count:${index}` : undefined)}
          />
          {countInvalid && (
            <FieldError id={`production-count-error-${index}`}>
              建筑数量须为 <span className="num nw">0–{BUILDING_LIMIT}</span> 的整数。
            </FieldError>
          )}
        </div>
      </div>
      {line && (
        <div className="production-line-result ds-grid-sm">
          <div>
            <span>{line.trainCount > 1 ? '每对造价' : '单个造价'}</span>
            <CostView c={line.cost} />
          </div>
          <div>
            <span>实际训练</span>
            <b className="production-number">
              {num(line.seconds)} 秒 / {line.trainCount > 1 ? '对' : '个'}
            </b>
          </div>
          <div>
            <span>产量</span>
            <b className="production-number">{num(line.perMinute)} 个 / 分钟</b>
          </div>
          {line.count === 0 && <span className="note">已暂停</span>}
          {line.applied.length > 0 && (
            <small>
              已计入：
              <AppliedText items={line.applied} />
            </small>
          )}
          {line.rowWarnings.map((note) => (
            <small key={note} className="production-line-warn">
              {note}
            </small>
          ))}
          <small>
            {line.trainCount > 1 && (
              <>
                每次训练 <span className="num nw">{line.trainCount} 只</span>，合 <span className="num nw">{num(line.batchesPerMinute)} 对 / 分钟</span>；
              </>
            )}
            {line
              ? Object.entries(line.spend)
                  .filter(([, value]) => value > 0)
                  .map(([key, value]) => `${RES_ZH[key as keyof typeof RES_ZH]} ${num(value)}/分钟`)
                  .join('；') || '当前没有资源开销'
              : ''}
          </small>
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
        <strong>计算口径与未计入项。</strong>
        每条产量等于建筑数乘每分钟秒数，再除以实际训练时间。实际时间按单位训练倍率和建筑工作效率计算；同资源先合计，再除以每村民的有效分钟采集量。
      </p>
      <p>
        采集包含所选往返距离、携带量和移速，不模拟碰撞、农田布局或整趟交付。农田距离为 0
        时，模型不体现推车移速和携带量对农田的实际收益，不能据此认定推车科技无用。
      </p>
      <p>
        仅估算持续训练：不含农田补种、住房扩建、建筑建设和研究投入；不计资源耗尽、自动赠送单位及额外资源产出。按所选单位形态已解锁计算。数据：DE Update{' '}
        {__DATA_SOURCES__.patch.build}。
      </p>
      {result.applied.length > 0 && <p>已计入采集加成：{result.applied.join('；')}</p>}
      {result.warnings.length === 0 && <p>当前方案没有额外的已知未支持机制。仍受上述训练与采集模型限制。</p>}
    </ToolFooter>
  );
}
