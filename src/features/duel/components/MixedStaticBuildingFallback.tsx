/**
 * issue 2075：纯建筑守波或双空静态建筑不可交火时的独立静态回落状态卡（在 MixedResult 外层早退渲染，零 React Hooks 冲突）。
 */
import type { Ref, RefObject } from 'react';
import { civByEn } from '../../../data';
import { FIGHT_CAP, FIGHT_TIME } from '../../../domain/contactFight';
import { TEAM_BONUSES } from '../../../domain/effects';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE_LABEL } from '../../../domain/mixedFight';
import { AGE_ZH } from '../../../domain/ratings';
import { parseRelicCount } from '../../../domain/relicParams';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { mixedSideCanKite } from '../logic/duelKiteView';
import { BUILDING_PLACEMENT_META } from '../logic/mixedBuildings';
import { mixedSideRelicMatchedUnits, type MixedSideView } from '../logic/mixedDuel';
import { MIXED_ENGINE_MODEL_LABEL, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { CONTACT_BOUNDARY } from './ContactSummary';

export function MixedRules() {
  return (
    <aside className="mix-info mix-rules" aria-label="混编规则">
      <details>
        <summary className="mix-rules-summary">
          <span className="mix-rules-main">
            <Icon name="info" className="ic mix-rules-ic" />
            <strong className="mix-rules-title">{MIXED_RULE_LABEL}</strong>
            <span className="mix-rules-brief">单侧 {SIM2D_MAX_PER_SIDE} 实体以内运行 2D 逐单位仿真（含防御建筑与驻军），超限自动回落快速解析引擎</span>
          </span>
          <span className="mix-rules-toggle">
            <span className="mix-rules-more">查看完整规则</span>
            <span className="mix-rules-less">收起规则</span>
            <Icon name="chevron-down" className="ic mix-rules-chevron" />
          </span>
        </summary>
        <div className="mix-rules-body">
          <p>
            每方可填 <span className="num nw">0–3 行</span>野战兵、配置 <span className="num nw">0–3 座</span>防御建筑，至少要有{' '}
            <span className="num nw">1</span> 个参战实体，也可只用建筑守波。双方各不超过 <span className="num nw">{SIM2D_MAX_PER_SIDE} 个实体</span>
            （野战兵、建筑和可战斗驻军合计）时，采用确定性 2D 逐单位仿真。
          </p>
          <p className="mix-order-callout">
            <strong>从前到后依次为阵前建筑、近战、居中建筑、远程、阵后建筑。</strong>
            近战之间、远程之间，都按填写顺序从前往后排。只交换相邻的近战和远程，起始站位不变。
          </p>
          <p>
            仿真包含防御建筑与驻军齐射、建筑倒塌后驻军出战、碰撞挤压、攻击前摇、弹道飞行、目标分散、溅射、践踏、穿透、高地、散阵、窄口与已接入特色战斗机制。
          </p>
          <p>
            任一方超限时自动回落快速解析，按填写顺序估算交锋（每方最多 <span className="num nw">{FIGHT_CAP} 个单位</span>）。
          </p>
          <ul>
            <li>
              初始站位固定。同一版本下，配置和种子相同即可复现战果。仅当弹道命中或散射有随机波动时，才能在回放区换弹道随机种子重试，或运行{' '}
              <span className="num nw">10 局</span>查看弹道波动。无随机波动时，结果完全确定。
            </li>
            <li>
              沿用本站伤害类别、护甲、无视护甲、额外伤害减免、同型满额多弹丸、近战圆形践踏与远程溅射/直线穿透口径；2D
              仿真支持高地坡度（含鞑靼、格鲁吉亚被动）、散阵 <span className="num nw">2.0×</span> 错排与窄口 <span className="num nw">4.0 格</span>
              通道，默认开启标准远程溅射友军误伤（含女真军事单位 <span className="num nw">
                -50%
              </span> 减免，可切关闭对照微操避伤；近战践踏与直线穿透免友伤；超 <span className="num nw">{SIM2D_MAX_PER_SIDE} 人</span>
              回落解析不计友伤、防御建筑与驻军、高地、散阵、窄口与上述特色机制）。
            </li>
            <li>
              仍不含建筑战中维修、手动进出驻军、建筑内回血、持续产兵、僧侣招降与治疗及微操躲箭；达到 <span className="num nw">{FIGHT_TIME} 游戏秒</span>
              时限或双方拉扯脱离接战时停止，显示停止时的存活数量。
            </li>
            <li>{CONTACT_BOUNDARY}</li>
          </ul>
        </div>
      </details>
    </aside>
  );
}

export function MixedStaticBuildingFallback({
  outcome,
  input,
  a,
  b,
  envView,
  hasModeledSplash,
  friendlyFireOnAllies,
  formatUnitLabel,
  resultElRef,
  headingRef,
  onRetrySim2d,
  onEdit,
  onShare,
}: {
  readonly outcome: DuelResolvedOutcome;
  readonly input: MixedDuelInput;
  readonly a: MixedSideView;
  readonly b: MixedSideView;
  readonly envView?: DuelBattleEnvView;
  readonly hasModeledSplash: boolean;
  readonly friendlyFireOnAllies: boolean;
  readonly formatUnitLabel: (unit: Unit) => string;
  readonly resultElRef?: Ref<HTMLElement>;
  readonly headingRef: RefObject<HTMLHeadingElement>;
  readonly onRetrySim2d?: () => void;
  readonly onEdit: () => void;
  readonly onShare: () => void;
}) {
  const fb = outcome.fallbackNotice;
  const isUnreachable = fb?.reason === 'zero-speed-unreachable';
  const isWorkerError = fb?.kind === 'worker-error';

  const overSide = fb?.side ?? (fb && fb.na > fb.limit ? 'a' : fb && fb.nb > fb.limit ? 'b' : undefined);
  const overCount = overSide === 'a' ? fb?.na : fb?.nb;
  const pureSide = a.rows.length === 0 ? 'A' : b.rows.length === 0 ? 'B' : '';
  const isOverCap = fb?.reason === 'over-unit-cap';
  const isTimeout = Boolean(fb?.isTimeout);

  const title = isUnreachable ? '当前阵地无法交火' : isWorkerError && isTimeout ? '后台计算超时' : '本局未生成结果';

  const detail = isUnreachable
    ? '双方都没有可用的进攻手段。请调整建筑或部队。'
    : isWorkerError
      ? '未取得可用结果。可以按原配置重试，或减少参战数量。'
      : isOverCap && overSide && overCount !== undefined
        ? `${overSide.toUpperCase()} 方有 ${overCount} 个实体，超过每侧 ${fb.limit} 个的上限。${pureSide ? `${pureSide} 方只有建筑和驻军，无法使用野战快速解析。` : '无法使用野战快速解析。'}`
        : '未取得可用结果。请调整建筑、驻军或野战部队后重新计算。';

  return (
    <section
      className="mix-result mix-static-fallback"
      ref={resultElRef}
      data-testid="mixed-result"
      data-t="mix-static-building-fallback"
      aria-labelledby="mix-result-title"
    >
      <div className="mix-result-head">
        <div>
          <p className="mix-eyebrow is-fallback" data-t="mix-result-eyebrow">
            混编结果 · 无可用结果
          </p>
          <h2 id="mix-result-title" ref={headingRef} tabIndex={-1}>
            <Icon name="info" /> {title}{' '}
            <span className="duel-engine-pill is-fallback" data-t="duel-engine-pill">
              无可用结果
            </span>
          </h2>
        </div>
      </div>

      <div className="mix-warning mix-static-fallback-card" role="status">
        <p>{detail}</p>
        {isOverCap && overSide && fb && (
          <p className="note">
            请将 {overSide.toUpperCase()} 方实体总数调至 <span className="num nw">{fb.limit}</span> 以内后重新计算。
          </p>
        )}
        {isWorkerError && (
          <p className="note">{isTimeout ? '后台 2D 推演超过保护时限，本次未生成可用结果。' : '后台 2D 推演异常中断，本次未生成可用结果。'}</p>
        )}
      </div>

      <MixedInputSnapshot
        outcome={outcome}
        input={input}
        a={a}
        b={b}
        envView={envView}
        hasModeledSplash={hasModeledSplash}
        friendlyFireOnAllies={friendlyFireOnAllies}
        formatUnitLabel={formatUnitLabel}
      />

      <div className="bar mix-result-actions">
        {isWorkerError && onRetrySim2d && (
          <button type="button" className="pri" data-t="replay-worker-retry" onClick={onRetrySim2d}>
            <Icon name="refresh-cw" />
            重新尝试 2D 推演
          </button>
        )}
        <button type="button" onClick={onEdit}>
          <Icon name="arrow-left" />
          修改配置
        </button>
        <button type="button" className={isWorkerError && onRetrySim2d ? undefined : 'pri'} onClick={onShare}>
          <Icon name="copy" />
          复制当前配置链接
        </button>
      </div>
    </section>
  );
}

export function MixedInputSnapshot({
  outcome,
  input,
  a,
  b,
  envView,
  hasModeledSplash,
  friendlyFireOnAllies,
  formatUnitLabel,
}: {
  readonly outcome: DuelResolvedOutcome;
  readonly input: MixedDuelInput;
  readonly a: MixedSideView;
  readonly b: MixedSideView;
  readonly envView?: DuelBattleEnvView;
  readonly hasModeledSplash: boolean;
  readonly friendlyFireOnAllies: boolean;
  readonly formatUnitLabel: (unit: Unit) => string;
}) {
  return (
    <details className="mix-input-snapshot">
      <summary>本次输入与版本</summary>
      {(['a', 'b'] as const).map((key) => {
        const s = input[key],
          sideView = key === 'a' ? a : b;
        const showMode = mixedSideCanKite(sideView);
        const showRelics = mixedSideRelicMatchedUnits(s.civ, sideView.rows).length > 0;
        const ownTeamLabels = TEAM_BONUSES.filter(([teamCiv, , applies]) => teamCiv === s.civ && sideView.rows.some((r) => r.unit && applies(r.unit))).map(
          ([, label]) => `${label}（已自动计入）`,
        );
        return (
          <p key={key}>
            {key.toUpperCase()}：{civByEn(s.civ)?.zh ?? s.civ} / {AGE_ZH[+s.age]} / 科技：
            {s.techs.map((id) => sideView.techs.find((o) => String(o.t.id) === id)?.t.zh ?? id).join('、') || '无科技'}
            {ownTeamLabels.length > 0 && (
              <>
                {' '}
                / 本方常驻团队加成：
                <NumWrappedText text={ownTeamLabels.join('、')} />
              </>
            )}
            {showMode && <> / 作战模式：{s.kite === true ? '边走边射（拉扯）' : '站桩输出'}</>}
            {showRelics && (
              <>
                {' '}
                / 驻守圣物：<span className="num nw">{parseRelicCount(s.relics)} 件</span>
              </>
            )}
            <br />
            单位与数量：
            {s.rows.length > 0 ? (
              s.rows.map((r, i) => {
                const unit = sideView.rows[i]?.unit;
                return (
                  <span key={r.uid}>
                    {i > 0 && '；'}
                    {unit ? formatUnitLabel(unit) : ''} <span className="num nw">× {r.qty}</span>
                  </span>
                );
              })
            ) : (
              <span>无野战兵（纯建筑守波）</span>
            )}
            {sideView.buildings && sideView.buildings.length > 0 && (
              <>
                <br />
                防御建筑：
                {sideView.buildings.map((bv, bi) => {
                  const garSummary = bv.garrisonRows.length
                    ? `（驻 ${bv.garrisonRows.map((g) => `${g.candidate?.zh ?? g.unit?.zh ?? g.canonicalId}×${g.count}`).join('、')}）`
                    : '';
                  return (
                    <span key={bi}>
                      {bi > 0 && '；'}
                      {bv.building?.zh ?? bv.input.bid} [{BUILDING_PLACEMENT_META[bv.input.pos].label}]{garSummary}
                    </span>
                  );
                })}
              </>
            )}
          </p>
        );
      })}
      <p>人数与顺序见上表；生命合计按每个存活个体实际生命相加。展示值四舍五入不影响逐击计算。</p>
      <p data-t="mix-snapshot-env">战场环境：{envView?.snapshotLine ?? '平地 · 标准开阔（默认）'}。</p>
      {hasModeledSplash && (
        <p data-t="mix-snapshot-ff">
          {outcome.engineKind === 'static-fallback'
            ? '远程溅射友军误伤：本局未生成可用战斗结果。'
            : outcome.engineKind !== 'sim2d'
              ? '远程溅射友军误伤：当前已回落快速解析引擎，本场未计入友军误伤。'
              : friendlyFireOnAllies
                ? '远程溅射友军误伤：开启（默认真实物理）。'
                : '远程溅射友军误伤：已关闭（假设避开友军）。'}
        </p>
      )}
      <p data-t="mix-snapshot-rule">
        规则：
        {outcome.engineKind === 'sim2d'
          ? `${MIXED_ENGINE_MODEL_LABEL.sim2d}（${input.rule}）`
          : outcome.engineKind === 'analytic-fallback'
            ? outcome.fallbackNotice?.reason === 'worker-error'
              ? `${MIXED_ENGINE_MODEL_LABEL['analytic-fallback']}（2D 后台推演超时/异常回落；${input.rule}）`
              : `${MIXED_ENGINE_MODEL_LABEL['analytic-fallback']}（单侧超 ${outcome.fallbackNotice?.limit ?? SIM2D_MAX_PER_SIDE} 人自动回落；${input.rule}）`
            : `${MIXED_ENGINE_MODEL_LABEL['static-fallback']}（${input.rule}）`}
        。链接只保存配置，不回放历史战果；当前数据版本打开将自动计算。
      </p>
      <p className="mix-pin">固定数据标识：{input.data}</p>
    </details>
  );
}
