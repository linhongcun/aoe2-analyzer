/** 步骤 02 第 3 Tab「收藏对照」完整视图：串联本地收藏列表与双方案 7 组对照（issue 1846）。 */
import { useMemo, useState } from 'react';
import { civByEn } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { formatMapEnvLabel } from '../../../domain/buildMapEnv';
import { MODEL_VERSION } from '../../../domain/buildSim';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import { compareBuilds, resolveCompareSlot, type CompareSlotSource } from './buildCompare';
import { BuildComparePanel } from './BuildComparePanel';
import type { CustomBuildDraft } from './customBuildCodec';
import { planDraft, type PlannerContext } from './plannerAdapter';
import { currentDataPatchLabel, savedBuildsStore, type RecalcNoticeMeta, type SavedCustomBuild } from './savedBuildsStore';
import { SavedBuildsPanel } from './SavedBuildsPanel';

function pickInitialSlots(hasCurrent: boolean, items: readonly SavedCustomBuild[], defaultCiv: string): [CompareSlotSource, CompareSlotSource] {
  const defaultTemplate: CompareSlotSource = {
    kind: 'template',
    boId: buildOrders.find((b) => b.id === 'fast-castle-knights')?.id ?? buildOrders[0]!.id,
    civ: defaultCiv,
  };
  if (items.length >= 2) return [{ kind: 'saved', id: items[0]!.id }, { kind: 'saved', id: items[1]!.id }];
  if (items.length === 1) {
    return hasCurrent ? [{ kind: 'current' }, { kind: 'saved', id: items[0]!.id }] : [{ kind: 'saved', id: items[0]!.id }, defaultTemplate];
  }
  if (hasCurrent) return [{ kind: 'current' }, defaultTemplate];
  const secondTemplate: CompareSlotSource = {
    kind: 'template',
    boId: buildOrders[1]?.id ?? buildOrders[0]!.id,
    civ: defaultCiv,
  };
  return [defaultTemplate, secondTemplate];
}

