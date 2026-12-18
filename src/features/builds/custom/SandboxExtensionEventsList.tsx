/**
 * 步骤清单尾部「末步已开始 · 在途与延展段」自动调度紧凑清单（Issue 2388）：
 * - 统一渲染 stepIndex === null 的四类自动延展事件（auto_camp / auto_wood_refresh / mule_relocate / auto_farm_anchor）；
 * - 付费三类复用 resolveAutoCampPayment 守卫，零费前移复用 resolveMuleRelocateMarker 守卫；
 * - 严格区分完工/复工、终点仍在施工/仍在停工与缺记录（禁用假跳时按钮）。
 */
import type { Core } from '../../../data';
import type { BuildTimeline, Res } from '../../../domain/buildSim';
import type { MuleRelocationLifecycleRecord, SimBuildingLifecycleRecord } from '../../../domain/buildSimObservationTypes';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import {
  formatDowntimeSec,
  formatExtensionBuildingLabel,
  resolveAutoCampPayment,
  resolveMuleRelocateMarker,
} from './sandboxCashflowLabel';

const EPS = 1e-6;
const RES_SHORT: Readonly<Record<Res, string>> = { food: '食', wood: '木', gold: '金', stone: '石' };
const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');

type AutoBuildingSource = 'auto_camp' | 'auto_wood_refresh' | 'auto_farm_anchor';

type ExtensionEventItem =
  | {
      readonly kind: 'building';
      readonly source: AutoBuildingSource;
      readonly record: SimBuildingLifecycleRecord;
      readonly sortSec: number;
      readonly sortSeq: number;
      readonly key: string;
    }
  | {
      readonly kind: 'mule_relocate';
      readonly record: MuleRelocationLifecycleRecord;
      readonly sortSec: number;
      readonly sortSeq: number;
      readonly key: string;
    };

function isExtensionBuildingSource(src: SimBuildingLifecycleRecord['source']): src is AutoBuildingSource {
  return src === 'auto_camp' || src === 'auto_wood_refresh' || src === 'auto_farm_anchor';
}

export interface SandboxExtensionEventsListProps {
  readonly timeline: BuildTimeline;
  readonly core: Core;
  readonly lastStep: SandboxOrderedStepItem;
  readonly hasHorizonExt: boolean;
  readonly landingEndSec: number;
  readonly effectiveEndSec: number;
  readonly releaseCurveAnchor: () => void;
  readonly onSeekFree?: (sec: number, announce: string) => void;
  readonly onSeekKeepStep: (sec: number, announce: string) => void;
}

