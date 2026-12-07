/**
 * 沙盘一键单变量 A/B 控制变量对照实验台（issue 1953）。
 * 4 层任务优先骨架：结论与差分 Hero → 左 A / 右 B 工作台 → 7+1 组指标对照 → 20 套本地收藏管理。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { buildOrders } from '../../../data/buildOrders';
import { ECO } from '../../../data/eco';
import { getMapPhysicalModel } from '../../../data/mapModels';
import { detectWaterDependencies } from '../../../domain/buildMapEnv';
import { captureBuildLedgerAtSec, MODEL_VERSION, type UpgradeData } from '../../../domain/buildSim';
import { compareSandboxMacroHorizon, extractSandboxSnapshotAt, type SandboxSnapshotLookup } from '../../../domain/sandboxSnapshot';
import { Icon } from '../../../shared/ui/Icon';
import { BuildMapConflictCard } from '../BuildMapConflictCard';
import { compareBuilds } from './buildCompare';
import { buildHarassmentCompareGroup, resolveSymmetricCompareRefSec } from './buildCompareHarassment';
import { BuildComparePanel } from './BuildComparePanel';
import { reconcileDraftForCivAge, rulesForCustomBuild } from './customBuildCatalog';
import { cloneCustomBuildDraft, type CustomBuildDraft } from './customBuildCodec';
import { draftFromSavedBuild, planDraft, recommendationsFromResult, type PlannerContext } from './plannerAdapter';
import {
  classicPresetToCustomDraft, cloneSandboxSide, decodeSandboxAbQuery, diffSandboxInputs, encodeSandboxAbQuery,
  keepOnlyLastChangedVar, promoteVariantToBaseline, resetVariantToBaseline, snapshotFromSandboxSide,
  type SandboxAbState, type SandboxDiffKey, type SandboxSideConfig,
} from './sandboxAb';
import { SandboxAbBaselineCard } from './SandboxAbBaselineCard';
import { SandboxAbControlsB } from './SandboxAbControlsB';
import { SandboxAbHero } from './SandboxAbHero';
import { SandboxDuelExportModal } from './SandboxDuelExportModal';
import { SandboxDuelLaunchButton } from './SandboxDuelLaunchButton';
import { SandboxMacroHorizonSection } from './SandboxMacroHorizonSection';
import { useSandboxDuelModal } from './useSandboxDuelModal';
import { buildMacroPresetAbState, SANDBOX_MACRO_PRESETS, type SandboxMacroPreset } from './sandboxMacroPresets';
import { SaveBuildDialogBar } from './SaveBuildDialogBar';
import { SavedBuildsPanel } from './SavedBuildsPanel';
import { currentDataPatchLabel, savedBuildsStore, type RecalcNoticeMeta, type SavedCustomBuild } from './savedBuildsStore';
import './sandboxAb.css';
import './macroHorizon.css';

function sideHasWaterConflict(side: SandboxSideConfig) {
  if (side.kind !== 'preset' || !side.mapId) return null;
  const model = getMapPhysicalModel(side.mapId);
  if (!model || model.topology.hasWater) return null;
  const order = buildOrders.find((b) => b.id === side.boId);
  if (!order) return null;
  const check = detectWaterDependencies(order);
  return check.dependent ? { order, model, waterCheck: check } : null;
}

const sideCommon = (s: SandboxSideConfig) =>
  s.kind === 'preset' ? s : { civ: s.draft.civ, mapId: s.draft.mapId, tier: s.draft.tier, dist: s.draft.dist, house: s.draft.house };

const noop = () => undefined;

export function SandboxAbWorkbench({
  ctx, snapshotLookup = {}, currentDraft, hasCurrentResult, onSavedCountChange, onLoadSaved, onDeepEditDraft,
}: {
  ctx: PlannerContext;
  snapshotLookup?: SandboxSnapshotLookup;
  currentDraft: CustomBuildDraft;
  hasCurrentResult: boolean;
  onSavedCountChange: (n: number) => void;
  onLoadSaved: (item: SavedCustomBuild) => void;
  onDeepEditDraft: (draft: CustomBuildDraft) => void;
}) {
  const [sp, setSp] = useSearchParams();
  const rulesFor = useMemo(() => rulesForCustomBuild(ctx), [ctx]);
  const [storeState, setStoreState] = useState(() => savedBuildsStore.read());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saveBOpen, setSaveBOpen] = useState(false);
  const [harassInvalidB, setHarassInvalidB] = useState(false);
  const [horizonInvalidB, setHorizonInvalidB] = useState(false);
  const duel = useSandboxDuelModal();

  const decodeCurrent = useCallback((params: URLSearchParams) => decodeSandboxAbQuery(params, rulesFor, ctx), [rulesFor, ctx]);
  const [initialDecoded] = useState(() => {
    const decoded = decodeCurrent(sp);
    if (!decoded.hasExplicitPayload && hasCurrentResult) {
      const side: SandboxSideConfig = { kind: 'custom', draft: cloneCustomBuildDraft(currentDraft) };
      return { ...decoded, state: { ...decoded.state, sideA: side, sideB: cloneSandboxSide(side) } };
    }
    return decoded;
  });

  const [abState, setAbState] = useState<SandboxAbState>(initialDecoded.state);
  const [decodeNotices, setDecodeNotices] = useState<readonly string[]>(initialDecoded.notices);
  const lastWrittenUrl = useRef<string>(sp.toString());

  useEffect(() => {
    const raw = sp.toString();
    if (raw === lastWrittenUrl.current) return;
    lastWrittenUrl.current = raw;
    const decoded = decodeCurrent(sp);
    setAbState(decoded.state);
    setDecodeNotices(decoded.notices);
    setSaveBOpen(false);
    setHarassInvalidB(false);
    setHorizonInvalidB(false);
  }, [sp, decodeCurrent]);

  const commitState = useCallback((next: SandboxAbState, options: { replace?: boolean; status?: string | null } = {}) => {
    setAbState(next);
    const query = encodeSandboxAbQuery(next);
    lastWrittenUrl.current = query;
    setSp(query, { replace: options.replace ?? true });
    if (options.status !== undefined) setStatusMsg(options.status);
  }, [setSp]);

  const shareQuery = useMemo(() => encodeSandboxAbQuery(abState), [abState]);
  const diff = useMemo(() => diffSandboxInputs(ctx, abState.sideA, abState.sideB, abState.lastChangedKey), [ctx, abState]);
  const waterConflict = useMemo(() => sideHasWaterConflict(abState.sideA) ?? sideHasWaterConflict(abState.sideB), [abState.sideA, abState.sideB]);
  const resolvedA = useMemo(() => (waterConflict ? null : snapshotFromSandboxSide(ctx, abState.sideA)), [ctx, abState.sideA, waterConflict]);
  const resolvedB = useMemo(() => (waterConflict ? null : snapshotFromSandboxSide(ctx, abState.sideB)), [ctx, abState.sideB, waterConflict]);
  const upgrades = useMemo(() => Object.fromEntries(ctx.core.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData, [ctx.core.units]);

  const report = useMemo(() => {
    if (!resolvedA || !resolvedB) return null;
    if (!(resolvedA.harassmentEvents?.length || resolvedB.harassmentEvents?.length)) return compareBuilds(resolvedA, resolvedB, { inputDiffs: diff.items });
    const targetAge = Math.max(resolvedA.targetAge, resolvedB.targetAge) as 2 | 3 | 4;
    const ageKey = targetAge === 2 ? 'feudal' : targetAge === 4 ? 'imperial' : 'castle';
    const refInfo = resolveSymmetricCompareRefSec(resolvedA.ages[ageKey], resolvedB.ages[ageKey], resolvedA.observationEndAt ?? 0, resolvedB.observationEndAt ?? 0);
    const ecoData = ctx.eco ?? ECO;
    const capture = (r: NonNullable<typeof resolvedA>) =>
      r.replayContext ? captureBuildLedgerAtSec(r.replayContext.order, r.replayContext.simCiv, ecoData, upgrades, r.replayContext.simParams, refInfo.refSec, r.replayContext.custom) : null;
    return compareBuilds(resolvedA, resolvedB, { inputDiffs: diff.items, prependGroups: [buildHarassmentCompareGroup(resolvedA, resolvedB, capture(resolvedA), capture(resolvedB), refInfo)] });
  }, [resolvedA, resolvedB, diff.items, ctx.eco, upgrades]);

  const bRecommendations = useMemo(() => {
    if (abState.sideB.kind !== 'custom' || waterConflict) return { fv: 23, fev: 2 };
    const rec = recommendationsFromResult(planDraft(ctx, { ...cloneCustomBuildDraft(abState.sideB.draft), overrides: {}, horizonMin: null }));
    return { fv: rec.feudalClickVils, fev: rec.feudalAddedVils };
  }, [ctx, abState.sideB, waterConflict]);

  const tlA = resolvedA?.timeline ?? null;
  const tlB = resolvedB?.timeline ?? null;
  const civA = sideCommon(abState.sideA).civ;
  const civB = sideCommon(abState.sideB).civ;
  const macroHero = useMemo(() => {
    if (!tlA?.macroTrace || !tlB?.macroTrace) return null;
    const comparison = compareSandboxMacroHorizon(tlA, tlB);
    return {
      comparison,
      snapA: extractSandboxSnapshotAt(tlA, comparison.commonHorizonSec, { lookup: snapshotLookup, civ: civA }),
      snapB: extractSandboxSnapshotAt(tlB, comparison.commonHorizonSec, { lookup: snapshotLookup, civ: civB }),
    };
  }, [tlA, tlB, snapshotLookup, civA, civB]);

  const recalcNotice = useMemo<RecalcNoticeMeta | null>(() => {
    const patch = currentDataPatchLabel();
    const staleSaved = storeState.items.find((item) => item.savedDataPatch !== patch || item.savedModelVersion !== MODEL_VERSION);
    if (staleSaved) return { name: staleSaved.name, patch, modelVersion: MODEL_VERSION };
    const staleSide = [resolvedA, resolvedB].find((s) => s?.versionMismatch);
    return staleSide ? { name: staleSide.label, patch, modelVersion: MODEL_VERSION } : null;
  }, [storeState.items, resolvedA, resolvedB]);

  const handlePatchPresetB = (mutate: (prev: Extract<SandboxSideConfig, { kind: 'preset' }>) => Extract<SandboxSideConfig, { kind: 'preset' }>, changedKey: SandboxDiffKey) => {
    if (abState.sideB.kind !== 'preset') return;
    commitState({ ...abState, sideB: mutate({ ...abState.sideB }), lastChangedKey: changedKey }, { status: null });
  };

  const handlePatchCustomB = (mutate: (draft: CustomBuildDraft) => CustomBuildDraft, changedKey: SandboxDiffKey) => {
    if (abState.sideB.kind !== 'custom') return;
    const reconciled = reconcileDraftForCivAge(ctx, mutate(cloneCustomBuildDraft(abState.sideB.draft)));
    commitState({ ...abState, sideB: { ...abState.sideB, draft: reconciled.draft, savedId: undefined }, lastChangedKey: changedKey }, { status: reconciled.notices.length ? reconciled.notices.join(' ') : null });
  };

  const handleConvertToCustom = () => {
    if (abState.sideA.kind !== 'preset') return;
    const { boId, civ, mapId, tier, dist, house, harassmentEvents } = abState.sideA;
    const res = classicPresetToCustomDraft(ctx, boId, { civ, mapId, tier, dist, house, harassmentEvents });
    if (!res.ok) return setStatusMsg(res.messageZh);
    const nextA: SandboxSideConfig = { kind: 'custom', draft: res.draft, convertedFromBoId: res.boId, conversionCaveats: res.caveats };
    commitState({ ...abState, sideA: nextA, sideB: cloneSandboxSide(nextA), lastChangedKey: null }, {
      replace: false,
      status: res.reconcileNotices.length ? `已按目标求解重建基线 A/B：${res.reconcileNotices.join(' ')}` : '已将 A 与 B 同步切换为自由推演目标求解基线（初始持平）。',
    });
  };

  const handleKeepOnlyLast = () => {
    const res = keepOnlyLastChangedVar(ctx, abState);
    commitState(res.state, {
      status: res.notices.length ? `已仅保留最近改动项（其余项重置回基线 A）：${res.notices.join(' ')}` : '已仅保留最近改动项，其余变量已重置回基线 A。',
    });
  };

  const handleSwap = () => {
    setHorizonInvalidB(false);
    commitState({ ...abState, sideA: cloneSandboxSide(abState.sideB), sideB: cloneSandboxSide(abState.sideA), lastChangedKey: null }, { status: '已交换方案 A 与方案 B。' });
  };

  const handleApplyMacroPreset = (presetId: SandboxMacroPreset['id']) => {
    const next = buildMacroPresetAbState(ctx, presetId, abState.preservedFutureParams, abState.unknownParams);
    if (!next) return;
    setHorizonInvalidB(false);
    setHarassInvalidB(false);
    const title = SANDBOX_MACRO_PRESETS.find((p) => p.id === presetId)?.title ?? '宏观纵深预设';
    commitState(next, { replace: false, status: `已载入宏观纵深对照预设「${title}」。` });
  };

  const handleSyncBothHorizon = (min: number | null) => {
    if (abState.sideA.kind !== 'custom' || abState.sideB.kind !== 'custom') return;
    const recA = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(abState.sideA.draft), horizonMin: min });
    const recB = reconcileDraftForCivAge(ctx, { ...cloneCustomBuildDraft(abState.sideB.draft), horizonMin: min });
    setHorizonInvalidB(false);
    commitState(
      { ...abState, sideA: { ...abState.sideA, draft: recA.draft }, sideB: { ...abState.sideB, draft: recB.draft }, lastChangedKey: null },
      { status: min === null ? '已将 A 与 B 同步为常规稳态。' : `已将 A 与 B 观察终点同步为 ${min}:00。` },
    );
  };

  const handlePickPresetA = (boId: string) => {
    const { civ, mapId, tier, dist, house } = sideCommon(abState.sideA);
    const nextA: SandboxSideConfig = { kind: 'preset', boId, civ, mapId, tier, dist, house };
    commitState({ ...abState, sideA: nextA, sideB: cloneSandboxSide(nextA), lastChangedKey: null }, { status: '已切换基线 A 并将 B 同步对齐。' });
  };

  const handlePickSaved = (slot: 'A' | 'B', saved: SavedCustomBuild) => {
    const side: SandboxSideConfig = { kind: 'custom', draft: reconcileDraftForCivAge(ctx, draftFromSavedBuild(saved)).draft, savedId: saved.id, label: saved.name };
    commitState(slot === 'A' ? { ...abState, sideA: side, lastChangedKey: null } : { ...abState, sideB: side, lastChangedKey: null }, {
      status: `已将收藏「${saved.name}」设为${slot === 'A' ? '基线 A' : '对照组 B'}。`,
    });
  };

  const syncAfterWrite = (items: SavedCustomBuild[], memoryFallback: boolean, message: string) => {
    setStoreState((old) => ({ items, corruptedCount: old.corruptedCount, memoryFallback }));
    onSavedCountChange(items.length);
    setStatusMsg(message);
  };

  const bothCustom = abState.sideA.kind === 'custom' && abState.sideB.kind === 'custom';
  const duelDisabled = harassInvalidB || horizonInvalidB || !tlA || !tlB;

  return (
    <div className="sbx-ab-root" data-testid="sandbox-ab-workbench">
      {horizonInvalidB && (
        <div className="cbo-banner is-alert ds-row" role="alert" data-testid="sbx-horizon-alert">
          <Icon name="circle-alert" />
          <div>
            <strong>推演观察终点参数有误</strong>
            <p>观察终点须在 12–30 分钟内（帝王目标可至 35 分钟），修正后可复制分享链接。</p>
          </div>
        </div>
      )}
      {decodeNotices.length > 0 && (
        <div className="cbo-banner is-link ds-row" role="status">
          <Icon name="info" />
          <span>分享链接已自动容错修正：{decodeNotices.map((s) => s.replace(/[。；;]+$/u, '')).join('；')}。</span>
        </div>
      )}
      {statusMsg && <p className="cbo-status-line ds-tone-link" role="status" data-testid="sbx-status-line">{statusMsg}</p>}

      {waterConflict ? (
        <BuildMapConflictCard
          orderNameZh={waterConflict.order.name.zh}
          mapName={waterConflict.model.name}
          isOpenMap={waterConflict.model.topology.enclosedKind === 'open'}
          waterCheck={waterConflict.waterCheck}
          onSwitchToGeneric={() => {
            const clean = (s: SandboxSideConfig): SandboxSideConfig =>
              s.kind === 'preset' ? { ...s, mapId: null, tier: 'typical' } : { ...s, draft: { ...s.draft, mapId: null, tier: 'typical', herd: 'sheep' } };
            commitState({ ...abState, sideA: clean(abState.sideA), sideB: clean(abState.sideB), lastChangedKey: null }, { status: '已切回通用标准陆图并载入实验。' });
          }}
          onSwitchToFastCastle={() => {
            const swapBo = (s: SandboxSideConfig): SandboxSideConfig => (s.kind === 'preset' ? { ...s, boId: 'fast-castle-boom' } : s);
            commitState({ ...abState, sideA: swapBo(abState.sideA), sideB: swapBo(abState.sideB), lastChangedKey: null }, { status: '已改用速城暴经济场景载入实验。' });
          }}
        />
      ) : (
        <>
          <SandboxAbHero
            state={abState} shareQuery={shareQuery} diff={diff} report={report}
            hasInvalidHarassmentB={harassInvalidB} hasInvalidHorizonB={horizonInvalidB}
            macroComparison={macroHero?.comparison ?? null} macroEndSnapA={macroHero?.snapA ?? null} macroEndSnapB={macroHero?.snapB ?? null}
            extraSecondaryActions={
              !macroHero ? (
                <SandboxDuelLaunchButton testId="sbx-ab-duel-btn" variant="secondary" label="将双方部队送入单位 PK" disabled={duelDisabled} onOpen={(el) => duel.openAt(el)} />
              ) : undefined
            }
            onKeepOnlyLast={handleKeepOnlyLast}
            onResetB={() => commitState(resetVariantToBaseline(abState), { status: '已将对照组 B 重置为与基线 A 完全一致。' })}
            onPromoteB={() => commitState(promoteVariantToBaseline(abState), { status: '已将对照组 B 提升为新基线 A。' })}
            onSwap={handleSwap}
            onOpenSaveB={() => setSaveBOpen((x) => !x)}
          />

          <section className="sbx-macro-presets ds-subcard ds-grid-sm" aria-label="宏观纵深一键对照预设" data-testid="sbx-macro-presets">
            <div className="sbx-macro-presets-head ds-row-wrap"><Icon name="trending-up" /><span>中前期多 TC 纵深一键对照（实算三层账本与交叉反超）</span></div>
            <div className="sbx-macro-presets-grid ds-grid-2">
              {SANDBOX_MACRO_PRESETS.map((preset) => (
                <button key={preset.id} type="button" className="sbx-macro-preset-btn ds-surface" data-macro-preset={preset.id} onClick={() => handleApplyMacroPreset(preset.id)}>
                  <span className="sbx-macro-preset-top ds-row-wrap-between">
                    <span className="sbx-macro-preset-title">{preset.title}</span>
                    <span className="sbx-macro-preset-badge num nw">{preset.badge}</span>
                  </span>
                  <span className="sbx-macro-preset-sub ds-muted-xs">{preset.sub}</span>
                </button>
              ))}
            </div>
          </section>

          {saveBOpen && abState.sideB.kind === 'custom' && (
            <SaveBuildDialogBar
              draft={abState.sideB.draft}
              defaultName={`对照组 B（${abState.sideB.draft.civ === 'Generic' ? '通用' : abState.sideB.draft.civ}）`}
              onClose={() => setSaveBOpen(false)}
              onSaved={(item, meta) => {
                setStoreState(savedBuildsStore.read());
                onSavedCountChange(meta.total);
                setStatusMsg(meta.memoryFallback ? `已将「${item.name}」暂存至当前会话内存（本地存储受限，刷新后将丢失）。` : `已保存对照组 B「${item.name}」至本地收藏（共 ${meta.total} 套）。`);
              }}
            />
          )}

          <div className="sbx-workbench ds-grid-2">
            <SandboxAbBaselineCard
              sideA={abState.sideA} core={ctx.core} savedItems={storeState.items} onConvertToCustom={handleConvertToCustom}
              onDeepEditA={() => { if (abState.sideA.kind === 'custom') onDeepEditDraft(abState.sideA.draft); }}
              onPickPresetA={handlePickPresetA} onPickSavedA={(item) => handlePickSaved('A', item)}
            />
            <SandboxAbControlsB
              ctx={ctx} sideB={abState.sideB} diff={diff} recommendedFeudalVils={bRecommendations.fv} recommendedFeudalAdded={bRecommendations.fev}
              sideAHorizonMin={abState.sideA.kind === 'custom' ? abState.sideA.draft.horizonMin : undefined} suppressHarassmentAlert={horizonInvalidB}
              onSyncAHorizonToB={bothCustom ? () => handleSyncBothHorizon(abState.sideB.kind === 'custom' ? abState.sideB.draft.horizonMin : null) : undefined}
              onPatchPresetB={handlePatchPresetB} onPatchCustomB={handlePatchCustomB}
              onHarassmentInvalidChange={setHarassInvalidB} onHorizonInvalidChange={setHorizonInvalidB}
            />
          </div>

          <SandboxMacroHorizonSection
            timelineA={tlA} timelineB={tlB} civA={civA} civB={civB} labelA={resolvedA?.label ?? '方案 A'} labelB={resolvedB?.label ?? '方案 B'}
            core={ctx.core} lookup={snapshotLookup} sideAKind={abState.sideA.kind} sideBKind={abState.sideB.kind}
            onSyncBothHorizon={bothCustom ? handleSyncBothHorizon : undefined}
            renderTimebarActions={({ selectedSec }) => (
              <SandboxDuelLaunchButton testId="sbx-macro-duel-btn" sec={selectedSec} labelPrefix="将" labelSuffix="双方部队送入单位 PK" disabled={duelDisabled} onOpen={(el) => duel.openAt(el, selectedSec)} />
            )}
          />
          {duel.open && tlA && tlB && (
            <SandboxDuelExportModal
              {...duel.modalProps} mode="ab" core={ctx.core} trees={ctx.trees} lookup={snapshotLookup}
              timelineA={tlA} civA={civA} labelA={resolvedA?.label ?? '方案 A'} timelineB={tlB} civB={civB} labelB={resolvedB?.label ?? '方案 B'}
            />
          )}

          <BuildComparePanel
            hideSlotPickers hasCurrent={false} currentLabel="" savedItems={storeState.items}
            slotA={resolvedA?.source ?? { kind: 'template', boId: 'fast-castle-boom', civ: 'Generic' }}
            slotB={resolvedB?.source ?? { kind: 'template', boId: 'fast-castle-boom', civ: 'Generic' }}
            report={report} defaultCivForTemplate={civA} onChangeSlotA={noop} onChangeSlotB={noop} onSwap={handleSwap}
          />
        </>
      )}

      <SavedBuildsPanel
        items={storeState.items} corruptedCount={storeState.corruptedCount} memoryFallback={storeState.memoryFallback} recalcNotice={recalcNotice}
        selectedAId={abState.sideA.kind === 'custom' ? (abState.sideA.savedId ?? null) : null}
        selectedBId={abState.sideB.kind === 'custom' ? (abState.sideB.savedId ?? null) : null}
        onLoad={onLoadSaved}
        onSetSlot={(slot, id) => { const found = storeState.items.find((x) => x.id === id); if (found) handlePickSaved(slot, found); }}
        onDuplicate={(id) => {
          const res = savedBuildsStore.duplicate(id);
          if (res.ok) { syncAfterWrite(res.items, res.memoryFallback, `已复制为「${res.item.name}」并设为对照组 B。`); handlePickSaved('B', res.item); }
          else setStatusMsg(res.messageZh);
        }}
        onRename={(id, nextName) => {
          const res = savedBuildsStore.rename(id, nextName);
          if (res.ok) { syncAfterWrite(res.items, res.memoryFallback, `已更名为「${res.item.name}」。`); return { ok: true }; }
          return { ok: false, messageZh: res.messageZh };
        }}
        onDelete={(id) => {
          const targetName = storeState.items.find((x) => x.id === id)?.name ?? '方案';
          const res = savedBuildsStore.remove(id);
          syncAfterWrite(res.items, res.memoryFallback, `已删除「${targetName}」。`);
        }}
      />
    </div>
  );
}

export { buildAbQueryFromCustomDraft, buildCustomEditQueryFromDraft } from './sandboxAbQueryHelpers';
