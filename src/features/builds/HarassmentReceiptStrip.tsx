/**
 * 外部骚扰实算回执条（自由推演，issue 1954 / issue 2014 / issue 2587）。
 * 展示总停工村民秒、并集分段分解、7 态营地回执与「转次金：补营 vs 回 TC」按需并排对照。
 */
import { Fragment, useEffect, useRef, useState } from 'react';
import type { BuildHarassmentReport, GoldRelocateCampStatus, GoldRelocateReceipt, RaidShelterStatus } from '../../domain/buildHarassmentTypes';
import { formatHarassmentClock, HARASSMENT_TASK_LABELS_ZH } from '../../domain/buildHarassment';
import type { BuildTimeline } from '../../domain/buildSim';
import type { CustomBuildPlanResult, CustomBuildPlannerContext } from '../../domain/customBuildPlanner';
import {
  classifyGoldRelocateCompareEntry,
  runHarassmentGoldCompare,
  type HarassmentGoldCompareResult,
} from '../../domain/sandboxCounterfactual';
import { formatSandboxClock } from '../../domain/sandboxDuelCore';
import { Icon } from '../../shared/ui/Icon';
import { mmss } from './timelineModel';

const RAID_STATUS_BADGE: Record<RaidShelterStatus, { readonly label: string; readonly cls: string }> = {
  executed: { label: '已执行', cls: 'is-good' },
  clamped: { label: '人数夹紧', cls: 'is-warn' },
  zero_eligible: { label: '0 人在岗', cls: 'is-neutral' },
  skipped_zero: { label: '零值跳过', cls: 'is-neutral' },
  after_sim_end: { label: '晚于模拟终点', cls: 'is-neutral' },
};

const CAMP_STATUS_BADGE: Record<GoldRelocateCampStatus, { readonly label: string; readonly cls: string }> = {
  completed: { label: '已补建新营', cls: 'is-good' },
  completed_after_wait: { label: '等木后建成', cls: 'is-warn' },
  building_incomplete: { label: '模拟结束时尚在施工', cls: 'is-warn' },
  unbuilt_insufficient_resources: { label: '资源不足未建营', cls: 'is-bad' },
  unbuilt_no_miners: { label: '无金农未建营', cls: 'is-neutral' },
  walk_tc: { label: '不补营回 TC', cls: 'is-neutral' },
  after_sim_end: { label: '晚于模拟终点', cls: 'is-neutral' },
};

const fmt1 = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};
const fmt1Fixed = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
const fmt3 = (n: number) => {
  const r = Math.round(n * 1000) / 1000;
  return Number.isInteger(r) ? String(r) : String(r);
};
const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');
const fmtSignedDelta = (diff: number, unit: string) => {
  const r = Math.round(diff);
  if (r === 0) return '相同';
  return r > 0 ? `+${r.toLocaleString('en-US')} ${unit}` : `−${Math.abs(r).toLocaleString('en-US')} ${unit}`;
};

function fmtCampCost(cost: { food: number; wood: number; gold: number; stone: number }): string {
  const parts: string[] = [];
  if (cost.food > 0) parts.push(`${fmt1(cost.food)} 食`);
  if (cost.wood > 0) parts.push(`${fmt1(cost.wood)} 木`);
  if (cost.gold > 0) parts.push(`${fmt1(cost.gold)} 金`);
  if (cost.stone > 0) parts.push(`${fmt1(cost.stone)} 石`);
  return parts.length ? parts.join(' ') : '0 木';
}

