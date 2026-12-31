/** 纯建筑守波或双空静态建筑不可交火时的独立静态回落状态卡与混编输入快照。 */
import type { Ref, RefObject } from 'react';
import { civByEn } from '../../../data';
import { FIGHT_CAP, FIGHT_TIME } from '../../../domain/contactFight';
import { TEAM_BONUSES } from '../../../domain/effects';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import { AGE_ZH } from '../../../domain/ratings';
import { parseRelicCount } from '../../../domain/relicParams';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { mixedSideCanKite } from '../logic/duelKiteView';
import { BUILDING_PLACEMENT_META } from '../logic/mixedBuildings';
import { mixedSideRelicMatchedUnits, type MixedSideView } from '../logic/mixedDuel';
import { MIXED_ENGINE_MODEL_LABEL, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { KiteContactBoundary } from './KiteSummaryCard';

export function MixedRules({ hasBuildings = false, hasKite = false }: { hasBuildings?: boolean; hasKite?: boolean }) {
  const build = DATA_SOURCES.patch?.build ?? '待确认';
  return (
    <aside className="mix-info mix-rules" aria-label="混编规则">
      <details className="ds-disclosure ds-disclosure--inset">
        <summary className="mix-rules-summary">
          <span className="mix-rules-main">
            <Icon name="info" className="ic mix-rules-ic" />
            <strong className="mix-rules-title">混编规则</strong>
            <span className="mix-rules-brief">每方最多 <span className="num nw">{SIM2D_MAX_PER_SIDE} 个</span>实体可用 2D</span>
          </span>
          <span className="mix-rules-toggle ds-disclosure-end">
            <span className="mix-rules-more">查看完整规则</span>
            <span className="mix-rules-less">收起规则</span>
            <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
          </span>
        </summary>
        <div className="mix-rules-body">
          <section className="mix-rules-sec">
            <h2>编队与站位</h2>
            <p>每方可配 <span className="num nw">0–3 行</span>野战兵和 <span className="num nw">0–3 座</span>防御建筑，至少派出 <span className="num nw">1 个实体</span>，也可只用建筑守波。</p>
            <p>从前到后依次为阵前建筑、近战、居中建筑、远程、阵后建筑。同类按行序排列，只对调相邻近战和远程不改变起始站位。</p>
            <p>初始站位固定。同版本、同配置、同种子可复现。仅弹道命中或散射有随机波动时可换种子重试或运行 <span className="num nw">10 局</span>。</p>
          </section>
          <section className="mix-rules-sec">
            <h2>伤害与已计入</h2>
            <p>沿用伤害类别与对应护甲、无视护甲、额外伤害减免和同型满额多弹丸规则。</p>
            <p>
              2D 仿真逐单位计算移动、碰撞、攻击前摇、弹道飞行与目标分散。高地按固定高差和文明被动结算，可选散阵{' '}
              <span className="num nw">2.0×</span> 错排或窄口 <span className="num nw">4.0 格</span>通道。
            </p>
            <p>
              计入溅射、践踏与穿透。标准远程溅射默认开启友伤，可关闭作对照。女真军事单位所受友伤{' '}
              <span className="num nw">-50%</span>。近战践踏与直线穿透不伤友军。
            </p>
            {hasBuildings && <p>支持 <span className="num nw">9 种</span>陆战防御建筑与驻军协同，计入齐射、近射死角与建筑倒塌后驻军满血出战。</p>}
            <p>蓄力、护盾、光环和命中效果等特色机制，有适用项时见战果区「本场已计入特色机制」。</p>
            <p>
              只有诸葛弩、钦察和研发弩箭匣的蜀步弓系延长周期。每支副箭增加 <span className="num nw">0.221667</span> 秒。钦察和蜀弩箭匣按诸葛弩的间隔估算，待实机复测。
            </p>
            <p>快速解析只估算野战兵，按每轮期望和实效周期计算。建筑驻军齐射不增加连射耗时。</p>
            <p>本局实际贡献见『机制核算与边界』。</p>
            {hasKite && <p><KiteContactBoundary /></p>}
          </section>
          <section className="mix-rules-sec">
            <h2>未计入与适用上限</h2>
            <p>
              碰撞半径、移速、攻击前摇与投射物速度取自 <span className="num nw">DE {build}</span>。每侧{' '}
              <span className="num nw">{SIM2D_MAX_PER_SIDE} 个</span>实体以内可运行 2D 仿真{hasBuildings ? '，合计野战兵、建筑和可战斗驻军。' : '。'}
              超限按行序估算，每方最多 <span className="num nw">{FIGHT_CAP} 个</span>单位。
            </p>
            <p>
              快速解析按开阔平地共享接触面估算，不计高地、散阵、窄口、远程溅射友伤及 2D 专属机制。{hasBuildings ? '回落时只计野战兵。' : ''}
            </p>
            <p>
              不模拟战中上下坡、僧侣招降与治疗、手动切换形态或微操躲箭。{hasBuildings ? '不含战中维修、手动进出驻军、建筑内回血或持续产兵。' : ''}
            </p>
            <p>达到 <span className="num nw">{FIGHT_TIME} 游戏秒</span>或双方拉扯脱离接战时停止，显示当时的存活数量。</p>
          </section>
        </div>
      </details>
    </aside>
  );
}

interface SnapshotProps {
  readonly outcome: DuelResolvedOutcome;
  readonly input: MixedDuelInput;
  readonly a: MixedSideView;
  readonly b: MixedSideView;
  readonly envView?: DuelBattleEnvView;
  readonly hasModeledSplash: boolean;
  readonly friendlyFireOnAllies: boolean;
  readonly formatUnitLabel: (unit: Unit) => string;
}

export function MixedStaticBuildingFallback(
  props: SnapshotProps & {
    readonly resultElRef?: Ref<HTMLElement>;
    readonly headingRef: RefObject<HTMLHeadingElement>;
    readonly onRetrySim2d?: () => void;
    readonly onEdit: () => void;
    readonly onShare: () => void;
  },
) {
  const { outcome, input, a, b, resultElRef, headingRef, onRetrySim2d, onEdit, onShare } = props;
  const fb = outcome.fallbackNotice;
  const hasRamGarrison = input.a.rows.some((r) => Boolean(r.garrison)) || input.b.rows.some((r) => Boolean(r.garrison));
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
    <section className="mix-result mix-static-fallback" ref={resultElRef} data-testid="mixed-result" data-t="mix-static-building-fallback" aria-labelledby="mix-result-title">
      <div className="mix-result-head">
        <div>
          <p className="mix-eyebrow is-fallback" data-t="mix-result-eyebrow">混编结果 · 无可用结果</p>
          <h2 id="mix-result-title" ref={headingRef} tabIndex={-1}>
            <Icon name="info" /> {title} <span className="duel-engine-pill is-fallback" data-t="duel-engine-pill">无可用结果</span>
          </h2>
        </div>
      </div>
      <div className="mix-warning mix-static-fallback-card" role="status">
        <p>{detail}</p>
        {isOverCap && overSide && fb && <p className="note">请将 {overSide.toUpperCase()} 方实体总数调至 <span className="num nw">{fb.limit}</span> 以内后重新计算。</p>}
        {isWorkerError && <p className="note">{isTimeout ? '后台 2D 推演超过保护时限，本次未生成可用结果。' : '后台 2D 推演异常中断，本次未生成可用结果。'}</p>}
        {isWorkerError && hasRamGarrison && <p className="note" data-t="mix-fallback-ram-gar-note">冲车驻军未纳入计算：车内庇护、步兵移速与拆建筑增伤、车毁满血弹出均未计算。</p>}
      </div>
      <section className="duel-result-context" aria-label="本局条件与分享">
        <h3 className="duel-context-title">本局条件与分享</h3>
        <div className="bar mix-result-actions">
          {isWorkerError && onRetrySim2d && <button type="button" className="pri" data-t="replay-worker-retry" onClick={onRetrySim2d}><Icon name="refresh-cw" />重新尝试 2D 推演</button>}
          <button type="button" onClick={onEdit}><Icon name="arrow-left" />修改配置</button>
          <button type="button" className={isWorkerError && onRetrySim2d ? undefined : 'pri'} onClick={onShare}><Icon name="copy" />复制当前配置链接</button>
        </div>
        <MixedInputSnapshot {...props} />
      </section>
    </section>
  );
}

