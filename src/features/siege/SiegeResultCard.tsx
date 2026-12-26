/** 攻城拆建筑主结果卡与牵引抛石机共用的结果指标、护甲拆解、团队加成来源、2D 实战入口与停算态原语。 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../data';
import { formatBdrPercent } from '../../domain/damageCore';
import {
  classifySiegeUnit,
  siegeBoundaryNotes,
  SIEGE_AGE_LABELS,
  type DecodedSiegeConfig,
  type SiegeBdrBreakdown,
  type SiegeRegenInfo,
  type SiegeResult,
  type SiegeUnbreakableInfo,
  type SiegeUnitCounter,
} from '../../domain/siege';
import type { Building, Unit } from '../../domain/types';
import { BuildingIcon, UnitIcon } from '../../shared/ui/art';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { Icon } from '../../shared/ui/Icon';
import { SiegeBdrCallout, SiegeCalcDetails, SiegeDamageBreakdownLayer, SiegeRegenCallout } from './SiegeCalcDetails';
import {
  formatRegenAmount,
  formatSiegeDamage,
  formatSiegeExact,
  formatSiegeRealSeconds,
  formatSiegeSeconds,
  siegeShowsGarrisonNote,
  siegeUnbuildableReason,
  siegeUntrainableReason,
  type SiegeConditionSummary,
} from './siegeDisplay';

export { SiegeBdrCallout, SiegeRegenCallout };

export function SiegeResultIdentity({
  u,
  b,
  count,
  counter,
  sourceNote,
  asHeading,
}: {
  u: Unit;
  b: Building;
  count: number;
  counter: SiegeUnitCounter;
  sourceNote?: string | null;
  asHeading: boolean;
}) {
  const label = (
    <>
      <span className="num nw">{count} {counter}</span> {u.zh} 拆 {b.zh}
    </>
  );
  return (
    <div className="siege-identity ds-row ds-min-0">
      <UnitIcon u={u} />
      <div className="ds-min-0">
        {sourceNote && <p className="siege-source-note ds-muted-xs" data-testid="siege-source-note">{sourceNote}</p>}
        {asHeading ? (
          <h2 id="siege-result-title" className="calc-dock-target" tabIndex={-1}>{label}</h2>
        ) : (
          <div className="siege-identity-title">{label}</div>
        )}
      </div>
    </div>
  );
}

export function SiegeTwoLineConditions({
  u,
  b,
  count,
  counter,
  config,
  attackTechNames,
  armorTechNames,
  targetHp,
  bdr,
  regen,
  ownTeamBonusNotes,
  extraBadge,
}: {
  u?: Unit;
  b: Building;
  count?: number;
  counter?: SiegeUnitCounter;
  config: DecodedSiegeConfig;
  attackTechNames: readonly string[];
  armorTechNames: readonly string[];
  targetHp?: number;
  bdr?: SiegeBdrBreakdown;
  regen?: SiegeRegenInfo;
  ownTeamBonusNotes?: readonly string[];
  extraBadge?: ReactNode;
}) {
  const atkCivZh = config.civ ? (civByEn(config.civ)?.zh ?? config.civ) : '不限文明';
  const defCivZh = config.dciv ? (civByEn(config.dciv)?.zh ?? config.dciv) : '通用';
  const showGarrisonNote = siegeShowsGarrisonNote(b, config.dciv);
  return (
    <div className="siege-cond-lines" data-testid="siege-conditions">
      <div className="siege-cond-row">
        {u && <UnitIcon u={u} />}
        <span className="siege-cond-k">攻方</span>
        <span className="siege-cond-v">
          {u && count !== undefined && counter && (
            <>
              <span className="num nw">{count} {counter}</span> {u.zh}
              <span aria-hidden="true"> · </span>
            </>
          )}
          <span className="nw">{atkCivZh}</span>
          <span aria-hidden="true"> · </span>
          <span className="nw">{SIEGE_AGE_LABELS[config.aage]}时代</span>
          {u && (u.id === 1258 || u.id === 422 || u.id === 548) && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="nw" data-testid="siege-cond-gar">{config.gar > 0 ? <>每台驻兵 <span className="num nw">{config.gar} 名</span></> : '空车'}</span>
            </>
          )}
          <span aria-hidden="true"> · </span>
          <span>{attackTechNames.length ? attackTechNames.join('、') : '未选科技'}</span>
        </span>
      </div>
      <div className="siege-cond-row" data-testid="siege-cond-target">
        <BuildingIcon b={b} />
        <span className="siege-cond-k">守方</span>
        <span className="siege-cond-v">
          <span className="nw">{b.zh}</span>
          <span aria-hidden="true"> · </span>
          <span className="nw">{defCivZh}</span>
          <span aria-hidden="true"> · </span>
          <span className="nw">{SIEGE_AGE_LABELS[config.bage]}时代</span>
          <span aria-hidden="true"> · </span>
          <span>{armorTechNames.length > 0 ? armorTechNames.join('、') : '未选科技'}</span>
          {targetHp !== undefined && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="num nw">{targetHp} HP</span>
            </>
          )}
          {showGarrisonNote && (
            <> <span className="nw" data-testid="siege-garrison-inline"><span aria-hidden="true">· </span>未计驻军</span></>
          )}
        </span>
      </div>
      {ownTeamBonusNotes && ownTeamBonusNotes.length > 0 && (
        <ul className="siege-team-notes" data-testid="siege-team-bonus-notes">
          {ownTeamBonusNotes.map((note) => (
            <li key={note} className="siege-team-note">
              <Icon name="shield-half" />
              <span>{note}</span>
            </li>
          ))}
        </ul>
      )}
      {(bdr || regen || extraBadge) && (
        <div className="siege-conds ds-wrap-sm">
          {extraBadge}
          {bdr && (
            <span className="siege-cond siege-cond-bdr" data-testid="siege-cond-bdr">
              <Icon name="shield-half" />
              <span>额外伤减免 <span className="num nw">{formatBdrPercent(bdr.rate)}</span>（基础伤全额）</span>
            </span>
          )}
          {regen && (
            <span className="siege-cond siege-cond-regen" data-testid="siege-cond-regen">
              <Icon name="heart-pulse" />
              <span>自愈 <span className="num nw">{regen.regenPerMin} HP/分</span></span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function SiegeVerifiedBody({
  result,
  count,
  interval,
  hitsLabel,
  shotLabel,
  showGarrisonNote,
  zeroRealAsZero = false,
  boundaryNotes = [],
  hasSpeedTechNote = false,
  extraHowNotes,
}: {
  result: Extract<SiegeResult, { verified: true }>;
  count: number;
  interval: number;
  hitsLabel: string;
  shotLabel: string;
  showGarrisonNote: boolean;
  zeroRealAsZero?: boolean;
  boundaryNotes?: readonly string[];
  hasSpeedTechNote?: boolean;
  extraHowNotes?: ReactNode;
}) {
  const volleyDamage = result.damage * count;
  const realText = zeroRealAsZero && result.realSeconds === 0 ? '0' : formatSiegeRealSeconds(result.realSeconds);
  const rg = result.ramGarrison;

  return (
    <>
      <div className="siege-hero-box">
        <div className="siege-hero-main">
          <span className="siege-hero-label">预计拆除用时 · 首击从 <span className="num nw">0 秒</span>起算</span>
          <div className="siege-hero-value">
            <span className="nw">
              <span className="siege-hero-num num" data-testid="siege-game-seconds">{formatSiegeSeconds(result.gameSeconds)}</span>
              <span className="siege-hero-unit"> 游戏秒</span>
            </span>
            {result.hits === 1 && <span className="siege-first-kill nw" data-testid="siege-first-kill">首轮击毁</span>}
          </div>
        </div>
        <div className="siege-hero-side">
          <div className="siege-hero-sub">
            <span className="siege-hero-sub-label">{hitsLabel}</span>
            <strong className="num nw"><span data-testid="siege-hits">{result.hits}</span> 轮</strong>
          </div>
          <div className="siege-hero-sub">
            <span className="siege-hero-sub-label"><span className="num nw">1.7</span> 倍速现实秒</span>
            <strong className="num nw"><span data-testid="siege-real-seconds">{realText}</span> 秒</strong>
          </div>
        </div>
      </div>

      {rg && (
        <div className="siege-march-bar" data-testid="siege-march-bar">
          <p className="siege-march-line">
            <Icon name="footprints" />
            <span>
              接敌前行军<span aria-hidden="true">　</span>
              <strong className="num nw">{rg.effectiveSpeed.toFixed(2)} 格/秒</strong>
              <span aria-hidden="true">　</span>
              <span className="num nw">10 格</span>约 <strong className="num nw">{rg.march10TilesSeconds.toFixed(1)} 秒</strong>
            </span>
          </p>
          <p className="siege-note siege-march-sub">仅供参考，行军时间不计入拆除用时。</p>
        </div>
      )}

      <dl className="siege-breakdown" data-testid="siege-breakdown">
        {([
          [shotLabel, 'siege-shot-damage', formatSiegeDamage(result.damage)],
          ['整队每轮', 'siege-volley-damage', formatSiegeDamage(volleyDamage)],
          ['目标生命', 'siege-target-hp', `${result.targetHp} HP`],
          ['轮间隔', 'siege-interval', `${formatSiegeSeconds(interval)} 秒`],
        ] as const).map(([label, testId, value]) => (
          <div key={testId}>
            <dt>{label}</dt>
            <dd className="num nw" data-testid={testId}>{value}</dd>
          </div>
        ))}
      </dl>

      <SiegeCalcDetails
        result={result}
        count={count}
        interval={interval}
        realText={realText}
        showGarrisonNote={showGarrisonNote}
        boundaryNotes={boundaryNotes}
        hasSpeedTechNote={hasSpeedTechNote}
        extraHowNotes={extraHowNotes}
      />
    </>
  );
}

export function SiegeUnbreakableSection({
  ub,
  beforeBanner,
  actionsSlot,
}: {
  ub: SiegeUnbreakableInfo;
  beforeBanner?: ReactNode;
  actionsSlot?: ReactNode;
}) {
  return (
    <section className="siege-unbreakable" data-testid="siege-unbreakable" aria-labelledby="siege-unverified-why">
      {beforeBanner}
      <div className="siege-unbreakable-banner">
        <h2 id="siege-unverified-why" className="calc-dock-target" tabIndex={-1}>
          <Icon name="triangle-alert" />
          <span>持续打不掉</span>
        </h2>
      </div>
      <p className="siege-unbreakable-lead">
        单轮齐射未击毁目标，且两轮间隔回复已完全抵消本轮伤害（每轮净损{' '}
        <span className="num nw">{formatSiegeExact(ub.volleyDamage)} − {formatRegenAmount(ub.regenPerInterval)} = {formatSiegeExact(ub.volleyDamage - ub.regenPerInterval)} HP</span>），不输出总时间或无穷大。
      </p>
      <dl className="siege-breakdown" data-testid="siege-breakdown">
        {([
          ['整队每轮', formatSiegeDamage(ub.volleyDamage)],
          ['轮间自愈上限', `+${formatRegenAmount(ub.regenPerInterval)} HP`],
          ['目标生命', `${ub.targetHp} HP`],
          ['轮间隔', `${formatSiegeSeconds(ub.interval)} 秒`],
        ] as const).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="num nw">{value}</dd>
          </div>
        ))}
      </dl>
      {ub.damageBreakdown.length > 0 && (
        <SiegeDamageBreakdownLayer
          damageBreakdown={ub.damageBreakdown}
          minimumDamageFloor={ub.minimumDamageFloor}
        />
      )}
      {ub.bdr && <SiegeBdrCallout bdr={ub.bdr} />}
      <SiegeRegenCallout regen={{ regenPerMin: ub.regenPerMin }} showWithoutRegen={false} />
      <p className="siege-note siege-unbreakable-guide">可增加攻方数量、勾选攻方科技，或更换更高单轮爆发的攻城单位。</p>
      {actionsSlot}
    </section>
  );
}

export function SiegeResultFoot({ showSpeedFormula = false }: { showSpeedFormula?: boolean }) {
  return (
    <div className="siege-result-foot ds-row-wrap-between ds-muted-xs">
      {showSpeedFormula && <span>理想命中 · 首轮 <span className="num nw">t = 0</span> · <span className="num">1.7</span> 倍速换算</span>}
      <span className="siege-data ds-inline-sm">
        <Icon name="database" />
        <span className="num">DE {__DATA_SOURCES__.patch.build}</span>
      </span>
    </div>
  );
}

interface SiegeResultCardProps {
  u: Unit;
  b: Building;
  config: DecodedSiegeConfig;
  counter: SiegeUnitCounter;
  result: SiegeResult;
  interval: number | null;
  conditions?: SiegeConditionSummary;
  attackTechNames: readonly string[];
  armorTechNames: readonly string[];
  sourceNote?: string | null;
  duelHref?: string | null;
  actionsSlot?: ReactNode;
  traction?: boolean;
  onReselectUnit?: () => void;
  onClearCiv?: () => void;
  onFocusTarget?: (fieldId: 'siege-building' | 'siege-defender-civ') => void;
}

export function SiegeResultCard({
  u,
  b,
  config,
  counter,
  result,
  interval,
  attackTechNames,
  armorTechNames,
  sourceNote,
  duelHref,
  actionsSlot,
  traction = false,
  onReselectUnit,
  onClearCiv,
  onFocusTarget,
}: SiegeResultCardProps) {
  const extraBadge = traction ? <span className="siege-cond siege-cond-active nw">主弹理想齐射</span> : undefined;
  const header = (
    asHeading: boolean,
    bdr?: SiegeBdrBreakdown,
    regen?: SiegeRegenInfo,
    targetHp?: number,
    ownTeamBonusNotes?: readonly string[],
  ) => (
    <>
      <SiegeResultIdentity u={u} b={b} count={config.n} counter={counter} sourceNote={sourceNote} asHeading={asHeading} />
      <SiegeTwoLineConditions
        u={u}
        b={b}
        count={config.n}
        counter={counter}
        config={config}
        attackTechNames={attackTechNames}
        armorTechNames={armorTechNames}
        targetHp={targetHp}
        bdr={bdr}
        regen={regen}
        ownTeamBonusNotes={ownTeamBonusNotes}
        extraBadge={extraBadge}
      />
    </>
  );

  if (result.verified) {
    const resolvedInterval = interval ?? u.rof;
    const baseBoundaryNotes = siegeBoundaryNotes(u, config.civ);
    const boundaryNotes =
      u.id === 1258 && config.techs.includes(575) && !baseBoundaryNotes.includes('只算主目标，未计邻近溅射。')
        ? ['只算主目标，未计邻近溅射。', ...baseBoundaryNotes]
        : baseBoundaryNotes;
    const hasSpeedTechNote = config.techs.includes(6) || (config.civ === 'Shu' && config.aage >= 3);
    return (
      <section className={traction ? 'siege-result siege-traction-result' : 'siege-result'} data-testid="siege-result" aria-labelledby="siege-result-title">
        {header(true, result.bdr, result.regen, result.targetHp, result.ownTeamBonusNotes)}
        <SiegeVerifiedBody
          result={result}
          count={config.n}
          interval={resolvedInterval}
          hitsLabel={traction ? '齐射轮数' : '轮数'}
          shotLabel={traction ? '单发主弹伤害' : '单击伤害'}
          showGarrisonNote={siegeShowsGarrisonNote(b, config.dciv)}
          zeroRealAsZero={traction}
          boundaryNotes={boundaryNotes}
          hasSpeedTechNote={hasSpeedTechNote}
          extraHowNotes={
            traction ? (
              <div className="siege-how" data-testid="siege-how">
                {config.civ === 'Wu' && <p className="siege-wu-note">未计吴国卧虎副弹。</p>}
                <p>假设每台主弹都命中。目录准确度为 30%，不是对这座建筑的实战命中率，不用于折算耗时。</p>
                <p>
                  首轮在 <span className="num">0</span> 游戏秒，随后每隔 <span className="num">{formatSiegeSeconds(resolvedInterval)}</span> 游戏秒齐射。不含走位、展开、前摇、弹道飞行、维修或反击。
                </p>
              </div>
            ) : undefined
          }
        />
        {duelHref && (
          <div className="siege-duel-entry-wrap">
            <Link className="siege-duel-entry" data-testid="siege-duel-entry" to={duelHref}>
              <Icon name="swords" />
              <span>带入 2D 混编实战（含防御建筑还击）</span>
            </Link>
            {config.gar > 0 && (
              <p className="siege-note siege-duel-gar-note" data-testid="siege-duel-gar-note">混编需另选乘员，带入时先按空车。</p>
            )}
          </div>
        )}
        {actionsSlot}
        <SiegeResultFoot showSpeedFormula={!traction} />
      </section>
    );
  }

  if (result.code === 'unbreakable' && result.unbreakable) {
    return (
      <SiegeUnbreakableSection
        ub={result.unbreakable}
        beforeBanner={header(false, result.unbreakable.bdr, undefined, result.unbreakable.targetHp, result.unbreakable.ownTeamBonusNotes)}
        actionsSlot={actionsSlot}
      />
    );
  }

  const isUntrainable = result.code === 'untrainable';
  const isUnbuildable = result.code === 'unbuildable';
  if (isUntrainable || isUnbuildable || traction) {
    const stateAttr = isUntrainable ? 'untrainable' : isUnbuildable ? 'unbuildable' : 'missing-data';
    const zhCiv = config.civ ? (civByEn(config.civ)?.zh ?? config.civ) : '不限文明';
    const heading = isUntrainable ? '当前文明无法训练' : isUnbuildable ? '该文明不可建造' : '目标数据不全，暂不计算';
    const reason = isUntrainable
      ? traction
        ? `${zhCiv}无法训练牵引抛石机。可换为魏、蜀或吴，也可更换攻城单位。`
        : siegeUntrainableReason(u, config.civ)
      : isUnbuildable
        ? siegeUnbuildableReason(b, config.dciv)
        : result.code === 'missing-target-hp'
          ? `${b.zh}缺少目标生命数据，无法核对齐射轮数。可更换目标建筑。`
          : `${b.zh}缺少「${result.missingCategory ?? '所有建筑'}」类别的护甲数据，无法核对单发伤害。可更换目标建筑。`;
    return (
      <section className={traction ? 'siege-result siege-traction-state' : 'siege-result siege-state-warn'} data-testid="siege-unverified" data-state={stateAttr} aria-labelledby="siege-unverified-why">
        {header(false)}
        <h2 id="siege-unverified-why" className="calc-dock-target siege-state-heading" tabIndex={-1}>
          <Icon name="triangle-alert" />
          <span>{heading}</span>
        </h2>
        <p data-testid="siege-unverified-reason">{reason}</p>
        {(isUntrainable || isUnbuildable) && (
          <div className="siege-recovery-actions ds-row-wrap">
            {isUntrainable && onReselectUnit && (
              <button type="button" className="siege-action-btn is-primary" data-testid="siege-reselect-unit" onClick={onReselectUnit}>
                <Icon name="search" /><span>重选单位</span>
              </button>
            )}
            {isUntrainable && onClearCiv && (
              <button type="button" className="siege-action-btn" data-testid="siege-clear-civ" onClick={onClearCiv}>
                <span>清除攻方文明</span>
              </button>
            )}
            {isUnbuildable && onFocusTarget && (
              <>
                <button type="button" className="siege-action-btn is-primary" onClick={() => onFocusTarget('siege-building')}>
                  <span>更换目标建筑</span>
                </button>
                <button type="button" className="siege-action-btn" onClick={() => onFocusTarget('siege-defender-civ')}>
                  <span>更换守方文明</span>
                </button>
              </>
            )}
          </div>
        )}
        {actionsSlot}
        {traction && !isUntrainable && !isUnbuildable && (
          <div className="siege-gap-feedback ds-row-wrap"><FeedbackLink kind="data" label="反馈数据缺口" /></div>
        )}
      </section>
    );
  }

  const unitCls = classifySiegeUnit(u);
  const heading = unitCls.heading ?? '规则未核实，暂不计算';
  const body = unitCls.reason ?? result.reason;
  return (
    <section className="siege-unverified" data-testid="siege-unverified" data-state={unitCls.kind} aria-labelledby="siege-unverified-why">
      {header(false)}
      <h2 id="siege-unverified-why" className="calc-dock-target siege-state-heading" tabIndex={-1}>
        <Icon name="circle-alert" />
        <span>{heading}</span>
      </h2>
      <p data-testid="siege-unverified-reason">{body}</p>
      {onReselectUnit && (
        <div className="siege-recovery-actions ds-row-wrap">
          <button type="button" className="siege-action-btn is-primary" data-testid="siege-reselect-unit" onClick={onReselectUnit}>
            <Icon name="search" /><span>重选单位</span>
          </button>
        </div>
      )}
      {actionsSlot}
      <div className="siege-gap-feedback ds-row-wrap"><FeedbackLink kind="data" label="反馈数据缺口" /></div>
    </section>
  );
}
