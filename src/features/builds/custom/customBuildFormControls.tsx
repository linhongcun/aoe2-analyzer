import { Fragment, type ReactNode } from 'react';
import type { Core } from '../../../data';
import type { HarassmentMapGoldDefaults } from '../../../domain/buildHarassmentTypes';
import type { SiteDistances } from '../../../domain/buildSimPhysics';
import type { GoalValidationError, ResolvedOpeningState } from '../../../domain/customBuildPlanner';
import { Icon } from '../../../shared/ui/Icon';
import type { CustomBuildDraft, OpeningDecodeError } from './customBuildCodec';
import type { CustomBuildCatalog } from './customBuildCatalog';
import type { PlannerPreview } from './plannerAdapter';
import type { useSandboxStartFlow } from './useSandboxStartFlow';

export type UpdateCustomBuildDraft = (
  fn: (draft: CustomBuildDraft) => CustomBuildDraft,
  options?: { intent?: 'formEdit' | 'explicitGenerate' | 'resultTweak' | 'counterfactualApply'; autosolve?: boolean; message?: string; debounceMs?: number },
) => void;

export interface CustomBuildFormProps {
  draft: CustomBuildDraft;
  opening: ResolvedOpeningState;
  openingDecodeError: OpeningDecodeError | null;
  startFlow: ReturnType<typeof useSandboxStartFlow>;
  suppressStartAlert?: boolean;
  catalog: CustomBuildCatalog;
  core: Core;
  preview: PlannerPreview;
  isNomadTrial?: boolean;
  bfValidationError?: GoalValidationError | null;
  onFocusGoalAnchor?: (anchor: NonNullable<GoalValidationError['focusAnchor']>) => void;
  onAdoptNomadStart?: () => void;
  environment?: ReactNode;
  mapSelector?: ReactNode;
  onOpenSummary?: () => void;
  siteDistances?: Partial<SiteDistances>;
  mapGoldDefaults?: HarassmentMapGoldDefaults;
  harassmentRevealSignal: number;
  revealRequest?: { readonly seq: number; readonly section: import('./SandboxCounterfactualTab').ConfigRevealSection } | null;
  updateDraft: UpdateCustomBuildDraft;
  setTimelineSetting: (key: string, value: string | null) => void;
  onHorizonInvalidChange: (invalid: boolean) => void;
}

export const QUICK_PRODUCTION_SITES = [12, 87, 101, 82] as const;
export const PRODUCTION_ROWS_FULL_REASON = '已达 3 条，移除一条后可再添加。停产村民不增加名额。';
const RES_SHORT = { food: '食', wood: '木', gold: '金', stone: '石' } as const;

export const Stepper = ({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string }) => (
  <span className="cbo-stepper ds-surface" data-label={label}>
    <button type="button" aria-label={`${label}减少`} disabled={value <= min} onClick={() => onChange(value - 1)}>
      <Icon name="minus" />
    </button>
    <span className="num nw">{value}</span>
    <button type="button" aria-label={`${label}增加`} disabled={value >= max} onClick={() => onChange(value + 1)}>
      <Icon name="plus" />
    </button>
  </span>
);

export const fmtRate = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/u, '').replace(/\.$/u, ''));
const spendParts = (spend: { food: number; wood: number; gold: number; stone: number }) =>
  (Object.entries(RES_SHORT) as [keyof typeof RES_SHORT, string][]).filter(([res]) => spend[res] > 0.004).map(([res, zh]) => `${fmtRate(spend[res])} ${zh}/分`);
export const SpendParts = ({ spend }: { spend: { food: number; wood: number; gold: number; stone: number } }) => (
  <>
    {spendParts(spend).map((part, index) => (
      <Fragment key={part}>
        {index > 0 ? ' ' : ''}
        <span className="num nw">{part}</span>
      </Fragment>
    ))}
  </>
);
