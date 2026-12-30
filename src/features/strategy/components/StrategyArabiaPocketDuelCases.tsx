/**
 * 阿拉伯中路骑兵页尾 P1–P5 固定战例逐组查看入口（issue 2689）。
 * 零 sim2d-runtime 导入；禁用态彻底撤下可导航 href。
 */
import { StrategyCaseStudyViewer } from './StrategyCaseStudyViewer';
import { POCKET_CASE_STUDIES } from './strategyPocketCaseStudies';

export interface StrategyArabiaPocketDuelCasesProps {
  readonly disabled: boolean;
  readonly disabledReason?: string;
}

export function StrategyArabiaPocketDuelCases({ disabled, disabledReason }: StrategyArabiaPocketDuelCasesProps) {
  return (
    <StrategyCaseStudyViewer
      sectionPrefix="pk"
      headingId="pk-duel-cases-heading"
      heading="固定编组复跑（P1–P5）"
      items={POCKET_CASE_STUDIES}
      disabled={disabled}
      disabledReason={disabledReason}
      fallbackDisabledReason="请先修正条件并等待地图数据就绪。"
    />
  );
}
