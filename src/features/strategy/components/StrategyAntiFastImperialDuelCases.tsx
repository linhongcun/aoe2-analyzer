/**
 * 竞技场第 4 专题「反直帝」页尾 5 组固定战例逐组查看入口（issue 2695）。
 * 复用 StrategyCaseStudyViewer，零 sim2d-runtime 导入；禁用态彻底撤下全部可导航 href。
 */
import { StrategyCaseStudyViewer } from './StrategyCaseStudyViewer';
import { ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES } from './strategyArenaAntiFastImperialCaseStudies';
import { ARENA_FIXED_SAMPLES_INTRO } from './strategyCaseStudyTypes';

export interface StrategyAntiFastImperialDuelCasesProps {
  readonly disabled: boolean;
  readonly disabledReason?: string;
}

export function StrategyAntiFastImperialDuelCases({ disabled, disabledReason }: StrategyAntiFastImperialDuelCasesProps) {
  return (
    <StrategyCaseStudyViewer
      sectionPrefix="afi"
      headingId="afi-duel-cases-heading"
      heading="5 组实景复跑"
      items={ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES}
      disabled={disabled}
      disabledReason={disabledReason}
      fallbackDisabledReason="修正条件后可用。"
      missingHrefReason="本组复跑链接暂不可用。"
      introLines={[ARENA_FIXED_SAMPLES_INTRO]}
      useArenaTokens
      variant="arena"
    />
  );
}
