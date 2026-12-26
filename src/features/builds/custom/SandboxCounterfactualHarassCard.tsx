/** 反事实对照卡 B3：12:00 转次金「补营与回 TC 交金」（issue 2620）。 */
import type { GoldRelocateReceipt } from '../../../domain/buildHarassmentTypes';
import { formatHarassmentClock } from '../../../domain/buildHarassment';
import type { HarassmentGoldCompareResult } from '../../../domain/sandboxCounterfactual';
import { classifyGoldRelocateCompareEntry } from '../../../domain/sandboxCounterfactualMeta';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { Icon } from '../../../shared/ui/Icon';
import { counterfactualTitleId, type CounterfactualSlotState } from './useCounterfactualTask';

const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');
const fmt1Fixed = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
const fmtSignedDelta = (diff: number, unit: string) => {
  const r = Math.round(diff);
  if (r === 0) return '相同';
  return r > 0 ? `+${r.toLocaleString('en-US')} ${unit}` : `−${Math.abs(r).toLocaleString('en-US')} ${unit}`;
};

export interface SandboxCounterfactualHarassCardProps {
  readonly receipt: GoldRelocateReceipt;
  readonly preservedOtherLabelZh: string | null;
  readonly slot: CounterfactualSlotState<HarassmentGoldCompareResult>;
  readonly blocked: boolean;
  readonly onRun: () => void;
  readonly onApplyStrategy?: (strategy: 'build_camp' | 'walk_tc') => void;
  readonly onReturnConfig?: () => void;
}

