/* issue 1779：五类百科详情页共享氛围头图组件（纯 ReactNode 插槽，零核心数据依赖）。 */
import type { ReactNode } from 'react';
import './detail-shell.css';

export type DetailHeroArtMode = 'civ' | 'token';

export interface DetailHeroProps {
  readonly as?: 'header' | 'div';
  readonly id?: string;
  readonly className?: string;
  readonly testId?: string;
  readonly dataT?: string;
  readonly artMode: DetailHeroArtMode;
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
  const heroClasses = ['dh-hero', artMode === 'civ' ? 'dh-hero-civ' : 'dh-hero-token', media ? '' : 'no-media', actions ? '' : 'no-actions', className ?? '']
    .filter(Boolean)
    .join(' ');
  const actionsClasses = ['dh-actions', actionsClassName ?? ''].filter(Boolean).join(' ');

  return (
    <Tag id={id} className={heroClasses} data-testid={testId} data-t={dataT}>
      <div className="dh-hero-bg" aria-hidden="true">
        {artMode === 'civ' ? civArtLayer : <div className="dh-hero-pattern" />}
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
