/** 沙盘四图 16 档地图选择、只读来源保留、跨档改用恢复与换图确认协调钩子。 */
import { useCallback } from 'react';
import type { DistanceTier, MapHerdPresetId } from '../../../domain/mapModelTypes';
import { resolveSandboxMapCapability, type SandboxMapOrigin } from '../../../domain/sandboxMapCapability';
import { DEFAULT_INITIAL_SETUP_CONFIG, isDefaultStandardOpening, listOverriddenFields, START_CONFIG_SCHEMA_VERSION, type ResolvedOpeningState } from '../../../domain/sandboxStartConfig';
import type { CustomBuildDraft, SandboxMapRequestError } from './customBuildCodec';
import { mapDisplayName } from './sandboxMapCodec';
import { OVERRIDE_FIELD_LABEL_ZH } from './sandboxStartState';
import type { PendingStartSwitch } from './useSandboxStartFlow';

export interface UseSandboxMapFlowParams {
  readonly draft: CustomBuildDraft;
  readonly opening: ResolvedOpeningState;
  readonly mapRequestError: SandboxMapRequestError | null;
  readonly hasCompatibleFullPlanBundle: boolean;
  readonly updateDraft: (fn: (d: CustomBuildDraft) => CustomBuildDraft, opts?: { autosolve?: boolean; message?: string; debounceMs?: number; syncUrl?: boolean }) => void;
  readonly clearMapRequestError: () => void;
  readonly clearOpeningDecodeError: () => void;
  readonly cancelPendingMapSwitch?: () => void;
  readonly hasPendingOrFailedMapSwitch?: () => boolean;
  readonly requestSwitchConfirm: (pending: PendingStartSwitch) => void;
}

