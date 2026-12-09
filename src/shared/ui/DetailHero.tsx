/* issue 1779：五类百科详情页共享氛围头图组件（纯 ReactNode 插槽，零核心数据依赖）。 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import './detail-shell.css';

export type DetailHeroArtMode = 'civ' | 'atmosphere' | 'token';

export interface DetailHeroAtmosphereArt {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly objectPosition?: string;
  readonly mobileObjectPosition?: string;
}

type DetailHeroArtStyle = CSSProperties & Partial<Record<'--dh-art-pos' | '--dh-art-pos-mobile', string>>;

export interface DetailHeroProps {
  readonly as?: 'header' | 'div';
  readonly id?: string;
  readonly className?: string;
  readonly testId?: string;
  readonly dataT?: string;
  readonly artMode: DetailHeroArtMode;
  readonly atmosphereStage?: boolean;
  readonly atmosphereArt?: DetailHeroAtmosphereArt;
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
  atmosphereStage = false,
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
  const stageClass = artMode === 'atmosphere' && atmosphereStage ? 'dh-hero-stage' : '';
  const heroClasses = ['dh-hero', modeClass, stageClass, media ? '' : 'no-media', actions ? '' : 'no-actions', className ?? ''].filter(Boolean).join(' ');
  const actionsClasses = ['dh-actions', actionsClassName ?? ''].filter(Boolean).join(' ');
  const artStyle: DetailHeroArtStyle = {};
  if (atmosphereArt?.objectPosition) artStyle['--dh-art-pos'] = atmosphereArt.objectPosition;
  if (atmosphereArt?.mobileObjectPosition) artStyle['--dh-art-pos-mobile'] = atmosphereArt.mobileObjectPosition;
  const hasArtStyle = Boolean(atmosphereArt?.objectPosition || atmosphereArt?.mobileObjectPosition);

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
            style={hasArtStyle ? artStyle : undefined}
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
