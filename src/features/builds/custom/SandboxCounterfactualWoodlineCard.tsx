/** 反事实对照卡 B1：林线退后与营地动作（issue 2620）。 */
import type { BuildTimeline } from '../../../domain/buildSim';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import {
  extractWoodlineCounterfactualActions,
  type WoodlineCounterfactualResult,
} from '../../../domain/sandboxCounterfactual';
import { formatCampZoneNameZh, formatWholeClockMmSs } from '../../../domain/sandboxCounterfactualMeta';
import { symmetricRound } from '../../../domain/sandboxSnapshot';
import { Icon } from '../../../shared/ui/Icon';
import type { PlannerContext } from './plannerAdapter';
import { counterfactualTitleId, type CounterfactualSlotState } from './useCounterfactualTask';

const fmtSignedInt = (val: number): string => {
  const rounded = symmetricRound(val);
  if (rounded === 0) return '0';
  return rounded > 0 ? `+${rounded.toLocaleString('en-US')}` : `−${Math.abs(rounded).toLocaleString('en-US')}`;
};

export interface SandboxCounterfactualWoodlineCardProps {
  readonly ctx: PlannerContext;
  readonly result: CustomBuildPlanResult;
  readonly timeline: BuildTimeline;
  readonly slot: CounterfactualSlotState<WoodlineCounterfactualResult>;
  readonly blocked: boolean;
  readonly knownNonComputable: boolean;
  readonly onRun: () => void;
}

