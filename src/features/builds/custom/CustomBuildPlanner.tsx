import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Core } from '../../../data';
import { getMapPhysicalModel } from '../../../data/mapModels';
import type { Trees } from '../../../domain/types';
import { extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import { extractMapSiteDistances, mapHasWater } from '../../../domain/buildMapEnv';
import { Icon } from '../../../shared/ui/Icon';
import { SandboxHarassmentPanel } from '../SandboxHarassmentPanel';
import { createCustomBuildCatalog } from './customBuildCatalog';
import { cloneCustomBuildDraft, encodeCustomBuildQuery, type CustomBuildDraft } from './customBuildCodec';
import { ADVANCED_CUSTOM_PRESETS } from './customBuildCodecAdvanced';
import { CustomBuildForm } from './CustomBuildForm';
import { CustomBuildPresets } from './CustomBuildPresets';
import { CustomBuildResult } from './CustomBuildResult';
import { encodeSandboxAbQuery } from './sandboxAbCodec';
import { buildAbQueryFromCustomDraft, buildCustomEditQueryFromDraft, SandboxAbWorkbench } from './SandboxAbWorkbench';
import type { SavedCustomBuild } from './savedBuildsStore';
import { SteadyStateCard } from './SteadyStateCard';
import { useCustomBuildPlanner } from './useCustomBuildPlanner';
import './customBuilds.css';
import './customBuildsAdvanced.css';

/** 自由推演与 A/B 对照实验台统一工作区（跨 Tab 保活，全页唯一 role="alert"）。 */
export default function CustomBuildPlanner({
  core,
  trees,
  activeMode = 'custom',
  onSwitchToCustom,
  onSavedCountChange,
}: {
  core: Core;
  trees: Trees;
  activeMode?: 'custom' | 'ab';
  onSwitchToCustom?: () => void;
  onSavedCountChange?: (n: number) => void;
}) {
  const [, setSp] = useSearchParams();
  const planner = useCustomBuildPlanner(core, trees, activeMode);
  const { draft, bundle } = planner;
  const [savedRevision, setSavedRevision] = useState(0);
  const [hasInvalidHarassment, setHasInvalidHarassment] = useState(false);
  const catalog = useMemo(
    () => createCustomBuildCatalog({ core, trees }, draft.civ, draft.targetAge, { hasWater: mapHasWater(draft.mapId) }),
    [core, trees, draft.civ, draft.targetAge, draft.mapId],
  );
  const ctx = useMemo(() => ({ core, trees }), [core, trees]);
  const mapModel = useMemo(() => (draft.mapId ? getMapPhysicalModel(draft.mapId) ?? null : null), [draft.mapId]);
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

  const handleLoadSaved = (saved: SavedCustomBuild) => {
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

  if (activeMode === 'ab') {
    return (
      <div className="cbo" data-civ={draft.civ}>
        <SandboxAbWorkbench
          key={savedRevision}
          ctx={ctx}
          currentDraft={draft}
          hasCurrentResult={!!currentResultForCompare}
          onSavedCountChange={(n) => onSavedCountChange?.(n)}
          onLoadSaved={handleLoadSaved}
          onDeepEditDraft={handleDeepEditDraft}
        />
      </div>
    );
  }

  return (
    <div className="cbo" data-civ={draft.civ}>
      {planner.marketLimit.invalid && planner.marketLimit.alertTitle && (
        <div className="cbo-banner is-alert" role="alert">
          <Icon name="circle-alert" />
          <div>
            <strong>{planner.marketLimit.alertTitle}</strong>
            <p>{planner.marketLimit.alertBody}</p>
          </div>
        </div>
      )}
      {planner.recalcNotice && (
        <div className="cbo-banner is-link" role="status">
          <Icon name="info" />
          <span>
            <strong>已按当前版本重新计算较早收藏</strong> — 「{planner.recalcNotice.name}」保存于较早版本，已按当前数据（
            <span className="num nw">{planner.recalcNotice.patch}</span>）与模拟模型（
            <span className="num nw">{planner.recalcNotice.modelVersion}</span>）实时重算。
          </span>
        </div>
      )}
      {planner.notices.length > 0 && (
        <div className="cbo-banner is-link" role="status">
          <Icon name="info" />
          <span>
            分享链接已自动容错修正：{planner.notices.map((s) => s.replace(/[。；;]+$/u, '')).join('；')}。
          </span>
        </div>
      )}
      {planner.statusMessage && (
        <p className="cbo-status-line" role="status">
          {planner.statusMessage}
        </p>
      )}
      <CustomBuildPresets disabled={planner.isSolving} onApply={planner.applyPreset} />
      <div className="cbo-adv-presets" aria-label="进阶实战示例">
        {ADVANCED_CUSTOM_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="cbo-preset"
            data-preset={preset.id}
            disabled={planner.isSolving}
            onClick={() => planner.applyPreset(preset)}
          >
            <span className="cbo-preset-title">{preset.title}</span>
            <span className="cbo-preset-sub nw">{preset.sub}</span>
          </button>
        ))}
      </div>
      <div className="cbo-layout">
        <CustomBuildForm
          draft={draft}
          catalog={catalog}
          core={core}
          marketLimit={planner.marketLimit}
          updateDraft={(fn, opts) => planner.updateDraft(fn, opts)}
          setTimelineSetting={planner.setTimelineSetting}
        />
        <SteadyStateCard
          draft={draft}
          preview={planner.preview}
          core={core}
          dirty={planner.isDirty}
          solving={planner.isSolving}
          hasResult={!!bundle}
          onGenerate={() => {
            if (!planner.marketLimit.invalid && !hasInvalidHarassment) planner.generate();
          }}
        />
      </div>
      <SandboxHarassmentPanel
        events={draft.harassmentEvents}
        civ={draft.civ}
        walkTiles={draft.dist}
        siteDistances={siteDistances}
        mapGoldDefaults={mapGoldDefaults}
        suppressAlert={planner.marketLimit.invalid}
        onChange={(next) => planner.updateDraft((d) => ({ ...d, harassmentEvents: next }), { autosolve: true })}
        onInvalidChange={setHasInvalidHarassment}
      />
      {bundle && (
        <CustomBuildResult
          draft={draft}
          result={bundle.result}
          baseline={bundle.baseline}
          recommendations={bundle.recommendations}
          shareQuery={planner.shareQuery}
          core={core}
          ctx={ctx}
          hasInvalidSplitInput={planner.hasInvalidSplitInput}
          hasInvalidHarassment={hasInvalidHarassment}
          suppressAlert={planner.marketLimit.invalid || hasInvalidHarassment}
          updateOverrides={planner.updateOverrides}
          resetOverrides={planner.resetOverrides}
          markSplitInvalid={planner.markSplitInvalid}
          setStep={planner.setStep}
          onEdit={edit}
          onLockToAb={handleLockToAb}
          onCompareBaseline={handleCompareBaseline}
          onBuildSaved={(_item, meta) => {
            setSavedRevision((n) => n + 1);
            onSavedCountChange?.(meta.total);
          }}
        />
      )}
    </div>
  );
}
