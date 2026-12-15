/**
 * 沙盘多维曲线图的画布下方跨维度读数面板。
 * 方案级特征决定槽位是否存在；同方案内用隐藏排版层撑住最大自然高度，时刻、锁定与事件切换均不改变面板高度。
 */
import type { HarassmentTimelineWindow } from '../../domain/buildHarassmentTypes';
import type { TimelineSeriesSample } from '../../domain/buildSim';
import { formatSandboxClock } from '../../domain/sandboxDuelCore';
import { Icon } from '../../shared/ui/Icon';
import {
  AGE_FULL_ZH,
  formatCompactInt,
  type ChartDim,
  type SeriesFeatures,
} from './timelineChartModel';
import {
  contextMeasureStateKey,
  type NonGatherMeasureState,
  type TimelineContextMeasureState,
} from './timelineReadoutModel';
import { mmss, type Bottleneck } from './timelineModel';

interface TimelineChartReadoutProps {
  readonly dim: ChartDim;
  readonly activeSec: number;
  readonly sample: TimelineSeriesSample;
  readonly features: SeriesFeatures;
  readonly cursorMode: 'default' | 'hover' | 'drag' | 'locked';
  readonly defaultBadgeZh: string;
  readonly hasHorizonExt: boolean;
  readonly inHorizonTail: boolean;
  readonly isTimeout: boolean;
  readonly contextBn: Bottleneck | null;
  readonly contextHarass: readonly HarassmentTimelineWindow[];
  readonly nonGatherMeasureStates: readonly NonGatherMeasureState[];
  readonly contextMeasureStates: readonly TimelineContextMeasureState[];
  readonly onUnlock: () => void;
  readonly onSelectStep?: (step: number) => void;
}

const RES_META = [
  { key: 'food', short: '食', colorVar: 'var(--tlc-food)' },
  { key: 'wood', short: '木', colorVar: 'var(--tlc-wood)' },
  { key: 'gold', short: '金', colorVar: 'var(--tlc-gold)' },
  { key: 'stone', short: '石', colorVar: 'var(--tlc-stone)' },
] as const;

function NonGatherContent({ state, aliveVillagers }: { state: NonGatherMeasureState; aliveVillagers: number }) {
  if (state.build + state.harassed + state.idle === 0) {
    return <span className="tlc-sub-empty">{aliveVillagers === 0 ? '暂无村民' : '村民都在采集'}</span>;
  }
  return (
    <>
      {state.build > 0 && <span className="tlc-sub-tag num nw">施工 {state.build}</span>}
      {state.harassed > 0 && <span className="tlc-sub-tag is-warn num nw">躲TC·转场 {state.harassed}</span>}
      {state.idle > 0 && <span className="tlc-sub-tag num nw">闲置 {state.idle}</span>}
    </>
  );
}

function ContextBottleneckBody({ bn, measure }: { bn: Bottleneck; measure: boolean }) {
  return (
    <>
      <span className="tlc-ctx-badge is-bad">
        <Icon name="triangle-alert" />
        <span className="tlc-ctx-text">
          当刻卡点：{bn.label}（第 <span className="num nw">{bn.step + 1}</span> 步）
        </span>
      </span>
      {measure ? (
        <span className="tlc-ctx-jump">
          <span>
            跳至第 <span className="num nw">{bn.step + 1}</span> 步
          </span>
          <Icon name="arrow-right" />
        </span>
      ) : null}
    </>
  );
}

function ContextHarassBody({ w }: { w: HarassmentTimelineWindow }) {
  const tone = w.clamped ? 'is-bad' : w.type === 'gold_relocate' ? 'is-link' : 'is-warn';
  return (
    <span className={`tlc-ctx-badge ${tone}`}>
      <span className="tlc-ctx-text">
        外部骚扰：{w.shortLabelZh} <span className="num nw">约 {mmss(w.from)}–{mmss(w.to)}</span>
        {w.clamped ? ' · 在岗不足已夹紧' : ''}
      </span>
    </span>
  );
}

