/** 2D 战场回放控件（倍速、播放/暂停/重播、滑块、关键事件节点跳转与窄屏节点列表）。 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import { formatGameSeconds } from '../logic/duelTime';
import type { Sim2dClearedBanner, Sim2dReplayMarker } from '../logic/sim2dViewModel';
import { radioKeyboard } from './radioKeyboard';

const SPEEDS = [1, 2, 5] as const;
const PRIORITY_KINDS = ['building-collapsed', 'melee-contact', 'first-kill', 'first-fire', 'opening-start'] as const;
const markerBaseLabel = (label: string) => label.replace(/\s\d+(?:\.\d+)?s$/u, '');
const markerEventDiffers = (m: Sim2dReplayMarker) => m.eventT !== undefined && Math.abs(m.eventT - m.t) > 0.001;
const markerEventText = (m: Sim2dReplayMarker) => (markerEventDiffers(m) ? `事件 ${formatGameSeconds(m.eventT!)} 秒 · 画面 ${formatGameSeconds(m.t)} 秒` : null);

function pickVisibleMarkers(markers: readonly Sim2dReplayMarker[], activeIdx: number, time: number): readonly Sim2dReplayMarker[] {
  if (markers.length <= 4) return markers;
  const pinned = new Set([markers[0]!.id, markers[markers.length - 1]!.id]);
  const middle = markers.filter((m) => !pinned.has(m.id));
  const chosen = new Set<string>();
  const active = markers[activeIdx];
  const returnFire = middle.find((m) => m.kind === 'return-fire');
  const fill = () => {
    for (const kind of PRIORITY_KINDS) {
      if (chosen.size >= 2) break;
      const m = middle.find((x) => x.kind === kind && !chosen.has(x.id));
      if (m) chosen.add(m.id);
    }
    const idx = active && !pinned.has(active.id) ? middle.findIndex((m) => m.id === active.id) + 1 : middle.findIndex((m) => m.t > time + 0.001);
    const from = idx >= 0 ? idx : 0;
    for (const m of middle.slice(from, from + Math.max(0, 2 - chosen.size))) chosen.add(m.id);
  };
  if (active && !pinned.has(active.id)) chosen.add(active.id);
  if (returnFire) {
    chosen.add(returnFire.id);
    if (chosen.size < 2) {
      if (active?.id === markers[markers.length - 1]!.id) {
        for (let i = middle.length - 1; i >= 0 && chosen.size < 2; i--) {
          if (!chosen.has(middle[i]!.id) && middle[i]!.kind !== 'return-fire') chosen.add(middle[i]!.id);
        }
      } else {
        const openStart = middle.find((m) => m.kind === 'opening-start' && !chosen.has(m.id));
        if (openStart) chosen.add(openStart.id);
        if (chosen.size < 2) fill();
      }
    }
  } else if (!chosen.size && active?.id === markers[markers.length - 1]!.id) {
    for (const m of middle.slice(-2)) chosen.add(m.id);
  } else fill();
  return markers.filter((m) => pinned.has(m.id) || chosen.has(m.id));
}

function MarkerDialog({ markers, activeMarkerIndex, onSeek, onClose }: { readonly markers: readonly Sim2dReplayMarker[]; readonly activeMarkerIndex: number; readonly onSeek: (t: number) => void; readonly onClose: () => void }) {
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    (listRef.current?.querySelector<HTMLButtonElement>('button[aria-current="step"]') ?? listRef.current?.querySelector<HTMLButtonElement>('button'))?.focus();
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') { ev.preventDefault(); onClose(); return; }
      if (ev.key !== 'Tab') return;
      const focusables = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? []);
      if (!focusables.length) { ev.preventDefault(); return; }
      const first = focusables[0]!, last = focusables[focusables.length - 1]!;
      if (ev.shiftKey && (document.activeElement === first || !listRef.current?.contains(document.activeElement))) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="br-marker-dialog-backdrop" data-t="replay-marker-dialog-backdrop" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) onClose(); }}>
      <div className="br-marker-dialog" role="dialog" aria-modal="true" aria-label="关键节点" ref={listRef}>
        <div className="br-marker-dialog-head">
          <h3>关键节点</h3>
          <button type="button" className="br-sub-btn ds-surface" data-t="replay-marker-dialog-close" onClick={onClose}><Icon name="x" /><span>关闭</span></button>
        </div>
        <p className="br-marker-dialog-note">按画面时间跳转，选择后暂停。方向上更早、方向下更晚，Enter 跳转，Esc 关闭</p>
        <ul
          className="br-marker-dialog-list"
          onKeyDown={(ev) => {
            if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
            const buttons = Array.from(ev.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
            if (!buttons.length) return;
            ev.preventDefault();
            const cur = buttons.indexOf(document.activeElement as HTMLButtonElement);
            buttons[(cur + (ev.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
          }}
        >
          {markers.map((marker, idx) => (
            <li key={marker.id}>
              <button type="button" aria-current={idx === activeMarkerIndex ? 'step' : undefined} data-t={`replay-marker-dialog-${marker.kind}`} onClick={() => { onSeek(marker.t); onClose(); }}>
                <span className="num nw">{formatGameSeconds(marker.t)} 秒</span> · {markerBaseLabel(marker.label)}
                {markerEventText(marker) && <small className="br-marker-event-time">{markerEventText(marker)}</small>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function BattleReplayControls({
  duration, time, frameTimes, playing, speed, phaseLabel, markers, activeMarkerIndex, clearedBanners, onSeek, onTogglePlay, onReplay, onSpeedChange,
}: {
  readonly duration: number; readonly time: number; readonly frameTimes: ReadonlyArray<number> | Float64Array; readonly playing: boolean; readonly speed: number;
  readonly phaseLabel: string; readonly markers: readonly Sim2dReplayMarker[]; readonly activeMarkerIndex: number; readonly clearedBanners: readonly Sim2dClearedBanner[];
  readonly onSeek: (t: number) => void; readonly onTogglePlay: () => void; readonly onReplay: () => void; readonly onSpeedChange: (speed: number) => void;
}) {
  const disabled = duration <= 0;
  const [markerDialogOpen, setMarkerDialogOpen] = useState(false);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeDialog = useCallback(() => {
    setMarkerDialogOpen(false);
    requestAnimationFrame(() => moreButtonRef.current?.focus());
  }, []);
  const visibleMarkers = pickVisibleMarkers(markers, activeMarkerIndex, time);
  const hasBuildingCollapsed = markers.some((m) => m.kind === 'building-collapsed');
  const hasEventOffset = markers.some(markerEventDiffers);
  const markerListClass = ['br-marker-list ds-inline-sm', markers.length >= 4 ? 'is-total-ge4' : `is-count-${markers.length}`, hasBuildingCollapsed ? 'has-building-collapsed' : '', hasEventOffset ? 'has-event-note' : ''].filter(Boolean).join(' ');

  const onRangeKeyDown = (ev: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!frameTimes.length) return;
    const step = ev.key === 'ArrowLeft' || ev.key === 'ArrowDown' ? -1 : ev.key === 'ArrowRight' || ev.key === 'ArrowUp' ? 1 : 0;
    if (step) {
      ev.preventDefault();
      let nearest = 0;
      for (let i = 1; i < frameTimes.length; i++) if (Math.abs(frameTimes[i]! - time) < Math.abs(frameTimes[nearest]! - time)) nearest = i;
      onSeek(frameTimes[Math.max(0, Math.min(frameTimes.length - 1, nearest + step))]!);
    } else if (ev.key === 'Home' || ev.key === 'End') {
      ev.preventDefault();
      onSeek(frameTimes[ev.key === 'Home' ? 0 : frameTimes.length - 1]!);
    }
  };

  const currentMarker = markers[activeMarkerIndex] ?? markers[0];

  return (
    <div className="br-playback">
      {markers.length > 0 && (
        <div className="br-markers ds-wrap-sm" role="group" aria-label="关键节点跳转">
          <div className={markerListClass}>
            {visibleMarkers.map((marker) => {
              const active = markers.indexOf(marker) === activeMarkerIndex;
              const baseLabel = markerBaseLabel(marker.label);
              const eventNote = markerEventText(marker);
              return (
                <button
                  key={marker.id}
                  type="button"
                  className={`ds-surface br-marker${marker.kind === 'return-fire' ? ' is-return-fire' : ''}${active ? ' is-active' : ''}`}
                  aria-current={active ? 'step' : undefined}
                  aria-label={`${baseLabel} ${eventNote ?? `${formatGameSeconds(marker.t)} 秒`}`}
                  data-t={`replay-marker-${marker.kind}`}
                  onClick={() => onSeek(marker.t)}
                >
                  <span className="br-marker-label">{baseLabel}</span>{' '}
                  {eventNote ? <span className="br-marker-event-time num nw">{eventNote}</span> : <span className="br-marker-time num nw">{formatGameSeconds(marker.t)} 秒</span>}
                </button>
              );
            })}
          </div>
          <button type="button" ref={moreButtonRef} className="ds-surface br-marker br-marker-more" data-t="replay-marker-more" aria-haspopup="dialog" aria-expanded={markerDialogOpen} onClick={() => { onSeek(time); setMarkerDialogOpen(true); }}>
            全部节点 <span className="num nw">{markers.length}</span>
          </button>
        </div>
      )}

      {currentMarker && (
        <p className={`br-current-node${hasEventOffset || hasBuildingCollapsed ? ' has-event-reserve' : ''}`} data-t="replay-current-node">
          当前节点 {markerBaseLabel(currentMarker.label)} · <span className="num nw">{markerEventText(currentMarker) ?? `${formatGameSeconds(currentMarker.t)} 秒`}</span>
        </p>
      )}

      <div className="br-scrubber">
        <input className="br-range" data-t="replay-range" type="range" min={0} max={duration} step="any" value={time} disabled={disabled} aria-label="回放时间进度" aria-valuetext={`${formatGameSeconds(time)} 秒，${phaseLabel}`} onKeyDown={onRangeKeyDown} onChange={(e) => onSeek(Number(e.target.value))} />
        <div className="br-ticks" aria-hidden="true">
          {markers.map((marker, idx) => <span key={marker.id} className={`br-tick${idx === activeMarkerIndex ? ' is-active' : ''}`} style={{ left: `${duration > 0 ? Math.max(0, Math.min(100, (marker.t / duration) * 100)) : 0}%` }} />)}
        </div>
      </div>

      <div className="br-controls ds-row-wrap-between">
        <div className="br-actions ds-row-wrap">
          <button type="button" className="br-btn br-btn-pri ds-surface ds-row-sm" disabled={disabled} onClick={onTogglePlay}><Icon name={playing ? 'pause' : 'play'} /><span>{playing ? '暂停' : '播放'}</span></button>
          <button type="button" className="br-btn ds-surface ds-row-sm" disabled={disabled} onClick={onReplay}><Icon name="rotate-ccw" /><span>重播</span></button>
        </div>
        <div className="br-speed ds-inline-sm" role="radiogroup" aria-label="回放倍速" onKeyDown={radioKeyboard}>
          {SPEEDS.map((x) => (
            <button key={x} type="button" role="radio" aria-checked={speed === x} tabIndex={speed === x ? 0 : -1} className={speed === x ? 'is-active' : undefined} data-speed={x} onClick={() => onSpeedChange(x)}>{x}×</button>
          ))}
        </div>
      </div>

      {clearedBanners.length > 0 && (
        <div className="br-cleared-strip ds-row-wrap" role="status">
          {clearedBanners.map((b) => (
            <span key={`${b.side}-${b.rowIndex}`} className="br-cleared-pill ds-surface" data-t="replay-row-cleared">
              {b.tag} 前排清空 · {b.name} · <span className="num nw">0/{b.initial}</span> · <span className="num nw">@{Number(b.t.toFixed(2))}s</span>
            </span>
          ))}
        </div>
      )}
      {markerDialogOpen && <MarkerDialog markers={markers} activeMarkerIndex={activeMarkerIndex} onSeek={onSeek} onClose={closeDialog} />}
    </div>
  );
}
