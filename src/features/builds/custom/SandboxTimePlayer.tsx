/**
 * 「沙盘动画」卡片底栏播放器：0.1 秒滑轨、关键时代/首兵节点、内联精确时刻输入、四键控制与倍速。
 * 触屏滑轨以 7px 位移阈值判向，纵向滑动始终优先交还页面滚动。
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatSandboxClock, parseSandboxTimeInput } from '../../../domain/sandboxDuelCore';
import type { SandboxPlaybackRate, SandboxPlaybackStatus } from '../../../domain/sandboxTimelineContract';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { layoutTimelineMarkers, uniqueMarkerTenths, type SandboxTimelineKeyMarker } from './sandboxTimelineMarkers';
import { useAnimationBarAnchor } from './useAnimationBarAnchor';

const RATES: readonly SandboxPlaybackRate[] = [1, 4, 12];
const DRAG_THRESHOLD_PX = 7;

export interface SandboxTimePlayerProps {
  readonly currentTenth: number;
  readonly displayTenth: number;
  readonly effectiveEndTenth: number;
  readonly selectedStepIndex: number | null;
  readonly playback: SandboxPlaybackStatus;
  readonly rate: SandboxPlaybackRate;
  readonly canPlay: boolean;
  readonly canStepPrev: boolean;
  readonly canStepNext: boolean;
  readonly keyMarkers: readonly SandboxTimelineKeyMarker[];
  readonly onSeekSec: (sec: number, opts?: { readonly announce?: string }) => void;
  readonly onPause: () => void;
  readonly onTogglePlay: () => void;
  readonly onResetToStart: () => void;
  readonly onStepPrev: () => void;
  readonly onStepNext: () => void;
  readonly onRateChange: (rate: SandboxPlaybackRate) => void;
}

export function SandboxTimePlayer(props: SandboxTimePlayerProps) {
  const {
    currentTenth,
    displayTenth,
    effectiveEndTenth,
    selectedStepIndex,
    playback,
    rate,
    canPlay,
    canStepPrev,
    canStepNext,
    keyMarkers,
    onSeekSec,
    onPause,
    onTogglePlay,
    onResetToStart,
    onStepPrev,
    onStepNext,
    onRateChange,
  } = props;

  const endSec = effectiveEndTenth / 10;
  const displaySec = displayTenth / 10;
  const displayClock = formatSandboxClock(displaySec);
  const endClock = formatSandboxClock(endSec);

  const [editingClock, setEditingClock] = useState(false);
  const [clockDraft, setClockDraft] = useState(displayClock);
  const [clockError, setClockError] = useState<string | null>(null);
  const [trackWidth, setTrackWidth] = useState(0);
  const clockInputRef = useRef<HTMLInputElement | null>(null);
  const sliderRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const { barRef, captureAnchor, beginDragAnchor, endDragAnchor, beginPlaybackAnchor, endPlaybackAnchor, releaseAnchor } = useAnimationBarAnchor(
    currentTenth,
    selectedStepIndex,
  );

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    locked: 'none' | 'horizontal' | 'vertical';
  } | null>(null);

  useEffect(() => {
    if (playback === 'playing') beginPlaybackAnchor();
    else endPlaybackAnchor();
  }, [playback, beginPlaybackAnchor, endPlaybackAnchor]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return undefined;
    const update = () => setTrackWidth(track.getBoundingClientRect().width);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(track);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  const markerLayout = layoutTimelineMarkers(keyMarkers, effectiveEndTenth, trackWidth);
  const markerDots = uniqueMarkerTenths(keyMarkers);

  const commitClockDraft = () => {
    const parsed = parseSandboxTimeInput(clockDraft, endSec);
    if (!parsed.ok) {
      setClockError(`请输入 0:00 至 ${endClock} 内的时刻，秒数最多一位小数。`);
      return;
    }
    setClockError(null);
    setEditingClock(false);
    captureAnchor();
    onSeekSec(parsed.sec, { announce: `已定位至 ${formatSandboxClock(parsed.sec)}` });
  };

  const cancelClockEdit = () => {
    setClockError(null);
    setClockDraft(displayClock);
    setEditingClock(false);
  };

  const secFromSliderX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el || effectiveEndTenth <= 0) return 0;
    const rect = el.getBoundingClientRect();
    if (!(rect.width > 0)) return 0;
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(frac * effectiveEndTenth) / 10;
  };

  const handleSliderDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    beginDragAnchor();
    if (e.pointerType === 'mouse') {
      dragRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, locked: 'horizontal' };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 合成事件忽略
      }
      onSeekSec(secFromSliderX(e.clientX));
      return;
    }
    dragRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, locked: 'none' };
  };

  const handleSliderMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (d.locked === 'vertical') return;
    if (d.locked === 'none') {
      const dx = Math.abs(e.clientX - d.startX);
      const dy = Math.abs(e.clientY - d.startY);
      if (Math.max(dx, dy) < DRAG_THRESHOLD_PX) return;
      if (dy > dx) {
        d.locked = 'vertical';
        releaseAnchor();
        return;
      }
      d.locked = 'horizontal';
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 忽略
      }
    }
    onSeekSec(secFromSliderX(e.clientX));
  };

  const finishSliderPointer = (e: PointerEvent<HTMLDivElement>, commitTap: boolean) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (commitTap) endDragAnchor();
    else releaseAnchor();
    if (commitTap && d.locked === 'none') onSeekSec(secFromSliderX(e.clientX));
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // 忽略
    }
  };

  const handleSliderKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    let nextTenth: number | null = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') nextTenth = Math.max(0, currentTenth - 1);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') nextTenth = Math.min(effectiveEndTenth, currentTenth + 1);
    else if (e.key === 'PageDown') nextTenth = Math.max(0, currentTenth - 100);
    else if (e.key === 'PageUp') nextTenth = Math.min(effectiveEndTenth, currentTenth + 100);
    else if (e.key === 'Home') nextTenth = 0;
    else if (e.key === 'End') nextTenth = effectiveEndTenth;
    if (nextTenth === null) return;
    e.preventDefault();
    captureAnchor();
    const sec = nextTenth / 10;
    onSeekSec(sec, { announce: `已定位至 ${formatSandboxClock(sec)}` });
  };

  const pct = effectiveEndTenth > 0 ? Math.max(0, Math.min(100, (displayTenth / effectiveEndTenth) * 100)) : 0;
  const statusLabel = playback === 'playing' ? '播放中' : playback === 'ended' || currentTenth >= effectiveEndTenth ? '已到终点' : '已暂停';
  const playBtnLabel = playback === 'playing' ? '暂停' : playback === 'ended' || currentTenth >= effectiveEndTenth ? '重播' : '播放';
  const playBtnIcon = playback === 'playing' ? 'pause' : playBtnLabel === '重播' ? 'rotate-ccw' : 'play';

  const anchoredClick = (action: () => void) => () => {
    captureAnchor();
    action();
  };

  return (
    <div ref={barRef} className="sbx-animation-bar" data-testid="sbx-time-player">
      <div className="sbx-timeline-axis">
        <div
          ref={sliderRef}
          className="sbx-slider"
          role="slider"
          tabIndex={0}
          aria-label="方案进度"
          aria-valuemin={0}
          aria-valuemax={effectiveEndTenth}
          aria-valuenow={displayTenth}
          aria-valuetext={displayClock}
          data-testid="sbx-timeline-slider"
          onPointerDown={handleSliderDown}
          onPointerMove={handleSliderMove}
          onPointerUp={(e) => finishSliderPointer(e, true)}
          onPointerCancel={(e) => finishSliderPointer(e, false)}
          onKeyDown={handleSliderKeyDown}
        >
          <div ref={trackRef} className="sbx-slider-track">
            <div className="sbx-slider-fill" style={{ width: `${pct}%` }} />
            {markerDots.map((tenth) => (
              <span
                key={tenth}
                className="sbx-marker-dot"
                aria-hidden="true"
                style={{ left: `${effectiveEndTenth > 0 ? (tenth / effectiveEndTenth) * 100 : 0}%` }}
              />
            ))}
            <div className="sbx-slider-thumb" style={{ left: `${pct}%` }} />
          </div>
        </div>
        {markerLayout.length > 0 && (
          <div className="sbx-marker-row" data-testid="sbx-marker-row">
            <svg className="sbx-marker-leaders" width="100%" height="32" viewBox={`0 0 ${trackWidth} 32`} preserveAspectRatio="none" aria-hidden="true">
              {markerLayout
                .filter((x) => x.needsLeader)
                .map((x) => (
                  <line key={x.marker.id} x1={x.anchorX} y1="0" x2={x.centerX} y2="21" />
                ))}
            </svg>
            {markerLayout.map((x) => (
              <button
                key={x.marker.id}
                type="button"
                className="sbx-marker-btn"
                style={{ left: `${trackWidth > 0 ? (x.centerX / trackWidth) * 100 : 0}%`, width: x.width, maxWidth: '100%' }}
                data-testid={`sbx-marker-${x.marker.id}`}
                onPointerDown={captureAnchor}
                onClick={() => {
                  captureAnchor();
                  onSeekSec(x.marker.atSec, { announce: `已定位至${x.marker.labelZh} ${formatSandboxClock(x.marker.atSec)}` });
                }}
              >
                <span className="sbx-marker-label">{x.marker.labelZh}</span>
                <span className="sbx-marker-time num nw">{formatSandboxClock(x.marker.atSec)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="sbx-animation-controls">
        <div
          className="sbx-clock-edit-group"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) cancelClockEdit();
          }}
        >
          <span className={`sbx-play-state is-${playback}`} data-testid="sbx-play-status">
            {statusLabel}
          </span>
          <input
            ref={clockInputRef}
            id="sbx-clock-input"
            type="text"
            className={`sbx-clock-input num${clockError ? ' is-invalid' : ''}`}
            aria-label="当前时刻"
            aria-invalid={clockError ? true : undefined}
            aria-describedby={clockError ? 'sbx-clock-err' : undefined}
            value={editingClock ? clockDraft : displayClock}
            data-testid="sbx-clock-input"
            onFocus={(e) => {
              if (playback === 'playing') onPause();
              setEditingClock(true);
              setClockDraft(displayClock);
              e.currentTarget.select();
            }}
            onChange={(e) => {
              if (playback === 'playing') onPause();
              setEditingClock(true);
              setClockDraft(e.currentTarget.value);
              setClockError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitClockDraft();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelClockEdit();
                e.currentTarget.blur();
              }
            }}
          />
          <span className="sbx-clock-sep num nw" aria-label={`总时长 ${endClock}`}>
            / {endClock}
          </span>
          {editingClock && (
            <button type="button" className="sbx-clock-go" data-testid="sbx-clock-submit" onMouseDown={(e) => e.preventDefault()} onClick={commitClockDraft}>
              定位
            </button>
          )}
        </div>
        {clockError && (
          <p id="sbx-clock-err" className="sbx-clock-err" role="status" data-testid="sbx-clock-err">
            {clockError}
          </p>
        )}

        <div className="sbx-transport-row">
          <button type="button" className="sbx-tbtn" data-testid="sbx-btn-start" onPointerDown={captureAnchor} onClick={anchoredClick(onResetToStart)}>
            <Icon name="rotate-ccw" />
            <span>从头</span>
          </button>
          <button
            type="button"
            className="sbx-tbtn"
            data-testid="sbx-btn-prev"
            disabled={!canStepPrev}
            onPointerDown={captureAnchor}
            onClick={anchoredClick(onStepPrev)}
          >
            <Icon name="chevron-left" />
            <span>上一步</span>
          </button>
          <button
            type="button"
            className="sbx-tbtn is-primary"
            data-testid="sbx-btn-play"
            disabled={!canPlay}
            onPointerDown={captureAnchor}
            onClick={anchoredClick(onTogglePlay)}
          >
            <Icon name={playBtnIcon} />
            <span>{playBtnLabel}</span>
          </button>
          <button
            type="button"
            className="sbx-tbtn"
            data-testid="sbx-btn-next"
            disabled={!canStepNext}
            onPointerDown={captureAnchor}
            onClick={anchoredClick(onStepNext)}
          >
            <span>下一步</span>
            <Icon name="chevron-right" />
          </button>
        </div>

        <div className="sbx-rate-row">
          <span className="sbx-rate-lbl">播放速度</span>
          <div className="sbx-rate-seg" role="radiogroup" aria-label="播放速度" onKeyDown={radioKeyboard}>
            {RATES.map((r) => {
              const on = rate === r;
              return (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on ? 0 : -1}
                  className={`sbx-rate-btn num nw${on ? ' is-on' : ''}`}
                  data-testid={`sbx-rate-${r}`}
                  onPointerDown={captureAnchor}
                  onClick={() => {
                    captureAnchor();
                    onRateChange(r);
                  }}
                >
                  {r}×
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
