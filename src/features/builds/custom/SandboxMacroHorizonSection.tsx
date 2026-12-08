/**
 * 沙盘方案对比精简双线趋势图区（受控 selectedSec，保留冻结槽位 data-slot="macro-timebar-actions"，issue 1955 / issue 2005）。
 * 移除冗余 4 格多窗口卡、MM:SS 框与独立 9 行三层账本巨表，与下方 6-8 行精简对照表实时同刻联动。
 */
import type { ReactNode } from 'react';
import type { BuildTimeline } from '../../../domain/buildSim';
import {
  netEcoSurplusOf,
  symmetricRound,
  total4Stock,
  type MacroCrossoverMetric,
  type MacroHorizonComparison,
  type SandboxTimeSnapshot,
} from '../../../domain/sandboxSnapshot';
import { Icon } from '../../../shared/ui/Icon';
import { formatClockSec, formatExactClockSec } from './sandboxHorizonCodec';
import { SandboxMacroTrendSvg } from './SandboxMacroTrendSvg';

type Tone = 'good' | 'warn' | 'neutral';

const fmtInt = (n: number) => symmetricRound(n).toLocaleString('en-US');

function crossoverBadge(m: MacroCrossoverMetric, verb: '反超' | '回本'): { text: string; tone: Tone } {
  const exp = `方案 ${m.expansionSide}`;
  if (m.status === 'crossed' && m.crossoverAtSec !== null) {
    return { text: `${exp} 约 ${formatExactClockSec(m.crossoverAtSec)} ${verb}`, tone: 'good' };
  }
  if (m.status === 'not_crossed') {
    return { text: `截至 ${formatClockSec(m.commonHorizonSec)} 尚未${verb}`, tone: 'warn' };
  }
  if (m.status === 'always_ahead') {
    return { text: `${exp} 全程领先`, tone: 'good' };
  }
  return { text: '全程持平', tone: 'neutral' };
}

function CrossoverSummaryItem({
  testId,
  label,
  verb,
  metric,
  onJump,
}: {
  testId: string;
  label: string;
  verb: '反超' | '回本';
  metric: MacroCrossoverMetric;
  onJump: (sec: number) => void;
}) {
  const badge = crossoverBadge(metric, verb);
  return (
    <div className="sbx-cross-item" data-testid={testId} data-status={metric.status}>
      <span className="sbx-cross-label">{label}</span>
      <span className={`sbx-pill is-${badge.tone === 'neutral' ? 'neutral' : badge.tone} num nw`}>{badge.text}</span>
      {metric.status === 'crossed' && metric.crossoverAtSec !== null && (
        <button type="button" className="sbx-cross-jump-mini" onClick={() => onJump(metric.crossoverAtSec!)}>
          定位 <span className="num nw">{formatClockSec(metric.crossoverAtSec)}</span>
        </button>
      )}
    </div>
  );
}

