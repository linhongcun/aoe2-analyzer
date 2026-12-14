/**
 * 沙盘多维曲线图 · 分区 2：顶部跨维度实时读数条（issue 1991）。
 * 默认展示目标里程碑快照，悬停实时跟随、点击/触屏锁定并显式解锁，含 7 桶拆解与卡点/骚扰上下文徽章。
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
import { mmss, type Bottleneck } from './timelineModel';

interface TimelineChartReadoutProps {
  readonly dim: ChartDim;
  readonly activeSec: number;
  readonly sample: TimelineSeriesSample;
  readonly features: SeriesFeatures;
  readonly cursorMode: 'default' | 'hover' | 'locked';
  readonly defaultBadgeZh: string;
  readonly inHorizonTail: boolean;
  readonly isTimeout: boolean;
  readonly contextBn: Bottleneck | null;
  readonly contextHarass: readonly HarassmentTimelineWindow[];
  readonly onUnlock: () => void;
  readonly onSelectStep?: (step: number) => void;
}

const RES_META = [
  { key: 'food', short: '食', colorVar: 'var(--tlc-food)' },
  { key: 'wood', short: '木', colorVar: 'var(--tlc-wood)' },
  { key: 'gold', short: '金', colorVar: 'var(--tlc-gold)' },
  { key: 'stone', short: '石', colorVar: 'var(--tlc-stone)' },
] as const;

export function TimelineChartReadout({
  dim,
  activeSec,
  sample,
  features,
  cursorMode,
  defaultBadgeZh,
  inHorizonTail,
  isTimeout,
  contextBn,
  contextHarass,
  onUnlock,
  onSelectStep,
}: TimelineChartReadoutProps) {
  const modeBadgeZh = cursorMode === 'locked' ? '已锁定' : cursorMode === 'hover' ? '悬停读数' : defaultBadgeZh;
  const v = sample.villagers;
  const nonGather = v.build + v.harassed + v.idle;
  const totalGathered =
    sample.cumulativeGathered.food +
    sample.cumulativeGathered.wood +
    sample.cumulativeGathered.gold +
    sample.cumulativeGathered.stone;
  const showVilStone = features.hasStoneVillagers || v.stone > 0;
  const showGatheredStone = features.hasStoneGathered || sample.cumulativeGathered.stone > 1e-6;

  return (
    <div className="tlc-readout" data-testid="tl-readout">
      <div className="tlc-readout-head">
        <div className="tlc-readout-clock">
          <strong className="tlc-clock num nw">{formatSandboxClock(activeSec)}</strong>
          <span className="tlc-age-badge">{AGE_FULL_ZH[sample.reachedAge]}</span>
          <span className={`tlc-mode-pill${cursorMode === 'locked' ? ' is-locked' : ''}`}>{modeBadgeZh}</span>
          {inHorizonTail && <span className="tlc-ext-pill">纵深延展段（动态配工）</span>}
          {isTimeout && <span className="tlc-timeout-pill">超时截断</span>}
        </div>
        <div className="tlc-readout-act">
          {cursorMode === 'locked' ? (
            <button type="button" className="tlc-unlock-btn" data-testid="tlc-unlock" onClick={onUnlock}>
              <Icon name="x" />
              <span>解除锁定</span>
            </button>
          ) : (
            <>
              <span className="tlc-hint-desk">悬停查任意时刻 · 点击曲线锁定</span>
              <span className="tlc-hint-mob">点按或左右滑动曲线锁定时刻</span>
            </>
          )}
        </div>
      </div>

      <div className="tlc-metrics">
        <div className={`tlc-mcard${dim === 'villagers' ? ' is-active' : ''}`}>
          <div className="tlc-mcard-head">
            <span className="tlc-mcard-title">村民分配</span>
            <span className="tlc-mcard-sub num nw">
              总 {sample.aliveVillagers} 民{sample.activeTcCount > 1 ? ` · ${sample.activeTcCount} TC` : ''}
            </span>
          </div>
          <div className="tlc-kv-row">
            {RES_META.filter((r) => r.key !== 'stone' || showVilStone).map((r) => (
              <span key={r.key} className="tlc-kv">
                <i className="tlc-dot" style={{ background: r.colorVar }} aria-hidden="true" />
                <span className="num nw">
                  {r.short} {v[r.key]}
                </span>
              </span>
            ))}
          </div>
          {nonGather > 0 && (
            <div className="tlc-sub-row">
              {v.build > 0 && <span className="tlc-sub-tag num nw">施工 {v.build}</span>}
              {v.harassed > 0 && <span className="tlc-sub-tag is-warn num nw">躲TC·转场 {v.harassed}</span>}
              {v.idle > 0 && <span className="tlc-sub-tag num nw">闲置 {v.idle}</span>}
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
            {sample.fishingShips > 0 && (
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
            {RES_META.filter((r) => r.key !== 'stone' || showGatheredStone).map((r) => (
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

      {(contextBn !== null || contextHarass.length > 0) && (
        <div className="tlc-context-row">
          {contextBn !== null && (
            <div className="tlc-ctx-bn">
              <span className="tlc-ctx-badge is-bad">
                <Icon name="triangle-alert" />
                <span>
                  当刻卡点：{contextBn.label}（第 <span className="num nw">{contextBn.step + 1}</span> 步）
                </span>
              </span>
              {onSelectStep && (
                <button
                  type="button"
                  className="tlc-ctx-jump"
                  data-testid="tlc-ctx-bn-jump"
                  onClick={() => onSelectStep(contextBn.step)}
                >
                  <span>
                    跳至第 <span className="num nw">{contextBn.step + 1}</span> 步
                  </span>
                  <Icon name="arrow-right" />
                </button>
              )}
            </div>
          )}
          {contextHarass.map((w) => {
            const tone = w.clamped ? 'is-bad' : w.type === 'gold_relocate' ? 'is-link' : 'is-warn';
            return (
              <span key={w.id} className={`tlc-ctx-badge ${tone}`}>
                外部骚扰：{w.shortLabelZh}（<span className="num nw">约 {mmss(w.from)}–{mmss(w.to)}</span>
                {w.clamped ? ' · 在岗不足已夹紧' : ''}）
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
