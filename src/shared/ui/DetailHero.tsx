/* issue 1779：五类百科详情页共享氛围头图组件（纯 ReactNode 插槽，零核心数据依赖）。 */
import { useState, type ReactNode } from 'react';
import './detail-shell.css';

export type DetailHeroArtMode = 'civ' | 'atmosphere' | 'token';

export interface DetailHeroProps {
  readonly as?: 'header' | 'div';
  readonly id?: string;
  readonly className?: string;
  readonly testId?: string;
  readonly dataT?: string;
  readonly artMode: DetailHeroArtMode;
  readonly atmosphereArt?: { src: string; width: number; height: number };
  readonly civArtLayer?: ReactNode;
  readonly topRow?: ReactNode;
  readonly media?: ReactNode;
  readonly eyebrow?: ReactNode;
  readonly title: ReactNode;
  readonly subtitle?: ReactNode;
  readonly summary?: ReactNode;
  readonly tags?: ReactNode;
  readonly meta?: ReactNode;
  readonly actions?: ReactNode;
  readonly actionsClassName?: string;
}

export function DetailHero({
  as = 'div',
  id,
  className,
  testId,
  dataT,
  artMode,
  atmosphereArt,
  civArtLayer,
  topRow,
  media,
  eyebrow,
  title,
  subtitle,
  summary,
  tags,
  meta,
  actions,
  actionsClassName,
}: DetailHeroProps) {
  const Tag = as;
  const [failedArt, setFailedArt] = useState<string | null>(null);
  const modeClass = artMode === 'civ' ? 'dh-hero-civ' : artMode === 'atmosphere' ? 'dh-hero-atmosphere' : 'dh-hero-token';
  const heroClasses = ['dh-hero', modeClass, media ? '' : 'no-media', actions ? '' : 'no-actions', className ?? ''].filter(Boolean).join(' ');
  const actionsClasses = ['dh-actions', actionsClassName ?? ''].filter(Boolean).join(' ');

  return (
    <Tag id={id} className={heroClasses} data-testid={testId} data-t={dataT}>
      <div className="dh-hero-bg" aria-hidden="true">
        {artMode === 'civ' ? civArtLayer : <div className="dh-hero-pattern" />}
        {artMode === 'atmosphere' && atmosphereArt && failedArt !== atmosphereArt.src ? (
          <img
            className="dh-hero-art"
            src={atmosphereArt.src}
            alt=""
            aria-hidden="true"
            width={atmosphereArt.width}
            height={atmosphereArt.height}
            decoding="async"
            onError={() => setFailedArt(atmosphereArt.src)}
          />
        ) : null}
        <div className="dh-hero-scrim" />
      </div>
      {topRow && <div className="dh-hero-top">{topRow}</div>}
      <div className="dh-hero-body">
        {media && <div className="dh-media">{media}</div>}
        <div className="dh-main">
          {eyebrow}
          {title}
          {subtitle}
          {summary}
          {tags}
          {meta}
        </div>
        {actions && <div className={actionsClasses}>{actions}</div>}
      </div>
    </Tag>
  );
}
