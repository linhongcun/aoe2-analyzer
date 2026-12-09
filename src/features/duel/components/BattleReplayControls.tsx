/**
 * issue 2016：2D 战场回放控件（1× / 2× / 5× 倍速、播放/暂停/重播、滑块拖拽与冻结关键事件节点跳转）。
 */
import { Icon } from '../../../shared/ui/Icon';
import type { Sim2dReplayMarker } from '../logic/sim2dViewModel';
import { radioKeyboard } from './radioKeyboard';

const SPEEDS = [1, 2, 5] as const;

interface BattleReplayControlsProps {
  readonly duration: number;
  readonly time: number;
  readonly playing: boolean;
  readonly speed: number;
  readonly phaseLabel: string;
  readonly markers: readonly Sim2dReplayMarker[];
  readonly activeMarkerIndex: number;
  readonly onSeek: (t: number) => void;
  readonly onTogglePlay: () => void;
  readonly onReplay: () => void;
  readonly onSpeedChange: (speed: number) => void;
}

export function BattleReplayControls({
  duration,
  time,
  playing,
  speed,
  phaseLabel,
  markers,
  activeMarkerIndex,
  onSeek,
  onTogglePlay,
  onReplay,
  onSpeedChange,
}: BattleReplayControlsProps) {
  const disabled = duration <= 0;
  return (
    <>
      {markers.length > 0 && (
        <div className="br-markers ds-wrap-sm" role="group" aria-label="关键节点跳转">
          {markers.map((marker, idx) => {
            const active = idx === activeMarkerIndex;
            return (
              <button
                key={marker.id}
                type="button"
                className={`ds-surface br-marker${active ? ' is-active' : ''}`}
                aria-current={active ? 'step' : undefined}
                data-t={`replay-marker-${marker.kind}`}
                onClick={() => onSeek(marker.t)}
              >
                {marker.label}
              </button>
            );
          })}
        </div>
      )}

      <div className="br-scrubber">
        <input
          className="br-range"
          type="range"
          min={0}
          max={duration}
          step="any"
          value={time}
          disabled={disabled}
          aria-label="回放时间进度"
          aria-valuetext={`${time.toFixed(2)} 秒，${phaseLabel}`}
          onChange={(e) => onSeek(Number(e.target.value))}
        />
        <div className="br-ticks" aria-hidden="true">
          {markers.map((marker, idx) => {
            const pct = duration > 0 ? Math.max(0, Math.min(100, (marker.t / duration) * 100)) : 0;
            return <span key={marker.id} className={`br-tick${idx === activeMarkerIndex ? ' is-active' : ''}`} style={{ left: `${pct}%` }} />;
          })}
        </div>
      </div>

      <div className="br-controls ds-row-wrap-between">
        <div className="br-actions ds-row-wrap">
          <button type="button" className="br-btn br-btn-pri ds-surface ds-row-sm" disabled={disabled} onClick={onTogglePlay}>
            <Icon name={playing ? 'pause' : 'play'} />
            <span>{playing ? '暂停' : '播放'}</span>
          </button>
          <button type="button" className="br-btn ds-surface ds-row-sm" disabled={disabled} onClick={onReplay}>
            <Icon name="rotate-ccw" />
            <span>重播</span>
          </button>
        </div>

        <div className="br-speed ds-inline-sm" role="radiogroup" aria-label="回放倍速" onKeyDown={radioKeyboard}>
          {SPEEDS.map((x) => {
            const checked = speed === x;
            return (
              <button
                key={x}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                className={checked ? 'is-active' : undefined}
                data-speed={x}
                onClick={() => onSpeedChange(x)}
              >
                {x}×
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
