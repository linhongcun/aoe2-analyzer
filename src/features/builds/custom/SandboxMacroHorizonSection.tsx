/**
 * 沙盘 A/B 中前期多 TC 纵深宏观交叉对照专组（issue 1955 · 含 Rule 4 冻结槽位 data-slot="macro-timebar-actions"）。
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { Core } from '../../../data';
import type { BuildTimeline, Stock } from '../../../domain/buildSim';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import {
  compareSandboxMacroHorizon,
  extractSandboxSnapshotAt,
  netEcoSurplusOf,
  symmetricRound,
  total4Stock,
  type MacroCrossoverMetric,
  type SandboxSnapshotLookup,
  type SandboxTimeSnapshot,
} from '../../../domain/sandboxSnapshot';
import { Icon } from '../../../shared/ui/Icon';
import { formatClockSec, formatExactClockSec, parseClockSec } from './sandboxHorizonCodec';
import { SandboxMacroTrendSvg } from './SandboxMacroTrendSvg';

const fmtInt = (n: number) => symmetricRound(n).toLocaleString('en-US');
const fmtSigned = (n: number) => {
  const r = symmetricRound(n);
  if (r === 0) return '0';
  return r > 0 ? `+${r.toLocaleString('en-US')}` : `-${Math.abs(r).toLocaleString('en-US')}`;
};
const fmtStock4 = (s: Readonly<Stock>) => `${fmtInt(s.food)} / ${fmtInt(s.wood)} / ${fmtInt(s.gold)} / ${fmtInt(s.stone)}`;

function crossoverStatusText(metric: MacroCrossoverMetric): { badge: string; tone: 'good' | 'warn' | 'neutral'; detail: string } {
  const expLabel = `方案 ${metric.expansionSide}`;
  if (metric.status === 'crossed' && metric.crossoverAtSec !== null) {
    return {
      badge: `已反超 · 约 ${formatExactClockSec(metric.crossoverAtSec)}`,
      tone: 'good',
      detail: `${expLabel}自 ${formatClockSec(metric.scanStartSec)} 起扫后于约 ${formatExactClockSec(metric.crossoverAtSec)} 稳定反超（终点 B−A：${fmtSigned(metric.endDeltaBMinusA)}）。`,
    };
  }
  if (metric.status === 'not_crossed') {
    return {
      badge: `尚未反超（截至 ${formatClockSec(metric.commonHorizonSec)}）`,
      tone: 'warn',
      detail: `${expLabel}在当前观察终点前未实现持续反超（终点 B−A：${fmtSigned(metric.endDeltaBMinusA)}，不做窗口外外推）。`,
    };
  }
  if (metric.status === 'always_ahead') {
    return {
      badge: '全程领先',
      tone: 'good',
      detail: `${expLabel}自 ${formatClockSec(metric.scanStartSec)} 起在全观察段内持续领先（终点 B−A：${fmtSigned(metric.endDeltaBMinusA)}）。`,
    };
  }
  return {
    badge: '全程持平',
    tone: 'neutral',
    detail: '两方案在当前观察终点内该项完全持平（终点差 0）。',
  };
}

function renderArmyText(snap: SandboxTimeSnapshot, core: Core): ReactNode {
  if (!snap.army.length) return <span className="note">无已成军战斗部队</span>;
  return (
    <span className="sbx-macro-entity-list">
      {snap.army.map((row, idx) => (
        <span key={row.unitId} className="sbx-macro-entity-item">
          {idx > 0 ? '、' : ''}
          {core.unitById[row.unitId]?.zh ?? `单位 ${row.unitId}`} <span className="num nw">×{row.count}</span>
        </span>
      ))}
    </span>
  );
}

function renderTechText(snap: SandboxTimeSnapshot, core: Core): string {
  if (!snap.completedTechIds.length) return '无';
  return snap.completedTechIds.map((id) => core.techById[id]?.zh ?? `科技 ${id}`).join('、');
}

export function SandboxMacroHorizonSection({
  timelineA,
  timelineB,
  civA,
  civB,
  labelA,
  labelB,
  core,
  lookup,
  sideAKind,
  sideBKind,
  onSyncBothHorizon,
  renderTimebarActions,
}: {
  timelineA: BuildTimeline | null;
  timelineB: BuildTimeline | null;
  civA: string;
  civB: string;
  labelA: string;
  labelB: string;
  core: Core;
  lookup: SandboxSnapshotLookup;
  sideAKind: 'preset' | 'custom';
  sideBKind: 'preset' | 'custom';
  onSyncBothHorizon?: (min: number) => void;
  renderTimebarActions?: (ctx: { selectedSec: number; snapshotA: SandboxTimeSnapshot; snapshotB: SandboxTimeSnapshot }) => ReactNode;
}) {
  const hasA = Boolean(timelineA?.macroTrace);
  const hasB = Boolean(timelineB?.macroTrace);

  const comparison = useMemo(
    () => (hasA && hasB && timelineA && timelineB ? compareSandboxMacroHorizon(timelineA, timelineB) : null),
    [hasA, hasB, timelineA, timelineB],
  );

  const commonHorizonSec = comparison?.commonHorizonSec ?? 0;
  const [prevHorizon, setPrevHorizon] = useState<number>(commonHorizonSec);
  const [selectedSec, setSelectedSec] = useState<number>(commonHorizonSec);
  const [clockText, setClockText] = useState<string>(() => formatClockSec(commonHorizonSec));

  if (prevHorizon !== commonHorizonSec) {
    setPrevHorizon(commonHorizonSec);
    if (commonHorizonSec > 0) {
      setSelectedSec(commonHorizonSec);
      setClockText(formatClockSec(commonHorizonSec));
    }
  }

  const selectSec = (sec: number) => {
    const clamped = Math.max(0, Math.min(commonHorizonSec, Math.round(sec * 10) / 10));
    setSelectedSec(clamped);
    setClockText(formatClockSec(clamped));
  };

  const snapA = useMemo(
    () => (comparison && timelineA ? extractSandboxSnapshotAt(timelineA, selectedSec, { lookup, civ: civA }) : null),
    [comparison, timelineA, selectedSec, lookup, civA],
  );
  const snapB = useMemo(
    () => (comparison && timelineB ? extractSandboxSnapshotAt(timelineB, selectedSec, { lookup, civ: civB }) : null),
    [comparison, timelineB, selectedSec, lookup, civB],
  );

  const windowCards = useMemo(() => {
    if (!comparison || !timelineA || !timelineB) return [];
    return comparison.windowSecs.map((sec) => {
      const a = extractSandboxSnapshotAt(timelineA, sec, { lookup, civ: civA });
      const b = extractSandboxSnapshotAt(timelineB, sec, { lookup, civ: civB });
      const grossDiff = total4Stock(b.economy.cumulativeGathered) - total4Stock(a.economy.cumulativeGathered);
      const armyCountA = a.army.reduce((s, r) => s + r.count, 0);
      const armyCountB = b.army.reduce((s, r) => s + r.count, 0);
      return { sec, a, b, grossDiff, armyCountA, armyCountB };
    });
  }, [comparison, timelineA, timelineB, lookup, civA, civB]);

  if (!hasA && !hasB) return null;

  // 单侧纵深引导条（TRD v2 P2-1）
  if (!comparison || !snapA || !snapB) {
    const activeSide = hasA ? 'A' : 'B';
    const activeSec = (hasA ? timelineA?.macroTrace?.horizonSec : timelineB?.macroTrace?.horizonSec) ?? 1200;
    const activeMin = Math.round(activeSec / 60);
    const otherKind = hasA ? sideBKind : sideAKind;
    return (
      <section className="sbx-macro-section is-single-hint ds-card ds-grid-2" aria-labelledby="sbx-macro-title" data-testid="sbx-macro-single-hint">
        <div className="sbx-macro-head ds-row-wrap">
          <Icon name="trending-up" />
          <h3 id="sbx-macro-title">中前期多 TC 纵深宏观对照</h3>
        </div>
        <div className="sbx-macro-guide ds-inset ds-row-wrap-between">
          <p>
            仅方案 {activeSide} 开启了纵深推演（至 <span className="num nw">{formatClockSec(activeSec)}</span>
            ），同步两侧观察终点后可查看宏观交叉曲线与三层账本对照。
            {otherKind === 'preset' ? ' 仅自由推演方案支持纵深延展，可先在基线 A 卡片将其转为自由推演基线。' : ''}
          </p>
          {otherKind === 'custom' && onSyncBothHorizon && (
            <button type="button" className="sbx-btn is-accent ds-surface ds-row-sm" data-testid="sbx-macro-sync-both" onClick={() => onSyncBothHorizon(activeMin)}>
              同步两侧至 <span className="num nw">{activeMin}:00</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  const grossMeta = crossoverStatusText(comparison.grossGathered);
  const netMeta = crossoverStatusText(comparison.netEcoPayback);
  const gA = total4Stock(snapA.economy.cumulativeGathered);
  const gB = total4Stock(snapB.economy.cumulativeGathered);
  const stA = total4Stock(snapA.economy.stock);
  const stB = total4Stock(snapB.economy.stock);
  const ecoA = total4Stock(snapA.economy.spentEco);
  const ecoB = total4Stock(snapB.economy.spentEco);
  const milA = total4Stock(snapA.economy.spentMilitary);
  const milB = total4Stock(snapB.economy.spentMilitary);
  const netA = netEcoSurplusOf(snapA.economy);
  const netB = netEcoSurplusOf(snapB.economy);
  const slotContent = renderTimebarActions?.({ selectedSec, snapshotA: snapA, snapshotB: snapB });

  const ledgerRows: {
    id: string;
    label: string;
    a: ReactNode;
    b: ReactNode;
    diff: string;
    diffTone?: 'good' | 'warn' | 'neutral';
  }[] = [
    {
      id: 'vils',
      label: '活村民 / TC',
      a: (
        <>
          <strong className="num nw">{snapA.villagers.alive} 民</strong> · <span className="num nw">{snapA.activeTcCount} TC</span>（
          {AGE_SHORT_ZH[snapA.reachedAge]}）
        </>
      ),
      b: (
        <>
          <strong className="num nw">{snapB.villagers.alive} 民</strong> · <span className="num nw">{snapB.activeTcCount} TC</span>（
          {AGE_SHORT_ZH[snapB.reachedAge]}）
        </>
      ),
      diff: `${fmtSigned(snapB.villagers.alive - snapA.villagers.alive)} 民`,
      diffTone: snapB.villagers.alive > snapA.villagers.alive ? 'good' : snapB.villagers.alive < snapA.villagers.alive ? 'warn' : 'neutral',
    },
    {
      id: 'byTask',
      label: '岗位分配（食/木/金/石/建）',
      a: (
        <span className="num nw">
          {snapA.villagers.byTask.food}/{snapA.villagers.byTask.wood}/{snapA.villagers.byTask.gold}/{snapA.villagers.byTask.stone}/
          {snapA.villagers.byTask.build}
        </span>
      ),
      b: (
        <span className="num nw">
          {snapB.villagers.byTask.food}/{snapB.villagers.byTask.wood}/{snapB.villagers.byTask.gold}/{snapB.villagers.byTask.stone}/
          {snapB.villagers.byTask.build}
        </span>
      ),
      diff: '当刻实时',
    },
    {
      id: 'gross',
      label: '第 1 层 · 累计毛采集',
      a: (
        <>
          <strong className="num nw">{fmtInt(gA)}</strong>
          <small className="sbx-macro-sub num">食/木/金/石 {fmtStock4(snapA.economy.cumulativeGathered)}</small>
        </>
      ),
      b: (
        <>
          <strong className="num nw">{fmtInt(gB)}</strong>
          <small className="sbx-macro-sub num">食/木/金/石 {fmtStock4(snapB.economy.cumulativeGathered)}</small>
        </>
      ),
      diff: fmtSigned(gB - gA),
      diffTone: gB > gA ? 'good' : gB < gA ? 'warn' : 'neutral',
    },
    {
      id: 'stock',
      label: '第 2 层 · 当刻可用库存',
      a: (
        <>
          <strong className="num nw">{fmtInt(stA)}</strong>
          <small className="sbx-macro-sub num">食/木/金/石 {fmtStock4(snapA.economy.stock)}</small>
        </>
      ),
      b: (
        <>
          <strong className="num nw">{fmtInt(stB)}</strong>
          <small className="sbx-macro-sub num">食/木/金/石 {fmtStock4(snapB.economy.stock)}</small>
        </>
      ),
      diff: fmtSigned(stB - stA),
      diffTone: stB > stA ? 'good' : stB < stA ? 'warn' : 'neutral',
    },
    {
      id: 'spentEco',
      label: '第 3 层 · 经济扩张投资',
      a: (
        <>
          <strong className="num nw">{fmtInt(ecoA)}</strong>
          <small className="sbx-macro-sub num">食/木/金/石 {fmtStock4(snapA.economy.spentEco)}</small>
        </>
      ),
      b: (
        <>
          <strong className="num nw">{fmtInt(ecoB)}</strong>
          <small className="sbx-macro-sub num">食/木/金/石 {fmtStock4(snapB.economy.spentEco)}</small>
        </>
      ),
      diff: fmtSigned(ecoB - ecoA),
    },
    {
      id: 'netEco',
      label: '第 3 层 · 扣除扩张净盈余',
      a: <strong className="num nw">{fmtInt(netA)}</strong>,
      b: <strong className="num nw">{fmtInt(netB)}</strong>,
      diff: fmtSigned(netB - netA),
      diffTone: netB > netA ? 'good' : netB < netA ? 'warn' : 'neutral',
    },
    {
      id: 'spentMil',
      label: '第 3 层 · 累计军事投入',
      a: <strong className="num nw">{fmtInt(milA)}</strong>,
      b: <strong className="num nw">{fmtInt(milB)}</strong>,
      diff: fmtSigned(milB - milA),
    },
    {
      id: 'army',
      label: '当刻已成军战斗部队',
      a: renderArmyText(snapA, core),
      b: renderArmyText(snapB, core),
      diff: `${fmtSigned(snapB.army.reduce((s, r) => s + r.count, 0) - snapA.army.reduce((s, r) => s + r.count, 0))} 兵`,
    },
    {
      id: 'techs',
      label: '当刻已完成科技',
      a: <span>{renderTechText(snapA, core)}</span>,
      b: <span>{renderTechText(snapB, core)}</span>,
      diff: `${fmtSigned(snapB.completedTechIds.length - snapA.completedTechIds.length)} 项`,
    },
  ];

  const commitClockInput = () => {
    const parsed = parseClockSec(clockText);
    if (parsed !== null) selectSec(parsed);
    else setClockText(formatClockSec(selectedSec));
  };

  return (
    <section className="sbx-macro-section ds-card ds-grid-2" aria-labelledby="sbx-macro-title" data-testid="sbx-macro-section">
      <header className="sbx-macro-head ds-row-wrap">
        <Icon name="trending-up" />
        <h3 id="sbx-macro-title">中前期多 TC 纵深与宏观交叉对照</h3>
        <span className="sbx-macro-horizon-pill num nw">公共观察上限 {formatClockSec(commonHorizonSec)}</span>
      </header>

      {comparison.horizonMismatch && (
        <div className="sbx-macro-mismatch ds-inset ds-row-wrap-between" role="status" data-testid="sbx-macro-mismatch">
          <Icon name="info" />
          <span>
            双侧观察终点不同（A 至 <span className="num nw">{formatClockSec(comparison.horizonMismatch.horizonA)}</span>，B 至{' '}
            <span className="num nw">{formatClockSec(comparison.horizonMismatch.horizonB)}</span>），已按公共上限{' '}
            <span className="num nw">{formatClockSec(comparison.horizonMismatch.commonHorizonSec)}</span> 截齐对照。
          </span>
        </div>
      )}

      <div className="sbx-macro-crossovers ds-grid-2" data-testid="sbx-macro-crossovers">
        <article className="sbx-cross-card ds-subcard ds-grid-sm" data-testid="sbx-cross-gross" data-status={comparison.grossGathered.status}>
          <div className="sbx-cross-head ds-row-wrap-between">
            <span className="sbx-cross-label">累计毛采集首次反超</span>
            <span className={`sbx-cross-badge num nw is-${grossMeta.tone}`}>{grossMeta.badge}</span>
          </div>
          <p className="sbx-cross-detail ds-text2-xs">{grossMeta.detail}</p>
          {comparison.grossGathered.status === 'crossed' && comparison.grossGathered.crossoverAtSec !== null && (
            <button type="button" className="sbx-cross-jump ds-surface ds-inline-sm" onClick={() => selectSec(comparison.grossGathered.crossoverAtSec!)}>
              定位至反超时刻 <span className="num nw">{formatExactClockSec(comparison.grossGathered.crossoverAtSec)}</span>
            </button>
          )}
        </article>
        <article className="sbx-cross-card ds-subcard ds-grid-sm" data-testid="sbx-cross-net" data-status={comparison.netEcoPayback.status}>
          <div className="sbx-cross-head ds-row-wrap-between">
            <span className="sbx-cross-label">扣除扩张投资净回本</span>
            <span className={`sbx-cross-badge num nw is-${netMeta.tone}`}>{netMeta.badge}</span>
          </div>
          <p className="sbx-cross-detail ds-text2-xs">{netMeta.detail}</p>
          {comparison.netEcoPayback.status === 'crossed' && comparison.netEcoPayback.crossoverAtSec !== null && (
            <button type="button" className="sbx-cross-jump ds-surface ds-inline-sm" onClick={() => selectSec(comparison.netEcoPayback.crossoverAtSec!)}>
              定位至净回本时刻 <span className="num nw">{formatExactClockSec(comparison.netEcoPayback.crossoverAtSec)}</span>
            </button>
          )}
        </article>
      </div>

      <SandboxMacroTrendSvg comparison={comparison} selectedSec={selectedSec} labelA={labelA} labelB={labelB} onSelectSec={selectSec} />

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
                onClick={() => selectSec(sec)}
              >
                {formatClockSec(sec)}
              </button>
            );
          })}
        </div>

        <label className="sbx-time-slider-wrap">
          <span className="sbx-time-slider-lbl ds-text2-xs">
            当前时刻 <strong className="num nw">{formatExactClockSec(selectedSec)}</strong>
          </span>
          <input
            type="range"
            className="sbx-time-slider"
            aria-label="观察时刻滑杆"
            min={0}
            max={commonHorizonSec}
            step={30}
            value={Math.min(commonHorizonSec, Math.round(selectedSec))}
            onChange={(e) => selectSec(Number(e.target.value))}
          />
        </label>

        <div className="sbx-time-input-wrap ds-row-sm">
          <input
            type="text"
            className="sbx-time-input num"
            aria-label="自定义观察时刻"
            value={clockText}
            placeholder="MM:SS"
            onChange={(e) => setClockText(e.target.value)}
            onBlur={commitClockInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitClockInput();
              }
            }}
          />
          <button type="button" className="sbx-time-apply ds-surface" onClick={commitClockInput}>
            跳转
          </button>
        </div>

        <div className="sbx-slot-actions ds-row-wrap" data-slot="macro-timebar-actions">
          {slotContent}
        </div>
      </div>

      <div className="sbx-macro-windows ds-grid-2-sm" aria-label="多窗口速览">
        {windowCards.map((w) => {
          const active = Math.abs(selectedSec - w.sec) <= 0.5;
          return (
            <button key={w.sec} type="button" className={`ds-subcard sbx-win-card${active ? ' is-on' : ''}`} aria-pressed={active} onClick={() => selectSec(w.sec)}>
              <span className="sbx-win-time num nw">{formatClockSec(w.sec)}</span>
              <span className="sbx-win-line">
                活民 <strong className="num nw">{w.a.villagers.alive}</strong> / <strong className="num nw">{w.b.villagers.alive}</strong>
              </span>
              <span className="sbx-win-line">
                成军 <strong className="num nw">{w.armyCountA}</strong> / <strong className="num nw">{w.armyCountB}</strong>
              </span>
              <span className={`sbx-win-delta num nw ${w.grossDiff > 0 ? 'is-good' : w.grossDiff < 0 ? 'is-warn' : ''}`}>
                毛采 B−A {fmtSigned(w.grossDiff)}
              </span>
            </button>
          );
        })}
      </div>

      <div className="cbo-cmp-table-wrap sbx-macro-table-wrap">
        <table className="cbo-cmp-table sbx-macro-table" data-testid="sbx-macro-ledger-table">
          <caption>
            同秒三层宏观账本（<span className="num nw">约 {formatExactClockSec(selectedSec)}</span>）
          </caption>
          <thead>
            <tr>
              <th scope="col">指标</th>
              <th scope="col">方案 A · {labelA}</th>
              <th scope="col">方案 B · {labelB}</th>
              <th scope="col">差值（B − A）</th>
            </tr>
          </thead>
          <tbody>
            {ledgerRows.map((row) => (
              <tr key={row.id} data-macro-row={row.id}>
                <th scope="row">{row.label}</th>
                <td>{row.a}</td>
                <td>{row.b}</td>
                <td className={`num nw${row.diffTone ? ` is-${row.diffTone}` : ''}`}>{row.diff}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="cbo-cmp-cards sbx-macro-cards" data-testid="sbx-macro-ledger-cards">
        <article className="cbo-cmp-card ds-subcard ds-grid-sm">
          <div className="cbo-cmp-card-head ds-row-wrap-between">
            <h4>
              同秒三层宏观账本（<span className="num nw">约 {formatExactClockSec(selectedSec)}</span>）
            </h4>
          </div>
          <dl className="cbo-cmp-card-rows ds-grid-sm">
            {ledgerRows.map((row) => (
              <div className="cbo-cmp-card-row" key={row.id}>
                <dt>
                  <span>{row.label}</span>
                  <span className={`num nw sbx-macro-card-diff${row.diffTone ? ` is-${row.diffTone}` : ''}`}>{row.diff}</span>
                </dt>
                <dd>
                  <div className="cbo-cmp-ab">
                    <span>
                      <small>方案 A</small>
                      {row.a}
                    </span>
                    <span>
                      <small>方案 B</small>
                      {row.b}
                    </span>
                  </div>
                </dd>
              </div>
            ))}
          </dl>
        </article>
      </div>
    </section>
  );
}
