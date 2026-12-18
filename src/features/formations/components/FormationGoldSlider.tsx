import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent, RefObject } from 'react';
import type { ImperialGoldTierId, ImperialGoldTiersProjection } from '../../../domain/civFormations';
import { Icon } from '../../../shared/ui/Icon';
import { img } from '../../../shared/ui/art';

interface FormationGoldSliderProps {
  readonly goldTiers: ImperialGoldTiersProjection;
  readonly disabled: boolean;
  readonly isDragging: boolean;
  readonly dragVisualPct: number | null;
  readonly previewTierId: ImperialGoldTierId | null;
  readonly sliderAnnouncement: string;
  readonly trackRef: RefObject<HTMLDivElement>;
  readonly sliderRef: RefObject<HTMLDivElement>;
  readonly onHitPointerDown: (e: PointerEvent<HTMLDivElement>) => void;
  readonly onHitPointerMove: (e: PointerEvent<HTMLDivElement>) => void;
  readonly onHitPointerUp: (e: PointerEvent<HTMLDivElement>) => void;
  readonly onHitPointerCancel: (e: PointerEvent<HTMLDivElement>) => void;
  readonly onHitLostPointerCapture: (e: PointerEvent<HTMLDivElement>) => void;
  readonly onHitClick: (e: MouseEvent<HTMLDivElement>) => void;
  readonly onSliderKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  readonly onSelectTick: (tierId: ImperialGoldTierId) => void;
}

export function FormationGoldSlider({
  goldTiers,
  disabled,
  isDragging,
  dragVisualPct,
  previewTierId,
  sliderAnnouncement,
  trackRef,
  sliderRef,
  onHitPointerDown,
  onHitPointerMove,
  onHitPointerUp,
  onHitPointerCancel,
  onHitLostPointerCapture,
  onHitClick,
  onSliderKeyDown,
  onSelectTick,
}: FormationGoldSliderProps) {
  const { availableSlots, missingSlots, isCandidateView, activeTierId } = goldTiers;
  const displayTierId = previewTierId ?? activeTierId;
  const displayIdx = Math.max(0, availableSlots.findIndex((slot) => slot.tierId === displayTierId));
  const displaySlot = availableSlots[displayIdx];
  const showActiveProgress = !isCandidateView || isDragging;
  const stopPct = availableSlots.length > 1 ? (displayIdx / (availableSlots.length - 1)) * 100 : 100;
  const visualPct = dragVisualPct ?? stopPct;
  const gapDescId = missingSlots.length > 0 ? 'fm-gold-gap-note' : undefined;

  return (
    <section
      className={`fm-gold-panel${isCandidateView ? ' is-candidate' : ''}`}
      aria-labelledby="fm-gold-label"
      data-testid="fm-gold-panel"
    >
      <div className="fm-gold-head">
        <h2 id="fm-gold-label" className="fm-gold-title">
          <img className="fm-gold-ico" src={img('stats/gold.webp')} alt="" aria-hidden="true" draggable={false} />
          <span>黄金余量</span>
        </h2>
        <span className="fm-gold-hint" aria-hidden="true">
          <Icon name="move-horizontal" />
          <span>拖动或点选</span>
        </span>
      </div>

      <div
        className={`fm-gold-rail${isDragging ? ' is-dragging' : ''}${disabled ? ' is-disabled' : ''}`}
        style={{ '--pct': `${visualPct}%` } as CSSProperties}
      >
        <div className="fm-gold-track" ref={trackRef} aria-hidden="true">
          {showActiveProgress && <div className="fm-gold-fill" />}
          {availableSlots.map((slot, index) => {
            const dotPct = availableSlots.length > 1 ? (index / (availableSlots.length - 1)) * 100 : 50;
            const past = showActiveProgress && dotPct <= visualPct + 0.5;
            return <span key={slot.tierId} className={`fm-gold-dot${past ? ' is-past' : ''}`} style={{ left: `${dotPct}%` }} />;
          })}
          {showActiveProgress && <div className="fm-gold-knob" />}
        </div>

        {isCandidateView ? (
          <div
            className="fm-gold-hit fm-gold-slider-control"
            data-testid="fm-gold-track-hit"
            onPointerDown={onHitPointerDown}
            onPointerMove={onHitPointerMove}
            onPointerUp={onHitPointerUp}
            onPointerCancel={onHitPointerCancel}
            onLostPointerCapture={onHitLostPointerCapture}
            onClick={onHitClick}
          />
        ) : (
          <div
            ref={sliderRef}
            className="fm-gold-hit fm-gold-slider-control"
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-label="黄金余量"
            aria-orientation="horizontal"
            aria-valuemin={1}
            aria-valuemax={availableSlots.length}
            aria-valuenow={displayIdx + 1}
            aria-valuetext={displaySlot?.label ?? ''}
            aria-describedby={gapDescId}
            aria-disabled={disabled || undefined}
            data-testid="fm-gold-slider"
            data-tier={displaySlot?.tierId ?? ''}
            onKeyDown={onSliderKeyDown}
            onPointerDown={onHitPointerDown}
            onPointerMove={onHitPointerMove}
            onPointerUp={onHitPointerUp}
            onPointerCancel={onHitPointerCancel}
            onLostPointerCapture={onHitLostPointerCapture}
            onClick={onHitClick}
          />
        )}

        <div className="fm-gold-ticks" role="group" aria-label="黄金余量">
          {availableSlots.map((slot) => {
            const pressed = showActiveProgress && slot.tierId === displayTierId;
            return (
              <button
                key={slot.tierId}
                type="button"
                className={`fm-gold-tick${pressed ? ' is-active' : ''}`}
                data-testid={`fm-gold-tick-${slot.tierId}`}
                aria-pressed={pressed}
                disabled={disabled}
                onClick={() => onSelectTick(slot.tierId)}
              >
                {slot.label}
              </button>
            );
          })}
        </div>
      </div>

      {isCandidateView && (
        <p className="fm-gold-candidate-note" data-testid="fm-gold-candidate-note">
          当前查看候选路线，滑动或点选任一档位可切回正式阵容
        </p>
      )}

      {missingSlots.length > 0 && (
        <div id="fm-gold-gap-note" className="fm-gold-gap-note" data-testid="fm-gold-gap-note">
          {missingSlots.map((gap) => (
            <div key={gap.tierId} className="fm-gold-gap-item" data-gap-tier={gap.tierId} data-gap-kind={gap.status}>
              <strong className="fm-gold-gap-heading">{gap.heading}</strong>
              <p className="fm-gold-gap-reason">{gap.reason}</p>
            </div>
          ))}
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="fm-gold-announcement">
        {sliderAnnouncement}
      </p>
    </section>
  );
}
