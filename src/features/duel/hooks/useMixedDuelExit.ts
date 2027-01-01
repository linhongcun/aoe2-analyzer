/** 混编模式退出至单兵种模式的状态机与首行数量校验。 */
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { SetURLSearchParams } from 'react-router-dom';
import type { Core } from '../../../data';
import type { Mode } from '../../../domain/duelState';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { SimContext } from '../../../domain/simulator';
import { resolveUnitOrForm } from '../../../domain/unitForm';
import type { TopMode } from '../components/DuelModeBar';
import type { MixedNotice } from '../components/MixedBanners';
import { markDuelInternalNavigation, recordMixedFirstRowsAsGroup, type DuelModeMemory } from '../logic/duelModeMemory';
import { buildExitSingleDuelParams, canRecoverSingleDuelSide, type MixedSideView } from '../logic/mixedDuel';
import { getMixedHeroTrainLimit } from '../logic/mixedHeroPolicy';

export type MixedExitMode = Exclude<Mode, 't' | 'w'>;

export function useMixedDuelExit({
  input,
  view,
  core,
  ctx,
  ready,
  protocolErrorCount,
  dataMismatch,
  modeMemory,
  pendingModeFocusRef,
  originFocusRef,
  pendingKeyboardExitRef,
  setExitMode,
  setNotice,
  setParams,
  focusField,
}: {
  input: MixedDuelInput;
  view: { a: MixedSideView | null; b: MixedSideView | null; error: string } | null;
  core: Core | null;
  ctx: SimContext | null;
  ready: boolean;
  protocolErrorCount: number;
  dataMismatch: boolean;
  modeMemory: DuelModeMemory;
  pendingModeFocusRef?: MutableRefObject<TopMode | null>;
  originFocusRef: MutableRefObject<HTMLElement | null>;
  pendingKeyboardExitRef: MutableRefObject<boolean>;
  setExitMode: Dispatch<SetStateAction<MixedExitMode | null>>;
  setNotice: Dispatch<SetStateAction<MixedNotice | null>>;
  setParams: SetURLSearchParams;
  focusField: (id: string) => void;
}) {
  const getUnitLimit = (uidRaw: string | number | null | undefined): number | null => {
    const id = Number(uidRaw);
    if (!core || !Number.isInteger(id) || id <= 0) return null;
    return getMixedHeroTrainLimit(resolveUnitOrForm(core.units, core.unitById, id)?.unit);
  };
  const isSideQtyInvalid = (side: 'a' | 'b'): boolean => {
    const row = input[side].rows[0];
    const qty = row?.qty ?? '';
    if (!/^[1-9]\d*$/.test(qty) || Number(qty) > 200) return true;
    const lim = row ? getUnitLimit(row.uid) : null;
    return lim !== null && Number(qty) > lim;
  };
  const hasAnyBuildings = Boolean((input.a.buildings?.length ?? 0) > 0 || (input.b.buildings?.length ?? 0) > 0);
  const invalidQtyText = (['a', 'b'] as const).some(isSideQtyInvalid)
    ? `首行数量无效，未带入该数量。群战沿用 ${modeMemory.group.na} 对 ${modeMemory.group.nb}。`
    : null;

  const exit = (mode: MixedExitMode, viaKeyboard = false) => {
    const requireQty = mode === 'n';
    const invalidQtySide = requireQty ? (['a', 'b'] as const).find(isSideQtyInvalid) : undefined;
    if (invalidQtySide) {
      if (pendingModeFocusRef) pendingModeFocusRef.current = null;
      pendingKeyboardExitRef.current = false;
      focusField(`mix-${invalidQtySide}-qty-0`);
      return setNotice({ kind: 'error', text: `首行数量无效，未带入该数量。群战沿用 ${modeMemory.group.na} 对 ${modeMemory.group.nb}。` });
    }
    if (
      !input.a.rows[0] ||
      !input.b.rows[0] ||
      !ready ||
      !core ||
      !ctx ||
      protocolErrorCount ||
      dataMismatch ||
      !canRecoverSingleDuelSide(ctx, core, input.a, requireQty) ||
      !canRecoverSingleDuelSide(ctx, core, input.b, requireQty)
    ) {
      if (pendingModeFocusRef) pendingModeFocusRef.current = null;
      pendingKeyboardExitRef.current = false;
      return setNotice({ kind: 'error', text: '无法恢复单兵种：请先为双方配置有效的第一行与共享上下文，再切换模式。' });
    }
    if (pendingModeFocusRef) pendingModeFocusRef.current = viaKeyboard ? mode : null;
    pendingKeyboardExitRef.current = false;
    recordMixedFirstRowsAsGroup(modeMemory, input, getUnitLimit);
    const nextParams = buildExitSingleDuelParams(core, input, view, mode);
    markDuelInternalNavigation(modeMemory, nextParams);
    setParams(nextParams, invalidQtyText ? { state: { duelMixedQtyNotice: invalidQtyText } } : undefined);
  };

  const requestExit = (mode: MixedExitMode, trigger: HTMLElement, viaKeyboard = false) => {
    originFocusRef.current = trigger;
    if (!input.a.rows[0] || !input.b.rows[0]) {
      if (pendingModeFocusRef) pendingModeFocusRef.current = null;
      pendingKeyboardExitRef.current = false;
      const missingSide = !input.a.rows[0] ? 'a' : 'b';
      focusField(`mix-${missingSide}-add`);
      const label = missingSide.toUpperCase();
      return setNotice({
        kind: 'error',
        text: hasAnyBuildings ? `${label} 方缺少野战单位，请先添加兵种。驻军不能代替首行。` : '无法恢复单兵种：空军队没有可保留的第一行，请先添加单位。',
      });
    }
    if (input.a.rows.length > 1 || input.b.rows.length > 1 || hasAnyBuildings) {
      pendingKeyboardExitRef.current = viaKeyboard;
      setExitMode(mode);
    } else {
      exit(mode, viaKeyboard);
    }
  };

  const closeConfirm = () => {
    if (pendingModeFocusRef) pendingModeFocusRef.current = null;
    pendingKeyboardExitRef.current = false;
    setExitMode(null);
    requestAnimationFrame(() => originFocusRef.current?.focus());
  };

  return { exit, requestExit, closeConfirm, invalidQtyText };
}
