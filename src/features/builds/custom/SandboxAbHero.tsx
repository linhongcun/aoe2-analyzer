/** 沙盘方案对比轻量化顶栏（4 核心操作）与 4 张核心差值 KPI 网格（issue 2005）。 */
import { useEffect, useState } from 'react';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import type { SandboxTimeSnapshot } from '../../../domain/sandboxSnapshot';
import { Icon } from '../../../shared/ui/Icon';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { mmss } from '../timelineModel';
import { formatIdleDiff, formatTimeDiff } from './buildCompare';
import type { CompareSlotSnapshot, CompareTone } from './buildCompareSlots';
import { sandboxAbShareUrl } from './sandboxAbCodec';
import { SandboxDuelLaunchButton } from './SandboxDuelLaunchButton';
import { formatClockSec } from './sandboxHorizonCodec';

const fmtClock = (sec: number | null) => (sec === null ? '未达到' : `约 ${mmss(sec)}`);
const toneCls = (tone: CompareTone) => (tone === 'good' ? 'is-good' : tone === 'warn' ? 'is-warn' : 'is-neutral');

function ageSecOf(slot: CompareSlotSnapshot, age: 2 | 3 | 4): number | null {
  return age === 2 ? slot.ages.feudal : age === 4 ? slot.ages.imperial : slot.ages.castle;
}

function armyTotal(snap: SandboxTimeSnapshot | null): number | null {
  if (!snap) return null;
  return snap.army.reduce((acc, row) => acc + row.count, 0);
}

