import type { PayoffBlockingReason, PayoffFarmReseed, PayoffOmission, PayoffTcOccupancy } from '../../domain/ecoPayoff';
import { formatClock } from '../../domain/formatTime';
import { Icon } from '../../shared/ui/Icon';
import { renderNumText } from '../../shared/ui/ToolShell';
import { fmtCompact, fmtFixed2 } from './ecoPayoffFormat';

const NUM_UNIT_RE = /([+\-\u2212]?\d+(?:\.\d+)?(?:\s*(?:秒|分钟|村民秒|格|人|名|木|食|金|石|%))?)/g;

/** issue 2614：紧邻净折合与平衡时钟的估算遗漏与方向说明。 */
export function EcoPrecisionNotice({ omissions }: { omissions: readonly PayoffOmission[] }) {
  if (!omissions.length) return null;
  return (
    <div className="eco-precision-box" data-testid="eco-omissions">
      <div className="eco-precision-head">
        <span className="ds-pill ds-tone-warn eco-est-badge" data-testid="eco-precision-badge">
          <Icon name="triangle-alert" />
          <span>估算</span>
        </span>
        <span className="ds-muted-xs">存在以下未完整计入项与影响方向</span>
      </div>
      <ul className="eco-omission-list">
        {omissions.map((o) => (
          <li key={o.key}>
            <span className="eco-omission-dir">{o.directionZh}</span>
            <span className="eco-omission-detail">{renderNumText(o.detail, NUM_UNIT_RE)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** issue 2614：阻断态原因块（非报错红，使用中性/warn 令牌）。 */
export function EcoBlockedNotice({ reasons }: { reasons: readonly PayoffBlockingReason[] }) {
  return (
    <div className="eco-blocked-box" data-testid="eco-blocked-reasons">
      <p className="eco-state-headline eco-incomplete" data-testid="eco-balance">
        仅列已核实的分项，暂不提供净折合与平衡时间。
      </p>
      <ul className="eco-blocked-list">
        {reasons.map((b) => (
          <li key={b.key}>{renderNumText(b.reason, NUM_UNIT_RE)}</li>
        ))}
      </ul>
    </div>
  );
}

/** issue 2614：独轮推车 / 手推车城镇中心占用卡。 */
export function EcoTcOccupancyCard({ tc }: { tc: PayoffTcOccupancy }) {
  return (
    <section className="eco-card eco-special-card ds-card-lg" data-testid="eco-tc-occupancy">
      <div className="eco-section-bar">
        <h2>城镇中心占用</h2>
        <span className="ds-muted-xs">不并入直接研究投入</span>
      </div>
      <div className="eco-special-grid">
        <div className="eco-metric-tile ds-inset">
          <span className="ds-muted-xs">城镇中心占用</span>
          <strong className="num nw">{fmtCompact(tc.researchSeconds)} 秒</strong>
          {tc.tcWorkRate !== 1 && (
            <span className="ds-muted-xs">
              工作率 <span className="num nw">×{fmtCompact(tc.tcWorkRate)}</span>（训练 <span className="num nw">{fmtFixed2(tc.villagerTrainSeconds)} 秒/名</span>）
            </span>
          )}
        </div>
        <div className="eco-metric-tile ds-inset">
          <span className="ds-muted-xs">持续训练时少出</span>
          <strong className="num nw">{fmtFixed2(tc.forgoneVillagers)} 名村民</strong>
          <span className="ds-muted-xs">
            等效食费 <span className="num nw">{fmtCompact(tc.equivalentVillagerFood)} 食物</span>
          </span>
        </div>
        {tc.netLabourEquivalentVillagers !== null && (
          <div className="eco-metric-tile ds-inset eco-special-span">
            <span className="ds-muted-xs">采集效率提升相当于</span>
            <strong className="num nw">
              {tc.netLabourEquivalentVillagers > 0 ? '+' : ''}
              {fmtFixed2(tc.netLabourEquivalentVillagers)} 名村民
            </strong>
          </div>
        )}
      </div>
      {tc.farmZeroWarning && (
        <p className="eco-callout eco-callout-warn" data-testid="eco-wheel-farm-zero">
          0 格农田下推车对农田增幅为 0%，建议改用 1–2 格。
        </p>
      )}
      <p className="note eco-special-note">
        按单程步距往返计算，不含 3×3 农田内翻地挪步与 24 粮/分上限。
      </p>
    </section>
  );
}

/** issue 2614：马轭 / 重犁 / 轮作 即时采集与稳态补种省木并排拆项卡。 */
export function EcoFarmReseedCard({ farm }: { farm: PayoffFarmReseed }) {
  const lifespan = formatClock(farm.singleFarmLifespanSec, { hours: true, rounding: 'nearest' });
  return (
    <section className="eco-card eco-special-card ds-card-lg" data-testid="eco-farm-reseed">
      <div className="eco-section-bar">
        <h2>即时采集与稳态补种省木</h2>
        <span className="ds-muted-xs">
          单田储量 <span className="num nw">{fmtCompact(farm.beforeFoodAmount)}</span>{' '}
          <Icon name="arrow-right" />{' '}
          <span className="num nw">{fmtCompact(farm.afterFoodAmount)}</span> 食物（建田 <span className="num nw">{fmtCompact(farm.farmWoodCost)} 木</span>）
        </span>
      </div>
      <div className="eco-farm-split">
        <div className="eco-metric-tile ds-inset" data-testid="eco-farm-immediate">
          <span className="ds-muted-xs">即时采集增益</span>
          <strong className="num nw">
            {farm.immediateFoodGainPerMin > 0 ? '+' : ''}
            {fmtFixed2(farm.immediateFoodGainPerMin)} 食/分
          </strong>
          <span className="ds-muted-xs">
            期内累计 <span className="num nw">{fmtFixed2(farm.immediateWindowFoodGain)} 食物</span>
          </span>
        </div>
        <div className="eco-metric-tile ds-inset" data-testid="eco-farm-deferred">
          <span className="ds-muted-xs">稳态补种省木（延后兑现）</span>
          <strong className="num nw">{fmtFixed2(farm.woodSavedPerMin)} 木/分</strong>
          <span className="ds-muted-xs">
            期内稳态省木 <span className="num nw">{fmtFixed2(farm.windowWoodSaved)} 木材</span>
          </span>
        </div>
      </div>
      {farm.zeroFarmers ? (
        <p className="eco-callout eco-callout-neutral" data-testid="eco-farm-zero-farmers">
          没有农夫。请在食物栏填写农夫人数，才能估算补种省木。
        </p>
      ) : (
        <p className="eco-callout eco-callout-info" data-testid="eco-farm-lifespan">
          净折合与平衡时间按新田稳态估算，回本可能偏早。旧田不增储量，单块满田约{' '}
          <strong className="num nw">{lifespan}</strong> 耗尽，换新田后才开始省木。若先研后铺，首批新田到{' '}
          <strong className="num nw">{lifespan}</strong> 时可省一次补种木耗。
        </p>
      )}
    </section>
  );
}
