/** 沙盘 A/B 实验台第 1 层：实验状态徽标、全维度输入差分、核心结论速览 KPI（置顶保 390px 首屏）、连带披露与纠偏分享动作栏（issue 1953）。 */
import { useEffect, useState, type ReactNode } from 'react';
import { hasActiveHarassmentEvents } from '../../../domain/buildHarassment';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import {
  netEcoSurplusOf,
  symmetricRound as macroSymRound,
  total4Stock,
  type MacroCrossoverMetric,
  type MacroHorizonComparison,
  type SandboxTimeSnapshot,
} from '../../../domain/sandboxSnapshot';
import { Icon } from '../../../shared/ui/Icon';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { mmss } from '../timelineModel';
import { formatIdleDiff, formatTimeDiff, type BuildComparisonReport, type CompareTone } from './buildCompare';
import { formatMilestoneStateCell, symmetricRound } from './buildCompareHarassment';
import { sandboxAbShareUrl, sandboxSingleSideShareUrl } from './sandboxAbCodec';
import type { SandboxAbState, SandboxInputDiffResult } from './sandboxAbTypes';
import { formatClockSec, formatExactClockSec } from './sandboxHorizonCodec';

const fmtClock = (sec: number | null, empty = '未达到') => (sec === null ? empty : `约 ${mmss(sec)}`);
const fmtVilSec = (v: number) => {
  const r = symmetricRound(v, 1);
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};
const fmtMacroInt = (n: number) => macroSymRound(n).toLocaleString('en-US');
const fmtMacroCross = (m: MacroCrossoverMetric, noun: string): { text: string; tone: CompareTone } => {
  if (m.status === 'crossed' && m.crossoverAtSec !== null) return { text: `已${noun} · 约 ${formatExactClockSec(m.crossoverAtSec)}`, tone: 'good' };
  if (m.status === 'not_crossed') return { text: `尚未${noun}`, tone: 'warn' };
  if (m.status === 'always_ahead') return { text: '全程领先', tone: 'good' };
  return { text: '全程持平', tone: 'neutral' };
};
const toneCls = (tone: CompareTone) => (tone === 'good' ? 'is-good' : tone === 'warn' ? 'is-warn' : 'is-neutral');

