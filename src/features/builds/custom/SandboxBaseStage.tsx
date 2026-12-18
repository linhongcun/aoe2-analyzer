/**
 * 「此刻的基地」：当前步骤摘要、固定四资源村民桶、统一建筑/军队图标网格与近 5 秒关键结算胶囊。
 * 整方案实体槽位与峰值测量层固定几何，连续播放只改内容、不改布局高度。
 */
import { useMemo, type CSSProperties } from 'react';
import type { Core } from '../../../data';
import type { BuildSimObservationTrace } from '../../../domain/buildSimObservationTypes';
import type { TimelineSeriesVillagers } from '../../../domain/buildSimTimelineSeries';
import { resolveStartingScoutUnitId } from '../../../domain/mapModel';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxBaseStateAt } from '../../../domain/sandboxRollingLedger';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import { StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { useMediaQuery } from '../../../shared/utils/useMediaQuery';
import { formatCashflowEventLabel } from './sandboxCashflowLabel';
import { SandboxBuildingGrid, SandboxUnitGrid, type BuildingSlot, type UnitSlot } from './SandboxBaseEntityGrid';
import { growthActivationTenth, sandboxGrowthKeys, type SandboxGrowthDiff } from './sandboxGrowth';
import { buildSandboxGrowthFrame, useSandboxGrowth } from './useSandboxGrowth';

interface Props {
  readonly base: SandboxBaseStateAt;
  readonly observationTrace: BuildSimObservationTrace | null;
  readonly activeStep: SandboxOrderedStepItem | null;
  readonly orderedSteps: readonly SandboxOrderedStepItem[];
  readonly villagerPeak: TimelineSeriesVillagers;
  readonly core: Core;
  readonly goalCiv: string;
  readonly resultGeneration: number;
  readonly isBfTrial: boolean;
  readonly suppressGrowth?: boolean;
  readonly onInspectStep: (stepIdx: number) => void;
  readonly onSelectSameTickStep: (stepIdx: number) => void;
}

type VilKey = 'food' | 'wood' | 'gold' | 'stone';
const VIL_META: readonly { readonly key: VilKey; readonly icon: 'food' | 'wood' | 'gold' | 'stone'; readonly zh: string }[] = [
  { key: 'food', icon: 'food', zh: '食物' },
  { key: 'wood', icon: 'wood', zh: '木材' },
  { key: 'gold', icon: 'gold', zh: '黄金' },
  { key: 'stone', icon: 'stone', zh: '石料' },
];
const DELTA_ZH: Readonly<Record<keyof TimelineSeriesVillagers, string>> = {
  food: '食物',
  wood: '木材',
  gold: '黄金',
  stone: '石料',
  build: '施工',
  harassed: '受扰',
  idle: '闲置',
};
const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');

function isGatherKey(key: keyof TimelineSeriesVillagers): key is VilKey {
  return key === 'food' || key === 'wood' || key === 'gold' || key === 'stone';
}

function deltaActivationTenth(key: keyof TimelineSeriesVillagers, growth: SandboxGrowthDiff): number {
  return isGatherKey(key) ? growthActivationTenth(growth, sandboxGrowthKeys.villager(key)) : growth.atTenth;
}

function eventChipActivationTenth(seqs: readonly number[], growth: SandboxGrowthDiff): number {
  let atTenth = 0;
  for (const seq of seqs) {
    if (growth.newEventSeqs.includes(seq)) atTenth = Math.max(atTenth, growthActivationTenth(growth, sandboxGrowthKeys.event(seq)));
  }
  return atTenth;
}

function orderedBuildingIds(obs: BuildSimObservationTrace | null, base: SandboxBaseStateAt): number[] {
  if (!obs) return base.buildings.map((row) => row.buildingId).sort((a, b) => a - b);
  const first = new Map<number, number>();
  const add = (id: number, at: number) => first.set(id, Math.min(first.get(id) ?? Infinity, at));
  for (const row of obs.buildings) add(row.buildingId, row.queuedAt);
  for (const act of obs.stepActions) if (act.kind === 'build' && act.entityId !== undefined) add(act.entityId, act.queuedAt);
  return [...first.entries()].sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([id]) => id);
}

