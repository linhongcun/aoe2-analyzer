/* issue 1779：五类百科详情页共享外壳（960px 两栏吸顶 + 三段流 + 全宽跳出，纯 ReactNode 插槽）。 */
import type { ReactNode } from 'react';
import './detail-shell.css';

export interface DetailShellProps {
  readonly className?: string;
  readonly topBar?: ReactNode;
  readonly hero: ReactNode;
  readonly belowHero?: ReactNode;
  /** 必须直接挂载在 .ds-shell 下，保证 DetailChapterNav 写入的 --detail-nav-top 与 --detail-chapter-bar-h 覆盖全树。 */
  readonly chapterNav?: ReactNode;
  readonly contextBar?: ReactNode;
  readonly main: ReactNode;
  readonly mainRest?: ReactNode;
  readonly aside?: ReactNode;
  readonly asideLabel?: string;
  readonly asideStickyMode?: 'wrap' | 'self';
  readonly mobileOrder?: 'main-first' | 'aside-first';
  readonly fullWidth?: ReactNode;
  readonly footer?: ReactNode;
}

export function DetailShell({
  className,
  topBar,
  hero,
  belowHero,
  chapterNav,
  contextBar,
  main,
  mainRest,
  aside,
  asideLabel,
  asideStickyMode = 'wrap',
  mobileOrder = 'main-first',
  fullWidth,
  footer,
}: DetailShellProps) {
  const shellClasses = ['ds-shell', className ?? ''].filter(Boolean).join(' ');
  const gridClasses = ['ds-grid', aside ? 'has-aside' : '', mainRest ? 'has-main-rest' : '', mobileOrder === 'aside-first' ? 'is-tech-order' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <div className={shellClasses}>
      {topBar}
      {hero}
      {belowHero}
      {chapterNav}
      {contextBar && <div className="ds-context-bar">{contextBar}</div>}
      <div className={gridClasses}>
        <div className="ds-main">{main}</div>
        {aside && (
          <aside className="ds-aside" aria-label={asideLabel}>
            {asideStickyMode === 'wrap' ? <div className="ds-aside-sticky">{aside}</div> : aside}
          </aside>
        )}
        {mainRest && <div className="ds-main-rest">{mainRest}</div>}
      </div>
      {fullWidth && <div className="ds-full">{fullWidth}</div>}
      {footer}
    </div>
  );
}
