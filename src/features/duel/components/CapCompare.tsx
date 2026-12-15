/** issue 2154：超 2D 上限时的同模型快速解析两档对照（视觉降权次级区块）。 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { DuelCapComparison, DuelCapTrend } from '../../../domain/duelCapCompare';
import type { GroupOutcome } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import { Icon } from '../../../shared/ui/Icon';
import { GROUP_STOP_LABELS } from '../logic/duelSummary';
import { formatGameSeconds } from '../logic/duelTime';

type OkComparison = Extract<DuelCapComparison, { status: 'ok' }>;

function Num({ children }: { readonly children: ReactNode }) {
  return <span className="num nw">{children}</span>;
}

function sideCounts(a: number, b: number) {
  return (
    <>
      A <Num>{a}</Num> vs B <Num>{b}</Num>
    </>
  );
}

function upper(winner: 'a' | 'b'): string {
  return winner.toUpperCase();
}

function outcomeStateLabel(g: GroupOutcome): string {
  if (g.status === 'win' && (g.winner === 'a' || g.winner === 'b')) return `${upper(g.winner)} 方胜`;
  if (g.status === 'draw') return '平局 · 同时全灭';
  return GROUP_STOP_LABELS[g.status as keyof typeof GROUP_STOP_LABELS] ?? '未分胜负';
}

function winSurvivor(g: GroupOutcome): number {
  return g.winner === 'a' ? g.aAlive : g.bAlive;
}

function outcomeSurvivors(g: GroupOutcome) {
  if (g.status === 'win' && (g.winner === 'a' || g.winner === 'b')) return <Num>{winSurvivor(g)} 人</Num>;
  return (
    <>
      A <Num>{g.aAlive}</Num> · B <Num>{g.bAlive}</Num>
    </>
  );
}

function outcomeHp(g: GroupOutcome) {
  if (g.status === 'win' && (g.winner === 'a' || g.winner === 'b')) return <Num>{formatHp(g.hpLeft)}</Num>;
  return '—';
}

function outcomeDuration(g: GroupOutcome) {
  return <Num>{formatGameSeconds(g.duration)} 游戏秒</Num>;
}

function trendText(trend: DuelCapTrend, reference: GroupOutcome, current: GroupOutcome): string {
  if (trend.kind === 'same-winner') {
    const w = upper(trend.winner);
    if (trend.diff < 0) return `${w} 方仍胜，存活减少 ${Math.abs(trend.diff)} 人。`;
    if (trend.diff > 0) return `${w} 方仍胜，存活增加 ${trend.diff} 人。`;
    return `${w} 方仍胜，存活仍为 ${trend.currentAlive} 人。`;
  }
  if (trend.kind === 'winner-flip') return `胜方从 ${upper(trend.from)} 方变为 ${upper(trend.to)} 方。`;
  if (trend.sameStatus) return `两档均为「${outcomeStateLabel(reference)}」。请查看停止时的存活数。`;
  return `参照档「${outcomeStateLabel(reference)}」，当前档「${outcomeStateLabel(current)}」。请查看停止时的存活数。`;
}

function useNarrowCapLayout(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 720px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 720px)');
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return narrow;
}

function Delta({ compare }: { readonly compare: OkComparison }) {
  const incA = compare.gear.currentA - compare.gear.refA;
  const incB = compare.gear.currentB - compare.gear.refB;
  return (
    <span className="cap-delta" data-t="cap-delta">
      {incA !== 0 && (
        <span>
          A <Num>+{incA}</Num>
        </span>
      )}
      {incA !== 0 && incB !== 0 && <span className="cap-delta-sep">·</span>}
      {incB !== 0 && (
        <span>
          B <Num>+{incB}</Num>
        </span>
      )}
    </span>
  );
}

export function CapCompare({ compare }: { readonly compare: OkComparison }) {
  const narrow = useNarrowCapLayout();
  const [open, setOpen] = useState(false);
  const regionId = useId();
  const { gear, reference, current } = compare;
  const showBudget = gear.mode === 'r' || gear.mode === 'w';
  const showTime = gear.mode === 't';
  const scaleMetric = showBudget ? (gear.mode === 'r' ? '资源预算' : '加权预算') : '村民 × 分钟';
  const refScale = showBudget ? (
    <Num>{gear.fitBud}</Num>
  ) : (
    <>
      <Num>{gear.fitVils}</Num> × <Num>{gear.fitMins}</Num>
    </>
  );
  const currentScale = showBudget ? (
    <Num>{gear.currentBud}</Num>
  ) : (
    <>
      <Num>{gear.currentVils}</Num> × <Num>{gear.currentMins}</Num>
    </>
  );
  const rows = [
    ...(showBudget || showTime ? [{ key: 'scale', label: scaleMetric, ref: refScale, cur: currentScale }] : []),
    { key: 'counts', label: '派出', ref: sideCounts(gear.refA, gear.refB), cur: sideCounts(gear.currentA, gear.currentB) },
    { key: 'result', label: '战果', ref: outcomeStateLabel(reference), cur: outcomeStateLabel(current) },
    { key: 'alive', label: '存活', ref: outcomeSurvivors(reference), cur: outcomeSurvivors(current) },
    { key: 'hp', label: '剩余生命', ref: outcomeHp(reference), cur: outcomeHp(current) },
    { key: 'duration', label: '估算用时', ref: outcomeDuration(reference), cur: outcomeDuration(current) },
  ];
  const detailsVisible = !narrow || open;

  return (
    <section className="cap-compare" data-t="cap-compare" aria-label="快速解析对照">
      <div className="cap-head">
        <span className="cap-title">快速解析对照</span>
        <Delta compare={compare} />
      </div>
      <p className="cap-trend" data-t="cap-trend">
        {trendText(compare.trend, reference, current)}
      </p>
      <button type="button" className="cap-toggle" data-t="cap-toggle" aria-expanded={open} aria-controls={regionId} onClick={() => setOpen((v) => !v)}>
        <Icon name="chevron-down" className={`ic cap-toggle-ic${open ? ' is-open' : ''}`} />
        {open ? '收起两档明细' : '展开两档明细'}
      </button>
      <div className="cap-data-wrap" id={regionId} data-t="cap-data" hidden={!detailsVisible}>
        {narrow ? (
          <table className="cap-table cap-table-mobile" aria-label="两档均按开阔平地快速解析估算">
            <caption>
              <span className="cap-model">快速解析</span>
            </caption>
            <thead>
              <tr>
                <th scope="col" className="cap-metric-col">
                  指标
                </th>
                <th scope="col">
                  参照档
                  <span className="cap-row-sub">2D 上限规模</span>
                </th>
                <th scope="col">
                  当前档
                  <span className="cap-row-sub">本局主战果</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="cap-metric-col">
                    {row.key === 'scale' && showTime ? (
                      <>
                        村民
                        <span className="cap-time-sub">× 分钟</span>
                      </>
                    ) : (
                      row.label
                    )}
                  </th>
                  <td>{row.ref}</td>
                  <td>{row.cur}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="cap-table" aria-label="两档均按开阔平地快速解析估算">
            <caption>
              <span className="cap-model">快速解析</span>
            </caption>
            <thead>
              <tr>
                <th scope="col">档位</th>
                {(showBudget || showTime) && <th scope="col">{scaleMetric}</th>}
                <th scope="col">派出</th>
                <th scope="col">战果</th>
                <th scope="col">存活</th>
                <th scope="col">剩余生命</th>
                <th scope="col">估算用时</th>
              </tr>
            </thead>
            <tbody>
              {[
                { key: 'ref', name: '参照档', sub: '2D 上限规模', row: rows },
                { key: 'cur', name: '当前档', sub: '本局主战果', row: rows },
              ].map((gearRow) => (
                <tr key={gearRow.key}>
                  <th scope="row">
                    {gearRow.name}
                    <span className="cap-row-sub">{gearRow.sub}</span>
                  </th>
                  {(showBudget || showTime) && <td>{gearRow.key === 'ref' ? rows[0]!.ref : rows[0]!.cur}</td>}
                  {rows.slice(showBudget || showTime ? 1 : 0).map((row) => (
                    <td key={row.key}>{gearRow.key === 'ref' ? row.ref : row.cur}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="cap-disclaimer">
        两档都用开阔平地快速解析估算。<strong>仅作同模型增兵趋势对照，不推翻 2D 结论。</strong>
      </p>
    </section>
  );
}
