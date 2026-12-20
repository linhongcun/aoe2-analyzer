/** 当刻真实缺口提示：只看已排队未付款动作与命中的资源卡点，不把整局累计等待误当倒计时。 */
import type { Res, Stock } from '../../../domain/buildSim';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import { pickReason, RES_ZH, type Bottleneck, type TimelineView } from '../timelineModel';

export interface SandboxWaitHint {
  readonly resource: Res;
  readonly resourceZh: string;
  readonly shortfall: number;
  readonly waitSec: number | null;
  readonly stepIndex: number;
  readonly stepNo: number;
}

const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const EPS = 1e-6;

function withinStrictBottleneckWindow(currentSec: number, bottleneck: Pick<Bottleneck, 'from' | 'to'>): boolean {
  return currentSec + EPS >= bottleneck.from && currentSec < bottleneck.to;
}

function findStrictContextBottleneck(v: TimelineView, currentSec: number): Bottleneck | null {
  const hits = v.bottlenecks.filter((b) => withinStrictBottleneckWindow(currentSec, b));
  if (hits.length === 0) return null;
  if (v.top) {
    const topHit = hits.find((b) => b.from === v.top!.from && b.to === v.top!.to && b.type === v.top!.type && b.step === v.top!.step);
    if (topHit) return topHit;
  }
  return pickReason(hits);
}

function positiveShortfall(cost: Readonly<Stock>, stock: Readonly<Stock>): { resource: Res; shortfall: number } | null {
  let best: { resource: Res; shortfall: number } | null = null;
  for (const resource of RES4) {
    const shortfall = Math.max(0, cost[resource] - stock[resource]);
    if (shortfall > EPS && (!best || shortfall > best.shortfall)) best = { resource, shortfall };
  }
  return best;
}

export function resolveSandboxWaitHint({
  v,
  activeStep,
  orderedSteps,
  currentSec,
  currentStock,
}: {
  readonly v: TimelineView;
  readonly activeStep: SandboxOrderedStepItem | null;
  readonly orderedSteps?: readonly SandboxOrderedStepItem[];
  readonly currentSec: number;
  readonly currentStock: Readonly<Stock>;
}): SandboxWaitHint | null {
  const hintFromStep = (step: SandboxOrderedStepItem): SandboxWaitHint | null => {
    for (const action of step.actions) {
      const queued = action.queuedAt <= currentSec + EPS;
      const unpaid = action.paidAt === null || action.paidAt > currentSec + EPS;
      if (!queued || !unpaid) continue;
      const shortage = positiveShortfall(action.cost, currentStock);
      if (!shortage) continue;
      const matching = v.bottlenecks.find(
        (b) =>
          b.type === 'resource_short' && b.step === step.stepIndex && b.resource === shortage.resource && withinStrictBottleneckWindow(currentSec, b),
      );
      const waitSec =
        action.paidAt !== null && action.paidAt > currentSec + EPS
          ? Math.max(0, action.paidAt - currentSec)
          : matching
            ? Math.max(0, matching.to - currentSec)
            : null;
      return {
        resource: shortage.resource,
        resourceZh: RES_ZH[shortage.resource],
        shortfall: shortage.shortfall,
        waitSec,
        stepIndex: step.stepIndex,
        stepNo: step.displayStepNo,
      };
    }
    return null;
  };

  if (activeStep) {
    const direct = hintFromStep(activeStep);
    if (direct) return direct;
  }

  const context = findStrictContextBottleneck(v, currentSec);
  if (!context || context.type !== 'resource_short' || !context.resource) return null;
  const step = activeStep && activeStep.stepIndex === context.step
    ? activeStep
    : orderedSteps?.find((item) => item.stepIndex === context.step) ?? null;
  if (step) {
    const stillUnpaid = step.actions.some((action) => {
      const queued = action.queuedAt <= currentSec + EPS;
      const unpaid = action.paidAt === null || action.paidAt > currentSec + EPS;
      return queued && unpaid && action.cost[context.resource!] > EPS;
    });
    if (!stillUnpaid) return null;
    const live = hintFromStep(step);
    if (live) return live;
  }
  if ((context.shortfall ?? 0) <= EPS) return null;
  return {
    resource: context.resource,
    resourceZh: RES_ZH[context.resource],
    shortfall: context.shortfall ?? 0,
    waitSec: Math.max(0, context.to - currentSec),
    stepIndex: context.step,
    stepNo: step?.displayStepNo ?? context.step + 1,
  };
}

export function formatSandboxWaitSeconds(sec: number | null): string | null {
  if (sec === null || !Number.isFinite(sec)) return null;
  if (sec < 1) return '不足 1 秒';
  return `${Math.max(1, Math.round(sec))} 秒`;
}
