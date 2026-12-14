import { useState } from 'react';
import { civByEn } from '../../data';
import {
  BUILDING_LIMIT,
  DEFAULT_PRODUCTION_COUNT,
  effectiveProductionTechs,
  encodeProduction,
  toggleProductionTech,
  type ProductionConfig,
  type ProductionContext,
} from '../../domain/production';
import { isCivSupplyTech } from '../../domain/productionCivSupply';
import { pruneCivSupplyForContext } from '../../domain/productionCivSupplyCodec';
import { normalizeProductionSupplyForContext } from '../../domain/productionSupplyCodec';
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
  stepHistory,
  update,
  applyUpdate,
}: {
  ctx: ProductionContext;
  config: ProductionConfig;
  locationSearch: string;
  gtrSyncedOnly: boolean;
  stepHistory: ReturnType<typeof useProductionStepHistory>;
  update: (next: ProductionConfig, reset?: boolean, explicitSearch?: string) => void;
  applyUpdate: (next: ProductionConfig, forceKey?: string) => void;
}) {
  const [contextNotice, setContextNotice] = useState<{ search: string; text: string }>({ search: '', text: '' });
  const [techNotice, setTechNotice] = useState<{ search: string; text: string }>({ search: '', text: '' });
  const [buildingHints, setBuildingHints] = useState<{ search: string; map: Record<number, string> }>({ search: '', map: {} });

  const applyGlobalUpdate = (next: ProductionConfig, opts?: { reset?: boolean; ctxText?: string; techText?: string }) => {
    const nextSearch = '?' + encodeProduction(next);
    stepHistory.markControlledSearch(nextSearch);
    stepHistory.clearHistory();
    setContextNotice(opts?.ctxText !== undefined ? { search: nextSearch, text: opts.ctxText } : { search: '', text: '' });
    setTechNotice(opts?.techText !== undefined ? { search: nextSearch, text: opts.techText } : { search: '', text: '' });
    setBuildingHints({ search: '', map: {} });
    if (opts?.reset) update(next, true);
    else applyUpdate(next);
  };

  const updateSupply = (supply: ProductionConfig['supply'] | undefined) => {
    const next: ProductionConfig = { ...config };
    if (supply?.enabled) next.supply = supply;
    else delete next.supply;
    applyGlobalUpdate(next);
  };

  const normalizeContextUpdate = (part: Partial<ProductionConfig>) => {
    const next = normalizeProductionSupplyForContext(ctx, { ...config, ...part }).config;
    const ctxText =
      part.civ !== undefined
        ? `已切换到${civByEn(part.civ)?.zh ?? part.civ}。请核对单位、建筑和科技。`
        : part.age !== undefined
          ? `已切换到${AGE_ZH[part.age] ?? `时代 ${part.age}`}。请核对单位、建筑和科技。`
          : undefined;
    applyGlobalUpdate(next, { ctxText });
  };

  const toggleTechWithSupply = (id: number) => {
    if (id === 506 && gtrSyncedOnly) return updateSupply(stripSupplyGtr(config.supply));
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
    applyGlobalUpdate(next, { techText });
  };

  const handleAddRow = () => {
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
    update(nextConfig);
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
    update(nextConfig);
    requestAnimationFrame(() => {
      const target = nextRows.length === 0 ? document.getElementById('production-add-row') : document.getElementById(`production-unit-${fallbackIndex}`);
      target?.focus();
    });
  };

  const handleUnitChange = (index: number, unitId: number, nextBuilding: number) => {
    const prevRow = config.rows[index];
    const nextConfig: ProductionConfig = {
      ...config,
      rows: config.rows.map((r, i) => (i === index ? { ...r, unit: unitId, building: nextBuilding } : r)),
    };
    const nextSearch = '?' + encodeProduction(nextConfig);
    const rowKey = stepHistory.rowKeys[index] ?? null;
    stepHistory.commitRowStep({
      kind: 'unit',
      rowIndex: index,
      prevConfig: config,
      nextConfig,
      nextRowKeys: [...stepHistory.rowKeys],
      focusAfterUndo: { rowKey, rowIndex: index, control: 'unit' },
      nextEditTarget: { rowKey, rowIndex: index, control: 'unit' },
    });
    if (prevRow && prevRow.building !== nextBuilding) {
      const bZh = ctx.core.buildingById[nextBuilding]?.zh ?? String(nextBuilding);
      setBuildingHints({ search: nextSearch, map: { [index]: `需求 ${index + 1} 已改用${bZh}。` } });
    } else {
      setBuildingHints({ search: '', map: {} });
    }
    applyUpdate(nextConfig);
  };

  const handleBuildingChange = (index: number, buildingId: number) => {
    const nextConfig: ProductionConfig = {
      ...config,
      rows: config.rows.map((r, i) => (i === index ? { ...r, building: buildingId } : r)),
    };
    const rowKey = stepHistory.rowKeys[index] ?? null;
    stepHistory.commitRowStep({
      kind: 'building',
      rowIndex: index,
      prevConfig: config,
      nextConfig,
      nextRowKeys: [...stepHistory.rowKeys],
      focusAfterUndo: { rowKey, rowIndex: index, control: 'building' },
      nextEditTarget: { rowKey, rowIndex: index, control: 'building' },
    });
    setBuildingHints({ search: '', map: {} });
    applyUpdate(nextConfig);
  };

  const handleCountStep = (index: number, count: string, control: 'count-dec' | 'count-inc') => {
    const nextConfig: ProductionConfig = {
      ...config,
      rows: config.rows.map((r, i) => (i === index ? { ...r, count } : r)),
    };
    const rowKey = stepHistory.rowKeys[index] ?? null;
    stepHistory.commitRowStep({
      kind: 'count',
      rowIndex: index,
      prevConfig: config,
      nextConfig,
      nextRowKeys: [...stepHistory.rowKeys],
      focusAfterUndo: { rowKey, rowIndex: index, control },
      nextEditTarget: { rowKey, rowIndex: index, control },
    });
    applyUpdate(nextConfig, !/^\d+$/.test(count) || +count > BUILDING_LIMIT ? `count:${index}` : undefined);
  };

  const handleCountInput = (index: number, count: string) => {
    const nextConfig: ProductionConfig = {
      ...config,
      rows: config.rows.map((r, i) => (i === index ? { ...r, count } : r)),
    };
    stepHistory.startOrContinueManualCount(index, nextConfig);
    applyUpdate(nextConfig, !/^\d+$/.test(count) || +count > BUILDING_LIMIT ? `count:${index}` : undefined);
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
