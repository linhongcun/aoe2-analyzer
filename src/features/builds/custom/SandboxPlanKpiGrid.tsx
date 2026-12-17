/** 页头四格核心 KPI：点击/到达目标时代、情境化第三格与末期分配；保留既有定位 data-testid。 */
import type { ReactNode } from 'react';
import type { TimelineSeriesSample } from '../../../domain/buildSimTimelineSeries';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxMilestoneItem } from '../../../domain/sandboxReadingModel';
import { StatIcon } from '../../../shared/ui/art';

const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');
const RES4 = [
  ['food', '食物'],
  ['wood', '木材'],
  ['gold', '黄金'],
  ['stone', '石料'],
] as const;

function KpiButton({
  testId,
  label,
  primary,
  current,
  atSec,
  emptyText = '未取得',
  onJump,
  children,
}: {
  readonly testId: string;
  readonly label: string;
  readonly primary?: boolean;
  readonly current?: boolean;
  readonly atSec: number | null;
  readonly emptyText?: string;
  readonly onJump: (sec: number) => void;
  readonly children: ReactNode;
}) {
  const cls = `sbx-kpi-cell${primary ? ' is-primary' : ''}${current ? ' is-current' : ''}`;
  const inner = (
    <>
      {current && <span className="sbx-kpi-current-dot" aria-hidden="true" />}
      <span className="sbx-kpi-label">{label}</span>
      {children}
    </>
  );
  if (atSec === null) {
    return (
      <div className={`${cls} is-empty`} data-testid={testId}>
        {inner}
        <strong className="sbx-kpi-main num nw">{emptyText}</strong>
      </div>
    );
  }
  return (
    <button type="button" className={cls} data-testid={testId} onClick={() => onJump(atSec)}>
      {inner}
    </button>
  );
}

export function SandboxPlanKpiGrid({
  milestones,
  clickSample,
  reachSample,
  endSample,
  effectiveEndSec,
  hasMilitaryLine,
  firstUnitZh,
  lastCombatUnitAt,
  activeSec,
  onJump,
}: {
  readonly milestones: readonly SandboxMilestoneItem[];
  readonly clickSample: TimelineSeriesSample | null;
  readonly reachSample: TimelineSeriesSample | null;
  readonly endSample: TimelineSeriesSample | null;
  readonly effectiveEndSec: number;
  readonly hasMilitaryLine: boolean;
  readonly firstUnitZh: string | null;
  readonly lastCombatUnitAt: number | null;
  readonly activeSec: number;
  readonly onJump: (sec: number) => void;
}) {
  const byId = new Map(milestones.map((item) => [item.id, item]));
  const click = byId.get('click_age') ?? null;
  const reach = byId.get('reach_age') ?? null;
  const first = byId.get('first_unit') ?? null;
  const end = byId.get('end') ?? null;
  const endAllocation = endSample?.villagers ?? { food: 0, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 };
  const ungathered = endAllocation.build + endAllocation.harassed + endAllocation.idle;
  const thirdIsMilitary = hasMilitaryLine && first;
  const isCurrent = (item: SandboxMilestoneItem | null | undefined) => Boolean(item?.atSec !== null && item?.atSec !== undefined && Math.abs(activeSec - item.atSec) <= 0.05);

  return (
    <div className="sbx-kpi-grid" data-testid="sbx-kpi-grid">
      <KpiButton testId="sbx-ms-click_age" label={click?.labelZh ?? '点击目标时代'} primary current={isCurrent(click)} atSec={click?.atSec ?? null} emptyText={click?.emptyTextZh ?? '未点击'} onJump={onJump}>
        {click?.atSec !== null && click?.atSec !== undefined && (
          <>
            <strong className="sbx-kpi-main num nw">{formatSandboxClock(click.atSec)}</strong>
            {clickSample && <span className="sbx-kpi-sub num nw">{fmtInt(clickSample.aliveVillagers)} 村民</span>}
          </>
        )}
      </KpiButton>

      <KpiButton testId="sbx-ms-reach_age" label={reach?.labelZh ?? '到达目标时代'} current={isCurrent(reach)} atSec={reach?.atSec ?? null} emptyText="观察期未到达" onJump={onJump}>
        {reach?.atSec !== null && reach?.atSec !== undefined && (
          <>
            <strong className="sbx-kpi-main num nw">{formatSandboxClock(reach.atSec)}</strong>
            {reachSample && <span className="sbx-kpi-sub num nw">{fmtInt(reachSample.aliveVillagers)} 村民</span>}
          </>
        )}
      </KpiButton>

      {thirdIsMilitary ? (
        <KpiButton testId="sbx-ms-first_unit" label="首批出兵" current={isCurrent(first)} atSec={first.atSec} emptyText={first.emptyTextZh} onJump={onJump}>
          {first.atSec !== null && (
            <>
              <strong className="sbx-kpi-main num nw">{formatSandboxClock(first.atSec)}</strong>
              <span className="sbx-kpi-sub">{firstUnitZh ?? '战斗单位'}</span>
            </>
          )}
        </KpiButton>
      ) : (
        <KpiButton
          testId="sbx-ms-end_vils"
          label="方案末村民"
          current={isCurrent(end)}
          atSec={endSample ? effectiveEndSec : null}
          onJump={onJump}
        >
          {endSample && (
            <>
              <strong className="sbx-kpi-main num nw">{fmtInt(endSample.aliveVillagers)} 人</strong>
              <span className="sbx-kpi-sub num nw">
                {formatSandboxClock(effectiveEndSec)}
                {ungathered > 0 && ` · ${fmtInt(ungathered)} 人未采集`}
              </span>
            </>
          )}
        </KpiButton>
      )}

      <KpiButton testId="sbx-ms-end" label="末期分配" current={isCurrent(end)} atSec={end?.atSec ?? effectiveEndSec} onJump={onJump}>
        <strong className="sbx-kpi-main sbx-kpi-end-res">
          {RES4.map(([key, zh]) => (
            <span key={key} className="sbx-kpi-res-item">
              <StatIcon k={key} t={zh} />
              <span className="num nw">{fmtInt(endAllocation[key])}</span>
            </span>
          ))}
        </strong>
        <span className="sbx-kpi-sub sbx-kpi-end-sub">
          {lastCombatUnitAt !== null && (
            <>
              <span className="sbx-kpi-end-part num nw">{`末兵 ${formatSandboxClock(lastCombatUnitAt)}`}</span>
              <span className="sbx-kpi-end-sep" aria-hidden="true">
                ·
              </span>
            </>
          )}
          <span className="sbx-kpi-end-part num nw">{`终点 ${formatSandboxClock(effectiveEndSec)}`}</span>
        </span>
      </KpiButton>
    </div>
  );
}
