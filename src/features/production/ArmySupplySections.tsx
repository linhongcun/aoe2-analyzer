import { useRef } from 'react';
import type { ArmySupplyRow, ArmySupplySettings, projectArmySupply } from '../../domain/armySupply';
import { PRODUCTION_RES, type ProductionContext, type ProductionLine } from '../../domain/production';
import { RES_ZH } from '../../domain/ratings';
import { CostView, RK, StatIcon, UnitIcon } from '../../shared/ui/art';
import { PairHintLine } from '../../shared/ui/PairTrainingHint';
import { SUPPLY_COUNT_INPUT_LIMIT } from './armySupplyCodec';
import { formatProductionNumber as num } from './ProductionResources';

export type SupplyProjection = ReturnType<typeof projectArmySupply>;

const nonAppliedResearch = (status: 'done' | 'inferred-done' | 'free' | 'planned' | 'invalid') =>
  status === 'invalid' ? '账本研究待核对，供给不计入' : '供给模型无可直接带入的设置';

export function ResearchScope({
  projected,
  settings,
  editResearch,
}: {
  projected: SupplyProjection;
  settings: ArmySupplySettings;
  editResearch: (stance: ArmySupplySettings['stance'], planned?: number[]) => void;
}) {
  const { completed, planned, automatic } = projected.research;
  return (
    <section className="production-summary" aria-labelledby="army-supply-research-title">
      <h2 id="army-supply-research-title">确认科技口径</h2>
      <fieldset className="production-tech-group">
        <legend>供给方案的研究状态</legend>
        <label className="production-checkbox">
          <input type="radio" name="army-supply-stance" checked={settings.stance === 'current'} onChange={() => editResearch('current')} />
          仅按当前已完成研究
        </label>
        <label className="production-checkbox">
          <input type="radio" name="army-supply-stance" checked={settings.stance === 'plan'} onChange={() => editResearch('plan')} />
          按所选计划研究完成后估算
        </label>
        {projected.researchIssue && (
          <p className="note" role="status">
            {projected.researchIssue}
          </p>
        )}
        {settings.stance === 'plan' && projected.invalidPlan && (
          <button
            type="button"
            className="btn"
            onClick={() =>
              editResearch(
                'plan',
                settings.planned.filter((id) => projected.availablePlan.includes(id)),
              )
            }
          >
            清除不可用计划研究
          </button>
        )}
      </fieldset>
      <h3>账本 · 已完成</h3>
      {completed.length ? (
        <ul>
          {completed.map(({ entry, supported }) => (
            <li key={entry.key}>
              {entry.name} · {supported ? '可带入当前科技条件' : nonAppliedResearch(entry.status)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="note">原账本暂无已完成研究。</p>
      )}
      <h3>账本 · 计划研究</h3>
      {planned.length ? (
        <>
          <p className="note">计划项仅在选定未来口径并勾选后参与估算。形态升级由逐行确认。</p>
          {planned.map(({ entry, supported }) =>
            supported && entry.id !== null ? (
              <label key={entry.key} className="production-checkbox">
                <input
                  type="checkbox"
                  disabled={settings.stance !== 'plan'}
                  checked={settings.stance === 'plan' && settings.planned.includes(entry.id)}
                  onChange={(e) =>
                    editResearch('plan', e.target.checked ? [...settings.planned, entry.id!] : settings.planned.filter((item) => item !== entry.id))
                  }
                />
                纳入{entry.name}
              </label>
            ) : (
              <p className="note" key={entry.key}>
                {entry.name} · {nonAppliedResearch(entry.status)}
              </p>
            ),
          )}
        </>
      ) : (
        <p className="note">原账本暂无计划研究。</p>
      )}
      {automatic.length > 0 && <p className="note">原账本自动项：{automatic.map((e) => e.name).join('、')}。供给按现有模型判定自动效果。</p>}
    </section>
  );
}

export function SupplyRow({
  context,
  row,
  index,
  update,
  onCommitCount,
  line,
}: {
  context: ProductionContext;
  row: SupplyProjection['rows'][number];
  index: number;
  update: (patch: Partial<ArmySupplyRow>) => void;
  onCommitCount: () => void;
  line?: ProductionLine;
}) {
  const { original, setup, unit, buildings, issue, availableBuilding, validCount } = row;
  const composingRef = useRef(false);
  const label = `第 ${index + 1} 行`,
    id = `army-supply-row-${index}`;
  const sourceCount = /^\d+$/.test(original.qty) && Number(original.qty) >= 1 && Number(original.qty) <= 1000 ? Number(original.qty) : null;
  const spendEntries = line ? PRODUCTION_RES.map((key) => ({ key, value: line.spend[key] })).filter((item) => item.value > 0) : [];
  return (
    <article className="production-row supply-row" aria-labelledby={id + '-title'} data-testid="army-supply-row">
      <div className="supply-unit">
        {unit && <UnitIcon u={unit} />}
        <h3 id={id + '-title'}>
          <span className="num nw">{label}</span> ·{' '}
          {unit?.zh ??
            (original.unit ? (
              <>
                未知兵种形态 <span className="num nw">{original.unit}</span>
              </>
            ) : (
              '待选形态'
            ))}
        </h3>
        {sourceCount === null ? (
          <small className="note">来源数量待核对</small>
        ) : (
          <small className="note">
            来源 <span className="num nw">{sourceCount} 名</span>
          </small>
        )}
      </div>
      <label className="production-checkbox">
        <input
          type="checkbox"
          aria-label={label + ' 确认形态'}
          disabled={!buildings.length}
          checked={buildings.length > 0 && setup.confirmed}
          onChange={(e) => update({ confirmed: e.target.checked })}
        />
        确认该具体形态可训练
      </label>
      <div className="production-row-controls ds-grid-2">
        <label>
          专用生产建筑
          <select
            aria-label={label + ' 专用生产建筑'}
            aria-describedby={issue ? id + '-issue' : undefined}
            disabled={!buildings.length}
            value={availableBuilding ? setup.building : ''}
            onChange={(e) => update({ building: Number(e.target.value) })}
          >
            <option value="">请选择建筑</option>
            {buildings.map((building) => (
              <option key={building} value={building}>
                {context.core.buildingById[building]?.zh}
              </option>
            ))}
          </select>
        </label>
        <label>
          建筑座数
          <input
            id={`army-supply-count-${index}`}
            type="text"
            inputMode="numeric"
            maxLength={SUPPLY_COUNT_INPUT_LIMIT}
            aria-label={label + ' 建筑座数'}
            aria-describedby={issue ? id + '-issue' : undefined}
            aria-invalid={!!setup.count && !validCount}
            disabled={!buildings.length}
            value={setup.count}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !composingRef.current && !e.nativeEvent.isComposing) onCommitCount();
            }}
            onBlur={() => {
              composingRef.current = false;
              onCommitCount();
            }}
            onChange={(e) => update({ count: e.target.value })}
          />
        </label>
      </div>
      <p className="note" id={issue ? id + '-issue' : undefined}>
        {issue ?? '本行生产条件已确认。'}
      </p>
      {line && (
        <div className="production-line-metrics supply-line-metrics">
          <div className="production-metric-cell">
            <span className="production-metric-label">{line.trainCount > 1 ? '每对造价' : '单个造价'}</span>
            <span className="production-metric-val">
              <CostView c={line.cost} />
            </span>
          </div>
          <div className="production-metric-cell">
            <span className="production-metric-label">实际训练</span>
            <b className="production-metric-val num nw">
              {num(line.seconds)} 秒 / {line.trainCount > 1 ? '对' : '个'}
            </b>
          </div>
          <div className={`production-metric-cell${line.count > 0 ? ' is-output' : ''}`}>
            <span className="production-metric-label">产量</span>
            <strong className="production-metric-val num nw" data-testid="army-supply-rate">
              {num(line.perMinute)} 名 / 分钟
            </strong>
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
      )}
      {line && line.trainCount > 1 && (
        <PairHintLine dataT="army-supply-pair-hint">
          每次训练 <span className="num nw">{line.trainCount} 只</span>，合 <span className="num nw">{num(line.batchesPerMinute)} 对 / 分钟</span>。
        </PairHintLine>
      )}
    </article>
  );
}
