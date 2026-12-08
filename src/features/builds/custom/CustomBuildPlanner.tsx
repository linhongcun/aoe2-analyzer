import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import { extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import { extractMapSiteDistances, getSandboxMapPhysicalModel, mapHasWater } from '../../../domain/buildMapEnv';
import { buildSnapshotDataLookup, type DatCivLike } from '../../../domain/sandboxSnapshotLookup';
import { Icon } from '../../../shared/ui/Icon';
import { toggleHarassmentPreset } from '../harassmentPresets';
import { createCustomBuildCatalog, type CustomBuildPreset } from './customBuildCatalog';
import { cloneCustomBuildDraft, encodeCustomBuildQuery, type CustomBuildDraft } from './customBuildCodec';
import { CustomBuildForm } from './CustomBuildForm';
import { CustomBuildPresets } from './CustomBuildPresets';
import { CustomBuildResult } from './CustomBuildResult';
import { encodeSandboxAbQuery } from './sandboxAbCodec';
import { buildAbQueryFromCustomDraft, buildCustomEditQueryFromDraft, SandboxAbWorkbench } from './SandboxAbWorkbench';
import type { SavedCustomBuild } from './savedBuildsStore';
import { SteadyStateCard } from './SteadyStateCard';
import { useCustomBuildPlanner } from './useCustomBuildPlanner';
import '../sandboxPrimitives.css';
import './customBuilds.css';
import './customBuildsAdvanced.css';
import './macroHorizon.css';

/** 自由推演与方案对比统一工作区（跨 Tab 保活，全页唯一 role="alert"，issue 2004）。 */
export default function CustomBuildPlanner({
  core,
  trees,
  datCivs,
  activeMode = 'custom',
  onSwitchToCustom,
  onSavedCountChange,
}: {
  core: Core;
  trees: Trees;
  datCivs?: Readonly<Record<string, DatCivLike>>;
  activeMode?: 'custom' | 'ab';
  onSwitchToCustom?: () => void;
  onSavedCountChange?: (n: number) => void;
}) {
  const [, setSp] = useSearchParams();
  const planner = useCustomBuildPlanner(core, trees, activeMode);
  const { draft, bundle } = planner;
  const [hasInvalidHorizon, setHasInvalidHorizon] = useState(false);
  const [prevMode, setPrevMode] = useState(activeMode);
  if (activeMode !== prevMode) {
    setPrevMode(activeMode);
    if (hasInvalidHorizon) setHasInvalidHorizon(false);
  }
  const [horizonResetKey, setHorizonResetKey] = useState(0);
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
  const currentResultForCompare = useMemo(
    () => (bundle && encodeCustomBuildQuery(bundle.draft) === encodeCustomBuildQuery(draft) ? bundle.result : null),
    [bundle, draft],
  );

  const edit = () => {
    document.getElementById('bo-tab-custom')?.scrollIntoView({ block: 'start' });
    document.getElementById('bo-tab-custom')?.focus({ preventScroll: true });
  };

  const handleApplyPreset = (preset: CustomBuildPreset) => {
    setHasInvalidHorizon(false);
    setHorizonResetKey((k) => k + 1);
    planner.applyPreset(preset);
  };

  const handleLoadSaved = (saved: SavedCustomBuild) => {
    setHasInvalidHorizon(false);
    setHorizonResetKey((k) => k + 1);
    onSwitchToCustom?.();
    planner.loadSavedBuild(saved);
  };

  const handleLockToAb = () => {
    const query = buildAbQueryFromCustomDraft(draft, planner.preservedFuture, planner.unknown);
    setSp(query, { replace: false });
  };

  const handleCompareBaseline = () => {
    const cleanB = { ...cloneCustomBuildDraft(draft), step: null };
    const cleanA = { ...cloneCustomBuildDraft(draft), step: null, harassmentEvents: [] };
    const query = encodeSandboxAbQuery({
      sideA: { kind: 'custom', draft: cleanA },
      sideB: { kind: 'custom', draft: cleanB },
      lastChangedKey: 'harassment',
      preservedFutureParams: planner.preservedFuture,
      unknownParams: planner.unknown,
    });
    setSp(query, { replace: false });
  };

  const handleDeepEditDraft = (targetDraft: CustomBuildDraft) => {
    const query = buildCustomEditQueryFromDraft(targetDraft, planner.preservedFuture, planner.unknown);
    setSp(query, { replace: false });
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

  if (activeMode === 'ab') {
    return (
      <div className="cbo" data-civ={draft.civ}>
        <SandboxAbWorkbench
          ctx={ctx}
          snapshotLookup={snapshotLookup}
          currentDraft={draft}
          hasCurrentResult={!!currentResultForCompare}
          onSavedCountChange={onSavedCountChange}
          onLoadSaved={handleLoadSaved}
          onDeepEditDraft={handleDeepEditDraft}
        />
      </div>
    );
  }

  return (
    <div className="cbo" data-civ={draft.civ}>
      {hasInvalidHorizon && (
        <div className="cbo-banner is-alert ds-row" role="alert" data-testid="cbo-horizon-alert">
          <Icon name="circle-alert" />
          <div>
            <strong>推演观察终点参数有误</strong>
            <p>观察终点须在 12–30 分钟内（帝王目标可至 35 分钟），修正后可生成与复制分享链接。</p>
          </div>
        </div>
      )}
      {planner.recalcNotice && (
        <div className="cbo-banner is-link ds-row" role="status">
          <Icon name="info" />
          <span>
            <strong>已按当前版本重新计算较早收藏</strong> — 「{planner.recalcNotice.name}」保存于较早版本，已按当前数据（
            <span className="num nw">{planner.recalcNotice.patch}</span>）与模拟模型（
            <span className="num nw">{planner.recalcNotice.modelVersion}</span>）实时重算。
          </span>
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
      <CustomBuildPresets disabled={planner.isSolving} onApply={handleApplyPreset} />
      <div className="cbo-layout">
        <CustomBuildForm
          draft={draft}
          catalog={catalog}
          core={core}
          siteDistances={siteDistances}
          mapGoldDefaults={mapGoldDefaults}
          harassmentRevealSignal={harassmentRevealSignal}
          horizonResetKey={horizonResetKey}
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
          hasResult={!!bundle}
          onGenerate={() => {
            if (!hasInvalidHorizon) planner.generate();
          }}
        />
      </div>
      {bundle && (
        <CustomBuildResult
          draft={draft}
          result={bundle.result}
          baseline={bundle.baseline}
          recommendations={bundle.recommendations}
          shareQuery={planner.shareQuery}
          core={core}
          ctx={ctx}
          snapshotLookup={snapshotLookup}
          hasInvalidHorizon={hasInvalidHorizon}
          suppressAlert={hasInvalidHorizon}
          updateOverrides={planner.updateOverrides}
          resetOverrides={planner.resetOverrides}
          setStep={planner.setStep}
          onEdit={edit}
          onLockToAb={handleLockToAb}
          onCompareBaseline={handleCompareBaseline}
          onAddGoldRelocate={handleAddGoldRelocate}
          onRevealHarassment={handleRevealHarassment}
        />
      )}
    </div>
  );
}
