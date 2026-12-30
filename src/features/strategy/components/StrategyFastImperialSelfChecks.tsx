/**
 * 竞技场直帝专题页尾 2 组双方案固定战例逐组查看入口（issue 2695）。
 * 复用 StrategyCaseStudyViewer，零 sim2d-runtime 导入；任一方案缺链或禁用态整组撤下全部 href。
 */
import { StrategyCaseStudyViewer } from './StrategyCaseStudyViewer';
import { ARENA_FAST_IMPERIAL_CASE_STUDIES } from './strategyArenaFastImperialCaseStudies';
import { ARENA_FIXED_SAMPLES_INTRO } from './strategyCaseStudyTypes';

export interface StrategyFastImperialSelfChecksProps {
  readonly disabled: boolean;
  readonly disabledReason?: string;
}

export function StrategyFastImperialSelfChecks({ disabled, disabledReason }: StrategyFastImperialSelfChecksProps) {
  return (
    <StrategyCaseStudyViewer
      sectionPrefix="fi"
      headingId="fi-selfcheck-heading"
      heading="直帝自身 2D 自检"
      items={ARENA_FAST_IMPERIAL_CASE_STUDIES}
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