export function SandboxExtensionEventsList({
  timeline,
  core,
  lastStep,
  hasHorizonExt,
  landingEndSec,
  effectiveEndSec,
  releaseCurveAnchor,
  onSeekFree,
  onSeekKeepStep,
}: SandboxExtensionEventsListProps) {
  const obs = timeline.observationTrace;
  const cfBySeq = new Map((obs?.cashflowEvents ?? []).map((e) => [e.seq, e]));
  const items: ExtensionEventItem[] = [];

  for (const b of obs?.buildings ?? []) {
    if (b.stepIndex !== null || !isExtensionBuildingSource(b.source)) continue;
    const minSeq = b.cashflowSeqs && b.cashflowSeqs.length > 0 ? Math.min(...b.cashflowSeqs) : Number.POSITIVE_INFINITY;
    items.push({
      kind: 'building',
      source: b.source,
      record: b,
      sortSec: b.paidAt ?? Number.POSITIVE_INFINITY,
      sortSeq: minSeq,
      key: `b-${b.id}`,
    });
  }
  for (const m of obs?.muleRelocations ?? []) {
    items.push({
      kind: 'mule_relocate',
      record: m,
      sortSec: Number.isFinite(m.startedAt) ? m.startedAt : Number.POSITIVE_INFINITY,
      sortSeq: m.cashflowSeq,
      key: `m-${m.id}`,
    });
  }
  items.sort((a, b) => a.sortSec - b.sortSec || a.sortSeq - b.sortSeq || a.key.localeCompare(b.key));

  const hasPhase2Items = items.some((x) => x.kind === 'mule_relocate' || x.source !== 'auto_camp');
  const seekAt = (sec: number, announce: string) => {
    releaseCurveAnchor();
    if (onSeekFree) onSeekFree(sec, announce);
    else onSeekKeepStep(sec, announce);
  };

  return (
    <section className="sbx-tail-section" data-testid="sbx-post-steps-tail">
      <h4>末步已开始 · 在途与延展段</h4>
      <p className="note">
        第 <span className="num nw">{lastStep.displayStepNo}</span> 步始于 <span className="num nw">{formatSandboxClock(lastStep.startAtSec)}</span>
        {hasHorizonExt ? (
          hasPhase2Items ? (
            <>
              ，实际开局落地 <span className="num nw">{formatSandboxClock(landingEndSec)}</span>，此后至{' '}
              <span className="num nw">{formatSandboxClock(effectiveEndSec)}</span> 为延展段。自动调度不另编步骤。
            </>
          ) : items.length > 0 ? (
            <>
              ，实际开局落地 <span className="num nw">{formatSandboxClock(landingEndSec)}</span>，此后至{' '}
              <span className="num nw">{formatSandboxClock(effectiveEndSec)}</span> 为延展段。自动增营不另编步骤。
            </>
          ) : (
            <>
              ，实际开局落地 <span className="num nw">{formatSandboxClock(landingEndSec)}</span>，此后至{' '}
              <span className="num nw">{formatSandboxClock(effectiveEndSec)}</span> 为延展段（继续更新生产与经济，不补造清单行）。
            </>
          )
        ) : (
          <>
            ，至 <span className="num nw">{formatSandboxClock(effectiveEndSec)}</span> 完成剩余在途建造与训练。
          </>
        )}
      </p>
      {items.length > 0 && (
        <ul className="sbx-ext-camp-list" data-testid="sbx-ext-camp-list">
          {items.map((entry) => {
            if (entry.kind === 'mule_relocate') {
              const m = entry.record;
              const { missingRecord, downtimeSec } = resolveMuleRelocateMarker(m, cfBySeq, Boolean(obs?.ledgerComplete));
              const startClock = !missingRecord ? formatSandboxClock(m.startedAt) : null;
              const stillPaused = !missingRecord && (m.resumedAt === null || m.resumedAt > effectiveEndSec + EPS);
              const resumedClock = !missingRecord && !stillPaused && m.resumedAt !== null ? formatSandboxClock(m.resumedAt) : null;
              const fullLabel = '伐木骡车贴林前移';
              return (
                <li key={entry.key} className="sbx-ext-camp-row is-neutral" data-testid="sbx-ext-camp-row" data-ext-kind="mule_relocate">
                  {startClock !== null ? (
                    <button
                      type="button"
                      className="sbx-ev-time-btn num nw"
                      data-testid="sbx-ext-camp-time-btn"
                      aria-label={`定位至 ${startClock} ${fullLabel} 停工 ${formatDowntimeSec(downtimeSec)} 秒`}
                      onClick={() => seekAt(m.startedAt, `已定位至 ${startClock} ${fullLabel}`)}
                    >
                      {startClock}
                    </button>
                  ) : (
                    <span className="sbx-ext-camp-time-missing num nw">缺记录</span>
                  )}
                  <span className="sbx-ext-camp-label">{fullLabel}</span>
                  <span className="sbx-ext-camp-costs">
                    <span className="sbx-ext-camp-cost sbx-ext-cost-neutral num nw">0 木 · 0 食</span>
                  </span>
                  <span className="sbx-ext-camp-status">
                    {missingRecord ? (
                      '复工时间缺记录'
                    ) : stillPaused ? (
                      '终点仍在停工'
                    ) : (
                      <>
                        <span className="num nw">{resumedClock}</span> 复工
                      </>
                    )}
                  </span>
                </li>
              );
            }

            const b = entry.record;
            const fullLabel = formatExtensionBuildingLabel(entry.source, b.buildingId, b.campTask, core, true);
            const { costs: costItems, missingRecord } = resolveAutoCampPayment(b, cfBySeq, Boolean(obs?.ledgerComplete));
            const paidClock = !missingRecord ? formatSandboxClock(b.paidAt!) : null;
            const costDesc = costItems.map((c) => `-${fmtInt(c.amount)} ${RES_SHORT[c.res]}`).join(' ');
            const stillBuilding = !missingRecord && (b.doneAt === null || b.doneAt > effectiveEndSec + EPS);
            const doneClock = !missingRecord && !stillBuilding && b.doneAt !== null ? formatSandboxClock(b.doneAt) : null;
            return (
              <li key={entry.key} className="sbx-ext-camp-row" data-testid="sbx-ext-camp-row" data-ext-kind={entry.source}>
                {paidClock !== null ? (
                  <button
                    type="button"
                    className="sbx-ev-time-btn num nw"
                    data-testid="sbx-ext-camp-time-btn"
                    aria-label={`定位至 ${paidClock} ${fullLabel}${costDesc ? ` ${costDesc}` : ''}`}
                    onClick={() => seekAt(b.paidAt!, `已定位至 ${paidClock} ${fullLabel}`)}
                  >
                    {paidClock}
                  </button>
                ) : (
                  <span className="sbx-ext-camp-time-missing num nw">缺记录</span>
                )}
                <span className="sbx-ext-camp-label">{fullLabel}</span>
                {costItems.length > 0 && (
                  <span className="sbx-ext-camp-costs">
                    {costItems.map((c) => (
                      <span key={c.res} className="sbx-ext-camp-cost num nw is-spend">
                        -{fmtInt(c.amount)} {RES_SHORT[c.res]}
                      </span>
                    ))}
                  </span>
                )}
                <span className="sbx-ext-camp-status">
                  {missingRecord ? (
                    '完工时间缺记录'
                  ) : stillBuilding ? (
                    '终点仍在施工'
                  ) : (
                    <>
                      <span className="num nw">{doneClock}</span> 完工
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