function GoldRelocateCompareSlot({
  rec,
  ctx,
  result,
  timeline,
  cacheKey,
  blocked,
  onApplyStrategy,
  onReturnConfig,
}: {
  readonly rec: GoldRelocateReceipt;
  readonly ctx: CustomBuildPlannerContext;
  readonly result: CustomBuildPlanResult;
  readonly timeline: BuildTimeline;
  readonly cacheKey: string;
  readonly blocked: boolean;
  readonly onApplyStrategy?: (strategy: 'build_camp' | 'walk_tc') => void;
  readonly onReturnConfig?: () => void;
}) {
  const entry = classifyGoldRelocateCompareEntry(rec);
  const reqIdRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const [state, setState] = useState<{
    readonly key: string;
    readonly status: 'idle' | 'loading' | 'done' | 'error';
    readonly data: HarassmentGoldCompareResult | null;
  }>({ key: cacheKey, status: 'idle', data: null });

  const active = !blocked && state.key === cacheKey ? state : { key: cacheKey, status: 'idle' as const, data: null };

  useEffect(() => {
    return () => {
      reqIdRef.current += 1;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [cacheKey, blocked]);

  if (entry === 'short_circuit_unbuilt') {
    return (
      <div className="sbx-harass-compare-slot" data-testid="harass-gr-short-circuit">
        <p className="sbx-inline-status is-warn">木材不足，全程未能建营，金农已按回 TC 交金执行（与不补营方案一致）。</p>
      </div>
    );
  }
  if (entry === 'no_relocation') {
    return (
      <div className="sbx-harass-compare-slot" data-testid="harass-gr-no-relocation">
        <p className="sbx-inline-status">
          {rec.campStatus === 'unbuilt_no_miners' ? '无金农未建营。本条事件未发生转场。' : '晚于模拟终点。本条事件未发生转场。'}
        </p>
      </div>
    );
  }

  const trigger = () => {
    if (blocked || active.status === 'loading') return;
    const myReq = ++reqIdRef.current;
    const myKey = cacheKey;
    setState({ key: myKey, status: 'loading', data: null });
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (reqIdRef.current !== myReq) return;
        try {
          const out = runHarassmentGoldCompare({ ctx, result, timeline, receipt: rec });
          if (reqIdRef.current !== myReq) return;
          setState({ key: myKey, status: 'done', data: out });
        } catch {
          if (reqIdRef.current !== myReq) return;
          setState({ key: myKey, status: 'error', data: null });
        }
      });
    });
  };

  const inviteText =
    entry === 'primary_build_vs_tc'
      ? '等木已达 30 秒，可对照直接回 TC 交金。'
      : entry === 'secondary_build_vs_tc'
        ? '新营已建成，可与直接回 TC 对照。'
        : '可按相同条件试算补营。';
  const btnLabel =
    entry === 'primary_build_vs_tc'
      ? '对比不补营回 TC'
      : entry === 'secondary_build_vs_tc'
        ? '对比回 TC'
        : '对比补建新营';

  const data = active.data;
  return (
    <div className="sbx-harass-compare-slot" aria-busy={active.status === 'loading'} data-testid="harass-gr-compare-slot">
      {active.status === 'idle' && (
        <div className="sbx-harass-compare-invite">
          <span>{blocked ? '配置已更改，请重新生成方案。' : inviteText}</span>
          <button
            type="button"
            className={`sbx-compare-btn${entry === 'primary_build_vs_tc' ? ' is-primary' : ''}`}
            disabled={blocked}
            data-testid="harass-gr-compare-btn"
            onClick={trigger}
          >
            {btnLabel}
          </button>
        </div>
      )}

      {active.status === 'loading' && (
        <p className="sbx-inline-status" role="status" aria-live="polite">正在对比两种应对…</p>
      )}

      {active.status === 'error' && (
        <div className="sbx-compare-actions">
          <p id="harass-gr-err" className="sbx-inline-status is-warn" role="status" aria-live="polite">核算失败。请重试。</p>
          <button type="button" className="sbx-compare-btn" aria-describedby="harass-gr-err" onClick={trigger}>重试</button>
        </div>
      )}

      {active.status === 'done' && data && data.status === 'identical_unbuilt' && (
        <p className="sbx-inline-status is-warn" role="status" aria-live="polite" data-testid="harass-gr-identical">
          {data.identicalMessageZh}
        </p>
      )}

      {active.status === 'done' && data && (data.status === 'infeasible' || data.status === 'missing_receipt') && (
        <div className="sbx-compare-actions">
          <p className="sbx-inline-status is-warn" role="status" aria-live="polite">
            {data.status === 'infeasible' ? '对比方案不可行。请调整骚扰设置。' : '缺少观测记录，暂无法核算。'}
          </p>
          {onReturnConfig && (
            <button type="button" className="sbx-compare-btn" onClick={onReturnConfig}>返回配置</button>
          )}
        </div>
      )}

      {active.status === 'done' && data && data.status === 'ok' && data.alternative && (() => {
        const cur = data.current;
        const alt = data.alternative;
        const timeDelta = cur.timeSec !== null && alt.timeSec !== null ? Math.round((alt.timeSec - cur.timeSec) * 10) / 10 : null;
        const timeDeltaText =
          timeDelta === null ? '—' : Math.abs(timeDelta) <= 0.05 ? '同时' : timeDelta < 0 ? `早 ${Math.abs(timeDelta).toFixed(1)}s` : `晚 ${Math.abs(timeDelta).toFixed(1)}s`;
        const vilDelta = cur.villagers !== null && alt.villagers !== null ? alt.villagers - cur.villagers : null;
        const netCur = data.hasMacroLedger ? cur.netEcoSurplus : cur.stockTotal;
        const netAlt = data.hasMacroLedger ? alt.netEcoSurplus : alt.stockTotal;
        const netDelta = netCur !== null && netAlt !== null ? netAlt - netCur : null;
        return (
          <div className="ds-grid-sm" data-testid="harass-gr-compare-result">
            <table className="sbx-compare-table is-harass">
              <thead>
                <tr>
                  <th scope="col">转次金应对</th>
                  <th scope="col">当前 · {cur.strategyLabelZh}</th>
                  <th scope="col">对比 · {alt.strategyLabelZh}</th>
                  <th scope="col">{alt.strategyLabelZh}相对{cur.strategyLabelZh}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{cur.timeLabelZh}</td>
                  <td><span className="num nw">{cur.timeSec !== null ? formatSandboxClock(cur.timeSec) : '—'}</span></td>
                  <td><span className="num nw">{alt.timeSec !== null ? formatSandboxClock(alt.timeSec) : '—'}</span></td>
                  <td className={timeDelta !== null && timeDelta < -0.05 ? 'sbx-compare-delta-good' : timeDelta !== null && timeDelta > 0.05 ? 'sbx-compare-delta-warn' : undefined}>
                    <span className="num nw">{timeDeltaText}</span>
                  </td>
                </tr>
                <tr>
                  <td>终点村民</td>
                  <td><span className="num nw">{cur.villagers !== null ? `${cur.villagers} 民` : '缺数据'}</span></td>
                  <td><span className="num nw">{alt.villagers !== null ? `${alt.villagers} 民` : '缺数据'}</span></td>
                  <td><span className="num nw">{vilDelta === null ? '—' : vilDelta === 0 ? '相同' : fmtSignedDelta(vilDelta, '民')}</span></td>
                </tr>
                {data.hasMacroLedger && cur.gatheredTotal !== null && alt.gatheredTotal !== null && (
                  <tr>
                    <td>累计总采集</td>
                    <td><span className="num nw">{fmtInt(cur.gatheredTotal)}</span></td>
                    <td><span className="num nw">{fmtInt(alt.gatheredTotal)}</span></td>
                    <td><span className="num nw">{fmtSignedDelta(alt.gatheredTotal - cur.gatheredTotal, '资')}</span></td>
                  </tr>
                )}
                <tr>
                  <td>{data.hasMacroLedger ? '扣投入净余' : '可用库存'}</td>
                  <td><span className="num nw">{netCur !== null ? fmtInt(netCur) : '缺数据'}</span></td>
                  <td><span className="num nw">{netAlt !== null ? fmtInt(netAlt) : '缺数据'}</span></td>
                  <td className={netDelta !== null && Math.round(netDelta) > 0 ? 'sbx-compare-delta-good' : netDelta !== null && Math.round(netDelta) < 0 ? 'sbx-compare-delta-warn' : undefined}>
                    <span className="num nw">{netDelta !== null ? fmtSignedDelta(netDelta, '资') : '—'}</span>
                  </td>
                </tr>
              </tbody>
            </table>
            {!data.hasMacroLedger && (
              <p className="sbx-inline-status">未延展，按各方案终点的食、木、金、石可用库存合计。</p>
            )}
            {data.spendExplainZh && (
              <p className="sbx-inline-status" role="status" aria-live="polite">{data.spendExplainZh}</p>
            )}
            <div className="sbx-compare-actions">
              <span className="sbx-inline-status">
                {data.preservedOtherLabelZh ? `仅更改转次金应对，保留 ${data.preservedOtherLabelZh}。` : '仅更改转次金应对。'}
              </span>
              {data.canApply && onApplyStrategy && (
                <button
                  type="button"
                  className="sbx-compare-btn is-primary"
                  data-testid="harass-gr-apply-btn"
                  onClick={() => onApplyStrategy(alt.strategy)}
                >
                  改用此应对
                </button>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export function HarassmentReceiptStrip({
  report,
  replayedLockedBaseline = false,
  ctx,
  result,
  timeline,
  resultGeneration = 0,
  configKey = '',
  blocked = false,
  onApplyGoldRelocateStrategy,
  onReturnConfig,
}: {
  report: BuildHarassmentReport;
  replayedLockedBaseline?: boolean;
  ctx?: CustomBuildPlannerContext;
  result?: CustomBuildPlanResult;
  timeline?: BuildTimeline;
  resultGeneration?: number;
  configKey?: string;
  blocked?: boolean;
  onApplyGoldRelocateStrategy?: (strategy: 'build_camp' | 'walk_tc') => void;
  onReturnConfig?: () => void;
}) {
  const ws = report.workerSeconds;
  const parts: string[] = [];
  if (ws.retreat > 0) parts.push(`撤离 ${fmt1(ws.retreat)}`);
  if (ws.shelter > 0) parts.push(`驻留 ${fmt1(ws.shelter)}`);
  if (ws.returnWalk > 0) parts.push(`返岗 ${fmt1(ws.returnWalk)}`);
  if (ws.relocate > 0) parts.push(`转场 ${fmt1(ws.relocate)}`);
  if (ws.buildCamp > 0) parts.push(`补营 ${fmt1(ws.buildCamp)}`);
  const cacheKey = `${resultGeneration}|${configKey}`;

  return (
    <section className="sbx-harass-receipt ds-grid-2-sm" aria-label="外部骚扰实算回执" data-testid="harass-receipt-strip">
      <div className="sbx-harass-receipt-head ds-row-wrap">
        <h3 className="sbx-harass-receipt-title ds-row-sm ds-title-sm">
          <Icon name="shield-half" />
          <span>外部骚扰实算回执</span>
        </h3>
        <span className="sbx-receipt-pill is-warn num nw" data-testid="harass-total-vil-sec">
          停工总工时 {fmt1(ws.total)} 村民秒
        </span>
        {replayedLockedBaseline && (
          <span className="sbx-receipt-pill is-link nw" data-testid="harass-locked-baseline-badge">
            锁定无骚扰基线流程重放
          </span>
        )}
      </div>

      {parts.length > 0 && (
        <p className="sbx-receipt-breakdown ds-text2-xs">
          停工工时分解（按并集去重实算，单位：村民秒）：
          {parts.map((part, idx) => (
            <Fragment key={part}>
              {idx > 0 ? ' + ' : ''}
              <span className="num nw">{part}</span>
            </Fragment>
          ))}{' '}
          = <strong className="num nw">{fmt1(ws.total)} 村民秒</strong>
        </p>
      )}

      <ul className="sbx-receipt-items ds-list-reset">
        {report.receipts.map((rec, i) => {
          if (rec.type === 'raid_shelter') {
            const badge = RAID_STATUS_BADGE[rec.status];
            const taskZh = HARASSMENT_TASK_LABELS_ZH[rec.task];
            return (
              <li key={`rs-${rec.inputIndex}-${i}`} className="sbx-receipt-item ds-surface-2" data-testid={`harass-receipt-item-${i}`}>
                <div className="sbx-receipt-item-top ds-row-wrap">
                  <span className={`sbx-receipt-pill ${badge.cls} nw`}>{badge.label}</span>
                  <strong>
                    <span className="num nw">{formatHarassmentClock(rec.atSec)}</span> {taskZh}停采躲 TC：实际{' '}
                    <span className="num nw">{rec.actualCount} 人</span>（请求 <span className="num nw">{rec.requestedCount} 人</span> · 合资格{' '}
                    <span className="num nw">{rec.eligibleCount} 人</span>）
                  </strong>
                  {rec.overlapMerged && <span className="sbx-receipt-pill is-warn nw">重叠合并延长</span>}
                </div>
                <p className="sbx-receipt-item-note">
                  {rec.status === 'executed' || rec.status === 'clamped' ? (
                    <>
                      单人往返+驻留：<span className="num nw">{fmt1(rec.retreatSecPerWorker)} 秒</span> +{' '}
                      <span className="num nw">{fmt1(rec.shelterSecPerWorker)} 秒</span> + <span className="num nw">{fmt1(rec.returnSecPerWorker)} 秒</span>
                      （复采约 <span className="num nw">{mmss(rec.windowEndSec)}</span>）
                      {rec.depositedOnArrival > 1e-6 && (
                        <>；抵 TC 守恒入账 <span className="num nw">{fmt3(rec.depositedOnArrival)}</span></>
                      )}
                      {rec.clampReasonZh ? `；${rec.clampReasonZh}` : ''}
                    </>
                  ) : (
                    (rec.clampReasonZh ?? '本条事件未产生有效停采窗口。')
                  )}
                </p>
              </li>
            );
          }

          const badge = CAMP_STATUS_BADGE[rec.campStatus];
          const siteZh = rec.distances.isOutsideWallThirdGold ? '墙外三金' : rec.distances.targetSite === 'third' ? '三金' : '次金';
          const showWaitWood = rec.campStrategy === 'build_camp' && rec.campWaitResourceSec > 0;
          return (
            <li key={`gr-${rec.inputIndex}-${i}`} className="sbx-receipt-item ds-surface-2" data-testid={`harass-receipt-item-${i}`}>
              <div className="sbx-receipt-item-top ds-row-wrap">
                <span className={`sbx-receipt-pill ${badge.cls} nw`}>{badge.label}</span>
                {showWaitWood && (
                  <span className="sbx-receipt-pill is-warn num nw" data-testid="harass-wait-wood-pill">
                    等木 {fmt1Fixed(rec.campWaitResourceSec)}s
                  </span>
                )}
                <strong>
                  <span className="num nw">{formatHarassmentClock(rec.atSec)}</span> 主金被压转{siteZh}（
                  {rec.campStrategy === 'build_camp' ? `补建${rec.campBuildingNameZh}` : '不补营回 TC'}）：即刻转场{' '}
                  <span className="num nw">{rec.relocatedMiners} 人</span>
                </strong>
                {rec.delayedToFirstArrival && <span className="sbx-receipt-pill is-link nw">延迟至首金农到场</span>}
              </div>
              <p className="sbx-receipt-item-note">
                {showWaitWood && <>等木期间，金农先回 TC 交金。 · </>}
                单程距离：次金回 TC <span className="num nw">{fmt1(rec.distances.secondaryGoldToTcTiles)} 格</span>（{rec.distances.secondarySourceLabelZh}）·
                转场 <span className="num nw">{fmt1(rec.distances.relocateWalkTiles)} 格</span>（{rec.distances.relocateSourceLabelZh}）
                {rec.carriedPreservedGold > 1e-6 && (
                  <>；携出旧金守恒 <span className="num nw">{fmt3(rec.carriedPreservedGold)} 金</span></>
                )}
                {rec.campPaid && (
                  <>
                    ；已扣费 <span className="num nw">{fmtCampCost(rec.campCost)}</span>
                    {rec.campCompletedAt !== null && (
                      <>，约 <span className="num nw">{mmss(rec.campCompletedAt)}</span> 竣工</>
                    )}
                    {rec.campPopAdded > 0 && (
                      <>（<span className="num nw">+{rec.campPopAdded} 人口</span>）</>
                    )}
                  </>
                )}
                {rec.outsideThirdGoldMinedGross > 1e-6 && (
                  <>；墙外三金实采 <span className="num nw">{Math.round(rec.outsideThirdGoldMinedGross)} 金</span>（不扣墙内上限）</>
                )}
                {rec.unbuiltReasonZh ? `；${rec.unbuiltReasonZh}` : ''}
              </p>
              {ctx && result && timeline && (
                <GoldRelocateCompareSlot
                  rec={rec}
                  ctx={ctx}
                  result={result}
                  timeline={timeline}
                  cacheKey={cacheKey}
                  blocked={blocked}
                  onApplyStrategy={onApplyGoldRelocateStrategy}
                  onReturnConfig={onReturnConfig}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
