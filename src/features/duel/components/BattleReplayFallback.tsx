/** issue 2154：BattleReplay 的回落/后台异常/静态对照早退分支（2D 正常态不经过本组件）。 */
import type { ReactNode } from 'react';
import type { DuelCapComparison, DuelCapPatch } from '../../../domain/duelCapCompare';
import { Icon } from '../../../shared/ui/Icon';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import type { MixedSideEntityCounts } from '../logic/mixedBuildings';
import type { Sim2dFallbackNotice } from '../logic/sim2dAdapter';
import { duelCapActionLabel } from '../logic/duelCap';
import { CapActionText } from './CapActionText';
import { CapCompare } from './CapCompare';

export interface BattleReplayFallbackProps {
  readonly fb: Sim2dFallbackNotice;
  readonly capCompare?: DuelCapComparison | null;
  readonly capResetKey?: string;
  readonly onApplyCapPatch?: (patch: DuelCapPatch) => void;
  readonly editLabel?: string;
  readonly mixed?: boolean;
  readonly mixedEntityCounts?: { readonly a?: MixedSideEntityCounts; readonly b?: MixedSideEntityCounts };
  readonly hasConfiguredBuildings?: boolean;
  readonly envView?: DuelBattleEnvView;
  readonly onRetry?: () => void;
  readonly onEditConfig?: () => void;
}

function Num({ children }: { readonly children: ReactNode }) {
  return <span className="num nw">{children}</span>;
}

function capUnavailableText(reason: Extract<DuelCapComparison, { status: 'unavailable' }>['reason']): string {
  if (reason === 'zero-side') return '降至 2D 上限后，至少一方无法派兵，本次无法对照。';
  if (reason === 'not-2d-eligible') return '缩减人数后仍不适用 2D，本次无法对照。';
  return '参照档计算失败，本次无法对照。';
}

function CompositionLine({ side, counts }: { readonly side: 'a' | 'b'; readonly counts?: MixedSideEntityCounts }) {
  if (!counts || (counts.buildingCount < 1 && counts.combatGarrisonCount < 1)) return null;
  return (
    <p data-t={`replay-fallback-composition-${side}`}>
      {side.toUpperCase()} 方含 <Num>{counts.fieldTotal} 名野战兵</Num>、<Num>{counts.buildingCount} 座建筑</Num>、
      <Num>{counts.combatGarrisonCount} 名可战斗驻军</Num>。
    </p>
  );
}

