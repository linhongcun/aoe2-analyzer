/** 混编模式双方摘要卡、紧邻重算条与可折叠编辑区网格（issue 2616）。 */
import type { ReactNode, RefObject } from 'react';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { MixedInvestment } from '../logic/duelInvestment';
import type { MixedSideView } from '../logic/mixedDuel';
import type { MixedSideTechCountView } from '../logic/mixedTechCounts';
import { MixedDuelSummaryCard } from './DuelComparison';
import { SwapSidesButton } from './DuelSharedParts';
import { MixedSubmitBar } from './MixedSubmitBar';

export interface MixedSidesSectionProps {
  readonly disabled: boolean;
  readonly input: MixedDuelInput;
  readonly viewA: MixedSideView;
  readonly viewB: MixedSideView;
  readonly investments: { a: MixedInvestment; b: MixedInvestment } | null;
  readonly techCounts?: { a: MixedSideTechCountView; b: MixedSideTechCountView } | null;
  readonly bPending: boolean;
  readonly open: { a: boolean; b: boolean };
  readonly linked: boolean;
  readonly forcedA: boolean;
  readonly forcedB: boolean;
  readonly controlsIds: (side: 'a' | 'b') => string;
  readonly onToggle: (side: 'a' | 'b', openFocusId: string, closeFocusId: string) => void;
  readonly onSwap: () => void;
  readonly showSubmitBar: boolean;
  readonly canCompute: boolean;
  readonly legacy: boolean;
  readonly running: boolean;
  readonly stale: boolean;
  readonly hasVisibleResult: boolean;
  readonly hasTechInvalid: boolean;
  readonly shareFallback: string;
  readonly calcRef: (el: HTMLDivElement | null) => void;
  readonly shareFallbackRef: RefObject<HTMLTextAreaElement>;
  readonly onCompute: () => void;
  readonly onShare: () => void;
  readonly renderSide: (side: 'a' | 'b') => ReactNode;
}

export function MixedSidesSection(p: MixedSidesSectionProps) {
  const lockA = p.forcedA || (p.linked && p.forcedB);
  const lockB = p.forcedB || (p.linked && p.forcedA);
  const reasonA = p.forcedA
    ? 'A 方存在待修正项，暂不可收起'
    : lockA
      ? (p.bPending ? '请先配置 B 方，联动展开中暂不可收起' : 'B 方存在待修正项，联动展开中暂不可收起')
      : undefined;
  const reasonB = p.bPending
    ? '请先配置 B 方对手'
    : p.forcedB
      ? 'B 方存在待修正项，暂不可收起'
      : lockB
        ? 'A 方存在待修正项，联动展开中暂不可收起'
        : undefined;
  return (
    <fieldset disabled={p.disabled} className="mix-editor-fieldset">
      <legend className="sr-only">双方混编配置</legend>
      <div className="mix-sides">
        {p.investments && (
          <MixedDuelSummaryCard
            side="a" input={p.input.a} view={p.viewA} investment={p.investments.a} techCountView={p.techCounts?.a}
            open={p.open.a} forcedOpen={lockA} forcedReason={reasonA}
            controlsIds={p.controlsIds('a')}
            onToggle={() => p.onToggle('a', !p.input.a.rows.length ? 'mix-a-civ' : 'mix-a-unit-0', 'mix-compare-edit-a')}
          />
        )}
        <SwapSidesButton variant="mix" id="mix-swap" disabled={p.bPending} onClick={p.onSwap} />
        {p.investments && (
          <MixedDuelSummaryCard
            side="b" input={p.input.b} view={p.viewB} investment={p.investments.b} pending={p.bPending} techCountView={p.techCounts?.b}
            open={p.open.b} forcedOpen={lockB} forcedReason={reasonB}
            controlsIds={p.controlsIds('b')}
            onToggle={() => p.onToggle('b', p.bPending || !p.input.b.rows.length ? 'mix-b-civ' : 'mix-b-unit-0', 'mix-compare-edit-b')}
          />
        )}
        {p.showSubmitBar && (
          <div className="mix-submit-slot">
            <MixedSubmitBar
              bPending={p.bPending} canCompute={p.canCompute} legacy={p.legacy} running={p.running}
              stale={p.stale} hasVisibleResult={p.hasVisibleResult} hasTechInvalid={p.hasTechInvalid}
              shareFallback={p.shareFallback} calcRef={p.calcRef} shareFallbackRef={p.shareFallbackRef}
              onCompute={p.onCompute} onShare={p.onShare}
            />
          </div>
        )}
        <div id="mix-form-a" className={`mix-form-slot mix-form-a${p.open.a && !p.open.b ? ' is-solo-open' : ''}`} hidden={!p.open.a}>{p.renderSide('a')}</div>
        <div id="mix-form-b" className={`mix-form-slot mix-form-b${p.open.b && !p.open.a ? ' is-solo-open' : ''}`} hidden={!p.open.b}>{p.renderSide('b')}</div>
      </div>
    </fieldset>
  );
}
