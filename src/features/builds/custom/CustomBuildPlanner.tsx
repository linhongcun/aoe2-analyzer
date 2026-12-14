import { useMemo, useState } from 'react';
import type { Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import { extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import { extractMapSiteDistances, getSandboxMapPhysicalModel, mapHasWater } from '../../../domain/buildMapEnv';
import { buildSnapshotDataLookup, type DatCivLike } from '../../../domain/sandboxSnapshotLookup';
import { Icon } from '../../../shared/ui/Icon';
import { toggleHarassmentPreset } from '../harassmentPresets';
import { createCustomBuildCatalog } from './customBuildCatalog';
import { CustomBuildForm } from './CustomBuildForm';
import { CustomBuildResult } from './CustomBuildResult';
import { SteadyStateCard } from './SteadyStateCard';
import { useCustomBuildPlanner } from './useCustomBuildPlanner';
import '../sandboxPrimitives.css';
import './customBuilds.css';
import './customBuildsAdvanced.css';
import './macroHorizon.css';

/** 单一自由推演工作区（全页至多 1 个 role="alert"，issue 2004 / issue 2014）。 */
export default function CustomBuildPlanner({ core, trees, datCivs }: { core: Core; trees: Trees; datCivs?: Readonly<Record<string, DatCivLike>> }) {
  const planner = useCustomBuildPlanner(core, trees);
  const { draft, bundle } = planner;
  const [hasInvalidHorizon, setHasInvalidHorizon] = useState(false);
  const [harassmentRevealSignal, setHarassmentRevealSignal] = useState(0);

  const snapshotLookup = useMemo(() => buildSnapshotDataLookup(core, datCivs), [core, datCivs]);
  const catalog = useMemo(
    () => createCustomBuildCatalog({ core, trees }, draft.civ, draft.targetAge, { hasWater: mapHasWater(draft.mapId) }),
    [core, trees, draft.civ, draft.targetAge, draft.mapId],
  );
  const ctx = useMemo(() => ({ core, trees }), [core, trees]);
  const mapModel = useMemo(() => getSandboxMapPhysicalModel(draft.mapId), [draft.mapId]);
  const siteDistances = useMemo(() => extractMapSiteDistances(mapModel, draft.tier), [mapModel, draft.tier]);
  const mapGoldDefaults = useMemo(() => extractMapGoldRelocateDefaults(mapModel, draft.tier), [mapModel, draft.tier]);

  const edit = () => {
    document.getElementById('cbo-form-top')?.scrollIntoView({ block: 'start' });
    document.getElementById('cbo-age-title')?.focus({ preventScroll: true });
  };

  const handleRevealHarassment = () => setHarassmentRevealSignal((v) => v + 1);
  const handleAddGoldRelocate = () => {
    setHarassmentRevealSignal((v) => v + 1);
    if (draft.harassmentEvents.some((ev) => ev.type === 'gold_relocate')) return;
    planner.updateDraft((d) => ({ ...d, harassmentEvents: toggleHarassmentPreset(d.harassmentEvents, 'gold-relocate-camp-1200') }), { autosolve: true });
  };

  const handleGenerate = () => {
    if (!hasInvalidHorizon && planner.preview.ok) planner.generate();
  };

  return (
    <div className="cbo" data-civ={draft.civ} data-sandbox-replay-state={planner.replayState}>
      {hasInvalidHorizon && !planner.solveError && (
        <div className="cbo-banner is-alert ds-row" role="alert" data-testid="cbo-horizon-alert">
          <Icon name="circle-alert" />
          <div>
            <strong>推演观察终点参数有误</strong>
            <p>观察终点须在 12–30 分钟内（帝王目标可至 35 分钟），修正后可生成与复制分享链接。</p>
          </div>
        </div>
      )}
      {planner.notices.length > 0 && (
        <div className="cbo-banner is-link ds-row" role="status" data-testid="cbo-decode-notices">
          <Icon name="info" />
          <span>分享链接已自动容错修正：{planner.notices.map((s) => s.replace(/[。；;]+$/u, '')).join('；')}。</span>
        </div>
      )}
      {planner.statusMessage && (
        <p className="cbo-status-line ds-tone-link" role="status">
          {planner.statusMessage}
        </p>
      )}
      {planner.solveError && (
        <div className="cbo-banner is-alert ds-row" role="alert" data-testid="cbo-solve-error">
          <Icon name="triangle-alert" />
          <div>
            <strong>推演求解失败</strong>
            <p>这次配置未能完成计算。你可以重试，或调整参数后重新生成。</p>
            <div className="cbo-banner-actions">
              <button type="button" onClick={planner.retrySolve}>
                重试
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="cbo-layout">
        <CustomBuildForm
          draft={draft}
          catalog={catalog}
          core={core}
          siteDistances={siteDistances}
          mapGoldDefaults={mapGoldDefaults}
          harassmentRevealSignal={harassmentRevealSignal}
          updateDraft={(fn, opts) => planner.updateDraft(fn, opts)}
          setTimelineSetting={planner.setTimelineSetting}
          onHorizonInvalidChange={setHasInvalidHorizon}
        />
        <SteadyStateCard
          draft={draft}
          preview={planner.preview}
          core={core}
          dirty={planner.isDirty}
          solving={planner.isSolving}
          hasInvalidHorizon={hasInvalidHorizon}
          hasResult={!!bundle}
          onGenerate={handleGenerate}
        />
      </div>
      {bundle && (
        <CustomBuildResult
          draft={bundle.draft}
          result={bundle.result}
          baseline={bundle.baseline}
          recommendations={bundle.recommendations}
          shareQuery={planner.shareQuery}
          core={core}
          ctx={ctx}
          snapshotLookup={snapshotLookup}
          hasInvalidHorizon={hasInvalidHorizon}
          suppressAlert={hasInvalidHorizon}
          isDirty={planner.isDirty}
          isSolving={planner.isSolving}
          previewOk={planner.preview.ok}
          onGenerate={handleGenerate}
          updateOverrides={planner.updateOverrides}
          resetOverrides={planner.resetOverrides}
          setStep={planner.setStep}
          onEdit={edit}
          onAddGoldRelocate={handleAddGoldRelocate}
          onRevealHarassment={handleRevealHarassment}
        />
      )}
    </div>
  );
}
