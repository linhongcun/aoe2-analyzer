/**
 * 沙盘阅读视图右栏共用「计划时间」播放器与「现在做 / 接下来」动作卡。
 * 支持精确 0.1 秒输入、7px 触摸方向锁防抢纵滚滑轨、键盘步进、倍速播放与同刻多步快捷切换。
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatSandboxClock, parseSandboxTimeInput } from '../../../domain/sandboxDuelCore';
import type { SandboxNarrativeState } from '../../../domain/sandboxReadingModel';
import type {
  SandboxOrderedStepItem,
  SandboxPlaybackRate,
  SandboxPlaybackStatus,
} from '../../../domain/sandboxTimelineContract';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';

const RATES: readonly SandboxPlaybackRate[] = [1, 4, 12];
const DRAG_THRESHOLD_PX = 7;

export interface SandboxTimePlayerProps {
  readonly currentTenth: number;
  readonly displayTenth: number;
  readonly effectiveEndTenth: number;
  readonly isHoverPreview: boolean;
  readonly playback: SandboxPlaybackStatus;
  readonly rate: SandboxPlaybackRate;
  readonly canPlay: boolean;
  readonly canStepPrev: boolean;
  readonly canStepNext: boolean;
  readonly activeStep: SandboxOrderedStepItem | null;
  readonly sameTickSiblings: readonly SandboxOrderedStepItem[];
  readonly narrative: SandboxNarrativeState;
  readonly onSeekSec: (sec: number, opts?: { readonly announce?: string }) => void;
  readonly onPause: () => void;
  readonly onTogglePlay: () => void;
  readonly onResetToStart: () => void;
  readonly onStepPrev: () => void;
  readonly onStepNext: () => void;
  readonly onRateChange: (rate: SandboxPlaybackRate) => void;
  readonly onSelectStep: (stepIndex: number) => void;
}

export function SandboxTimePlayer(props: SandboxTimePlayerProps) {
  const {
    currentTenth,
    displayTenth,
    effectiveEndTenth,
    isHoverPreview,
    playback,
    rate,
    canPlay,
    canStepPrev,
    canStepNext,
    activeStep,
    sameTickSiblings,
    narrative,
    onSeekSec,
    onPause,
    onTogglePlay,
    onResetToStart,
    onStepPrev,
    onStepNext,
    onRateChange,
    onSelectStep,
  } = props;

  const endSec = effectiveEndTenth / 10;
  const displaySec = displayTenth / 10;
  const displayClock = formatSandboxClock(displaySec);
  const endClock = formatSandboxClock(endSec);

  const [editingClock, setEditingClock] = useState(false);
  const [clockDraft, setClockDraft] = useState(displayClock);
  const [clockError, setClockError] = useState<string | null>(null);
  const clockInputRef = useRef<HTMLInputElement | null>(null);
  const sliderRef = useRef<HTMLDivElement | null>(null);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    locked: 'none' | 'horizontal' | 'vertical';
  } | null>(null);

  const commitClockDraft = () => {
    const parsed = parseSandboxTimeInput(clockDraft, endSec);
    if (!parsed.ok) {
      setClockError(`请输入 0:00 至 ${endClock} 内的时刻，秒数最多一位小数。`);
      return;
    }
    setClockError(null);
    setEditingClock(false);
    onSeekSec(parsed.sec, { announce: `已定位至 ${formatSandboxClock(parsed.sec)}` });
  };

  const cancelClockEdit = () => {
    setClockError(null);
    setClockDraft(displayClock);
    setEditingClock(false);
  };

  const secFromSliderX = (clientX: number): number => {
    const el = sliderRef.current;
    if (!el || effectiveEndTenth <= 0) return 0;
    const rect = el.getBoundingClientRect();
    if (!(rect.width > 0)) return 0;
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(frac * effectiveEndTenth) / 10;
  };

  const handleSliderDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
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

  const handleSliderUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (d.locked === 'none') {
      onSeekSec(secFromSliderX(e.clientX));
    }
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // 忽略
    }
  };

  const handleSliderCancel = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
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
    const sec = nextTenth / 10;
    onSeekSec(sec, { announce: `已定位至 ${formatSandboxClock(sec)}` });
  };

  const pct = effectiveEndTenth > 0 ? Math.max(0, Math.min(100, (displayTenth / effectiveEndTenth) * 100)) : 0;
  const statusLabel = isHoverPreview
    ? '悬停预览'
    : playback === 'playing'
      ? '播放中'
      : playback === 'ended' || currentTenth >= effectiveEndTenth
        ? '已到终点'
        : '已暂停';
  const playBtnLabel =
    playback === 'playing' ? '暂停' : playback === 'ended' || currentTenth >= effectiveEndTenth ? '重播' : '播放';
  const playBtnIcon = playback === 'playing' ? 'pause' : playBtnLabel === '重播' ? 'rotate-ccw' : 'play';

  return (
    <aside className="sbx-player-col" aria-label="计划时间控制与当前动作">
      <section className="sbx-card sbx-player-card" data-testid="sbx-time-player">
        <div className="sbx-player-head">
          <span className="sbx-kicker">计划时间</span>
          <span className={`sbx-play-state is-${isHoverPreview ? 'hover' : playback}`} data-testid="sbx-play-status">
            {statusLabel}
          </span>
        </div>

        <div className="sbx-clock-row">
          <div className="sbx-clock-edit">
            <input
              ref={clockInputRef}
              id="sbx-clock-input"
              type="text"
              className={`sbx-clock-input num${clockError ? ' is-invalid' : ''}`}
              aria-label="计划时刻"
              aria-invalid={clockError ? true : undefined}
              aria-describedby={clockError ? 'sbx-clock-err' : undefined}
              value={editingClock ? clockDraft : displayClock}
              data-testid="sbx-clock-input"
              onFocus={(e) => {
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
              onBlur={() => {
                if (!clockError && clockDraft === displayClock) setEditingClock(false);
              }}
            />
            <span className="sbx-clock-sep num nw">/ {endClock}</span>
          </div>
          {editingClock && (
            <button
              type="button"
              className="sbx-clock-go"
              data-testid="sbx-clock-submit"
              onMouseDown={(e) => e.preventDefault()}
              onClick={commitClockDraft}
            >
              定位
            </button>
          )}
        </div>
        {clockError && (
          <p id="sbx-clock-err" className="sbx-clock-err" role="status" data-testid="sbx-clock-err">
            {clockError}
          </p>
        )}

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
          onPointerUp={handleSliderUp}
          onPointerCancel={handleSliderCancel}
          onKeyDown={handleSliderKeyDown}
        >
          <div className="sbx-slider-track">
            <div className="sbx-slider-fill" style={{ width: `${pct}%` }} />
            <div className="sbx-slider-thumb" style={{ left: `${pct}%` }} />
          </div>
        </div>

        <div className="sbx-transport-row">
          <button type="button" className="sbx-tbtn" data-testid="sbx-btn-start" onClick={onResetToStart}>
            <Icon name="rotate-ccw" />
            <span>从头</span>
          </button>
          <button type="button" className="sbx-tbtn" data-testid="sbx-btn-prev" disabled={!canStepPrev} onClick={onStepPrev}>
            <Icon name="chevron-left" />
            <span>上一步</span>
          </button>
          <button
            type="button"
            className="sbx-tbtn is-primary"
            data-testid="sbx-btn-play"
            disabled={!canPlay}
            onClick={onTogglePlay}
          >
            <Icon name={playBtnIcon} />
            <span>{playBtnLabel}</span>
          </button>
          <button type="button" className="sbx-tbtn" data-testid="sbx-btn-next" disabled={!canStepNext} onClick={onStepNext}>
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
                  onClick={() => onRateChange(r)}
                >
                  {r}×
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="sbx-card sbx-now-card" data-testid="sbx-now-next-card">
        <div className="sbx-now-head">
          <span className="sbx-kicker">现在做</span>
          {narrative.phaseTagZh && <span className="sbx-phase-pill">{narrative.phaseTagZh}</span>}
          <button
            type="button"
            className="sbx-focus-clock-btn"
            onClick={() => clockInputRef.current?.focus()}
          >
            调时间
          </button>
        </div>
        <strong className="sbx-now-title">{narrative.currentHeadlineZh}</strong>
        <p className="sbx-now-detail">{narrative.currentDetailZh}</p>

        {sameTickSiblings.length > 1 && (
          <div className="sbx-same-tick-bar" data-testid="sbx-now-same-tick">
            <span className="sbx-same-tick-note">同刻共 <span className="num nw">{sameTickSiblings.length}</span> 步：</span>
            <div className="sbx-same-tick-btns">
              {sameTickSiblings.map((sib) => {
                const selected = activeStep?.stepIndex === sib.stepIndex;
                return (
                  <button
                    key={sib.stepIndex}
                    type="button"
                    className={`sbx-sib-btn num nw${selected ? ' is-on' : ''}`}
                    aria-pressed={selected}
                    onClick={() => onSelectStep(sib.stepIndex)}
                  >
                    第 {sib.displayStepNo} 步
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="sbx-next-box">
          <span className="sbx-kicker">接下来</span>
          {narrative.nextEvent ? (
            <button
              type="button"
              className="sbx-next-btn"
              data-testid="sbx-next-event-btn"
              onClick={() => {
                if (narrative.nextEvent!.stepIndex !== null) onSelectStep(narrative.nextEvent!.stepIndex);
                else onSeekSec(narrative.nextEvent!.atSec, { announce: `已定位至 ${formatSandboxClock(narrative.nextEvent!.atSec)}` });
              }}
            >
              <span className="sbx-next-label">{narrative.nextEvent.labelZh}</span>
              <span className="sbx-next-meta num nw">
                {formatSandboxClock(narrative.nextEvent.atSec)} · {narrative.nextEvent.deltaSec} 秒后
              </span>
            </button>
          ) : (
            <p className="sbx-next-empty">没有后续事件</p>
          )}
        </div>
      </section>
    </aside>
  );
}
