import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import { extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import { extractMapSiteDistances, getSandboxMapPhysicalModel, mapHasWater } from '../../../domain/buildMapEnv';
import { buildSnapshotDataLookup, type DatCivLike } from '../../../domain/sandboxSnapshotLookup';
import { Icon } from '../../../shared/ui/Icon';
import { toggleHarassmentPreset } from '../harassmentPresets';
import '../sandboxPrimitives.css';
import './customBuilds.css';
import './customBuildsAdvanced.css';
import './macroHorizon.css';
import './sandboxConfigLayout.css';
import './sandboxGoalSummary.css';
import { createCustomBuildCatalog } from './customBuildCatalog';
import { CustomBuildForm } from './CustomBuildForm';
import { CustomBuildResult } from './CustomBuildResult';
import { SandboxMobileSetupBar } from './SandboxMobileSetupBar';
import { SandboxSummarySheet } from './SandboxSummarySheet';
import { SteadyStateCard } from './SteadyStateCard';
import { sandboxContextLabel } from './sandboxStartState';
import { useCustomBuildPlanner } from './useCustomBuildPlanner';

/** 自由推演规划器编排：初始/目标配置、起点到目标摘要与结果恢复；全页至多 1 个 role=alert。 */
export default function CustomBuildPlanner({
  core,
  trees,
  datCivs,
  environment,
}: {
  core: Core;
  trees: Trees;
  datCivs?: Readonly<Record<string, DatCivLike>>;
  environment?: ReactNode;
}) {
  const planner = useCustomBuildPlanner(core, trees);
  const { draft, bundle } = planner;
  const [hasInvalidHorizon, setHasInvalidHorizon] = useState(false);
  const [harassmentRevealSignal, setHarassmentRevealSignal] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);

  useEffect(() => {
    const editable = () => document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, select');
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && event.target.matches('input, textarea, select')) setInputFocused(true);
    };
    const onFocusOut = () => requestAnimationFrame(() => setInputFocused(editable()));
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  useEffect(() => {
    if (!inputFocused || !window.visualViewport) return;
    const keepFocusedControlVisible = () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.scrollIntoView({ block: 'center' });
    };
    window.visualViewport.addEventListener('resize', keepFocusedControlVisible);
    return () => {
      window.visualViewport?.removeEventListener('resize', keepFocusedControlVisible);
    };
  }, [inputFocused]);

  useEffect(() => {
    if (!planner.solveError) return;
    const frame = requestAnimationFrame(() => document.getElementById('cbo-solve-error-edit')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [planner.solveError]);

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
  const fixInvalid = () => {
    if (hasInvalidHorizon) {
      document.getElementById('cbo-horizon-input')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      document.getElementById('cbo-horizon-input')?.focus({ preventScroll: true });
    } else edit();
  };
  const handleRevealHarassment = () => setHarassmentRevealSignal((v) => v + 1);
  const handleAddGoldRelocate = () => {
    setHarassmentRevealSignal((v) => v + 1);
    if (draft.harassmentEvents.some((ev) => ev.type === 'gold_relocate')) return;
    planner.updateDraft(
      (d) => ({ ...d, harassmentEvents: toggleHarassmentPreset(d.harassmentEvents, 'gold-relocate-camp-1200') }),
      { autosolve: true },
    );
  };
  const handleGenerate = () => {
    if (hasInvalidHorizon || !planner.preview.ok) {
      fixInvalid();
      return;
    }
    planner.generate();
  };
  const invalid = hasInvalidHorizon || !planner.preview.ok;
  const totalVillagers = planner.preview.ok ? planner.preview.steady.requiredTotalVillagers : null;
  const showSetupBar = !bundle;
  const invalidText = hasInvalidHorizon ? '观察终点有误' : !planner.preview.ok ? '待修正' : null;

  return (
    <div className={`cbo ds-grid${summaryOpen ? ' is-summary-open' : ''}${inputFocused ? ' is-input-focused' : ''}`} data-civ={draft.civ} data-sandbox-replay-state={planner.replayState}>
      {hasInvalidHorizon && (
        <div className="cbo-banner is-alert ds-row" role="alert" data-testid="cbo-horizon-alert">
          <Icon name="circle-alert" />
          <div>
            <strong>观察终点有误</strong>
            <p>请填写 12–30 分钟，帝王时代可至 35 分钟。仅可分享与当前配置一致的可行方案。</p>
          </div>
        </div>
      )}
      {planner.notices.length > 0 && (
        <div className="cbo-banner is-link ds-row" role="status" data-testid="cbo-decode-notices">
          <Icon name="info" />
          <span>分享链接已自动容错修正：{planner.notices.map((s) => s.replace(/[。；;]+$/u, '')).join('；')}。</span>
        </div>
      )}
      {planner.solveError && (
        <div className="cbo-banner is-alert ds-row" role={hasInvalidHorizon ? 'status' : 'alert'} data-testid="cbo-solve-error">
          <Icon name="triangle-alert" />
          <div>
            <strong>方案生成失败</strong>
            <p className="note">{planner.solveError}</p>
            <div className="cbo-banner-actions ds-row-wrap">
              <button type="button" id="cbo-solve-error-edit" onClick={edit}>返回修改</button>
              <button type="button" onClick={handleGenerate} disabled={invalid || planner.isSolving}>重试生成</button>
            </div>
          </div>
        </div>
      )}
      {planner.statusMessage && (
        <p className="cbo-status-line ds-tone-link" role="status">
          {planner.statusMessage}
        </p>
      )}
      <div className="cbo-layout">
        <div className="cbo-main ds-grid">
          <CustomBuildForm
            draft={draft}
            catalog={catalog}
            core={core}
            trees={trees}
            preview={planner.preview}
            environment={environment}
            onOpenSummary={() => setSummaryOpen(true)}
            siteDistances={siteDistances}
            mapGoldDefaults={mapGoldDefaults}
            harassmentRevealSignal={harassmentRevealSignal}
            updateDraft={(fn, opts) => planner.updateDraft(fn, opts)}
            setTimelineSetting={planner.setTimelineSetting}
            onHorizonInvalidChange={setHasInvalidHorizon}
          />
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
              solverError={Boolean(planner.solveError)}
              previewOk={planner.preview.ok}
              onGenerate={handleGenerate}
              updateOverrides={planner.updateOverrides}
              resetOverrides={planner.resetOverrides}
              setStep={planner.setStep}
              onEdit={edit}
              summaryTotalVillagers={totalVillagers}
              summaryTargetAge={draft.targetAge}
              onOpenSummary={() => setSummaryOpen(true)}
              onAddGoldRelocate={handleAddGoldRelocate}
              onRevealHarassment={handleRevealHarassment}
            />
          )}
        </div>
        <SteadyStateCard
          draft={draft}
          preview={planner.preview}
          core={core}
          trees={trees}
          dirty={planner.isDirty}
          solving={planner.isSolving}
          hasInvalidHorizon={hasInvalidHorizon}
          onGenerate={handleGenerate}
          hasResult={!!bundle}
          result={bundle?.result ?? null}
          solveFailed={Boolean(planner.solveError)}
        />
      </div>
      {showSetupBar && (
        <SandboxMobileSetupBar
          draft={draft}
          totalVillagers={totalVillagers}
          solving={planner.isSolving}
          invalid={invalid}
          invalidText={invalidText}
          solveFailed={Boolean(planner.solveError)}
          onOpenSummary={() => setSummaryOpen(true)}
          onGenerate={handleGenerate}
          onFix={fixInvalid}
        />
      )}
      <SandboxSummarySheet open={summaryOpen} onClose={() => setSummaryOpen(false)} contextLabel={sandboxContextLabel(draft)}>
        <SteadyStateCard
          draft={draft}
          preview={planner.preview}
          core={core}
          trees={trees}
          dirty={planner.isDirty}
          solving={planner.isSolving}
          hasInvalidHorizon={hasInvalidHorizon}
          onGenerate={() => {
            setSummaryOpen(false);
            handleGenerate();
          }}
          hasResult={!!bundle}
          result={bundle?.result ?? null}
          solveFailed={Boolean(planner.solveError)}
          inSheet
        />
      </SandboxSummarySheet>
    </div>
  );
}