export function SandboxCounterfactualWoodlineCard({
  result,
  timeline,
  slot,
  blocked,
  knownNonComputable,
  onRun,
}: SandboxCounterfactualWoodlineCardProps) {
  const mt = timeline.macroTrace;
  const obs = timeline.observationTrace;
  const horizonSec = mt?.horizonSec ?? timeline.steps.at(-1)?.doneAt ?? 0;
  const data = slot.data;
  const endZones = data?.endZones ?? mt?.woodlineEndZones ?? [];
  const actions = data?.actions ?? (obs ? extractWoodlineCounterfactualActions(obs) : []);
  const hasRefreshOrReloc = Boolean(mt && ((mt.woodlineRefreshes ?? 0) > 0 || (mt.muleRelocations ?? 0) > 0));
  const missingObs = !mt || !obs;
  const missingInputs = !result.order || !result.simOptions;
  let maxExtra = 0;
  for (const z of endZones) if (z.extraTiles > maxExtra) maxExtra = z.extraTiles;
  const maxExtraLabel = Math.round(maxExtra * 10) / 10;

  return (
    <article
      className="sbx-cf-card"
      aria-labelledby={counterfactualTitleId('woodline')}
      aria-busy={slot.status === 'loading'}
      data-testid="sbx-cf-card-woodline"
    >
      <div className="sbx-cf-card-head">
        <div>
          <h4 id={counterfactualTitleId('woodline')} tabIndex={-1} className="sbx-cf-card-title">
            <Icon name="tree-deciduous" />
            <span>林线退后与营地动作</span>
            <span className="sbx-cf-context num nw">{formatWholeClockMmSs(horizonSec)} 终点</span>
          </h4>
          <p className="sbx-cf-card-sub">同一套开局，核对自动刷新和骡车前移带来的采木差与净差。</p>
        </div>
        {!knownNonComputable && slot.status === 'idle' && (
          <button
            type="button"
            className="sbx-compare-btn"
            disabled={blocked}
            data-testid="sbx-cf-run-woodline"
            onClick={onRun}
          >
            核算林线收益
          </button>
        )}
      </div>

      {knownNonComputable && !blocked && (
        <p className="sbx-inline-status" data-testid="sbx-cf-woodline-static-reason">
          {missingObs
            ? '缺少观测记录，无法核算林线收益。请重新生成方案。'
            : missingInputs
              ? '缺少推演条件，请重新生成方案。'
              : !hasRefreshOrReloc
                ? `林线最远退 ${maxExtraLabel} 格，未触发自动刷新或骡车前移，无法归因。`
                : null}
        </p>
      )}

      {slot.status === 'loading' && (
        <p className="sbx-inline-status" role="status" aria-live="polite" data-testid="sbx-cf-loading-woodline">
          正在核算林线收益…
        </p>
      )}

      {slot.status === 'error' && (
        <div className="sbx-compare-actions">
          <p id="sbx-cf-woodline-err" className="sbx-inline-status is-warn" role="status" aria-live="polite">
            本项核算失败，原方案已保留。
          </p>
          <button type="button" className="sbx-compare-btn" aria-describedby="sbx-cf-woodline-err" disabled={blocked} onClick={onRun}>
            重试
          </button>
        </div>
      )}

      {slot.status === 'done' && data && (
        <>
          {data.status === 'missing_observation' && (
            <p className="sbx-inline-status is-warn">缺少观测记录，无法核算林线收益。请重新生成方案。</p>
          )}
          {data.status === 'endpoint_mismatch' && (
            <p className="sbx-inline-status is-warn" data-testid="sbx-cf-woodline-mismatch">
              两次推演缺少同一终点的记录，无法比较收益。
            </p>
          )}
          {data.status === 'no_refresh_or_relocate' && (
            <p className="sbx-inline-status">
              林线最远退 <span className="num nw">{maxExtraLabel}</span> 格，未触发自动刷新或骡车前移，无法归因。
            </p>
          )}
          {data.status === 'computed' && data.woodDelta !== null && data.netEcoSurplusDelta !== null && (
            <div className="ds-grid-sm" data-testid="sbx-cf-woodline-result">
              <div className="sbx-bill-metrics">
                <div className="sbx-bill-metric">
                  <span className="sbx-bill-metric-label">累计采木差（估算）</span>
                  <span className={`sbx-bill-metric-val num nw${data.woodDelta > 0 ? ' is-good' : data.woodDelta < 0 ? ' is-warn' : ''}`}>
                    {fmtSignedInt(data.woodDelta)} 木
                  </span>
                </div>
                <div className="sbx-bill-metric">
                  <span className="sbx-bill-metric-label">扣投入净差</span>
                  <span className={`sbx-bill-metric-val num nw${data.netEcoSurplusDelta > 0 ? ' is-good' : data.netEcoSurplusDelta < 0 ? ' is-warn' : ''}`}>
                    {fmtSignedInt(data.netEcoSurplusDelta)} 资
                  </span>
                </div>
              </div>
              <p className="sbx-bill-note">相对关闭自动刷新和骡车前移，保留自动增营。已计停工、铺田和人手变化。</p>
            </div>
          )}
        </>
      )}

      {(endZones.length > 0 || actions.length > 0) && (
        <div className="sbx-bill-subgrid">
          {endZones.length > 0 && (
            <div className="sbx-bill-list-box">
              <h5>终点林区</h5>
              <table className="sbx-cf-zone-table" data-testid="sbx-cf-woodline-zones">
                <thead>
                  <tr>
                    <th scope="col">林区</th>
                    <th scope="col">当前</th>
                    <th scope="col">峰值</th>
                    <th scope="col">曾重置</th>
                  </tr>
                </thead>
                <tbody>
                  {endZones.map((z) => (
                    <tr key={`zone-${z.zoneIndex}-${z.campId}`}>
                      <td>{formatCampZoneNameZh(z.zoneIndex, 'wood')}</td>
                      <td><span className="num nw">{Math.round(z.extraTiles * 10) / 10} 格</span></td>
                      <td><span className="num nw">{Math.round(z.peakExtraTiles * 10) / 10} 格</span></td>
                      <td>{z.wasReset ? '是' : '否'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {actions.length > 0 && (
            <div className="sbx-bill-list-box">
              <h5>营地动作 · 按观测时刻</h5>
              <ul className="sbx-bill-list" data-testid="sbx-cf-woodline-actions">
                {actions.map((a) => (
                  <li key={a.key}>
                    <span><span className="num nw">{a.clockMmSs}</span> {a.kindLabelZh}</span>
                    <span className="nw">{a.zoneNameZh}</span>
                  </li>
                ))}
              </ul>
              <p className="sbx-bill-note">前移指骡车开始移动，增营和刷新按扣费时刻记录。</p>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