export function SandboxCounterfactualHarassCard({
  receipt,
  preservedOtherLabelZh,
  slot,
  blocked,
  onRun,
  onApplyStrategy,
  onReturnConfig,
}: SandboxCounterfactualHarassCardProps) {
  const entry = classifyGoldRelocateCompareEntry(receipt);
  const isShortCircuit = entry === 'short_circuit_unbuilt' || entry === 'no_relocation';
  const btnLabel =
    entry === 'primary_build_vs_tc' || entry === 'secondary_build_vs_tc' ? '对比不补营回 TC' : '对比补营';
  const data = slot.data;
  const clockZh = formatHarassmentClock(receipt.atSec);
  const keepLine = preservedOtherLabelZh
    ? `保留 ${preservedOtherLabelZh}，单独比较转次金后的交金方式。`
    : '保留其他条件，只比较转次金后的交金方式。';

  return (
    <article
      className="sbx-cf-card"
      aria-labelledby={counterfactualTitleId('harassment_gold')}
      aria-busy={slot.status === 'loading'}
      data-testid="sbx-cf-card-harassment_gold"
    >
      <div className="sbx-cf-card-head">
        <div>
          <h4 id={counterfactualTitleId('harassment_gold')} tabIndex={-1} className="sbx-cf-card-title">
            <Icon name="shield-half" />
            <span>补营与回 TC 交金</span>
            <span className="sbx-cf-context num nw">{clockZh} 转次金</span>
          </h4>
          <p className="sbx-cf-card-sub">{keepLine}</p>
        </div>
        {!isShortCircuit && slot.status === 'idle' && (
          <button
            type="button"
            className={`sbx-compare-btn${entry === 'primary_build_vs_tc' ? ' is-primary' : ''}`}
            disabled={blocked}
            data-testid="harass-gr-compare-btn"
            onClick={onRun}
          >
            {btnLabel}
          </button>
        )}
      </div>

      {!isShortCircuit && receipt.campStrategy === 'build_camp' && receipt.campWaitResourceSec > 0 && slot.status === 'idle' && (
        <p className="sbx-inline-status">
          本局等木 <span className="num nw">{fmt1Fixed(receipt.campWaitResourceSec)}s</span>，可对照直接回城镇中心交金。
        </p>
      )}

      {isShortCircuit && (
        <p
          className={`sbx-inline-status${entry === 'short_circuit_unbuilt' ? ' is-warn' : ''}`}
          data-testid={entry === 'short_circuit_unbuilt' ? 'harass-gr-short-circuit' : 'harass-gr-no-relocation'}
        >
          {receipt.campStatus === 'unbuilt_insufficient_resources'
            ? '木材不足，全程未能建营。金农已按回 TC 交金执行，无需重复对照。'
            : receipt.campStatus === 'unbuilt_no_miners'
              ? '转场时无金农到场，无法对照。'
              : '转次金晚于模拟终点，未发生转场。'}
        </p>
      )}

      {slot.status === 'loading' && (
        <p className="sbx-inline-status" role="status" aria-live="polite" data-testid="sbx-cf-loading-harass">
          正在对比交金方式…
        </p>
      )}

      {slot.status === 'error' && (
        <div className="sbx-compare-actions">
          <p id="harass-gr-err" className="sbx-inline-status is-warn" role="status" aria-live="polite">
            本项核算失败，原方案已保留。
          </p>
          <button type="button" className="sbx-compare-btn" aria-describedby="harass-gr-err" disabled={blocked} onClick={onRun}>
            重试
          </button>
        </div>
      )}

      {slot.status === 'done' && data && data.status === 'identical_unbuilt' && (
        <p className="sbx-inline-status is-warn" role="status" aria-live="polite" data-testid="harass-gr-identical">
          {data.identicalMessageZh}
        </p>
      )}

      {slot.status === 'done' && data && (data.status === 'infeasible' || data.status === 'missing_receipt') && (
        <div className="sbx-compare-actions">
          <p className="sbx-inline-status is-warn" role="status" aria-live="polite">
            {data.status === 'infeasible' ? '另一方案不可行，无法对照。' : '缺少转次金回执，无法对照。'}
          </p>
          {onReturnConfig && (
            <button type="button" className="sbx-compare-btn" onClick={onReturnConfig}>
              修改配置
            </button>
          )}
        </div>
      )}

      {slot.status === 'done' && data && data.status === 'ok' && data.alternative && (() => {
        const cur = data.current;
        const alt = data.alternative;
        const comparableTime = cur.timeLabelZh === alt.timeLabelZh;
        const timeDelta =
          comparableTime && cur.timeSec !== null && alt.timeSec !== null
            ? Math.round((alt.timeSec - cur.timeSec) * 10) / 10
            : null;
        const timeDeltaText = !comparableTime
          ? '不可比'
          : timeDelta === null
            ? '未记录'
            : Math.abs(timeDelta) <= 0.05
              ? '相同'
              : timeDelta < 0
                ? `早 ${Math.abs(timeDelta).toFixed(1)}s`
                : `晚 ${Math.abs(timeDelta).toFixed(1)}s`;
        const vilDelta = cur.villagers !== null && alt.villagers !== null ? alt.villagers - cur.villagers : null;
        const netCur = data.hasMacroLedger ? cur.netEcoSurplus : cur.stockTotal;
        const netAlt = data.hasMacroLedger ? alt.netEcoSurplus : alt.stockTotal;
        const netDelta = netCur !== null && netAlt !== null ? netAlt - netCur : null;
        const altTargetPhrase = alt.strategy === 'walk_tc' ? '回 TC 交金' : '补营';
        const keepPhrase = data.preservedOtherLabelZh ? `保留 ${data.preservedOtherLabelZh}` : '保留其他条件';
        return (
          <div className="sbx-cf-result-grid" data-testid="harass-gr-compare-result">
            <div className="sbx-cf-table-col">
              <table className="sbx-compare-table is-harass">
                <thead>
                  <tr>
                    <th scope="col">指标</th>
                    <th scope="col">{cur.strategyLabelZh}</th>
                    <th scope="col">{alt.strategyLabelZh}</th>
                    <th scope="col">变化</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{comparableTime ? cur.timeLabelZh : `${cur.timeLabelZh} / ${alt.timeLabelZh}`}</td>
                    <td><span className="num nw">{cur.timeSec !== null ? formatSandboxClock(cur.timeSec) : '未记录'}</span></td>
                    <td><span className="num nw">{alt.timeSec !== null ? formatSandboxClock(alt.timeSec) : '未记录'}</span></td>
                    <td className={timeDelta !== null && timeDelta < -0.05 ? 'sbx-compare-delta-good' : timeDelta !== null && timeDelta > 0.05 ? 'sbx-compare-delta-warn' : undefined}>
                      <span className="num nw">{timeDeltaText}</span>
                    </td>
                  </tr>
                  <tr>
                    <td>终点村民</td>
                    <td><span className="num nw">{cur.villagers !== null ? `${cur.villagers} 民` : '未记录'}</span></td>
                    <td><span className="num nw">{alt.villagers !== null ? `${alt.villagers} 民` : '未记录'}</span></td>
                    <td><span className="num nw">{vilDelta === null ? '未记录' : vilDelta === 0 ? '相同' : fmtSignedDelta(vilDelta, '民')}</span></td>
                  </tr>
                  {data.hasMacroLedger && (
                    <tr>
                      <td>累计采集</td>
                      <td><span className="num nw">{cur.gatheredTotal !== null ? fmtInt(cur.gatheredTotal) : '未记录'}</span></td>
                      <td><span className="num nw">{alt.gatheredTotal !== null ? fmtInt(alt.gatheredTotal) : '未记录'}</span></td>
                      <td>
                        <span className="num nw">
                          {cur.gatheredTotal !== null && alt.gatheredTotal !== null ? fmtSignedDelta(alt.gatheredTotal - cur.gatheredTotal, '资') : '未记录'}
                        </span>
                      </td>
                    </tr>
                  )}
                  {data.hasMacroLedger && (
                    <tr>
                      <td>经济投入</td>
                      <td><span className="num nw">{cur.spentEcoTotal !== null ? fmtInt(cur.spentEcoTotal) : '未记录'}</span></td>
                      <td><span className="num nw">{alt.spentEcoTotal !== null ? fmtInt(alt.spentEcoTotal) : '未记录'}</span></td>
                      <td>
                        <span className="num nw">
                          {cur.spentEcoTotal !== null && alt.spentEcoTotal !== null ? fmtSignedDelta(alt.spentEcoTotal - cur.spentEcoTotal, '资') : '未记录'}
                        </span>
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td>{data.hasMacroLedger ? '扣投入净余' : '可用库存'}</td>
                    <td><span className="num nw">{netCur !== null ? fmtInt(netCur) : '未记录'}</span></td>
                    <td><span className="num nw">{netAlt !== null ? fmtInt(netAlt) : '未记录'}</span></td>
                    <td className={netDelta !== null && Math.round(netDelta) > 0 ? 'sbx-compare-delta-good' : netDelta !== null && Math.round(netDelta) < 0 ? 'sbx-compare-delta-warn' : undefined}>
                      <span className="num nw">{netDelta !== null ? fmtSignedDelta(netDelta, '资') : '未记录'}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="sbx-cf-side-col">
              {!data.hasMacroLedger && (
                <p className="sbx-inline-status">
                  未记录完整采集与投入，仅列各自终点可用库存，无法比较净余。
                  {cur.endSec !== null && alt.endSec !== null && (
                    <> 终点：<span className="num nw">{formatSandboxClock(cur.endSec)}</span> / <span className="num nw">{formatSandboxClock(alt.endSec)}</span>。</>
                  )}
                </p>
              )}
              {comparableTime && data.spendExplainZh && (
                <p className="sbx-inline-status" role="status" aria-live="polite">{data.spendExplainZh}</p>
              )}
              <p className="sbx-bill-note">变化为{alt.strategyLabelZh}减{cur.strategyLabelZh}，资源以资为单位，先做差再取整。</p>
              <p className="sbx-bill-note">仅改为{altTargetPhrase}并重算，{keepPhrase}。</p>
              {data.canApply && onApplyStrategy && (
                <div className="sbx-compare-actions">
                  <button
                    type="button"
                    className="sbx-compare-btn is-primary"
                    data-testid="harass-gr-apply-btn"
                    disabled={blocked}
                    onClick={() => onApplyStrategy(alt.strategy)}
                  >
                    改用此应对
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </article>
  );
}
