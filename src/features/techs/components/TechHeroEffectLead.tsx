import { useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import type { TechHeroEffectLead as TechHeroEffectLeadModel } from '../logic/techDetailSummary';
import './tech-effect-lead.css';

export interface TechHeroEffectLeadProps {
  readonly techId: number;
  readonly lead: TechHeroEffectLeadModel;
}

export function TechHeroEffectLead({ techId, lead }: TechHeroEffectLeadProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const textId = `tech-${techId}-hero-effect`;

  useLayoutEffect(() => {
    let cancelled = false;

    const measure = () => {
      if (cancelled) return;
      const measureEl = measureRef.current;
      const textEl = textRef.current;
      if (!measureEl || !textEl || typeof window === 'undefined') return;
      const style = window.getComputedStyle(textEl);
      const lineHeight = Number.parseFloat(style.lineHeight);
      const maxLines = Number.parseInt(style.getPropertyValue('--td-hero-lead-max-lines'), 10) || 2;
      if (!Number.isFinite(lineHeight) || lineHeight <= 0) return;
      const naturalHeight = measureEl.getBoundingClientRect().height;
      const needsToggle = naturalHeight > lineHeight * maxLines + 1;
      setOverflowing((prev) => (prev === needsToggle ? prev : needsToggle));
    };

    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (rootRef.current) observer?.observe(rootRef.current);
    if (measureRef.current) observer?.observe(measureRef.current);
    window.addEventListener('resize', measure);
    if (document.fonts?.ready) {
      void document.fonts.ready.then(
        () => measure(),
        () => measure(),
      );
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [lead.badge, lead.text]);

  return (
    <div className="td-hero-lead-block" data-t="hero-effect-lead" data-kind={lead.kind}>
      <div className="td-hero-lead" ref={rootRef}>
        <span className={`td-hero-lead-text${expanded ? ' is-expanded' : ''}`} id={textId} ref={textRef}>
          {lead.kind !== 'structured' && (
            <>
              <span className={`td-hero-source is-${lead.kind}`}>{lead.badge}</span>{' '}
            </>
          )}
          <NumWrappedText text={lead.text} />
        </span>
        <span className="td-hero-lead-measure" ref={measureRef} aria-hidden="true">
          {lead.kind !== 'structured' && (
            <>
              <span className={`td-hero-source is-${lead.kind}`}>{lead.badge}</span>{' '}
            </>
          )}
          <NumWrappedText text={lead.text} />
        </span>
      </div>
      {overflowing && (
        <button
          type="button"
          className="td-hero-expand"
          data-t="hero-effect-toggle"
          aria-expanded={expanded}
          aria-controls={textId}
          onClick={() => setExpanded((value) => !value)}
        >
          <span>{expanded ? '收起全文' : '展开全文'}</span>
          <Icon name={expanded ? 'chevron-up' : 'chevron-down'} />
        </button>
      )}
    </div>
  );
}
