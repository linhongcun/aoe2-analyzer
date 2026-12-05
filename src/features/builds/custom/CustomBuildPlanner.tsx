import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { createCustomBuildCatalog, type CustomBuildPreset } from './customBuildCatalog';
import { CustomBuildForm } from './CustomBuildForm';
import { CustomBuildPresets } from './CustomBuildPresets';
import { CustomBuildResult } from './CustomBuildResult';
import { SteadyStateCard } from './SteadyStateCard';
import { useCustomBuildPlanner } from './useCustomBuildPlanner';
import './customBuilds.css';

/** 自定义目标规划器主装配。 */
export default function CustomBuildPlanner({ core, trees }: { core: Core; trees: Trees }) {
  const planner = useCustomBuildPlanner(core, trees);
  const { draft, bundle } = planner;
  const catalog = useMemo(() => createCustomBuildCatalog({ core, trees }, draft.civ, draft.targetAge), [core, trees, draft.civ, draft.targetAge]);
  const ctx = useMemo(() => ({ core, trees }), [core, trees]);
  const applyPreset = (preset: CustomBuildPreset) => {
    const nextCiv = preset.civ ?? draft.civ;
    planner.applyPreset(preset, civByEn(nextCiv)?.zh ?? '通用文明');
  };
  const edit = () => {
    document.getElementById('bo-tab-custom')?.scrollIntoView({ block: 'start' });
    document.getElementById('bo-tab-custom')?.focus({ preventScroll: true });
  };
  return (
    <div className="cbo" data-civ={draft.civ}>
      {planner.notices.length > 0 && (
        <div className="cbo-banner is-link" role="status">
          <Icon name="info" />
          <span>分享链接已自动容错修正：{planner.notices.join('；')}</span>
        </div>
      )}
      {planner.statusMessage && (
        <p className="cbo-status-line" role="status">
          {planner.statusMessage}
        </p>
      )}
      <CustomBuildPresets disabled={planner.isSolving} onApply={applyPreset} />
      <div className="cbo-layout">
        <CustomBuildForm
          draft={draft}
          catalog={catalog}
          core={core}
          updateDraft={(fn) => planner.updateDraft(fn)}
          setTimelineSetting={planner.setTimelineSetting}
        />
        <SteadyStateCard
          draft={draft}
          preview={planner.preview}
          core={core}
          dirty={planner.isDirty}
          solving={planner.isSolving}
          hasResult={!!bundle}
          onGenerate={planner.generate}
        />
      </div>
      {bundle && (
        <CustomBuildResult
          draft={draft}
          result={bundle.result}
          recommendations={bundle.recommendations}
          shareQuery={planner.shareQuery}
          core={core}
          ctx={ctx}
          hasInvalidSplitInput={planner.hasInvalidSplitInput}
          updateOverrides={planner.updateOverrides}
          resetOverrides={planner.resetOverrides}
          markSplitInvalid={planner.markSplitInvalid}
          setStep={planner.setStep}
          onEdit={edit}
        />
      )}
    </div>
  );
}