export function BattleReplayFallback({
  fb,
  capCompare,
  capResetKey,
  onApplyCapPatch,
  editLabel,
  mixed = false,
  mixedEntityCounts,
  hasConfiguredBuildings = false,
  envView,
  onRetry,
  onEditConfig,
}: BattleReplayFallbackProps) {
  const isOverCap = fb.kind === 'over-unit-cap';
  const isWorkerError = fb.kind === 'worker-error';
  const isTimeout = Boolean(fb.isTimeout);
  const aOver = fb.na > fb.limit;
  const bOver = fb.nb > fb.limit;
  const overSide = fb.side ?? (aOver && !bOver ? 'a' : bOver && !aOver ? 'b' : undefined);
  const overCount = overSide === 'a' ? fb.na : overSide === 'b' ? fb.nb : Math.max(fb.na, fb.nb);
  const unitWord = mixed && hasConfiguredBuildings ? '个实体' : '人';
  const capOk = capCompare?.status === 'ok' ? capCompare : null;
  const capBad = capCompare?.status === 'unavailable' ? capCompare : null;
  const fallbackEditLabel = editLabel ?? `修改 ${overSide?.toUpperCase() ?? '当前'} 方数量`;

  const overReason =
    aOver && bOver ? (
      <>
        <Num>
          A 方 {fb.na} {unitWord}
        </Num>
        、
        <Num>
          B 方 {fb.nb} {unitWord}
        </Num>
        ，超过每侧 <Num>{fb.limit} 个实体</Num>的上限。
      </>
    ) : (
      <>
        <Num>
          {overSide ? `${overSide.toUpperCase()} 方` : '单侧'} {overCount} {unitWord}
        </Num>
        ，超过每侧 <Num>{fb.limit} 个实体</Num>的上限。
      </>
    );

  return (
    <section className="battle-replay br-fallback ds-card" aria-label="2D 战场回放" data-t="battle-replay">
      <div className="br-head ds-row-wrap-between">
        <div className="br-head-left ds-row-wrap">
          <h3 className="duel-replay-title">2D 战场回放</h3>
          {isWorkerError ? (
            <span className="br-phase is-warn ds-pill" data-t="replay-phase">
              <Icon name="triangle-alert" />
              {isTimeout ? '推演超时 · 已回落快速解析' : '后台异常 · 已回落快速解析'}
            </span>
          ) : (
            <span className={`br-phase ${isOverCap ? 'is-warn' : 'is-link'} ds-pill`} data-t="replay-phase">
              <Icon name="info" />
              {isOverCap ? '已回落快速解析引擎' : '已回落静态对照'}
            </span>
          )}
        </div>
      </div>
      <div
        className={`br-fallback-box${isWorkerError ? ' is-worker-error' : ''} ds-subcard ds-text2-sm`}
        {...(isOverCap ? {} : { role: 'status' })}
        data-t="replay-fallback"
        data-fallback-kind={fb.kind}
      >
        {isOverCap ? (
          <>
            <strong role="status">{overReason}</strong>
            <p className="br-fallback-scale">
              <Num>A {fb.na}</Num> <Num>vs B {fb.nb}</Num>，本局未取得 2D 轨迹。
            </p>
            {envView && !envView.isDefault && (
              <p className="br-fallback-env-warn" data-t="replay-fallback-env">
                <strong>{envView.shortLabel}</strong> 本局暂未计入，分享链接已保留所选参数。
              </p>
            )}
            {mixed && (
              <>
                <CompositionLine side="a" counts={mixedEntityCounts?.a} />
                <CompositionLine side="b" counts={mixedEntityCounts?.b} />
                {hasConfiguredBuildings ? (
                  <p className="br-fallback-bldg-warn" data-t="replay-fallback-buildings">
                    <strong>仅计算野战部队，建筑和驻军未计入。</strong>
                    双方防御建筑与驻军全部排除，无法与含建筑的 2D 混编战果直接对照。请将每侧合计调至 <Num>{fb.limit} 个实体</Num>以内，再用 2D 推演。
                  </p>
                ) : (
                  <p className="br-fallback-mix-warn" data-t="replay-fallback-mixed">
                    自动减兵可能改变混编比例，本局不拆行对照。请将每侧合计调至 <Num>{fb.limit} 人</Num>以内，再用 2D 推演。
                  </p>
                )}
              </>
            )}
            {!mixed && capOk && <CapCompare key={capResetKey ?? `${capOk.gear.refA}-${capOk.gear.refB}-${capOk.current.duration}`} compare={capOk} />}
            {!mixed && capBad && (
              <p className="cap-unavailable" data-t="cap-unavailable">
                {capUnavailableText(capBad.reason)}
              </p>
            )}
            <p>快速解析按共享接触面估算，不计高地、阵型地形、友伤与 2D 专属机制。接敌方式不同，散阵、窄口及溅射友伤均失效，胜负可能改变。</p>
            <div className="br-fallback-actions">
              {!mixed && capOk && onApplyCapPatch && (
                <button
                  type="button"
                  className="br-sub-btn ds-surface cap-run-btn"
                  data-t="cap-run"
                  aria-label={duelCapActionLabel(capOk.gear)}
                  onClick={() => onApplyCapPatch(capOk.gear.patch)}
                >
                  <CapActionText gear={capOk.gear} />
                </button>
              )}
              {onEditConfig && (
                <button type="button" className="br-sub-btn ds-surface" data-t="replay-fallback-edit" onClick={onEditConfig}>
                  <Icon name="arrow-up" />
                  <span>{fallbackEditLabel}</span>
                </button>
              )}
            </div>
          </>
        ) : isWorkerError ? (
          <>
            <strong>{isTimeout ? '后台计算超时，已使用开阔平地快速解析。' : '后台异常，已使用开阔平地快速解析。'}</strong>
            <p>
              当前对阵规模为{' '}
              <span className="num nw">
                A {fb.na} vs B {fb.nb}
              </span>
              ，本次 2D 逐单位推演{isTimeout ? '未在保护时限内完成' : '未能正常完成'}。本局未取得 2D 轨迹，后台计算线程已自动重置。
            </p>
            <p>
              上方胜负、残兵与战损已自动改由快速解析引擎（开阔平地共享接触面近似，不含远程溅射友军误伤、高地、窄口与复杂微操）即时算出；可重新尝试 2D
              推演，或适当减少兵力规模后重算。
            </p>
            {envView && !envView.isDefault && (
              <p data-t="replay-fallback-env">当前已选战场环境（{envView.shortLabel}）在快速解析回落口径下暂不计入（分享链接已保留所选参数）。</p>
            )}
            {onRetry && (
              <div className="br-fallback-actions">
                <button type="button" className="br-sub-btn ds-surface" data-t="replay-worker-retry" onClick={onRetry}>
                  <Icon name="refresh-cw" />
                  <span>重新尝试 2D 推演</span>
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <strong>当前对阵暂不适用 2D 逐单位战场仿真</strong>
            <p>{fb.detailText}</p>
            <p>静态对照为平地理论攻击，不计接近、治疗与招降；下方保留既有伤害拆解与对照结果。更换为有普通攻击的常规单位即可重新尝试 2D。</p>
            {envView && !envView.isDefault && (
              <p data-t="replay-fallback-env">当前已选战场环境（{envView.shortLabel}）在静态对照回落口径下暂不计入（分享链接已保留所选参数）。</p>
            )}
            {onEditConfig && (
              <div className="br-fallback-actions">
                <button type="button" className="br-sub-btn ds-surface" data-t="replay-fallback-edit" onClick={onEditConfig}>
                  <Icon name="arrow-up" />
                  <span>{editLabel ?? '修改当前配置'}</span>
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
