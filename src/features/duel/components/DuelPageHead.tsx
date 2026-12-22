/** 单位 PK / 混编共用页头，模式切换挂在标题行右侧，显式引入统一页头样式。 */
import type { ReactNode } from 'react';
import { Breadcrumbs } from '../../../shared/ui/layout';
import '../../../shared/ui/toolPageHeader.css';

export function DuelPageHead({ title, lead, modeBar }: { title: string; lead: string; modeBar?: ReactNode }) {
  return (
    <div className="duel-page-head tool-page-head">
      <Breadcrumbs />
      <div className="lhead duel-hero">
        <div className="duel-hero-copy">
          <h1 className="tool-page-title">{title}</h1>
          <p className="duel-hero-lead tool-page-lead">{lead}</p>
        </div>
        {modeBar ? <div className="duel-hero-modes">{modeBar}</div> : null}
      </div>
    </div>
  );
}
