import type { CSSProperties, ReactNode } from 'react';
import { civBackground } from '../../../shared/utils/civBackgrounds';
import './civ-background.css';

export function CivBackground({ civ, className = '', children }: { civ: string; className?: string; children: ReactNode }) {
  const background = civBackground(civ);
  const style = background ? ({ '--civ-art': 'url("' + background.image + '")' } as CSSProperties) : undefined;
  const classes = ['civ-detail-background', className, background ? 'has-civ-art' : ''].filter(Boolean).join(' ');
  return (
    <div id="detail" className={classes} style={style} data-civ-background={background ? civ : undefined}>
      {children}
    </div>
  );
}

export function CivIllustrationCredit({ civ }: { civ: string }) {
  const background = civBackground(civ);
  return background ? (
    <p className="civ-background-credit ds-row-wrap">
      <a href={background.sourceUrl}>背景插画 · AoE2 Companion</a>
      <span>© Microsoft</span>
    </p>
  ) : null;
}
