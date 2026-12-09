/**
 * 沙盘轻量化三层「方案对比」工作台（纯双侧自由推演，issue 1953 / issue 2005 / issue 2012）。
 * 第 1 层：4 核心动作 + 对称轻量 A/B 方案卡（卡头合入去自由推演深度编辑）；
 * 第 2 层：4 核心差值 KPI + 精简双线趋势图；
 * 第 3 层：1 张 6-8 行关键指标对照表。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import { compareSandboxMacroHorizon, extractSandboxSnapshotAt, type SandboxSnapshotLookup } from '../../../domain/sandboxSnapshot';
import { Icon } from '../../../shared/ui/Icon';
import { compareCompactBuilds } from './buildCompare';
import { BuildComparePanel } from './BuildComparePanel';
import { milestoneBuildingMax, reconcileDraftForCivAge, rulesForCustomBuild } from './customBuildCatalog';
import { cloneCustomBuildDraft, type CustomBuildDraft } from './customBuildCodec';
import { supportsMapHerdChoice } from './customBuildHerdCodec';
import type { PlannerContext } from './plannerAdapter';
import {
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
import { useSandboxDuelModal } from './useSandboxDuelModal';
import '../sandboxPrimitives.css';
import './sandboxAb.css';
import './macroHorizon.css';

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

  const cleanSearchIfDirty = useMemo(() => (decodedNow.shouldCleanUrl ? encodeSandboxAbQuery(decodedNow.state) : null), [decodedNow]);

  useEffect(() => {
    if (cleanSearchIfDirty === null || cleanSearchIfDirty === rawSearch) return;
    setSp(cleanSearchIfDirty, { replace: true, state: location.state });
  }, [cleanSearchIfDirty, rawSearch, setSp, location.state]);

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

  const resolvedA = useMemo(() => snapshotFromSandboxSide(ctx, abState.sideA), [ctx, abState.sideA]);
  const resolvedB = useMemo(() => snapshotFromSandboxSide(ctx, abState.sideB), [ctx, abState.sideB]);
  const shortLabelA = useMemo(() => formatSandboxSideShortLabel(ctx, abState.sideA, abState.sideB), [ctx, abState.sideA, abState.sideB]);
  const shortLabelB = useMemo(() => formatSandboxSideShortLabel(ctx, abState.sideB, abState.sideA), [ctx, abState.sideB, abState.sideA]);

  const tlA = resolvedA.timeline ?? null;
  const tlB = resolvedB.timeline ?? null;
  const civA = abState.sideA.draft.civ;
  const civB = abState.sideB.draft.civ;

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

  const report = useMemo(
    () =>
      compareCompactBuilds({
        slotA: resolvedA,
        slotB: resolvedB,
        snapA: inspectSnapA,
        snapB: inspectSnapB,
        core: ctx.core,
        syncClockSec: macroComparison ? inspectSec : null,
      }),
    [resolvedA, resolvedB, inspectSnapA, inspectSnapB, ctx.core, macroComparison, inspectSec],
  );

  const updateSide = useCallback(
    (which: 'A' | 'B', updater: (cur: SandboxSideConfig) => { readonly side: SandboxSideConfig; readonly status?: string | null }) => {
      const cur = which === 'A' ? abState.sideA : abState.sideB;
      const res = updater(cur);
      const next: SandboxAbState = which === 'A' ? { ...abState, sideA: res.side } : { ...abState, sideB: res.side };
      commitState(next, { status: res.status ?? null });
    },
    [abState, commitState],
  );

  const handleChangeCiv = (which: 'A' | 'B', civ: string) => {
    updateSide(which, (cur) => {
      const rec = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(cur.draft), civ });
      return { side: { kind: 'custom', draft: rec.draft }, status: rec.notices.length ? rec.notices.join(' ') : null };
    });
  };

  const handleChangeMap = (which: 'A' | 'B', mapId: string | null) => {
    updateSide(which, (cur) => {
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
      if (!cur.draft.mapId) return { side: cur };
      return { side: { kind: 'custom', draft: { ...cloneCustomBuildDraft(cur.draft), tier } } };
    });
  };

  const handleChangeHorizon = (which: 'A' | 'B', min: number | null) => {
    updateSide(which, (cur) => {
      const rec = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(cur.draft), horizonMin: min });
      return { side: { kind: 'custom', draft: rec.draft }, status: rec.notices.length ? rec.notices.join(' ') : null };
    });
  };

  const handleSyncBothHorizon = (min: number | null) => {
    const recA = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(abState.sideA.draft), horizonMin: min });
    const recB = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(abState.sideB.draft), horizonMin: min });
    commitState(
      { ...abState, sideA: { kind: 'custom', draft: recA.draft }, sideB: { kind: 'custom', draft: recB.draft } },
      { status: min === null ? '已将方案 A 与 B 对齐为常规时长。' : `已将方案 A 与 B 推演时长同步为 ${min}:00。` },
    );
  };

  const handleChangeTotalTc = (which: 'A' | 'B', targetTotalTc: number) => {
    updateSide(which, (cur) => {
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
    updateSide(which, (cur) => ({
      side: { kind: 'custom', draft: { ...cloneCustomBuildDraft(cur.draft), harassmentEvents: events } },
    }));
  };

  const handleSwap = () => {
    commitState(
      { ...abState, sideA: cloneSandboxSide(abState.sideB), sideB: cloneSandboxSide(abState.sideA) },
      { status: '已交换方案 A 与方案 B。' },
    );
  };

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
              otherSideHorizonMin={other.draft.horizonMin}
              onChangeCiv={(civ) => handleChangeCiv(which, civ)}
              onChangeMap={(mapId) => handleChangeMap(which, mapId)}
              onChangeTier={(tier) => handleChangeTier(which, tier)}
              onChangeHorizon={(min) => handleChangeHorizon(which, min)}
              onSyncBothHorizon={handleSyncBothHorizon}
              onChangeTotalTc={(tc) => handleChangeTotalTc(which, tc)}
              onChangeHarassment={(ev) => handleChangeHarassment(which, ev)}
              onDeepEdit={() => onDeepEditDraft(cfg.draft)}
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

      <SandboxAbKpiGrid
        slotA={resolvedA}
        slotB={resolvedB}
        endSnapA={endSnapA}
        endSnapB={endSnapB}
        commonHorizonSec={macroComparison ? commonHorizonSec : null}
      />

      <SandboxMacroHorizonSection
        timelineA={tlA}
        timelineB={tlB}
        comparison={macroComparison}
        selectedSec={inspectSec}
        snapA={inspectSnapA}
        snapB={inspectSnapB}
        labelA={shortLabelA}
        labelB={shortLabelB}
        onSelectSec={handleSelectInspectSec}
        onSyncBothHorizon={handleSyncBothHorizon}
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
    </div>
  );
}

export { buildAbQueryFromCustomDraft, buildCustomEditQueryFromDraft } from './sandboxAbQueryHelpers';