export function SandboxAbHero({
  state,
  shareQuery,
  diff,
  report,
  hasInvalidHarassmentB = false,
  hasInvalidHorizonB = false,
  macroComparison = null,
  macroEndSnapA = null,
  macroEndSnapB = null,
  extraSecondaryActions,
  onKeepOnlyLast,
  onResetB,
  onPromoteB,
  onSwap,
  onOpenSaveB,
}: {
  state: SandboxAbState;
  shareQuery: string;
  diff: SandboxInputDiffResult;
  report: BuildComparisonReport | null;
  hasInvalidHarassmentB?: boolean;
  hasInvalidHorizonB?: boolean;
  macroComparison?: MacroHorizonComparison | null;
  macroEndSnapA?: SandboxTimeSnapshot | null;
  macroEndSnapB?: SandboxTimeSnapshot | null;
  extraSecondaryActions?: ReactNode;
  onKeepOnlyLast: () => void;
  onResetB: () => void;
  onPromoteB: () => void;
  onSwap: () => void;
  onOpenSaveB: () => void;
}) {
  const [longManualLink, setLongManualLink] = useState<string>('');
  const [observedKey, setObservedKey] = useState(shareQuery);
  if (observedKey !== shareQuery) {
    setObservedKey(shareQuery);
    if (longManualLink) setLongManualLink('');
  }

  const share = useShareLink({
    stateKey: shareQuery,
    successMessage: '已复制整组 A/B 实验链接',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });

  useEffect(() => {
    if (!share.copied) return;
    const timer = setTimeout(share.reset, 2200);
    return () => clearTimeout(timer);
  }, [share.copied, share.reset]);

  const shareBlockedB = hasInvalidHarassmentB || hasInvalidHorizonB;
  const copyAbLink = () => {
    if (shareBlockedB) return;
    const url = sandboxAbShareUrl(shareQuery, document.baseURI);
    if (url.length > 1000) {
      setLongManualLink(url);
      share.announce('整组 A/B 链接超过 1000 字符，请手动复制下方完整链接，或使用单独复制 A/B 链接。');
      return;
    }
    setLongManualLink('');
    void share.copy(url);
  };

  const copySingleSide = (which: 'A' | 'B') => {
    if (which === 'B' && shareBlockedB) return;
    const side = which === 'A' ? state.sideA : state.sideB;
    const url = sandboxSingleSideShareUrl(side, document.baseURI);
    setLongManualLink('');
    if (url.length > 1000) {
      setLongManualLink(url);
      share.announce(`方案 ${which} 链接超过 1000 字符，请手动复制下方完整链接。`);
      return;
    }
    void share.copy(url).then((res) => {
      if (res === 'copied') share.announce(`已复制方案 ${which} 链接`);
    });
  };

  const slotA = report?.slotA ?? null;
  const slotB = report?.slotB ?? null;
  const targetAge = slotB?.targetAge ?? slotA?.targetAge ?? 3;
  const targetZh = AGE_SHORT_ZH[targetAge] ?? '城堡';
  const ageAt = (slot: typeof slotA) => (!slot ? null : targetAge === 2 ? slot.ages.feudal : targetAge === 4 ? slot.ages.imperial : slot.ages.castle);
  const targetA = ageAt(slotA);
  const targetB = ageAt(slotB);
  const targetDelta = formatTimeDiff(targetA, targetB);

  const bldStateA = slotA?.milestoneStates?.buildingDone;
  const bldStateB = slotB?.milestoneStates?.buildingDone;
  const bldCellA = formatMilestoneStateCell(bldStateA, slotA?.kind === 'template');
  const bldCellB = formatMilestoneStateCell(bldStateB, slotB?.kind === 'template');
  const isNaText = (t: string) => t === '不适用' || t === '模板无此节点';
  const hasBuildingDone = !isNaText(bldCellA.text) || !isNaText(bldCellB.text);
  const secondLabel = hasBuildingDone ? '目标建筑完工' : '到达封建';
  const secondTextA = hasBuildingDone ? bldCellA.text : fmtClock(slotA?.ages.feudal ?? null);
  const secondTextB = hasBuildingDone ? bldCellB.text : fmtClock(slotB?.ages.feudal ?? null);
  const secondDelta = hasBuildingDone
    ? bldStateA?.state === 'reached' && bldStateB?.state === 'reached'
      ? formatTimeDiff(bldStateA.atSec, bldStateB.atSec)
      : { text: '—', tone: 'neutral' as CompareTone }
    : formatTimeDiff(slotA?.ages.feudal ?? null, slotB?.ages.feudal ?? null);

  const hasHarassmentEither = (slotA?.harassmentEvents?.length ?? 0) > 0 || (slotB?.harassmentEvents?.length ?? 0) > 0;
  const vilSecA = slotA?.harassmentReport?.workerSeconds.total ?? 0;
  const vilSecB = slotB?.harassmentReport?.workerSeconds.total ?? 0;
  const vilSecDiffNum = symmetricRound(vilSecB - vilSecA, 1);
  const vilSecDelta: { text: string; tone: CompareTone } =
    vilSecDiffNum === 0
      ? { text: '持平', tone: 'neutral' }
      : vilSecDiffNum > 0
        ? { text: `B 多 ${fmtVilSec(vilSecDiffNum)} 村民秒`, tone: 'warn' }
        : { text: `B 少 ${fmtVilSec(Math.abs(vilSecDiffNum))} 村民秒`, tone: 'good' };

  const idleA = slotA?.tcIdleSec ?? 0;
  const idleB = slotB?.tcIdleSec ?? 0;
  const idleDelta = formatIdleDiff(idleA, idleB);

  const otherDiffItems = diff.items.filter((x) => x.key !== 'harassment');
  const showStrategyRecalc =
    state.sideA.kind === 'custom' &&
    state.sideB.kind === 'custom' &&
    (hasActiveHarassmentEvents(state.sideA.draft.harassmentEvents) || hasActiveHarassmentEvents(state.sideB.draft.harassmentEvents)) &&
    otherDiffItems.length > 0;

  const statusBadgeText =
    diff.status === 'identical'
      ? 'A / B 完全一致（基线已就位）'
      : diff.status === 'single' && diff.singleChangedItem
        ? `单变量实验 · 仅改动「${diff.singleChangedItem.labelZh}」`
        : `多变量对照（已改 ${diff.count} 项）`;

  const manualToShow = longManualLink || share.manualLink;

  return (
    <section className="sbx-hero ds-card ds-grid-2" aria-labelledby="sbx-hero-status" data-testid="sbx-hero">
      <div className="sbx-hero-top ds-row-wrap">
        <span id="sbx-hero-status" className={`ds-pill sbx-exp-badge is-${diff.status}`} data-testid="sbx-exp-badge" data-status={diff.status}>
          <Icon name={diff.status === 'identical' ? 'check' : diff.status === 'single' ? 'scale' : 'triangle-alert'} />
          <span>{statusBadgeText}</span>
        </span>
      </div>

      <div className="sbx-diff-box ds-subcard" data-testid="sbx-diff-box">
        {diff.count === 0 ? (
          <p className="sbx-diff-empty ds-text2-sm">当前基线 A 与对照组 B 条件完全一致，所有指标持平；在下方「对照组 B 调节区」拨动任意单个变量即可实时观察 B − A 变化。</p>
        ) : (
          <ul className="sbx-diff-chips ds-wrap ds-list-reset" aria-label="已改动输入项">
            {diff.items.map((item) => (
              <li key={item.key} className={`ds-surface ds-row-sm sbx-diff-chip${item.isLastChanged ? ' is-last' : ''}`} data-diff-key={item.key}>
                <span className="sbx-diff-label">{item.labelZh}</span>
                <span className="sbx-diff-vals ds-inline-wrap">
                  <span className="sbx-diff-a">{item.valueA}</span>
                  <Icon name="arrow-right" className="ic sbx-arrow-ic" />
                  <strong className="sbx-diff-b">{item.valueB}</strong>
                </span>
                {item.isLastChanged && <span className="sbx-last-tag nw">最近改动</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {report && macroComparison && macroEndSnapA && macroEndSnapB ? (
        (() => {
          const vilDelta = macroEndSnapB.villagers.alive - macroEndSnapA.villagers.alive;
          const vilDeltaMeta: { text: string; tone: CompareTone } =
            vilDelta === 0
              ? { text: '持平', tone: 'neutral' }
              : vilDelta > 0
                ? { text: `B +${vilDelta} 民`, tone: 'good' }
                : { text: `B ${vilDelta} 民`, tone: 'warn' };
          const grossBadge = fmtMacroCross(macroComparison.grossGathered, '反超');
          const netBadge = fmtMacroCross(macroComparison.netEcoPayback, '回本');
          return (
            <div className="sbx-kpi-grid ds-grid-2-sm" data-testid="sbx-kpi-grid" data-kpi-mode="macro">
              <article className="sbx-kpi-card is-primary ds-subcard" data-testid="sbx-kpi-target-age">
                <header className="sbx-kpi-head ds-row-wrap-between">
                  <span className="sbx-kpi-label ds-field-label">终点活村民（{formatClockSec(macroComparison.commonHorizonSec)}）</span>
                  <span className={`sbx-kpi-delta num nw ${toneCls(vilDeltaMeta.tone)}`} data-testid="sbx-kpi-target-delta">
                    {vilDeltaMeta.text}
                  </span>
                </header>
                <div className="sbx-kpi-ab ds-wrap">
                  <span>
                    <small>A</small> <strong className="num nw">{macroEndSnapA.villagers.alive} 民</strong>
                  </span>
                  <span>
                    <small>B</small> <strong className="num nw">{macroEndSnapB.villagers.alive} 民</strong>
                  </span>
                </div>
              </article>
              <article className="sbx-kpi-card ds-subcard">
                <header className="sbx-kpi-head ds-row-wrap-between">
                  <span className="sbx-kpi-label ds-field-label">毛采集首次反超</span>
                  <span className={`sbx-kpi-delta num nw ${toneCls(grossBadge.tone)}`}>{grossBadge.text}</span>
                </header>
                <div className="sbx-kpi-ab ds-wrap">
                  <span>
                    <small>A</small> <strong className="num nw">{fmtMacroInt(total4Stock(macroEndSnapA.economy.cumulativeGathered))}</strong>
                  </span>
                  <span>
                    <small>B</small> <strong className="num nw">{fmtMacroInt(total4Stock(macroEndSnapB.economy.cumulativeGathered))}</strong>
                  </span>
                </div>
              </article>
              <article className="sbx-kpi-card ds-subcard" data-testid="sbx-kpi-third">
                <header className="sbx-kpi-head ds-row-wrap-between">
                  <span className="sbx-kpi-label ds-field-label">扣除扩张净回本</span>
                  <span className={`sbx-kpi-delta num nw ${toneCls(netBadge.tone)}`} data-testid="sbx-kpi-third-delta">
                    {netBadge.text}
                  </span>
                </header>
                <div className="sbx-kpi-ab ds-wrap">
                  <span>
                    <small>A</small> <strong className="num nw">{fmtMacroInt(netEcoSurplusOf(macroEndSnapA.economy))}</strong>
                  </span>
                  <span>
                    <small>B</small> <strong className="num nw">{fmtMacroInt(netEcoSurplusOf(macroEndSnapB.economy))}</strong>
                  </span>
                </div>
              </article>
            </div>
          );
        })()
      ) : report ? (
        <div className="sbx-kpi-grid ds-grid-2-sm" data-testid="sbx-kpi-grid">
          <article className="sbx-kpi-card is-primary ds-subcard" data-testid="sbx-kpi-target-age">
            <header className="sbx-kpi-head ds-row-wrap-between">
              <span className="sbx-kpi-label ds-field-label">到达{targetZh}</span>
              <span className={`sbx-kpi-delta num nw ${toneCls(targetDelta.tone)}`} data-testid="sbx-kpi-target-delta">
                {targetDelta.text}
              </span>
            </header>
            <div className="sbx-kpi-ab ds-wrap">
              <span>
                <small>A</small> <strong className="num nw">{fmtClock(targetA)}</strong>
              </span>
              <span>
                <small>B</small> <strong className="num nw">{fmtClock(targetB)}</strong>
              </span>
            </div>
          </article>
          <article className="sbx-kpi-card ds-subcard">
            <header className="sbx-kpi-head ds-row-wrap-between">
              <span className="sbx-kpi-label ds-field-label">{secondLabel}</span>
              <span className={`sbx-kpi-delta num nw ${toneCls(secondDelta.tone)}`}>{secondDelta.text}</span>
            </header>
            <div className="sbx-kpi-ab ds-wrap">
              <span>
                <small>A</small> <strong className="num nw">{secondTextA}</strong>
              </span>
              <span>
                <small>B</small> <strong className="num nw">{secondTextB}</strong>
              </span>
            </div>
          </article>
          <article className="sbx-kpi-card ds-subcard" data-testid="sbx-kpi-third">
            <header className="sbx-kpi-head ds-row-wrap-between">
              <span className="sbx-kpi-label ds-field-label">{hasHarassmentEither ? '骚扰停工总工时' : '城镇中心总闲置'}</span>
              {hasHarassmentEither ? (
                <span className={`sbx-kpi-delta num ${toneCls(vilSecDelta.tone)}`} data-testid="sbx-kpi-third-delta">
                  {vilSecDelta.text.split(/(\d+(?:\.\d+)?\s*村民秒)/g).map((part, idx) =>
                    idx % 2 === 1 ? (
                      <span key={idx} className="num nw">
                        {part}
                      </span>
                    ) : (
                      part
                    ),
                  )}
                </span>
              ) : (
                <span className={`sbx-kpi-delta num nw ${toneCls(idleDelta.tone)}`} data-testid="sbx-kpi-third-delta">
                  {idleDelta.text}
                </span>
              )}
            </header>
            <div className="sbx-kpi-ab ds-wrap">
              <span>
                <small>A</small> <strong className="num nw">{hasHarassmentEither ? `${fmtVilSec(vilSecA)} 村民秒` : `约 ${mmss(idleA)}`}</strong>
              </span>
              <span>
                <small>B</small> <strong className="num nw">{hasHarassmentEither ? `${fmtVilSec(vilSecB)} 村民秒` : `约 ${mmss(idleB)}`}</strong>
              </span>
            </div>
          </article>
        </div>
      ) : null}

      {showStrategyRecalc && (
        <div className="sbx-strategy-recalc ds-alert" role="status" data-testid="sbx-strategy-recalc">
          <Icon name="info" />
          <span>
            应对策略变更并重算流程：对照组 B 调整了「{otherDiffItems.map((x) => x.labelZh).join('、')}」，求解器已先按 B
            的新应对策略重新规划无骚扰流程，再叠加外部骚扰事件重放（非固定同一流程仅改扰动）。
          </span>
        </div>
      )}

      {diff.cascade.length > 0 && (
        <div className={`sbx-cascade${diff.targetChanged ? ' is-target-changed' : ''}`} data-testid="sbx-cascade">
          <div className="sbx-cascade-head ds-row-wrap">
            <Icon name={diff.targetChanged ? 'triangle-alert' : 'info'} />
            <strong>文明切换连带调整（由科技树自动触发，不计入额外改动项）</strong>
            {diff.targetChanged && (
              <span className="sbx-target-warn-pill" data-testid="sbx-target-changed-pill">
                含文明连带目标变化（非严格同目标对比）
              </span>
            )}
          </div>
          <ul className="sbx-cascade-list">
            {diff.cascade.map((entry, idx) => (
              <li key={`${entry.kind}-${idx}`}>{entry.textZh}</li>
            ))}
          </ul>
          {diff.targetChanged && <p className="note">可在下方「更多变量」为 B 补选等价兵种再对比。</p>}
        </div>
      )}

      <div className="sbx-actions ds-wrap">
        {diff.status === 'multi' && diff.keepableKey && (
          <button type="button" className="sbx-btn is-accent ds-surface ds-row-sm" onClick={onKeepOnlyLast} data-testid="sbx-keep-only-last">
            <Icon name="filter" />
            <span>
              仅保留本次改动<span className="sbx-btn-note">（重置其他项回基线 A）</span>
            </span>
          </button>
        )}
        {diff.count > 0 && (
          <>
            <button type="button" className="sbx-btn ds-surface ds-row-sm" onClick={onResetB} data-testid="sbx-reset-b">
              <Icon name="rotate-ccw" />
              <span>重置 B 为基线 A</span>
            </button>
            <button type="button" className="sbx-btn ds-surface ds-row-sm" onClick={onPromoteB} data-testid="sbx-promote-b">
              <Icon name="check" />
              <span>将 B 提升为新基线 A</span>
            </button>
          </>
        )}
        <button type="button" className="sbx-btn is-primary ds-surface ds-row-sm" disabled={shareBlockedB} onClick={copyAbLink} data-testid="sbx-copy-ab">
          <Icon name="copy" />
          <span>复制 A/B 实验链接</span>
        </button>
        {state.sideB.kind === 'custom' && (
          <button type="button" className="sbx-btn ds-surface ds-row-sm" onClick={onOpenSaveB} data-testid="sbx-save-b">
            <Icon name="scroll" />
            <span>保存 B 到本地收藏</span>
          </button>
        )}
        <button type="button" className="sbx-btn ds-surface ds-row-sm" onClick={onSwap} data-testid="sbx-swap">
          <Icon name="arrow-left-right" />
          <span>交换 A/B</span>
        </button>
      </div>

      <div className="sbx-secondary-actions ds-wrap">
        <button type="button" className="sbx-link-btn" onClick={() => copySingleSide('A')} data-testid="sbx-copy-a">
          <Icon name="copy" />
          <span>单独复制 A 链接</span>
        </button>
        <button type="button" className="sbx-link-btn" disabled={shareBlockedB} onClick={() => copySingleSide('B')} data-testid="sbx-copy-b">
          <Icon name="copy" />
          <span>单独复制 B 链接</span>
        </button>
        {extraSecondaryActions}
      </div>

      {share.status && (
        <p {...share.statusProps} className="sbx-share-status" data-testid="sbx-share-status">
          {share.status}
        </p>
      )}
      {manualToShow && (
        <label className="sbx-manual-copy ds-muted-xs">
          <span>手动复制完整链接</span>
          <textarea aria-label="手动复制 A/B 实验链接" readOnly value={manualToShow} rows={3} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
    </section>
  );
}
