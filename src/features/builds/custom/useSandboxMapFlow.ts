/**
 * 沙盘四图 16 档地图选择、只读来源（origin）保留、跨档改用恢复与换图确认协调钩子。
 * 抽离自 useCustomBuildPlanner.ts，保持各模块职责清晰且远低于 600 行预算。
 */
import { useCallback } from 'react';
import {
  DEFAULT_INITIAL_SETUP_CONFIG,
  isDefaultStandardOpening,
  listOverriddenFields,
  START_CONFIG_SCHEMA_VERSION,
  type ResolvedOpeningState,
} from '../../../domain/sandboxStartConfig';
import type { DistanceTier, MapHerdPresetId } from '../../../domain/mapModelTypes';
import { resolveSandboxMapCapability, type SandboxMapOrigin } from '../../../domain/sandboxMapCapability';
import type { CustomBuildDraft, SandboxMapRequestError } from './customBuildCodec';
import { mapDisplayName } from './sandboxMapCodec';
import { OVERRIDE_FIELD_LABEL_ZH } from './sandboxStartState';
import type { PendingStartSwitch } from './useSandboxStartFlow';

export interface UseSandboxMapFlowParams {
  readonly draft: CustomBuildDraft;
  readonly opening: ResolvedOpeningState;
  readonly mapRequestError: SandboxMapRequestError | null;
  readonly hasCompatibleFullPlanBundle: boolean;
  readonly updateDraft: (
    fn: (d: CustomBuildDraft) => CustomBuildDraft,
    opts?: { autosolve?: boolean; message?: string; debounceMs?: number; syncUrl?: boolean },
  ) => void;
  readonly clearMapRequestError: () => void;
  readonly clearOpeningDecodeError: () => void;
  readonly requestSwitchConfirm: (pending: PendingStartSwitch) => void;
}