/** 顶部 4 核心动作栏：交换 A/B、重置 B = A、复制对比链接、双方部队送入单位 PK。 */
export function SandboxAbToolbar({
  shareQuery,
  hasDiff,
  duelDisabled,
  onSwap,
  onResetB,
  onOpenDuel,
}: {
  shareQuery: string;
  hasDiff: boolean;
  duelDisabled: boolean;
  onSwap: () => void;
  onResetB: () => void;
  onOpenDuel: (el: HTMLButtonElement) => void;
}) {
  const [longManualLink, setLongManualLink] = useState('');
  const [observedKey, setObservedKey] = useState(shareQuery);
  if (observedKey !== shareQuery) {
    setObservedKey(shareQuery);
    if (longManualLink) setLongManualLink('');
  }

  const share = useShareLink({
    stateKey: shareQuery,
    successMessage: '已复制对比链接',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });

  useEffect(() => {
    if (!share.copied) return;
    const timer = setTimeout(share.reset, 2200);
    return () => clearTimeout(timer);
  }, [share.copied, share.reset]);

  const copyAbLink = () => {
    const url = sandboxAbShareUrl(shareQuery, document.baseURI);
    if (url.length > 1200) {
      setLongManualLink(url);
      share.announce('对比链接超过 1200 字符，请手动复制下方完整链接。');
      return;
    }
    setLongManualLink('');
    void share.copy(url);
  };

  const manualToShow = longManualLink || share.manualLink;

  return (
    <div className="sbx-ab-toolbar-wrap">
      <div className="sbx-ab-toolbar" role="toolbar" aria-label="方案对比操作">
        <div className="sbx-ab-toolbar-group">
          <button type="button" className="sbx-btn" onClick={onSwap} data-testid="sbx-swap">
            <Icon name="arrow-left-right" />
            <span>交换 A/B</span>
          </button>
          <button type="button" className="sbx-btn" disabled={!hasDiff} onClick={onResetB} data-testid="sbx-reset-b">
            <Icon name="rotate-ccw" />
            <span>重置 B = A</span>
          </button>
          <button type="button" className="sbx-btn" onClick={copyAbLink} data-testid="sbx-copy-ab">
            <Icon name={share.copied ? 'check' : 'copy'} />
            <span>{share.copied ? '已复制链接' : '复制对比链接'}</span>
          </button>
        </div>

        <SandboxDuelLaunchButton
          testId="sbx-ab-duel-btn"
          variant="action"
          label="双方部队送入单位 PK"
          disabled={duelDisabled}
          onOpen={onOpenDuel}
        />
      </div>

      {share.status && (
        <p {...share.statusProps} className="sbx-share-status" data-testid="sbx-share-status">
          {share.status}
        </p>
      )}
      {manualToShow && (
        <label className="sbx-manual-copy ds-muted-xs">
          <span>手动复制对比链接</span>
          <textarea aria-label="手动复制对比链接" readOnly value={manualToShow} rows={3} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
    </div>
  );
}

/** 4 张核心差值 KPI（到达目标时代 / TC 闲置 / 终点村民 / 已成军部队，全部满足交换 A/B 严格反对称）。 */
export function SandboxAbKpiGrid({
  slotA,
  slotB,
  endSnapA,
  endSnapB,
  commonHorizonSec,
}: {
  slotA: CompareSlotSnapshot;
  slotB: CompareSlotSnapshot;
  endSnapA: SandboxTimeSnapshot | null;
  endSnapB: SandboxTimeSnapshot | null;
  commonHorizonSec: number | null;
}) {
  const sameAge = slotA.targetAge === slotB.targetAge;
  const tA = ageSecOf(slotA, slotA.targetAge);
  const tB = ageSecOf(slotB, slotB.targetAge);
  const targetLabel = sameAge ? `到达${AGE_SHORT_ZH[slotA.targetAge]}时代` : '到达目标时代';
  const targetDelta = sameAge ? formatTimeDiff(tA, tB) : { text: '目标时代不同', tone: 'neutral' as CompareTone };

  const idleDelta = formatIdleDiff(slotA.tcIdleSec, slotB.tcIdleSec);

  const sameEndClock =
    commonHorizonSec === null && endSnapA && endSnapB && Math.abs(endSnapA.atSec - endSnapB.atSec) <= 0.5 ? endSnapA.atSec : null;
  const endVilTitle =
    commonHorizonSec !== null
      ? `终点村民（${formatClockSec(commonHorizonSec)}）`
      : sameEndClock !== null
        ? `终点村民（${formatClockSec(sameEndClock)}）`
        : '终点村民';
  const vilDelta: { text: string; tone: CompareTone } =
    endSnapA && endSnapB
      ? (() => {
          const dv = endSnapB.villagers.alive - endSnapA.villagers.alive;
          if (dv === 0) return { text: '持平', tone: 'neutral' };
          return dv > 0 ? { text: `B +${dv} 民`, tone: 'good' } : { text: `B ${dv} 民`, tone: 'warn' };
        })()
      : { text: '—', tone: 'neutral' };

  const armyTitle = commonHorizonSec !== null ? `已成军部队（${formatClockSec(commonHorizonSec)}）` : '已成军部队';
  const armyA = armyTotal(endSnapA);
  const armyB = armyTotal(endSnapB);
  const armyDelta: { text: string; tone: CompareTone } =
    armyA !== null && armyB !== null
      ? (() => {
          const da = armyB - armyA;
          if (da === 0) return { text: '持平', tone: 'neutral' };
          return da > 0 ? { text: `B +${da} 兵`, tone: 'good' } : { text: `B ${da} 兵`, tone: 'warn' };
        })()
      : { text: '—', tone: 'neutral' };

  return (
    <div className="sbx-kpi-grid" data-testid="sbx-kpi-grid">
      <article className="sbx-kpi-card is-primary ds-subcard" data-testid="sbx-kpi-target-age">
        <header className="sbx-kpi-head">
          <span className="sbx-kpi-label">{targetLabel}</span>
          <span className={`sbx-kpi-delta num nw ${toneCls(targetDelta.tone)}`} data-testid="sbx-kpi-target-delta">
            {targetDelta.text}
          </span>
        </header>
        <div className="sbx-kpi-ab">
          <span>
            <small className="is-a">A</small>{' '}
            <strong className="num nw">{sameAge ? fmtClock(tA) : `${AGE_SHORT_ZH[slotA.targetAge]} ${fmtClock(tA)}`}</strong>
          </span>
          <span>
            <small className="is-b">B</small>{' '}
            <strong className="num nw">{sameAge ? fmtClock(tB) : `${AGE_SHORT_ZH[slotB.targetAge]} ${fmtClock(tB)}`}</strong>
          </span>
        </div>
      </article>

      <article className="sbx-kpi-card ds-subcard" data-testid="sbx-kpi-tc-idle">
        <header className="sbx-kpi-head">
          <span className="sbx-kpi-label">TC 闲置</span>
          <span className={`sbx-kpi-delta num nw ${toneCls(idleDelta.tone)}`}>{idleDelta.text}</span>
        </header>
        <div className="sbx-kpi-ab">
          <span>
            <small className="is-a">A</small> <strong className="num nw">约 {mmss(slotA.tcIdleSec)}</strong>
          </span>
          <span>
            <small className="is-b">B</small> <strong className="num nw">约 {mmss(slotB.tcIdleSec)}</strong>
          </span>
        </div>
      </article>

      <article className="sbx-kpi-card ds-subcard" data-testid="sbx-kpi-end-vils">
        <header className="sbx-kpi-head">
          <span className="sbx-kpi-label">{endVilTitle}</span>
          <span className={`sbx-kpi-delta num nw ${toneCls(vilDelta.tone)}`}>{vilDelta.text}</span>
        </header>
        <div className="sbx-kpi-ab">
          <span>
            <small className="is-a">A</small>{' '}
            {endSnapA ? (
              <strong>
                <span className="num nw">{endSnapA.villagers.alive} 民</span> · <span className="num nw">{endSnapA.activeTcCount} TC</span>
              </strong>
            ) : (
              <strong>未达到</strong>
            )}
          </span>
          <span>
            <small className="is-b">B</small>{' '}
            {endSnapB ? (
              <strong>
                <span className="num nw">{endSnapB.villagers.alive} 民</span> · <span className="num nw">{endSnapB.activeTcCount} TC</span>
              </strong>
            ) : (
              <strong>未达到</strong>
            )}
          </span>
        </div>
      </article>

      <article className="sbx-kpi-card ds-subcard" data-testid="sbx-kpi-army">
        <header className="sbx-kpi-head">
          <span className="sbx-kpi-label">{armyTitle}</span>
          <span className={`sbx-kpi-delta num nw ${toneCls(armyDelta.tone)}`}>{armyDelta.text}</span>
        </header>
        <div className="sbx-kpi-ab">
          <span>
            <small className="is-a">A</small> <strong className="num nw">{armyA !== null ? `${armyA} 兵` : '未达到'}</strong>
          </span>
          <span>
            <small className="is-b">B</small> <strong className="num nw">{armyB !== null ? `${armyB} 兵` : '未达到'}</strong>
          </span>
        </div>
      </article>
    </div>
  );
}
