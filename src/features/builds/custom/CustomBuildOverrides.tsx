import { useState } from 'react';
import type { CustomBuildOverrides as Overrides, CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import { Icon } from '../../../shared/ui/Icon';
import { mmss } from '../timelineModel';
import type { CustomBuildDraft } from './customBuildCodec';
import { resultUsesResource, type BaselineRecommendations } from './plannerAdapter';

type ScalarKey = 'feudalClickVils' | 'feudalAddedVils' | 'castleAddedVils' | 'stoneStartVil' | 'goldStartVil';

function SmallStepper({
  label,
  value,
  min,
  max,
  rec,
  disabled = false,
  ariaDescribedBy,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  rec: number;
  disabled?: boolean;
  ariaDescribedBy?: string;
  onChange: (n: number) => void;
}) {
  return (
    <div className="cbo-override-item ds-inset">
      <span className="cbo-label ds-muted-xs">{label}</span>
      <span className="cbo-stepper ds-surface">
        <button type="button" aria-label={`${label}减少`} disabled={disabled || value <= min} aria-describedby={ariaDescribedBy} onClick={() => onChange(value - 1)}>
          <Icon name="minus" />
        </button>
        <span className="num nw">{value}</span>
        <button type="button" aria-label={`${label}增加`} disabled={disabled || value >= max} aria-describedby={ariaDescribedBy} onClick={() => onChange(value + 1)}>
          <Icon name="plus" />
        </button>
      </span>
      <small className="num nw">推荐 {rec}</small>
    </div>
  );
}

/** 默认折叠标量微调卡：仅留 5 项标量步进器与恢复引擎推荐值，移除重型施工人数与四维手填分民（issue 2004）。 */
export function CustomBuildOverrides({
  draft,
  result,
  baseline,
  recommendations,
  disabled = false,
  updateOverrides,
  resetOverrides,
}: {
  draft: CustomBuildDraft;
  result: CustomBuildPlanResult;
  baseline: CustomBuildPlanResult;
  recommendations: BaselineRecommendations;
  disabled?: boolean;
  updateOverrides: (patch: Partial<Overrides>, message?: string) => void;
  resetOverrides: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ov = draft.overrides;
  const changed = [ov.feudalClickVils, ov.feudalAddedVils, ov.castleAddedVils, ov.stoneStartVil, ov.goldStartVil].filter(
    (x) => x !== undefined,
  ).length;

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

  const pillLabel = changed
    ? `已微调 ${changed} 项${deltaSec ? ` · ${deltaSec > 0 ? '提前' : '延迟'} ${mmss(Math.abs(deltaSec))}` : ''}`
    : '引擎推荐值';

  return (
    <section className="sbx-fold cbo-overrides-fold" aria-label="微调参数">
      <button
        id="cbo-overrides-heading"
        type="button"
        className="sbx-fold-btn"
        data-testid="cbo-overrides-toggle"
        aria-expanded={open}
        aria-controls="cbo-overrides-body"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="sbx-fold-head">
          <Icon name="filter" />
          <span>微调参数</span>
        </span>
        <span className={`sbx-pill num nw${changed ? ' is-link' : ''}`}>{pillLabel}</span>
        <span className="sbx-fold-side">
          <span>{open ? '收起' : '展开微调'}</span>
          <Icon name="chevron-down" className="ic sbx-fold-chevron" />
        </span>
      </button>

      {open && (
        <div id="cbo-overrides-body" className="sbx-fold-body">
          <div className="cbo-overrides-bar ds-row-wrap-between">
            {disabled ? (
              <span id="cbo-overrides-stale-note" className="cbo-overrides-stale-note">
                上方条件已变更，请先重新生成方案后再微调参数或恢复推荐值。
              </span>
            ) : (
              <span className="note">改动即时重算，手动锁定的参数不会被引擎静默覆盖。</span>
            )}
            <button
              type="button"
              className="cbo-reset"
              disabled={disabled || !changed}
              aria-describedby={disabled ? 'cbo-overrides-stale-note' : undefined}
              onClick={resetOverrides}
            >
              <Icon name="rotate-ccw" /> 恢复引擎推荐值
            </button>
          </div>
          <div className="cbo-override-grid ds-grid-2-sm">
            <SmallStepper label="点封建村民" value={fv} min={14} max={40} rec={recommendations.feudalClickVils} disabled={disabled} ariaDescribedBy={disabled ? 'cbo-overrides-stale-note' : undefined} onChange={(n) => setScalar('feudalClickVils', n)} />
            {draft.targetAge >= 3 && (
              <SmallStepper label="封建补民" value={fev} min={0} max={15} rec={recommendations.feudalAddedVils} disabled={disabled} ariaDescribedBy={disabled ? 'cbo-overrides-stale-note' : undefined} onChange={(n) => setScalar('feudalAddedVils', n)} />
            )}
            {draft.targetAge === 4 && (
              <SmallStepper label="城堡补民" value={cav} min={0} max={15} rec={recommendations.castleAddedVils} disabled={disabled} ariaDescribedBy={disabled ? 'cbo-overrides-stale-note' : undefined} onChange={(n) => setScalar('castleAddedVils', n)} />
            )}
            {showStone && (
              <SmallStepper label="采石切入" value={ov.stoneStartVil ?? recStone} min={8} max={stoneMax} rec={recStone} disabled={disabled} ariaDescribedBy={disabled ? 'cbo-overrides-stale-note' : undefined} onChange={(n) => setScalar('stoneStartVil', n)} />
            )}
            {showGold && (
              <SmallStepper label="采金切入" value={ov.goldStartVil ?? recGold} min={8} max={goldMax} rec={recGold} disabled={disabled} ariaDescribedBy={disabled ? 'cbo-overrides-stale-note' : undefined} onChange={(n) => setScalar('goldStartVil', n)} />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
