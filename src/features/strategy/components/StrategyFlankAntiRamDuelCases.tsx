/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」8 组防守战例逐组查看入口（issue 2725）。
 * 复用 StrategyCaseStudyViewer，零 sim2d-runtime 导入；禁用态彻底撤下全部可导航 href。
 */
import { StrategyCaseStudyViewer } from './StrategyCaseStudyViewer';
import { ARENA_FLANK_ANTI_RAM_CASE_STUDIES } from './strategyArenaFlankAntiRamCaseStudies';
import { FAR_FIXED_SAMPLES_INTRO } from './strategyCaseStudyTypes';

export interface StrategyFlankAntiRamDuelCasesProps {
  readonly disabled: boolean;
  readonly disabledReason?: string;
}

export function StrategyFlankAntiRamDuelCases({ disabled, disabledReason }: StrategyFlankAntiRamDuelCasesProps) {
  return (
    <StrategyCaseStudyViewer
      sectionPrefix="far"
      headingId="far-duel-cases-heading"
      heading="8 组防守战例"
      items={ARENA_FLANK_ANTI_RAM_CASE_STUDIES}
      disabled={disabled}
      disabledReason={disabledReason}
      fallbackDisabledReason="当前条件无法复跑。"
      missingHrefReason="当前条件无法复跑。"
      introLines={[FAR_FIXED_SAMPLES_INTRO]}
      useArenaTokens
      variant="arena"
    />
  );
}
