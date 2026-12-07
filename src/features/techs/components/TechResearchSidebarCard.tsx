/* issue 1779：科技详情右栏「科技研究档案」卡片（非 sticky 外框 #tech-research + 内层 .ds-aside-sticky 吸顶）。 */
import { Link } from 'react-router-dom';
import type { Building, Tech } from '../../../domain/types';
import { BuildingIcon, CostView } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { TechRepeatableRule } from './TechRepeatableRule';

interface TechResearchSidebarCardProps {
  readonly tech: Tech;
  readonly building: Building | undefined;
  readonly payoffHref: string | null;
}

export function TechResearchSidebarCard({ tech, building, payoffHref }: TechResearchSidebarCardProps) {
  return (
    <section className="td-research" id="tech-research" aria-label="研究">
      <div className="ds-aside-sticky ds-card td-research-card">
        <h2 className="ds-card-title">科技研究档案</h2>
        <div className="td-research-grid ds-grid-2">
          <div data-t="catalog-cost">
            <p className="td-lab ds-muted-sm">费用</p>
            <div className="td-cost">
              <CostView c={tech.cost} />
            </div>
          </div>
          <div data-t="catalog-time">
            <p className="td-lab ds-muted-sm">研究时间</p>
            <p className="td-time ds-row">
              <Icon name="clock" />
              <span className="num nw">{tech.rt}秒</span>
            </p>
          </div>
          <div className="td-place" data-t="catalog-place">
            <p className="td-lab ds-muted-sm">研究地点</p>
            {building ? (
              <Link className="td-place-link" to={`/building/${building.id}`}>
                <BuildingIcon b={building} />
                <span>{building.zh}</span>
              </Link>
            ) : (
              <span>{tech.bz}</span>
            )}
          </div>
        </div>
        <p className="td-kicker">目录费用和时间，不含文明折扣。</p>
        {payoffHref && (
          <p className="td-payoff-wrap">
            <Link className="ulink tech-payoff-entry" to={payoffHref}>
              查看经济科技收益与研究投入
            </Link>
          </p>
        )}
        <TechRepeatableRule
          key={tech.id}
          repeatable={tech.repeatable}
          researchScope={tech.id === 408 ? '本条的研究规则只指随机地图的「间谍」。弑君模式的「叛徒」是可以反复付费使用的指令。' : undefined}
        />
      </div>
    </section>
  );
}