function ContextLayer({
  state,
  measure,
  onSelectStep,
}: {
  state: TimelineContextMeasureState;
  measure: boolean;
  onSelectStep?: (step: number) => void;
}) {
  const empty = state.bottleneck === null && state.harass.length === 0;
  return (
    <div
      className={`tlc-context-layer${state.bottleneck !== null && state.harass.length > 0 ? ' has-both' : ''}${measure ? ' tlc-context-measure' : ' tlc-context-current'}`}
      aria-hidden={measure ? true : undefined}
    >
      {empty ? <span className="tlc-context-empty">此刻无卡点，也无外部骚扰</span> : null}
      {state.bottleneck !== null && (
        <div className="tlc-ctx-bn">
          <ContextBottleneckBody bn={state.bottleneck} measure={measure} />
          {!measure && onSelectStep && (
            <button
              type="button"
              className="tlc-ctx-jump"
              data-testid="tlc-ctx-bn-jump"
              onClick={() => onSelectStep(state.bottleneck!.step)}
            >
              <span>
                跳至第 <span className="num nw">{state.bottleneck.step + 1}</span> 步
              </span>
              <Icon name="arrow-right" />
            </button>
          )}
        </div>
      )}
      {state.harass.length > 0 && (
        <div className="tlc-ctx-harass-list">
          {state.harass.map((w) => <ContextHarassBody key={w.id} w={w} />)}
        </div>
      )}
    </div>
  );
}

