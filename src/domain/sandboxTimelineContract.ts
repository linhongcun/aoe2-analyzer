/** 沙盘同刻阅读的冻结契约纯类型（零 React / CORE 依赖）。 */
import type { Stock } from './buildSim';
import type { SimCashflowEvent } from './buildSimLedgerTypes';
import type { SimStepActionRecord } from './buildSimObservationTypes';
import type { TimelineSeriesVillagers } from './buildSimTimelineSeries';

export type SandboxReadingTab = 'chart' | 'animation' | 'steps' | 'counterfactual';
export type SandboxPlaybackRate = 1 | 4 | 12;
export type SandboxPlaybackStatus = 'paused' | 'playing' | 'ended';
export type SandboxStepFilter = 'all' | 'key';

export interface SandboxPlanIdentity {
  readonly resultGeneration: number; readonly configKey: string; readonly hasOverrides: boolean;
  readonly isFeasible: boolean; readonly isStale: boolean; readonly effectiveEndSec: number; readonly effectiveEndTenth: number;
}
export interface SandboxStepSubEvent {
  readonly kind: 'start' | 'pay' | 'click' | 'done' | 'reach'; readonly labelZh: string;
  readonly atSec: number; readonly atTenth: number; readonly withinRange: boolean;
}
export interface SandboxOrderedStepItem {
  readonly resultGeneration: number; readonly stepIndex: number; readonly displayStepNo: number;
  readonly startAtSec: number; readonly startAtTenth: number; readonly timePrecision: 'exact_0_1s' | 'approx';
  readonly startAge: 1 | 2 | 3 | 4; readonly sameTickGroupKey: string; readonly sameTickPos: number;
  readonly sameTickTotal: number; readonly isKeyNode: boolean; readonly noteZh: string;
  readonly stepVillagers: Readonly<TimelineSeriesVillagers>; readonly deltaFromPrevStep: Readonly<TimelineSeriesVillagers> | null;
  readonly preStock: Readonly<Stock>; readonly actions: readonly SimStepActionRecord[];
  readonly subEvents: readonly SandboxStepSubEvent[]; readonly cashflowEvents: readonly SimCashflowEvent[];
}
export interface SandboxReadingSnapshot {
  readonly plan: SandboxPlanIdentity; readonly currentTenth: number; readonly currentSec: number;
  readonly playback: SandboxPlaybackStatus; readonly rate: SandboxPlaybackRate;
  readonly activeTab: SandboxReadingTab; readonly selectedStepIndex: number | null; readonly filter: SandboxStepFilter;
}