export function SandboxMacroHorizonSection({
  timelineA,
  timelineB,
  comparison,
  selectedSec,
  snapA,
  snapB,
  labelA,
  labelB,
  sideAKind,
  sideBKind,
  onSelectSec,
  onSyncBothHorizon,
  renderTimebarActions,
}: {
  timelineA: BuildTimeline | null;
  timelineB: BuildTimeline | null;
  comparison: MacroHorizonComparison | null;
  selectedSec: number;
  snapA: SandboxTimeSnapshot | null;
  snapB: SandboxTimeSnapshot | null;
  labelA: string;
  labelB: string;
  sideAKind: 'preset' | 'custom';
  sideBKind: 'preset' | 'custom';
  onSelectSec: (sec: number) => void;
  onSyncBothHorizon?: (min: number) => void;
  renderTimebarActions?: (ctx: { selectedSec: number; snapshotA: SandboxTimeSnapshot; snapshotB: SandboxTimeSnapshot }) => ReactNode;
}) {
  const hasA = Boolean(timelineA?.macroTrace);
  const hasB = Boolean(timelineB?.macroTrace);
  if (!hasA && !hasB) return null;

  if (!comparison || !snapA || !snapB) {
    const activeSide = hasA ? 'A' : 'B';
    const activeSec = (hasA ? timelineA?.macroTrace?.horizonSec : timelineB?.macroTrace?.horizonSec) ?? 1200;
    const activeMin = Math.round(activeSec / 60);
    const otherKind = hasA ? sideBKind : sideAKind;
    return (
      <section className="sbx-macro-section is-single-hint ds-card ds-grid-sm" aria-labelledby="sbx-macro-title" data-testid="sbx-macro-single-hint">
        <header className="sbx-macro-head ds-row-wrap">
          <Icon name="trending-up" />
          <h3 id="sbx-macro-title">双线对比趋势</h3>
        </header>
        <div className="sbx-macro-guide ds-inset ds-row-wrap-between">
          <p>
            仅方案 {activeSide} 开启了延展推演（至 <span className="num nw">{formatClockSec(activeSec)}</span>），同步两侧时长后即可查看双线对比趋势。
            {otherKind === 'preset' ? ' 仅自由推演方案支持延展推演，请先将另一侧来源切为「自由推演」。' : ''}
          </p>
          {otherKind === 'custom' && onSyncBothHorizon && (
            <button type="button" className="sbx-btn is-accent" data-testid="sbx-macro-sync-both" onClick={() => onSyncBothHorizon(activeMin)}>
              <span>
                同步两侧至 <span className="num nw">{activeMin}:00</span>
              </span>
            </button>
          )}
        </div>
      </section>
    );
  }

  const commonHorizonSec = comparison.commonHorizonSec;

  return (
    <section className="sbx-macro-section ds-card ds-grid-sm" aria-labelledby="sbx-macro-title" data-testid="sbx-macro-section">
      <header className="sbx-macro-head ds-row-wrap">
        <Icon name="trending-up" />
        <h3 id="sbx-macro-title">双线对比趋势</h3>
        <span className="sbx-pill num nw sbx-macro-horizon-pill">公共观察上限 {formatClockSec(commonHorizonSec)}</span>
      </header>

      {comparison.horizonMismatch && (
        <div className="sbx-macro-mismatch ds-inset ds-row" role="status" data-testid="sbx-macro-mismatch">
          <Icon name="info" />
          <span>
            双侧推演时长不同（A 至 <span className="num nw">{formatClockSec(comparison.horizonMismatch.horizonA)}</span>，B 至{' '}
            <span className="num nw">{formatClockSec(comparison.horizonMismatch.horizonB)}</span>），已按公共上限{' '}
            <span className="num nw">{formatClockSec(comparison.horizonMismatch.commonHorizonSec)}</span> 截齐对照。
          </span>
        </div>
      )}

      <div className="sbx-macro-crossovers" data-testid="sbx-macro-crossovers">
        <CrossoverSummaryItem testId="sbx-cross-gross" label="累计总采集" verb="反超" metric={comparison.grossGathered} onJump={onSelectSec} />
        <CrossoverSummaryItem testId="sbx-cross-net" label="扣除经济投入净余" verb="回本" metric={comparison.netEcoPayback} onJump={onSelectSec} />
      </div>

      <div className="sbx-macro-readout" data-testid="sbx-macro-readout">
        <span className="sbx-macro-readout-clock">
          时刻 <strong className="num nw">{formatExactClockSec(selectedSec)}</strong>
        </span>
        <span className="sbx-macro-readout-side">
          <span className="sbx-dot is-a" aria-hidden="true" />
          <strong>A</strong> <span className="num nw">{snapA.villagers.alive} 民</span> · 总采{' '}
          <span className="num nw">{fmtInt(total4Stock(snapA.economy.cumulativeGathered))}</span> · 净余{' '}
          <span className="num nw">{fmtInt(netEcoSurplusOf(snapA.economy))}</span>
        </span>
        <span className="sbx-macro-readout-side">
          <span className="sbx-dot is-b" aria-hidden="true" />
          <strong>B</strong> <span className="num nw">{snapB.villagers.alive} 民</span> · 总采{' '}
          <span className="num nw">{fmtInt(total4Stock(snapB.economy.cumulativeGathered))}</span> · 净余{' '}
          <span className="num nw">{fmtInt(netEcoSurplusOf(snapB.economy))}</span>
        </span>
      </div>

      <SandboxMacroTrendSvg comparison={comparison} selectedSec={selectedSec} labelA={labelA} labelB={labelB} onSelectSec={onSelectSec} />

      <div className="sbx-macro-timebar ds-subcard ds-row-wrap" data-testid="sbx-macro-timebar">
        <div className="sbx-macro-timebar-presets ds-wrap" role="group" aria-label="快捷观察时刻">
          {comparison.windowSecs.map((sec) => {
            const active = Math.abs(selectedSec - sec) <= 0.5;
            return (
              <button
                key={sec}
                type="button"
                className={`sbx-time-pill num nw${active ? ' is-on' : ''}`}
                aria-pressed={active}
                data-window-sec={sec}
                onClick={() => onSelectSec(sec)}
              >
                {formatClockSec(sec)}
              </button>
            );
          })}
        </div>
        <label className="sbx-time-slider-wrap">
          <span className="sbx-time-slider-lbl ds-text2-xs">
            观察时刻 <strong className="num nw">{formatExactClockSec(selectedSec)}</strong>
          </span>
          <input
            type="range"
            className="sbx-time-slider"
            aria-label="观察时刻滑杆"
            min={0}
            max={commonHorizonSec}
            step={30}
            value={Math.min(commonHorizonSec, Math.round(selectedSec))}
            onChange={(e) => onSelectSec(Number(e.target.value))}
          />
        </label>
        <div className="sbx-slot-actions ds-row-wrap" data-slot="macro-timebar-actions">
          {renderTimebarActions?.({ selectedSec, snapshotA: snapA, snapshotB: snapB })}
        </div>
      </div>
    </section>
  );
}