export function MixedInputSnapshot({ outcome, input, a, b, envView, hasModeledSplash, friendlyFireOnAllies, formatUnitLabel }: SnapshotProps) {
  const ruleText = outcome.engineKind === 'sim2d'
    ? `${MIXED_ENGINE_MODEL_LABEL.sim2d}（${input.rule}）`
    : outcome.engineKind === 'analytic-fallback'
      ? outcome.fallbackNotice?.reason === 'worker-error'
        ? `${MIXED_ENGINE_MODEL_LABEL['analytic-fallback']}（2D 后台推演超时/异常回落；${input.rule}）`
        : `${MIXED_ENGINE_MODEL_LABEL['analytic-fallback']}（单侧超 ${outcome.fallbackNotice?.limit ?? SIM2D_MAX_PER_SIDE} 人自动回落；${input.rule}）`
      : `${MIXED_ENGINE_MODEL_LABEL['static-fallback']}（${input.rule}）`;
  const ffText = outcome.engineKind === 'static-fallback'
    ? '远程溅射友军误伤：本局未生成可用战斗结果。'
    : outcome.engineKind !== 'sim2d'
      ? '远程溅射友军误伤：当前已回落快速解析引擎，本场未计入友军误伤。'
      : friendlyFireOnAllies
        ? '远程溅射友军误伤：开启（默认真实物理）。'
        : '远程溅射友军误伤：已关闭（假设避开友军）。';

  return (
    <details className="mix-input-snapshot">
      <summary>本次输入与版本</summary>
      {(['a', 'b'] as const).map((key) => {
        const s = input[key], sideView = key === 'a' ? a : b;
        const ownTeamLabels = TEAM_BONUSES.filter(([teamCiv, , applies]) => teamCiv === s.civ && sideView.rows.some((r) => r.unit && applies(r.unit))).map(([, label]) => `${label}（已自动计入）`);
        return (
          <p key={key}>
            {key.toUpperCase()}：{civByEn(s.civ)?.zh ?? s.civ} / {AGE_ZH[+s.age]} / 科技：{s.techs.map((id) => sideView.techs.find((o) => String(o.t.id) === id)?.t.zh ?? id).join('、') || '无科技'}
            {ownTeamLabels.length > 0 && <> / 本方常驻团队加成：<NumWrappedText text={ownTeamLabels.join('、')} /></>}
            {mixedSideCanKite(sideView) && <> / 作战模式：{s.kite === true ? '边走边射（拉扯）' : '站桩输出'}</>}
            {mixedSideRelicMatchedUnits(s.civ, sideView.rows).length > 0 && <> / 驻守圣物：<span className="num nw">{parseRelicCount(s.relics)} 件</span></>}
            <br />
            单位与数量：
            {s.rows.length > 0 ? s.rows.map((r, i) => <span key={r.uid}>{i > 0 && '；'}{sideView.rows[i]?.unit ? formatUnitLabel(sideView.rows[i]!.unit!) : ''} <span className="num nw">× {r.qty}</span></span>) : <span>无野战兵（纯建筑守波）</span>}
            {sideView.buildings && sideView.buildings.length > 0 && (
              <>
                <br />
                防御建筑：
                {sideView.buildings.map((bv, bi) => (
                  <span key={bi}>
                    {bi > 0 && '；'}{bv.building?.zh ?? bv.input.bid} [{BUILDING_PLACEMENT_META[bv.input.pos].label}]
                    {bv.garrisonRows.length ? `（驻 ${bv.garrisonRows.map((g) => `${g.candidate?.zh ?? g.unit?.zh ?? g.canonicalId}×${g.count}`).join('、')}）` : ''}
                  </span>
                ))}
              </>
            )}
          </p>
        );
      })}
      <p>人数与顺序见上表；生命合计按每个存活个体实际生命相加。展示值四舍五入不影响逐击计算。</p>
      <p data-t="mix-snapshot-env">战场环境：{envView?.snapshotLine ?? '平地 · 标准开阔（默认）'}。</p>
      {hasModeledSplash && <p data-t="mix-snapshot-ff">{ffText}</p>}
      <p data-t="mix-snapshot-rule">规则：{ruleText}。链接只保存配置，不回放历史战果；当前数据版本打开将自动计算。</p>
      <p className="mix-pin">固定数据标识：{input.data}</p>
    </details>
  );
}
