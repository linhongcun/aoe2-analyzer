/**
 * 阿拉伯边路步弓页尾 F1–F5 固定战例逐组查看入口（issue 2689）。
 * 零 sim2d-runtime 导入；禁用态彻底撤下可导航 href。
 */
import { StrategyCaseStudyViewer } from './StrategyCaseStudyViewer';
import { FLANK_CASE_STUDIES } from './strategyFlankCaseStudies';

export interface StrategyArabiaFlankDuelCasesProps {
  readonly disabled: boolean;
  readonly disabledReason?: string;
}

export function StrategyArabiaFlankDuelCases({ disabled, disabledReason }: StrategyArabiaFlankDuelCasesProps) {
  return (
    <StrategyCaseStudyViewer
      sectionPrefix="af"
      headingId="af-duel-cases-heading"
      heading="固定编组复跑（F1–F5）"
      items={FLANK_CASE_STUDIES}
      disabled={disabled}
      disabledReason={disabledReason}
      fallbackDisabledReason="修正条件并等待数据就绪后可用。"
    />
  );
}