export function TimelineChartReadout({
  dim,
  activeSec,
  sample,
  features,
  cursorMode,
  defaultBadgeZh,
  hasHorizonExt,
  inHorizonTail,
  isTimeout,
  contextBn,
  contextHarass,
  nonGatherMeasureStates,
  contextMeasureStates,
  onUnlock,
  onSelectStep,
}: TimelineChartReadoutProps) {
  const modeBadgeZh = cursorMode === 'locked' ? '已锁定' : cursorMode === 'drag' ? '滑动读数' : cursorMode === 'hover' ? '悬停读数' : defaultBadgeZh;
  const v = sample.villagers;
  const totalGathered =
    sample.cumulativeGathered.food +
    sample.cumulativeGathered.wood +
    sample.cumulativeGathered.gold +
    sample.cumulativeGathered.stone;
  const currentNonGather = { build: v.build, harassed: v.harassed, idle: v.idle };
  const currentContext = { bottleneck: contextBn, harass: contextHarass };
  const conditionalFlagCount = Number(hasHorizonExt) + Number(isTimeout);
  const hasConditionalFlag = conditionalFlagCount > 0;

  return (
    <div className="tlc-readout" data-testid="tl-readout">
      <div className={`tlc-readout-head${conditionalFlagCount > 1 ? ' has-two-flags' : ''}`}>
        <div className="tlc-head-primary">
          <strong className="tlc-clock num nw">{formatSandboxClock(activeSec)}</strong>
          <span className="tlc-age-badge">{AGE_FULL_ZH[sample.reachedAge]}</span>
          <span className={`tlc-mode-pill${cursorMode === 'locked' ? ' is-locked' : ''}`}>{modeBadgeZh}</span>
        </div>
        <div className="tlc-head-flags">
          {hasHorizonExt && (
            <span className={`tlc-ext-pill${inHorizonTail ? '' : ' is-reserved'}`} aria-hidden={inHorizonTail ? undefined : true}>
              纵深延展段（动态配工）
            </span>
          )}
          {isTimeout && <span className="tlc-timeout-pill">超时截断</span>}
          {!hasConditionalFlag && cursorMode !== 'locked' && cursorMode !== 'drag' && (
            <span className="tlc-hint-mob">点按或左右滑动曲线锁定时刻</span>
          )}
        </div>
        <div className="tlc-readout-act">
          {cursorMode === 'locked' ? (
            <button type="button" className="tlc-unlock-btn" data-testid="tlc-unlock" onClick={onUnlock}>
              <Icon name="x" />
              <span>解除锁定</span>
            </button>
          ) : cursorMode === 'drag' ? (
            <span className="tlc-hint-preview">松开锁定时刻</span>
          ) : (
            <>
              <span className="tlc-hint-desk">悬停查任意时刻 · 点击曲线锁定</span>
              {hasConditionalFlag && <span className="tlc-hint-mob">点按或左右滑动曲线锁定时刻</span>}
            </>
          )}
        </div>
      </div>

      <div className="tlc-metrics">
        <div className={`tlc-mcard${dim === 'villagers' ? ' is-active' : ''}`}>
          <div className="tlc-mcard-head">
            <span className="tlc-mcard-title">村民分配</span>
            <span className="tlc-mcard-sub">
              <span className="num nw">总 {sample.aliveVillagers} 民</span>
              {features.hasMultipleTcs && (
                <>
                  <span className="tlc-tc-sep" aria-hidden="true">·</span>
                  <span className="tlc-tc-count num nw">{sample.activeTcCount} TC</span>
                </>
              )}
            </span>
          </div>
          <div className="tlc-kv-row">
            {RES_META.filter((r) => r.key !== 'stone' || features.hasStoneVillagers).map((r) => (
              <span key={r.key} className="tlc-kv">
                <i className="tlc-dot" style={{ background: r.colorVar }} aria-hidden="true" />
                <span className="num nw">
                  {r.short} {v[r.key]}
                </span>
              </span>
            ))}
          </div>
          {features.hasNonGathering && (
            <div className="tlc-sub-row">
              <div className="tlc-sub-stack">
                {nonGatherMeasureStates.map((state, index) => (
                  <div key={`${state.build}-${state.harassed}-${state.idle}-${index}`} className="tlc-sub-layer tlc-sub-measure" aria-hidden="true">
                    <NonGatherContent state={state} aliveVillagers={sample.aliveVillagers} />
                  </div>
                ))}
                <div className="tlc-sub-layer tlc-sub-current">
                  <NonGatherContent state={currentNonGather} aliveVillagers={sample.aliveVillagers} />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className={`tlc-mcard${dim === 'stock' ? ' is-active' : ''}`}>
          <div className="tlc-mcard-head">
            <span className="tlc-mcard-title">实时库存</span>
            <span className="tlc-mcard-sub">可用</span>
          </div>
          <div className="tlc-kv-row">
            {RES_META.map((r) => (
              <span key={r.key} className="tlc-kv">
                <i className="tlc-dot" style={{ background: r.colorVar }} aria-hidden="true" />
                <span className="num nw">
                  {r.short} {formatCompactInt(sample.stock[r.key])}
                </span>
              </span>
            ))}
          </div>
        </div>

        <div className={`tlc-mcard${dim === 'pop' ? ' is-active' : ''}`}>
          <div className="tlc-mcard-head">
            <span className="tlc-mcard-title">人口与军力</span>
            <span className="tlc-mcard-sub num nw">
              人口 {sample.popUsed}/{sample.popCap}
            </span>
          </div>
          <div className="tlc-kv-row">
            <span className="tlc-kv">
              <i className="tlc-dot" style={{ background: 'var(--tlc-pop-army)' }} aria-hidden="true" />
              <span className="num nw">已成军 {sample.combatArmyCount}</span>
            </span>
            {features.hasFishingShips && (
              <span className="tlc-kv">
                <i className="tlc-dot" style={{ background: 'var(--tlc-pop-fish)' }} aria-hidden="true" />
                <span className="num nw">渔船 {sample.fishingShips}</span>
              </span>
            )}
          </div>
        </div>

        <div className={`tlc-mcard${dim === 'gathered' ? ' is-active' : ''}`}>
          <div className="tlc-mcard-head">
            <span className="tlc-mcard-title">累计毛采集</span>
            <span className="tlc-mcard-sub num nw">{formatCompactInt(totalGathered)}</span>
          </div>
          <div className="tlc-kv-row">
            {RES_META.filter((r) => r.key !== 'stone' || features.hasStoneGathered).map((r) => (
              <span key={r.key} className="tlc-kv">
                <i className="tlc-dot" style={{ background: r.colorVar }} aria-hidden="true" />
                <span className="num nw">
                  {r.short} {formatCompactInt(sample.cumulativeGathered[r.key])}
                </span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {contextMeasureStates.length > 0 && (
        <div className="tlc-context-row">
          {contextMeasureStates.map((state) => (
            <ContextLayer key={`m-${contextMeasureStateKey(state)}`} state={state} measure />
          ))}
          <ContextLayer state={currentContext} measure={false} onSelectStep={onSelectStep} />
        </div>
      )}
    </div>
  );
}