export function useSandboxMapFlow({
  draft,
  opening,
  mapRequestError,
  hasCompatibleFullPlanBundle,
  updateDraft,
  clearMapRequestError,
  clearOpeningDecodeError,
  requestSwitchConfirm,
}: UseSandboxMapFlowParams) {
  const applyMapSelection = useCallback(
    (
      nextMapId: string | null,
      opts: {
        readonly tier?: DistanceTier;
        readonly herd?: MapHerdPresetId;
        readonly origin?: SandboxMapOrigin | null;
        readonly resetOpeningTo?: 'standard' | 'nomad' | null;
        readonly autosolve?: boolean;
        readonly message?: string;
      } = {},
    ) => {
      clearMapRequestError();
      clearOpeningDecodeError();
      updateDraft(
        (d) => {
          const nextTier: DistanceTier =
            nextMapId === null || nextMapId === 'black-forest' ? 'typical' : (opts.tier ?? d.tier);
          const nextHerd: MapHerdPresetId =
            nextMapId === null || nextMapId === 'nomad' ? 'sheep' : (opts.herd ?? d.herd);
          const nextOpening =
            opts.resetOpeningTo === 'nomad'
              ? { version: START_CONFIG_SCHEMA_VERSION, preset: 'nomad' as const, overrides: {} }
              : opts.resetOpeningTo === 'standard'
                ? DEFAULT_INITIAL_SETUP_CONFIG
                : d.opening;
          const nextOrigin = opts.origin !== undefined ? opts.origin : null;
          return {
            ...d,
            mapId: nextMapId,
            tier: nextTier,
            herd: nextHerd,
            mapOrigin: nextOrigin,
            opening: nextOpening,
          };
        },
        { autosolve: Boolean(opts.autosolve), message: opts.message, syncUrl: true },
      );
    },
    [clearMapRequestError, clearOpeningDecodeError, updateDraft],
  );

  const handleSelectMap = useCallback(
    (nextMapId: string | null, triggerEl: HTMLElement | null = null) => {
      if (mapRequestError === null && nextMapId === draft.mapId) return;

      const curCap = resolveSandboxMapCapability(draft.mapId, draft.mapId ? '1v1' : null);
      const nextCap = resolveSandboxMapCapability(nextMapId, nextMapId ? '1v1' : null);

      // 切入标准游牧 1v1
      if (nextMapId === 'nomad') {
        if (isDefaultStandardOpening(draft.opening)) {
          applyMapSelection('nomad', {
            tier: 'typical',
            herd: 'sheep',
            resetOpeningTo: 'nomad',
            autosolve: false,
            message: '已切换至标准游牧 1v1，并联动游牧开局（3 名散民、无斥候、无城）。',
          });
          return;
        }
        // 非默认起点（已有手改或非标准预设）：保留原值，由冲突提示让用户明确决定
        applyMapSelection('nomad', {
          tier: 'typical',
          herd: 'sheep',
          resetOpeningTo: null,
          autosolve: false,
          message: '已切换至标准游牧 1v1，已保留当前开局设置，请确认是否采用游牧起点。',
        });
        return;
      }

      // 从游牧开局切离到其他地图或通用：弹确认框说明将替换的起点项
      const leavingNomadPreset = draft.opening.preset === 'nomad';
      if (leavingNomadPreset) {
        const prevOv = listOverriddenFields(draft.opening.overrides);
        const targetLabel = nextMapId ? `${mapDisplayName(nextMapId)} 1v1` : '通用标准陆图';
        const replacedDetails: string[] = [
          '城镇中心：无改为有 1 座，初始侦察：0 改为 1 个',
          '不再自动补给首城费用，移除汇合档位。',
        ];
        if (prevOv.length > 0) {
          replacedDetails.push(`将清除 ${prevOv.length} 项手改标记（${prevOv.map((f) => OVERRIDE_FIELD_LABEL_ZH[f]).join('、')}）`);
        }
        requestSwitchConfirm({
          titleZh: '离开标准游牧？',
          targetLineZh: `地图改为${targetLabel}，开局条件恢复标准开局。`,
          keepNoteZh: '保留文明和目标。取消将还原当前配置与有效结果。',
          replacedDetailsZh: replacedDetails,
          confirmLabelZh: '确认更改',
          triggerEl,
          apply: () =>
            applyMapSelection(nextMapId, {
              tier: 'typical',
              herd: 'sheep',
              resetOpeningTo: 'standard',
              autosolve: false,
              message: '已更新计算条件，请确认后生成。',
            }),
        });
        return;
      }

      const bothFullOrGeneric =
        (curCap.kind === 'generic' || curCap.kind === 'full_plan') &&
        (nextCap.kind === 'generic' || nextCap.kind === 'full_plan');
      const canAutoSolve =
        mapRequestError === null &&
        bothFullOrGeneric &&
        hasCompatibleFullPlanBundle &&
        opening.playability.kind === 'playable' &&
        (nextMapId === null || opening.townCenterCount === 1);

      applyMapSelection(nextMapId, {
        tier: nextMapId === 'black-forest' || nextMapId === null ? 'typical' : draft.tier,
        herd: nextMapId === null ? 'sheep' : draft.herd,
        autosolve: canAutoSolve,
        message: canAutoSolve ? undefined : '已更新计算条件，请确认后生成。',
      });
    },
    [draft, opening, mapRequestError, hasCompatibleFullPlanBundle, applyMapSelection, requestSwitchConfirm],
  );

  const handleSelectTier = useCallback(
    (tier: DistanceTier) => {
      if (!draft.mapId || draft.mapId === 'black-forest') return;
      const isFullPlan = draft.mapId === 'arabia' || draft.mapId === 'arena';
      updateDraft(
        (d) => ({ ...d, tier }),
        {
          autosolve: isFullPlan && hasCompatibleFullPlanBundle && opening.playability.kind === 'playable',
          syncUrl: true,
        },
      );
    },
    [draft.mapId, hasCompatibleFullPlanBundle, opening.playability.kind, updateDraft],
  );

  const handleSelectHerd = useCallback(
    (herd: MapHerdPresetId) => {
      if (!draft.mapId || draft.mapId === 'nomad') return;
      const isFullPlan = draft.mapId === 'arabia' || draft.mapId === 'arena';
      updateDraft(
        (d) => ({ ...d, herd }),
        {
          autosolve: isFullPlan && hasCompatibleFullPlanBundle && opening.playability.kind === 'playable',
          syncUrl: true,
        },
      );
    },
    [draft.mapId, hasCompatibleFullPlanBundle, opening.playability.kind, updateDraft],
  );

  const handleConvertErrorTo1v1 = useCallback(() => {
    if (!mapRequestError?.convertTargetMapId) return;
    const target = mapRequestError.convertTargetMapId;
    const keepOrigin = draft.mapOrigin ?? null;
    const shouldLinkNomad = target === 'nomad' && isDefaultStandardOpening(draft.opening);
    applyMapSelection(target, {
      tier: mapRequestError.convertDropsTier ? 'typical' : draft.tier,
      herd: target === 'nomad' ? 'sheep' : draft.herd,
      origin: keepOrigin,
      resetOpeningTo: shouldLinkNomad ? 'nomad' : null,
      autosolve: false,
      message: '已更新计算条件，请确认后生成。',
    });
  }, [mapRequestError, draft.mapOrigin, draft.opening, draft.tier, draft.herd, applyMapSelection]);

  const handleConvertErrorToGeneric = useCallback(() => {
    const keepOrigin = draft.mapOrigin ?? null;
    applyMapSelection(null, {
      tier: 'typical',
      herd: 'sheep',
      origin: keepOrigin,
      resetOpeningTo: draft.opening.preset === 'nomad' ? 'standard' : null,
      autosolve: false,
      message: '已改用通用标准陆图，请确认后生成。',
    });
  }, [draft.mapOrigin, draft.opening.preset, applyMapSelection]);

  const handleAdoptNomadStart = useCallback(() => {
    applyMapSelection('nomad', {
      tier: draft.tier,
      herd: 'sheep',
      origin: draft.mapOrigin ?? null,
      resetOpeningTo: 'nomad',
      autosolve: false,
      message: '已采用标准游牧起点（3 名散民、0 斥候、无城），请确认后生成。',
    });
  }, [draft.tier, draft.mapOrigin, applyMapSelection]);

  return {
    handleSelectMap,
    handleSelectTier,
    handleSelectHerd,
    handleConvertErrorTo1v1,
    handleConvertErrorToGeneric,
    handleAdoptNomadStart,
  };
}
