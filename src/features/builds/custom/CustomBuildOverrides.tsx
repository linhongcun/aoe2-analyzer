import { useMemo, useState } from 'react';
import type { Core } from '../../../data';
import type { Res } from '../../../domain/buildSim';
import type { CustomBuildOverrides as Overrides, CustomBuildPlanResult, CustomPhase } from '../../../domain/customBuildPlanner';
import { Icon } from '../../../shared/ui/Icon';
import { mmss } from '../timelineModel';
import type { CustomBuildDraft } from './customBuildCodec';
import {
  recommendationsFromResult,
  resolveHeavyBuildDuration,
  resultUsesResource,
  type BaselineRecommendations,
  type PlannerContext,
} from './plannerAdapter';

const RES_ZH: Record<Res, string> = { food: '食', wood: '木', gold: '金', stone: '石' };
const PHASE_ZH: Record<CustomPhase, string> = { dark: '黑暗末期', feudal: '封建过渡', castle: '城堡落地', imperial: '帝王落地' };
const RES4: Res[] = ['food', 'wood', 'gold', 'stone'];
type ScalarKey = 'feudalClickVils' | 'feudalAddedVils' | 'castleAddedVils' | 'stoneStartVil' | 'goldStartVil' | 'heavyBuilders';

function SmallStepper({
  label,
  value,
  min,
  max,
  rec,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  rec: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="cbo-override-item ds-inset">
      <span className="cbo-label ds-muted-xs">{label}</span>
      <span className="cbo-stepper ds-surface">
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
const cloneSplit = (x: Partial<Record<Res, number>> | undefined): Record<Res, number> => ({
  food: x?.food ?? 0,
  wood: x?.wood ?? 0,
  gold: x?.gold ?? 0,
  stone: x?.stone ?? 0,
});

/** 手动微调面板；用户硬锁值永远不被静默改写。 */
export function CustomBuildOverrides({
  draft,
  result,
  baseline,
  recommendations,
  ctx,
  core,
  updateOverrides,
  resetOverrides,
  markSplitInvalid,
}: {
  draft: CustomBuildDraft;
  result: CustomBuildPlanResult;
  baseline: CustomBuildPlanResult;
  recommendations: BaselineRecommendations;
  ctx: PlannerContext;
  core: Core;
  updateOverrides: (patch: Partial<Overrides>, message?: string) => void;
  resetOverrides: () => void;
  markSplitInvalid: (phase: string, message: string | null) => void;
}) {
  const ov = draft.overrides;
  const changed =
    Object.values({
      fv: ov.feudalClickVils,
      fev: ov.feudalAddedVils,
      cav: ov.castleAddedVils,
      st: ov.stoneStartVil,
      gd: ov.goldStartVil,
      hb: ov.heavyBuilders,
    }).filter((x) => x !== undefined).length + Object.keys(ov.phaseSplits ?? {}).length;

  const baselineAt = baseline.milestones?.targetAgeReachedAt ?? null;
  const currentAt = result.milestones?.targetAgeReachedAt ?? null;
  const deltaSec = baselineAt !== null && currentAt !== null ? Math.round(baselineAt - currentAt) : 0;

  const fv = ov.feudalClickVils ?? recommendations.feudalClickVils;
  const fev = draft.targetAge >= 3 ? (ov.feudalAddedVils ?? recommendations.feudalAddedVils) : 0;
  const cav = draft.targetAge === 4 ? (ov.castleAddedVils ?? recommendations.castleAddedVils) : 0;
  const recStone = recommendations.stoneStartVil < 60 ? recommendations.stoneStartVil : fv;
  const recGold = recommendations.goldStartVil < 60 ? recommendations.goldStartVil : fv;
  const baseMiningMax = draft.targetAge >= 3 ? Math.min(60, fv + fev) : fv;
  const stoneMax = Math.min(60, Math.max(baseMiningMax, recStone, ov.stoneStartVil ?? 0));
  const goldMax = Math.min(60, Math.max(baseMiningMax, recGold, ov.goldStartVil ?? 0));
  const showStone = resultUsesResource(result, 'stone', baseline) || ov.stoneStartVil !== undefined;
  const showGold = resultUsesResource(result, 'gold', baseline) || ov.goldStartVil !== undefined;

  const setScalar = (key: ScalarKey, value: number) => {
    const patch: Partial<Overrides> = { [key]: value };
    const notices: string[] = [];
    if (key === 'feudalClickVils' || key === 'feudalAddedVils') {
      const nextFv = key === 'feudalClickVils' ? value : fv;
      const nextFev = draft.targetAge >= 3 ? (key === 'feudalAddedVils' ? value : fev) : 0;
      const nextCap = draft.targetAge >= 3 ? Math.min(60, nextFv + nextFev) : nextFv;
      if (ov.stoneStartVil !== undefined && ov.stoneStartVil > nextCap) {
        patch.stoneStartVil = Math.max(8, nextCap);
        notices.push(`采石切入已随上限下夹为第 ${patch.stoneStartVil} 民。`);
      }
      if (ov.goldStartVil !== undefined && ov.goldStartVil > nextCap) {
        patch.goldStartVil = Math.max(8, nextCap);
        notices.push(`采金切入已随上限下夹为第 ${patch.goldStartVil} 民。`);
      }
    }
    updateOverrides(patch, notices.length ? notices.join(' ') : undefined);
  };

  const phases = useMemo(
    () => (draft.targetAge === 2 ? ['dark', 'feudal'] : draft.targetAge === 3 ? ['dark', 'feudal', 'castle'] : ['dark', 'feudal', 'castle', 'imperial']) as CustomPhase[],
    [draft.targetAge],
  );
  const activeSplits = useMemo(() => {
    const fromCurrent = result.order ? recommendationsFromResult(result).phaseSplits : {};
    const out: Record<CustomPhase, Record<Res, number>> = {
      dark: { food: 0, wood: 0, gold: 0, stone: 0 },
      feudal: { food: 0, wood: 0, gold: 0, stone: 0 },
      castle: { food: 0, wood: 0, gold: 0, stone: 0 },
      imperial: { food: 0, wood: 0, gold: 0, stone: 0 },
    };
    for (const phase of phases) out[phase] = cloneSplit(fromCurrent[phase] ?? recommendations.phaseSplits[phase]);
    return out;
  }, [result, recommendations, phases]);

  const initialSplits = useMemo(() => {
    const out: Record<CustomPhase, Record<Res, number>> = {
      dark: { food: 0, wood: 0, gold: 0, stone: 0 },
      feudal: { food: 0, wood: 0, gold: 0, stone: 0 },
      castle: { food: 0, wood: 0, gold: 0, stone: 0 },
      imperial: { food: 0, wood: 0, gold: 0, stone: 0 },
    };
    for (const phase of phases) out[phase] = cloneSplit(ov.phaseSplits?.[phase] ?? activeSplits[phase]);
    return out;
  }, [ov.phaseSplits, activeSplits, phases]);

  const splitKey = useMemo(() => JSON.stringify(initialSplits), [initialSplits]);
  const [splitState, setSplitState] = useState<{
    key: string;
    resultRef: CustomBuildPlanResult;
    values: Record<CustomPhase, Record<Res, number>>;
  }>(() => ({
    key: splitKey,
    resultRef: result,
    values: initialSplits,
  }));
  const splitInputs = splitState.key === splitKey && splitState.resultRef === result ? splitState.values : initialSplits;
  const heavyRows = resolveHeavyBuildDuration(ctx, draft.buildings, ov.heavyBuilders ?? recommendations.heavyBuilders);

  const commitSplit = (phase: CustomPhase, res: Res, raw: string) => {
    const n = Math.max(0, Math.min(80, Number.parseInt(raw || '0', 10) || 0));
    const next = { ...splitInputs, [phase]: { ...splitInputs[phase], [res]: n } };
    setSplitState({ key: splitKey, resultRef: result, values: next });
    const expected = splitSum(activeSplits[phase]);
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
      <div className="cbo-section-head ds-row-wrap">
        <Icon name="filter" />
        <h3 id="cbo-overrides-heading" tabIndex={-1}>
          手动微调（改动即时重算）
        </h3>
        <span className="cbo-pill num nw">
          {changed
            ? `已微调 ${changed} 项${deltaSec ? ` · ${deltaSec > 0 ? '提前' : '延迟'} ${mmss(Math.abs(deltaSec))}` : ''}`
            : '引擎推荐值'}
        </span>
        <button type="button" className="cbo-reset" disabled={!changed} onClick={resetOverrides}>
          <Icon name="rotate-ccw" /> 恢复引擎推荐值
        </button>
      </div>
      <div className="cbo-override-grid ds-grid-2-sm">
        <SmallStepper label="点封建村民" value={fv} min={14} max={40} rec={recommendations.feudalClickVils} onChange={(n) => setScalar('feudalClickVils', n)} />
        {draft.targetAge >= 3 && (
          <SmallStepper label="封建补民" value={fev} min={0} max={15} rec={recommendations.feudalAddedVils} onChange={(n) => setScalar('feudalAddedVils', n)} />
        )}
        {draft.targetAge === 4 && (
          <SmallStepper label="城堡补民" value={cav} min={0} max={15} rec={recommendations.castleAddedVils} onChange={(n) => setScalar('castleAddedVils', n)} />
        )}
        {showStone && (
          <SmallStepper label="采石切入" value={ov.stoneStartVil ?? recStone} min={8} max={stoneMax} rec={recStone} onChange={(n) => setScalar('stoneStartVil', n)} />
        )}
        {showGold && (
          <SmallStepper label="采金切入" value={ov.goldStartVil ?? recGold} min={8} max={goldMax} rec={recGold} onChange={(n) => setScalar('goldStartVil', n)} />
        )}
      </div>
      <details className="cbo-advanced">
        <summary>高级微调：重型施工人数与阶段分民（食/木/金/石守恒）</summary>
        <SmallStepper
          label="重型建筑施工人数"
          value={ov.heavyBuilders ?? recommendations.heavyBuilders}
          min={1}
          max={12}
          rec={recommendations.heavyBuilders}
          onChange={(n) => setScalar('heavyBuilders', n)}
        />
        {heavyRows.length > 0 && (
          <p className="note">
            {heavyRows
              .map((x) => `${core.buildingById[x.buildingId]?.zh ?? x.buildingId} 合建约 ${Math.round(x.seconds)} 秒，停采 ${Math.round(x.villagerSeconds)} 村民秒`)
              .join('；')}
          </p>
        )}
        {phases.map((phase) => {
          const expected = splitSum(activeSplits[phase]);
          const actual = splitSum(splitInputs[phase]);
          const bad = actual !== expected;
          return (
            <div className={`cbo-split${bad ? ' is-bad' : ''}`} key={phase}>
              <span className="cbo-label ds-muted-xs">{PHASE_ZH[phase]}</span>
              {RES4.map((res) => (
                <label key={res} className="num nw">
                  <span className="cbo-sr-only">{PHASE_ZH[phase]}</span>
                  {RES_ZH[res]}
                  <input
                    type="number"
                    min={0}
                    max={80}
                    value={splitInputs[phase][res]}
                    aria-invalid={bad ? true : undefined}
                    aria-describedby={bad ? `cbo-split-err-${phase}` : undefined}
                    onChange={(e) => commitSplit(phase, res, e.target.value)}
                  />
                </label>
              ))}
              <span className="num nw">
                {actual} / {expected} 人
              </span>
              {bad && (
                <p id={`cbo-split-err-${phase}`} className="cbo-inline-error">
                  {`${PHASE_ZH[phase]}合计 ${actual} 人，与该阶段 ${expected} 名村民不一致，请调整后再重算。`}
                </p>
              )}
            </div>
          );
        })}
      </details>
    </section>
  );
}