export function SavedCompareView({
  ctx,
  draft,
  currentResult,
  onSavedCountChange,
  onLoadSaved,
}: {
  ctx: PlannerContext;
  draft: CustomBuildDraft;
  currentResult: CustomBuildPlanResult | null;
  onSavedCountChange: (n: number) => void;
  onLoadSaved: (item: SavedCustomBuild) => void;
}) {
  const [storeState, setStoreState] = useState(() => savedBuildsStore.read());
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [slots, setSlots] = useState<[CompareSlotSource, CompareSlotSource]>(() =>
    pickInitialSlots(!!currentResult, storeState.items, draft.civ),
  );

  // 保证删掉已选收藏后槽位自动回落到有效来源，不出现空选择
  const validIds = useMemo(() => new Set(storeState.items.map((x) => x.id)), [storeState.items]);
  const fallbackTemplate = useMemo<CompareSlotSource>(
    () => ({ kind: 'template', boId: buildOrders.find((b) => b.id === 'fast-castle-knights')?.id ?? buildOrders[0]!.id, civ: draft.civ }),
    [draft.civ],
  );
  const sanitizeSlot = (slot: CompareSlotSource): CompareSlotSource => {
    if (slot.kind === 'saved' && !validIds.has(slot.id)) {
      if (storeState.items[0]) return { kind: 'saved', id: storeState.items[0].id };
      return currentResult ? { kind: 'current' } : fallbackTemplate;
    }
    return slot;
  };
  const slotA = sanitizeSlot(slots[0]);
  const slotB = sanitizeSlot(slots[1]);

  const effectiveCurrentResult = useMemo(() => {
    if (currentResult) return currentResult;
    if (slotA.kind === 'current' || slotB.kind === 'current') return planDraft(ctx, draft);
    return null;
  }, [ctx, draft, currentResult, slotA.kind, slotB.kind]);

  const currentCivZh = draft.civ === 'Generic' ? '通用' : (civByEn(draft.civ)?.zh ?? draft.civ);
  const currentLabel = draft.mapId
    ? `当前编辑方案（${currentCivZh} · ${formatMapEnvLabel(draft.mapId, draft.tier)}）`
    : `当前编辑方案（${currentCivZh}）`;

  const resolvedA = useMemo(
    () => resolveCompareSlot({ ctx, source: slotA, currentResult: effectiveCurrentResult, currentLabel, savedItems: storeState.items }),
    [ctx, slotA, effectiveCurrentResult, currentLabel, storeState.items],
  );
  const resolvedB = useMemo(
    () => resolveCompareSlot({ ctx, source: slotB, currentResult: effectiveCurrentResult, currentLabel, savedItems: storeState.items }),
    [ctx, slotB, effectiveCurrentResult, currentLabel, storeState.items],
  );
  const report = useMemo(() => (resolvedA && resolvedB ? compareBuilds(resolvedA, resolvedB) : null), [resolvedA, resolvedB]);

  const recalcNotice = useMemo<RecalcNoticeMeta | null>(() => {
    const stale = [resolvedA, resolvedB].find((s) => s?.versionMismatch);
    if (!stale) return null;
    return { name: stale.label, patch: currentDataPatchLabel(), modelVersion: MODEL_VERSION };
  }, [resolvedA, resolvedB]);

  const syncAfterWrite = (items: SavedCustomBuild[], memoryFallback: boolean, message: string) => {
    setStoreState((old) => ({ items, corruptedCount: old.corruptedCount, memoryFallback }));
    onSavedCountChange(items.length);
    setActionStatus(message);
  };

  const handleDuplicate = (id: string) => {
    const res = savedBuildsStore.duplicate(id);
    if (res.ok) {
      syncAfterWrite(res.items, res.memoryFallback, `已复制为「${res.item.name}」。`);
      setSlots(([a]) => [a, { kind: 'saved', id: res.item.id }]);
    } else {
      setActionStatus(res.messageZh);
    }
  };

  const handleRename = (id: string, nextName: string) => {
    const res = savedBuildsStore.rename(id, nextName);
    if (res.ok) {
      syncAfterWrite(res.items, res.memoryFallback, `已更名为「${res.item.name}」。`);
      return { ok: true };
    }
    return { ok: false, messageZh: res.messageZh };
  };

  const handleDelete = (id: string) => {
    const targetName = storeState.items.find((x) => x.id === id)?.name ?? '方案';
    const res = savedBuildsStore.remove(id);
    syncAfterWrite(res.items, res.memoryFallback, `已删除「${targetName}」。`);
  };

  return (
    <div className="cbo-saved-compare">
      {actionStatus && (
        <p className="cbo-status-line" role="status">
          {actionStatus}
        </p>
      )}
      <SavedBuildsPanel
        items={storeState.items}
        corruptedCount={storeState.corruptedCount}
        memoryFallback={storeState.memoryFallback}
        recalcNotice={recalcNotice}
        selectedAId={slotA.kind === 'saved' ? slotA.id : null}
        selectedBId={slotB.kind === 'saved' ? slotB.id : null}
        onLoad={onLoadSaved}
        onSetSlot={(slot, id) =>
          setSlots(([a, b]) => (slot === 'A' ? [{ kind: 'saved', id }, b] : [a, { kind: 'saved', id }]))
        }
        onDuplicate={handleDuplicate}
        onRename={handleRename}
        onDelete={handleDelete}
      />
      <BuildComparePanel
        hasCurrent
        currentLabel={currentLabel}
        savedItems={storeState.items}
        slotA={slotA}
        slotB={slotB}
        report={report}
        defaultCivForTemplate={draft.civ}
        onChangeSlotA={(next) => setSlots(([, b]) => [next, b])}
        onChangeSlotB={(next) => setSlots(([a]) => [a, next])}
        onSwap={() => setSlots([slotB, slotA])}
      />
    </div>
  );
}
