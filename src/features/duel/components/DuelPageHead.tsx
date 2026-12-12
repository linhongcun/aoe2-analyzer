/** issue 2145：单位 PK / 混编共用 Direction 2 页头，模式切换挂在标题行右侧。 */
import type { ReactNode } from 'react';
import { Breadcrumbs } from '../../../shared/ui/layout';

export function DuelPageHead({ title, lead, modeBar }: { title: string; lead: string; modeBar?: ReactNode }) {
  return (
    <div className="duel-page-head">
      <Breadcrumbs />
      <div className="lhead duel-hero">
        <div className="duel-hero-copy">
          <h1>{title}</h1>
          <p className="duel-hero-lead">{lead}</p>
        </div>
        {modeBar ? <div className="duel-hero-modes">{modeBar}</div> : null}
      </div>
    </div>
  );
}
