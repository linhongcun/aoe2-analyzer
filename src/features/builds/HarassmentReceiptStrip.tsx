/**
 * 外部骚扰纯实算回执条（自由推演，issue 1954 / issue 2014 / issue 2587 / issue 2620）。
 * 展示总停工村民秒、并集分段分解、7 态营地回执、等木秒数胶囊与轻切「反事实对照」链接（0 计算）。
 */
import { Fragment } from 'react';
import type { BuildHarassmentReport, GoldRelocateCampStatus, RaidShelterStatus } from '../../domain/buildHarassmentTypes';
import { formatHarassmentClock, HARASSMENT_TASK_LABELS_ZH } from '../../domain/buildHarassment';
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

function fmtCampCost(cost: { food: number; wood: number; gold: number; stone: number }): string {
  const parts: string[] = [];
  if (cost.food > 0) parts.push(`${fmt1(cost.food)} 食`);
  if (cost.wood > 0) parts.push(`${fmt1(cost.wood)} 木`);
  if (cost.gold > 0) parts.push(`${fmt1(cost.gold)} 金`);
  if (cost.stone > 0) parts.push(`${fmt1(cost.stone)} 石`);
  return parts.length ? parts.join(' ') : '0 木';
}

export function HarassmentReceiptStrip({
  report,
  replayedLockedBaseline = false,
  onJumpToHarassCf,
}: {
  report: BuildHarassmentReport;
  replayedLockedBaseline?: boolean;
  onJumpToHarassCf?: () => void;
}) {
  const ws = report.workerSeconds;
  const parts: string[] = [];
  if (ws.retreat > 0) parts.push(`撤离 ${fmt1(ws.retreat)}`);
  if (ws.shelter > 0) parts.push(`驻留 ${fmt1(ws.shelter)}`);
  if (ws.returnWalk > 0) parts.push(`返岗 ${fmt1(ws.returnWalk)}`);
  if (ws.relocate > 0) parts.push(`转场 ${fmt1(ws.relocate)}`);
  if (ws.buildCamp > 0) parts.push(`补营 ${fmt1(ws.buildCamp)}`);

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
              {onJumpToHarassCf && (
                <div className="sbx-harass-cf-jump">
                  <button
                    type="button"
                    className="sbx-cf-jump-link"
                    data-testid="sbx-jump-harass-cf"
                    onClick={onJumpToHarassCf}
                  >
                    <span>查看转次金对照</span>
                    <Icon name="arrow-right" />
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
