import { useState } from 'react';
import { civByEn } from '../../data';
import {
  BUILDING_LIMIT,
  DEFAULT_PRODUCTION_COUNT,
  PRODUCTION_LIMIT,
  effectiveProductionTechs,
  encodeProduction,
  toggleProductionTech,
  type ProductionConfig,
  type ProductionContext,
} from '../../domain/production';
import { isCivSupplyTech } from '../../domain/productionCivSupply';
import { pruneCivSupplyForContext } from '../../domain/productionCivSupplyCodec';
import { normalizeProductionSupplyForContext, type ProductionEditAction } from '../../domain/productionSupplyCodec';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../domain/productionSupplyTypes';
import { AGE_ZH } from '../../domain/ratings';
import type { useProductionStepHistory } from './useProductionStepHistory';

export function stripSupplyGtr(supply: ProductionConfig['supply'] | undefined): ProductionConfig['supply'] | undefined {
  if (!supply || supply.grandTrunkRoad === undefined) return supply;
  const next = { ...supply };
  delete next.grandTrunkRoad;
  return next;
}

export function useProductionActions({
  ctx,
  config,
  locationSearch,
  gtrSyncedOnly,
  droppedRowCount = 0,
  encodeSearch,
  stepHistory,
  update,
  applyUpdate,
}: {
  ctx: ProductionContext;
  config: ProductionConfig;
  locationSearch: string;
  gtrSyncedOnly: boolean;
  droppedRowCount?: number;
  encodeSearch?: (nextConfig: ProductionConfig, action: ProductionEditAction) => string;
  stepHistory: ReturnType<typeof useProductionStepHistory>;
  update: (next: ProductionConfig, reset?: boolean, explicitSearch?: string, action?: ProductionEditAction) => void;
  applyUpdate: (next: ProductionConfig, forceKey?: string, action?: ProductionEditAction) => void;
}) {
  const [contextNotice, setContextNotice] = useState<{ search: string; text: string }>({ search: '', text: '' });
  const [techNotice, setTechNotice] = useState<{ search: string; text: string }>({ search: '', text: '' });
  const [buildingHints, setBuildingHints] = useState<{ search: string; map: Record<number, string> }>({ search: '', map: {} });

  const searchFor = (next: ProductionConfig, action: ProductionEditAction) =>
    encodeSearch ? encodeSearch(next, action) : '?' + encodeProduction(next);

  const applyGlobalUpdate = (next: ProductionConfig, opts?: { reset?: boolean; ctxText?: string; techText?: string; editAction?: ProductionEditAction }) => {
    const action: ProductionEditAction = opts?.reset ? { kind: 'reset-all' } : (opts?.editAction ?? { kind: 'rows-edit' });
    const nextSearch = searchFor(next, action);
    stepHistory.markControlledSearch(nextSearch);
    stepHistory.clearHistory();
    setContextNotice(opts?.ctxText !== undefined ? { search: nextSearch, text: opts.ctxText } : { search: '', text: '' });
    setTechNotice(opts?.techText !== undefined ? { search: nextSearch, text: opts.techText } : { search: '', text: '' });
    setBuildingHints({ search: '', map: {} });
    if (opts?.reset) update(next, true, undefined, { kind: 'reset-all' });
    else applyUpdate(next, undefined, action);
  };

  const updateSupply = (supply: ProductionConfig['supply'] | undefined, action?: ProductionEditAction) => {
    const next: ProductionConfig = { ...config };
    const editAction: ProductionEditAction = action ?? (supply?.enabled ? { kind: 'supply-keys', keys: ['sup'] } : { kind: 'supply-reset-all' });
    if (supply?.enabled) next.supply = supply;
    else delete next.supply;
    // issue 2584: 无论重置路径是否传入 enabled: true，均须原子剥离当前文明供给科技（754/629/1061）
    if (editAction.kind === 'supply-reset-all') {
      next.techs = config.techs.filter((id) => !isCivSupplyTech(id, config.civ));
    }
    applyGlobalUpdate(next, { editAction });
  };

  const normalizeContextUpdate = (part: Partial<ProductionConfig>) => {
    const next = normalizeProductionSupplyForContext(ctx, { ...config, ...part }).config;
    const ctxText =
      part.civ !== undefined
        ? `已切换到${civByEn(part.civ)?.zh ?? part.civ}。请核对单位、建筑和科技。`
        : part.age !== undefined
          ? `已切换到${AGE_ZH[part.age] ?? `时代 ${part.age}`}。请核对单位、建筑和科技。`
          : undefined;
    const editAction: ProductionEditAction = part.civ !== undefined ? { kind: 'civ' } : { kind: 'age' };
    applyGlobalUpdate(next, { ctxText, editAction });
  };

  const toggleTechWithSupply = (id: number) => {
    if (id === 506 && gtrSyncedOnly) return updateSupply(stripSupplyGtr(config.supply), { kind: 'supply-keys', keys: ['gtr'] });
    const prevEffective = effectiveProductionTechs(ctx, config);
    const nextTechs = toggleProductionTech(ctx, config, id);
    const baseSupply =
      isCivSupplyTech(id, config.civ) && nextTechs.includes(id) ? { ...(config.supply ?? DEFAULT_PRODUCTION_SUPPLY), enabled: true } : config.supply;
    const pruned = pruneCivSupplyForContext(config.civ, config.age, nextTechs, id === 506 ? stripSupplyGtr(baseSupply) : baseSupply).supply;
    const next: ProductionConfig = { ...config, techs: nextTechs };
    if (pruned?.enabled) next.supply = pruned;
    else delete next.supply;
    const nextEffective = effectiveProductionTechs(ctx, next);
    const addedExtras = [...nextEffective].filter((tid) => tid !== id && !prevEffective.has(tid)).map((tid) => ctx.core.techById[tid]?.zh ?? String(tid));
    const removedExtras = [...prevEffective].filter((tid) => tid !== id && !nextEffective.has(tid)).map((tid) => ctx.core.techById[tid]?.zh ?? String(tid));
    const techText = addedExtras.length
      ? `已联选前置科技「${addedExtras.join('」「')}」。`
      : removedExtras.length
        ? `已一并取消「${removedExtras.join('」「')}」。`
        : '';
    applyGlobalUpdate(next, { techText, editAction: { kind: 'techs' } });
  };

  const handleAddRow = () => {
    if (config.rows.length + droppedRowCount >= PRODUCTION_LIMIT) return;
    const newRow = { unit: 83, building: 109, count: DEFAULT_PRODUCTION_COUNT };
    const nextConfig: ProductionConfig = { ...config, rows: [...config.rows, newRow] };
    const newIndex = config.rows.length;
    const nextKeys = stepHistory.nextKeyForAdd();
    stepHistory.commitRowStep({
      kind: 'add',
      rowIndex: newIndex,
      prevConfig: config,
      nextConfig,
      nextRowKeys: nextKeys,
      focusAfterUndo: { rowKey: null, rowIndex: newIndex, control: 'add' },
      nextEditTarget: { rowKey: nextKeys[newIndex] ?? null, rowIndex: newIndex, control: 'unit' },
    });
    update(nextConfig, false, undefined, { kind: 'rows-edit' });
    requestAnimationFrame(() => document.getElementById(`production-unit-${newIndex}`)?.focus());
  };

  const handleDeleteRow = (index: number) => {
    const nextRows = config.rows.filter((_, i) => i !== index);
    const nextConfig: ProductionConfig = { ...config, rows: nextRows };
    const nextKeys = stepHistory.keysAfterDelete(index);
    const deletedKey = stepHistory.rowKeys[index] ?? null;
    const fallbackIndex = nextRows.length === 0 ? 0 : Math.min(index, nextRows.length - 1);
    const nextFocusTarget =
      nextRows.length === 0
        ? { rowKey: null, rowIndex: 0, control: 'add' as const }
        : { rowKey: nextKeys[fallbackIndex] ?? null, rowIndex: fallbackIndex, control: 'unit' as const };
    stepHistory.commitRowStep({
      kind: 'delete',
      rowIndex: index,
      prevConfig: config,
      nextConfig,
      nextRowKeys: nextKeys,
      focusAfterUndo: { rowKey: deletedKey, rowIndex: index, control: 'unit' },
      nextEditTarget: nextFocusTarget,
    });
    update(nextConfig, false, undefined, { kind: 'rows-edit' });
    requestAnimationFrame(() => {
      const target = nextRows.length === 0 ? document.getElementById('production-add-row') : document.getElementById(`production-unit-${fallbackIndex}`);
      target?.focus();
    });
  };

  const patchRow = (index: number, patch: Partial<ProductionConfig['rows'][number]>): ProductionConfig => ({
    ...config,
    rows: config.rows.map((r, i) => (i === index ? { ...r, ...patch } : r)),
  });

  const commitEditedRow = (
    index: number,
    kind: 'unit' | 'building' | 'count',
    control: 'unit' | 'building' | 'count-dec' | 'count-inc',
    nextConfig: ProductionConfig,
  ) => {
    const rowKey = stepHistory.rowKeys[index] ?? null;
    const target = { rowKey, rowIndex: index, control };
    stepHistory.commitRowStep({ kind, rowIndex: index, prevConfig: config, nextConfig, nextRowKeys: [...stepHistory.rowKeys], focusAfterUndo: target, nextEditTarget: target });
  };

  const handleUnitChange = (index: number, unitId: number, nextBuilding: number) => {
    const prevRow = config.rows[index];
    const nextConfig = patchRow(index, { unit: unitId, building: nextBuilding });
    commitEditedRow(index, 'unit', 'unit', nextConfig);
    if (prevRow && prevRow.building !== nextBuilding) {
      const bZh = ctx.core.buildingById[nextBuilding]?.zh ?? String(nextBuilding);
      setBuildingHints({ search: searchFor(nextConfig, { kind: 'rows-edit' }), map: { [index]: `需求 ${index + 1} 已改用${bZh}。` } });
    } else setBuildingHints({ search: '', map: {} });
    applyUpdate(nextConfig, undefined, { kind: 'rows-edit' });
  };

  const handleBuildingChange = (index: number, buildingId: number) => {
    const nextConfig = patchRow(index, { building: buildingId });
    commitEditedRow(index, 'building', 'building', nextConfig);
    setBuildingHints({ search: '', map: {} });
    applyUpdate(nextConfig, undefined, { kind: 'rows-edit' });
  };

  const handleCountStep = (index: number, count: string, control: 'count-dec' | 'count-inc') => {
    const nextConfig = patchRow(index, { count });
    commitEditedRow(index, 'count', control, nextConfig);
    applyUpdate(nextConfig, !/^\d+$/.test(count) || +count > BUILDING_LIMIT ? `count:${index}` : undefined, { kind: 'rows-edit' });
  };

  const handleCountInput = (index: number, count: string) => {
    const nextConfig = patchRow(index, { count });
    stepHistory.startOrContinueManualCount(index, nextConfig);
    applyUpdate(nextConfig, !/^\d+$/.test(count) || +count > BUILDING_LIMIT ? `count:${index}` : undefined, { kind: 'rows-edit' });
  };

  return {
    activeContextNotice: contextNotice.search === locationSearch ? contextNotice.text : '',
    activeTechNotice: techNotice.search === locationSearch ? techNotice.text : '',
    activeBuildingHints: buildingHints.search === locationSearch ? buildingHints.map : {},
    applyGlobalUpdate,
    updateSupply,
    normalizeContextUpdate,
    toggleTechWithSupply,
    handleAddRow,
    handleDeleteRow,
    handleUnitChange,
    handleBuildingChange,
    handleCountStep,
    handleCountInput,
  };
}
