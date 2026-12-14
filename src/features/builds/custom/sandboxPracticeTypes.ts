import type { ReactNode } from 'react';
import type { SandboxPracticeStepRecord } from '../../../domain/sandboxPracticeContract';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';

export interface SandboxPracticeCommandContext {
  readonly sessionId: string;
  readonly revision: number;
  readonly targetStepIndex: number | null;
}

export function sameSandboxPracticeCommandContext(a: SandboxPracticeCommandContext | null, b: SandboxPracticeCommandContext | null): boolean {
  return Boolean(a && b && a.sessionId === b.sessionId && a.revision === b.revision && a.targetStepIndex === b.targetStepIndex);
}

export interface SandboxPracticeStepDecoration {
  readonly currentStepIndex: number | null;
  readonly recordByStepIndex: Readonly<Record<number, SandboxPracticeStepRecord>>;
  readonly renderAfterRow: (item: SandboxOrderedStepItem) => ReactNode;
  readonly recoveryStrip?: ReactNode;
}
