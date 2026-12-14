/**
 * 步骤 0 展开区「开局收支」对账表 + 通用无城无合法动作缺口恢复卡。
 * 直接消费求解器同源 OpeningLedgerSummary 与 NoLegalActionDiagnosis，零二次计算。
 */
import type { Core } from '../../../data';
import type { Res, Stock } from '../../../domain/buildSim';
import type { OpeningLedgerSummary, SimCashflowEvent } from '../../../domain/buildSimLedgerTypes';
import type { NoLegalActionDiagnosis, StartOverrideField } from '../../../domain/sandboxStartConfig';
import { StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { mmss } from '../timelineModel';
import { formatCashflowLabel } from './sandboxCashflowLabel';

const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const RES_ZH: Record<Res, string> = { food: '食物', wood: '木材', gold: '黄金', stone: '石料' };
const RES_SHORT: Record<Res, string> = { food: '食', wood: '木', gold: '金', stone: '石' };

const fmtVal = (n: number) => {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};

const fmtSigned = (n: number) => (n > 0 ? `+${fmtVal(n)}` : fmtVal(n));

function StockStrip({ stock }: { readonly stock: Readonly<Stock> }) {
  return (
    <span className="cbo-ledger-stock">
      {RES4.map((r) => (
        <span key={r} className="cbo-ledger-res num nw">
          <StatIcon k={r} t={RES_ZH[r]} /> {fmtVal(stock[r])}
        </span>
      ))}
    </span>
  );
}

function EventDeltaChips({ delta }: { readonly delta: Readonly<Stock> }) {
  const parts = RES4.filter((r) => Math.abs(delta[r]) > 1e-6);
  if (!parts.length) return <span className="ds-muted-xs nw">无费用</span>;
  return (
    <span className="cbo-ledger-deltas">
      {parts.map((r) => (
        <span key={r} className={`cbo-ledger-delta num nw${delta[r] < 0 ? ' is-spend' : ' is-gain'}`}>
          {RES_SHORT[r]} {fmtSigned(delta[r])}
        </span>
      ))}
    </span>
  );
}

function EventRows({ events, core }: { readonly events: readonly SimCashflowEvent[]; readonly core?: Core }) {
  return (
    <ul className="cbo-ledger-events">
      {events.map((ev) => (
        <li key={ev.seq} className="cbo-ledger-event-row" data-cashflow-kind={ev.kind}>
          <span className="cbo-ledger-time num nw">{mmss(ev.atSec)}</span>
          <span className="cbo-ledger-label">{formatCashflowLabel(ev.labelZh, core)}</span>
          <EventDeltaChips delta={ev.delta} />
        </li>
      ))}
    </ul>
  );
}

export function OpeningLedgerSection({ ledger, core }: { readonly ledger: OpeningLedgerSummary; readonly core?: Core }) {
  const hasZeroEvents = ledger.zeroSecEvents.length > 0;
  const deferred = ledger.firstDeferredPayment;
  const firstPaidClock =
    ledger.firstPaidVillagerQueuedAt !== null && ledger.firstPaidVillagerQueuedAt > 0
      ? `${Math.floor(ledger.firstPaidVillagerQueuedAt / 60)}:${(ledger.firstPaidVillagerQueuedAt % 60)
          .toFixed(1)
          .padStart(4, '0')}`
      : null;

  return (
    <section className="cbo-opening-ledger" aria-label="开局收支" data-testid="cbo-opening-ledger">
      <div className="cbo-ledger-head">
        <strong>开局收支</strong>
        <span className="ds-muted-xs num nw">
          人口 {ledger.preSpendPop.used} / {ledger.preSpendPop.cap}
        </span>
      </div>

      <div className="cbo-ledger-row" data-testid="cbo-ledger-prespend">
        <span className="cbo-ledger-key">扣费前库存</span>
        <StockStrip stock={ledger.preSpendStock} />
      </div>

      {hasZeroEvents ? (
        <EventRows events={ledger.zeroSecEvents} core={core} />
      ) : (
        <p className="cbo-ledger-wait" data-testid="cbo-ledger-zero-wait">
          <Icon name="clock" /> 等待交存 · 尚未支付任何费用
        </p>
      )}

      <div className="cbo-ledger-row is-after" data-testid="cbo-ledger-after">
        <span className="cbo-ledger-key">0:00 可用库存</span>
        <StockStrip stock={ledger.zeroSecAfterStock} />
      </div>

      {!hasZeroEvents && deferred && (
        <div className="cbo-ledger-deferred" data-testid="cbo-ledger-deferred">
          <p className="ds-muted-xs">
            首笔实际支付于 <span className="num nw">约 {mmss(deferred.atSec)}</span>（此前累计交存：
            {RES4.filter((r) => deferred.depositsBeforePayment[r] > 0.05)
              .map((r) => `${RES_SHORT[r]} ${fmtVal(deferred.depositsBeforePayment[r])}`)
              .join(' · ') || '0'}
            ）
          </p>
          <EventRows events={deferred.eventsAtPaymentSec} core={core} />
          <div className="cbo-ledger-row is-after">
            <span className="cbo-ledger-key num nw">{mmss(deferred.atSec)} 批后可用</span>
            <StockStrip stock={deferred.afterStock} />
          </div>
        </div>
      )}

      <p className="cbo-ledger-foot ds-muted-xs">
        <span>
          零秒分工：采食 <span className="num nw">{ledger.zeroSecVillagers.food}</span> · 伐木{' '}
          <span className="num nw">{ledger.zeroSecVillagers.wood}</span> · 建造{' '}
          <span className="num nw">{ledger.zeroSecVillagers.build}</span>
        </span>
        {' · '}
        <span>累计采集 <span className="num nw">0</span>。实时库存曲线显示同一时刻结算后的余额。</span>
        {firstPaidClock && (
          <>
            {' '}
            <span>首名新训村民于 <span className="num nw">{firstPaidClock}</span> 入列，训练费不计入零秒。</span>
          </>
        )}
      </p>
    </section>
  );
}

export function ZeroTcNoLegalActionCard({
  diagnosis,
  suppressAlert = false,
  onAdjustField,
  onRecoverStandard,
}: {
  readonly diagnosis: NoLegalActionDiagnosis;
  readonly suppressAlert?: boolean;
  readonly onAdjustField: (field: StartOverrideField) => void;
  readonly onRecoverStandard: (triggerEl: HTMLElement | null) => void;
}) {
  const deficitText = diagnosis.deficits.map((d) => `${d.shortfall} ${RES_SHORT[d.res]}`).join('、');
  return (
    <section
      className="cbo-banner is-alert cbo-nla-card ds-row"
      role={suppressAlert ? 'status' : 'alert'}
      data-testid="cbo-no-legal-action"
    >
      <Icon name="circle-alert" />
      <div className="cbo-nla-body">
        <strong>没有可行的第一步</strong>
        <p className="cbo-nla-deficit">
          首城还差 <span className="num nw">{deficitText}</span>
        </p>
        <p>{diagnosis.reasonZh}村民携带的资源不能直接用。</p>
        <div className="cbo-banner-actions ds-row-wrap">
          {diagnosis.canAdjustFood && (
            <button type="button" data-testid="cbo-nla-adjust-food" onClick={() => onAdjustField('food')}>
              调整食物
            </button>
          )}
          {diagnosis.canAdjustWood && (
            <button type="button" data-testid="cbo-nla-adjust-wood" onClick={() => onAdjustField('wood')}>
              调整木材
            </button>
          )}
          {diagnosis.canAdjustStone && (
            <button type="button" data-testid="cbo-nla-adjust-stone" onClick={() => onAdjustField('stone')}>
              调整石料
            </button>
          )}
          <button
            type="button"
            className="is-primary"
            data-testid="cbo-nla-recover-standard"
            onClick={(e) => onRecoverStandard(e.currentTarget)}
          >
            恢复通用标准
          </button>
        </div>
      </div>
    </section>
  );
}
