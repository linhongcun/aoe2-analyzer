import { useEffect, useMemo, useState } from 'react';
import type { Core } from '../../../data';
import type { Res } from '../../../domain/buildSim';
import type { CustomBuildOverrides as Overrides, CustomPhase } from '../../../domain/customBuildPlanner';
import { Icon } from '../../../shared/ui/Icon';
import type { CustomBuildDraft } from './customBuildCodec';
import { resolveHeavyBuildDuration, resultUsesResource, type BaselineRecommendations, type PlannerContext } from './plannerAdapter';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';

const RES_ZH: Record<Res, string> = { food: '食', wood: '木', gold: '金', stone: '石' };
const PHASE_ZH: Record<CustomPhase, string> = { dark: '黑暗末期', feudal: '封建过渡', castle: '城堡落地' };
const RES4: Res[] = ['food', 'wood', 'gold', 'stone'];
type ScalarKey = 'feudalClickVils' | 'feudalAddedVils' | 'stoneStartVil' | 'goldStartVil' | 'heavyBuilders';

function SmallStepper({ label, value, min, max, rec, onChange }: { label: string; value: number; min: number; max: number; rec: number; onChange: (n: number) => void }) {
  return (
    <div className="cbo-override-item">
      <span className="cbo-label">{label}</span>
      <span className="cbo-stepper">
        <button type="button" aria-label={`${label}减少`} disabled={value <= min} onClick={() => onChange(value - 1)}>
          <Icon name="minus" />
        </button>
        <span className="num nw">{value}</span>
        <button type="button" aria-label={`${label}增加`} disabled={value >= max} onClick={() => onChange(value + 1)}>
          <Icon name="plus" />
        </button>
      </span>
      <small className="num nw">推荐 {rec}</small>
    </div>
  );
}
const splitSum = (x: Partial<Record<Res, number>> | undefined) => RES4.reduce((s, r) => s + (x?.[r] ?? 0), 0);
const cloneSplit = (x: Partial<Record<Res, number>> | undefined): Record<Res, number> => ({ food: x?.food ?? 0, wood: x?.wood ?? 0, gold: x?.gold ?? 0, stone: x?.stone ?? 0 });

