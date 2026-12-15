import type { ReactNode } from 'react';
import { formatHp } from '../../../domain/hpFormat';
import type { Sim2dSummary } from '../../../domain/sim2d/types';
import type { Sim2dOpeningSummary } from '../logic/sim2dAdapter';
import { formatGameSeconds } from '../logic/duelTime';

function Sec({ value }: { value: number }) {
  return <span className="num nw">{formatGameSeconds(value)} 秒</span>;
}

function openingBoundary(summary: Sim2dSummary, opening: Sim2dOpeningSummary): ReactNode {
  const S = opening.side.toUpperCase();
  const O = opening.side === 'a' ? 'B' : 'A';
  const F = <Sec value={opening.startAt} />;
  const E = <Sec value={opening.endAt} />;
  if (opening.endReason === 'return-fire')
    return (
      <>
        {S} 方 {F}首发，{O} 方 {E}远程还击。
      </>
    );
  if (opening.endReason === 'melee-contact')
    return (
      <>
        {S} 方 {F}首发，{E}近战接敌。
      </>
    );
  if (opening.endReason === 'all-blind')
    return (
      <>
        {S} 方 {F}首发，{E}因盲区全部停火。
      </>
    );
  if (opening.endReason === 'disengaged')
    return (
      <>
        {S} 方 {F}首发，{E}双方脱离接战。
      </>
    );
  const enemyAlive = summary[opening.side === 'a' ? 'b' : 'a'].total.alive;
  if (enemyAlive === 0)
    return (
      <>
        {S} 方 {F}首发，{O} 方 {E}全灭，未还击。
      </>
    );
  return (
    <>
      {S} 方 {F}首发，至 {E}模拟停止时 {O} 方仍未还击。
    </>
  );
}

/** 2D 引擎同源远程先手摘要卡，覆盖还击、近战、全盲区、脱离、全灭与无先手边界。 */
export function Sim2dOpeningBlock({ summary, opening }: { summary: Sim2dSummary; opening: Sim2dOpeningSummary | null }) {
  const { firstFireAt, firstFireSide, meleeContactAt } = summary.keyTimes;
  const meleeAfter = meleeContactAt !== null && (!opening || opening.endReason !== 'melee-contact');
  let head: ReactNode;
  let boundary: ReactNode;
  if (opening) {
    const D = formatHp(opening.duration);
    head = opening.isMixedRof ? (
      <div className="opening-head" data-t="opening-facts">
        <p>
          <strong>{opening.side.toUpperCase()} 方射程先手窗口</strong> · <span className="num nw">{D} 秒</span>
        </p>
        <p className="opening-mixed-volleys">
          <span className="opening-phrase">
            主射手最高 <span className="num nw">{opening.volleys} 轮</span>
          </span>
          <span className="opening-phrase">
            （共 <span className="num nw">{opening.releaseCount} 次出手</span>）
          </span>
        </p>
      </div>
    ) : (
      <p className="opening-head" data-t="opening-facts">
        <strong>{opening.side.toUpperCase()} 方射程先手窗口</strong>
        <span className="opening-head-sep" aria-hidden="true">
          {' '}
          ·{' '}
        </span>
        <span className="opening-head-metrics">
          <span className="num nw">{D} 秒</span> · <span className="num nw">{opening.volleys} 轮齐射</span>
        </span>
      </p>
    );
    boundary = openingBoundary(summary, opening);
  } else {
    head = null;
    if (firstFireAt !== null && firstFireSide === 'both')
      boundary = (
        <>
          双方于 <Sec value={firstFireAt} /> 同时开火，无单边先手。
        </>
      );
    else if (firstFireAt === null) boundary = <>本场无远程开火，无单边先手。</>;
    else boundary = <>近战接敌不晚于首次开火，无单边先手。</>;
  }
  return (
    <div className="opening-block">
      {head}
      <p className="opening-boundary" data-t="opening-boundary">
        {boundary}
      </p>
      {meleeAfter && (
        <p className="opening-aftermath" data-t="opening-melee-after">
          近战接敌 <Sec value={meleeContactAt} />。
        </p>
      )}
    </div>
  );
}