function orderedUnitIds(obs: BuildSimObservationTrace | null, base: SandboxBaseStateAt): number[] {
  if (!obs) return base.units.map((row) => row.unitId).sort((a, b) => a - b);
  const first = new Map<number, number>();
  for (const row of obs.units) first.set(row.unitId, Math.min(first.get(row.unitId) ?? Infinity, row.queuedAt));
  return [...first.entries()].sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([id]) => id);
}

function VillagerDots({ count, peak, growthDelta }: { readonly count: number; readonly peak: number; readonly growthDelta: number }) {
  const shown = Math.min(24, Math.max(0, count));
  const measure = Math.min(24, Math.max(1, Math.max(peak, count)));
  const newStart = growthDelta > 0 ? Math.max(0, shown - growthDelta) : shown;
  return (
    <span className="sbx-vil-dot-wrap">
      <span className="sbx-vil-dot-row is-layout-measure" aria-hidden="true">
        {Array.from({ length: measure }, (_, i) => (
          <i key={i} className="sbx-vil-dot" />
        ))}
        {Math.max(peak, count) > 24 && <span className="sbx-vil-more num nw">+{Math.max(peak, count) - 24}</span>}
      </span>
      <span className="sbx-vil-dot-row" aria-hidden="true">
        {Array.from({ length: shown }, (_, i) => (
          <i key={`${i}-${growthDelta}-${shown}`} className={`sbx-vil-dot${i >= newStart ? ' is-new' : ''}`} />
        ))}
        {count > 24 && <span className="sbx-vil-more num nw">+{count - 24}</span>}
      </span>
    </span>
  );
}

function stepLine(activeStep: SandboxOrderedStepItem | null) {
  if (!activeStep) {
    return {
      tag: '开局',
      note: '按播放或下一步开始查看方案。',
      detail: '',
      siblings: [] as SandboxOrderedStepItem[],
    };
  }
  const detail = activeStep.sameTickTotal > 1 ? `同刻第 ${activeStep.sameTickPos} / ${activeStep.sameTickTotal} 步` : formatSandboxClock(activeStep.startAtSec);
  return { tag: `第 ${activeStep.displayStepNo} 步`, note: activeStep.noteZh, detail, siblings: [] as SandboxOrderedStepItem[] };
}