/** 手动微调面板；用户硬锁值永远不被静默改写。 */
export function CustomBuildOverrides({
  draft,
  result,
  recommendations,
  ctx,
  core,
  updateOverrides,
  resetOverrides,
  markSplitInvalid,
}: {
  draft: CustomBuildDraft;
  result: CustomBuildPlanResult;
  recommendations: BaselineRecommendations;
  ctx: PlannerContext;
  core: Core;
  updateOverrides: (patch: Partial<Overrides>) => void;
  resetOverrides: () => void;
  markSplitInvalid: (phase: string, message: string | null) => void;
}) {
  const ov = draft.overrides;
  const changed = Object.values({
    fv: ov.feudalClickVils,
    fev: ov.feudalAddedVils,
    st: ov.stoneStartVil,
    gd: ov.goldStartVil,
    hb: ov.heavyBuilders,
  }).filter((x) => x !== undefined).length + Object.keys(ov.phaseSplits ?? {}).length;
  const baselineAt = result.milestones?.targetAgeReachedAt ?? null;
  const currentAt = result.milestones?.targetAgeReachedAt ?? null;
  const delta = baselineAt !== null && currentAt !== null ? baselineAt - currentAt : 0;
  const setScalar = (key: ScalarKey, value: number) => updateOverrides({ [key]: value });
  const fv = ov.feudalClickVils ?? recommendations.feudalClickVils;
  const fev = ov.feudalAddedVils ?? recommendations.feudalAddedVils;
  const stoneMax = Math.min(60, Math.max(fv, fv + fev, recommendations.stoneStartVil, ov.stoneStartVil ?? 0));
  const goldMax = Math.min(60, Math.max(fv, fv + fev, recommendations.goldStartVil, ov.goldStartVil ?? 0));
  const phases = (draft.targetAge === 2 ? ['dark', 'feudal'] : ['dark', 'feudal', 'castle']) as CustomPhase[];
  const initialSplits = useMemo(() => {
    const out: Record<CustomPhase, Record<Res, number>> = { dark: { food: 0, wood: 0, gold: 0, stone: 0 }, feudal: { food: 0, wood: 0, gold: 0, stone: 0 }, castle: { food: 0, wood: 0, gold: 0, stone: 0 } };
    for (const phase of phases) out[phase] = cloneSplit(ov.phaseSplits?.[phase] ?? recommendations.phaseSplits[phase]);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recommendations, draft.targetAge]);
  const [splitInputs, setSplitInputs] = useState(initialSplits);
  useEffect(() => setSplitInputs(initialSplits), [initialSplits]);
  const heavyRows = resolveHeavyBuildDuration(ctx, draft.buildings, ov.heavyBuilders ?? recommendations.heavyBuilders);

  const commitSplit = (phase: CustomPhase, res: Res, raw: string) => {
    const n = Math.max(0, Math.min(80, Number.parseInt(raw || '0', 10) || 0));
    const next = { ...splitInputs, [phase]: { ...splitInputs[phase], [res]: n } };
    setSplitInputs(next);
    const expected = splitSum(recommendations.phaseSplits[phase]);
    const actual = splitSum(next[phase]);
    if (actual !== expected) {
      markSplitInvalid(phase, `${PHASE_ZH[phase]}合计 ${actual} 人，与该阶段 ${expected} 名村民不一致，请调整后再重算。`);
      return;
    }
    markSplitInvalid(phase, null);
    updateOverrides({ phaseSplits: { ...(ov.phaseSplits ?? {}), [phase]: next[phase] } });
  };

  return (
    <section className="cbo-overrides" aria-labelledby="cbo-overrides-heading">
      <div className="cbo-section-head">
        <Icon name="filter" />
        <h3 id="cbo-overrides-heading" tabIndex={-1}>手动微调（改动即时重算）</h3>
        <span className="cbo-pill num nw">
          {changed ? `已微调 ${changed} 项${delta ? ` · ${delta > 0 ? '提前' : '延迟'} ${Math.abs(delta / 60).toFixed(1)} 分` : ''}` : '引擎推荐值'}
        </span>
        <button type="button" className="cbo-reset" disabled={!changed} onClick={resetOverrides}>
          <Icon name="rotate-ccw" /> 恢复引擎推荐值
        </button>
      </div>
      <div className="cbo-override-grid">
        <SmallStepper label="点封建村民" value={fv} min={14} max={40} rec={recommendations.feudalClickVils} onChange={(n) => setScalar('feudalClickVils', n)} />
        {draft.targetAge === 3 && <SmallStepper label="封建补民" value={fev} min={0} max={15} rec={recommendations.feudalAddedVils} onChange={(n) => setScalar('feudalAddedVils', n)} />}
        {resultUsesResource(result, 'stone') && (
          <SmallStepper label="采石切入" value={ov.stoneStartVil ?? recommendations.stoneStartVil} min={8} max={stoneMax} rec={recommendations.stoneStartVil} onChange={(n) => setScalar('stoneStartVil', n)} />
        )}
        {resultUsesResource(result, 'gold') && (
          <SmallStepper label="采金切入" value={ov.goldStartVil ?? recommendations.goldStartVil} min={8} max={goldMax} rec={recommendations.goldStartVil} onChange={(n) => setScalar('goldStartVil', n)} />
        )}
      </div>
      <details className="cbo-advanced">
        <summary>高级微调：重型施工人数与阶段分民（食/木/金/石守恒）</summary>
        <SmallStepper label="重型建筑施工人数" value={ov.heavyBuilders ?? recommendations.heavyBuilders} min={1} max={12} rec={recommendations.heavyBuilders} onChange={(n) => setScalar('heavyBuilders', n)} />
        {heavyRows.length > 0 && (
          <p className="note">
            {heavyRows.map((x) => `${core.buildingById[x.buildingId]?.zh ?? x.buildingId} 合建约 ${Math.round(x.seconds)} 秒，停采 ${Math.round(x.villagerSeconds)} 村民秒`).join('；')}
          </p>
        )}
        {phases.map((phase) => {
          const expected = splitSum(recommendations.phaseSplits[phase]);
          const actual = splitSum(splitInputs[phase]);
          const bad = actual !== expected;
          return (
            <div className={`cbo-split${bad ? ' is-bad' : ''}`} key={phase}>
              <span className="cbo-label">{PHASE_ZH[phase]}</span>
              {RES4.map((res) => (
                <label key={res} className="num nw">
                  {RES_ZH[res]}
                  <input
                    type="number"
                    min={0}
                    max={80}
                    value={splitInputs[phase][res]}
                    aria-invalid={bad}
                    aria-describedby={bad ? `cbo-split-err-${phase}` : undefined}
                    onChange={(e) => commitSplit(phase, res, e.target.value)}
                  />
                </label>
              ))}
              <span className="num nw">{actual} / {expected} 人</span>
              {bad && <p id={`cbo-split-err-${phase}`} className="cbo-inline-error">{`${PHASE_ZH[phase]}合计 ${actual} 人，与该阶段 ${expected} 名村民不一致，请调整后再重算。`}</p>}
            </div>
          );
        })}
      </details>
    </section>
  );
}
