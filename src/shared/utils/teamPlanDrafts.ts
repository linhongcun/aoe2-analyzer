import { decodeTeamPlan, encodeTeamPlan, type TeamPlan } from '../../domain/teamPlan';
import { isSubstantiveTeamPlan } from '../../domain/teamTransfer';
import { sessionSlot } from './sessionSlot';

const store = sessionSlot('aoe2-team-plan-draft-v1');
let resetToken = false;
export function markTeamPlanReset() {
  resetToken = true;
}
export function saveTeamPlanDraft(plan: TeamPlan | null) {
  if (!plan) return;
  if (isSubstantiveTeamPlan(plan)) store.write(JSON.stringify({ v: 1, search: encodeTeamPlan(plan), updatedAt: Date.now() }));
  else if (resetToken) store.write(null);
  resetToken = false;
}
export function readTeamPlanDraft(): { search: string } | null {
  const raw = store.read();
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw);
    if (
      obj?.v === 1 &&
      Number.isFinite(obj.updatedAt) &&
      typeof obj.search === 'string' &&
      obj.search &&
      !obj.search.startsWith('?') &&
      !obj.search.startsWith('#')
    ) {
      const plan = decodeTeamPlan(obj.search).plan;
      if (plan && isSubstantiveTeamPlan(plan)) return { search: obj.search };
    }
  } catch {
    /* discard just the corrupt slot */
  }
  store.write(null);
  return null;
}