export function SandboxBaseStage(props: Props) {
  const { base, observationTrace, activeStep, orderedSteps, villagerPeak, core, goalCiv, resultGeneration, isBfTrial, suppressGrowth = false } = props;
  const growthFrame = useMemo(() => buildSandboxGrowthFrame(base, resultGeneration), [base, resultGeneration]);
  const growth = useSandboxGrowth(growthFrame, { suppressed: suppressGrowth });
  const narrowItems = useMediaQuery('(max-width: 1060px)');

  const line = stepLine(activeStep);
  const sameTickSiblings = useMemo(() => {
    if (!activeStep || activeStep.sameTickTotal <= 1) return [];
    if (Math.abs(activeStep.startAtSec - base.atSec) > 0.05) return [];
    return orderedSteps.filter((item) => item.sameTickGroupKey === activeStep.sameTickGroupKey);
  }, [activeStep, base.atSec, orderedSteps]);

  const recentEvents = useMemo(() => {
    const byLabel = new Map<string, { key: string; seqs: number[]; label: string; count: number; lastSeq: number }>();
    for (const ev of base.recentKeyEvents) {
      const formatted = formatCashflowEventLabel(ev, core, { includeCampTask: false, forCapsule: true });
      const trailingCount = /\s*×(\d+)$/.exec(formatted);
      const label = trailingCount ? formatted.slice(0, trailingCount.index) : formatted;
      const key = `${ev.kind}|${ev.entityId ?? ''}|${ev.campTask ?? ''}|${label}`;
      const row = byLabel.get(key) ?? { key, seqs: [], label, count: 0, lastSeq: 0 };
      row.count += ev.count ?? (trailingCount ? Number(trailingCount[1]) : 1);
      row.seqs.push(ev.seq);
      row.lastSeq = Math.max(row.lastSeq, ev.seq);
      byLabel.set(key, row);
    }
    return [...byLabel.values()].sort((a, b) => b.lastSeq - a.lastSeq);
  }, [base.recentKeyEvents, core]);

  const deltaItems = useMemo(() => {
    if (!activeStep?.deltaFromPrevStep) return [];
    return (Object.keys(DELTA_ZH) as (keyof TimelineSeriesVillagers)[])
      .map((key) => ({ key, zh: DELTA_ZH[key], delta: activeStep.deltaFromPrevStep?.[key] ?? 0 }))
      .filter((row) => row.delta !== 0);
  }, [activeStep]);

  const buildingSlots = useMemo<BuildingSlot[]>(() => {
    const rows = new Map(base.buildings.map((row) => [row.buildingId, row]));
    return orderedBuildingIds(observationTrace, base).map((buildingId) => {
      const row = rows.get(buildingId) ?? null;
      return { buildingId, row, visible: Boolean(row && row.pending + row.building + row.done > 0) };
    });
  }, [base, observationTrace]);

  const buildingTotals = useMemo(
    () =>
      buildingSlots.reduce(
        (acc, slot) => {
          if (!slot.row) return acc;
          acc.pending += slot.row.pending;
          acc.building += slot.row.building;
          acc.done += slot.row.done;
          return acc;
        },
        { pending: 0, building: 0, done: 0 },
      ),
    [buildingSlots],
  );
  const buildingSummary = useMemo(() => {
    const parts = [
      buildingTotals.pending > 0 ? `待建 ${fmtInt(buildingTotals.pending)}` : null,
      buildingTotals.building > 0 ? `施工 ${fmtInt(buildingTotals.building)}` : null,
      buildingTotals.done > 0 ? `已建成 ${fmtInt(buildingTotals.done)}` : null,
    ].filter((part): part is string => part !== null);
    return parts.length > 0 ? parts.join(' · ') : '待建 0 · 施工 0 · 已建成 0';
  }, [buildingTotals]);

  const scoutUnitId = useMemo(() => (base.startingScoutCount > 0 ? resolveStartingScoutUnitId(goalCiv, core) : null), [base.startingScoutCount, goalCiv, core]);
  const unitSlots = useMemo<UnitSlot[]>(() => {
    const rows = new Map(base.units.map((row) => [row.unitId, row]));
    const trainedIds = orderedUnitIds(observationTrace, base).filter((id) => id !== scoutUnitId);
    const ids = scoutUnitId !== null ? [scoutUnitId, ...trainedIds] : trainedIds;
    return ids.map((unitId) => {
      const row = rows.get(unitId) ?? null;
      const initialCount = unitId === scoutUnitId ? base.startingScoutCount : 0;
      return { unitId, row, visible: Boolean((row && row.queued + row.training + row.done > 0) || initialCount > 0), initialCount };
    });
  }, [base, observationTrace, scoutUnitId]);

  const hasNonGatherEver = villagerPeak.build + villagerPeak.harassed + villagerPeak.idle > 0;
  const nonGatherNow = [
    { key: 'build', zh: '施工', count: base.villagers.build },
    { key: 'harassed', zh: '受扰转场', count: base.villagers.harassed },
    { key: 'idle', zh: '闲置', count: base.villagers.idle },
  ].filter((row) => row.count > 0);
  const recentEventLimit = narrowItems ? 3 : 5;
  const growthPillActive =
    growth.forward &&
    (growth.aliveVillagersDelta !== 0 ||
      growth.villagers.food !== 0 ||
      growth.villagers.wood !== 0 ||
      growth.villagers.gold !== 0 ||
      growth.villagers.stone !== 0);

  const scoutNote = isBfTrial
    ? '初始不计成军'
    : base.startingScoutCount === 0
      ? '本次开局无初始侦察单位。'
      : scoutUnitId === null
        ? '初始侦察类型待核实'
        : '初始不计成军，PK 导出可选';

  return (
    <section className="sbx-base-stage" data-testid="sbx-base-stage" aria-label="此刻的基地">
      <div className="sbx-base-head">
        <h4>
          此刻的基地
          <span className="sbx-base-age-chip">{`${base.reachedAge === 1 ? '黑暗' : base.reachedAge === 2 ? '封建' : base.reachedAge === 3 ? '城堡' : '帝王'}时代`}</span>
          <span className="sbx-base-time num nw">{formatSandboxClock(base.atSec)}</span>
        </h4>
        {activeStep && (
          <button type="button" className="sbx-base-step-jump" data-testid="sbx-inspect-step-btn" onClick={() => props.onInspectStep(activeStep.stepIndex)}>
            看这一步
            <Icon name="arrow-right" />
          </button>
        )}
      </div>

      <div
        className="sbx-base-step-bar"
        data-testid="sbx-base-step-bar"
        style={{ '--sametick-w': sameTickSiblings.length > 1 ? `${36 + sameTickSiblings.length * 48}px` : '0px' } as CSSProperties}
      >
        <div className="sbx-base-step-copy">
          <div className="sbx-base-step-main">
            <strong className="sbx-base-step-tag">{line.tag}</strong>
            <span className="sbx-base-step-note">{line.note}</span>
            {sameTickSiblings.length > 1 && (
              <span
                className="sbx-base-sametick"
                data-testid="sbx-base-same-tick"
                aria-label={`同刻第 ${activeStep?.sameTickPos ?? 1} / ${activeStep?.sameTickTotal ?? 1} 步`}
              >
                <span className="sbx-base-sametick-label num nw">同刻</span>
                {sameTickSiblings.map((item) => (
                  <button
                    key={item.stepIndex}
                    type="button"
                    data-testid={`sbx-base-sib-${item.stepIndex}`}
                    className={`sbx-sib-btn num${item.stepIndex === activeStep?.stepIndex ? ' is-on' : ''}`}
                    aria-pressed={item.stepIndex === activeStep?.stepIndex}
                    onClick={() => props.onSelectSameTickStep(item.stepIndex)}
                  >
                    {item.displayStepNo}
                  </button>
                ))}
              </span>
            )}
          </div>
          <div className="sbx-base-step-subline">
            {deltaItems.length > 0 && (
              <span className="sbx-base-step-delta">
                比上一步{' '}
                {deltaItems.slice(0, 2).map((row, i) => (
                  <span
                    key={`${row.key}-${growthPillActive ? deltaActivationTenth(row.key, growth) : 'stable'}`}
                    className={`sbx-step-delta-item num nw${row.delta > 0 ? ' is-plus' : ' is-minus'}${growthPillActive ? ' is-growth-pill' : ''}`}
                  >
                    {i > 0 ? ' ' : ''}
                    {row.zh} {row.delta > 0 ? '+' : ''}
                    {fmtInt(row.delta)}
                  </span>
                ))}
                {deltaItems.length > 2 && (
                  <span className={`sbx-step-delta-item num nw${growthPillActive ? ' is-growth-pill' : ''}`}>+{deltaItems.length - 2} 项</span>
                )}
              </span>
            )}
            <span className="sbx-base-instant-inline" data-testid="sbx-base-instant-events" aria-label="近 5 秒关键结算">
              <span className="sbx-instant-prefix">近 5 秒</span>
              {recentEvents.slice(0, recentEventLimit).map((row) => (
                <span
                  key={`${row.key}-${eventChipActivationTenth(row.seqs, growth) || 'stable'}`}
                  className={`sbx-event-chip${row.seqs.some((seq) => growth.newEventSeqs.includes(seq)) ? ' is-growth-pill' : ''}`}
                >
                  {row.label}
                  {row.count > 1 && <span className="num nw"> ×{row.count}</span>}
                </span>
              ))}
              {recentEvents.length > recentEventLimit && <span className="sbx-event-chip num nw">+{recentEvents.length - recentEventLimit} 项</span>}
            </span>
          </div>
        </div>
      </div>

      <div className="sbx-base-mid-grid">
        <div className="sbx-base-villagers" data-testid="sbx-base-villagers">
          <div className="sbx-base-subhead">
            <h5>
              <Icon name="users" />
              村民分工
              {growth.aliveVillagersDelta !== 0 && (
                <span
                  key={`total-${growth.aliveVillagersDelta}-${growthActivationTenth(growth, sandboxGrowthKeys.alive)}`}
                  className={`sbx-growth-total num nw${growth.aliveVillagersDelta > 0 ? ' is-plus' : ' is-minus'}`}
                  aria-hidden="true"
                >
                  {growth.aliveVillagersDelta > 0 ? '+' : ''}
                  {growth.aliveVillagersDelta}
                </span>
              )}
            </h5>
            <span className="sbx-base-vil-total num nw">
              {base.aliveVillagers === 0 ? '此刻暂无村民' : `${fmtInt(base.aliveVillagers)} 村民`} · {fmtInt(base.activeTcCount)} 城镇中心
            </span>
          </div>
          <div className="sbx-vil-grid">
            {VIL_META.map((meta) => {
              const count = base.villagers[meta.key];
              const delta = growth.villagers[meta.key];
              return (
                <div key={meta.key} className={`sbx-vil-bucket${count === 0 ? ' is-zero' : ''}${delta !== 0 ? ' is-grow-hit' : ''}`} data-vil-bucket={meta.key}>
                  {delta !== 0 && (
                    <span
                      key={`${meta.key}-${delta}-${growthActivationTenth(growth, sandboxGrowthKeys.villager(meta.key))}`}
                      className={`sbx-vil-growth num nw${delta > 0 ? ' is-plus' : ' is-minus'}`}
                      aria-hidden="true"
                      data-testid={`sbx-growth-villager-${meta.key}`}
                    >
                      {delta > 0 ? '+' : ''}
                      {delta}
                    </span>
                  )}
                  <div className="sbx-vil-title">
                    <StatIcon k={meta.icon} t={meta.zh} />
                    <span>{meta.zh}</span>
                    <strong className="num nw">
                      <>{fmtInt(count)} 人</>
                    </strong>
                  </div>
                  <VillagerDots count={count} peak={villagerPeak[meta.key]} growthDelta={delta} />
                </div>
              );
            })}
          </div>
          {hasNonGatherEver && (
            <div className="sbx-vil-status-row" data-testid="sbx-vil-status-row">
              {nonGatherNow.length === 0 ? (
                <span className="sbx-vil-status-empty">此刻全员在采</span>
              ) : (
                nonGatherNow.map((row) => (
                  <span key={row.key} className="sbx-vil-status-chip num nw">
                    {row.zh} {fmtInt(row.count)} 人
                  </span>
                ))
              )}
            </div>
          )}
        </div>

        <div className="sbx-base-buildings" data-testid="sbx-base-buildings">
          <div className="sbx-base-subhead">
            <h5>
              <Icon name="hammer" />
              建筑
            </h5>
            <span className="sbx-entity-summary num nw">{buildingSummary}</span>
          </div>
          <SandboxBuildingGrid slots={buildingSlots} core={core} growth={growth} />
        </div>

        <div className="sbx-base-army" data-testid="sbx-base-army">
          <div className="sbx-base-subhead">
            <h5>
              <Icon name="swords" />
              军队
            </h5>
            <span className="sbx-entity-summary num nw">
              人口 {fmtInt(base.popUsed)}/{fmtInt(base.popCap)} · 已成军 {fmtInt(base.combatArmyDone)} · 可战 {fmtInt(base.fightableCount)}
            </span>
          </div>
          {unitSlots.length > 0 ? (
            <>
              <SandboxUnitGrid slots={unitSlots} core={core} growth={growth} />
              <p className="sbx-scout-note">{scoutNote}</p>
            </>
          ) : (
            <>
              <p className="sbx-army-empty">尚未排产战斗单位。</p>
              {base.startingScoutCount === 0 && <p className="sbx-scout-note">{scoutNote}</p>}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