export function useSandboxMapFlow({
  draft, opening, mapRequestError, hasCompatibleFullPlanBundle, updateDraft, clearMapRequestError, clearOpeningDecodeError,
  cancelPendingMapSwitch, hasPendingOrFailedMapSwitch, requestSwitchConfirm,
}: UseSandboxMapFlowParams) {
  const applyMapSelection = useCallback(
    (
      nextMapId: string | null,
      opts: { readonly tier?: DistanceTier; readonly herd?: MapHerdPresetId; readonly origin?: SandboxMapOrigin | null; readonly resetOpeningTo?: 'standard' | 'nomad' | null; readonly autosolve?: boolean; readonly message?: string } = {},
    ) => {
      clearMapRequestError();
      clearOpeningDecodeError();
      updateDraft(
        (d) => ({
          ...d,
          mapId: nextMapId,
          tier: nextMapId === null || nextMapId === 'black-forest' ? 'typical' : (opts.tier ?? d.tier),
          herd: nextMapId === null || nextMapId === 'nomad' ? 'sheep' : (opts.herd ?? d.herd),
          mapOrigin: opts.origin !== undefined ? opts.origin : null,
          opening: opts.resetOpeningTo === 'nomad'
            ? { version: START_CONFIG_SCHEMA_VERSION, preset: 'nomad' as const, overrides: {} }
            : opts.resetOpeningTo === 'standard' ? DEFAULT_INITIAL_SETUP_CONFIG : d.opening,
        }),
        { autosolve: Boolean(opts.autosolve), message: opts.message, syncUrl: true },
      );
    },
    [clearMapRequestError, clearOpeningDecodeError, updateDraft],
  );

  const handleSelectMap = useCallback((nextMapId: string | null, triggerEl: HTMLElement | null = null) => {
    if (mapRequestError === null && nextMapId === draft.mapId) {
      if (hasPendingOrFailedMapSwitch?.()) cancelPendingMapSwitch?.();
      return;
    }
    if (nextMapId === 'nomad') {
      const linkNomad = isDefaultStandardOpening(draft.opening);
      applyMapSelection('nomad', {
        tier: 'typical', herd: 'sheep', resetOpeningTo: linkNomad ? 'nomad' : null, autosolve: false,
        message: linkNomad ? '已切换至标准游牧 1v1，并联动游牧开局（3 名散民、无斥候、无城）。' : '已切换至标准游牧 1v1，已保留当前开局设置，请确认是否采用游牧起点。',
      });
      return;
    }
    if (draft.opening.preset === 'nomad') {
      const prevOv = listOverriddenFields(draft.opening.overrides);
      const replacedDetails = ['城镇中心：无改为有 1 座，初始侦察：0 改为 1 个', '不再自动补给首城费用，移除汇合档位。'];
      if (prevOv.length > 0) replacedDetails.push(`将清除 ${prevOv.length} 项手改标记（${prevOv.map((f) => OVERRIDE_FIELD_LABEL_ZH[f]).join('、')}）`);
      requestSwitchConfirm({
        titleZh: '离开标准游牧？', targetLineZh: `地图改为${nextMapId ? `${mapDisplayName(nextMapId)} 1v1` : '通用标准陆图'}，开局条件恢复标准开局。`,
        keepNoteZh: '保留文明和目标。取消将还原当前配置与有效结果。', replacedDetailsZh: replacedDetails, confirmLabelZh: '确认更改', triggerEl,
        apply: () => applyMapSelection(nextMapId, { tier: 'typical', herd: 'sheep', resetOpeningTo: 'standard', autosolve: false, message: '已更新计算条件，请确认后生成。' }),
      });
      return;
    }
    const curCap = resolveSandboxMapCapability(draft.mapId, draft.mapId ? '1v1' : null);
    const nextCap = resolveSandboxMapCapability(nextMapId, nextMapId ? '1v1' : null);
    const canAutoSolve =
      mapRequestError === null &&
      (curCap.kind === 'generic' || curCap.kind === 'full_plan') &&
      (nextCap.kind === 'generic' || nextCap.kind === 'full_plan') &&
      hasCompatibleFullPlanBundle && opening.playability.kind === 'playable' && (nextMapId === null || opening.townCenterCount === 1);
    applyMapSelection(nextMapId, {
      tier: nextMapId === 'black-forest' || nextMapId === null ? 'typical' : draft.tier,
      herd: nextMapId === null ? 'sheep' : draft.herd,
      autosolve: canAutoSolve, message: canAutoSolve ? undefined : '已更新计算条件，请确认后生成。',
    });
  }, [draft, opening, mapRequestError, hasCompatibleFullPlanBundle, applyMapSelection, requestSwitchConfirm, hasPendingOrFailedMapSwitch, cancelPendingMapSwitch]);

  const canAutoSolveFullPlan = (draft.mapId === 'arabia' || draft.mapId === 'arena') && hasCompatibleFullPlanBundle && opening.playability.kind === 'playable';
  const handleSelectTier = useCallback((tier: DistanceTier) => {
    if (!draft.mapId || draft.mapId === 'black-forest') return;
    updateDraft((d) => ({ ...d, tier }), { autosolve: canAutoSolveFullPlan, syncUrl: true });
  }, [draft.mapId, canAutoSolveFullPlan, updateDraft]);

  const handleSelectHerd = useCallback((herd: MapHerdPresetId) => {
    if (!draft.mapId || draft.mapId === 'nomad') return;
    updateDraft((d) => ({ ...d, herd }), { autosolve: canAutoSolveFullPlan, syncUrl: true });
  }, [draft.mapId, canAutoSolveFullPlan, updateDraft]);

  const handleConvertErrorTo1v1 = useCallback(() => {
    const target = mapRequestError?.convertTargetMapId;
    if (!target) return;
    applyMapSelection(target, {
      tier: mapRequestError.convertDropsTier ? 'typical' : draft.tier,
      herd: target === 'nomad' ? 'sheep' : draft.herd,
      origin: draft.mapOrigin ?? null,
      resetOpeningTo: target === 'nomad' && isDefaultStandardOpening(draft.opening) ? 'nomad' : null,
      autosolve: false, message: '已更新计算条件，请确认后生成。',
    });
  }, [mapRequestError, draft, applyMapSelection]);

  const handleConvertErrorToGeneric = useCallback(() => {
    applyMapSelection(null, {
      tier: 'typical', herd: 'sheep', origin: draft.mapOrigin ?? null,
      resetOpeningTo: draft.opening.preset === 'nomad' ? 'standard' : null,
      autosolve: false, message: '已改用通用标准陆图，请确认后生成。',
    });
  }, [draft.mapOrigin, draft.opening.preset, applyMapSelection]);

  const handleAdoptNomadStart = useCallback(() => {
    applyMapSelection('nomad', {
      tier: draft.tier, herd: 'sheep', origin: draft.mapOrigin ?? null, resetOpeningTo: 'nomad',
      autosolve: false, message: '已采用标准游牧起点（3 名散民、0 斥候、无城），请确认后生成。',
    });
  }, [draft.tier, draft.mapOrigin, applyMapSelection]);

  return { handleSelectMap, handleSelectTier, handleSelectHerd, handleConvertErrorTo1v1, handleConvertErrorToGeneric, handleAdoptNomadStart };
}
