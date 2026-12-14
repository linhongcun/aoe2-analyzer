import type {
  SandboxPracticeCommand,
  SandboxPracticeCommandInput,
  SandboxPracticeCommandMeta,
  SandboxPracticeStore,
} from '../../src/domain/sandboxPracticeContract';
import { evaluatePracticeEligibility } from '../../src/domain/sandboxPracticeEngine';
import { createSandboxPracticeStore } from '../../src/domain/sandboxPracticeStore';
import type { SandboxOrderedStepItem, SandboxPlanIdentity } from '../../src/domain/sandboxTimelineContract';

let commandSeq = 0;

const villagers = { food: 0, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 };
const stock = { food: 0, wood: 0, gold: 0, stone: 0 };

export function plan(generation = 1): SandboxPlanIdentity {
  return {
    resultGeneration: generation,
    configKey: `cfg-${generation}`,
    hasOverrides: false,
    isFeasible: true,
    isStale: false,
    effectiveEndSec: 100,
    effectiveEndTenth: 1000,
  };
}

export function step(
  stepIndex: number,
  startAtTenth: number,
  options?: { readonly confirmable?: boolean; readonly precision?: 'exact_0_1s' | 'approx' },
): SandboxOrderedStepItem {
  return {
    resultGeneration: 1,
    stepIndex,
    displayStepNo: stepIndex + 1,
    startAtSec: startAtTenth / 10,
    startAtTenth,
    timePrecision: options?.precision ?? 'exact_0_1s',
    startAge: 1,
    sameTickGroupKey: `t${startAtTenth}`,
    sameTickPos: 1,
    sameTickTotal: 1,
    isKeyNode: false,
    isConfirmable: options?.confirmable ?? true,
    noteZh: `步骤 ${stepIndex + 1}`,
    stepVillagers: villagers,
    deltaFromPrevStep: null,
    preStock: stock,
    actions: [],
    subEvents: [],
    cashflowEvents: [],
  };
}

export function makeSteps(count: number, options?: { readonly confirmable?: boolean; readonly precision?: 'exact_0_1s' | 'approx' }): SandboxOrderedStepItem[] {
  return Array.from({ length: count }, (_, i) => step(i, i * 10, options));
}

export function meta(store: SandboxPracticeStore, overrides?: Partial<SandboxPracticeCommandMeta>): SandboxPracticeCommandMeta {
  const state = store.getState();
  commandSeq += 1;
  return {
    sourceId: 'main',
    clientKind: 'main',
    connectionEpoch: 0,
    commandId: `cmd-${commandSeq}`,
    expectedResultGeneration: state.plan?.resultGeneration ?? -1,
    expectedSessionId: state.sessionId,
    expectedRevision: state.revision,
    ...overrides,
  };
}

export function remoteMeta(store: SandboxPracticeStore, clientId: string, epoch: number, commandId?: string): SandboxPracticeCommandMeta {
  commandSeq += 1;
  return meta(store, { sourceId: clientId, clientKind: 'remote_window', connectionEpoch: epoch, commandId: commandId ?? `cmd-${commandSeq}` });
}

export function setup(stepCount = 3) {
  let now = 1000;
  const store = createSandboxPracticeStore({ clock: { now: () => now }, hostInstanceId: 'host-test' });
  const p = plan();
  const steps = makeSteps(stepCount);
  store.syncPlan(p, steps, evaluatePracticeEligibility(p, steps));
  return {
    store,
    steps,
    plan: p,
    get now() {
      return now;
    },
    setNow(value: number) {
      now = value;
    },
    advance(ms: number) {
      now += ms;
    },
  };
}

export function send(store: SandboxPracticeStore, command: SandboxPracticeCommandInput, metaOverrides?: Partial<SandboxPracticeCommandMeta>) {
  return store.dispatch({ ...command, meta: meta(store, metaOverrides) } as SandboxPracticeCommand);
}
