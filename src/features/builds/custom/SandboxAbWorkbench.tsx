/**
 * 沙盘轻量化三层「方案对比」工作台（issue 1953 / issue 2005）。
 * 第 1 层：2 精选对比示例 + 4 核心动作 + 对称轻量 A/B 方案卡；
 * 第 2 层：4 核心差值 KPI + 精简双线趋势图；
 * 第 3 层：1 张 6-8 行关键指标对照表。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { buildOrders } from '../../../data/buildOrders';
import type { HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import { detectWaterDependencies, getSandboxMapPhysicalModel, resolveBuildMapEnv } from '../../../domain/buildMapEnv';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import { compareSandboxMacroHorizon, extractSandboxSnapshotAt, type SandboxSnapshotLookup } from '../../../domain/sandboxSnapshot';
import { Icon } from '../../../shared/ui/Icon';
import { BuildMapConflictCard } from '../BuildMapConflictCard';
import { compareCompactBuilds } from './buildCompare';
import { BuildComparePanel } from './BuildComparePanel';
import { milestoneBuildingMax, reconcileDraftForCivAge, rulesForCustomBuild } from './customBuildCatalog';
import { cloneCustomBuildDraft, DEFAULT_CUSTOM_BUILD_DRAFT, type CustomBuildDraft } from './customBuildCodec';
import { supportsMapHerdChoice } from './customBuildHerdCodec';
import type { PlannerContext } from './plannerAdapter';
import {
  calcBasisOfSide,
  cloneSandboxSide,
  decodeSandboxAbQuery,
  encodeSandboxAbQuery,
  formatSandboxSideShortLabel,
  resetVariantToBaseline,
  snapshotFromSandboxSide,
  summarizeSandboxSideDiff,
  type SandboxAbState,
  type SandboxSideConfig,
} from './sandboxAb';
import { SandboxAbKpiGrid, SandboxAbToolbar } from './SandboxAbHero';
import { SandboxAbSideCard } from './SandboxAbSideCard';
import { SandboxDuelExportModal } from './SandboxDuelExportModal';
import { SandboxDuelLaunchButton } from './SandboxDuelLaunchButton';
import { SandboxMacroHorizonSection } from './SandboxMacroHorizonSection';
import { buildMacroPresetAbState, SANDBOX_MACRO_PRESETS, type SandboxMacroPreset } from './sandboxMacroPresets';
import { useSandboxDuelModal } from './useSandboxDuelModal';
import '../sandboxPrimitives.css';
import './sandboxAb.css';
import './macroHorizon.css';

function sideHasWaterConflict(side: SandboxSideConfig) {
  if (side.kind !== 'preset' || !side.mapId) return null;
  const model = getSandboxMapPhysicalModel(side.mapId);
  if (!model || model.topology.hasWater) return null;
  const order = buildOrders.find((b) => b.id === side.boId);
  if (!order) return null;
  const check = detectWaterDependencies(order);
  return check.dependent ? { order, model, waterCheck: check } : null;
}

const sideCivOf = (s: SandboxSideConfig) => (s.kind === 'preset' ? s.civ : s.draft.civ);
const sideHorizonOf = (s: SandboxSideConfig) => (s.kind === 'custom' ? s.draft.horizonMin : null);

export function SandboxAbWorkbench({
  ctx,
  snapshotLookup = {},
  currentDraft,
  hasCurrentResult,
  onDeepEditDraft,
}: {
  ctx: PlannerContext;
  snapshotLookup?: SandboxSnapshotLookup;
  currentDraft: CustomBuildDraft;
  hasCurrentResult: boolean;
  onDeepEditDraft: (draft: CustomBuildDraft) => void;
}) {
  const [sp, setSp] = useSearchParams();
  const location = useLocation();
  const rawSearch = sp.toString();
  const rulesFor = useMemo(() => rulesForCustomBuild(ctx), [ctx]);
  const duel = useSandboxDuelModal();

  const decodeCurrent = useCallback((params: URLSearchParams) => decodeSandboxAbQuery(params, rulesFor, ctx), [rulesFor, ctx]);
  const decodedNow = useMemo(() => decodeCurrent(sp), [sp, decodeCurrent]);

  const [abState, setAbState] = useState<SandboxAbState>(() => {
    if (!decodedNow.hasExplicitPayload && hasCurrentResult) {
      const side: SandboxSideConfig = { kind: 'custom', draft: cloneCustomBuildDraft(currentDraft) };
      return { ...decodedNow.state, sideA: side, sideB: cloneSandboxSide(side) };
    }
    return decodedNow.state;
  });
  const [syncedSearch, setSyncedSearch] = useState(rawSearch);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [latchedNotice, setLatchedNotice] = useState<{ readonly cleanSearch: string; readonly notices: readonly string[] } | null>(() =>
    decodedNow.notices.length > 0 ? { cleanSearch: encodeSandboxAbQuery(decodedNow.state), notices: decodedNow.notices } : null,
  );

  // 渲染期派生同步外部 URL 变更（零 useEffect setState、零渲染期 ref 读写）
  if (rawSearch !== syncedSearch) {
    setSyncedSearch(rawSearch);
    setAbState(decodedNow.state);
    setStatusMsg(null);
    if (decodedNow.notices.length > 0) {
      setLatchedNotice({ cleanSearch: encodeSandboxAbQuery(decodedNow.state), notices: decodedNow.notices });
    } else if (latchedNotice && rawSearch !== latchedNotice.cleanSearch) {
      setLatchedNotice(null);
    }
  }

  // 避让父级 BuildOrderList 坏 bo/map/tier 清洗并透传 location.state
  const rawBo = sp.get('bo');
  const parentWillClean = Boolean(rawBo && !buildOrders.some((b) => b.id === rawBo)) || resolveBuildMapEnv(sp.get('map'), sp.get('tier')).shouldCleanUrl;
  const cleanSearchIfDirty = useMemo(() => (decodedNow.notices.length > 0 ? encodeSandboxAbQuery(decodedNow.state) : null), [decodedNow]);

  useEffect(() => {
    if (parentWillClean || cleanSearchIfDirty === null || cleanSearchIfDirty === rawSearch) return;
    setSp(cleanSearchIfDirty, { replace: true, state: location.state });
  }, [parentWillClean, cleanSearchIfDirty, rawSearch, setSp, location.state]);

  const commitState = useCallback(
    (next: SandboxAbState, options: { replace?: boolean; status?: string | null } = {}) => {
      const query = encodeSandboxAbQuery(next);
      setAbState(next);
      setSyncedSearch(query);
      setLatchedNotice(null);
      if (options.status !== undefined) setStatusMsg(options.status);
      setSp(query, { replace: options.replace ?? true });
    },
    [setSp],
  );

  const decodeNotices = decodedNow.notices.length > 0 ? decodedNow.notices : latchedNotice && rawSearch === latchedNotice.cleanSearch ? latchedNotice.notices : [];
  const shareQuery = useMemo(() => encodeSandboxAbQuery(abState), [abState]);
  const diffSummary = useMemo(() => summarizeSandboxSideDiff(ctx, abState.sideA, abState.sideB), [ctx, abState.sideA, abState.sideB]);
  const waterConflict = useMemo(() => sideHasWaterConflict(abState.sideA) ?? sideHasWaterConflict(abState.sideB), [abState.sideA, abState.sideB]);

  const resolvedA = useMemo(() => (waterConflict ? null : snapshotFromSandboxSide(ctx, abState.sideA)), [ctx, abState.sideA, waterConflict]);
  const resolvedB = useMemo(() => (waterConflict ? null : snapshotFromSandboxSide(ctx, abState.sideB)), [ctx, abState.sideB, waterConflict]);
  const shortLabelA = useMemo(() => formatSandboxSideShortLabel(ctx, abState.sideA, abState.sideB), [ctx, abState.sideA, abState.sideB]);
  const shortLabelB = useMemo(() => formatSandboxSideShortLabel(ctx, abState.sideB, abState.sideA), [ctx, abState.sideB, abState.sideA]);

  const tlA = resolvedA?.timeline ?? null;
  const tlB = resolvedB?.timeline ?? null;
  const civA = sideCivOf(abState.sideA);
  const civB = sideCivOf(abState.sideB);

  const macroComparison = useMemo(() => (tlA?.macroTrace && tlB?.macroTrace ? compareSandboxMacroHorizon(tlA, tlB) : null), [tlA, tlB]);
  const commonHorizonSec = macroComparison?.commonHorizonSec ?? 0;
  const [prevCommonHorizon, setPrevCommonHorizon] = useState(commonHorizonSec);
  const [inspectSec, setInspectSec] = useState(commonHorizonSec);
  if (prevCommonHorizon !== commonHorizonSec) {
    setPrevCommonHorizon(commonHorizonSec);
    setInspectSec(commonHorizonSec);
  }
  const handleSelectInspectSec = useCallback(
    (sec: number) => {
      setInspectSec(Math.max(0, Math.min(commonHorizonSec, Math.round(sec * 10) / 10)));
    },
    [commonHorizonSec],
  );

  const endClockA = tlA ? (macroComparison ? commonHorizonSec : (tlA.macroTrace?.horizonSec ?? tlA.steps.at(-1)?.doneAt ?? 0)) : null;
  const endClockB = tlB ? (macroComparison ? commonHorizonSec : (tlB.macroTrace?.horizonSec ?? tlB.steps.at(-1)?.doneAt ?? 0)) : null;
  const endSnapA = useMemo(
    () => (tlA && endClockA !== null ? extractSandboxSnapshotAt(tlA, endClockA, { lookup: snapshotLookup, civ: civA }) : null),
    [tlA, endClockA, snapshotLookup, civA],
  );
  const endSnapB = useMemo(
    () => (tlB && endClockB !== null ? extractSandboxSnapshotAt(tlB, endClockB, { lookup: snapshotLookup, civ: civB }) : null),
    [tlB, endClockB, snapshotLookup, civB],
  );

  const inspectSnapA = useMemo(
    () => (macroComparison && tlA ? extractSandboxSnapshotAt(tlA, inspectSec, { lookup: snapshotLookup, civ: civA }) : endSnapA),
    [macroComparison, tlA, inspectSec, snapshotLookup, civA, endSnapA],
  );
  const inspectSnapB = useMemo(
    () => (macroComparison && tlB ? extractSandboxSnapshotAt(tlB, inspectSec, { lookup: snapshotLookup, civ: civB }) : endSnapB),
    [macroComparison, tlB, inspectSec, snapshotLookup, civB, endSnapB],
  );

  const report = useMemo(() => {
    if (!resolvedA || !resolvedB) return null;
    return compareCompactBuilds({
      slotA: resolvedA,
      slotB: resolvedB,
      snapA: inspectSnapA,
      snapB: inspectSnapB,
      core: ctx.core,
      syncClockSec: macroComparison ? inspectSec : null,
    });
  }, [resolvedA, resolvedB, inspectSnapA, inspectSnapB, ctx.core, macroComparison, inspectSec]);

  const updateSide = useCallback(
    (which: 'A' | 'B', updater: (cur: SandboxSideConfig) => { readonly side: SandboxSideConfig; readonly status?: string | null }) => {
      const cur = which === 'A' ? abState.sideA : abState.sideB;
      const res = updater(cur);
      const next: SandboxAbState = which === 'A' ? { ...abState, sideA: res.side } : { ...abState, sideB: res.side };
      commitState(next, { status: res.status ?? null });
    },
    [abState, commitState],
  );

  const handleSwitchKind = (which: 'A' | 'B', targetKind: 'preset' | 'custom') => {
    updateSide(which, (cur) => {
      if (cur.kind === 'custom' && targetKind === 'preset') {
        const d = cur.draft;
        return {
          side: {
            kind: 'preset', boId: 'fast-castle-boom', civ: d.civ, mapId: d.mapId, tier: d.tier, dist: d.dist, house: d.house,
            ...(d.harassmentEvents.length > 0 ? { harassmentEvents: d.harassmentEvents } : {}),
          },
        };
      }
      if (cur.kind === 'preset' && targetKind === 'custom') {
        if (hasCurrentResult) return { side: { kind: 'custom', draft: cloneCustomBuildDraft(currentDraft) } };
        const seed: CustomBuildDraft = {
          ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
          civ: cur.civ, mapId: cur.mapId, tier: cur.tier, herd: 'sheep', dist: cur.dist, house: cur.house,
          harassmentEvents: [...(cur.harassmentEvents ?? [])],
        };
        const rec = reconcileDraftForCivAge(ctx, seed);
        return { side: { kind: 'custom', draft: rec.draft }, status: rec.notices.length ? rec.notices.join(' ') : null };
      }
      return { side: cur };
    });
  };

  const handleChangeBoId = (which: 'A' | 'B', boId: string) => {
    updateSide(which, (cur) => (cur.kind === 'preset' ? { side: { ...cur, boId } } : { side: cur }));
  };

  const handleChangeCiv = (which: 'A' | 'B', civ: string) => {
    updateSide(which, (cur) => {
      if (cur.kind === 'preset') return { side: { ...cur, civ } };
      const rec = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(cur.draft), civ });
      return { side: { kind: 'custom', draft: rec.draft }, status: rec.notices.length ? rec.notices.join(' ') : null };
    });
  };

  const handleChangeMap = (which: 'A' | 'B', mapId: string | null) => {
    updateSide(which, (cur) => {
      if (cur.kind === 'preset') return { side: { ...cur, mapId, tier: mapId ? cur.tier : 'typical' } };
      const rec = reconcileDraftForCivAge(ctx, {
        ...cloneCustomBuildDraft(cur.draft),
        mapId,
        tier: mapId ? cur.draft.tier : 'typical',
        herd: mapId && supportsMapHerdChoice(mapId) ? cur.draft.herd : 'sheep',
      });
      return { side: { kind: 'custom', draft: rec.draft }, status: rec.notices.length ? rec.notices.join(' ') : null };
    });
  };

  const handleChangeTier = (which: 'A' | 'B', tier: DistanceTier) => {
    updateSide(which, (cur) => {
      if (cur.kind === 'preset') return { side: cur.mapId ? { ...cur, tier } : cur };
      if (!cur.draft.mapId) return { side: cur };
      return { side: { kind: 'custom', draft: { ...cloneCustomBuildDraft(cur.draft), tier } } };
    });
  };

  const handleChangeHorizon = (which: 'A' | 'B', min: number | null) => {
    updateSide(which, (cur) => {
      if (cur.kind !== 'custom') return { side: cur };
      const rec = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(cur.draft), horizonMin: min });
      return { side: { kind: 'custom', draft: rec.draft }, status: rec.notices.length ? rec.notices.join(' ') : null };
    });
  };

  const handleSyncBothHorizon = (min: number | null) => {
    if (abState.sideA.kind !== 'custom' || abState.sideB.kind !== 'custom') return;
    const recA = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(abState.sideA.draft), horizonMin: min });
    const recB = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(abState.sideB.draft), horizonMin: min });
    commitState(
      { ...abState, sideA: { kind: 'custom', draft: recA.draft }, sideB: { kind: 'custom', draft: recB.draft } },
      { status: min === null ? '已将方案 A 与 B 对齐为常规时长。' : `已将方案 A 与 B 推演时长同步为 ${min}:00。` },
    );
  };

  const handleChangeTotalTc = (which: 'A' | 'B', targetTotalTc: number) => {
    updateSide(which, (cur) => {
      if (cur.kind !== 'custom') return { side: cur };
      const draft = cloneCustomBuildDraft(cur.draft);
      const extraTcMax = milestoneBuildingMax(109, draft.civ, draft.targetAge);
      const nextExtra = Math.max(0, Math.min(extraTcMax, targetTotalTc - 1));
      const others = draft.buildings.filter((b) => b.buildingId !== 109);
      const nextBuildings = [...others, ...(nextExtra > 0 ? [{ buildingId: 109, count: nextExtra }] : [])].sort((a, b) => a.buildingId - b.buildingId);
      const nextTcVils = draft.tcVillagers === 0 && draft.militaryProduction.length > 0 ? 0 : 1 + nextExtra;
      const rec = reconcileDraftForCivAge(ctx, { ...draft, buildings: nextBuildings, tcVillagers: nextTcVils });
      return { side: { kind: 'custom', draft: rec.draft }, status: rec.notices.length ? rec.notices.join(' ') : null };
    });
  };

  const handleChangeHarassment = (which: 'A' | 'B', events: HarassmentEvent[]) => {
    updateSide(which, (cur) => {
      if (cur.kind === 'preset') return { side: { ...cur, ...(events.length > 0 ? { harassmentEvents: events } : { harassmentEvents: undefined }) } };
      return { side: { kind: 'custom', draft: { ...cloneCustomBuildDraft(cur.draft), harassmentEvents: events } } };
    });
  };

  const handleSwap = () => {
    commitState(
      { ...abState, sideA: cloneSandboxSide(abState.sideB), sideB: cloneSandboxSide(abState.sideA) },
      { status: '已交换方案 A 与方案 B。' },
    );
  };

  const handleApplyMacroPreset = (presetId: SandboxMacroPreset['id']) => {
    const next = buildMacroPresetAbState(ctx, presetId, abState.preservedFutureParams, abState.unknownParams);
    if (!next) return;
    const title = SANDBOX_MACRO_PRESETS.find((p) => p.id === presetId)?.title ?? '精选对比示例';
    commitState(next, { replace: false, status: `已载入精选对比示例「${title}」。` });
  };

  const bothCustom = abState.sideA.kind === 'custom' && abState.sideB.kind === 'custom';
  const duelDisabled = !tlA || !tlB;

  return (
    <div className="sbx-ab-root" data-testid="sandbox-ab-workbench">
      {decodeNotices.length > 0 && (
        <div className="cbo-banner is-link ds-row" role="status" data-testid="sbx-decode-notices">
          <Icon name="info" />
          <span>分享链接已自动容错修正：{decodeNotices.map((s) => s.replace(/[。；;]+$/u, '')).join('；')}。</span>
        </div>
      )}
      {statusMsg && (
        <p className="cbo-status-line ds-tone-link" role="status" data-testid="sbx-status-line">
          {statusMsg}
        </p>
      )}

      {waterConflict ? (
        <BuildMapConflictCard
          orderNameZh={waterConflict.order.name.zh}
          mapName={waterConflict.model.name}
          isOpenMap={waterConflict.model.topology.enclosedKind === 'open'}
          waterCheck={waterConflict.waterCheck}
          onSwitchToGeneric={() => {
            const clean = (s: SandboxSideConfig): SandboxSideConfig =>
              s.kind === 'preset' ? { ...s, mapId: null, tier: 'typical' } : { ...s, draft: { ...s.draft, mapId: null, tier: 'typical', herd: 'sheep' } };
            commitState({ ...abState, sideA: clean(abState.sideA), sideB: clean(abState.sideB) }, { status: '已切回通用标准陆图并载入方案对比。' });
          }}
          onSwitchToFastCastle={() => {
            const swapBo = (s: SandboxSideConfig): SandboxSideConfig => (s.kind === 'preset' ? { ...s, boId: 'fast-castle-boom' } : s);
            commitState({ ...abState, sideA: swapBo(abState.sideA), sideB: swapBo(abState.sideB) }, { status: '已改用速城暴经济场景载入方案对比。' });
          }}
        />
      ) : (
        <>
          <section className="sbx-ab-presets" aria-label="精选对比示例" data-testid="sbx-macro-presets">
            <div className="sbx-ab-presets-head">
              <span className="sbx-ab-presets-title">
                <Icon name="trending-up" />
                <span>精选对比示例</span>
              </span>
              <span className="sbx-ab-presets-sub ds-muted-xs">一键载入双方案与趋势</span>
            </div>
            <div className="sbx-preset-row is-2col" role="region" aria-label="精选对比示例" tabIndex={0}>
              {SANDBOX_MACRO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="sbx-preset-card sbx-ab-preset-card"
                  data-macro-preset={preset.id}
                  onClick={() => handleApplyMacroPreset(preset.id)}
                >
                  <span className="sbx-ab-preset-top">
                    <span className="sbx-ab-preset-name">{preset.title}</span>
                    <span className="sbx-pill is-link num nw">{preset.badge}</span>
                  </span>
                  <span className="sbx-ab-preset-sub ds-muted-xs">{preset.sub}</span>
                </button>
              ))}
            </div>
          </section>

          <SandboxAbToolbar
            shareQuery={shareQuery}
            hasDiff={diffSummary.hasDiff}
            duelDisabled={duelDisabled}
            onSwap={handleSwap}
            onResetB={() => commitState(resetVariantToBaseline(abState), { status: '已将方案 B 重置为与方案 A 一致。' })}
            onOpenDuel={(el) => duel.openAt(el, macroComparison ? inspectSec : undefined)}
          />

          <div className="sbx-ab-sides">
            {(['A', 'B'] as const).map((which) => {
              const cfg = which === 'A' ? abState.sideA : abState.sideB;
              const other = which === 'A' ? abState.sideB : abState.sideA;
              return (
                <SandboxAbSideCard
                  key={which}
                  side={which}
                  config={cfg}
                  shortTitle={which === 'A' ? shortLabelA : shortLabelB}
                  basisLabel={calcBasisOfSide(cfg).labelZh}
                  core={ctx.core}
                  otherSideKind={other.kind}
                  otherSideHorizonMin={sideHorizonOf(other)}
                  onSwitchKind={(k) => handleSwitchKind(which, k)}
                  onChangeBoId={(boId) => handleChangeBoId(which, boId)}
                  onChangeCiv={(civ) => handleChangeCiv(which, civ)}
                  onChangeMap={(mapId) => handleChangeMap(which, mapId)}
                  onChangeTier={(tier) => handleChangeTier(which, tier)}
                  onChangeHorizon={(min) => handleChangeHorizon(which, min)}
                  onSyncBothHorizon={handleSyncBothHorizon}
                  onChangeTotalTc={(tc) => handleChangeTotalTc(which, tc)}
                  onChangeHarassment={(ev) => handleChangeHarassment(which, ev)}
                  onDeepEdit={() => {
                    if (cfg.kind === 'custom') onDeepEditDraft(cfg.draft);
                  }}
                />
              );
            })}
          </div>

          {diffSummary.cascadeSummaryZh && (
            <p className={`sbx-cascade-line ds-row${diffSummary.targetChanged ? ' is-warn' : ''}`} role="status" data-testid="sbx-cascade-line">
              <Icon name={diffSummary.targetChanged ? 'triangle-alert' : 'info'} />
              <span>{diffSummary.cascadeSummaryZh}</span>
            </p>
          )}

          {resolvedA && resolvedB && (
            <SandboxAbKpiGrid
              slotA={resolvedA}
              slotB={resolvedB}
              endSnapA={endSnapA}
              endSnapB={endSnapB}
              commonHorizonSec={macroComparison ? commonHorizonSec : null}
            />
          )}

          <SandboxMacroHorizonSection
            timelineA={tlA}
            timelineB={tlB}
            comparison={macroComparison}
            selectedSec={inspectSec}
            snapA={inspectSnapA}
            snapB={inspectSnapB}
            labelA={shortLabelA}
            labelB={shortLabelB}
            sideAKind={abState.sideA.kind}
            sideBKind={abState.sideB.kind}
            onSelectSec={handleSelectInspectSec}
            onSyncBothHorizon={bothCustom ? handleSyncBothHorizon : undefined}
            renderTimebarActions={({ selectedSec }) => (
              <SandboxDuelLaunchButton
                testId="sbx-macro-duel-btn"
                sec={selectedSec}
                labelPrefix="将"
                labelSuffix="双方部队送入单位 PK"
                disabled={duelDisabled}
                onOpen={(el) => duel.openAt(el, selectedSec)}
              />
            )}
          />

          <BuildComparePanel report={report} labelA={shortLabelA} labelB={shortLabelB} />

          {duel.open && tlA && tlB && (
            <SandboxDuelExportModal
              {...duel.modalProps}
              mode="ab"
              core={ctx.core}
              trees={ctx.trees}
              lookup={snapshotLookup}
              timelineA={tlA}
              civA={civA}
              labelA={shortLabelA}
              timelineB={tlB}
              civB={civB}
              labelB={shortLabelB}
            />
          )}
        </>
      )}
    </div>
  );
}

export { buildAbQueryFromCustomDraft, buildCustomEditQueryFromDraft } from './sandboxAbQueryHelpers';
