import type { Core } from '../../../data';
import type { Res, Stock } from '../../../domain/buildSim';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import { Icon } from '../../../shared/ui/Icon';
import { RES_ZH } from '../timelineModel';
import { formatCashflowEventLabel } from './sandboxCashflowLabel';

const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const EPS = 1e-6;
const fmtStockInt = (n: number) => Math.round(n).toLocaleString('en-US');
const fmtShortfall = (n: number) => (n > 0 && n < 1 ? n.toFixed(1) : String(Math.ceil(n - 1e-9)));

export function SandboxStepFinance({
  item,
  currentSec,
  effectiveEndSec,
  currentStock,
  core,
  onSeekKeepStep,
}: {
  readonly item: SandboxOrderedStepItem;
  readonly currentSec: number;
  readonly effectiveEndSec: number;
  readonly currentStock: Readonly<Stock>;
  readonly core: Core;
  readonly onSeekKeepStep: (sec: number, announce: string) => void;
}) {
  return (
    <>
      {/* 四段收支分离：步骤开始 / 待付及缺口 / 已付 / 当前可用 */}
      <div className="sbx-step-finance" data-testid="sbx-step-finance">
        <div className="sbx-fin-row" data-testid="sbx-fin-start">
          <span className="sbx-fin-key">步骤开始（{formatSandboxClock(item.startAtSec)}）</span>
          <span className="sbx-fin-vals">
            {RES4.map((r) => (
              <span key={r} className="num nw">
                {RES_ZH[r]} {fmtStockInt(item.preStock[r])}
              </span>
            ))}
          </span>
        </div>

        {item.actions.length === 0 ? (
          <p className="sbx-fin-empty">本步没有独立支出。</p>
        ) : (
          item.actions.map((act) => {
            const isPaidAtCurrent = act.paidAt !== null && act.paidAt <= currentSec + EPS;
            if (!isPaidAtCurrent) {
              const deficits = RES4.map((r) => ({ res: r, diff: Math.max(0, act.cost[r] - currentStock[r]) })).filter((d) => d.diff > 1e-9);
              const paidClock = act.paidAt !== null ? formatSandboxClock(act.paidAt) : null;
              const verb = act.kind === 'build' ? '放地基' : '付款';
              return (
                <div key={act.actionIndex} className="sbx-fin-block is-pending" data-testid="sbx-fin-pending">
                  <div className="sbx-fin-row">
                    <span className="sbx-fin-key">待付</span>
                    <span className="sbx-fin-vals">
                      {deficits.length === 0 && paidClock ? (
                        <span>
                          待付（资源已足，将于 <span className="num nw">{paidClock}</span> {verb}）
                        </span>
                      ) : deficits.length > 0 ? (
                        <span>
                          此刻尚差{' '}
                          {deficits.map((d, di) => (
                            <span key={d.res} className="num nw">
                              {di > 0 ? ' · ' : ''}
                              {RES_ZH[d.res]} {fmtShortfall(d.diff)}（不足）
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span>等待前置条件或人口就绪</span>
                      )}
                    </span>
                  </div>
                  {act.paidAt !== null && act.paidAt <= effectiveEndSec + EPS && (
                    <button
                      type="button"
                      className="sbx-pay-jump-btn"
                      data-testid="sbx-jump-paid-btn"
                      onClick={() => {
                        onSeekKeepStep(act.paidAt!, `已定位第 ${item.displayStepNo} 步实付时刻 ${formatSandboxClock(act.paidAt!)}`);
                        requestAnimationFrame(() => {
                          const row = document.querySelector<HTMLElement>(`[data-step="${item.stepIndex}"]`);
                          const target =
                            row?.querySelector<HTMLElement>('[data-subev-kind="pay"]') ??
                            row?.querySelector<HTMLElement>('[data-testid="sbx-paid-ev-time-btn"]') ??
                            row?.querySelector<HTMLElement>('[data-subev-kind="click"]') ??
                            row?.querySelector<HTMLElement>('.tl-step');
                          target?.focus({ preventScroll: true });
                        });
                      }}
                    >
                      <span>
                        待付 · 定位实付 <span className="num nw">{formatSandboxClock(act.paidAt)}</span>
                      </span>
                      <Icon name="arrow-right" />
                    </button>
                  )}
                </div>
              );
            }

            const evs = item.cashflowEvents.filter((e) => act.cashflowSeqs.includes(e.seq));
            return (
              <div key={act.actionIndex} className="sbx-fin-block is-paid" data-testid="sbx-fin-paid">
                <div className="sbx-fin-row">
                  <span className="sbx-fin-key">已付</span>
                  <span className="sbx-fin-note">
                    已支付，完成时不再扣费。
                    {act.kind === 'train' ? '付款后按产线排队，训练完成才计入已成军。' : ''}
                  </span>
                </div>
                {evs.map((ev) => {
                  const clock = formatSandboxClock(ev.atSec);
                  const fullLabel = formatCashflowEventLabel(ev, core);
                  const nonZeroRes = RES4.filter((r) => Math.abs(ev.delta[r]) > 1e-6);
                  const deltaDesc = nonZeroRes
                    .map((r) => `${RES_ZH[r]} ${ev.delta[r] > 0 ? `+${fmtStockInt(ev.delta[r])}` : fmtStockInt(ev.delta[r])}`)
                    .join(' ');
                  return (
                    <div key={ev.seq} className="sbx-paid-ev">
                      <button
                        type="button"
                        className="sbx-ev-time-btn num nw"
                        data-testid="sbx-paid-ev-time-btn"
                        data-paid-ev-seq={ev.seq}
                        aria-label={`定位至 ${clock} ${fullLabel}${deltaDesc ? ` ${deltaDesc}` : ''}`}
                        onClick={() => onSeekKeepStep(ev.atSec, `已定位至 ${clock} ${fullLabel}`)}
                      >
                        {clock}
                      </button>
                      <span className="sbx-paid-ev-label">{fullLabel}</span>
                      {nonZeroRes.map((r) => (
                        <span key={r} className="num nw">
                          {RES_ZH[r]} {fmtStockInt(ev.before[r])} 至 {fmtStockInt(ev.after[r])}（
                          {ev.delta[r] > 0 ? `+${fmtStockInt(ev.delta[r])}` : fmtStockInt(ev.delta[r])}）
                        </span>
                      ))}
                    </div>
                  );
                })}
              </div>
            );
          })
        )}

        <div className="sbx-fin-row is-current" data-testid="sbx-fin-current">
          <span className="sbx-fin-key">当前可用（{formatSandboxClock(currentSec)} 结算后）</span>
          <span className="sbx-fin-vals">
            {RES4.map((r) => (
              <span key={r} className="num nw">
                {RES_ZH[r]} {fmtStockInt(currentStock[r])}
              </span>
            ))}
          </span>
        </div>
      </div>
    </>
  );
}
